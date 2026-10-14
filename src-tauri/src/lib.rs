mod python_manager;
mod commands;
mod history_db;

use history_db::HistoryDb;
use python_manager::{cleanup_all_python_backends, PythonServerState};
use tauri::{Manager, RunEvent, WindowEvent};

pub fn run() {
    // 1. Set global panic hook to ensure Python server is terminated even on fatal crash
    let default_panic_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |panic_info| {
        eprintln!("[Rust Panic Hook] Fatal crash detected! Force terminating Python backend...");
        cleanup_all_python_backends(50021);
        default_panic_hook(panic_info);
    }));

    let python_state = PythonServerState::new(50021);
    let history_db = HistoryDb::new();
    
    // Start Python server on app startup (with lingering process detection & kill)
    let _ = python_state.start_server();

    let app = tauri::Builder::default()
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
            commands::save_file_dialog,
            commands::get_irodori_root,
            commands::set_irodori_root,
            commands::restart_python_server,
            commands::save_generations,
            commands::list_generations,
            commands::delete_generation,
            commands::clear_generations,
            commands::toggle_generation_favorite,
            commands::show_in_folder,
            commands::batch_copy_files,
            commands::get_backend_logs,
            commands::check_speech_cpp_binary,
            commands::set_inference_backend,
        ])
        .setup(|app| {
            let state = app.state::<PythonServerState>();
            state.set_app_handle(app.handle().clone());
            if let Some(window) = app.get_webview_window("main") {
                if let Some(icon) = app.default_window_icon() {
                    let _ = window.set_icon(icon.clone());
                }
            }
            println!("[Tauri App] Setup complete.");
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed = event {
                println!("[Tauri WindowEvent] Window closing, terminating Python backend...");
                let state = window.state::<PythonServerState>();
                state.stop_server();
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    // Run the app with clean exit handling
    app.run(|_app_handle, event| match event {
        RunEvent::Exit | RunEvent::ExitRequested { .. } => {
            println!("[Tauri RunEvent] Application exiting, cleaning up all Python processes...");
            cleanup_all_python_backends(50021);
        }
        _ => {}
    });
}
