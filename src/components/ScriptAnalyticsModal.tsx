import React, { useState } from 'react';
import {
  X,
  Copy,
  Check,
  BarChart2,
  Clock,
  FileText,
  Users,
  Sparkles,
  CheckCircle2,
} from 'lucide-react';
import { TextSegment, Character } from '../types';
import {
  calculateScriptAnalytics,
  generateScriptAnalyticsReport,
} from '../utils/scriptAnalytics';

interface ScriptAnalyticsModalProps {
  isOpen: boolean;
  onClose: () => void;
  segments: TextSegment[];
  characters: Character[];
  durationScale?: number;
}

const BAR_COLORS = [
  '#00f5d4', // Signal Teal
  '#e4f222', // Acid Lime
  '#a855f7', // Lavender Purple
  '#3b82f6', // Electric Blue
  '#f59e0b', // Amber
  '#ec4899', // Pink
  '#10b981', // Emerald
  '#06b6d4', // Cyan
];

export const ScriptAnalyticsModal: React.FC<ScriptAnalyticsModalProps> = ({
  isOpen,
  onClose,
  segments,
  characters,
  durationScale = 1.0,
}) => {
  const [copied, setCopied] = useState<boolean>(false);

  if (!isOpen) return null;

  const analytics = calculateScriptAnalytics(segments, characters, durationScale);

  const min = Math.floor(analytics.totalEstimatedDurationSec / 60);
  const sec = Math.round(analytics.totalEstimatedDurationSec % 60);
  const durStr = `${min}分${sec.toString().padStart(2, '0')}秒`;

  const handleCopyReport = () => {
    const report = generateScriptAnalyticsReport(analytics);
    navigator.clipboard.writeText(report);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.75)',
        backdropFilter: 'blur(4px)',
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '680px',
          maxHeight: '90vh',
          backgroundColor: 'var(--color-carbon)',
          border: '1px solid var(--color-graphite)',
          borderRadius: 'var(--radius-cards)',
          boxShadow: '0 20px 40px rgba(0, 0, 0, 0.6)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          animation: 'fadeIn 0.15s ease-out',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid var(--color-graphite)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'var(--color-obsidian)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <BarChart2 size={18} style={{ color: 'var(--color-acid-lime)' }} />
            <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: 'var(--color-paper)' }}>
              台本アナリティクス & 配役構成
            </h3>
          </div>
          <button
            type="button"
            className="btn-ghost"
            onClick={onClose}
            style={{ padding: '4px', color: 'var(--color-mist)' }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Modal Body */}
        <div
          style={{
            padding: '20px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
          }}
        >
          {/* Key Metrics Cards Grid */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              gap: '10px',
            }}
          >
            <div
              style={{
                background: 'var(--color-obsidian)',
                padding: '12px',
                borderRadius: 'var(--radius-inputs)',
                border: '1px solid var(--color-graphite)',
              }}
            >
              <div style={{ fontSize: '11px', color: 'var(--color-fog)', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <FileText size={12} />
                <span>総文字数</span>
              </div>
              <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--color-paper)' }}>
                {analytics.totalCharacters.toLocaleString()}
                <span style={{ fontSize: '11px', fontWeight: 400, color: 'var(--color-fog)', marginLeft: '3px' }}>字</span>
              </div>
              <div style={{ fontSize: '10.5px', color: 'var(--color-fog)', marginTop: '2px' }}>
                全 {analytics.totalSegments} 行
              </div>
            </div>

            <div
              style={{
                background: 'var(--color-obsidian)',
                padding: '12px',
                borderRadius: 'var(--radius-inputs)',
                border: '1px solid var(--color-graphite)',
              }}
            >
              <div style={{ fontSize: '11px', color: 'var(--color-fog)', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <Clock size={12} />
                <span>推定完成尺</span>
              </div>
              <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--color-acid-lime)' }}>
                {durStr}
              </div>
              <div style={{ fontSize: '10.5px', color: 'var(--color-fog)', marginTop: '2px' }}>
                {analytics.totalEstimatedDurationSec} 秒 ({durationScale}x)
              </div>
            </div>

            <div
              style={{
                background: 'var(--color-obsidian)',
                padding: '12px',
                borderRadius: 'var(--radius-inputs)',
                border: '1px solid var(--color-graphite)',
              }}
            >
              <div style={{ fontSize: '11px', color: 'var(--color-fog)', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <CheckCircle2 size={12} />
                <span>生成完了率</span>
              </div>
              <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--color-signal-teal)' }}>
                {analytics.completionPercentage}%
              </div>
              <div style={{ fontSize: '10.5px', color: 'var(--color-fog)', marginTop: '2px' }}>
                {analytics.completedSegments} / {analytics.totalSegments} 行完了
              </div>
            </div>

            <div
              style={{
                background: 'var(--color-obsidian)',
                padding: '12px',
                borderRadius: 'var(--radius-inputs)',
                border: '1px solid var(--color-graphite)',
              }}
            >
              <div style={{ fontSize: '11px', color: 'var(--color-fog)', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <Sparkles size={12} />
                <span>1行平均文字数</span>
              </div>
              <div style={{ fontSize: '18px', fontWeight: 700, color: 'var(--color-paper)' }}>
                {analytics.averageCharsPerLine}
                <span style={{ fontSize: '11px', fontWeight: 400, color: 'var(--color-fog)', marginLeft: '3px' }}>字</span>
              </div>
              <div style={{ fontSize: '10.5px', color: 'var(--color-fog)', marginTop: '2px' }}>
                最大 {analytics.maxLineChars} / 最小 {analytics.minLineChars}
              </div>
            </div>
          </div>

          {/* Speaker Ratio Stacked Bar */}
          {analytics.speakerAllocations.length > 0 && (
            <div
              style={{
                background: 'var(--color-obsidian)',
                padding: '14px',
                borderRadius: 'var(--radius-inputs)',
                border: '1px solid var(--color-graphite)',
              }}
            >
              <div style={{ fontSize: '12px', fontWeight: 590, color: 'var(--color-paper)', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Users size={14} style={{ color: 'var(--color-signal-teal)' }} />
                <span>キャラクター別セリフ比率 (文字数基準)</span>
              </div>

              {/* Progress Stack Bar */}
              <div
                style={{
                  display: 'flex',
                  height: '14px',
                  borderRadius: '7px',
                  overflow: 'hidden',
                  background: 'var(--color-surface)',
                  marginBottom: '10px',
                }}
              >
                {analytics.speakerAllocations.map((spk, idx) => {
                  const color = BAR_COLORS[idx % BAR_COLORS.length];
                  return (
                    <div
                      key={spk.speakerName}
                      style={{
                        width: `${spk.charPercentage}%`,
                        backgroundColor: color,
                        height: '100%',
                        transition: 'width 0.3s ease',
                      }}
                      title={`${spk.speakerName}: ${spk.charPercentage}% (${spk.charCount}字)`}
                    />
                  );
                })}
              </div>

              {/* Speaker Legend */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
                {analytics.speakerAllocations.map((spk, idx) => {
                  const color = BAR_COLORS[idx % BAR_COLORS.length];
                  return (
                    <div key={spk.speakerName} style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px' }}>
                      <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: color }} />
                      <span style={{ color: 'var(--color-paper)', fontWeight: 500 }}>{spk.speakerName}</span>
                      <span style={{ color: 'var(--color-fog)' }}>{spk.charPercentage}%</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Detailed Speaker Allocations Table */}
          <div
            style={{
              background: 'var(--color-obsidian)',
              padding: '14px',
              borderRadius: 'var(--radius-inputs)',
              border: '1px solid var(--color-graphite)',
            }}
          >
            <div style={{ fontSize: '12px', fontWeight: 590, color: 'var(--color-paper)', marginBottom: '10px' }}>
              配役別詳細内訳
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {analytics.speakerAllocations.map((spk, idx) => {
                const color = BAR_COLORS[idx % BAR_COLORS.length];
                const sMin = Math.floor(spk.estimatedDurationSec / 60);
                const sSec = Math.round(spk.estimatedDurationSec % 60);
                const sDur = `${sMin}分${sSec.toString().padStart(2, '0')}秒`;

                return (
                  <div
                    key={spk.speakerName}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '8px 12px',
                      background: 'rgba(255, 255, 255, 0.02)',
                      borderRadius: '6px',
                      border: '1px solid rgba(255, 255, 255, 0.04)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: '150px' }}>
                      <span style={{ width: '10px', height: '10px', borderRadius: '2px', backgroundColor: color }} />
                      <span style={{ fontSize: '12.5px', fontWeight: 590, color: 'var(--color-paper)' }}>
                        {spk.speakerName}
                      </span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '16px', fontSize: '11.5px' }}>
                      <span style={{ color: 'var(--color-mist)' }}>
                        {spk.lineCount} 行
                      </span>
                      <span style={{ color: 'var(--color-paper)', fontWeight: 600 }}>
                        {spk.charCount.toLocaleString()} 字 ({spk.charPercentage}%)
                      </span>
                      <span style={{ color: 'var(--color-acid-lime)' }}>
                        約 {sDur}
                      </span>
                      <span
                        style={{
                          fontSize: '10.5px',
                          padding: '1px 6px',
                          borderRadius: '3px',
                          background: spk.completedCount === spk.lineCount ? 'rgba(0, 245, 212, 0.12)' : 'rgba(255, 255, 255, 0.06)',
                          color: spk.completedCount === spk.lineCount ? 'var(--color-signal-teal)' : 'var(--color-fog)',
                        }}
                      >
                        {spk.completedCount}/{spk.lineCount} 済
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div
          style={{
            padding: '12px 20px',
            borderTop: '1px solid var(--color-graphite)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'var(--color-obsidian)',
          }}
        >
          <button
            type="button"
            className="btn-secondary"
            style={{
              fontSize: '12px',
              padding: '6px 12px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}
            onClick={handleCopyReport}
          >
            {copied ? <Check size={13} style={{ color: 'var(--color-signal-teal)' }} /> : <Copy size={13} />}
            <span>{copied ? '✓ レポートをコピーしました' : 'Markdownレポートをコピー'}</span>
          </button>

          <button
            type="button"
            className="btn-primary"
            style={{ fontSize: '12px', padding: '6px 16px' }}
            onClick={onClose}
          >
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
};
