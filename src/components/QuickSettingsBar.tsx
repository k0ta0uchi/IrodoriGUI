import React, { useState } from 'react';
import { Sliders, Zap, Volume2, Sparkles, Dices, ChevronDown, ChevronUp, FastForward, ExternalLink, Save } from 'lucide-react';
import { GenerationParams } from '../types';
import { loadQuickPresets, updateQuickPresetSlot, QuickPreset } from '../utils/quickPresets';
import { isSpeechCppMfModel, speechCppModelProfile, speechCppStepsConfig } from '../utils/speechCppModels';

interface QuickSettingsBarProps {
  params: GenerationParams;
  setParams: React.Dispatch<React.SetStateAction<GenerationParams>>;
  showCaptionControl?: boolean;
  onNavigateToSettings?: () => void;
}

export const QuickSettingsBar: React.FC<QuickSettingsBarProps> = ({
  params,
  setParams,
  showCaptionControl = false,
  onNavigateToSettings,
}) => {
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [presets, setPresets] = useState<QuickPreset[]>(() => loadQuickPresets());

  const handleApplyPreset = (preset: QuickPreset) => {
    setParams((prev) => ({
      ...prev,
      duration_scale: preset.duration_scale,
      cfg_scale_text: preset.cfg_scale_text,
      cfg_scale_speaker: preset.cfg_scale_speaker,
      num_steps: preset.num_steps,
    }));
  };

  const handleSaveCurrentToPreset = (presetId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const updated = updateQuickPresetSlot(presetId, {
      duration_scale: params.duration_scale ?? 1.0,
      cfg_scale_text: params.cfg_scale_text ?? 3.0,
      cfg_scale_speaker: params.cfg_scale_speaker ?? 5.0,
      num_steps: params.num_steps ?? 20,
    });
    setPresets(updated);
    alert('現在のパラメータをこのプリセットスロットに保存しました！');
  };

  const durationScale = params.duration_scale ?? 1.0;
  const speakerCfg = params.cfg_scale_speaker ?? 5.0;
  const textCfg = params.cfg_scale_text ?? 3.0;
  const captionCfg = params.cfg_scale_caption ?? 3.5;
  const numSteps = params.num_steps ?? 16;
  const modelProfile = speechCppModelProfile(params.speech_cpp_model);
  const isMfModel = isSpeechCppMfModel(params.speech_cpp_model);
  const stepsConfig = speechCppStepsConfig(params.speech_cpp_model);
  const stepsEditable = stepsConfig.editable;
  const displaySteps = stepsEditable
    ? Math.min(stepsConfig.max, Math.max(stepsConfig.min, numSteps))
    : stepsConfig.defaultSteps;
  const seed = params.seed ?? 42;
  const trimTail = params.trim_tail ?? false;

  const updateParam = <K extends keyof GenerationParams>(key: K, value: GenerationParams[K]) => {
    setParams((prev) => ({ ...prev, [key]: value }));
  };

  const handleRandomSeed = () => {
    const newSeed = Math.floor(Math.random() * 1000000);
    updateParam('seed', newSeed);
  };

  return (
    <div
      style={{
        background: 'var(--color-obsidian)',
        borderRadius: 'var(--radius-cards)',
        border: '1px solid var(--color-graphite)',
        overflow: 'hidden',
        transition: 'all 0.2s ease',
      }}
    >
      {/* バーのヘッダー：要約情報と開閉トグル */}
      <div
        onClick={() => setIsExpanded(!isExpanded)}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '10px 16px',
          cursor: 'pointer',
          userSelect: 'none',
          background: isExpanded ? 'rgba(255, 255, 255, 0.02)' : 'transparent',
          borderBottom: isExpanded ? '1px solid var(--color-graphite)' : 'none',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <Sliders size={15} style={{ color: 'var(--accent-purple)' }} />
          <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-paper)' }}>
            クイック音声調整
          </span>

          {/* クイックバッジ */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginLeft: '6px', flexWrap: 'wrap' }}>
            <span
              style={{
                fontSize: '11px',
                padding: '2px 8px',
                borderRadius: '12px',
                background: 'rgba(0, 245, 212, 0.15)',
                color: 'var(--color-signal-teal)',
                fontWeight: 600,
                border: '1px solid rgba(0, 245, 212, 0.3)',
              }}
              title="speech.cpp C++ 超高速推論"
            >
              ⚡ speech.cpp
            </span>
            <span
              style={{
                fontSize: '11px',
                padding: '2px 8px',
                borderRadius: '12px',
                background: 'rgba(168, 85, 247, 0.15)',
                color: 'var(--accent-purple)',
                fontWeight: 500,
                border: '1px solid rgba(168, 85, 247, 0.25)',
              }}
            >
              話速: {durationScale.toFixed(2)}x
            </span>
            <span
              style={{
                fontSize: '11px',
                padding: '2px 8px',
                borderRadius: '12px',
                background: 'rgba(59, 130, 246, 0.12)',
                color: '#60a5fa',
                fontWeight: 500,
                border: '1px solid rgba(59, 130, 246, 0.25)',
              }}
            >
              声の似せ度: {speakerCfg.toFixed(1)}
            </span>
            <span
              style={{
                fontSize: '11px',
                padding: '2px 8px',
                borderRadius: '12px',
                background: 'rgba(34, 197, 94, 0.12)',
                color: '#4ade80',
                fontWeight: 500,
                border: '1px solid rgba(34, 197, 94, 0.25)',
              }}
            >
              ステップ: {numSteps}
            </span>
            {showCaptionControl && (
              <span
                style={{
                  fontSize: '11px',
                  padding: '2px 8px',
                  borderRadius: '12px',
                  background: 'rgba(236, 72, 153, 0.12)',
                  color: '#f472b6',
                  fontWeight: 500,
                  border: '1px solid rgba(236, 72, 153, 0.25)',
                }}
              >
                演技影響度: {captionCfg.toFixed(1)}
              </span>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--color-fog)' }}>
          {/* Quick Speed Switcher */}
          <div
            style={{ display: 'flex', alignItems: 'center', gap: '4px', marginRight: '6px' }}
            onClick={(e) => e.stopPropagation()}
          >
            {[0.85, 1.0, 1.15].map((spd) => (
              <button
                key={spd}
                type="button"
                style={{
                  fontSize: '10.5px',
                  padding: '2px 7px',
                  borderRadius: '4px',
                  border: Math.abs(durationScale - spd) < 0.05 ? '1px solid var(--accent-purple)' : '1px solid var(--color-graphite)',
                  background: Math.abs(durationScale - spd) < 0.05 ? 'rgba(168, 85, 247, 0.25)' : 'rgba(255, 255, 255, 0.04)',
                  color: Math.abs(durationScale - spd) < 0.05 ? 'var(--color-paper)' : 'var(--color-mist)',
                  cursor: 'pointer',
                  fontWeight: Math.abs(durationScale - spd) < 0.05 ? 600 : 400,
                }}
                onClick={() => updateParam('duration_scale', spd)}
                title={`話速を ${spd}x に設定`}
              >
                {spd}x
              </button>
            ))}
          </div>

          <span style={{ fontSize: '11px', color: 'var(--color-mist)' }}>
            {isExpanded ? '折りたたむ' : '詳細調整'}
          </span>
          {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </div>
      </div>

      {/* 展開時の調整パネル */}
      {isExpanded && (
        <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* クイックプリセット切替バー */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '10px 14px',
              background: 'rgba(0, 0, 0, 0.25)',
              borderRadius: 'var(--radius-inputs)',
              border: '1px solid rgba(255, 255, 255, 0.05)',
              flexWrap: 'wrap',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Zap size={14} style={{ color: 'var(--color-acid-lime)' }} />
              <span style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--color-paper)' }}>
                プリセット:
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              {presets.map((preset) => {
                const isActive =
                  Math.abs(durationScale - preset.duration_scale) < 0.05 &&
                  Math.abs(textCfg - preset.cfg_scale_text) < 0.1 &&
                  Math.abs(speakerCfg - preset.cfg_scale_speaker) < 0.1 &&
                  numSteps === preset.num_steps;

                return (
                  <div
                    key={preset.id}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      borderRadius: 'var(--radius-buttons)',
                      border: isActive
                        ? '1px solid var(--accent-purple)'
                        : '1px solid var(--color-graphite)',
                      background: isActive
                        ? 'rgba(168, 85, 247, 0.18)'
                        : 'rgba(255, 255, 255, 0.03)',
                      overflow: 'hidden',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => handleApplyPreset(preset)}
                      style={{
                        padding: '4px 10px',
                        fontSize: '11px',
                        fontWeight: isActive ? 600 : 400,
                        border: 'none',
                        background: 'transparent',
                        color: isActive ? 'var(--color-paper)' : 'var(--color-mist)',
                        cursor: 'pointer',
                      }}
                      title={`話速: ${preset.duration_scale}x / テキストCFG: ${preset.cfg_scale_text} / 話者CFG: ${preset.cfg_scale_speaker} / ステップ: ${preset.num_steps}`}
                    >
                      {preset.name}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => handleSaveCurrentToPreset(preset.id, e)}
                      style={{
                        padding: '4px 6px',
                        fontSize: '10px',
                        border: 'none',
                        borderLeft: '1px solid rgba(255, 255, 255, 0.08)',
                        background: 'transparent',
                        color: 'var(--color-fog)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                      }}
                      title="現在の調整値をこのプリセットに上書き保存"
                    >
                      <Save size={10} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
            {/* 1. 話速 (Duration Scale) */}
            <div
              style={{
                background: 'rgba(0, 0, 0, 0.2)',
                padding: '12px',
                borderRadius: 'var(--radius-inputs)',
                border: '1px solid rgba(255, 255, 255, 0.05)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-paper)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <FastForward size={14} style={{ color: 'var(--accent-purple)' }} />
                  話速 (Duration Scale)
                </span>
                <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--accent-purple)' }}>
                  {durationScale.toFixed(2)}x
                </span>
              </div>
              <input
                type="range"
                min={0.6}
                max={1.8}
                step={0.05}
                value={durationScale}
                onChange={(e) => updateParam('duration_scale', parseFloat(e.target.value))}
                style={{ width: '100%', accentColor: 'var(--accent-purple)', cursor: 'pointer', marginBottom: '8px' }}
              />
              <div style={{ display: 'flex', gap: '6px' }}>
                {[
                  { label: '早口 0.8x', val: 0.8 },
                  { label: '標準 1.0x', val: 1.0 },
                  { label: 'ゆっくり 1.2x', val: 1.2 },
                ].map((item) => (
                  <button
                    key={item.val}
                    type="button"
                    onClick={() => updateParam('duration_scale', item.val)}
                    style={{
                      flex: 1,
                      padding: '4px 6px',
                      fontSize: '11px',
                      borderRadius: '4px',
                      border: Math.abs(durationScale - item.val) < 0.01 ? '1px solid var(--accent-purple)' : '1px solid var(--color-graphite)',
                      background: Math.abs(durationScale - item.val) < 0.01 ? 'rgba(168, 85, 247, 0.2)' : 'var(--color-surface)',
                      color: Math.abs(durationScale - item.val) < 0.01 ? 'var(--color-paper)' : 'var(--color-mist)',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 2. 話者類似度 (Speaker CFG) */}
            <div
              style={{
                background: 'rgba(0, 0, 0, 0.2)',
                padding: '12px',
                borderRadius: 'var(--radius-inputs)',
                border: '1px solid rgba(255, 255, 255, 0.05)',
                opacity: isMfModel ? 0.55 : 1,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-paper)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Volume2 size={14} style={{ color: '#60a5fa' }} />
                  話者類似度 (Speaker CFG)
                </span>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#60a5fa' }}>
                  {isMfModel ? 'MF 自動設定' : speakerCfg.toFixed(1)}
                </span>
              </div>
              <input
                type="range"
                min={1.0}
                max={10.0}
                step={0.5}
                disabled={isMfModel}
                value={speakerCfg}
                onChange={(e) => updateParam('cfg_scale_speaker', parseFloat(e.target.value))}
                style={{ width: '100%', accentColor: '#3b82f6', cursor: isMfModel ? 'not-allowed' : 'pointer', marginBottom: '8px' }}
              />
              <div style={{ display: 'flex', gap: '6px' }}>
                {[
                  { label: '自然 3.0', val: 3.0 },
                  { label: '標準 5.0', val: 5.0 },
                  { label: '強め 7.0', val: 7.0 },
                ].map((item) => (
                  <button
                    key={item.val}
                    type="button"
                    disabled={isMfModel}
                    onClick={() => updateParam('cfg_scale_speaker', item.val)}
                    style={{
                      flex: 1,
                      padding: '4px 6px',
                      fontSize: '11px',
                      borderRadius: '4px',
                      border: Math.abs(speakerCfg - item.val) < 0.05 ? '1px solid #3b82f6' : '1px solid var(--color-graphite)',
                      background: Math.abs(speakerCfg - item.val) < 0.05 ? 'rgba(59, 130, 246, 0.2)' : 'var(--color-surface)',
                      color: Math.abs(speakerCfg - item.val) < 0.05 ? 'var(--color-paper)' : 'var(--color-mist)',
                      cursor: isMfModel ? 'not-allowed' : 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 3. 推論ステップ数 (Steps) */}
            <div
              style={{
                background: 'rgba(0, 0, 0, 0.2)',
                padding: '12px',
                borderRadius: 'var(--radius-inputs)',
                border: '1px solid rgba(255, 255, 255, 0.05)',
                opacity: !stepsEditable ? 0.55 : 1,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-paper)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Zap size={14} style={{ color: '#4ade80' }} />
                  推論ステップ数 (Steps)
                </span>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#4ade80' }}>
                  {!stepsEditable ? `${stepsConfig.defaultSteps} steps (固定)` : `${displaySteps} steps`}
                </span>
              </div>
              <input
                type="range"
                min={stepsConfig.min}
                max={stepsConfig.max}
                step={1}
                disabled={!stepsEditable}
                value={displaySteps}
                onChange={(e) => updateParam('num_steps', parseInt(e.target.value, 10))}
                style={{ width: '100%', accentColor: '#22c55e', cursor: !stepsEditable ? 'not-allowed' : 'pointer', marginBottom: '8px' }}
              />
              <div style={{ display: 'flex', gap: '6px' }}>
                {(modelProfile === 'v5-mf'
                  ? [
                      { label: '⚡ 2 steps', val: 2 },
                      { label: '🚀 3 steps', val: 3 },
                      { label: '💎 4 steps', val: 4 },
                    ]
                  : [
                      { label: '⚡ 通常 16', val: 16 },
                      { label: '🚀 バランス 25', val: 25 },
                      { label: '💎 v5標準 40', val: 40 },
                    ]
                ).map((item) => (
                  <button
                    key={item.val}
                    type="button"
                    disabled={!stepsEditable}
                    onClick={() => updateParam('num_steps', item.val)}
                    style={{
                      flex: 1,
                      padding: '4px 6px',
                      fontSize: '11px',
                      borderRadius: '4px',
                      border: displaySteps === item.val ? '1px solid #22c55e' : '1px solid var(--color-graphite)',
                      background: displaySteps === item.val ? 'rgba(34, 197, 94, 0.2)' : 'var(--color-surface)',
                      color: displaySteps === item.val ? 'var(--color-paper)' : 'var(--color-mist)',
                      cursor: !stepsEditable ? 'not-allowed' : 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 4. 演技指示 / 滑舌 CFG */}
            {showCaptionControl ? (
              <div
                style={{
                  background: 'rgba(0, 0, 0, 0.2)',
                  padding: '12px',
                  borderRadius: 'var(--radius-inputs)',
                  border: '1px solid rgba(255, 255, 255, 0.05)',
                  opacity: isMfModel ? 0.55 : 1,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-paper)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Sparkles size={14} style={{ color: '#f472b6' }} />
                    演技・感情プロンプト影響度 (Caption CFG)
                  </span>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#f472b6' }}>
                    {isMfModel ? 'MF 自動設定' : captionCfg.toFixed(1)}
                  </span>
                </div>
                <input
                  type="range"
                  min={1.0}
                  max={7.0}
                  step={0.1}
                  disabled={isMfModel}
                  value={captionCfg}
                  onChange={(e) => updateParam('cfg_scale_caption', parseFloat(e.target.value))}
                  style={{ width: '100%', accentColor: '#ec4899', cursor: isMfModel ? 'not-allowed' : 'pointer', marginBottom: '8px' }}
                />
                <div style={{ display: 'flex', gap: '6px' }}>
                  {[
                    { label: '標準 3.0', val: 3.0 },
                    { label: '強め 4.0', val: 4.0 },
                    { label: 'v5標準 5.0', val: 5.0 },
                  ].map((item) => (
                    <button
                      key={item.val}
                      type="button"
                      disabled={isMfModel}
                      onClick={() => updateParam('cfg_scale_caption', item.val)}
                      style={{
                        flex: 1,
                        padding: '4px 6px',
                        fontSize: '11px',
                        borderRadius: '4px',
                        border: Math.abs(captionCfg - item.val) < 0.05 ? '1px solid #ec4899' : '1px solid var(--color-graphite)',
                        background: Math.abs(captionCfg - item.val) < 0.05 ? 'rgba(236, 72, 153, 0.2)' : 'var(--color-surface)',
                        color: Math.abs(captionCfg - item.val) < 0.05 ? 'var(--color-paper)' : 'var(--color-mist)',
                        cursor: isMfModel ? 'not-allowed' : 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div
                style={{
                  background: 'rgba(0, 0, 0, 0.2)',
                  padding: '12px',
                  borderRadius: 'var(--radius-inputs)',
                  border: '1px solid rgba(255, 255, 255, 0.05)',
                  opacity: isMfModel ? 0.55 : 1,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-paper)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Sliders size={14} style={{ color: '#fbbf24' }} />
                    滑舌・発音明瞭度 (Text CFG)
                  </span>
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#fbbf24' }}>
                    {isMfModel ? 'MF 自動設定' : textCfg.toFixed(1)}
                  </span>
                </div>
                <input
                  type="range"
                  min={1.0}
                  max={7.0}
                  step={0.1}
                  disabled={isMfModel}
                  value={textCfg}
                  onChange={(e) => updateParam('cfg_scale_text', parseFloat(e.target.value))}
                  style={{ width: '100%', accentColor: '#f59e0b', cursor: isMfModel ? 'not-allowed' : 'pointer', marginBottom: '8px' }}
                />
                <div style={{ display: 'flex', gap: '6px' }}>
                  {[
                    { label: '自然 2.0', val: 2.0 },
                    { label: '標準 3.0', val: 3.0 },
                    { label: '明瞭 4.0', val: 4.0 },
                  ].map((item) => (
                    <button
                      key={item.val}
                      type="button"
                      disabled={isMfModel}
                      onClick={() => updateParam('cfg_scale_text', item.val)}
                      style={{
                        flex: 1,
                        padding: '4px 6px',
                        fontSize: '11px',
                        borderRadius: '4px',
                        border: Math.abs(textCfg - item.val) < 0.05 ? '1px solid #f59e0b' : '1px solid var(--color-graphite)',
                        background: Math.abs(textCfg - item.val) < 0.05 ? 'rgba(245, 158, 11, 0.2)' : 'var(--color-surface)',
                        color: Math.abs(textCfg - item.val) < 0.05 ? 'var(--color-paper)' : 'var(--color-mist)',
                        cursor: isMfModel ? 'not-allowed' : 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* シード値 ＆ 末尾無音トリム ＆ 設定タブへの誘導 */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px',
              paddingTop: '8px',
              borderTop: '1px solid rgba(255, 255, 255, 0.05)',
            }}
          >
            {/* シード値 */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '12px', color: 'var(--color-mist)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <Dices size={14} style={{ color: 'var(--color-fog)' }} />
                シード値:
              </span>
              <input
                type="number"
                value={seed}
                onChange={(e) => updateParam('seed', parseInt(e.target.value, 10) || 0)}
                style={{
                  width: '90px',
                  background: 'var(--color-surface)',
                  border: '1px solid var(--color-graphite)',
                  borderRadius: '4px',
                  padding: '3px 6px',
                  color: 'var(--color-paper)',
                  fontSize: '12px',
                }}
              />
              <button
                type="button"
                onClick={handleRandomSeed}
                title="ランダムシード生成"
                style={{
                  background: 'var(--color-surface)',
                  border: '1px solid var(--color-graphite)',
                  borderRadius: '4px',
                  padding: '3px 8px',
                  color: 'var(--color-paper)',
                  fontSize: '11px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <Dices size={12} />
                <span>🎲</span>
              </button>
            </div>

            {/* 末尾無音カット */}
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '12px',
                color: 'var(--color-mist)',
                cursor: 'pointer',
                userSelect: 'none',
              }}
            >
              <input
                type="checkbox"
                checked={trimTail}
                onChange={(e) => updateParam('trim_tail', e.target.checked)}
                style={{ accentColor: 'var(--accent-purple)' }}
              />
              <span>末尾無音トリミング (自然な語尾に自動カット)</span>
            </label>

            {/* 設定タブへジャンプ */}
            {onNavigateToSettings && (
              <button
                type="button"
                onClick={onNavigateToSettings}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  fontSize: '11px',
                  color: 'var(--accent-purple)',
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  padding: '2px 4px',
                }}
              >
                <span>全詳細設定を開く</span>
                <ExternalLink size={12} />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
