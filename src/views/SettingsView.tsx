import React, { useEffect, useState } from 'react';
import {
  Cpu,
  Terminal,
  Folder,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  ExternalLink,
  Sparkles,
  Zap,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Sliders,
  Bug,
  Dices,
  Mic,
  Volume2,
  Clock,
  Activity,
  Layers,
  ShieldCheck,
  Flame,
  Bot,
  Copy,
  Check,
  Download,
  Upload,
  Trash2,
  RefreshCw,
  Bell,
} from 'lucide-react';
import { GenerationParams, ServerStatus, BackendType } from '../types';
import { invoke } from '@tauri-apps/api/core';
import { openFileDialog, saveFileDialog } from '../utils/dialog';
import { exportSettingsToJson, importSettingsFromJson } from '../utils/settingsBackup';
import { getNavigateAfterRegister, setNavigateAfterRegister } from '../utils/characterRegistration';
import { getApiUrl, getFileUrl, BACKEND_PORT } from '../utils/backendUrl';
import { saveTextFile } from '../utils/fileIo';
import {
  SPEECH_CPP_MODEL_CHOICES,
  SpeechCppModelChoice,
  speechCppModelChoice,
  speechCppSamplingSummary,
} from '../utils/speechCppModels';
import {
  DEFAULT_GENERATION_PARAMS,
  isParamModified,
  getModifiedParamKeys,
  resetSingleParam,
  formatDefaultValue,
} from '../utils/paramsDiff';
import {
  BackendFeature,
  isFeatureSupported,
  getFeatureDisabledReason,
} from '../utils/backendCapabilities';

interface SettingsViewProps {
  params: GenerationParams;
  setParams: React.Dispatch<React.SetStateAction<GenerationParams>>;
  status: ServerStatus;
  onOpenTutorial?: () => void;
  onOpenIntegrationGuide?: () => void;
}

const DEFAULT_SETTINGS_PARAMS = DEFAULT_GENERATION_PARAMS;

export const SettingsView: React.FC<SettingsViewProps> = ({
  params,
  setParams,
  status,
  onOpenTutorial,
  onOpenIntegrationGuide,
}) => {
  const [irodoriRoot, setIrodoriRoot] = useState<string>('');
  const [isSavingRoot, setIsSavingRoot] = useState<boolean>(false);
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);
  const [outputDir, setOutputDir] = useState<string>(() => {
    return localStorage.getItem('irodori_gui_output_dir') || '';
  });
  const [mcpCopied, setMcpCopied] = useState<string | null>(null);
  const [navigateAfterRegister, setNavigateAfterRegisterState] = useState<boolean>(() => getNavigateAfterRegister());

  // Parameter modification tracking and quick resets
  const modifiedParamKeys = getModifiedParamKeys(params);

  const renderParamResetBadge = (key: keyof GenerationParams) => {
    if (!isParamModified(key, params)) return null;
    const defVal = formatDefaultValue(key);
    return (
      <button
        type="button"
        className="btn-ghost"
        onClick={() => setParams((prev) => resetSingleParam(prev, key))}
        title={`初期値 (${defVal}) に戻す`}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '3px',
          fontSize: '10px',
          padding: '1px 6px',
          borderRadius: '4px',
          background: 'rgba(0, 245, 212, 0.12)',
          color: 'var(--color-signal-teal)',
          border: '1px solid rgba(0, 245, 212, 0.3)',
          cursor: 'pointer',
          marginLeft: '6px',
        }}
      >
        <RotateCcw size={9} />
        <span>初期値: {defVal}</span>
      </button>
    );
  };

  const renderDisabledFeatureBadge = (feature: BackendFeature) => {
    const currentBackend: BackendType = params.inference_backend || 'pytorch';
    if (isFeatureSupported(currentBackend, feature)) return null;
    const reason = getFeatureDisabledReason(currentBackend, feature);
    return (
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
          fontSize: '10px',
          padding: '2px 6px',
          borderRadius: '4px',
          background: 'rgba(255, 180, 0, 0.12)',
          color: '#ffb400',
          border: '1px solid rgba(255, 180, 0, 0.3)',
          marginLeft: '6px',
        }}
        title={reason || 'speech.cpp バックエンドでは未対応です（設定値は保持されます）'}
      >
        <AlertCircle size={10} />
        <span>speech.cpp 未対応 (値保持)</span>
      </span>
    );
  };

  const handleCopyMcpConfig = (clientType: 'claude' | 'cursor' | 'antigravity') => {
    // Determine path to mcp_server.py
    const serverPath = 'C:\\\\Workspace\\\\IrodoriGUI\\\\python_backend\\\\mcp_server.py';
    let configStr = '';

    if (clientType === 'claude') {
      configStr = JSON.stringify(
        {
          mcpServers: {
            'irodori-tts': {
              command: 'python',
              args: [serverPath],
              env: {
                PYTHONIOENCODING: 'utf-8',
              },
            },
          },
        },
        null,
        2
      );
    } else if (clientType === 'cursor') {
      configStr = JSON.stringify(
        {
          name: 'irodori-tts',
          type: 'stdio',
          command: 'python',
          args: [serverPath],
        },
        null,
        2
      );
    } else {
      // antigravity / cline / generic
      configStr = JSON.stringify(
        {
          'irodori-tts': {
            command: 'python',
            args: [serverPath],
            env: {
              PYTHONIOENCODING: 'utf-8',
            },
          },
        },
        null,
        2
      );
    }

    navigator.clipboard.writeText(configStr).then(() => {
      setMcpCopied(clientType);
      setTimeout(() => setMcpCopied(null), 2500);
    });
  };

  useEffect(() => {
    invoke<string>('get_irodori_root')
      .then((path) => setIrodoriRoot(path || ''))
      .catch((e) => console.error('Failed to get irodori_root:', e));
  }, []);

  const handleSelectRootFolder = async () => {
    const paths = await openFileDialog({
      title: 'Irodori-TTS 保存フォルダを選択',
      directory: true,
      multiple: false,
    });
    if (paths.length > 0) {
      setIrodoriRoot(paths[0]);
    }
  };

  const handleSaveRootFolder = async (pathToSave: string) => {
    if (!pathToSave.trim()) return;
    setIsSavingRoot(true);
    try {
      await invoke('set_irodori_root', { path: pathToSave.trim() });
      localStorage.setItem('irodori_gui_root_configured', 'true');
      alert('Irodori-TTS ディレクトリを更新し、Python エンジンを再起動しました！');
    } catch (e: any) {
      alert('設定保存エラー: ' + e);
    } finally {
      setIsSavingRoot(false);
    }
  };

  const handleSelectOutputDir = async () => {
    const paths = await openFileDialog({
      title: '音声ファイルの保存先フォルダを選択',
      directory: true,
      multiple: false,
    });
    if (paths.length > 0) {
      setOutputDir(paths[0]);
      localStorage.setItem('irodori_gui_output_dir', paths[0]);
    }
  };

  const [isPurgingVram, setIsPurgingVram] = useState<boolean>(false);

  const handlePurgeVram = async () => {
    if (isPurgingVram) return;
    setIsPurgingVram(true);
    try {
      const res = await fetch(getApiUrl('/api/purge_vram'), { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        alert('メモリ解放エラー: ' + (data.error || `HTTP ${res.status}`));
        return;
      }
      alert('GPUメモリとシステムキャッシュを解放しました。\n' + (data.message || ''));
    } catch (e: any) {
      alert('メモリ解放エラー: ' + e);
    } finally {
      setIsPurgingVram(false);
    }
  };

  const handleExportSettings = async () => {
    const targetPath = await saveFileDialog({
      title: '設定ファイルをエクスポート',
      defaultName: 'irodori_settings.json',
      filterName: 'JSON Files',
      extensions: ['json'],
    });
    if (!targetPath) return;

    const content = exportSettingsToJson(params);
    try {
      const data = await saveTextFile(targetPath, content);
      if (data.status === 'success') {
        alert('設定を保存しました:\n' + targetPath);
      } else {
        alert('保存エラー: ' + (data.error || '不明なエラー'));
      }
    } catch (e: any) {
      alert('通信エラー: ' + e);
    }
  };

  const handleImportSettings = async () => {
    const paths = await openFileDialog({
      title: '設定ファイルをインポート',
      filterName: 'JSON Files',
      extensions: ['json'],
      multiple: false,
    });
    if (!paths || paths.length === 0) return;

    try {
      const res = await fetch(getFileUrl(paths[0]));
      const content = await res.text();
      const imported = importSettingsFromJson(content);
      if (imported) {
        setParams((prev) => ({ ...prev, ...imported }));
        alert('設定をインポートしました:\n' + paths[0]);
      } else {
        alert('有効な設定JSONファイルではありません。');
      }
    } catch (e: any) {
      alert('読み込みエラー: ' + e);
    }
  };

  const handleResetDefaults = () => {
    if (window.confirm('すべての推論パラメータを推奨デフォルト値に戻しますか？')) {
      setParams({
        ...params,
        ...DEFAULT_SETTINGS_PARAMS,
      });
      alert('推奨デフォルト設定に戻しました。');
    }
  };

  const devices = status.server_info?.devices || ['cuda', 'cpu'];
  const serverPrecisions = status.server_info?.default_precisions || [];
  const availablePrecisions = Array.from(
    new Set(['int8-convrot', 'bf16', 'fp32', 'int8', ...serverPrecisions])
  );

  const handleChange = (key: keyof GenerationParams, value: any) => {
    setParams((prev) => ({ ...prev, [key]: value }));
  };

  const handleBrowseCheckpoint = async () => {
    const paths = await openFileDialog({
      title: 'Model Checkpoint を選択',
      filterName: 'Model Checkpoint',
      extensions: ['safetensors', 'pt'],
      multiple: false,
    });
    if (paths.length > 0) {
      handleChange('checkpoint', paths[0]);
    }
  };

  const handleBrowseLora = async () => {
    const paths = await openFileDialog({
      title: 'LoRA ディレクトリを選択',
      directory: true,
      multiple: false,
    });
    if (paths.length > 0) {
      handleChange('lora_adapter', paths[0]);
    }
  };

  const handleBrowseSpeechCppBinary = async () => {
    const paths = await openFileDialog({
      title: 'speech.cpp 実行ファイル (speech.exe) を選択',
      filterName: 'Executable Files',
      extensions: ['exe', '*'],
      multiple: false,
    });
    if (paths && paths.length > 0) {
      handleChange('speech_cpp_binary', paths[0]);
      checkSpeechCppUpdate(paths[0]);
    }
  };

  // speech.cpp update management state
  const [speechUpdate, setSpeechUpdate] = useState<{
    status: 'idle' | 'checking' | 'downloading' | 'up_to_date' | 'update_available' | 'not_installed' | 'error';
    is_installed: boolean;
    installed_version: string | null;
    installed_binary: string | null;
    latest_version: string | null;
    has_update: boolean;
    published_at: string | null;
    asset_name: string | null;
    asset_size_mb: number | null;
    download_url: string | null;
    release_notes: string | null;
    error: string | null;
    successMessage: string | null;
  }>({
    status: 'idle',
    is_installed: false,
    installed_version: null,
    installed_binary: null,
    latest_version: null,
    has_update: false,
    published_at: null,
    asset_name: null,
    asset_size_mb: null,
    download_url: null,
    release_notes: null,
    error: null,
    successMessage: null,
  });

  // ローカルバイナリの存在をRustネイティブでミリ秒即座に判定
  const probeLocalSpeechCpp = async (binaryPathOverride?: string) => {
    try {
      const binToQuery = binaryPathOverride !== undefined ? binaryPathOverride : (params.speech_cpp_binary || 'speech');
      const local = await invoke<{
        is_installed: boolean;
        installed_version: string | null;
        installed_binary: string | null;
      }>('check_speech_cpp_binary', { binaryPath: binToQuery });

      if (local && local.is_installed) {
        setSpeechUpdate((prev) => ({
          ...prev,
          is_installed: true,
          installed_version: local.installed_version || prev.installed_version,
          installed_binary: local.installed_binary || prev.installed_binary,
          status: prev.status === 'idle' || prev.status === 'error' ? 'up_to_date' : prev.status,
          error: null,
        }));
        return true;
      }
    } catch (e) {
      console.warn('Local speech.exe probe error:', e);
    }
    return false;
  };

  const checkSpeechCppUpdate = async (binaryPathOverride?: string, isManualClick = false) => {
    // まずローカルの speech.exe 存在を即時チェック
    const locallyInstalled = await probeLocalSpeechCpp(binaryPathOverride);

    setSpeechUpdate((prev) => ({
      ...prev,
      status: 'checking',
      error: isManualClick ? null : prev.error,
      successMessage: null,
    }));

    try {
      const binToQuery = binaryPathOverride !== undefined ? binaryPathOverride : (params.speech_cpp_binary || 'speech');
      const url = `${getApiUrl('/api/speech_cpp/check_update')}?binary_path=${encodeURIComponent(binToQuery)}`;
      
      const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (!res.ok) {
        throw new Error(`HTTP error ${res.status}`);
      }
      const data = await res.json();
      if (data.status === 'ok') {
        let newStatus: typeof speechUpdate.status = 'up_to_date';
        if (!data.is_installed && !locallyInstalled) {
          newStatus = 'not_installed';
        } else if (data.has_update) {
          newStatus = 'update_available';
        }

        setSpeechUpdate((prev) => ({
          ...prev,
          status: newStatus,
          is_installed: Boolean(data.is_installed || locallyInstalled),
          installed_version: data.installed_version || prev.installed_version,
          installed_binary: data.installed_binary || prev.installed_binary,
          latest_version: data.latest_version || null,
          has_update: !!data.has_update,
          published_at: data.published_at || null,
          asset_name: data.asset_name || null,
          asset_size_mb: data.asset_size_mb || null,
          download_url: data.download_url || null,
          release_notes: data.release_notes || null,
          error: null,
        }));
      } else {
        // サーバーがエラーを返した場合でも、すでにローカルにインストール済みなら警告枠は出さない
        setSpeechUpdate((prev) => ({
          ...prev,
          status: prev.is_installed || locallyInstalled ? 'up_to_date' : 'not_installed',
          error: isManualClick ? (data.error || '最新リリースの確認に失敗しました') : null,
        }));
      }
    } catch (err: any) {
      // サーバー未起動や一時的なネットワーク不通の場合でも、ローカルにインストール済みなら正常状態を維持
      setSpeechUpdate((prev) => ({
        ...prev,
        status: prev.is_installed || locallyInstalled ? 'up_to_date' : 'not_installed',
        error: isManualClick ? '最新リリース情報の取得に失敗しました（サーバー準備中またはオフライン）' : null,
      }));
    }
  };

  const handleDownloadSpeechCppUpdate = async () => {
    setSpeechUpdate((prev) => ({ ...prev, status: 'downloading', error: null, successMessage: null }));
    try {
      const res = await fetch(getApiUrl('/api/speech_cpp/download_update'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ download_url: speechUpdate.download_url }),
      });
      const data = await res.json();
      if (res.ok && data.status === 'ok') {
        if (data.binary_path) {
          handleChange('speech_cpp_binary', data.binary_path);
        }
        setSpeechUpdate((prev) => ({
          ...prev,
          status: 'up_to_date',
          is_installed: true,
          installed_version: data.version || prev.latest_version,
          installed_binary: data.binary_path || prev.installed_binary,
          has_update: false,
          successMessage: data.message || `speech.cpp (${data.version}) のセットアップが完了しました。`,
          error: null,
        }));
      } else {
        throw new Error(data.error || 'ダウンロード・インストールに失敗しました');
      }
    } catch (err: any) {
      setSpeechUpdate((prev) => ({
        ...prev,
        status: prev.is_installed ? 'up_to_date' : 'error',
        error: err.message || '更新中にエラーが発生しました',
      }));
    }
  };

  // 初回表示時にローカル検出＆安全な更新確認を実行
  useEffect(() => {
    probeLocalSpeechCpp();
    // サーバーが稼働しているか起動後に確認
    const timer = setTimeout(() => {
      checkSpeechCppUpdate(undefined, false);
    }, 1500);
    return () => clearTimeout(timer);
  }, []);

  const hasValidRoot = irodoriRoot.trim().length > 0;

  return (
    <div className="glass-panel" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* 画面ヘッダー & アクションエリア */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <h2 style={{ fontSize: '16px', fontWeight: 590, letterSpacing: '-0.015em', color: 'var(--color-paper)', margin: 0 }}>
            環境設定 (Settings)
          </h2>
          <div style={{ fontSize: '12px', color: 'var(--color-fog)', marginTop: '2px' }}>
            モデル、実行デバイス、および推論エンジンの動作環境を設定します
          </div>
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn-secondary"
            style={{ fontSize: '12px', padding: '6px 12px', borderColor: 'rgba(228, 242, 34, 0.3)', color: 'var(--color-acid-lime)' }}
            onClick={handlePurgeVram}
            disabled={isPurgingVram}
            title="PyTorch GPUキャッシュとメモリを即座に全解放します"
          >
            <Zap size={13} className={isPurgingVram ? 'animate-spin' : ''} />
            <span>{isPurgingVram ? '解放中...' : 'GPUメモリ解放'}</span>
          </button>

          <button
            type="button"
            className="btn-secondary"
            style={{ fontSize: '12px', padding: '6px 12px' }}
            onClick={handleExportSettings}
            title="現在の全パラメータをJSONファイルとして書き出します"
          >
            <Download size={13} />
            <span>設定書出</span>
          </button>

          <button
            type="button"
            className="btn-secondary"
            style={{ fontSize: '12px', padding: '6px 12px' }}
            onClick={handleImportSettings}
            title="保存した設定JSONファイルを読み込みます"
          >
            <Upload size={13} />
            <span>設定読込</span>
          </button>

          <button
            type="button"
            className="btn-secondary"
            style={{ fontSize: '12px', padding: '6px 12px' }}
            onClick={handleResetDefaults}
            title="すべてのパラメータを初期推奨値に戻します"
          >
            <RotateCcw size={13} />
            <span>初期値</span>
          </button>
          <span className="badge badge-green">✓ 自動保存</span>
          {modifiedParamKeys.length > 0 && (
            <span
              style={{
                fontSize: '11px',
                padding: '3px 8px',
                borderRadius: '4px',
                background: 'rgba(0, 245, 212, 0.12)',
                color: 'var(--color-signal-teal)',
                border: '1px solid rgba(0, 245, 212, 0.25)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
              }}
              title={`デフォルト設定から変更されているパラメータ数: ${modifiedParamKeys.length}件`}
            >
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'var(--color-signal-teal)' }} />
              <span>{modifiedParamKeys.length} 項目変更中</span>
            </span>
          )}
        </div>
      </div>

      {/* ガイド & ヘルプバナーカード */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          background: 'linear-gradient(135deg, rgba(228, 242, 34, 0.05) 0%, rgba(0, 245, 212, 0.03) 100%)',
          border: '1px solid rgba(228, 242, 34, 0.2)',
          borderRadius: 'var(--radius-inputs)',
          padding: '10px 14px',
          flexWrap: 'wrap',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Sparkles size={16} style={{ color: 'var(--color-acid-lime)' }} />
          <span style={{ fontSize: '12.5px', color: 'var(--color-paper)', fontWeight: 510 }}>
            初めての方へ: 操作ガイドと外部連携手順
          </span>
        </div>
        <div style={{ display: 'flex', gap: '6px' }}>
          {onOpenTutorial && (
            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: '11.5px', padding: '4px 10px', borderColor: 'var(--color-acid-lime)', color: 'var(--color-acid-lime)' }}
              onClick={onOpenTutorial}
            >
              <HelpCircle size={13} />
              <span>🔰 初回ツアーを見る</span>
            </button>
          )}
          {onOpenIntegrationGuide && (
            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: '11.5px', padding: '4px 10px', borderColor: 'var(--color-signal-teal)', color: 'var(--color-signal-teal)' }}
              onClick={onOpenIntegrationGuide}
            >
              <ExternalLink size={13} />
              <span>🔌 YMM4・わんコメ連携ガイド</span>
            </button>
          )}
        </div>
      </div>

      {/* ========================================================= */}
      {/* 1. 基本設定エリア (Basic Settings — 常に表示) */}
      {/* ========================================================= */}

      {/* 推論バックエンド切替 (PyTorch vs speech.cpp) */}
      <div
        style={{
          background: 'var(--color-obsidian)',
          padding: '16px',
          borderRadius: 'var(--radius-inputs)',
          border: '1px solid var(--color-graphite)',
          boxShadow: '0 2px 8px rgba(0, 0, 0, 0.2)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Cpu size={16} style={{ color: 'var(--color-acid-lime)' }} />
            <span style={{ color: 'var(--color-paper)', fontSize: '13px', fontWeight: 600 }}>
              推論バックエンド (Inference Engine)
            </span>
          </div>
          <span className="badge badge-teal">
            現在: {(params.inference_backend || 'pytorch') === 'pytorch' ? 'PyTorch (Python)' : 'speech.cpp (C++)'}
          </span>
        </div>

        <div style={{ fontSize: '11.5px', color: 'var(--color-fog)', marginBottom: '12px' }}>
          音声合成を実行するバックエンドエンジンを選択します。設定は自動保存され、アプリ再起動後も維持されます。
        </div>

        {/* バックエンド選択ボタンタブ */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: (params.inference_backend || 'pytorch') === 'speech_cpp' ? '14px' : '0' }}>
          <button
            type="button"
            onClick={() => handleChange('inference_backend', 'pytorch')}
            style={{
              padding: '12px 14px',
              borderRadius: 'var(--radius-inputs)',
              border: (params.inference_backend || 'pytorch') === 'pytorch'
                ? '1px solid var(--color-acid-lime)'
                : '1px solid var(--color-graphite)',
              background: (params.inference_backend || 'pytorch') === 'pytorch'
                ? 'rgba(228, 242, 34, 0.08)'
                : 'rgba(255, 255, 255, 0.02)',
              cursor: 'pointer',
              textAlign: 'left',
              transition: 'all 0.2s ease',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
              <span style={{ fontSize: '13px', fontWeight: 600, color: (params.inference_backend || 'pytorch') === 'pytorch' ? 'var(--color-acid-lime)' : 'var(--color-paper)' }}>
                PyTorch (標準 / フル機能)
              </span>
              {(params.inference_backend || 'pytorch') === 'pytorch' && (
                <CheckCircle2 size={14} style={{ color: 'var(--color-acid-lime)' }} />
              )}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--color-fog)', lineHeight: '1.4' }}>
              既存の公式推奨構成。LoRA、ConvRot INT8、TeaCache、話者埋め込みなどの高度な全機能に対応。
            </div>
          </button>

          <button
            type="button"
            onClick={() => handleChange('inference_backend', 'speech_cpp')}
            style={{
              padding: '12px 14px',
              borderRadius: 'var(--radius-inputs)',
              border: params.inference_backend === 'speech_cpp'
                ? '1px solid var(--color-signal-teal)'
                : '1px solid var(--color-graphite)',
              background: params.inference_backend === 'speech_cpp'
                ? 'rgba(0, 245, 212, 0.08)'
                : 'rgba(255, 255, 255, 0.02)',
              cursor: 'pointer',
              textAlign: 'left',
              transition: 'all 0.2s ease',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '13px', fontWeight: 600, color: params.inference_backend === 'speech_cpp' ? 'var(--color-signal-teal)' : 'var(--color-paper)' }}>
                  speech.cpp (C++ / Vulkan)
                </span>
                {speechUpdate.has_update && (
                  <span
                    style={{
                      fontSize: '9.5px',
                      padding: '1px 6px',
                      borderRadius: '8px',
                      background: 'rgba(0, 245, 212, 0.2)',
                      color: 'var(--color-signal-teal)',
                      border: '1px solid rgba(0, 245, 212, 0.4)',
                      fontWeight: 700,
                      letterSpacing: '0.02em',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '3px',
                    }}
                    title={`最新版 (${speechUpdate.latest_version}) が利用可能です`}
                  >
                    <Bell size={10} />
                    <span>アプデあり</span>
                  </span>
                )}
              </div>
              {params.inference_backend === 'speech_cpp' && (
                <CheckCircle2 size={14} style={{ color: 'var(--color-signal-teal)' }} />
              )}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--color-fog)', lineHeight: '1.4' }}>
              C++ ネイティブ推論による超高速動作。低遅延・省メモリ（Vulkan GPU / CPU 対応）。
            </div>
          </button>
        </div>

        {/* speech.cpp 固有設定パネル */}
        {params.inference_backend === 'speech_cpp' && (
          <div
            style={{
              background: 'rgba(0, 245, 212, 0.04)',
              border: '1px solid rgba(0, 245, 212, 0.2)',
              borderRadius: 'var(--radius-inputs)',
              padding: '12px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-signal-teal)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Terminal size={14} />
                <span>speech.cpp エンジン詳細設定</span>
              </div>
            </div>

            {/* speech.cpp 自動アップデート・ダウンロードカード */}
            <div
              style={{
                borderRadius: '8px',
                padding: '12px 14px',
                background:
                  speechUpdate.has_update
                    ? 'linear-gradient(135deg, rgba(0, 245, 212, 0.12) 0%, rgba(13, 148, 136, 0.05) 100%)'
                    : !speechUpdate.is_installed && speechUpdate.status === 'not_installed'
                    ? 'linear-gradient(135deg, rgba(255, 180, 0, 0.12) 0%, rgba(245, 158, 11, 0.04) 100%)'
                    : 'rgba(255, 255, 255, 0.02)',
                border:
                  speechUpdate.has_update
                    ? '1px solid rgba(0, 245, 212, 0.35)'
                    : !speechUpdate.is_installed && speechUpdate.status === 'not_installed'
                    ? '1px solid rgba(255, 180, 0, 0.35)'
                    : '1px solid rgba(255, 255, 255, 0.08)',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              {/* カードヘッダー */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {speechUpdate.status === 'downloading' ? (
                    <RefreshCw size={14} className="spin" style={{ color: 'var(--color-signal-teal)' }} />
                  ) : speechUpdate.has_update ? (
                    <Sparkles size={14} style={{ color: 'var(--color-signal-teal)' }} />
                  ) : !speechUpdate.is_installed && speechUpdate.status === 'not_installed' ? (
                    <AlertCircle size={14} style={{ color: '#ffb400' }} />
                  ) : (
                    <CheckCircle2 size={14} style={{ color: 'var(--color-signal-teal)' }} />
                  )}
                  <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-paper)' }}>
                    {speechUpdate.status === 'downloading'
                      ? '最新版をダウンロード・セットアップ中...'
                      : speechUpdate.has_update
                      ? `新しいバージョン (${speechUpdate.latest_version}) が利用可能です！`
                      : !speechUpdate.is_installed && speechUpdate.status === 'not_installed'
                      ? 'speech.exe が未セットアップです'
                      : `最新版 (${speechUpdate.installed_version || 'インストール済み'}) を使用中`}
                  </span>
                  {speechUpdate.has_update && (
                    <span
                      style={{
                        fontSize: '9px',
                        padding: '1px 5px',
                        borderRadius: '4px',
                        background: 'rgba(0, 245, 212, 0.25)',
                        color: 'var(--color-signal-teal)',
                        border: '1px solid rgba(0, 245, 212, 0.5)',
                        fontWeight: 700,
                      }}
                    >
                      UPDATE
                    </span>
                  )}
                </div>

                {/* 更新確認ボタン */}
                <button
                  type="button"
                  className="btn-ghost"
                  disabled={speechUpdate.status === 'checking' || speechUpdate.status === 'downloading'}
                  onClick={() => checkSpeechCppUpdate(undefined, true)}
                  title="最新リリース情報を確認"
                  style={{
                    fontSize: '11px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '2px 8px',
                    borderRadius: '4px',
                    color: 'var(--color-fog)',
                    cursor: 'pointer',
                  }}
                >
                  <RefreshCw size={11} className={speechUpdate.status === 'checking' ? 'spin' : ''} />
                  <span>{speechUpdate.status === 'checking' ? '確認中...' : '更新を確認'}</span>
                </button>
              </div>

              {/* メッセージ・詳細文 */}
              <div style={{ fontSize: '11px', color: 'var(--color-fog)', lineHeight: '1.4' }}>
                {speechUpdate.status === 'downloading' ? (
                  <span>GitHub Releases より Windows x64 Vulkan 版アーカイブを取得し、展開・配置しています...</span>
                ) : speechUpdate.has_update ? (
                  <span>
                    公式の最新リリース <strong>{speechUpdate.latest_version}</strong> が利用可能です
                    {speechUpdate.installed_version ? ` (現在のバージョン: ${speechUpdate.installed_version})` : ''}
                    {speechUpdate.asset_size_mb ? ` / 約 ${speechUpdate.asset_size_mb} MB` : ''}。
                    ワンクリックで自動ダウンロードし、アプリ内フォルダに安全にセットアップできます。
                  </span>
                ) : !speechUpdate.is_installed && speechUpdate.status === 'not_installed' ? (
                  <span>
                    Windows x64 Vulkan GPU 高速推論対応の公式バイナリ ({speechUpdate.latest_version || '最新版'}) をワンクリックで自動ダウンロード・設定できます。
                  </span>
                ) : (
                  <span>
                    現在インストールされている speech.exe ({speechUpdate.installed_version || 'v0.8.6'}) は最新の状態です。
                  </span>
                )}
              </div>

              {/* 成功トーストメッセージ */}
              {speechUpdate.successMessage && (
                <div
                  style={{
                    fontSize: '11px',
                    color: 'var(--color-signal-teal)',
                    background: 'rgba(0, 245, 212, 0.1)',
                    padding: '4px 8px',
                    borderRadius: '4px',
                    border: '1px solid rgba(0, 245, 212, 0.3)',
                  }}
                >
                  ✓ {speechUpdate.successMessage}
                </div>
              )}

              {/* エラーメッセージ */}
              {speechUpdate.error && (
                <div
                  style={{
                    fontSize: '11px',
                    color: '#ff6b6b',
                    background: 'rgba(255, 107, 107, 0.1)',
                    padding: '4px 8px',
                    borderRadius: '4px',
                    border: '1px solid rgba(255, 107, 107, 0.3)',
                  }}
                >
                  ⚠ {speechUpdate.error}
                </div>
              )}

              {/* アクションボタン (更新または新規インストールが必要な場合) */}
              {(speechUpdate.has_update || (!speechUpdate.is_installed && speechUpdate.status === 'not_installed')) && (
                <div style={{ marginTop: '4px' }}>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={speechUpdate.status === 'downloading'}
                    onClick={handleDownloadSpeechCppUpdate}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      fontSize: '11.5px',
                      padding: '6px 14px',
                      borderRadius: '6px',
                      fontWeight: 600,
                      background: 'linear-gradient(135deg, #00f5d4 0%, #0d9488 100%)',
                      color: '#0a0d14',
                      border: 'none',
                      cursor: speechUpdate.status === 'downloading' ? 'wait' : 'pointer',
                      boxShadow: '0 2px 8px rgba(0, 245, 212, 0.25)',
                    }}
                  >
                    {speechUpdate.status === 'downloading' ? (
                      <>
                        <RefreshCw size={13} className="spin" />
                        <span>ダウンロード・展開中...</span>
                      </>
                    ) : (
                      <>
                        <Download size={13} />
                        <span>
                          {speechUpdate.has_update && speechUpdate.is_installed
                            ? `最新版 (${speechUpdate.latest_version}) に更新する`
                            : `最新版 (${speechUpdate.latest_version || 'speech.exe'}) を自動ダウンロード`}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>

            <div className="grid-2">
              <div>
                <label className="input-label" style={{ fontSize: '11px' }}>
                  実行ファイルパス (speech.exe)
                </label>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <input
                    type="text"
                    className="styled-input"
                    value={params.speech_cpp_binary || 'speech'}
                    onChange={(e) => handleChange('speech_cpp_binary', e.target.value)}
                    placeholder="例: speech または C:\Tools\speech.exe"
                    style={{ flex: 1, fontSize: '11.5px' }}
                  />
                  <button type="button" className="btn-secondary" onClick={handleBrowseSpeechCppBinary} style={{ padding: '4px 10px' }}>
                    <Folder size={13} />
                    <span>参照...</span>
                  </button>
                </div>
              </div>

              <div>
                <label className="input-label" style={{ fontSize: '11px' }}>
                  モデル
                </label>
                <select
                  className="styled-input"
                  value={speechCppModelChoice(params.speech_cpp_model)}
                  onChange={(e) => {
                    const choice = e.target.value as SpeechCppModelChoice;
                    if (choice !== 'custom') {
                      handleChange('speech_cpp_model', choice);
                    } else if (speechCppModelChoice(params.speech_cpp_model) !== 'custom') {
                      handleChange('speech_cpp_model', '');
                    }
                  }}
                  style={{ width: '100%', fontSize: '11.5px' }}
                >
                  {SPEECH_CPP_MODEL_CHOICES.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
                {speechCppModelChoice(params.speech_cpp_model) === 'custom' && (
                  <input
                    type="text"
                    className="styled-input"
                    value={params.speech_cpp_model || ''}
                    onChange={(e) => handleChange('speech_cpp_model', e.target.value)}
                    placeholder="例: irodori-tts-large または GGUF ファイルのフルパス"
                    style={{ width: '100%', fontSize: '11.5px', marginTop: '6px' }}
                  />
                )}
                <div style={{ fontSize: '10.5px', color: 'var(--color-ash)', marginTop: '4px', lineHeight: 1.5 }}>
                  {speechCppSamplingSummary(params.speech_cpp_model)}
                </div>
              </div>
            </div>

            <div className="grid-2">
              <div>
                <label className="input-label" style={{ fontSize: '11px' }}>
                  実行デバイス (Device)
                </label>
                <select
                  className="styled-input"
                  value={params.speech_cpp_device || 'vulkan'}
                  onChange={(e) => handleChange('speech_cpp_device', e.target.value)}
                  style={{ width: '100%', fontSize: '11.5px' }}
                >
                  <option value="vulkan">Vulkan (GPU 高速推論・推奨)</option>
                  <option value="cpu">CPU (互換モード)</option>
                </select>
              </div>

              <div>
                <label className="input-label" style={{ fontSize: '11px' }}>
                  常駐サーバーポート (Port)
                </label>
                <input
                  type="number"
                  className="styled-input"
                  value={params.speech_cpp_port || 50022}
                  onChange={(e) => handleChange('speech_cpp_port', parseInt(e.target.value) || 50022)}
                  style={{ width: '100%', fontSize: '11.5px' }}
                />
              </div>
            </div>

            <div style={{ fontSize: '10.5px', color: '#ffb400', display: 'flex', alignItems: 'center', gap: '5px' }}>
              <AlertCircle size={12} />
              <span>
                speech.cpp 選択中は LoRA や ConvRot INT8、TeaCache 等の未対応機能の UI が無効化されますが、設定値はそのまま保持されます。
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Irodori-TTS 環境フォルダ設定 */}
      <div style={{ background: 'var(--color-obsidian)', padding: '14px', borderRadius: 'var(--radius-inputs)', border: '1px solid var(--color-graphite)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
          <div className="input-label" style={{ color: 'var(--color-paper)', fontSize: '12px', margin: 0 }}>
            Irodori-TTS 環境フォルダ
          </div>
          {hasValidRoot ? (
            <span style={{ fontSize: '11px', color: 'var(--color-acid-lime)', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <CheckCircle2 size={12} />
              <span>正常に検出済み</span>
            </span>
          ) : (
            <span style={{ fontSize: '11px', color: 'var(--color-coral-red)', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <AlertCircle size={12} />
              <span>フォルダを指定してください</span>
            </span>
          )}
        </div>
        <div style={{ fontSize: '11px', color: 'var(--color-fog)', marginBottom: '8px' }}>
          Python 推論モデル・コードが保存されているフォルダです（自動検出または手動指定）。
        </div>

        <div style={{ display: 'flex', gap: '6px' }}>
          <input
            type="text"
            className="styled-input"
            value={irodoriRoot}
            onChange={(e) => setIrodoriRoot(e.target.value)}
            placeholder="例: C:\Tools\Irodori-TTS または空欄（自動検出）"
            style={{ flex: 1 }}
          />
          <button type="button" className="btn-secondary" onClick={handleSelectRootFolder}>
            <Folder size={14} />
            <span>参照...</span>
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={isSavingRoot || !irodoriRoot.trim()}
            onClick={() => handleSaveRootFolder(irodoriRoot)}
            style={{ minWidth: '130px' }}
          >
            <span>{isSavingRoot ? '適用中...' : '適用 & 再起動'}</span>
          </button>
        </div>
      </div>

      {/* モデル Checkpoint & クイック切替 */}
      <div className="grid-2">
        <div>
          <div className="input-label" style={{ fontSize: '11px' }}>
            <span>使用モデル (Model Checkpoint)</span>
            <span style={{ fontSize: '10px', color: 'var(--color-ash)' }}>v4.1-Small / v4.1-Anime 最適化済み</span>
          </div>
          <div style={{ display: 'flex', gap: '6px', marginBottom: '8px' }}>
            <input
              type="text"
              className="styled-input"
              value={params.checkpoint}
              onChange={(e) => handleChange('checkpoint', e.target.value)}
              placeholder="ローカルファイル名 または HuggingFace リポジトリ名"
            />
            <button type="button" className="btn-secondary" onClick={handleBrowseCheckpoint}>
              参照...
            </button>
          </div>
          {/* Quick Model Selector Buttons */}
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn-secondary"
              style={{
                fontSize: '11px',
                padding: '3px 9px',
                borderColor: params.checkpoint.includes('v4.1-Small') ? 'var(--color-acid-lime)' : 'var(--color-graphite)',
                color: params.checkpoint.includes('v4.1-Small') ? 'var(--color-acid-lime)' : 'var(--color-mist)',
              }}
              onClick={() => {
                handleChange('checkpoint', 'Irodori-TTS-v4.1-Small-int8-convrot.safetensors');
                handleChange('model_precision', 'int8-convrot');
              }}
              title="公式最新モデル: Irodori-TTS-v4.1-Small (ConvRot W8A8 INT8 - 標準高品質)"
            >
              ⚡ v4.1-Small (標準高速)
            </button>
            <button
              type="button"
              className="btn-secondary"
              style={{
                fontSize: '11px',
                padding: '3px 9px',
                borderColor: params.checkpoint.includes('Anime') ? 'var(--color-signal-teal)' : 'var(--color-graphite)',
                color: params.checkpoint.includes('Anime') ? 'var(--color-signal-teal)' : 'var(--color-mist)',
              }}
              onClick={() => {
                handleChange('checkpoint', 'Irodori-TTS-v4.1-Anime-int8-convrot.safetensors');
                handleChange('model_precision', 'int8-convrot');
              }}
              title="アニメ声特化モデル: Irodori-TTS-v4.1-Anime (ConvRot W8A8 INT8)"
            >
              ✨ v4.1-Anime (アニメ声)
            </button>
            <button
              type="button"
              className="btn-secondary"
              style={{
                fontSize: '11px',
                padding: '3px 9px',
                borderColor: (params.checkpoint.includes('v4-Small') && !params.checkpoint.includes('4.1')) ? 'var(--color-lavender)' : 'var(--color-graphite)',
                color: (params.checkpoint.includes('v4-Small') && !params.checkpoint.includes('4.1')) ? 'var(--color-lavender)' : 'var(--color-mist)',
              }}
              onClick={() => {
                handleChange('checkpoint', 'Irodori-TTS-v4-Small-int8-convrot.safetensors');
                handleChange('model_precision', 'int8-convrot');
              }}
              title="旧バージョン: Irodori-TTS-v4-Small (ConvRot W8A8 INT8)"
            >
              v4-Small (旧)
            </button>
          </div>
        </div>

        {/* 音声出力先フォルダ */}
        <div>
          <div className="input-label" style={{ fontSize: '11px' }}>
            <span>音声ファイルの保存先フォルダ</span>
            <span style={{ fontSize: '10px', color: 'var(--color-ash)' }}>合成されたWAVが保存されます</span>
          </div>
          <div style={{ display: 'flex', gap: '6px' }}>
            <input
              type="text"
              className="styled-input"
              value={outputDir}
              onChange={(e) => {
                setOutputDir(e.target.value);
                localStorage.setItem('irodori_gui_output_dir', e.target.value);
              }}
              placeholder="空欄でアプリ直下の outputs/ を使用"
            />
            <button type="button" className="btn-secondary" onClick={handleSelectOutputDir}>
              <Folder size={14} />
              <span>参照...</span>
            </button>
          </div>
          <div style={{ fontSize: '11px', color: 'var(--color-fog)', marginTop: '8px' }}>
            ※ 指定しない場合はアプリ直下の <code>outputs/</code> に自動保存されます。
          </div>
        </div>

        {/* キャラクター登録後の画面遷移 */}
        <label
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '10px', background: 'var(--color-obsidian)', borderRadius: 'var(--radius-buttons)', border: '1px solid var(--color-graphite)', cursor: 'pointer' }}
        >
          <div>
            <div style={{ fontSize: '12.5px', fontWeight: 510, color: 'var(--color-paper)' }}>
              キャラクターに登録したらキャラクター管理画面を開く
            </div>
            <div style={{ fontSize: '11px', color: 'var(--color-fog)' }}>
              音声合成スタジオや生成履歴から音声をキャラクターの参照音声に登録したあと、キャラクター管理画面へ移動します。
            </div>
          </div>
          <input
            type="checkbox"
            checked={navigateAfterRegister}
            onChange={(e) => {
              setNavigateAfterRegisterState(e.target.checked);
              setNavigateAfterRegister(e.target.checked);
            }}
            style={{ width: '16px', height: '16px', accentColor: 'var(--color-acid-lime)', cursor: 'pointer', flexShrink: 0 }}
          />
        </label>
      </div>

      {/* 実行デバイス & 精度 */}
      <div className="grid-2">
        <div>
          <div className="input-label" style={{ fontSize: '11px' }}>実行デバイス (GPU / CPU)</div>
          <select
            className="styled-select"
            value={params.model_device}
            onChange={(e) => handleChange('model_device', e.target.value)}
          >
            {devices.map((d) => (
              <option key={d} value={d}>
                {d === 'cuda' ? 'NVIDIA GPU (CUDA - 高速推奨)' : d.toUpperCase()}
              </option>
            ))}
          </select>
        </div>

        <div>
          <div className="input-label" style={{ fontSize: '11px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span>モデル精度 (Precision)</span>
            {renderDisabledFeatureBadge('precision_selection')}
          </div>
          <select
            className="styled-select"
            value={params.model_precision}
            disabled={!isFeatureSupported(params.inference_backend || 'pytorch', 'precision_selection')}
            style={!isFeatureSupported(params.inference_backend || 'pytorch', 'precision_selection') ? { opacity: 0.6, cursor: 'not-allowed' } : {}}
            onChange={(e) => handleChange('model_precision', e.target.value)}
          >
            {availablePrecisions.map((p) => (
              <option key={p} value={p}>
                {p === 'int8-convrot'
                  ? '⚡ ConvRot INT8 (Tensor Core / 高速・低メモリ推奨)'
                  : p === 'bf16'
                  ? '🚀 BF16 (標準高品質)'
                  : p === 'fp32'
                  ? 'FP32 (最高精度)'
                  : p === 'int8'
                  ? 'INT8 (Weight-Only)'
                  : p}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* ========================================================= */}
      {/* 1.5. MCP (Model Context Protocol) 外部AIエージェント連携 */}
      {/* ========================================================= */}
      <div
        style={{
          background: 'linear-gradient(135deg, rgba(179, 136, 255, 0.06) 0%, rgba(0, 245, 212, 0.03) 100%)',
          border: '1px solid rgba(179, 136, 255, 0.25)',
          borderRadius: 'var(--radius-inputs)',
          padding: '14px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Bot size={18} style={{ color: 'var(--color-lavender)' }} />
            <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-paper)' }}>
              MCP (Model Context Protocol) 外部AIエージェント連携
            </span>
            <span className="badge badge-purple" style={{ fontSize: '10.5px' }}>
              標準搭載 (Zero Config)
            </span>
          </div>
          <span style={{ fontSize: '11px', color: 'var(--color-fog)' }}>
            stdio JSON-RPC 2.0 準拠 / 全15ツール搭載
          </span>
        </div>

        <div style={{ fontSize: '11.5px', color: 'var(--color-mist)', lineHeight: '1.5' }}>
          Claude Desktop、Antigravity、Cursor、Cline 等のAIエージェントから Irodori-TTS の全機能を自律操作できます。
          ワンクリックで接続設定JSONをクリップボードにコピーして設定ファイルに貼り付けてください。
        </div>

        {/* コピーボタン群 */}
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn-secondary"
            style={{
              fontSize: '11.5px',
              padding: '6px 12px',
              borderColor: mcpCopied === 'claude' ? 'var(--color-acid-lime)' : 'var(--color-lavender)',
              color: mcpCopied === 'claude' ? 'var(--color-acid-lime)' : 'var(--color-paper)',
              background: mcpCopied === 'claude' ? 'rgba(228, 242, 34, 0.1)' : 'var(--color-obsidian)',
            }}
            onClick={() => handleCopyMcpConfig('claude')}
          >
            {mcpCopied === 'claude' ? <Check size={13} /> : <Copy size={13} />}
            <span>{mcpCopied === 'claude' ? '✓ Claude用JSONをコピーしました！' : 'Claude Desktop 設定をコピー'}</span>
          </button>

          <button
            type="button"
            className="btn-secondary"
            style={{
              fontSize: '11.5px',
              padding: '6px 12px',
              borderColor: mcpCopied === 'cursor' ? 'var(--color-acid-lime)' : 'var(--color-signal-teal)',
              color: mcpCopied === 'cursor' ? 'var(--color-acid-lime)' : 'var(--color-paper)',
              background: mcpCopied === 'cursor' ? 'rgba(228, 242, 34, 0.1)' : 'var(--color-obsidian)',
            }}
            onClick={() => handleCopyMcpConfig('cursor')}
          >
            {mcpCopied === 'cursor' ? <Check size={13} /> : <Copy size={13} />}
            <span>{mcpCopied === 'cursor' ? '✓ Cursor用JSONをコピーしました！' : 'Cursor 設定をコピー'}</span>
          </button>

          <button
            type="button"
            className="btn-secondary"
            style={{
              fontSize: '11.5px',
              padding: '6px 12px',
              borderColor: mcpCopied === 'antigravity' ? 'var(--color-acid-lime)' : 'var(--color-graphite)',
              color: mcpCopied === 'antigravity' ? 'var(--color-acid-lime)' : 'var(--color-paper)',
              background: mcpCopied === 'antigravity' ? 'rgba(228, 242, 34, 0.1)' : 'var(--color-obsidian)',
            }}
            onClick={() => handleCopyMcpConfig('antigravity')}
          >
            {mcpCopied === 'antigravity' ? <Check size={13} /> : <Copy size={13} />}
            <span>{mcpCopied === 'antigravity' ? '✓ Antigravity用JSONをコピーしました！' : 'Antigravity / Cline 設定をコピー'}</span>
          </button>
        </div>

        {/* ツール一覧バッジ */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', paddingTop: '4px' }}>
          <span style={{ fontSize: '10.5px', color: 'var(--color-fog)' }}>連携可能ツール:</span>
          {['generate_speech (音声合成)', 'list_characters (話者取得)', 'trim_audio (トリミング)', 'merge_audios (音声結合)', 'normalize_audio (音量均一化)', 'split_text (台本分割)', 'get_system_logs (ログ取得)'].map((tool) => (
            <span
              key={tool}
              style={{
                fontSize: '10px',
                padding: '2px 7px',
                borderRadius: '4px',
                background: 'rgba(255, 255, 255, 0.05)',
                color: 'var(--color-mist)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
              }}
            >
              {tool}
            </span>
          ))}
          <span style={{ fontSize: '10px', color: 'var(--color-fog)' }}>+ 他8ツール</span>
        </div>
      </div>


      {/* ========================================================= */}
      {/* 2. 推論パフォーマンス & 音質 プリセット (ワンクリック適用) */}
      {/* ========================================================= */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginTop: '4px',
          borderTop: '1px solid var(--color-graphite)',
          paddingTop: '14px',
          flexWrap: 'wrap',
          gap: '8px',
        }}
      >
        <div>
          <div style={{ fontSize: '13px', fontWeight: 590, color: 'var(--color-paper)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Sparkles size={14} style={{ color: 'var(--color-acid-lime)' }} />
            ワンクリック・おすすめプリセット
          </div>
          <div style={{ fontSize: '11px', color: 'var(--color-fog)', marginTop: '2px' }}>
            目的に合わせて最適なサンプリング・音質・速度設定を一括適用します
          </div>
        </div>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn-secondary"
            style={{ fontSize: '11.5px', padding: '5px 10px' }}
            onClick={() => {
              setParams((prev) => ({
                ...prev,
                model_precision: 'int8-convrot',
                codec_precision: 'bf16',
                num_steps: 18,
                tea_cache_strength: 0.7,
                tea_cache_warmup_steps: 2,
                t_schedule_mode: 'linear',
                compile_model: false,
              }));
              alert('⚡ 最速 ConvRot (INT8) プリセットを適用しました。\n(Model: int8-convrot, Steps: 18, TeaCache: 0.7)');
            }}
          >
            <Zap size={13} style={{ color: 'var(--color-acid-lime)' }} />
            <span>⚡ 最速 ConvRot (INT8)</span>
          </button>
          <button
            type="button"
            className="btn-secondary"
            style={{ fontSize: '11.5px', padding: '5px 10px' }}
            onClick={() => {
              setParams((prev) => ({
                ...prev,
                model_precision: 'bf16',
                codec_precision: 'bf16',
                num_steps: 20,
                tea_cache_strength: 0.7,
                tea_cache_warmup_steps: 2,
                t_schedule_mode: 'linear',
                compile_model: false,
              }));
              alert('🚀 バランス標準 (BF16) プリセットを適用しました。\n(Model: bf16, Steps: 20, TeaCache: 0.7)');
            }}
          >
            <span>🚀 バランス標準 (BF16)</span>
          </button>
          <button
            type="button"
            className="btn-secondary"
            style={{ fontSize: '11.5px', padding: '5px 10px' }}
            onClick={() => {
              setParams((prev) => ({
                ...prev,
                model_precision: 'bf16',
                codec_precision: 'bf16',
                num_steps: 35,
                tea_cache_strength: 0.0,
                truncation_factor: 0.9,
                compile_model: false,
              }));
              alert('💎 最高音質・安定モードを適用しました。\n(Model: bf16, Steps: 35, TeaCache: OFF, Truncation: 0.9)');
            }}
          >
            <span>💎 最高音質・安定 (Steps 35)</span>
          </button>
          <button
            type="button"
            className="btn-secondary"
            style={{ fontSize: '11.5px', padding: '5px 10px' }}
            onClick={() => {
              setParams((prev) => ({
                ...prev,
                cfg_scale_speaker: 6.5,
                cfg_scale_caption: 4.0,
                speaker_kv_scale: 1.2,
                num_steps: 25,
              }));
              alert('🎭 声真似・演技強調モードを適用しました。\n(Speaker CFG: 6.5, Caption CFG: 4.0, Speaker KV Scale: 1.2)');
            }}
          >
            <span>🎭 声真似・演技強調</span>
          </button>
        </div>
      </div>

      {/* ========================================================= */}
      {/* 3. 主要な音声生成パラメータ (Core Speech Settings — 常に表示) */}
      {/* ========================================================= */}
      <div style={{ borderTop: '1px solid var(--color-graphite)', paddingTop: '14px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Volume2 size={16} style={{ color: 'var(--color-acid-lime)' }} />
          <span style={{ fontSize: '13px', fontWeight: 590, color: 'var(--color-paper)' }}>
            音声・発話パラメータ (話速・声の似せ度・サンプリング)
          </span>
        </div>

        {/* 話速 (Duration Scale) */}
        <div style={{ background: 'var(--color-obsidian)', padding: '12px 14px', borderRadius: 'var(--radius-inputs)', border: '1px solid var(--color-graphite)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
            <div className="input-label" style={{ margin: 0, fontSize: '12px', color: 'var(--color-paper)', display: 'flex', alignItems: 'center' }}>
              <span>話速倍率 (Speed / Duration Scale): </span>
              <span style={{ color: 'var(--color-acid-lime)', fontWeight: 600, marginLeft: '4px' }}>
                {Number(params.duration_scale ?? 1.0).toFixed(2)}x
              </span>
              {renderParamResetBadge('duration_scale')}
            </div>
            <div style={{ display: 'flex', gap: '4px' }}>
              <button
                type="button"
                className="btn-secondary"
                style={{ fontSize: '10.5px', padding: '1px 7px' }}
                onClick={() => handleChange('duration_scale', 0.8)}
              >
                0.8x (早口)
              </button>
              <button
                type="button"
                className="btn-secondary"
                style={{ fontSize: '10.5px', padding: '1px 7px' }}
                onClick={() => handleChange('duration_scale', 1.0)}
              >
                1.0x (標準)
              </button>
              <button
                type="button"
                className="btn-secondary"
                style={{ fontSize: '10.5px', padding: '1px 7px' }}
                onClick={() => handleChange('duration_scale', 1.2)}
              >
                1.2x (ゆっくり)
              </button>
            </div>
          </div>
          <div style={{ fontSize: '11px', color: 'var(--color-fog)', marginBottom: '6px' }}>
            話すスピードを調整します（1.0未満で早口・短縮、1.0より上でゆっくり語りかけ）。
          </div>
          <input
            type="range"
            min={0.5}
            max={2.0}
            step={0.05}
            value={params.duration_scale ?? 1.0}
            onChange={(e) => handleChange('duration_scale', parseFloat(e.target.value))}
            style={{ width: '100%' }}
          />
        </div>

        {/* 文頭・文末のスマート無音パディング (Audio Margin Padding) */}
        <div style={{ background: 'var(--color-obsidian)', padding: '12px 14px', borderRadius: 'var(--radius-inputs)', border: '1px solid var(--color-graphite)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
            <div className="input-label" style={{ margin: 0, fontSize: '12px', color: 'var(--color-paper)' }}>
              動画・タイムライン用 無音パディング (Audio Margin Padding)
            </div>
            <span className="badge badge-green" style={{ fontSize: '10px' }}>
              YMM4 / Premiere 最適化
            </span>
          </div>
          <div style={{ fontSize: '11px', color: 'var(--color-fog)', marginBottom: '8px' }}>
            出力WAVの文頭・文末に微小な無音を自動付加し、動画編集ソフト配置時のリップシンク遅れやセリフ被りを防ぎます（0で無効化）。
          </div>

          <div className="grid-2">
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px', color: 'var(--color-mist)', marginBottom: '3px' }}>
                <div style={{ display: 'flex', alignItems: 'center' }}>
                  <span>文頭余白 (Start Margin):</span>
                  {renderParamResetBadge('pad_start_ms')}
                </div>
                <span style={{ color: 'var(--color-acid-lime)', fontWeight: 600 }}>{params.pad_start_ms ?? 50} ms</span>
              </div>
              <input
                type="range"
                min={0}
                max={500}
                step={10}
                value={params.pad_start_ms ?? 50}
                onChange={(e) => handleChange('pad_start_ms', parseInt(e.target.value, 10))}
                style={{ width: '100%' }}
              />
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px', color: 'var(--color-mist)', marginBottom: '3px' }}>
                <div style={{ display: 'flex', alignItems: 'center' }}>
                  <span>文末余白 (End Margin):</span>
                  {renderParamResetBadge('pad_end_ms')}
                </div>
                <span style={{ color: 'var(--color-acid-lime)', fontWeight: 600 }}>{params.pad_end_ms ?? 150} ms</span>
              </div>
              <input
                type="range"
                min={0}
                max={1000}
                step={25}
                value={params.pad_end_ms ?? 150}
                onChange={(e) => handleChange('pad_end_ms', parseInt(e.target.value, 10))}
                style={{ width: '100%' }}
              />
            </div>
          </div>
        </div>

        {/* 2カラム: 話者類似度 (Speaker CFG) & 滑舌・発音 (Text CFG) */}
        <div className="grid-2">
          {/* 話者類似度 (Speaker CFG) */}
          <div style={{ background: 'var(--color-obsidian)', padding: '12px 14px', borderRadius: 'var(--radius-inputs)', border: '1px solid var(--color-graphite)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
              <div className="input-label" style={{ margin: 0, fontSize: '12px', display: 'flex', alignItems: 'center' }}>
                <span>話者類似度 (Speaker CFG): </span>
                <span style={{ color: 'var(--color-signal-teal)', fontWeight: 600, marginLeft: '4px' }}>
                  {params.cfg_scale_speaker ?? 5.0}
                </span>
                {renderParamResetBadge('cfg_scale_speaker')}
              </div>
            </div>
            <div style={{ fontSize: '11px', color: 'var(--color-fog)', marginBottom: '6px' }}>
              参照音声の声色・特徴をどれだけ強く反映するか（標準: 5.0）。
            </div>
            <input
              type="range"
              min={1.0}
              max={10.0}
              step={0.5}
              value={params.cfg_scale_speaker ?? 5.0}
              onChange={(e) => handleChange('cfg_scale_speaker', parseFloat(e.target.value))}
              style={{ width: '100%' }}
            />
          </div>

          {/* 滑舌・発音の強さ (Text CFG) */}
          <div style={{ background: 'var(--color-obsidian)', padding: '12px 14px', borderRadius: 'var(--radius-inputs)', border: '1px solid var(--color-graphite)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
              <div className="input-label" style={{ margin: 0, fontSize: '12px', display: 'flex', alignItems: 'center' }}>
                <span>滑舌・発音追従度 (Text CFG): </span>
                <span style={{ color: 'var(--color-acid-lime)', fontWeight: 600, marginLeft: '4px' }}>
                  {params.cfg_scale_text ?? 3.0}
                </span>
                {renderParamResetBadge('cfg_scale_text')}
              </div>
            </div>
            <div style={{ fontSize: '11px', color: 'var(--color-fog)', marginBottom: '6px' }}>
              文字の読み上げの明瞭さ（標準: 3.0。滑舌が崩れる場合は上げます）。
            </div>
            <input
              type="range"
              min={1.0}
              max={7.0}
              step={0.1}
              value={params.cfg_scale_text ?? 3.0}
              onChange={(e) => handleChange('cfg_scale_text', parseFloat(e.target.value))}
              style={{ width: '100%' }}
            />
          </div>
        </div>

        {/* 2カラム: 演技指示追従度 (Caption CFG) & 推論ステップ数 (Steps) */}
        <div className="grid-2">
          {/* 演技指示追従度 (Caption CFG) */}
          <div style={{ background: 'var(--color-obsidian)', padding: '12px 14px', borderRadius: 'var(--radius-inputs)', border: '1px solid var(--color-graphite)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
              <div className="input-label" style={{ margin: 0, fontSize: '12px', display: 'flex', alignItems: 'center' }}>
                <span>演技プロンプト追従度 (Caption CFG): </span>
                <span style={{ color: 'var(--color-lavender)', fontWeight: 600, marginLeft: '4px' }}>
                  {params.cfg_scale_caption ?? 3.5}
                </span>
                {renderParamResetBadge('cfg_scale_caption')}
              </div>
            </div>
            <div style={{ fontSize: '11px', color: 'var(--color-fog)', marginBottom: '6px' }}>
              VoiceDesign画面での声質・演技プロンプトの反映度（推奨: 3.0〜4.5）。
            </div>
            <input
              type="range"
              min={1.0}
              max={7.0}
              step={0.1}
              value={params.cfg_scale_caption ?? 3.5}
              onChange={(e) => handleChange('cfg_scale_caption', parseFloat(e.target.value))}
              style={{ width: '100%' }}
            />
          </div>

          {/* 推論ステップ数 */}
          <div style={{ background: 'var(--color-obsidian)', padding: '12px 14px', borderRadius: 'var(--radius-inputs)', border: '1px solid var(--color-graphite)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
              <div className="input-label" style={{ margin: 0, fontSize: '12px', display: 'flex', alignItems: 'center' }}>
                <span>推論ステップ数 (Sampling Steps): </span>
                <span style={{ color: 'var(--color-acid-lime)', fontWeight: 600, marginLeft: '4px' }}>
                  {params.num_steps}
                </span>
                {renderParamResetBadge('num_steps')}
              </div>
              <span style={{ fontSize: '10.5px', color: 'var(--color-fog)' }}>
                {params.num_steps <= 15 ? '⚡ 超高速' : params.num_steps <= 25 ? '🚀 バランス' : '💎 高品質'}
              </span>
            </div>
            <div style={{ fontSize: '11px', color: 'var(--color-fog)', marginBottom: '6px' }}>
              ステップ数が多いほど発話が安定し、少ないほど高速化（推奨: 18〜25）。
            </div>
            <input
              type="range"
              min={6}
              max={50}
              step={1}
              value={params.num_steps}
              onChange={(e) => handleChange('num_steps', parseInt(e.target.value))}
              style={{ width: '100%' }}
            />
          </div>
        </div>

        {/* 3カラム: サンプリング方式 (Sway) / シード値 / 手動秒数オーバーライド */}
        <div className="grid-3">
          {/* サンプリングスケジュール */}
          <div>
            <div className="input-label" style={{ fontSize: '11.5px' }}>
              サンプリング方式 (Schedule)
            </div>
            <select
              className="styled-select"
              value={params.t_schedule_mode ?? 'linear'}
              onChange={(e) => handleChange('t_schedule_mode', e.target.value)}
            >
              <option value="linear">linear (標準リニア)</option>
              <option value="sway">sway (Sway Sampling - 低ステップ高品質)</option>
            </select>
          </div>

          {/* シード値 (Seed) */}
          <div>
            <div className="input-label" style={{ fontSize: '11.5px', display: 'flex', justifyContent: 'space-between' }}>
              <span>乱数シード (Seed)</span>
              <span style={{ fontSize: '10px', color: 'var(--color-ash)' }}>再現性の固定</span>
            </div>
            <div style={{ display: 'flex', gap: '4px' }}>
              <input
                type="number"
                className="styled-input"
                placeholder="ランダム"
                value={params.seed ?? ''}
                onChange={(e) => {
                  const val = e.target.value.trim();
                  handleChange('seed', val === '' ? undefined : parseInt(val));
                }}
                style={{ flex: 1 }}
              />
              <button
                type="button"
                className="btn-secondary"
                style={{ padding: '0 8px' }}
                onClick={() => handleChange('seed', Math.floor(Math.random() * 100000000))}
                title="ランダムシードを生成"
              >
                <Dices size={14} />
              </button>
              {params.seed !== undefined && (
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ padding: '0 6px', fontSize: '10.5px' }}
                  onClick={() => handleChange('seed', undefined)}
                  title="シード固定を解除（毎回ランダム）"
                >
                  解除
                </button>
              )}
            </div>
          </div>

          {/* 手動出力秒数 (Seconds) */}
          <div>
            <div className="input-label" style={{ fontSize: '11.5px', display: 'flex', justifyContent: 'space-between' }}>
              <span>手動発話秒数 (Seconds)</span>
              <span style={{ fontSize: '10px', color: 'var(--color-ash)' }}>0 = 自動予測</span>
            </div>
            <input
              type="number"
              className="styled-input"
              step={0.5}
              min={0}
              max={60}
              placeholder="0 (自動予測・推奨)"
              value={params.seconds ?? 0}
              onChange={(e) => {
                const val = parseFloat(e.target.value);
                handleChange('seconds', isNaN(val) || val <= 0 ? 0 : val);
              }}
            />
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* 4. 高度な詳細設定エリア (Advanced Settings — 折りたたみ) */}
      {/* ========================================================= */}
      <div style={{ borderTop: '1px solid var(--color-graphite)', paddingTop: '10px' }}>
        <button
          type="button"
          onClick={() => setShowAdvanced(!showAdvanced)}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            width: '100%',
            padding: '10px 14px',
            background: 'var(--color-obsidian)',
            border: '1px solid var(--color-graphite)',
            borderRadius: 'var(--radius-inputs)',
            color: 'var(--color-paper)',
            cursor: 'pointer',
            transition: 'background-color var(--transition-fast)',
          }}
        >
          <span style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 510 }}>
            <Sliders size={15} style={{ color: 'var(--color-fog)' }} />
            <span>高度な詳細設定 (CFG詳細・話者KV・ノイズ抑制・音響トリミング・TeaCache)</span>
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--color-fog)' }}>
            <span>{showAdvanced ? '閉じる' : '詳細を展開'}</span>
            {showAdvanced ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </span>
        </button>

        {showAdvanced && (
          <div
            style={{
              marginTop: '12px',
              padding: '16px',
              background: 'rgba(22, 23, 24, 0.6)',
              borderRadius: 'var(--radius-inputs)',
              border: '1px solid var(--color-graphite)',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            {/* A. CFG ガイダンス詳細 (Guidance Formulation) */}
            <div style={{ background: 'var(--color-obsidian)', padding: '12px', borderRadius: 'var(--radius-inputs)', border: '1px solid var(--color-graphite)' }}>
              <div style={{ fontSize: '12.5px', fontWeight: 590, color: 'var(--color-paper)', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Layers size={14} style={{ color: 'var(--color-signal-teal)' }} />
                CFG ガイダンス方式 & 適用区間 (Classifier-Free Guidance)
              </div>
              <div style={{ fontSize: '11px', color: 'var(--color-fog)', marginBottom: '8px' }}>
                条件付けスコアの計算方式を設定します。通常は independent (独立評価) が最も自然な発話になります。
              </div>

              <div className="grid-3">
                <div>
                  <div className="input-label" style={{ fontSize: '11px' }}>ガイダンスモード (Guidance Mode)</div>
                  <select
                    className="styled-select"
                    value={params.cfg_guidance_mode ?? 'independent'}
                    onChange={(e) => handleChange('cfg_guidance_mode', e.target.value)}
                  >
                    <option value="independent">independent (独立ブランチ - 最高品質)</option>
                    <option value="joint">joint (結合ブランチ - 2x NFE 省VRAM)</option>
                    <option value="alternating">alternating (交互ステップ - 2x NFE)</option>
                  </select>
                </div>
                <div>
                  <div className="input-label" style={{ fontSize: '11px' }}>CFG 開始区間 (cfg_min_t)</div>
                  <input
                    type="number"
                    className="styled-input"
                    step={0.05}
                    min={0.0}
                    max={1.0}
                    value={params.cfg_min_t ?? 0.5}
                    onChange={(e) => handleChange('cfg_min_t', parseFloat(e.target.value))}
                  />
                </div>
                <div>
                  <div className="input-label" style={{ fontSize: '11px' }}>CFG 終了区間 (cfg_max_t)</div>
                  <input
                    type="number"
                    className="styled-input"
                    step={0.05}
                    min={0.0}
                    max={1.0}
                    value={params.cfg_max_t ?? 1.0}
                    onChange={(e) => handleChange('cfg_max_t', parseFloat(e.target.value))}
                  />
                </div>
              </div>
            </div>

            {/* B. 話者 K/V スケーリング (Speaker K/V Scaling) */}
            <div style={{ background: 'var(--color-obsidian)', padding: '12px', borderRadius: 'var(--radius-inputs)', border: '1px solid var(--color-graphite)' }}>
              <div style={{ fontSize: '12.5px', fontWeight: 590, color: 'var(--color-paper)', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Mic size={14} style={{ color: 'var(--color-acid-lime)' }} />
                話者同一性追加ブースト (Speaker K/V Scaling - 実験的)
              </div>
              <div style={{ fontSize: '11px', color: 'var(--color-fog)', marginBottom: '8px' }}>
                生成音声が参照音声からブレる場合、話者コンテキストのK/V射影をスケールして話者性を強力に固定します。
              </div>

              <div className="grid-3">
                <div>
                  <div className="input-label" style={{ fontSize: '11px' }}>K/V スケール (speaker_kv_scale)</div>
                  <input
                    type="number"
                    className="styled-input"
                    step={0.1}
                    min={1.0}
                    max={3.0}
                    placeholder="未設定 (OFF)"
                    value={params.speaker_kv_scale ?? ''}
                    onChange={(e) => {
                      const val = e.target.value.trim();
                      handleChange('speaker_kv_scale', val === '' ? undefined : parseFloat(val));
                    }}
                  />
                </div>
                <div>
                  <div className="input-label" style={{ fontSize: '11px' }}>適用開始 t (speaker_kv_min_t)</div>
                  <input
                    type="number"
                    className="styled-input"
                    step={0.05}
                    min={0.0}
                    max={1.0}
                    value={params.speaker_kv_min_t ?? 0.9}
                    onChange={(e) => handleChange('speaker_kv_min_t', parseFloat(e.target.value))}
                  />
                </div>
                <div>
                  <div className="input-label" style={{ fontSize: '11px' }}>適用最大レイヤー数</div>
                  <input
                    type="number"
                    className="styled-input"
                    step={1}
                    min={1}
                    placeholder="全層 (デフォルト)"
                    value={params.speaker_kv_max_layers ?? ''}
                    onChange={(e) => {
                      const val = e.target.value.trim();
                      handleChange('speaker_kv_max_layers', val === '' ? undefined : parseInt(val));
                    }}
                  />
                </div>
              </div>
            </div>

            {/* C. 発話安定化・ノイズ制御 (Truncation & Rescaling) */}
            <div style={{ background: 'var(--color-obsidian)', padding: '12px', borderRadius: 'var(--radius-inputs)', border: '1px solid var(--color-graphite)' }}>
              <div style={{ fontSize: '12.5px', fontWeight: 590, color: 'var(--color-paper)', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <ShieldCheck size={14} style={{ color: 'var(--color-signal-teal)' }} />
                初期ノイズ抑制 & スコアリスケーリング (発話の安定化)
              </div>
              <div style={{ fontSize: '11px', color: 'var(--color-fog)', marginBottom: '8px' }}>
                初期ガウスノイズを縮小して発話のブレ・かすれ・暴走を抑制します（例: 0.85〜0.9）。
              </div>

              <div className="grid-3">
                <div>
                  <div className="input-label" style={{ fontSize: '11px' }}>ノイズ抑制率 (Truncation Factor)</div>
                  <input
                    type="number"
                    className="styled-input"
                    step={0.05}
                    min={0.5}
                    max={1.0}
                    placeholder="未設定 (OFF)"
                    value={params.truncation_factor ?? ''}
                    onChange={(e) => {
                      const val = e.target.value.trim();
                      handleChange('truncation_factor', val === '' ? undefined : parseFloat(val));
                    }}
                  />
                </div>
                <div>
                  <div className="input-label" style={{ fontSize: '11px' }}>rescale_k (スコア再スケーリング)</div>
                  <input
                    type="number"
                    className="styled-input"
                    step={0.1}
                    placeholder="未設定"
                    value={params.rescale_k ?? ''}
                    onChange={(e) => {
                      const val = e.target.value.trim();
                      handleChange('rescale_k', val === '' ? undefined : parseFloat(val));
                    }}
                  />
                </div>
                <div>
                  <div className="input-label" style={{ fontSize: '11px' }}>rescale_sigma</div>
                  <input
                    type="number"
                    className="styled-input"
                    step={0.1}
                    placeholder="未設定"
                    value={params.rescale_sigma ?? ''}
                    onChange={(e) => {
                      const val = e.target.value.trim();
                      handleChange('rescale_sigma', val === '' ? undefined : parseFloat(val));
                    }}
                  />
                </div>
              </div>
            </div>

            {/* D. 参照音声の音響処理 & 末尾無音トリミング */}
            <div className="grid-2">
              {/* 参照音声音響処理 */}
              <div style={{ background: 'var(--color-obsidian)', padding: '12px', borderRadius: 'var(--radius-inputs)', border: '1px solid var(--color-graphite)' }}>
                <div style={{ fontSize: '12px', fontWeight: 590, color: 'var(--color-paper)', marginBottom: '6px' }}>
                  参照音声の音響処理 (Reference Audio)
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div>
                    <div className="input-label" style={{ fontSize: '11px' }}>参照音声 上限秒数 (max_ref_seconds)</div>
                    <input
                      type="number"
                      className="styled-input"
                      step={5}
                      min={0}
                      value={params.max_ref_seconds ?? 30.0}
                      onChange={(e) => handleChange('max_ref_seconds', parseFloat(e.target.value))}
                    />
                    <span style={{ fontSize: '10px', color: 'var(--color-fog)' }}>
                      v4.1モデルは最大120秒まで対応。0で上限無効化。
                    </span>
                  </div>
                  <div>
                    <div className="input-label" style={{ fontSize: '11px', display: 'flex', alignItems: 'center' }}>
                      <span>音量正規化目標 (ref_normalize_db)</span>
                      {renderParamResetBadge('ref_normalize_db')}
                    </div>
                    <input
                      type="number"
                      className="styled-input"
                      step={1}
                      value={params.ref_normalize_db ?? -16.0}
                      onChange={(e) => handleChange('ref_normalize_db', parseFloat(e.target.value))}
                    />
                    <span style={{ fontSize: '10px', color: 'var(--color-fog)' }}>
                      DACVAEエンコード前の目標dB（デフォルト: -16.0dB）
                    </span>
                  </div>
                </div>
              </div>

              {/* 末尾無音トリミング (Tail Trimming) */}
              <div style={{ background: 'var(--color-obsidian)', padding: '12px', borderRadius: 'var(--radius-inputs)', border: '1px solid var(--color-graphite)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 590, color: 'var(--color-paper)' }}>
                    末尾無音トリミング (Tail Trimming)
                  </span>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={params.trim_tail ?? true}
                      onChange={(e) => handleChange('trim_tail', e.target.checked)}
                    />
                    <span>有効化</span>
                  </label>
                </div>
                <div style={{ fontSize: '11px', color: 'var(--color-fog)', marginBottom: '8px' }}>
                  音声末尾の無音・ブレスノイズ区間を自動検出しカットします。
                </div>

                <div className="grid-3">
                  <div>
                    <div className="input-label" style={{ fontSize: '10px' }}>窓サイズ (Window)</div>
                    <input
                      type="number"
                      className="styled-input"
                      step={5}
                      min={5}
                      value={params.tail_window_size ?? 20}
                      onChange={(e) => handleChange('tail_window_size', parseInt(e.target.value))}
                    />
                  </div>
                  <div>
                    <div className="input-label" style={{ fontSize: '10px' }}>標準偏差閾値</div>
                    <input
                      type="number"
                      className="styled-input"
                      step={0.01}
                      min={0.01}
                      value={params.tail_std_threshold ?? 0.05}
                      onChange={(e) => handleChange('tail_std_threshold', parseFloat(e.target.value))}
                    />
                  </div>
                  <div>
                    <div className="input-label" style={{ fontSize: '10px' }}>平均振幅閾値</div>
                    <input
                      type="number"
                      className="styled-input"
                      step={0.01}
                      min={0.01}
                      value={params.tail_mean_threshold ?? 0.1}
                      onChange={(e) => handleChange('tail_mean_threshold', parseFloat(e.target.value))}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* E. デコード方式 & K/V キャッシュ */}
            <div className="grid-2">
              <div>
                <div className="input-label" style={{ fontSize: '11px' }}>DACVAE デコード方式 (Decode Mode)</div>
                <select
                  className="styled-select"
                  value={params.decode_mode ?? 'sequential'}
                  onChange={(e) => handleChange('decode_mode', e.target.value)}
                >
                  <option value="sequential">sequential (逐次デコード - 省VRAM推奨)</option>
                  <option value="batch">batch (一括デコード - 高速)</option>
                </select>
              </div>
              <div>
                <div className="input-label" style={{ fontSize: '11px', display: 'flex', alignItems: 'center' }}>
                  <span>Sway サンプリング係数 (sway_coeff)</span>
                  {renderParamResetBadge('sway_coeff')}
                </div>
                <input
                  type="number"
                  className="styled-input"
                  step={0.1}
                  value={params.sway_coeff ?? -1.0}
                  onChange={(e) => handleChange('sway_coeff', parseFloat(e.target.value))}
                />
              </div>
            </div>

            {/* F. TeaCache 高速化設定 */}
            <div
              style={{
                background: 'var(--color-obsidian)',
                padding: '12px',
                borderRadius: 'var(--radius-inputs)',
                border: '1px solid var(--color-graphite)',
                opacity: !isFeatureSupported(params.inference_backend || 'pytorch', 'tea_cache') ? 0.6 : 1.0,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div className="input-label" style={{ margin: 0, fontSize: '12px', color: 'var(--color-paper)', display: 'flex', alignItems: 'center' }}>
                  <span>TeaCache スキップ強度: </span>
                  <span style={{ color: 'var(--color-acid-lime)', fontWeight: 590, marginLeft: '4px' }}>
                    {params.tea_cache_strength ?? 0}
                  </span>
                  {renderParamResetBadge('tea_cache_strength')}
                  {renderDisabledFeatureBadge('tea_cache')}
                </div>
                <span style={{ fontSize: '11px', color: (params.tea_cache_strength ?? 0) > 0 ? 'var(--color-acid-lime)' : 'var(--color-fog)' }}>
                  {(params.tea_cache_strength ?? 0) > 0 ? '⚡ 約 1.3〜1.6倍 高速化中' : 'OFF'}
                </span>
              </div>
              <div style={{ fontSize: '11px', color: 'var(--color-fog)', marginTop: '2px', marginBottom: '6px' }}>
                類似した層の計算をスキップして高速化します（推奨値: 0.7。音質を保ちながら高速化）。
              </div>
              <input
                type="range"
                min={0}
                max={1.2}
                step={0.05}
                disabled={!isFeatureSupported(params.inference_backend || 'pytorch', 'tea_cache')}
                value={params.tea_cache_strength ?? 0}
                onChange={(e) => handleChange('tea_cache_strength', parseFloat(e.target.value))}
                style={{ width: '100%', cursor: !isFeatureSupported(params.inference_backend || 'pytorch', 'tea_cache') ? 'not-allowed' : 'pointer' }}
              />

              <div className="grid-2" style={{ marginTop: '8px' }}>
                <div>
                  <div className="input-label" style={{ fontSize: '11px' }}>Warmup Steps (ウォームアップ)</div>
                  <input
                    type="number"
                    className="styled-input"
                    step={1}
                    min={0}
                    max={5}
                    disabled={!isFeatureSupported(params.inference_backend || 'pytorch', 'tea_cache')}
                    value={params.tea_cache_warmup_steps ?? 2}
                    onChange={(e) => handleChange('tea_cache_warmup_steps', parseInt(e.target.value))}
                  />
                </div>
                <div>
                  <div className="input-label" style={{ fontSize: '11px' }}>最大スキップ比率</div>
                  <input
                    type="number"
                    className="styled-input"
                    step={0.05}
                    min={0.1}
                    max={1.0}
                    disabled={!isFeatureSupported(params.inference_backend || 'pytorch', 'tea_cache')}
                    value={params.tea_cache_max_skip_ratio ?? 0.5}
                    onChange={(e) => handleChange('tea_cache_max_skip_ratio', parseFloat(e.target.value))}
                  />
                </div>
              </div>
            </div>

            {/* G. システムトグル: Context KV Cache, Preload, Compile, Debug */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {/* Context KV Cache */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px', background: 'var(--color-obsidian)', borderRadius: 'var(--radius-buttons)', border: '1px solid var(--color-graphite)' }}>
                <div>
                  <div style={{ fontSize: '12.5px', fontWeight: 510, color: 'var(--color-paper)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Activity size={14} style={{ color: 'var(--color-signal-teal)' }} />
                    コンテキスト K/V キャッシュ (context_kv_cache)
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--color-fog)' }}>
                    Text / Caption / Speaker の射影を事前計算してサンプリングループを大幅に高速化します（推奨: ON）。
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={params.context_kv_cache !== false}
                  onChange={(e) => handleChange('context_kv_cache', e.target.checked)}
                  style={{ width: '16px', height: '16px', accentColor: 'var(--color-acid-lime)', cursor: 'pointer' }}
                />
              </div>

              {/* Preload */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px', background: 'var(--color-obsidian)', borderRadius: 'var(--radius-buttons)', border: '1px solid var(--color-graphite)' }}>
                <div>
                  <div style={{ fontSize: '12.5px', fontWeight: 510, color: 'var(--color-paper)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Cpu size={14} style={{ color: 'var(--color-acid-lime)' }} />
                    起動時にモデルを事前読み込み (Preload)
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--color-fog)' }}>
                    起動直後にバックグラウンドでモデルを展開し、初回の待ち時間をゼロにします。
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={params.preload_model_on_startup !== false}
                  onChange={(e) => handleChange('preload_model_on_startup', e.target.checked)}
                  style={{ width: '16px', height: '16px', accentColor: 'var(--color-acid-lime)', cursor: 'pointer' }}
                />
              </div>

              {/* Torch Compile */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px',
                  background: 'var(--color-obsidian)',
                  borderRadius: 'var(--radius-buttons)',
                  border: '1px solid var(--color-graphite)',
                  opacity: !isFeatureSupported(params.inference_backend || 'pytorch', 'torch_compile') ? 0.6 : 1.0,
                }}
              >
                <div>
                  <div style={{ fontSize: '12.5px', fontWeight: 510, color: 'var(--color-paper)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Zap size={14} style={{ color: 'var(--color-signal-teal)' }} />
                    <span>torch.compile を有効化 (実験的)</span>
                    {renderDisabledFeatureBadge('torch_compile')}
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--color-fog)' }}>
                    PyTorch Inductor でモデルをコンパイルします（初回に数分コンパイル時間を要します）。
                  </div>
                </div>
                <input
                  type="checkbox"
                  disabled={!isFeatureSupported(params.inference_backend || 'pytorch', 'torch_compile')}
                  checked={!!params.compile_model}
                  onChange={(e) => handleChange('compile_model', e.target.checked)}
                  style={{ width: '16px', height: '16px', accentColor: 'var(--color-acid-lime)', cursor: !isFeatureSupported(params.inference_backend || 'pytorch', 'torch_compile') ? 'not-allowed' : 'pointer' }}
                />
              </div>

              {/* Debug Logs */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px', background: 'var(--color-obsidian)', borderRadius: 'var(--radius-buttons)', border: '1px solid var(--color-graphite)' }}>
                <div>
                  <div style={{ fontSize: '12.5px', fontWeight: 510, color: 'var(--color-paper)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Bug size={14} style={{ color: 'var(--color-coral-red)' }} />
                    詳細デバッグログを出力
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--color-fog)' }}>
                    VOICEVOX 通信や推論処理の詳細プロファイルをシステムログにリアルタイム出力します。
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={!!params.debug_logs}
                  onChange={(e) => handleChange('debug_logs', e.target.checked)}
                  style={{ width: '16px', height: '16px', accentColor: 'var(--color-acid-lime)', cursor: 'pointer' }}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
