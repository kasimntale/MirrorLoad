package main

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestRuntimeFileIdentity(t *testing.T) {
	dir := t.TempDir()
	want := filepath.Join(dir, "worker.js")
	other := filepath.Join(dir, "other.js")
	for _, file := range []string{want, other} {
		if err := os.WriteFile(file, []byte("export {};"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	if !sameRuntimeFile(want, want) || sameRuntimeFile(other, want) || sameRuntimeFile("worker.js", want) || sameRuntimeFile(dir, dir) {
		t.Fatal("runtime file identity boundary failed")
	}
	if runtime.GOOS == "windows" && !sameRuntimeFile(`\\?\`+want, want) {
		t.Fatal("Tauri extended-length resource path rejected")
	}
}

func TestProductionRuntimeHasNoPATHFallback(t *testing.T) {
	productionBuild = "true"
	t.Cleanup(func() { productionBuild = "false" })
	if !filepath.IsAbs(nodeRuntime()) || filepath.Base(nodeRuntime()) != nodeRuntimeName() {
		t.Fatal("untrusted runtime path")
	}
	if _, err := resolveWorker(filepath.Join(t.TempDir(), "worker.js")); err == nil {
		t.Fatal("arbitrary worker path accepted")
	}
	if workerModule("C:/workers/worker.js", "report-worker") != filepath.Join("C:/workers", "report-worker.js") {
		t.Fatal("compiled module resolution")
	}
}

func TestProductionSupervisorRequiresJobAndInstalledWorker(t *testing.T) {
	productionBuild = "true"
	t.Cleanup(func() { productionBuild = "false" })
	args := []string{"coordinator", "--supervise-browser-worker", filepath.Join(t.TempDir(), "worker.js")}
	if _, err := supervisorWorker(args); err == nil || err.Error() != "Packaged browser worker requires an owning job" {
		t.Fatalf("supervisor without job: %v", err)
	}
	if _, err := supervisorWorker(append(args, "job")); err == nil || err.Error() != "Packaged worker location invalid; reinstall MirrorLoad" {
		t.Fatalf("supervisor with foreign worker path: %v", err)
	}
}

func TestProductionEnvironmentRemovesInjection(t *testing.T) {
	productionBuild = "true"
	t.Cleanup(func() { productionBuild = "false" })
	for _, key := range []string{"NODE_OPTIONS", "NODE_PATH", "MIRRORLOAD_BROWSER_ACCEPTANCE", "PWDEBUG", "PLAYWRIGHT_BROWSERS_PATH", "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"} {
		t.Setenv(key, "canary")
	}
	sanitizeRuntimeEnvironment()
	for _, key := range []string{"NODE_OPTIONS", "NODE_PATH", "MIRRORLOAD_BROWSER_ACCEPTANCE", "PWDEBUG", "PLAYWRIGHT_BROWSERS_PATH", "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"} {
		if os.Getenv(key) != "" {
			t.Fatalf("injection retained: %s", key)
		}
	}
}

func TestPackagedWorkerLayouts(t *testing.T) {
	for _, platform := range []string{"windows", "darwin", "linux"} {
		dir := t.TempDir()
		self := filepath.Join(dir, "bin", "mirrorload-coordinator")
		got := packagedWorker(self, platform)
		var want string
		switch platform {
		case "darwin":
			want = filepath.Join(dir, "Resources", "resources", "workers", "worker.js")
		case "linux":
			want = filepath.Join(dir, "lib", "MirrorLoad", "resources", "workers", "worker.js")
		default:
			want = filepath.Join(dir, "bin", "resources", "workers", "worker.js")
		}
		if got != want {
			t.Fatalf("%s layout: %s != %s", platform, got, want)
		}
	}
}
