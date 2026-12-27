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
  isSpeechCppMfModel,
  recommendedParamsForSpeechCppModel,
  SPEECH_CPP_MODEL_CHOICES,
  SpeechCppModelChoice,
  speechCppModelChoice,
  speechCppModelProfile,
  speechCppSamplingSummary,
  speechCppStepsConfig,
} from '../utils/speechCppModels';
import {
  DEFAULT_GENERATION_PARAMS,
  isParamModified,
  getModifiedParamKeys,
  resetSingleParam,
  formatDefaultValue,
} from '../utils/paramsDiff';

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
  onOpenTutorial,
  onOpenIntegrationGuide,
}) => {
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);
  const [outputDir, setOutputDir] = useState<string>(() => {
    return localStorage.getItem('irodori_gui_output_dir') || '';
  });
  const [mcpCopied, setMcpCopied] = useState<string | null>(null);
  const [navigateAfterRegister, setNavigateAfterRegisterState] = useState<boolean>(() => getNavigateAfterRegister());

  // Parameter modification tracking and quick resets
  const modifiedParamKeys = getModifiedParamKeys(params);
  const modelProfile = speechCppModelProfile(params.speech_cpp_model);
  const isMfModel = isSpeechCppMfModel(params.speech_cpp_model);
  const stepsConfig = speechCppStepsConfig(params.speech_cpp_model);
  const stepsEditable = stepsConfig.editable;
  const clampedSteps = stepsEditable
    ? Math.min(stepsConfig.max, Math.max(stepsConfig.min, params.num_steps ?? stepsConfig.defaultSteps))
    : stepsConfig.defaultSteps;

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

  const handleCopyMcpConfig = async (clientType: 'claude' | 'cursor' | 'antigravity') => {
    let mcpPath = 'C:\\Workspace\\IrodoriGUI\\dist_release\\irodori_mcp.exe';
    try {
      mcpPath = await invoke<string>('get_mcp_binary_path');
    } catch {
      // Fallback to default path
    }
    let configStr = '';

    if (clientType === 'claude') {
      configStr = JSON.stringify(
        {
          mcpServers: {
            'irodori-tts': {
              command: mcpPath,
              args: [],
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
          command: mcpPath,
          args: [],
        },
        null,
        2
      );
    } else {
      // antigravity / cline / generic
      configStr = JSON.stringify(
        {
          'irodori-tts': {
            command: mcpPath,
            args: [],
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

  const handleChange = (key: keyof GenerationParams, value: any) => {
    setParams((prev) => ({ ...prev, [key]: value }));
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

      {/* 推論エンジン (speech.cpp 専業) */}
      <div
        style={{
          background: 'var(--color-obsidian)',
          padding: '16px',
          borderRadius: 'var(--radius-inputs)',
          border: '1px solid var(--color-graphite)',
          boxShadow: '0 2px 8px rgba(0, 0, 0, 0.2)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Cpu size={16} style={{ color: 'var(--color-signal-teal)' }} />
            <span style={{ color: 'var(--color-paper)', fontSize: '13px', fontWeight: 600 }}>
              推論エンジン (speech.cpp / C++ ネイティブ)
            </span>
          </div>
          <span className="badge badge-teal">speech.cpp (Vulkan / CPU)</span>
        </div>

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
                      const rec = recommendedParamsForSpeechCppModel(choice);
                      setParams((prev) => ({
                        ...prev,
                        speech_cpp_model: choice,
                        ...rec,
                      }));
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
                    placeholder="例: irodori-tts-v5-mf:q8_0, irodori-tts-v5:q8_0, irodori-tts-large または GGUF ファイルのフルパス"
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

            <div className="grid-2" style={{ alignItems: 'center' }}>
              <div>
                <label className="input-label" style={{ fontSize: '11px', display: 'flex', justifyContent: 'space-between' }}>
                  <span>参照音声の最大長 (秒 / 推奨: 5〜8s)</span>
                  <span style={{ color: 'var(--color-signal-teal)' }}>{params.speech_cpp_max_ref_seconds ?? 8}s</span>
                </label>
                <input
                  type="number"
                  step="1"
                  min="3"
                  max="60"
                  className="styled-input"
                  value={params.speech_cpp_max_ref_seconds ?? 8}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    handleChange('speech_cpp_max_ref_seconds', isNaN(v) ? 8 : Math.min(60, Math.max(3, v)));
                  }}
                  style={{ width: '100%', fontSize: '11.5px' }}
                />
              </div>
              <div>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11.5px', color: 'var(--color-paper)', cursor: 'pointer', marginTop: '14px' }}>
                  <input
                    type="checkbox"
                    checked={params.speech_cpp_eager_start ?? true}
                    onChange={(e) => handleChange('speech_cpp_eager_start', e.target.checked)}
                  />
                  <span>アプリ起動時に speech serve を事前起動する (Eager Start)</span>
                </label>
              </div>
            </div>

            {modelProfile === 'v5' && (
              <div style={{ background: 'rgba(0, 245, 212, 0.04)', border: '1px solid rgba(0, 245, 212, 0.25)', borderRadius: 'var(--radius-inputs)', padding: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--color-signal-teal)' }}>
                  Irodori-TTS v5 詳細設定（タグ強度・継続時間・CFGタイミング）
                </div>
                <div className="grid-2">
                  <div>
                    <label className="input-label" style={{ fontSize: '11px', display: 'flex', justifyContent: 'space-between' }}>
                      <span>タグ CFG (cfg_scale_tag)</span>
                      <span style={{ color: 'var(--color-signal-teal)' }}>{params.cfg_scale_tag ?? 5.0}</span>
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      max="15"
                      className="styled-input"
                      value={params.cfg_scale_tag ?? 5.0}
                      onChange={(e) => handleChange('cfg_scale_tag', parseFloat(e.target.value) || 0)}
                      style={{ width: '100%', fontSize: '11.5px' }}
                    />
                  </div>
                  <div>
                    <label className="input-label" style={{ fontSize: '11px', display: 'flex', justifyContent: 'space-between' }}>
                      <span>声質説明 CFG (cfg_scale_voice_caption)</span>
                      <span style={{ color: 'var(--color-signal-teal)' }}>{params.cfg_scale_voice_caption ?? 3.0}</span>
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      max="15"
                      className="styled-input"
                      value={params.cfg_scale_voice_caption ?? 3.0}
                      onChange={(e) => handleChange('cfg_scale_voice_caption', parseFloat(e.target.value) || 0)}
                      style={{ width: '100%', fontSize: '11.5px' }}
                    />
                  </div>
                </div>
                <div className="grid-3">
                  <div>
                    <label className="input-label" style={{ fontSize: '10.5px' }}>cfg_min_t_tag</label>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      max="1"
                      className="styled-input"
                      value={params.cfg_min_t_tag ?? 0.7}
                      onChange={(e) => handleChange('cfg_min_t_tag', parseFloat(e.target.value) || 0)}
                      style={{ width: '100%', fontSize: '11.5px' }}
                    />
                  </div>
                  <div>
                    <label className="input-label" style={{ fontSize: '10.5px' }}>cfg_min_t_instructions</label>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      max="1"
                      className="styled-input"
                      value={params.cfg_min_t_instructions ?? 0.7}
                      onChange={(e) => handleChange('cfg_min_t_instructions', parseFloat(e.target.value) || 0)}
                      style={{ width: '100%', fontSize: '11.5px' }}
                    />
                  </div>
                  <div>
                    <label className="input-label" style={{ fontSize: '10.5px' }}>cfg_min_t_voice_caption</label>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      max="1"
                      className="styled-input"
                      value={params.cfg_min_t_voice_caption ?? 0.7}
                      onChange={(e) => handleChange('cfg_min_t_voice_caption', parseFloat(e.target.value) || 0)}
                      style={{ width: '100%', fontSize: '11.5px' }}
                    />
                  </div>
                </div>
                <div className="grid-2">
                  <div>
                    <label className="input-label" style={{ fontSize: '11px' }}>CFG モード (cfg_guidance_mode)</label>
                    <select
                      className="styled-input"
                      value={params.cfg_guidance_mode === 'alternating' ? 'alternating' : 'independent'}
                      onChange={(e) => handleChange('cfg_guidance_mode', e.target.value as 'independent' | 'alternating')}
                      style={{ width: '100%', fontSize: '11.5px' }}
                    >
                      <option value="independent">independent (標準)</option>
                      <option value="alternating">alternating (交互)</option>
                    </select>
                  </div>
                  <div>
                    <label className="input-label" style={{ fontSize: '11px' }}>固定秒数 (seconds: 0=自動, 最大60s)</label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      max="60"
                      className="styled-input"
                      value={params.seconds ?? 0}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        handleChange('seconds', isNaN(v) || v <= 0 ? 0 : Math.min(v, 60));
                      }}
                      style={{ width: '100%', fontSize: '11.5px' }}
                    />
                  </div>
                </div>
              </div>
            )}

            {modelProfile === 'v5-mf' && (
              <div style={{ background: 'rgba(0, 245, 212, 0.04)', border: '1px solid rgba(0, 245, 212, 0.25)', borderRadius: 'var(--radius-inputs)', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--color-signal-teal)' }}>
                  Irodori-TTS v5 Small MF 詳細設定（最大60秒・4ステップ固定）
                </div>
                <div style={{ fontSize: '11px', color: 'var(--color-ash)', lineHeight: 1.5 }}>
                  MeanFlow 版のため CFG 系設定と <code>voice_caption</code>（声質説明）は非対応です。感情タグ・話し方指示（<code>instructions</code>）・継続発話・段落一括合成は利用できます。
                </div>
                <div style={{ maxWidth: '280px' }}>
                  <label className="input-label" style={{ fontSize: '11px' }}>固定秒数 (seconds: 0=自動, 最大60s)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="60"
                    className="styled-input"
                    value={params.seconds ?? 0}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      handleChange('seconds', isNaN(v) || v <= 0 ? 0 : Math.min(v, 60));
                    }}
                    style={{ width: '100%', fontSize: '11.5px' }}
                  />
                </div>
              </div>
            )}

          </div>
      </div>

      {/* 音声出力先フォルダ & キャラクター登録後の画面遷移 */}
      <div className="grid-2">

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
                speech_cpp_model: 'irodori-tts-mf',
                num_steps: 4,
              }));
              alert('⚡ 最速 MF プリセットを適用しました。\n(Model: irodori-tts-mf, Steps: 4)');
            }}
          >
            <Zap size={13} style={{ color: 'var(--color-acid-lime)' }} />
            <span>⚡ 最速 MF (4 Steps)</span>
          </button>
          <button
            type="button"
            className="btn-secondary"
            style={{ fontSize: '11.5px', padding: '5px 10px' }}
            onClick={() => {
              setParams((prev) => ({
                ...prev,
                speech_cpp_model: 'irodori-tts',
                num_steps: 16,
                cfg_scale_text: 3.0,
                cfg_scale_speaker: 5.0,
                cfg_scale_caption: 3.0,
              }));
              alert('🚀 通常版 バランス (16 Steps) プリセットを適用しました。\n(Model: irodori-tts, Steps: 16, CFG: 3.0/5.0/3.0)');
            }}
          >
            <span>🚀 通常版 バランス (16 Steps)</span>
          </button>
          <button
            type="button"
            className="btn-secondary"
            style={{ fontSize: '11.5px', padding: '5px 10px' }}
            onClick={() => {
              setParams((prev) => ({
                ...prev,
                speech_cpp_model: 'irodori-tts-v5',
                num_steps: 40,
                cfg_scale_text: 3.0,
                cfg_scale_speaker: 5.0,
                cfg_scale_caption: 5.0,
                truncation_factor: 0.9,
              }));
              alert('💎 v5 高品質・安定 (40 Steps) プリセットを適用しました。\n(Model: irodori-tts-v5, Steps: 40, Truncation: 0.9)');
            }}
          >
            <span>💎 v5 高品質・安定 (40 Steps)</span>
          </button>
          <button
            type="button"
            className="btn-secondary"
            style={{ fontSize: '11.5px', padding: '5px 10px' }}
            onClick={() => {
              setParams((prev) => ({
                ...prev,
                speech_cpp_model: 'irodori-tts-v5-mf',
                num_steps: 4,
              }));
              alert('⚡ v5-MF 高速 (4 Steps) プリセットを適用しました。\n(Model: irodori-tts-v5-mf, Steps: 4)');
            }}
          >
            <Zap size={13} style={{ color: 'var(--color-signal-teal)' }} />
            <span>⚡ v5-MF 高速 (4 Steps)</span>
          </button>
          <button
            type="button"
            className="btn-secondary"
            style={{ fontSize: '11.5px', padding: '5px 10px' }}
            onClick={() => {
              setParams((prev) => ({
                ...prev,
                cfg_scale_speaker: 6.5,
                cfg_scale_caption: 5.0,
                speaker_kv_scale: 1.2,
              }));
              alert('🎭 声真似・演技強調モードを適用しました。\n(Speaker CFG: 6.5, Caption CFG: 5.0, Speaker KV Scale: 1.2)');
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
          <div style={{ background: 'var(--color-obsidian)', padding: '12px 14px', borderRadius: 'var(--radius-inputs)', border: '1px solid var(--color-graphite)', opacity: isMfModel ? 0.55 : 1 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
              <div className="input-label" style={{ margin: 0, fontSize: '12px', display: 'flex', alignItems: 'center' }}>
                <span>話者類似度 (Speaker CFG): </span>
                <span style={{ color: 'var(--color-signal-teal)', fontWeight: 600, marginLeft: '4px' }}>
                  {isMfModel ? '非対応' : (params.cfg_scale_speaker ?? 5.0)}
                </span>
                {!isMfModel && renderParamResetBadge('cfg_scale_speaker')}
              </div>
            </div>
            <div style={{ fontSize: '11px', color: 'var(--color-fog)', marginBottom: '6px' }}>
              {isMfModel ? 'MF モデルは CFG 非対応です（通常版 / v5 で調整可能）。' : '参照音声の声色・特徴をどれだけ強く反映するか（標準: 5.0）。'}
            </div>
            <input
              type="range"
              min={1.0}
              max={10.0}
              step={0.5}
              disabled={isMfModel}
              value={params.cfg_scale_speaker ?? 5.0}
              onChange={(e) => handleChange('cfg_scale_speaker', parseFloat(e.target.value))}
              style={{ width: '100%', cursor: isMfModel ? 'not-allowed' : 'pointer' }}
            />
          </div>

          {/* 滑舌・発音の強さ (Text CFG) */}
          <div style={{ background: 'var(--color-obsidian)', padding: '12px 14px', borderRadius: 'var(--radius-inputs)', border: '1px solid var(--color-graphite)', opacity: isMfModel ? 0.55 : 1 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
              <div className="input-label" style={{ margin: 0, fontSize: '12px', display: 'flex', alignItems: 'center' }}>
                <span>滑舌・発音追従度 (Text CFG): </span>
                <span style={{ color: 'var(--color-acid-lime)', fontWeight: 600, marginLeft: '4px' }}>
                  {isMfModel ? '非対応' : (params.cfg_scale_text ?? 3.0)}
                </span>
                {!isMfModel && renderParamResetBadge('cfg_scale_text')}
              </div>
            </div>
            <div style={{ fontSize: '11px', color: 'var(--color-fog)', marginBottom: '6px' }}>
              {isMfModel ? 'MF モデルは CFG 非対応です（通常版 / v5 で調整可能）。' : '文字の読み上げの明瞭さ（標準: 3.0。滑舌が崩れる場合は上げます）。'}
            </div>
            <input
              type="range"
              min={1.0}
              max={7.0}
              step={0.1}
              disabled={isMfModel}
              value={params.cfg_scale_text ?? 3.0}
              onChange={(e) => handleChange('cfg_scale_text', parseFloat(e.target.value))}
              style={{ width: '100%', cursor: isMfModel ? 'not-allowed' : 'pointer' }}
            />
          </div>
        </div>

        {/* 2カラム: 演技指示追従度 (Caption CFG) & 推論ステップ数 (Steps) */}
        <div className="grid-2">
          {/* 演技指示追従度 (Caption CFG) */}
          <div style={{ background: 'var(--color-obsidian)', padding: '12px 14px', borderRadius: 'var(--radius-inputs)', border: '1px solid var(--color-graphite)', opacity: isMfModel ? 0.55 : 1 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
              <div className="input-label" style={{ margin: 0, fontSize: '12px', display: 'flex', alignItems: 'center' }}>
                <span>演技プロンプト追従度 (Instructions CFG): </span>
                <span style={{ color: 'var(--color-lavender)', fontWeight: 600, marginLeft: '4px' }}>
                  {isMfModel ? '非対応' : (params.cfg_scale_caption ?? 3.5)}
                </span>
                {!isMfModel && renderParamResetBadge('cfg_scale_caption')}
              </div>
            </div>
            <div style={{ fontSize: '11px', color: 'var(--color-fog)', marginBottom: '6px' }}>
              {isMfModel ? 'MF モデルは CFG 非対応です（通常版 / v5 で調整可能）。' : '声質・演技指示（instructions）の反映度（推奨: 通常版 3.0 / v5 5.0）。'}
            </div>
            <input
              type="range"
              min={1.0}
              max={7.0}
              step={0.1}
              disabled={isMfModel}
              value={params.cfg_scale_caption ?? 3.5}
              onChange={(e) => handleChange('cfg_scale_caption', parseFloat(e.target.value))}
              style={{ width: '100%', cursor: isMfModel ? 'not-allowed' : 'pointer' }}
            />
          </div>

          {/* 推論ステップ数 */}
          <div style={{ background: 'var(--color-obsidian)', padding: '12px 14px', borderRadius: 'var(--radius-inputs)', border: '1px solid var(--color-graphite)', opacity: !stepsEditable ? 0.55 : 1 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
              <div className="input-label" style={{ margin: 0, fontSize: '12px', display: 'flex', alignItems: 'center' }}>
                <span>推論ステップ数 (Sampling Steps): </span>
                <span style={{ color: 'var(--color-acid-lime)', fontWeight: 600, marginLeft: '4px' }}>
                  {!stepsEditable ? `${stepsConfig.defaultSteps} (自動固定)` : clampedSteps}
                </span>
                {stepsEditable && renderParamResetBadge('num_steps')}
              </div>
              <span style={{ fontSize: '10.5px', color: 'var(--color-fog)' }}>
                {!stepsEditable
                  ? '⚡ MF 固定'
                  : modelProfile === 'v5-mf'
                    ? clampedSteps <= 2 ? '⚡ 最速' : clampedSteps === 3 ? '🚀 高速' : '💎 標準'
                    : clampedSteps <= 16 ? '⚡ 高速' : clampedSteps <= 28 ? '🚀 バランス' : '💎 高品質'}
              </span>
            </div>
            <div style={{ fontSize: '11px', color: 'var(--color-fog)', marginBottom: '6px' }}>
              {!stepsEditable
                ? 'v4 MF モデルは 4 ステップ固定です（通常版=16 / v5=40 推奨）。'
                : modelProfile === 'v5-mf'
                  ? 'v5-MF は 2〜4 ステップを調整可能です（既定: 4。2〜3 でさらに高速化）。'
                  : 'ステップ数が多いほど発話が安定し、少ないほど高速化（通常版推奨: 16 / v5推奨: 40）。'}
            </div>
            <input
              type="range"
              min={stepsConfig.min}
              max={stepsConfig.max}
              step={1}
              disabled={!stepsEditable}
              value={clampedSteps}
              onChange={(e) => handleChange('num_steps', parseInt(e.target.value))}
              style={{ width: '100%', cursor: !stepsEditable ? 'not-allowed' : 'pointer' }}
            />
          </div>
        </div>

        {/* 2カラム: シード値 / 手動秒数オーバーライド */}
        <div className="grid-2">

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

            {/* D. 末尾無音トリミング & Sway サンプリング係数 */}
            <div className="grid-2">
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

              {/* Sway サンプリング係数 */}
              <div style={{ background: 'var(--color-obsidian)', padding: '12px', borderRadius: 'var(--radius-inputs)', border: '1px solid var(--color-graphite)', opacity: isMfModel ? 0.55 : 1 }}>
                <div className="input-label" style={{ fontSize: '12px', fontWeight: 590, display: 'flex', alignItems: 'center', marginBottom: '6px' }}>
                  <span>Sway サンプリング係数 (sway_coeff)</span>
                  {!isMfModel && renderParamResetBadge('sway_coeff')}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--color-fog)', marginBottom: '8px' }}>
                  {isMfModel ? 'MF モデルは非対応です（通常版 / v5 で調整可能）。' : '0 で均一、負値（例: -1.0）でノイズ付近にステップを集約します。'}
                </div>
                <input
                  type="number"
                  className="styled-input"
                  step={0.1}
                  disabled={isMfModel}
                  value={params.sway_coeff ?? -1.0}
                  onChange={(e) => handleChange('sway_coeff', parseFloat(e.target.value))}
                />
              </div>
            </div>

            {/* F. システムトグル: Debug Logs */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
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
