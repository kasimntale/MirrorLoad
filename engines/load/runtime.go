package main

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
)

// Set only by the production build. Development retains its source/test runtime.
var productionBuild = "false"

func nodeRuntime() string {
	if productionBuild != "true" {
		return "node"
	}
	self, err := os.Executable()
	if err != nil {
		return ""
	}
	return filepath.Join(filepath.Dir(self), nodeRuntimeName())
}

func nodeRuntimeName() string {
	if runtime.GOOS == "windows" {
		return "mirrorload-node.exe"
	}
	return "mirrorload-node"
}

// Mirrors Tauri's fixed native bundle layouts; no user-controlled PATH fallback.
func packagedWorker(self, platform string) string {
	dir := filepath.Dir(self)
	switch platform {
	case "darwin":
		return filepath.Join(dir, "..", "Resources", "resources", "workers", "worker.js")
	case "linux":
		return filepath.Join(dir, "..", "lib", "MirrorLoad", "resources", "workers", "worker.js")
	default:
		return filepath.Join(dir, "resources", "workers", "worker.js")
	}
}

func workerModule(script, name string) string {
	return filepath.Join(filepath.Dir(script), name+filepath.Ext(script))
}

func sanitizeRuntimeEnvironment() {
	if productionBuild != "true" {
		return
	}
	for _, entry := range os.Environ() {
		name := strings.SplitN(entry, "=", 2)[0]
		upper := strings.ToUpper(name)
		if strings.HasPrefix(upper, "NODE_") || strings.HasPrefix(upper, "MIRRORLOAD_") || strings.HasPrefix(upper, "PLAYWRIGHT_") || strings.HasPrefix(upper, "PW") || upper == "DEBUG" || strings.HasPrefix(upper, "WEBVIEW2_") || strings.HasPrefix(upper, "LD_") || strings.HasPrefix(upper, "DYLD_") {
			_ = os.Unsetenv(name)
		}
	}
}

// Resolve to the installed entry point even if the caller supplied an alias
// for the same file. Node must resolve its imports from the installed tree.
func resolveWorker(script string) (string, error) {
	if productionBuild != "true" {
		return script, nil
	}
	self, err := os.Executable()
	if err != nil {
		return "", err
	}
	expected := packagedWorker(self, runtime.GOOS)
	if !sameRuntimeFile(script, expected) {
		return "", errors.New("Packaged worker location invalid; reinstall MirrorLoad")
	}
	return expected, nil
}

func supervisorWorker(args []string) (string, error) {
	if productionBuild == "true" && len(args) != 4 {
		return "", errors.New("Packaged browser worker requires an owning job")
	}
	return resolveWorker(args[2])
}

func validateRuntime(script string) error {
	if productionBuild != "true" {
		return nil
	}
	for _, file := range []string{nodeRuntime(), script, workerModule(script, "report-worker"), workerModule(script, "workflow-storage-cli"), filepath.Join(filepath.Dir(script), "runtime-manifest.json")} {
		info, e := os.Stat(file)
		if e != nil || !info.Mode().IsRegular() {
			return errors.New("Packaged runtime incomplete; reinstall MirrorLoad")
		}
	}
	data, err := os.ReadFile(filepath.Join(filepath.Dir(script), "runtime-manifest.json"))
	var manifest struct {
		ApplicationModules []string `json:"applicationModules"`
		Platform           string   `json:"platform"`
		Arch               string   `json:"arch"`
		Node               struct {
			Version          string `json:"version"`
			ExecutableSHA256 string `json:"executableSha256"`
		} `json:"node"`
	}
	if err != nil || len(data) > 4*1024*1024 || json.Unmarshal(data, &manifest) != nil || len(manifest.ApplicationModules) < 3 {
		return errors.New("Packaged runtime manifest invalid")
	}
	platform, arch := runtime.GOOS, runtime.GOARCH
	if platform == "windows" {
		platform = "win32"
	}
	if arch == "amd64" {
		arch = "x64"
	}
	if manifest.Platform != platform || manifest.Arch != arch || manifest.Node.Version != "24.22.3" {
		return errors.New("Packaged runtime architecture or version mismatch; reinstall MirrorLoad")
	}
	node, err := os.Open(nodeRuntime())
	if err != nil {
		return errors.New("Packaged Node unavailable; reinstall MirrorLoad")
	}
	defer node.Close()
	hash := sha256.New()
	_, err = io.Copy(hash, node)
	if err != nil || fmt.Sprintf("%x", hash.Sum(nil)) != manifest.Node.ExecutableSHA256 {
		return errors.New("Packaged Node hash mismatch; reinstall MirrorLoad")
	}
	for _, name := range manifest.ApplicationModules {
		if filepath.Base(name) != name || filepath.Ext(name) != ".js" {
			return errors.New("Packaged module name invalid")
		}
		info, e := os.Stat(filepath.Join(filepath.Dir(script), name))
		if e != nil || !info.Mode().IsRegular() {
			return errors.New("Packaged module missing; reinstall MirrorLoad")
		}
	}
	return nil
}

// Tauri canonicalizes Windows paths to the extended-length form. Compare the
// existing file identities, not the spelling of the same absolute path.
func sameRuntimeFile(actual, expected string) bool {
	if !filepath.IsAbs(actual) {
		return false
	}
	actualInfo, actualErr := os.Stat(actual)
	expectedInfo, expectedErr := os.Stat(expected)
	return actualErr == nil && expectedErr == nil && actualInfo.Mode().IsRegular() && os.SameFile(actualInfo, expectedInfo)
}
