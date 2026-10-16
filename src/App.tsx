import React, { useState, useEffect, useCallback } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { TTSView } from './views/TTSView';
import { CharactersView } from './views/CharactersView';
import { SettingsView } from './views/SettingsView';
import { HistoryView } from './views/HistoryView';
import { DockedLogTray } from './components/DockedLogTray';
import { AudioPlayer } from './components/AudioPlayer';
import { TutorialModal } from './components/TutorialModal';
import { IntegrationGuideModal } from './components/IntegrationGuideModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import { CandidateAudio, Character, GenerationParams, GenerationRecord, LogMessage, ServerStatus } from './types';
import { openFileDialog } from './utils/dialog';
import { ToastContainer } from './components/Toast';
import { showToast } from './utils/toast';
import { getApiUrl, BACKEND_PORT } from './utils/backendUrl';
import { mergeStoreCharacters } from './utils/characterStoreMerge';

const CHARACTERS_STORAGE_KEY = 'irodori_gui_characters';
const SETTINGS_STORAGE_KEY = 'irodori_gui_settings';

const DEFAULT_PARAMS: GenerationParams = {
  checkpoint: 'Irodori-TTS-v4.1-Small-int8-convrot.safetensors',
  model_device: 'cuda',
  model_precision: 'int8-convrot',
  codec_device: 'cuda',
  codec_precision: 'bf16',
  text: '',
  num_candidates: 1,
  num_steps: 20,
  cfg_scale_text: 3.0,
  cfg_scale_caption: 3.5,
  cfg_scale_speaker: 5.0,
  cfg_guidance_mode: 'independent',
  cfg_min_t: 0.5,
  cfg_max_t: 1.0,
  t_schedule_mode: 'linear',
  sway_coeff: -1.0,
  duration_scale: 1.0,
  seconds: 0,
  max_ref_seconds: 30.0,
  ref_normalize_db: -16.0,
  ref_ensure_max: true,
  trim_tail: true,
  tail_window_size: 20,
  tail_std_threshold: 0.05,
  tail_mean_threshold: 0.1,
  decode_mode: 'sequential',
  context_kv_cache: true,
  max_text_len: 256,
  max_caption_len: 512,
  debug_logs: false,
  preload_model_on_startup: true,
  compile_model: false,
  compile_dynamic: false,
  tea_cache_strength: 0.7,
  tea_cache_cosine_threshold: 0.0,
  tea_cache_warmup_steps: 2,
  tea_cache_max_skip_ratio: 0.5,
  pad_start_ms: 50,
  pad_end_ms: 150,
  inference_backend: 'pytorch',
  speech_cpp_binary: 'speech',
  speech_cpp_model: 'irodori-tts-mf',
  speech_cpp_device: 'vulkan',
  speech_cpp_port: 50022,
};

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<string>('tts');
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [latestCandidates, setLatestCandidates] = useState<CandidateAudio[]>([]);
  const [history, setHistory] = useState<GenerationRecord[]>([]);
  const [logs, setLogs] = useState<LogMessage[]>([]);
  const [targetTtsCharId, setTargetTtsCharId] = useState<string | null>(null);

  const handleSelectCharacterForTTS = (charId: string) => {
    setTargetTtsCharId(charId);
    setActiveTab('tts');
  };

  // Modal states
  const [showInitModal, setShowInitModal] = useState<boolean>(false);
  const [initRootPath, setInitRootPath] = useState<string>('J:\\Irodori-TTS');
  const [isSettingRoot, setIsSettingRoot] = useState<boolean>(false);
  const [showTutorialModal, setShowTutorialModal] = useState<boolean>(false);
  const [showIntegrationGuideModal, setShowIntegrationGuideModal] = useState<boolean>(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState<boolean>(false);

  // Global keydown listener for Shortcuts modal (?)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      const isInput = activeEl?.tagName === 'INPUT' || activeEl?.tagName === 'TEXTAREA';
      if (!isInput && e.key === '?') {
        e.preventDefault();
        setShowShortcutsModal((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Check initial configuration & dismiss splash screen smoothly
  useEffect(() => {
    // Dismiss splash screen smoothly once React mounts
    const splash = document.getElementById('splash-screen');
    if (splash) {
      setTimeout(() => {
        splash.classList.add('fade-out');
        setTimeout(() => splash.remove(), 400);
      }, 100);
    }

    // Override synchronous window.alert with smooth non-blocking Toast
    const originalAlert = window.alert;
    window.alert = (msg: string) => {
      const str = String(msg || '');
      const isError = str.includes('エラー') || str.includes('失敗') || str.includes('Error') || str.includes('警告');
      const isSuccess = str.includes('保存しました') || str.includes('完了') || str.includes('適用しました') || str.includes('作成しました');
      showToast(str, isError ? 'error' : isSuccess ? 'success' : 'info');
    };

    const configured = localStorage.getItem('irodori_gui_root_configured');
    const tutorialCompleted = localStorage.getItem('irodori_tutorial_completed');
    invoke<string>('get_irodori_root')
      .then((currentPath) => {
        if (currentPath) {
          setInitRootPath(currentPath);
        }
        if (!configured) {
          setShowInitModal(true);
        } else if (tutorialCompleted !== 'true') {
          setShowTutorialModal(true);
        }
      })
      .catch((e) => {
        console.error('Failed to get irodori_root:', e);
        setShowInitModal(true);
      });
  }, []);

  const handleConfirmInitRoot = async (pathToSet: string) => {
    if (!pathToSet.trim()) return;
    setIsSettingRoot(true);
    try {
      await invoke('set_irodori_root', { path: pathToSet.trim() });
      localStorage.setItem('irodori_gui_root_configured', 'true');
      setShowInitModal(false);
      addLog(`Irodori-TTS 保存ディレクトリを初期設定しました: ${pathToSet}`, 'success');
      const tutorialCompleted = localStorage.getItem('irodori_tutorial_completed');
      if (tutorialCompleted !== 'true') {
        setShowTutorialModal(true);
      }
    } catch (err: any) {
      alert('初期設定の保存に失敗しました: ' + err);
    } finally {
      setIsSettingRoot(false);
    }
  };

  // Load characters from localStorage
  const [characters, setCharacters] = useState<Character[]>(() => {
    try {
      const saved = localStorage.getItem(CHARACTERS_STORAGE_KEY);
      if (saved) {
        return JSON.parse(saved);
      }
    } catch (e) {
      console.error('Failed to load characters:', e);
    }
    return [
      {
        id: 'default_char_1',
        speaker_id: 0,
        speaker_uuid: 'f47ac10b-58cc-4372-a567-0e02b2c3d479',
        name: 'サンプルキャラクター (落ち着いた女性)',
        ref_wavs: [],
        speaker_embed: '',
        lora_adapter: '',
        caption: '落ち着いた明るい女性の声で、親しみやすく自然に読み上げてください。',
      },
    ];
  });

  // Load Settings params from localStorage
  const [params, setParams] = useState<GenerationParams>(() => {
    try {
      const saved = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        // Auto-migrate legacy 8080 port to default 50022 to avoid conflict with local services like yt-dlp-server
        if (parsed.speech_cpp_port === 8080) {
          parsed.speech_cpp_port = 50022;
        }
        return { ...DEFAULT_PARAMS, ...parsed };
      }
    } catch (e) {
      console.error('Failed to load settings from localStorage:', e);
    }
    return DEFAULT_PARAMS;
  });

  // Saving to the Rust StateStore is held back until its contents have been loaded once,
  // so a save racing the initial load can neither overwrite nor be overwritten by stale data.
  const [storeLoaded, setStoreLoaded] = useState({ characters: false, settings: false });

  // Auto-save Settings params to localStorage & Rust StateStore (which syncs to Python backend)
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(params));
      if (!storeLoaded.settings) return;

      fetch(getApiUrl('/api/set_debug_logs'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !!params.debug_logs }),
      }).catch((e) => console.warn('Debug log sync delayed:', e));

      // Sync settings via Tauri command (persists to Rust StateStore and syncs to Python)
      invoke('save_generation_settings', { settings: params }).catch((e) => {
        console.warn('Settings sync via invoke delayed:', e);
        // Fallback to HTTP sync endpoint if needed
        fetch(getApiUrl('/api/sync_settings'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
        }).catch((err) => console.warn('Settings sync to backend delayed:', err));
      });
    } catch (e) {
      console.error('Failed to auto-save settings:', e);
    }
  }, [params, storeLoaded.settings]);

  // Save characters to localStorage & Rust StateStore (which syncs to Python backend)
  useEffect(() => {
    try {
      localStorage.setItem(CHARACTERS_STORAGE_KEY, JSON.stringify(characters));
      if (!storeLoaded.characters) return;

      // Sync characters via Tauri command (persists to Rust StateStore and syncs to Python)
      invoke('save_characters', { characters }).catch((e) => {
        console.warn('Character sync via invoke delayed:', e);
        // Fallback to HTTP sync endpoint if needed
        fetch(getApiUrl('/api/sync_characters'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(characters),
        }).catch((err) => console.warn('Character sync to backend delayed:', err));
      });
    } catch (e) {
      console.error('Failed to save characters:', e);
    }
  }, [characters, storeLoaded.characters]);

  // Load characters & settings from Rust StateStore on mount. Once loaded, the save effects above
  // write the (merged) state back, which also migrates localStorage-only data into the store.
  useEffect(() => {
    invoke<Character[]>('get_characters')
      .then((rustChars) => {
        if (rustChars && rustChars.length > 0) {
          setCharacters((prev) => mergeStoreCharacters(rustChars, prev));
        }
      })
      .catch((e) => console.warn('Failed to fetch characters from Rust store:', e))
      .finally(() => setStoreLoaded((s) => ({ ...s, characters: true })));

    invoke<any>('get_generation_settings')
      .then((rustSettings) => {
        if (rustSettings && Object.keys(rustSettings).length > 0) {
          setParams((prev) => ({ ...prev, ...rustSettings }));
        }
      })
      .catch((e) => console.warn('Failed to fetch settings from Rust store:', e))
      .finally(() => setStoreLoaded((s) => ({ ...s, settings: true })));
  }, []);

  const [serverStatus, setServerStatus] = useState<ServerStatus>({
    is_running: false,
    port: BACKEND_PORT,
  });

  // Persist inference backend to Rust config for clean next startup (skips PyTorch preload if speech.cpp)
  useEffect(() => {
    if (params.inference_backend) {
      invoke('set_inference_backend', { backend: params.inference_backend }).catch((e) =>
        console.warn('Failed to persist inference_backend to Rust config:', e)
      );
    }
  }, [params.inference_backend]);

  // Re-preload model in the Python server only when PyTorch backend is active and settings change
  useEffect(() => {
    if (!serverStatus.is_running || params.preload_model_on_startup === false || params.inference_backend !== 'pytorch') return;
    const timer = setTimeout(() => {
      invoke('preload_model', {
        params: {
          checkpoint: params.checkpoint,
          model_device: params.model_device,
          model_precision: params.model_precision,
          codec_device: params.codec_device,
          codec_precision: params.codec_precision,
          compile_model: params.compile_model,
          compile_dynamic: params.compile_dynamic,
        },
      }).catch((e) => console.warn('Preload sync failed:', e));
    }, 800);
    return () => clearTimeout(timer);
  }, [
    serverStatus.is_running,
    params.inference_backend,
    params.preload_model_on_startup,
    params.checkpoint,
    params.model_device,
    params.model_precision,
    params.codec_device,
    params.codec_precision,
    params.compile_model,
    params.compile_dynamic,
  ]);

  const addLog = (message: string, level: LogMessage['level'] = 'info') => {
    const newLog: LogMessage = {
      id: Math.random().toString(36).substring(2, 9),
      timestamp: new Date().toLocaleTimeString(),
      level,
      message,
    };
    setLogs((prev) => [...prev, newLog]);
  };

  // Load initial buffered backend logs and subscribe to realtime streaming logs from Python backend
  useEffect(() => {
    let isMounted = true;

    // Fetch initial log ring-buffer from Tauri backend
    invoke<LogMessage[]>('get_backend_logs')
      .then((initialLogs) => {
        if (isMounted && initialLogs && initialLogs.length > 0) {
          setLogs((prev) => {
            const existingIds = new Set(prev.map((l) => l.id));
            const uniqueInitial = initialLogs.filter((l) => !existingIds.has(l.id));
            return [...uniqueInitial, ...prev];
          });
        }
      })
      .catch((e) => console.warn('Failed to get initial backend logs:', e));

    // Listen to real-time logs streamed from Python stdout/stderr
    const unlistenPromise = listen<LogMessage>('backend-log', (event) => {
      if (isMounted && event.payload) {
        setLogs((prev) => {
          // Avoid duplicate logs if any
          if (prev.some((l) => l.id === event.payload.id)) return prev;
          return [...prev, event.payload];
        });
      }
    });

    return () => {
      isMounted = false;
      unlistenPromise.then((unlisten) => unlisten()).catch(() => {});
    };
  }, []);

  // Poll server status
  useEffect(() => {
    addLog('Tauri アプリを起動しました。バックエンドに接続中...');
    // Log only connection changes (the status is polled every 8 s)
    let wasRunning: boolean | null = null;
    const checkStatus = async () => {
      try {
        const status = await invoke<ServerStatus>('check_python_status');
        setServerStatus(status);
        if (status.is_running !== wasRunning) {
          if (status.is_running) {
            const backend = status.server_info?.inference_backend === 'speech_cpp' ? 'speech.cpp' : 'PyTorch';
            addLog(`バックエンドに接続しました（推論エンジン: ${backend}）`, 'success');
          } else if (wasRunning) {
            addLog('バックエンドとの接続が切れました。再接続を待っています...', 'warn');
          }
          wasRunning = status.is_running;
        }
        if (status.server_info?.default_device) {
          setParams((prev) => {
            // Only update device if not explicitly set/saved differently
            if (!localStorage.getItem(SETTINGS_STORAGE_KEY)) {
              return {
                ...prev,
                model_device: status.server_info!.default_device,
                codec_device: status.server_info!.default_device,
              };
            }
            return prev;
          });
        }
      } catch (err) {
        console.error('Status check error:', err);
      }
    };

    checkStatus();
    const interval = setInterval(checkStatus, 8000);
    return () => clearInterval(interval);
  }, []);

  const handleGenerate = async (overrideParams: Partial<GenerationParams>): Promise<CandidateAudio[]> => {
    setIsGenerating(true);
    const fullParams = { ...params, ...overrideParams };
    addLog(`音声合成処理を開始します: "${fullParams.text.substring(0, 20)}..."`, 'info');

    try {
      const response = await invoke<any>('generate_speech', { params: fullParams });
      
      if (response && response.status === 'success') {
        const paths: string[] = response.output_paths || [];
        addLog(`音声合成に成功しました (${paths.length} 件生成)`, 'success');

        const newCandidates: CandidateAudio[] = paths.map((path, idx) => ({
          id: Math.random().toString(36).substring(2, 9),
          path,
          timestamp: new Date().toLocaleTimeString(),
          text: fullParams.text,
          caption: fullParams.caption,
          mode: fullParams.caption ? 'voicedesign' : 'tts',
        }));

        setLatestCandidates(newCandidates);

        // Persist all executed generations to SQLite (survives tab switches & restarts)
        const records: GenerationRecord[] = newCandidates.map((cand) => ({
          id: cand.id,
          timestamp: new Date().toISOString(),
          text: cand.text,
          caption: cand.caption ?? null,
          mode: cand.mode,
          path: cand.path,
          params_json: JSON.stringify(fullParams),
        }));
        try {
          await invoke('save_generations', { records });
          setHistory((prev) => [...records, ...prev]);
        } catch (e) {
          addLog(`履歴の保存に失敗しました: ${e}`, 'error');
        }
        setIsGenerating(false);
        return newCandidates;
      } else {
        const errorMsg = response?.error || '不明なエラーが発生しました';
        addLog(`生成エラー: ${errorMsg}`, 'error');
        alert('生成エラー: ' + errorMsg);
      }
    } catch (err: any) {
      addLog(`通信/推論エラー: ${err}`, 'error');
      alert('推論エラー: ' + err);
    } finally {
      setIsGenerating(false);
    }
    return [];
  };

  // Load persisted generation history from SQLite on startup
  useEffect(() => {
    invoke<GenerationRecord[]>('list_generations', { limit: 200 })
      .then((records) => {
        if (Array.isArray(records)) {
          setHistory(records);
        }
      })
      .catch((e) => console.error('Failed to load generation history:', e));
  }, []);

  const handleDeleteHistoryItem = useCallback(async (id: string) => {
    setHistory((prev) => prev.filter((r) => r.id !== id));
    try {
      await invoke('delete_generation', { id });
    } catch (e) {
      console.error('Failed to delete generation:', e);
    }
  }, []);

  const handleClearHistory = useCallback(async () => {
    setHistory([]);
    try {
      await invoke('clear_generations');
    } catch (e) {
      console.error('Failed to clear history:', e);
    }
  }, []);

  // Text & Settings Restoration state from History
  const [ttsRestoreData, setTtsRestoreData] = useState<{ text: string; caption?: string } | null>(null);
  const [ttsAppendData, setTtsAppendData] = useState<
    { text: string; caption?: string; speakerId?: number } | { text: string; caption?: string; speakerId?: number }[] | null
  >(null);

  const handleRestoreFromHistory = useCallback((record: GenerationRecord) => {
    try {
      if (record.params_json) {
        const parsed = JSON.parse(record.params_json);
        setParams((prev) => ({ ...prev, ...parsed }));
      }
    } catch (e) {
      console.warn('Failed to parse params_json from history record:', e);
    }

    setTtsRestoreData({
      text: record.text,
      caption: record.caption || '',
    });
    setActiveTab('tts');
    addLog(`履歴から設定・テキストを復元しました: "${record.text.substring(0, 15)}..."`, 'success');
  }, []);

  const handleAppendToScript = useCallback((record: GenerationRecord) => {
    let speakerId: number | undefined;
    try {
      if (record.params_json) {
        const parsed = JSON.parse(record.params_json);
        if (parsed.speaker_id !== undefined) speakerId = Number(parsed.speaker_id);
      }
    } catch (e) {
      console.warn('Failed to parse params_json for speaker_id:', e);
    }

    setTtsAppendData({
      text: record.text,
      caption: record.caption || undefined,
      speakerId,
    });
    setActiveTab('tts');
    addLog(`履歴から台本にセリフを追加しました: "${record.text.substring(0, 15)}..."`, 'success');
  }, []);

  const handleAppendMultipleToScript = useCallback((records: GenerationRecord[]) => {
    if (!records || records.length === 0) return;
    const items = records.map((record) => {
      let speakerId: number | undefined;
      try {
        if (record.params_json) {
          const parsed = JSON.parse(record.params_json);
          if (parsed.speaker_id !== undefined) speakerId = Number(parsed.speaker_id);
        }
      } catch (e) {
        console.warn('Failed to parse params_json for speaker_id:', e);
      }
      return {
        text: record.text,
        caption: record.caption || undefined,
        speakerId,
      };
    });

    setTtsAppendData(items);
    setActiveTab('tts');
    addLog(`履歴から台本に ${items.length} 件のセリフを一括追加しました`, 'success');
  }, []);

  return (
    <div className="app-container">
      {/* Modern Sidebar Navigation */}
      <Sidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        serverRunning={serverStatus.is_running}
      />

      <div className="main-wrapper">
        <Header
          activeTab={activeTab}
          status={serverStatus}
          onOpenTutorial={() => setShowTutorialModal(true)}
          onOpenIntegrationGuide={() => setShowIntegrationGuideModal(true)}
          onOpenShortcuts={() => setShowShortcutsModal(true)}
        />

        <div className="content-area">
          {/* All views stay mounted so their state survives tab switches;
              inactive tabs are simply hidden via display:none. */}
          <div style={{ display: activeTab === 'tts' ? 'block' : 'none' }}>
            <TTSView
              onGenerate={handleGenerate}
              isGenerating={isGenerating}
              characters={characters}
              setCharacters={setCharacters}
              onNavigateToCharacters={() => setActiveTab('characters')}
              params={params}
              setParams={setParams}
              onNavigateToSettings={() => setActiveTab('settings')}
              restoreData={ttsRestoreData}
              onClearRestoreData={() => setTtsRestoreData(null)}
              appendData={ttsAppendData}
              onClearAppendData={() => setTtsAppendData(null)}
              targetCharacterId={targetTtsCharId}
              onClearTargetCharacterId={() => setTargetTtsCharId(null)}
            />
          </div>

          <div style={{ display: activeTab === 'characters' ? 'block' : 'none' }}>
            <CharactersView
              characters={characters}
              setCharacters={setCharacters}
              onSelectForTTS={handleSelectCharacterForTTS}
            />
          </div>

          <div style={{ display: activeTab === 'settings' ? 'block' : 'none' }}>
            <SettingsView
              params={params}
              setParams={setParams}
              status={serverStatus}
              onOpenTutorial={() => setShowTutorialModal(true)}
              onOpenIntegrationGuide={() => setShowIntegrationGuideModal(true)}
            />
          </div>

          <div style={{ display: activeTab === 'history' ? 'block' : 'none' }}>
            <HistoryView
              history={history}
              setHistory={setHistory}
              onDelete={handleDeleteHistoryItem}
              onClear={handleClearHistory}
              onRestore={handleRestoreFromHistory}
              onAppendToScript={handleAppendToScript}
              onAppendMultipleToScript={handleAppendMultipleToScript}
              characters={characters}
              setCharacters={setCharacters}
              onNavigateToCharacters={() => setActiveTab('characters')}
            />
          </div>

          {/* 最新の生成結果プレビュー */}
          {latestCandidates.length > 0 && activeTab !== 'history' && (
            <div className="glass-panel" style={{ marginTop: '10px' }}>
              <h4 style={{ fontSize: '14px', fontWeight: 600, color: 'var(--accent-purple)' }}>
                最新の合成結果
              </h4>
              {latestCandidates.map((cand, i) => (
                <AudioPlayer key={cand.id} candidate={cand} index={i} />
              ))}
            </div>
          )}
        </div>

        {/* 画面下部ドッキング型システムログトレイ (常駐・ドラッグリサイズ・検索・色分け・自動追従) */}
        <DockedLogTray logs={logs} onClearLogs={() => setLogs([])} />
      </div>

      {/* 初回起動時 Irodori-TTS ディレクトリ設定モーダル */}
      {showInitModal && (
        <div
          style={{
            position: 'fixed',
            top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(8, 9, 10, 0.85)',
            backdropFilter: 'blur(10px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 99998,
            padding: '20px',
          }}
        >
          <div
            className="glass-panel"
            style={{
              width: '100%',
              maxWidth: '540px',
              padding: '28px',
              display: 'flex',
              flexDirection: 'column',
              gap: '18px',
              background: 'var(--color-obsidian)',
              border: '1px solid var(--color-graphite)',
              borderRadius: 'var(--radius-cards)',
              boxShadow: '0 24px 60px rgba(0,0,0,0.7)',
            }}
          >
            <div style={{ fontSize: '18px', fontWeight: 600, color: 'var(--color-paper)' }}>
              🌸 初回セットアップ: Irodori-TTS フォルダの確認
            </div>

            <div style={{ fontSize: '13px', color: 'var(--color-mist)', lineHeight: 1.6 }}>
              Irodori-TTS のモデルや Python 仮想環境が保存されているフォルダを指定してください。
              （環境設定タブからいつでも変更・再設定可能です）
            </div>

            <div>
              <div className="input-label" style={{ marginBottom: '6px' }}>Irodori-TTS フォルダ パス</div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  className="styled-input"
                  value={initRootPath}
                  onChange={(e) => setInitRootPath(e.target.value)}
                  placeholder="例: J:\Irodori-TTS"
                  style={{ flex: 1 }}
                />
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={async () => {
                    const paths = await openFileDialog({
                      title: 'Irodori-TTS 保存フォルダを選択',
                      directory: true,
                      multiple: false,
                    });
                    if (paths.length > 0) {
                      setInitRootPath(paths[0]);
                    }
                  }}
                >
                  参照...
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '10px' }}>
              <button
                type="button"
                className="btn-primary"
                style={{ width: '100%', padding: '12px' }}
                disabled={isSettingRoot || !initRootPath.trim()}
                onClick={() => handleConfirmInitRoot(initRootPath)}
              >
                <span>{isSettingRoot ? '設定中・エンジン起動中...' : 'このフォルダで開始する'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 初回チュートリアルモーダル */}
      <TutorialModal
        isOpen={showTutorialModal}
        onClose={() => setShowTutorialModal(false)}
      />

      {/* 外部ソフト連携ガイドモーダル */}
      <IntegrationGuideModal
        isOpen={showIntegrationGuideModal}
        onClose={() => setShowIntegrationGuideModal(false)}
        isRunning={serverStatus.is_running}
      />

      {/* キーボードショートカット一覧モーダル */}
      <ShortcutsModal
        isOpen={showShortcutsModal}
        onClose={() => setShowShortcutsModal(false)}
      />

      {/* 非同期トースト通知 */}
      <ToastContainer />
    </div>
  );
};
