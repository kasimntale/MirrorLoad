//! Native destination selection. No frontend-provided filesystem paths or command strings.
use std::{path::PathBuf, process::Command};

#[cfg(windows)]
fn system_powershell() -> Result<PathBuf, String> {
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetSystemDirectoryW(buffer: *mut u16, size: u32) -> u32;
    }
    let mut buffer = [0u16; 32768];
    let size = unsafe { GetSystemDirectoryW(buffer.as_mut_ptr(), buffer.len() as u32) } as usize;
    if size == 0 || size >= buffer.len() {
        return Err("Windows system directory unavailable".into());
    }
    Ok(PathBuf::from(String::from_utf16_lossy(&buffer[..size]))
        .join("WindowsPowerShell/v1.0/powershell.exe"))
}

pub fn save_path(filename: &str) -> Result<Option<PathBuf>, String> {
    if !filename
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'.')
    {
        return Err("Invalid export filename".into());
    }
    #[cfg(target_os = "windows")]
    let output = {
        use std::os::windows::process::CommandExt;
        let owner = std::process::id();
        let script = format!(
            "Add-Type -AssemblyName System.Windows.Forms; $ownerStarted = (Get-Process -Id {owner}).StartTime; $dialog = New-Object System.Windows.Forms.SaveFileDialog; $dialog.FileName = '{filename}'; $dialog.OverwritePrompt = $true; $dialog.RestoreDirectory = $true; $timer = New-Object System.Windows.Forms.Timer; $timer.Interval = 500; $timer.Add_Tick({{ $ownerNow = Get-Process -Id {owner} -ErrorAction SilentlyContinue; if (-not $ownerNow -or $ownerNow.StartTime -ne $ownerStarted) {{ [Environment]::Exit(0) }} }}); $timer.Start(); try {{ if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {{ [Console]::OutputEncoding = [System.Text.Encoding]::UTF8; [Console]::Write($dialog.FileName) }} }} finally {{ $timer.Stop(); $timer.Dispose(); $dialog.Dispose() }}"
        );
        Command::new(system_powershell()?)
            .args(["-NoProfile", "-STA", "-Command", &script])
            .creation_flags(0x08000000)
            .output()
    };
    #[cfg(target_os = "macos")]
    let output = Command::new("/usr/bin/osascript").args(["-e", &format!("POSIX path of (choose file name with prompt \"Export MirrorLoad report\" default name \"{filename}\")")]).output();
    #[cfg(target_os = "linux")]
    let output = Command::new("/usr/bin/zenity")
        .args([
            "--file-selection",
            "--save",
            "--confirm-overwrite",
            "--title=Export MirrorLoad report",
            &format!("--filename={filename}"),
        ])
        .output();
    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    return Err("Native export dialog unavailable on this platform".into());
    #[cfg(any(target_os = "windows", target_os = "macos", target_os = "linux"))]
    {
        let output = output.map_err(
            |_| "Native export dialog unavailable (Linux requires an installed Zenity dialog)",
        )?;
        if !output.status.success() {
            // Zenity and AppleScript use nonzero status on cancellation. Other failures
            // remain explicit instead of claiming a saved export.
            return Err("Export dialog cancelled or unavailable; no file saved".into());
        }
        let path = String::from_utf8(output.stdout).map_err(|_| "Invalid dialog response")?;
        let path = path.trim_start_matches('\u{feff}').trim();
        if path.is_empty() {
            return Ok(None);
        }
        let path = PathBuf::from(path);
        if !path.is_absolute() {
            return Err("Export destination must be absolute".into());
        }
        Ok(Some(path))
    }
}
