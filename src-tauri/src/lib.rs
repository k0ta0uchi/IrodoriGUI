pub mod backend_log;
pub mod commands;
pub mod history_db;
mod local_api;
pub mod mcp;
mod process_guard;
mod server;
pub mod speech_cpp;
mod speech_cpp_updater;
mod state_store;
mod support_api;
mod voicevox;
mod wav_tools;

use backend_log::{kill_processes_on_port, set_log_app_handle, PUBLIC_PORT};
use history_db::HistoryDb;
use server::{start_server, ApiServerState};
use speech_cpp::SpeechCppSupervisor;
use state_store::StateStore;
use tauri::{Manager, RunEvent, WindowEvent};

pub fn run() {
    let history_db = HistoryDb::new();
    let state_store = StateStore::new();
    let speech_cpp = SpeechCppSupervisor::new();

    // A previous instance that crashed may still hold the public port; only listeners are killed,
    // so clients connected to 50021 (YMM4, OneComme) are left alone.
    kill_processes_on_port(PUBLIC_PORT);

    // Setup Axum API server on PUBLIC_PORT (50021)
    let (server_shutdown_tx, server_shutdown_rx) = tokio::sync::oneshot::channel();
    let api_server_state = ApiServerState::new(server_shutdown_tx);
    let server_store = state_store.clone();
    let server_speech_cpp = speech_cpp.clone();

    // Compile / register character voices in the background
    speech_cpp.schedule_voice_sync(state_store.get_characters(), state_store.get_settings());

    tauri::async_runtime::spawn(async move {
        if let Err(e) = start_server(PUBLIC_PORT, server_store, server_speech_cpp, server_shutdown_rx).await {
            eprintln!("[Rust Axum Server] Server error: {}", e);
        }
    });

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .manage(history_db)
        .manage(api_server_state)
        .manage(state_store)
        .manage(speech_cpp.clone())
        .invoke_handler(tauri::generate_handler![
            commands::generate_speech,
            commands::check_server_status,
            commands::fetch_system_stats,
            commands::copy_audio_file,
            commands::write_data_url_audio,
            commands::pick_file_dialog,
            commands::save_file_dialog,
            commands::save_generations,
            commands::list_generations,
            commands::delete_generation,
            commands::clear_generations,
            commands::toggle_generation_favorite,
            commands::show_in_folder,
            commands::batch_copy_files,
            commands::get_backend_logs,
            commands::get_mcp_binary_path,
            commands::check_speech_cpp_binary,
            commands::get_characters,
            commands::save_characters,
            commands::get_generation_settings,
            commands::save_generation_settings,
            commands::save_text_file,
            commands::batch_export_audio,
        ])
        .setup(|app| {
            set_log_app_handle(app.handle().clone());
            if let Some(window) = app.get_webview_window("main") {
                if let Some(icon) = app.default_window_icon() {
                    let _ = window.set_icon(icon.clone());
                }
            }
            println!("[Tauri App] Setup complete (speech.cpp native backend).");
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed = event {
                println!("[Tauri WindowEvent] Window closing, terminating speech.cpp backend...");
                let api_state = window.state::<ApiServerState>();
                api_state.stop();
                let speech_state = window.state::<std::sync::Arc<SpeechCppSupervisor>>();
                speech_state.stop_server();
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| match event {
        RunEvent::Exit | RunEvent::ExitRequested { .. } => {
            println!("[Tauri RunEvent] Application exiting, stopping speech.cpp server...");
            app_handle.state::<std::sync::Arc<SpeechCppSupervisor>>().stop_server();
        }
        _ => {}
    });
}
