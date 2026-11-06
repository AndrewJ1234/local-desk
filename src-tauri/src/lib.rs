pub mod daily;
pub mod notes;
pub mod paths;
pub mod settings;
pub mod state;
pub mod terminal;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(terminal::Terminals::default())
        .setup(|app| {
            // Must run before any PathGuard is built: guards drop roots that don't exist.
            paths::ensure_data_dirs(&paths::data_dir())?;
            let settings_file = app.path().app_config_dir()?.join("settings.json");
            let loaded = settings::load_settings(&settings_file);
            app.manage(state::AppState {
                settings: std::sync::Mutex::new(loaded),
                settings_file,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            notes::get_settings,
            notes::set_project_dir,
            notes::list_dir,
            notes::list_notes,
            notes::read_text,
            notes::write_text,
            notes::create_note,
            daily::capture,
            daily::today_captures,
            daily::today_path,
            terminal::term_spawn,
            terminal::term_write,
            terminal::term_resize,
            terminal::term_kill,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");
    app.run(|handle, event| {
        if let tauri::RunEvent::Exit = event {
            terminal::kill_all(handle);
        }
    });
}
