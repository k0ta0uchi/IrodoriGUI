mod python_manager;
mod commands;
mod history_db;

use history_db::HistoryDb;
use python_manager::PythonServerState;

pub fn run() {
    let python_state = PythonServerState::new(50021);
    let history_db = HistoryDb::new();
    // Start Python server on app startup
    let _ = python_state.start_server();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .manage(python_state)
        .manage(history_db)
        .invoke_handler(tauri::generate_handler![
            commands::generate_speech,
            commands::preload_model,
            commands::check_python_status,
            commands::fetch_system_stats,
            commands::fetch_devices,
            commands::copy_audio_file,
            commands::pick_file_dialog,
            commands::get_irodori_root,
            commands::set_irodori_root,
            commands::restart_python_server,
            commands::save_generations,
            commands::list_generations,
            commands::delete_generation,
            commands::clear_generations,
        ])
        .setup(|_app| {
            println!("[Tauri App] Setup complete.");
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
