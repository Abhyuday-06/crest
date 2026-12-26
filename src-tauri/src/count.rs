//! Kept for compatibility with the IPC contract. The fork sends no usage reports.
#[tauri::command]
pub async fn daily_count() -> bool {
    false
}
