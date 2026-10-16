mod python_manager;
mod commands;
mod history_db;
mod local_api;
mod process_guard;
mod server;
mod speech_cpp;
mod speech_cpp_updater;
mod state_store;
mod support_api;
mod voicevox;
mod wav_tools;

use history_db::HistoryDb;
use python_manager::{cleanup_all_python_backends, kill_processes_on_port, PythonServerState, PUBLIC_PORT, PYTHON_PORT};
use server::{start_proxy_server, ProxyServerState};
use speech_cpp::SpeechCppSupervisor;
use state_store::StateStore;
use tauri::{Manager, RunEvent, WindowEvent};

pub fn run() {
    // 1. Set global panic hook to ensure Python server is terminated even on fatal crash
    let default_panic_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |panic_info| {
        eprintln!("[Rust Panic Hook] Fatal crash detected! Force terminating Python backend...");
        cleanup_all_python_backends(PYTHON_PORT);
        default_panic_hook(panic_info);
    }));

    let python_state = PythonServerState::new(PYTHON_PORT, PUBLIC_PORT);
    let history_db = HistoryDb::new();
    let state_store = StateStore::new();
    let speech_cpp = SpeechCppSupervisor::new();
    
    // A previous instance that crashed may still hold the public port; only listeners are killed,
    // so clients connected to 50021 (YMM4, OneComme) are left alone.
    kill_processes_on_port(PUBLIC_PORT);

    // The Python worker runs only while PyTorch is selected (with lingering process detection & kill)
    let startup_backend = {
        let cfg = python_state.config.lock().map(|c| c.clone()).unwrap_or_default();
        python_manager::selected_backend(&state_store, &cfg)
    };
    if startup_backend != "speech_cpp" && python_state.start_server().is_ok() {
        python_manager::push_state_when_ready(PYTHON_PORT, state_store.clone());
    }

    // Setup Axum reverse proxy: listen on PUBLIC_PORT (50021) and forward to Python on PYTHON_PORT (50030)
    let (proxy_shutdown_tx, proxy_shutdown_rx) = tokio::sync::oneshot::channel();
    let proxy_state = ProxyServerState::new(proxy_shutdown_tx);
    let proxy_store = state_store.clone();
    let proxy_speech_cpp = speech_cpp.clone();

    // Compile / register character voices in the background when speech.cpp is the active backend
    speech_cpp.schedule_voice_sync(state_store.get_characters(), state_store.get_settings());

    tauri::async_runtime::spawn(async move {
        if let Err(e) = start_proxy_server(PUBLIC_PORT, PYTHON_PORT, proxy_store, proxy_speech_cpp, proxy_shutdown_rx).await {
            eprintln!("[Rust Axum Proxy] Server error: {}", e);
        }
    });

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .manage(python_state)
        .manage(history_db)
        .manage(proxy_state)
        .manage(state_store)
        .manage(speech_cpp.clone())
        .invoke_handler(tauri::generate_handler![
            commands::generate_speech,
            commands::preload_model,
            commands::check_python_status,
            commands::fetch_system_stats,
            commands::fetch_devices,
            commands::copy_audio_file,
            commands::write_data_url_audio,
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
            commands::get_characters,
            commands::save_characters,
            commands::get_generation_settings,
            commands::save_generation_settings,
            commands::save_text_file,
            commands::batch_export_audio,
        ])
        .setup(|app| {
            let state = app.state::<PythonServerState>();
            state.set_app_handle(app.handle().clone());
            let handle = app.handle().clone();
            python_manager::register_worker_hook(move |backend| {
                let store = handle.state::<std::sync::Arc<StateStore>>();
                handle.state::<PythonServerState>().ensure_for_backend(backend, store.inner());
            });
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
                let p_state = window.state::<PythonServerState>();
                p_state.stop_server();
                let proxy_state = window.state::<ProxyServerState>();
                proxy_state.stop();
                let speech_state = window.state::<std::sync::Arc<SpeechCppSupervisor>>();
                speech_state.stop_server();
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    // Run the app with clean exit handling
    app.run(|app_handle, event| match event {
        RunEvent::Exit | RunEvent::ExitRequested { .. } => {
            println!("[Tauri RunEvent] Application exiting, cleaning up all Python and speech.cpp processes...");
            cleanup_all_python_backends(PYTHON_PORT);
            app_handle.state::<std::sync::Arc<SpeechCppSupervisor>>().stop_server();
        }
        _ => {}
    });
}
