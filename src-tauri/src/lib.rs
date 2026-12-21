pub mod about_me;
pub mod app_actions;
pub mod app_menu;
pub mod attachments;
pub mod browser;
pub mod calendar;
pub mod capture_window;
pub mod daily;
pub mod dictation;
pub mod git;
pub mod github;
pub mod habits;
pub mod history;
pub mod index;
pub mod lsp;
pub mod markets;
pub mod meeting_note;
pub mod money;
pub mod notes;
pub mod notes_table;
pub mod zoom;
pub mod nudge;
pub mod ollama;
pub mod paths;
pub mod review;
pub mod run;
pub mod search;
pub mod settings;
pub mod share;
pub mod state;
pub mod terminal;
pub mod tray;
pub mod updater;
pub mod watcher;

use tauri::Manager;
use tauri_plugin_global_shortcut::ShortcutState;
use tauri_plugin_window_state::StateFlags;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(terminal::Terminals::default())
        .manage(lsp::LspServers::default())
        .manage(attachments::Tickets::default())
        .manage(watcher::Watchers::default())
        .manage(dictation::ModelState::default())
        .manage(dictation::Dictation::default())
        .manage(habits::ScreenState::default())
        .manage(markets::weather::TodayState::default())
        .manage(markets::news::NewsState::default())
        .manage(markets::summary::SummaryState::default())
        .manage(review::ReviewState::default())
        .manage(calendar::Calendar::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_updater::Builder::new().build())
        // Saves the main window's size, position, maximized and full-screen state to .window-state.json in the app config folder (not the data folder).
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    StateFlags::SIZE
                        | StateFlags::POSITION
                        | StateFlags::MAXIMIZED
                        | StateFlags::FULLSCREEN,
                )
                .with_denylist(&[capture_window::LABEL])
                .build(),
        )
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        capture_window::show(app);
                    }
                })
                .build(),
        )
        .on_page_load(|webview, load| {
            if webview.label() == "main" && load.event() == tauri::webview::PageLoadEvent::Started {
                browser::close_all(webview.app_handle());
            }
        })
        .menu(app_menu::build)
        .on_menu_event(app_menu::on_event)
        .setup(|app| {
            // Must run before any PathGuard is built: guards drop roots that don't exist.
            paths::ensure_data_dirs(&paths::data_dir())?;
            let settings_file = app.path().app_config_dir()?.join("settings.json");
            let loaded = settings::load_settings(&settings_file);
            let project = loaded.project_dir.clone();
            let shortcut = loaded.capture_shortcut.clone();
            let launch_at_login = loaded.launch_at_login;
            app.manage(state::AppState {
                settings: std::sync::Mutex::new(loaded),
                settings_file,
            });
            let _ = watcher::retarget(
                app.handle(),
                watcher::roots(&paths::notes_dir(), project.as_deref()),
            );
            // The index is derived data: if it cannot open, notes still work without search.
            if let Err(e) = index::start(app.handle()) {
                eprintln!("note index unavailable: {e}");
            }
            capture_window::init_shortcut(app.handle(), &shortcut);
            tray::build(app.handle(), launch_at_login)?;
            nudge::start(app.handle().clone());
            let habits_db = habits::db::HabitsDb::open(&paths::data_dir().join("habits.sqlite"));
            if let Err(e) = &habits_db {
                eprintln!("habits unavailable: {e}");
            }
            app.manage(habits::HabitsState {
                db: std::sync::Mutex::new(habits_db),
            });
            habits::recorder::start(app.handle().clone());
            let money_db = money::db::MoneyDb::open(&paths::data_dir().join("money.sqlite"));
            if let Err(e) = &money_db {
                eprintln!("finance unavailable: {e}");
            }
            app.manage(money::MoneyState {
                db: std::sync::Mutex::new(money_db),
            });
            let browser_db =
                browser::db::BrowserDb::open(&paths::data_dir().join("browser.sqlite"));
            if let Err(e) = &browser_db {
                eprintln!("browser tabs unavailable: {e}");
            }
            let off = browser_db.as_ref().ok().and_then(|db| db.data().ok());
            browser::adblock::start(app.handle(), off.map(|d| d.adblock_off).unwrap_or_default());
            app.manage(browser::tabs::BrowserState {
                db: std::sync::Mutex::new(browser_db),
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, position }) =
                event
            {
                attachments::on_drop(window, paths, *position);
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event
                && (window.label() == "main" || window.label() == capture_window::LABEL)
            {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            notes::get_settings,
            settings::set_ai_command,
            settings::set_onboarded,
            updater::update_check, // network: GitHub release only, pinned in tauri.conf.json
            updater::update_install, // network: GitHub release only; verifies signature, restarts
            tray::set_launch_at_login,
            notes::set_project_dir,
            notes::list_dir,
            notes::list_notes,
            notes_table::notes_table,
            meeting_note::meeting_note,
            notes::read_text,
            share::share_note,
            notes::write_text,
            notes::create_note,
            notes::create_note_in_notes_folder,
            notes::create_notes_folder,
            notes::list_notes_folders,
            zoom::set_zoom,
            notes::create_project_file,
            notes::trash_note,
            attachments::attach_bytes,
            attachments::attach_drop,
            attachments::attach_pick,
            attachments::attachment_data,
            attachments::open_attachment,
            search::list_files,
            search::search_code,
            // Read-only note index queries (search, backlinks/similar, map, timeline).
            index::commands::search_thoughts,
            index::commands::note_connections,
            index::commands::thought_graph,
            index::commands::subject_timeline,
            // Notes index, read only: which notes contain the page address (main window only).
            index::commands::notes_with_text,
            // Notes index, read only: captures and edited notes per day (main window only).
            index::commands::review_counts,
            // Weekly review: local model in, notes/Reviews + About me rules out.
            review::review_load,
            review::review_summary,
            review::review_rule,
            // About me note: Rust creates/reads it, the UI opens it as a normal note.
            about_me::about_me_open,
            about_me::about_me_status,
            // Note history: versions kept beside notes/, listed and restored by the UI.
            history::history_list,
            history::history_read,
            history::history_restore,
            daily::capture,
            daily::today_captures,
            daily::today_path,
            terminal::term_spawn,
            terminal::term_write,
            terminal::term_resize,
            terminal::term_kill,
            // Starts local language servers for open code projects (never the data folder); no network from the webview.
            lsp::lsp_start,
            lsp::lsp_send,
            lsp::lsp_stop,
            // Run button: script names from package.json/Cargo.toml/Makefile/*.sh in the project; names only, no network.
            run::run_scripts,
            capture_window::hide_capture,
            capture_window::set_capture_shortcut,
            // Dictation model: status, owner-started download/cancel, delete; dictation + nudge settings.
            dictation::model_status,
            dictation::model_download,
            dictation::model_cancel,
            dictation::model_delete,
            dictation::set_dictation_shortcut,
            dictation::set_nudge,
            dictation::mic_open_settings,
            // Microphone on/off for dictation; only text comes back to the window.
            dictation::dictation_start,
            dictation::dictation_stop,
            // Habits: habit CRUD/marks, screen-time totals, pause, delete a day, block list, front workspace.
            habits::habits_list,
            habits::habit_save,
            habits::habit_archive,
            habits::habit_delete,
            habits::habit_mark,
            habits::habits_data,
            habits::screen_pause,
            habits::screen_delete_day,
            habits::blocklist_get,
            habits::blocklist_set,
            habits::screen_workspace,
            // Finance: purchases, account names, budget. Local SQLite only.
            money::money_data,
            money::money_add,
            money::money_delete,
            money::money_accounts_set,
            money::money_budget_set,
            // Investing: trades in money.sqlite; refresh fetches prices in Rust by ticker only.
            money::invest_data,
            money::invest_add,
            money::invest_delete,
            money::invest_refresh,
            // Weather: city search and forecast fetched in Rust (city name / rounded coordinates only).
            markets::weather::weather_find_city,
            markets::weather::weather_set_cities,
            markets::weather::today_weather,
            // News: public RSS/Atom feeds fetched in Rust from fixed addresses (no personal data in a request).
            markets::news::today_news,
            // Headlines per held stock: Yahoo's per-ticker feed; the only variable sent is a checked ticker symbol.
            markets::news::ticker_news,
            // One-line summary per held stock: the local Ollama model on loopback; public inputs only.
            markets::summary::ticker_summary,
            // Browser: open/place/navigate the child webview; pages themselves get no grants.
            browser::browser_open,
            browser::browser_place,
            browser::browser_go,
            browser::browser_nav,
            browser::browser_close,
            browser::browser_allow_site,
            browser::browser_allow_http,
            browser::browser_focus_main,
            browser::browser_visible,
            browser::tabs::browser_data,
            browser::tabs::browser_space_add,
            browser::tabs::browser_space_rename,
            browser::tabs::browser_space_delete,
            browser::tabs::browser_tab_add,
            browser::tabs::browser_tab_delete,
            browser::tabs::browser_tab_seen,
            browser::tabs::browser_tab_keep,
            browser::tabs::browser_adblock_site,
            browser::tabs::browser_save,
            browser::tabs::browser_page_delete,
            browser::tabs::browser_folder_rename,
            browser::tabs::browser_folder_delete,
            app_menu::menu_browser_keys,
            // Git panel: read-only git in the project folder (allow-list enforced by a test).
            git::git_status,
            git::git_log,
            git::git_ignored,
            git::git_changes,
            // Reads the GitHub login name from gh's config; no token, no network.
            github::github_login,
            // Calendar + Reminders on Today: the Mac's own EventKit store, local only, no network.
            calendar::commands::calendar_status,
            calendar::commands::calendar_request_access,
            calendar::commands::calendar_open_settings,
            calendar::commands::calendar_day,
            calendar::commands::calendar_sources,
            calendar::commands::event_save,
            calendar::commands::event_delete,
            calendar::commands::reminder_save,
            calendar::commands::reminder_list_create,
            calendar::commands::reminder_set_done,
            calendar::commands::reminder_delete,
            calendar::commands::reminders_done,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");
    app.run(|handle, event| match event {
        tauri::RunEvent::Exit => {
            terminal::kill_all(handle);
            lsp::kill_all(handle);
        }
        tauri::RunEvent::Reopen { .. } => tray::show_main(handle),
        _ => {}
    });
}
