// Listing the app commands makes Tauri require an explicit `allow-<command>` grant per
// window (capabilities/*.json). Without this list every window could call every command.
const COMMANDS: &[&str] = &[
    "get_settings",
    "set_project_dir",
    "list_dir",
    "list_notes",
    "read_text",
    "write_text",
    "create_note",
    "list_files",
    "search_thoughts",
    "note_connections",
    "thought_graph",
    "subject_timeline",
    "capture",
    "today_captures",
    "today_path",
    "term_spawn",
    "term_write",
    "term_resize",
    "term_kill",
    "hide_capture",
    "set_capture_shortcut",
    "set_launch_at_login",
    "model_status",
    "model_download",
    "model_cancel",
    "model_delete",
    "set_dictation_shortcut",
    "set_nudge",
    "dictation_start",
    "dictation_stop",
    "habits_list",
    "habit_save",
    "habit_archive",
    "habit_mark",
    "habits_data",
    "screen_pause",
    "screen_delete_day",
    "blocklist_get",
    "blocklist_set",
    "screen_workspace",
    "money_data",
    "money_add",
    "money_delete",
    "money_accounts_set",
    "money_budget_set",
];

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("failed to run tauri-build");
}
