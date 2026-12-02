#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod coordinator;
mod hardware;
mod process_lifetime;
mod report_dialog;
mod settings;

use std::io::Write;
use std::{
    path::PathBuf,
    sync::{Arc, Mutex},
};
use tauri::Manager;

#[cfg(windows)]
fn startup_stage(stage: &str) {
    if let Ok(elapsed) = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH) {
        eprintln!("mirrorload_startup {stage} {}", elapsed.as_millis());
    }
}

#[tauri::command]
async fn export_report(
    id: String,
    format: String,
    state: tauri::State<'_, State>,
) -> Result<bool, String> {
    if !["json", "csv", "html"].contains(&format.as_str())
        || id.len() != 32
        || !id.bytes().all(|c| c.is_ascii_hexdigit())
    {
        return Err("Invalid report export".into());
    }
    let service = state.coordinator.clone();
    let export_format = format.clone();
    let export_id = id.clone();
    let content = tauri::async_runtime::spawn_blocking(move || {
        let endpoint = service
            .lock()
            .map_err(|_| "Coordinator unavailable")?
            .endpoint()?;
        let result = endpoint.request(
            "reports",
            &serde_json::json!({"operation":"export","id":export_id,"format":export_format}),
        )?;
        result["content"]
            .as_str()
            .map(str::to_owned)
            .ok_or_else(|| "Invalid report export response".to_string())
    })
    .await
    .map_err(|_| "Export generation failed")??;
    let filename = format!("mirrorload-{id}.{format}");
    let destination =
        tauri::async_runtime::spawn_blocking(move || report_dialog::save_path(&filename))
            .await
            .map_err(|_| "Export dialog failed")??;
    let Some(destination) = destination else {
        return Ok(false);
    };
    tauri::async_runtime::spawn_blocking(move || {
        let parent = destination.parent().ok_or("Export directory unavailable")?;
        let mut temporary =
            tempfile::NamedTempFile::new_in(parent).map_err(|_| "Cannot create export file")?;
        temporary
            .write_all(content.as_bytes())
            .map_err(|_| "Cannot write export file")?;
        temporary
            .as_file()
            .sync_all()
            .map_err(|_| "Cannot flush export file")?;
        temporary
            .persist(destination)
            .map_err(|_| "Cannot finalize export file")?;
        Ok(true)
    })
    .await
    .map_err(|_| "Export task failed")?
}

struct State {
    settings_path: PathBuf,
    settings_lock: Mutex<()>,
    coordinator: Arc<Mutex<coordinator::Supervisor>>,
}

#[tauri::command]
fn load_settings(state: tauri::State<'_, State>) -> Result<settings::Settings, String> {
    let _guard = state
        .settings_lock
        .lock()
        .map_err(|_| "Settings are unavailable.")?;
    settings::load(&state.settings_path)
}
#[tauri::command]
fn save_settings(
    settings: settings::Settings,
    state: tauri::State<'_, State>,
) -> Result<settings::Settings, String> {
    let _guard = state
        .settings_lock
        .lock()
        .map_err(|_| "Settings are unavailable.")?;
    settings::save(&state.settings_path, &settings)
}
#[tauri::command]
async fn hardware_info() -> Result<hardware::Hardware, String> {
    tauri::async_runtime::spawn_blocking(hardware::snapshot)
        .await
        .map_err(|_| "Hardware collection failed.")?
}
#[tauri::command]
async fn coordinator_health(state: tauri::State<'_, State>) -> Result<coordinator::Health, String> {
    let service = state.coordinator.clone();
    tauri::async_runtime::spawn_blocking(move || {
        service
            .lock()
            .map_err(|_| "Coordinator state is unavailable.")?
            .health()
    })
    .await
    .map_err(|_| "Coordinator health task failed.")?
}

#[tauri::command]
async fn browser_resources(
    state: tauri::State<'_, State>,
) -> Result<hardware::BrowserResources, String> {
    let service = state.coordinator.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let endpoint = service
            .lock()
            .map_err(|_| "Coordinator unavailable")?
            .endpoint()?;
        let status = endpoint.request("browser-status", &serde_json::json!({}))?;
        let pid = status["pid"]
            .as_u64()
            .and_then(|v| u32::try_from(v).ok())
            .ok_or("Browser PID unavailable")?;
        hardware::browser_snapshot(pid)
    })
    .await
    .map_err(|_| "Browser telemetry failed")?
}

#[tauri::command]
async fn test_command(
    operation: String,
    mut payload: serde_json::Value,
    state: tauri::State<'_, State>,
) -> Result<serde_json::Value, String> {
    if operation == "resource-update" {
        return Err("Resource measurements are supplied by the native host".into());
    }
    if !payload.is_object() {
        return Err("Test command payload must be an object".into());
    }
    let service = state.coordinator.clone();
    let settings_path = state.settings_path.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if operation=="create" || operation=="validate" || operation=="browser-start" {
            let profile:settings::Profile=serde_json::from_value(payload["profile"].clone()).map_err(|_| "Invalid resource profile")?;
            let settings=settings::load(&settings_path)?;
            let budget=match profile {settings::Profile::Eco=>settings.budgets.eco,settings::Profile::Balanced=>settings.budgets.balanced,settings::Profile::Performance=>settings.budgets.performance,settings::Profile::Custom=>settings.budgets.custom};
            let hardware=serde_json::to_value(hardware::snapshot()?).map_err(|_| "Hardware unavailable")?;
            let total=hardware["totalMemory"].as_u64().ok_or("Memory telemetry unavailable")?/1048576;
            let available=hardware["availableMemory"].as_u64().ok_or("Memory telemetry unavailable")?/1048576;
            payload["resources"]=serde_json::json!({"cpus":hardware["logicalProcessors"],"totalMiB":total,"availableMiB":available,"cpuPercent":budget.cpu_percent,"memoryPercent":budget.memory_percent,"reserveMiB":budget.reserve_mi_b});
			if operation == "create" || operation == "validate" { payload["resourceFeedback"] = serde_json::json!(true); }
        }
        if operation == "reports" {
            payload["directory"] = serde_json::json!(settings_path.parent().ok_or("Application storage directory unavailable")?.join("reports"));
        }
        if operation == "workflow-storage" || operation == "browser-start" {
 let directory = settings_path.parent().ok_or("Application storage directory unavailable")?.join("workflows");
 let key = if operation == "workflow-storage" { "directory" } else { "workflowDirectory" };
 payload[key] = serde_json::json!(directory);
 }
 // Release the supervisor lock before any long-poll or authorization network I/O.
        let endpoint=service.lock().map_err(|_| "Coordinator unavailable")?.endpoint()?;
		if operation == "create" || operation == "browser-start" || (operation == "reports" && payload["operation"] != "init") {
            let directory=settings_path.parent().ok_or("Application storage directory unavailable")?.join("reports");
            let initialized=endpoint.request("reports", &serde_json::json!({"operation":"init","directory":directory}))?;
            if (operation == "create" || operation == "browser-start") && initialized["ready"] != true {
                return Err("Report storage is initializing; wait for recovery before starting execution".into());
            }
        }
		let result = endpoint.request(&operation,&payload)?;
		if operation == "start" && let Some(id) = result["id"].as_str() {
				let id = id.to_owned();
				std::thread::spawn(move || hardware::watch_http(endpoint, id));
		}
		Ok(result)
    }).await.map_err(|_| "Test command task failed")?
}

fn main() {
    #[cfg(windows)]
    startup_stage("host_enter");
    // Before any threads or WebView are created. Production never accepts Node
    // injection, acceptance controls or inherited WebView debugging switches.
    #[cfg(not(debug_assertions))]
    for (name, _) in std::env::vars_os() {
        let upper = name.to_string_lossy().to_ascii_uppercase();
        if [
            "NODE_",
            "MIRRORLOAD_",
            "PLAYWRIGHT_",
            "PW",
            "WEBVIEW2_",
            "LD_",
            "DYLD_",
        ]
        .iter()
        .any(|prefix| upper.starts_with(prefix))
            || upper == "DEBUG"
        {
            unsafe {
                std::env::remove_var(name);
            }
        }
    }
    if process_lifetime::establish().is_err() {
        eprintln!("process_containment_unavailable");
        std::process::exit(1);
    }
    let context = tauri::generate_context!();
    #[cfg(windows)]
    let (context, startup_windows) = {
        let mut context = context;
        // Tauri automatically builds configured webviews before calling setup.
        // Keep the configured windows, but start the owned coordinator first.
        let windows = context.config_mut().app.windows.iter_mut().filter(|window| window.create).map(|window| {
            let config = window.clone();
            window.create = false;
            config
        }).collect::<Vec<_>>();
        (context, windows)
    };
    let app = tauri::Builder::default()
        .setup(move |app| {
            #[cfg(windows)]
            startup_stage("setup_enter");
            let supervisor = Arc::new(Mutex::new(coordinator::Supervisor {
                resources: Some(app.path().resource_dir()?),
                ..Default::default()
            }));
            let settings_dir = app.path().app_config_dir()?;
            #[cfg(debug_assertions)]
            let settings_dir = std::env::var_os("MIRRORLOAD_TEST_CONFIG_DIR")
                .map(PathBuf::from)
                .unwrap_or(settings_dir);
            app.manage(State {
                settings_path: settings_dir.join("settings.json"),
                settings_lock: Mutex::new(()),
                coordinator: supervisor.clone(),
            });
            // Startup is asynchronous; the UI can load even when the coordinator fails.
            std::thread::spawn(move || {
                if let Ok(mut state) = supervisor.lock() {
                    let result = state.health();
                    #[cfg(windows)]
                    startup_stage(if result.is_ok() { "initial_health_ok" } else { "initial_health_failed" });
                    let _ = result;
                }
            });
            #[cfg(windows)]
            for config in &startup_windows {
                startup_stage("webview_create_begin");
                tauri::WebviewWindowBuilder::from_config(app.handle(), config)?.build()?;
                startup_stage("webview_create_end");
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_settings,
            save_settings,
            hardware_info,
            coordinator_health,
            browser_resources,
            test_command,
            export_report
        ])
        .build(context)
        .expect("MirrorLoad could not initialize its native application");
    app.run(|handle, event| {
        if matches!(
            event,
            tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit
        ) && let Some(state) = handle.try_state::<State>()
            && let Ok(mut service) = state.coordinator.lock()
        {
            service.shutdown();
        }
    });
}
