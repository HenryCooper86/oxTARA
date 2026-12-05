// oxTARA — Rust backend
// ISO/SAE 21434 threat analysis & risk assessment desktop app.
// Responsibilities: project persistence (`storage`), recoverable deletion (`project_trash`),
// dialog-paired file I/O (`files`), AI provider streaming with cancellation (`ai`),
// OS credential storage (`secrets`), and live OSV/NVD advisory fetch (`advisories`).
#[cfg(target_os = "macos")]
use tauri::Manager;

mod advisories;
mod ai;
#[cfg(feature = "desktop-tests")]
mod desktop_tests;
mod files;
mod project_trash;
mod secrets;
mod storage;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    #[cfg(feature = "desktop-tests")]
    let isolated_root = desktop_tests::IsolatedRoot::from_environment(&context.config().identifier)
        .expect("refusing to start desktop tests without verified storage isolation");
    let builder = tauri::Builder::default().manage(ai::ActiveAiStreams::default());
    #[cfg(feature = "desktop-tests")]
    let builder = builder
        .manage(isolated_root)
        .plugin(tauri_plugin_wdio_webdriver::init());
    #[cfg(target_os = "macos")]
    let builder = builder
        .menu(|app| {
            let menu = tauri::menu::Menu::default(app)?;
            // Cocoa's predefined Quit terminates without a window-close event. Keep
            // the native menu, but route Cmd-Q through the frontend save handler.
            if let Some(tauri::menu::MenuItemKind::Submenu(application)) = menu.items()?.first() {
                if let Some(tauri::menu::MenuItemKind::Predefined(quit)) =
                    application.items()?.last()
                {
                    let title = quit.text()?;
                    application.remove(quit)?;
                    application.append(&tauri::menu::MenuItem::with_id(
                        app,
                        "quit-after-saving",
                        title,
                        true,
                        Some("CmdOrCtrl+Q"),
                    )?)?;
                }
            }
            Ok(menu)
        })
        .on_menu_event(|app, event| {
            if event.id().as_ref() == "quit-after-saving" {
                if let Some(window) = app.get_webview_window("main") {
                    if let Err(error) = window.close() {
                        eprintln!("cannot request window close: {error}");
                    }
                }
            }
        });
    builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            #[cfg(feature = "desktop-tests")]
            desktop_tests::desktop_test_info,
            #[cfg(feature = "desktop-tests")]
            files::write_text_file,
            #[cfg(feature = "desktop-tests")]
            files::read_text_file,
            #[cfg(feature = "desktop-tests")]
            files::write_binary_file,
            #[cfg(feature = "desktop-tests")]
            files::read_binary_file,
            storage::load_settings,
            storage::save_settings,
            storage::list_project_data,
            storage::load_project,
            storage::stored_project_exists,
            storage::save_project,
            project_trash::trash_project,
            project_trash::list_trashed_projects,
            project_trash::restore_trashed_project,
            project_trash::purge_trashed_project,
            files::dialog_save_text_file,
            files::dialog_save_binary_file,
            files::dialog_pick_text_file,
            files::dialog_pick_binary_file,
            advisories::fetch_osv_advisories,
            advisories::fetch_nvd_advisories,
            ai::ai_stream_chat,
            ai::ai_cancel_stream,
            ai::test_provider,
        ])
        .run(context)
        .expect("error while running tauri application");
}
