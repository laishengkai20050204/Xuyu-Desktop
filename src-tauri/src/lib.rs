mod local_browser;
mod local_tools;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            local_tools::get_local_env,
            local_tools::run_local_tool,
            local_tools::read_local_file_preview,
            local_tools::list_local_dir,
            local_tools::reveal_local_path,
            local_tools::stat_local_file,
            local_tools::read_local_file_bytes
        ])
        .run(tauri::generate_context!())
        .expect("error while running Xuyu Desktop");
}
