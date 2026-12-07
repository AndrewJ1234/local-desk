use serde::Serialize;
use tauri::AppHandle;
use tauri_plugin_updater::UpdaterExt;

#[derive(Serialize)]
pub struct UpdateInfo {
    pub version: String,
    pub notes: Option<String>,
}

fn info(version: &str, body: Option<&str>) -> UpdateInfo {
    UpdateInfo {
        version: version.to_string(),
        notes: body.filter(|b| !b.trim().is_empty()).map(str::to_string),
    }
}

#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    let update = app
        .updater()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())?;
    Ok(update.map(|u| info(&u.version, u.body.as_deref())))
}

#[tauri::command]
pub async fn update_install(app: AppHandle) -> Result<(), String> {
    let update = app
        .updater()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())?
        .ok_or("no update")?;
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|e| e.to_string())?;
    app.restart()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn info_from_update_fields() {
        let i = info("1.2.3", Some("fixes"));
        assert_eq!((i.version.as_str(), i.notes.as_deref()), ("1.2.3", Some("fixes")));
        assert_eq!(info("1", Some("  \n")).notes, None);
        assert_eq!(info("1", Some("")).notes, None);
        assert_eq!(info("1", None).notes, None);
    }
}
