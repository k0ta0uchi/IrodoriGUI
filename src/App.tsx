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
import { ToastContainer } from './components/Toast';
import { showToast } from './utils/toast';
import { getApiUrl, BACKEND_PORT } from './utils/backendUrl';
import { mergeStoreCharacters } from './utils/characterStoreMerge';
import { AppTheme, applyTheme, loadSavedTheme } from './utils/theme';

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
  cfg_scale_voice_caption: 3.0,
  cfg_scale_tag: 5.0,
  cfg_guidance_mode: 'independent',
  cfg_min_t: 0.5,
  cfg_max_t: 1.0,
  cfg_min_t_voice_caption: 0.7,
  cfg_min_t_instructions: 0.7,
  cfg_min_t_tag: 0.7,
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
  inference_backend: 'speech_cpp',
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

    const tutorialCompleted = localStorage.getItem('irodori_tutorial_completed');
    if (tutorialCompleted !== 'true') {
      setShowTutorialModal(true);
    }
  }, []);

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
        const status = await invoke<ServerStatus>('check_server_status');
        setServerStatus(status);
        if (status.is_running !== wasRunning) {
          if (status.is_running) {
            addLog('バックエンドに接続しました（推論エンジン: speech.cpp）', 'success');
          } else if (wasRunning) {
            addLog('バックエンドとの接続が切れました。再接続を待っています...', 'warn');
          }
          wasRunning = status.is_running;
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

  const [theme, setTheme] = useState<AppTheme>(() => loadSavedTheme());

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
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
          theme={theme}
          onToggleTheme={handleToggleTheme}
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
