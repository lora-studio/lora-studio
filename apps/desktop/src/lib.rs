mod backend;
mod storage;

use backend::{BackendManager, BackendStatus};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use storage::{
    StorageMigrationGuard, change_data_dir, cleanup_previous_data_dir, dismiss_previous_data_dir,
    get_data_dir_info,
};
use tauri::{
    AppHandle, Emitter, Manager, RunEvent, State, WebviewWindowBuilder, WindowEvent,
    menu::{MenuBuilder, MenuItemBuilder},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

const APP_CLOSE_REQUESTED_EVENT: &str = "app-close-requested";

#[derive(Clone, Default)]
struct CloseGuardState {
    ready: Arc<AtomicBool>,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct WindowChromeInfo {
    platform: &'static str,
    custom_titlebar: bool,
}

#[tauri::command]
fn get_window_chrome_info() -> WindowChromeInfo {
    let platform = if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "linux") {
        "linux"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "other"
    };
    WindowChromeInfo {
        platform,
        custom_titlebar: cfg!(any(target_os = "windows", target_os = "linux")),
    }
}

fn restore_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[tauri::command]
fn register_close_guard(state: State<'_, CloseGuardState>) {
    state.ready.store(true, Ordering::SeqCst);
}

#[tauri::command]
fn get_backend_status(manager: State<'_, BackendManager>) -> BackendStatus {
    manager.current_status()
}

#[tauri::command]
fn restart_backend(app: AppHandle, manager: State<'_, BackendManager>) -> BackendStatus {
    manager.start_async(app);
    manager.current_status()
}

#[tauri::command]
fn hide_to_tray(app: AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
    }
}

#[tauri::command]
fn show_main_window(app: AppHandle) {
    restore_main_window(&app);
}

#[tauri::command]
async fn confirm_exit(app: AppHandle, manager: State<'_, BackendManager>) -> Result<(), String> {
    let mgr = manager.inner().clone();
    let _ = tauri::async_runtime::spawn_blocking(move || mgr.shutdown()).await;
    app.exit(0);
    Ok(())
}

#[tauri::command]
async fn restart_app(app: AppHandle, manager: State<'_, BackendManager>) -> Result<(), String> {
    let mgr = manager.inner().clone();
    let _ = tauri::async_runtime::spawn_blocking(move || mgr.shutdown()).await;
    app.restart();
}

#[tauri::command]
fn toggle_devtools(app: AppHandle) {
    #[cfg(debug_assertions)]
    if let Some(window) = app.get_webview_window("main") {
        if window.is_devtools_open() {
            window.close_devtools();
        } else {
            window.open_devtools();
        }
    }
    #[cfg(not(debug_assertions))]
    let _ = app;
}

fn is_allowed_webview_navigation(url: &tauri::Url) -> bool {
    if matches!(url.scheme(), "tauri" | "about" | "blob") {
        return true;
    }
    matches!(
        url.host_str(),
        Some("tauri.localhost" | "localhost" | "127.0.0.1")
    )
}

pub fn run() {
    let manager = BackendManager::new();
    let close_guard = CloseGuardState::default();
    let migration_guard = StorageMigrationGuard::default();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(manager.clone())
        .manage(close_guard.clone())
        .manage(migration_guard)
        .invoke_handler(tauri::generate_handler![
            register_close_guard,
            get_window_chrome_info,
            get_backend_status,
            restart_backend,
            hide_to_tray,
            show_main_window,
            confirm_exit,
            restart_app,
            get_data_dir_info,
            change_data_dir,
            cleanup_previous_data_dir,
            dismiss_previous_data_dir,
            toggle_devtools
        ])
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            let main_window_config = app
                .config()
                .app
                .windows
                .first()
                .ok_or("missing main window configuration")?;
            WebviewWindowBuilder::from_config(app.handle(), main_window_config)?
                .decorations(cfg!(target_os = "macos"))
                .browser_accelerator_keys(false)
                .zoom_hotkeys_enabled(false)
                .general_autofill_enabled(false)
                .enable_clipboard_access()
                .on_navigation(is_allowed_webview_navigation)
                .build()?;

            let open_item = MenuItemBuilder::with_id("open", "Open LoRA Studio").build(app)?;
            let quit_item = MenuItemBuilder::with_id("quit", "Quit LoRA Studio").build(app)?;
            let tray_menu = MenuBuilder::new(app)
                .items(&[&open_item, &quit_item])
                .build()?;

            let mut tray_builder = TrayIconBuilder::with_id("main-tray")
                .tooltip("LoRA Studio")
                .menu(&tray_menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "open" => restore_main_window(app),
                    "quit" => {
                        let guard_ready =
                            app.state::<CloseGuardState>().ready.load(Ordering::SeqCst);
                        if !guard_ready || app.emit(APP_CLOSE_REQUESTED_EVENT, "tray").is_err() {
                            app.state::<BackendManager>().shutdown();
                            app.exit(0);
                        }
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        restore_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }

            tray_builder.build(app)?;

            let backend_manager = app.state::<BackendManager>().inner().clone();
            backend_manager.start_async(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let guard_ready = window
                    .app_handle()
                    .state::<CloseGuardState>()
                    .ready
                    .load(Ordering::SeqCst);
                if guard_ready && window.emit(APP_CLOSE_REQUESTED_EVENT, "window").is_ok() {
                    api.prevent_close();
                } else {
                    window.app_handle().state::<BackendManager>().shutdown();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(move |_app_handle, event| {
        if let RunEvent::Exit = event {
            manager.shutdown();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::is_allowed_webview_navigation;

    #[test]
    fn allows_app_and_local_navigation_urls() {
        let allowed = [
            "tauri://localhost",
            "http://tauri.localhost/projects",
            "https://tauri.localhost/projects/abc",
            "http://127.0.0.1:8000/api/training/jobs/1/log",
            "http://localhost:5173/projects",
            "about:blank",
            "blob:http://tauri.localhost/550e8400-e29b-41d4-a716-446655440000",
        ];
        for raw in allowed {
            let url = tauri::Url::parse(raw).expect("valid url");
            assert!(
                is_allowed_webview_navigation(&url),
                "expected url to be allowed: {raw}"
            );
        }
    }

    #[test]
    fn blocks_external_and_file_navigation_urls() {
        let blocked = [
            "https://example.com",
            "http://example.com/path",
            "file:///C:/foo.png",
            "mailto:user@example.com",
        ];
        for raw in blocked {
            let url = tauri::Url::parse(raw).expect("valid url");
            assert!(
                !is_allowed_webview_navigation(&url),
                "expected url to be blocked: {raw}"
            );
        }
    }
}
