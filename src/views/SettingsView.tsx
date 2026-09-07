import React, { useEffect, useState } from 'react';
import { Sliders, Cpu, Terminal, FileCode, CheckCircle, Bug, Folder } from 'lucide-react';
import { GenerationParams, ServerStatus } from '../types';
import { invoke } from '@tauri-apps/api/core';
import { openFileDialog } from '../utils/dialog';

interface SettingsViewProps {
  params: GenerationParams;
  setParams: React.Dispatch<React.SetStateAction<GenerationParams>>;
  status: ServerStatus;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  params,
  setParams,
  status,
}) => {
  const [irodoriRoot, setIrodoriRoot] = useState<string>('');
  const [isSavingRoot, setIsSavingRoot] = useState<boolean>(false);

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
  const devices = status.server_info?.devices || ['cuda', 'cpu'];
  const serverPrecisions = status.server_info?.default_precisions || [];
  const availablePrecisions = Array.from(new Set(['int8-convrot', 'bf16', 'fp32', 'int8', ...serverPrecisions]));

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

  return (
    <div className="glass-panel" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h3 style={{ fontSize: '15px', fontWeight: 510, letterSpacing: '-0.012em', color: 'var(--color-paper)' }}>モデル & デバイス設定</h3>
        <span className="badge badge-green">
          ✓ 設定は自動保存されます
        </span>
      </div>
      <div style={{ background: 'var(--color-obsidian)', padding: '14px', borderRadius: 'var(--radius-inputs)', border: '1px solid var(--color-graphite)' }}>
        <div className="input-label" style={{ color: 'var(--color-paper)', fontSize: '12px', marginBottom: '4px' }}>
          Irodori-TTS 保存/インストール ディレクトリ
        </div>
        <div style={{ fontSize: '11px', color: 'var(--color-fog)', marginBottom: '8px' }}>
          Python 推論モデル・コードが保存されているフォルダを選択してください (例: J:\Irodori-TTS)。
        </div>

        <div style={{ display: 'flex', gap: '6px' }}>
          <input
            type="text"
            className="styled-input"
            value={irodoriRoot}
            onChange={(e) => setIrodoriRoot(e.target.value)}
            placeholder="例: J:\Irodori-TTS"
          />
          <button type="button" className="btn-secondary" onClick={handleSelectRootFolder}>
            参照
          </button>
          <button
            type="button"
            className="btn-primary"
            style={{ whiteSpace: 'nowrap', padding: '8px 14px', fontSize: '12px' }}
            disabled={isSavingRoot}
            onClick={() => handleSaveRootFolder(irodoriRoot)}
          >
            <span>{isSavingRoot ? '適用中...' : '保存 & エンジン再起動'}</span>
          </button>
        </div>
      </div>

      <div className="grid-2">
        <div>
          <div className="input-label" style={{ fontSize: '11px' }}>
            <span>モデル Checkpoint</span>
            <span style={{ fontSize: '10px', color: 'var(--color-ash)' }}>v4.1-Small / v4.1-Anime 対応</span>
          </div>
          <div style={{ display: 'flex', gap: '6px', marginBottom: '8px' }}>
            <input
              type="text"
              className="styled-input"
              value={params.checkpoint}
              onChange={(e) => handleChange('checkpoint', e.target.value)}
              placeholder="ローカルパス または HuggingFace リポジトリ名"
            />
            <button type="button" className="btn-secondary" onClick={handleBrowseCheckpoint}>
              参照
            </button>
          </div>
          {/* Quick Model Selector Buttons */}
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn-secondary"
              style={{
                fontSize: '11px',
                padding: '3px 8px',
                borderColor: params.checkpoint.includes('v4.1-Small') ? 'var(--color-acid-lime)' : 'var(--color-graphite)',
                color: params.checkpoint.includes('v4.1-Small') ? 'var(--color-acid-lime)' : 'var(--color-mist)',
              }}
              onClick={() => {
                handleChange('checkpoint', 'Irodori-TTS-v4.1-Small-int8-convrot.safetensors');
                handleChange('model_precision', 'int8-convrot');
              }}
              title="公式最新モデル: Irodori-TTS-v4.1-Small (ConvRot W8A8 INT8)"
            >
              ⚡ v4.1-Small (ConvRot)
            </button>
            <button
              type="button"
              className="btn-secondary"
              style={{
                fontSize: '11px',
                padding: '3px 8px',
                borderColor: params.checkpoint.includes('Anime') ? 'var(--color-signal-teal)' : 'var(--color-graphite)',
                color: params.checkpoint.includes('Anime') ? 'var(--color-signal-teal)' : 'var(--color-mist)',
              }}
              onClick={() => {
                handleChange('checkpoint', 'Irodori-TTS-v4.1-Anime-int8-convrot.safetensors');
                handleChange('model_precision', 'int8-convrot');
              }}
              title="アニメ特化モデル: Irodori-TTS-v4.1-Anime (ConvRot W8A8 INT8)"
            >
              ✨ v4.1-Anime (ConvRot)
            </button>
            <button
              type="button"
              className="btn-secondary"
              style={{
                fontSize: '11px',
                padding: '3px 8px',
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

        <div>
          <div className="input-label" style={{ fontSize: '11px' }}>LoRA アダプター パス (オプション)</div>
          <div style={{ display: 'flex', gap: '6px' }}>
            <input
              type="text"
              className="styled-input"
              value={params.lora_adapter || ''}
              onChange={(e) => handleChange('lora_adapter', e.target.value)}
              placeholder="LoRA Adapter ディレクトリパス"
            />
            <button type="button" className="btn-secondary" onClick={handleBrowseLora}>
              参照
            </button>
          </div>
        </div>
      </div>

      <div className="grid-2">
        <div>
          <div className="input-label" style={{ fontSize: '11px' }}>Model 実行デバイス</div>
          <select
            className="styled-select"
            value={params.model_device}
            onChange={(e) => handleChange('model_device', e.target.value)}
          >
            {devices.map((d) => (
              <option key={d} value={d}>
                {d.toUpperCase()}
              </option>
            ))}
          </select>
        </div>

        <div>
          <div className="input-label" style={{ fontSize: '11px' }}>Model 精度 (Precision)</div>
          <select
            className="styled-select"
            value={params.model_precision}
            onChange={(e) => handleChange('model_precision', e.target.value)}
          >
            {availablePrecisions.map((p) => (
              <option key={p} value={p}>
                {p === 'int8-convrot'
                  ? '⚡ ConvRot INT8 (Tensor Core / 高速・低メモリ)'
                  : p === 'bf16'
                  ? '🚀 BF16 (推奨 / 標準高速)'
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

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '6px', borderTop: '1px solid var(--color-graphite)', paddingTop: '14px', flexWrap: 'wrap', gap: '8px' }}>
        <h3 style={{ fontSize: '13px', fontWeight: 510, color: 'var(--color-paper)', margin: 0 }}>
          推論パフォーマンス プリセット
        </h3>
        <div style={{ display: 'flex', gap: '6px' }}>
          <button
            type="button"
            className="btn-secondary"
            style={{ fontSize: '11.5px', padding: '5px 10px' }}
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
            ⚡ ConvRot (INT8)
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
                compile_model: false,
              }));
              alert('🚀 高速モード (BF16) プリセットを適用しました。\n(Model: bf16, Steps: 20, TeaCache: 0.7)');
            }}
          >
            🚀 高速モード (BF16)
          </button>
          <button
            type="button"
            className="btn-secondary"
            style={{ fontSize: '11.5px', padding: '5px 10px' }}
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
            標準モード (FP32)
          </button>
        </div>
      </div>

      {/* torch.compile toggle */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'var(--color-obsidian)', padding: '10px 14px', borderRadius: 'var(--radius-inputs)', border: '1px solid var(--color-graphite)' }}>
        <div>
          <div style={{ fontWeight: 600, fontSize: '14px', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Cpu size={16} color="var(--accent-purple)" />
            torch.compile を有効化
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
            Triton/Inductor で推論をコンパイル。初回生成時にコンパイル時間がかかります。TeaCache 使用時は自動的に無効化されます。
          </div>
        </div>
        <label style={{ position: 'relative', display: 'inline-block', width: '46px', height: '24px', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={!!params.compile_model}
            onChange={(e) => handleChange('compile_model', e.target.checked)}
            style={{ opacity: 0, width: 0, height: 0 }}
          />
          <span
            style={{
              position: 'absolute',
              top: 0, left: 0, right: 0, bottom: 0,
              backgroundColor: params.compile_model ? 'var(--accent-purple)' : 'rgba(255, 255, 255, 0.2)',
              borderRadius: '24px',
              transition: '0.2s',
            }}
          >
            <span
              style={{
                position: 'absolute',
                content: '""',
                height: '18px',
                width: '18px',
                left: params.compile_model ? '24px' : '3px',
                bottom: '3px',
                backgroundColor: 'white',
                borderRadius: '50%',
                transition: '0.2s',
              }}
            />
          </span>
        </label>
      </div>

      {/* TeaCache block-skip */}
      <div style={{ background: 'rgba(10, 12, 18, 0.5)', padding: '14px 18px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div className="input-label" style={{ marginBottom: 0 }}>
            TeaCache ブロックスキップ強度: <span style={{ color: 'var(--accent-purple)', fontWeight: 700 }}>{params.tea_cache_strength ?? 0}</span>
          </div>
          <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
            {(params.tea_cache_strength ?? 0) > 0 ? '⚡ 約 1.3〜1.6倍 高速化中' : '無効'}
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={params.tea_cache_strength ?? 0}
          onChange={(e) => handleChange('tea_cache_strength', parseFloat(e.target.value))}
          style={{ width: '100%', marginTop: '8px' }}
        />
        <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
          変化が小さい DiT ブロック計算をキャッシュ再利用してスキップします (推奨値: 0.7)。音質劣化なしで推論時間を大幅カットします。
        </div>
        <div style={{ fontSize: '12px', color: 'var(--warning, #e0a53e)', marginTop: '4px' }}>
          注意: 有効化すると CUDA Graph が無効になり通常は生成が遅くなります (Graph 約5倍高速 vs ブロックスキップ)。デフォルト 0 (無効) のまま推奨。
        </div>

        <div className="grid-3" style={{ marginTop: '10px' }}>
          <div>
            <div className="input-label">Cosine 閾値: {params.tea_cache_cosine_threshold ?? 0}</div>
            <input
              type="number"
              className="styled-input"
              step={0.01}
              min={0}
              max={1}
              value={params.tea_cache_cosine_threshold ?? 0}
              onChange={(e) => handleChange('tea_cache_cosine_threshold', parseFloat(e.target.value))}
            />
          </div>
          <div>
            <div className="input-label">Warmup Steps: {params.tea_cache_warmup_steps ?? 3}</div>
            <input
              type="number"
              className="styled-input"
              step={1}
              min={1}
              max={10}
              value={params.tea_cache_warmup_steps ?? 3}
              onChange={(e) => handleChange('tea_cache_warmup_steps', parseInt(e.target.value))}
            />
          </div>
          <div>
            <div className="input-label">最大スキップ率: {params.tea_cache_max_skip_ratio ?? 0.5}</div>
            <input
              type="number"
              className="styled-input"
              step={0.05}
              min={0.1}
              max={1}
              value={params.tea_cache_max_skip_ratio ?? 0.5}
              onChange={(e) => handleChange('tea_cache_max_skip_ratio', parseFloat(e.target.value))}
            />
          </div>
        </div>
      </div>

      <h3 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--text-primary)', marginTop: '10px' }}>
        推論サンプリング パラメータ
      </h3>

      <div className="grid-3">
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div className="input-label" style={{ marginBottom: 0 }}>
              推論ステップ数 (Steps): <span style={{ color: 'var(--accent-purple)', fontWeight: 700 }}>{params.num_steps}</span>
            </div>
            <span style={{ fontSize: '11px', color: (params.num_steps ?? 40) <= 20 ? 'var(--accent-emerald)' : 'var(--text-muted)' }}>
              {(params.num_steps ?? 40) <= 20 ? '⚡ 最適化済み' : '推奨: 15〜20'}
            </span>
          </div>
          <input
            type="range"
            min={10}
            max={100}
            value={params.num_steps}
            onChange={(e) => handleChange('num_steps', parseInt(e.target.value))}
            style={{ width: '100%', marginTop: '8px' }}
          />
        </div>

        <div>
          <div className="input-label">Text CFG Scale: {params.cfg_scale_text}</div>
          <input
            type="range"
            min={1.0}
            max={10.0}
            step={0.1}
            value={params.cfg_scale_text}
            onChange={(e) => handleChange('cfg_scale_text', parseFloat(e.target.value))}
            style={{ width: '100%' }}
          />
        </div>

        <div>
          <div className="input-label">Caption CFG Scale: {params.cfg_scale_caption}</div>
          <input
            type="range"
            min={1.0}
            max={10.0}
            step={0.1}
            value={params.cfg_scale_caption}
            onChange={(e) => handleChange('cfg_scale_caption', parseFloat(e.target.value))}
            style={{ width: '100%' }}
          />
        </div>
      </div>

      <div className="grid-3">
        <div>
          <div className="input-label">T-Schedule モード</div>
          <select
            className="styled-select"
            value={params.t_schedule_mode}
            onChange={(e) => handleChange('t_schedule_mode', e.target.value)}
          >
            <option value="linear">linear</option>
            <option value="sway">sway</option>
            <option value="cosine">cosine</option>
          </select>
        </div>

        <div>
          <div className="input-label">Sway Coefficient: {params.sway_coeff}</div>
          <input
            type="number"
            className="styled-input"
            step={0.1}
            value={params.sway_coeff}
            onChange={(e) => handleChange('sway_coeff', parseFloat(e.target.value))}
          />
        </div>

        <div>
          <div className="input-label">話速 (Duration Scale): {params.duration_scale}</div>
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
      </div>

      <div className="grid-2">
        <div>
          <div className="input-label">候補生成数 (Candidates): {params.num_candidates}</div>
          <input
            type="number"
            className="styled-input"
            min={1}
            max={8}
            value={params.num_candidates}
            onChange={(e) => handleChange('num_candidates', parseInt(e.target.value))}
          />
        </div>

        <div>
          <div className="input-label">ランダムシード (Seed, 空欄でランダム)</div>
          <input
            type="number"
            className="styled-input"
            value={params.seed !== undefined ? params.seed : ''}
            onChange={(e) =>
              handleChange('seed', e.target.value !== '' ? parseInt(e.target.value) : undefined)
            }
            placeholder="例: 42"
          />
        </div>
      </div>

      <h3 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--text-primary)', marginTop: '14px', borderTop: '1px solid var(--border-color)', paddingTop: '16px' }}>
        デバッグ ＆ システム設定
      </h3>

      {/* Model Preload Option */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'rgba(10, 12, 18, 0.5)', padding: '14px 18px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)' }}>
        <div>
          <div style={{ fontWeight: 600, fontSize: '14px', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Cpu size={16} color="var(--accent-purple)" />
            起動時にモデルを事前読み込み (Preload Model)
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
            ON にすると、アプリ/サーバー起動直後に AI モデルを GPU メモリに先行読み込みし、初回読み上げ時の待ち時間をゼロにします。
          </div>
        </div>

        <label style={{ position: 'relative', display: 'inline-block', width: '46px', height: '24px', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={params.preload_model_on_startup !== false}
            onChange={(e) => handleChange('preload_model_on_startup', e.target.checked)}
            style={{ opacity: 0, width: 0, height: 0 }}
          />
          <span
            style={{
              position: 'absolute',
              top: 0, left: 0, right: 0, bottom: 0,
              backgroundColor: params.preload_model_on_startup !== false ? 'var(--accent-purple)' : 'rgba(255, 255, 255, 0.2)',
              borderRadius: '24px',
              transition: '0.2s',
            }}
          >
            <span
              style={{
                position: 'absolute',
                content: '""',
                height: '18px',
                width: '18px',
                left: params.preload_model_on_startup !== false ? '24px' : '3px',
                bottom: '3px',
                backgroundColor: 'white',
                borderRadius: '50%',
                transition: '0.2s',
              }}
            />
          </span>
        </label>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'rgba(10, 12, 18, 0.5)', padding: '14px 18px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)' }}>
        <div>
          <div style={{ fontWeight: 600, fontSize: '14px', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Bug size={16} color="var(--accent-purple)" />
            詳細デバッグログを出力 (Python サーバー通信)
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
            ON にすると、わんコメや外部アプリからの API アクセス詳細 (URL, Method, Headers) をコンソールにリアルタイム表示します。
          </div>
        </div>

        <label style={{ position: 'relative', display: 'inline-block', width: '46px', height: '24px', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={!!params.debug_logs}
            onChange={(e) => handleChange('debug_logs', e.target.checked)}
            style={{ opacity: 0, width: 0, height: 0 }}
          />
          <span
            style={{
              position: 'absolute',
              top: 0, left: 0, right: 0, bottom: 0,
              backgroundColor: params.debug_logs ? 'var(--accent-purple)' : 'rgba(255, 255, 255, 0.2)',
              borderRadius: '24px',
              transition: '0.2s',
            }}
          >
            <span
              style={{
                position: 'absolute',
                content: '""',
                height: '18px',
                width: '18px',
                left: params.debug_logs ? '24px' : '3px',
                bottom: '3px',
                backgroundColor: 'white',
                borderRadius: '50%',
                transition: '0.2s',
              }}
            />
          </span>
        </label>
      </div>
    </div>
  );
};
