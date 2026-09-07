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
} from 'lucide-react';
import { GenerationParams, ServerStatus } from '../types';
import { invoke } from '@tauri-apps/api/core';
import { openFileDialog } from '../utils/dialog';

interface SettingsViewProps {
  params: GenerationParams;
  setParams: React.Dispatch<React.SetStateAction<GenerationParams>>;
  status: ServerStatus;
  onOpenTutorial?: () => void;
  onOpenIntegrationGuide?: () => void;
}

const DEFAULT_SETTINGS_PARAMS: GenerationParams = {
  checkpoint: 'Irodori-TTS-v4.1-Small-int8-convrot.safetensors',
  model_device: 'cuda',
  model_precision: 'int8-convrot',
  codec_device: 'cuda',
  codec_precision: 'bf16',
  text: '',
  num_candidates: 1,
  num_steps: 20,
  cfg_scale_text: 3.0,
  cfg_scale_caption: 3.0,
  t_schedule_mode: 'linear',
  sway_coeff: -1.0,
  duration_scale: 1.0,
  debug_logs: false,
  preload_model_on_startup: true,
  compile_model: false,
  compile_dynamic: false,
  tea_cache_strength: 0.7,
  tea_cache_cosine_threshold: 0.0,
  tea_cache_warmup_steps: 2,
  tea_cache_max_skip_ratio: 0.5,
};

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

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <button
            type="button"
            className="btn-secondary"
            style={{ fontSize: '12px', padding: '6px 12px' }}
            onClick={handleResetDefaults}
            title="すべてのパラメータを初期推奨値に戻します"
          >
            <RotateCcw size={13} />
            <span>デフォルトに戻す</span>
          </button>
          <span className="badge badge-green">✓ 設定は自動保存されます</span>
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
          <div className="input-label" style={{ fontSize: '11px' }}>モデル精度 (Precision)</div>
          <select
            className="styled-select"
            value={params.model_precision}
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

      {/* パフォーマンス プリセット ボタン */}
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
          <div style={{ fontSize: '12.5px', fontWeight: 510, color: 'var(--color-paper)' }}>
            推論パフォーマンス プリセット
          </div>
          <div style={{ fontSize: '11px', color: 'var(--color-fog)' }}>
            PCのスペックや目的に合わせてワンクリックで最適な設定を適用
          </div>
        </div>
        <div style={{ display: 'flex', gap: '6px' }}>
          <button
            type="button"
            className="btn-secondary"
            style={{ fontSize: '11.5px', padding: '5px 12px' }}
            onClick={() => {
              setParams((prev) => ({
                ...prev,
                model_precision: 'int8-convrot',
                codec_precision: 'bf16',
                num_steps: 20,
                tea_cache_strength: 0.7,
                tea_cache_warmup_steps: 2,
                compile_model: false,
              }));
              alert('⚡ ConvRot (INT8 W8A8) プリセットを適用しました。\n(Model: int8-convrot, Steps: 20, TeaCache: 0.7)');
            }}
          >
            <Zap size={13} style={{ color: 'var(--color-acid-lime)' }} />
            <span>⚡ 最速 ConvRot (INT8)</span>
          </button>
          <button
            type="button"
            className="btn-secondary"
            style={{ fontSize: '11.5px', padding: '5px 12px' }}
            onClick={() => {
              setParams((prev) => ({
                ...prev,
                model_precision: 'bf16',
                codec_precision: 'bf16',
                num_steps: 20,
                tea_cache_strength: 0.7,
                tea_cache_warmup_steps: 2,
                compile_model: false,
              }));
              alert('🚀 高速モード (BF16) プリセットを適用しました。\n(Model: bf16, Steps: 20, TeaCache: 0.7)');
            }}
          >
            <span>🚀 高速モード (BF16)</span>
          </button>
          <button
            type="button"
            className="btn-secondary"
            style={{ fontSize: '11.5px', padding: '5px 12px' }}
            onClick={() => {
              setParams((prev) => ({
                ...prev,
                model_precision: 'fp32',
                codec_precision: 'fp32',
                num_steps: 30,
                tea_cache_strength: 0.0,
                compile_model: false,
              }));
              alert('標準モード (FP32) プリセットを適用しました。\n(Model: fp32, Steps: 30, TeaCache: OFF)');
            }}
          >
            <span>標準モード (FP32)</span>
          </button>
        </div>
      </div>

      {/* ========================================================= */}
      {/* 2. 詳細設定エリア (Advanced Settings — アコーディオン折りたたみ) */}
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
            <span>高度なパラメータ設定 (サンプリング・TeaCache・最適化)</span>
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--color-fog)' }}>
            <span>{showAdvanced ? '閉じる' : '設定を展開'}</span>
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
            {/* サンプリングステップ数 */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div className="input-label" style={{ margin: 0, fontSize: '12px' }}>
                  推論ステップ数 (Sampling Steps):{' '}
                  <span style={{ color: 'var(--color-acid-lime)', fontWeight: 590 }}>{params.num_steps}</span>
                </div>
                <span style={{ fontSize: '11px', color: 'var(--color-fog)' }}>
                  推奨: 15〜20（ステップ数を減らすと高速化）
                </span>
              </div>
              <input
                type="range"
                min={10}
                max={60}
                step={1}
                value={params.num_steps}
                onChange={(e) => handleChange('num_steps', parseInt(e.target.value))}
                style={{ width: '100%', marginTop: '6px' }}
              />
            </div>

            {/* CFG スケール (テキスト追従度 & キャプション追従度) */}
            <div className="grid-2">
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div className="input-label" style={{ margin: 0, fontSize: '12px' }}>
                    テキスト追従度 (CFG Scale Text): {params.cfg_scale_text}
                  </div>
                </div>
                <div style={{ fontSize: '10.5px', color: 'var(--color-ash)', marginBottom: '4px' }}>
                  入力文字の発音の正確さ（推奨: 3.0）
                </div>
                <input
                  type="range"
                  min={1.0}
                  max={7.0}
                  step={0.1}
                  value={params.cfg_scale_text}
                  onChange={(e) => handleChange('cfg_scale_text', parseFloat(e.target.value))}
                  style={{ width: '100%' }}
                />
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div className="input-label" style={{ margin: 0, fontSize: '12px' }}>
                    演技指示追従度 (CFG Scale Caption): {params.cfg_scale_caption}
                  </div>
                </div>
                <div style={{ fontSize: '10.5px', color: 'var(--color-ash)', marginBottom: '4px' }}>
                  VoiceDesignプロンプトへの忠実さ（推奨: 3.0）
                </div>
                <input
                  type="range"
                  min={1.0}
                  max={7.0}
                  step={0.1}
                  value={params.cfg_scale_caption}
                  onChange={(e) => handleChange('cfg_scale_caption', parseFloat(e.target.value))}
                  style={{ width: '100%' }}
                />
              </div>
            </div>

            {/* 話速 & T-Schedule */}
            <div className="grid-3">
              <div>
                <div className="input-label" style={{ fontSize: '11px' }}>話速倍率 (Duration Scale)</div>
                <input
                  type="number"
                  className="styled-input"
                  step={0.05}
                  min={0.5}
                  max={2.0}
                  value={params.duration_scale}
                  onChange={(e) => handleChange('duration_scale', parseFloat(e.target.value))}
                />
              </div>

              <div>
                <div className="input-label" style={{ fontSize: '11px' }}>T-Schedule モード</div>
                <select
                  className="styled-select"
                  value={params.t_schedule_mode}
                  onChange={(e) => handleChange('t_schedule_mode', e.target.value)}
                >
                  <option value="linear">linear (標準リニア)</option>
                  <option value="sway">sway (Swayサンプリング)</option>
                  <option value="cosine">cosine (コサイン)</option>
                </select>
              </div>

              <div>
                <div className="input-label" style={{ fontSize: '11px' }}>Sway 係数 (Sway Coeff)</div>
                <input
                  type="number"
                  className="styled-input"
                  step={0.1}
                  value={params.sway_coeff}
                  onChange={(e) => handleChange('sway_coeff', parseFloat(e.target.value))}
                />
              </div>
            </div>

            {/* TeaCache 高速化設定 */}
            <div style={{ background: 'var(--color-obsidian)', padding: '12px', borderRadius: 'var(--radius-inputs)', border: '1px solid var(--color-graphite)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div className="input-label" style={{ margin: 0, fontSize: '12px', color: 'var(--color-paper)' }}>
                  TeaCache スキップ強度:{' '}
                  <span style={{ color: 'var(--color-acid-lime)', fontWeight: 590 }}>
                    {params.tea_cache_strength ?? 0}
                  </span>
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
                value={params.tea_cache_strength ?? 0}
                onChange={(e) => handleChange('tea_cache_strength', parseFloat(e.target.value))}
                style={{ width: '100%' }}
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
                    value={params.tea_cache_max_skip_ratio ?? 0.5}
                    onChange={(e) => handleChange('tea_cache_max_skip_ratio', parseFloat(e.target.value))}
                  />
                </div>
              </div>
            </div>

            {/* システムトグル: Preload, Compile, Debug */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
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
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px', background: 'var(--color-obsidian)', borderRadius: 'var(--radius-buttons)', border: '1px solid var(--color-graphite)' }}>
                <div>
                  <div style={{ fontSize: '12.5px', fontWeight: 510, color: 'var(--color-paper)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Zap size={14} style={{ color: 'var(--color-signal-teal)' }} />
                    torch.compile を有効化 (実験的)
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--color-fog)' }}>
                    PyTorch Inductor でモデルをコンパイルします（初回に数分コンパイル時間を要します）。
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={!!params.compile_model}
                  onChange={(e) => handleChange('compile_model', e.target.checked)}
                  style={{ width: '16px', height: '16px', accentColor: 'var(--color-acid-lime)', cursor: 'pointer' }}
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
