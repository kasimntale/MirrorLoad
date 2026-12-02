package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"strconv"
	"syscall"
	"time"
)

func main() {
	sanitizeRuntimeEnvironment()
	logger := slog.New(slog.NewJSONHandler(os.Stderr, nil))
	if err := establishLifetime(); err != nil {
		logger.Error("process_containment_unavailable")
		os.Exit(1)
	}
	// Windows worker supervisor joins its nested lifetime job before Node is
	// created. Pipe inheritance preserves protocol/EOF; exit preserves Node status.
	if (len(os.Args) == 3 || len(os.Args) == 4) && os.Args[1] == "--supervise-browser-worker" {
		script, err := supervisorWorker(os.Args)
		if err != nil {
			logger.Error("browser_supervisor_rejected", "error", err.Error())
			os.Exit(1)
		}
		child := exec.Command(nodeRuntime(), script)
		child.Stdin, child.Stdout, child.Stderr = os.Stdin, os.Stdout, io.Discard
		configureBrowserProcess(child)
		if err := child.Run(); err != nil {
			if status, ok := err.(*exec.ExitError); ok {
				os.Exit(status.ExitCode())
			}
			os.Exit(1)
		}
		return
	}
	if err := run(logger); err != nil {
		logger.Error("coordinator_failed", "error", err.Error())
		os.Exit(1)
	}
}

func run(logger *slog.Logger) error {
	filename := flag.String("config", "", "Optional service configuration JSON")
	browserScript := flag.String("browser-script", "", "Owned browser worker entry point")
	flag.Parse()
	script, err := resolveWorker(*browserScript)
	if err != nil {
		return err
	}
	if err := validateRuntime(script); err != nil {
		return err
	}
	c, err := loadConfig(*filename)
	if err != nil {
		return fmt.Errorf("configuration: %w", err)
	}
	listener, err := net.Listen("tcp4", "127.0.0.1:"+strconv.Itoa(c.Port))
	if err != nil {
		return fmt.Errorf("listen: %w", err)
	}
	defer listener.Close()
	secret := make([]byte, 32)
	if _, err = rand.Read(secret); err != nil {
		return err
	}
	token := hex.EncodeToString(secret)
	address := listener.Addr().String()
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	api := newAPI(ctx)
	api.browserScript = script
	defer api.Close()
	server := &http.Server{Handler: handler(token, address, api), ReadHeaderTimeout: 2 * time.Second, ReadTimeout: 3 * time.Second, WriteTimeout: 8 * time.Second, IdleTimeout: 10 * time.Second, MaxHeaderBytes: 8192}
	// EOF on the owned parent pipe is also the crash-safe shutdown signal.
	go func() { _, _ = io.Copy(io.Discard, os.Stdin); cancel() }()
	failures := make(chan error, 1)
	go func() { failures <- server.Serve(listener) }()
	// stdout is exclusively a private bootstrap channel, never a log stream.
	if err = json.NewEncoder(os.Stdout).Encode(map[string]any{"protocol": 1, "address": address, "token": token}); err != nil {
		_ = server.Close()
		return err
	}
	logger.Info("coordinator_ready", "protocol", 1)
	select {
	case <-ctx.Done():
	case err = <-failures:
		if err != http.ErrServerClosed {
			return err
		}
	}
	// The existing shutdown budget covers report drain too. Browser revocation
	// and owned Job cleanup always happen before waiting on persistence.
	shutdownCtx, done := context.WithTimeout(context.Background(), c.shutdownTimeout())
	defer done()
	api.Close()
	reportsDone := make(chan struct{})
	go func() { api.reportWG.Wait(); close(reportsDone) }()
	select {
	case <-reportsDone:
	case <-shutdownCtx.Done():
		if api.reporter != nil {
			api.reporter.remember(errors.New("REPORT_SHUTDOWN: final persistence unconfirmed before shutdown"))
		}
		logger.Warn("report_finalization_unconfirmed")
	}
	if api.reporter != nil {
		api.reporter.close()
	}
	if err = server.Shutdown(shutdownCtx); err != nil {
		_ = server.Close()
		return fmt.Errorf("shutdown: %w", err)
	}
	logger.Info("coordinator_stopped")
	return nil
}
