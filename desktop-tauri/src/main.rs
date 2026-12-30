#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Deserialize;
use serde_json::{json, Value};
use std::error::Error;
use std::io::{BufRead, BufReader};
use std::process::{Child, Command, Stdio};
use std::sync::{mpsc, Mutex};
use std::time::{Duration, Instant};
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::window::Color;
use tauri::{AppHandle, Manager, RunEvent, State, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_dialog::DialogExt;

struct RuntimeState {
    child: Mutex<Option<Child>>,
    origin: Mutex<Option<String>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Ready {
    origin: String,
    bridge: String,
    startup_update: Option<String>,
}

#[tauri::command]
async fn select_student_folder(
    window: WebviewWindow,
    app: AppHandle,
    state: State<'_, RuntimeState>,
) -> Result<Value, String> {
    let current = window.url().map_err(|e| e.to_string())?;
    let allowed = {
        let trusted = state.origin.lock().map_err(|e| e.to_string())?;
        trusted.as_ref().is_some_and(|value| current.origin().ascii_serialization() == *value)
    };
    if !allowed || window.label() != "main" {
        return Err("בקשת פתיחת תיקייה לא מורשית.".into());
    }
    let (send, receive) = mpsc::channel();
    app.dialog()
        .file()
        .set_title("בחירת תיקיית תלמידים")
        .pick_folder(move |selection| {
            let _ = send.send(selection.and_then(|file| file.into_path().ok()));
        });
    let selected = tauri::async_runtime::spawn_blocking(move || receive.recv().ok().flatten())
        .await
        .map_err(|error| error.to_string())?;
    Ok(match selected {
        Some(path) => json!({ "canceled": false, "path": path }),
        None => json!({ "canceled": true }),
    })
}

fn terminate(child: &mut Child) {
    let _ = child.kill();
    let _ = child.wait();
}

fn startup_error_text(error: &str) -> String {
    let prefix = "KITVEI_STARTUP_ERROR ";
    let detail = error.strip_prefix(prefix).unwrap_or(error);
    let note = std::env::var_os("LOCALAPPDATA").and_then(|directory| {
        let log_dir = std::path::PathBuf::from(directory).join("KitveiDaat");
        std::fs::create_dir_all(&log_dir).ok()?;
        let log = log_dir.join("tauri-startup-error.txt");
        std::fs::write(&log, detail).ok()?;
        Some(format!("\n\nפרטי ההפעלה נשמרו כאן:\n{}", log.display()))
    }).unwrap_or_default();
    format!("חלון כתבי דעת לא נפתח. אפשר להעתיק את ההודעה באמצעות Ctrl+C.\n\n{detail}{note}")
}

fn start_backend(app: AppHandle) -> Result<(Ready, Child), Box<dyn Error>> {
    let executable = std::env::current_exe()?;
    let root = executable.parent().ok_or("Missing application directory")?;
    let resources = root.join("resources");
    let mut command = Command::new(resources.join("node.exe"));
    let no_proxy = std::env::var("NO_PROXY").unwrap_or_default();
    command
        .arg(resources.join("app/desktop-tauri/server.cjs"))
        .current_dir(root)
        .env("KITVEI_TAURI_LAUNCHER_PID", std::process::id().to_string())
        .env("NODE_USE_SYSTEM_CA", "1")
        .env("NODE_USE_ENV_PROXY", "1")
        .env("NO_PROXY", format!("{no_proxy},localhost,127.0.0.1,::1"))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let mut child = command.spawn()?;
    let output = child.stdout.take().ok_or("Missing server output")?;
    let errors = child.stderr.take().ok_or("Missing server error stream")?;
    let (send, receive) = mpsc::channel::<Result<String, String>>();
    let failures = send.clone();
    std::thread::spawn(move || {
        for line in BufReader::new(errors).lines().map_while(Result::ok) {
            let _ = failures.send(Err(line));
        }
    });
    std::thread::spawn(move || {
        for line in BufReader::new(output).lines().map_while(Result::ok) {
            if let Some(ready) = line.strip_prefix("KITVEI_READY ") {
                let _ = send.send(Ok(ready.to_owned()));
            } else if line == "KITVEI_RESTART" {
                let handle = app.clone();
                let _ = app.run_on_main_thread(move || handle.exit(0));
                break;
            }
        }
    });
    let start = Instant::now();
    let timeout = Duration::from_secs(180);
    let mut last_error = String::new();
    let result = loop {
        match receive.recv_timeout(Duration::from_millis(500)) {
            Ok(Ok(line)) => break serde_json::from_str::<Ready>(&line).map_err(|error| error.to_string()),
            Ok(Err(message)) => {
                if message.starts_with("KITVEI_STARTUP_ERROR ") { break Err(message); }
                last_error = message;
            },
            Err(mpsc::RecvTimeoutError::Disconnected) => break Err(last_error),
            Err(mpsc::RecvTimeoutError::Timeout) => {
                if start.elapsed() >= timeout || child.try_wait()?.is_some() {
                    break Err(last_error);
                }
            }
        }
    };
    match result {
        Ok(ready) => Ok((ready, child)),
        Err(message) => {
            terminate(&mut child);
            Err(if message.is_empty() { "השרת המקומי לא עלה בזמן.".into() } else { message.into() })
        }
    }
}

fn payment_checkout(url: &Url) -> bool {
    url.origin().ascii_serialization() == "https://www.matara.pro"
        && url.username().is_empty()
        && url.password().is_none()
        && url.path() == "/nedarimplus/online/"
        && url.query_pairs().any(|(key, value)| key == "mosad" && value == "7001004")
}

fn authorized_payment_navigation(url: &Url) -> bool {
    let origin = url.origin().ascii_serialization();
    matches!(origin.as_str(), "https://www.matara.pro" | "https://matara.pro")
        && url.username().is_empty() && url.password().is_none()
}

fn auth_popup(url: &Url, origin: &str) -> bool {
    if url.as_str() == "about:blank" || url.origin().ascii_serialization() == origin {
        return true;
    }
    url.scheme() == "https" && url.username().is_empty() && url.password().is_none()
        && url.host_str().is_some_and(|host| {
            host == "google.com"
                || [".google.com", ".googleusercontent.com", ".gstatic.com", ".firebaseapp.com", ".web.app"]
                    .iter().any(|suffix| host.ends_with(suffix))
        })
}

fn main_window(app: &AppHandle, ready: Ready, start: Instant) -> Result<(), Box<dyn Error>> {
    let mut url = Url::parse(&ready.origin)?;
    if url.scheme() != "http" || url.host_str() != Some("localhost")
        || !url.username().is_empty() || url.password().is_some() || url.port().is_none()
        || !ready.bridge.chars().all(|character| character.is_ascii_hexdigit() || character == '-')
        || ready.bridge.len() != 72
    {
        return Err("Invalid local server address".into());
    }
    if let Some(version) = &ready.startup_update {
        url.query_pairs_mut().append_pair("startupUpdate", version);
    }
    let origin = url.origin().ascii_serialization();
    *app.state::<RuntimeState>().origin.lock().map_err(|_| "Desktop state unavailable")? = Some(origin.clone());
    let init = include_str!("../bridge.js")
        .replace("__KITVEI_ORIGIN__", &serde_json::to_string(&origin)?)
        .replace("__KITVEI_SECRET__", &serde_json::to_string(&ready.bridge)?);
    let local_origin = origin.clone();
    let popup_origin = origin.clone();
    let show_app = app.clone();
    let popup_app = app.clone();
    WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
        .title("כתבי דעת")
        .inner_size(1366.0, 850.0)
        .min_inner_size(1024.0, 640.0)
        .visible(false)
        .initialization_script(init)
        .on_navigation(move |target| target.origin().ascii_serialization() == local_origin)
        .on_new_window(move |target, _| {
            if payment_checkout(&target) {
                let handle = popup_app.clone();
                let _ = popup_app.run_on_main_thread(move || {
                    if let Some(window) = handle.get_webview_window("payment") {
                        let _ = window.set_focus();
                        return;
                    }
                    let _ = WebviewWindowBuilder::new(&handle, "payment", WebviewUrl::External(target))
                        .title("נדרים פלוס — הטענת יחידות")
                        .inner_size(960.0, 760.0)
                        .center()
                        .incognito(true)
                        .devtools(false)
                        .on_navigation(authorized_payment_navigation)
                        .on_new_window(|_, _| NewWindowResponse::Deny)
                        .build();
                });
                NewWindowResponse::Deny
            } else if auth_popup(&target, &popup_origin) {
                NewWindowResponse::Allow
            } else {
                NewWindowResponse::Deny
            }
        })
        .on_page_load(move |_, payload| {
            if payload.event() != PageLoadEvent::Finished || payload.url().origin().ascii_serialization() != origin {
                return;
            }
            let handle = show_app.clone();
            let remaining = Duration::from_millis(3500).saturating_sub(start.elapsed());
            std::thread::spawn(move || {
                std::thread::sleep(remaining);
                let ui = handle.clone();
                let _ = handle.run_on_main_thread(move || {
                    if let Some(main) = ui.get_webview_window("main") {
                        let _ = main.show();
                        let _ = main.set_focus();
                        if let Some(splash) = ui.get_webview_window("splash") { let _ = splash.destroy(); }
                        if let (Some(marker), Ok(url)) = (std::env::var_os("KITVEI_TAURI_SMOKE_FILE"), main.url()) {
                            let _ = std::fs::write(marker, url.origin().ascii_serialization());
                        }
                    }
                });
            });
        })
        .build()?;
    Ok(())
}

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(main) = app.get_webview_window("main") { let _ = main.set_focus(); }
        }))
        .plugin(tauri_plugin_dialog::init())
        .manage(RuntimeState { child: Mutex::new(None), origin: Mutex::new(None) })
        .invoke_handler(tauri::generate_handler![select_student_folder])
        .setup(|app| {
            let start = Instant::now();
            WebviewWindowBuilder::new(app, "splash", WebviewUrl::App("electron/startup-splash.html".into()))
                .inner_size(420.0, 360.0)
                .center()
                .decorations(false)
                .resizable(false)
                .transparent(true)
                .background_color(Color(0, 0, 0, 0))
                .no_redirection_bitmap(true)
                .shadow(false)
                .focusable(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .visible(false)
                .on_page_load(|window, payload| {
                    if payload.event() == PageLoadEvent::Finished && window.show().is_ok() {
                        if let Some(path) = std::env::var_os("KITVEI_TAURI_SMOKE_FILE") {
                            let mut marker = path;
                            marker.push(".splash");
                            let _ = std::fs::write(marker, "ready");
                        }
                    }
                })
                .build()?;
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                let backend = start_backend(handle.clone()).map_err(|error| error.to_string());
                let ui = handle.clone();
                let _ = handle.run_on_main_thread(move || {
                    let result = backend.and_then(|(ready, child)| {
                        *ui.state::<RuntimeState>().child.lock().map_err(|_| "Desktop state unavailable")? = Some(child);
                        main_window(&ui, ready, start).map_err(|error| error.to_string())
                    });
                    if let Err(error) = result {
                        if let Some(splash) = ui.get_webview_window("splash") { let _ = splash.hide(); }
                        let exit = ui.clone();
                        ui.dialog().message(startup_error_text(&error)).title("שגיאה בהפעלת כתבי דעת").show(move |_| exit.exit(1));
                    }
                });
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                window.app_handle().exit(0);
            }
        })
        .build(tauri::generate_context!())
        .expect("start Kitvei Daat");
    app.run(|handle, event| {
        if matches!(event, RunEvent::Exit) {
            if let Ok(mut child) = handle.state::<RuntimeState>().child.lock() {
                if let Some(child) = child.as_mut() { terminate(child); }
            }
        }
    });
}
