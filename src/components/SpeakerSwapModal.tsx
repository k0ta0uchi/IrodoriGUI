import React, { useState } from 'react';
import { Users, X, ArrowRight, Check } from 'lucide-react';
import { Character, TextSegment } from '../types';
import { getUniqueSpeakerIdsInScript } from '../utils/speakerSwap';

interface SpeakerSwapModalProps {
  isOpen: boolean;
  onClose: () => void;
  segments: TextSegment[];
  characters: Character[];
  onApplySwap: (fromSpeakerId: number | undefined, toSpeakerId: number | undefined) => void;
}

export const SpeakerSwapModal: React.FC<SpeakerSwapModalProps> = ({
  isOpen,
  onClose,
  segments,
  characters,
  onApplySwap,
}) => {
  const uniqueSpeakerIds = getUniqueSpeakerIdsInScript(segments);

  const [fromSpeakerVal, setFromSpeakerVal] = useState<string>(
    uniqueSpeakerIds.length > 0 ? String(uniqueSpeakerIds[0] ?? '__undefined__') : '__undefined__'
  );
  const [toSpeakerVal, setToSpeakerVal] = useState<string>(
    characters.length > 0 ? String(characters[0].speaker_id ?? 0) : '__undefined__'
  );

  if (!isOpen) return null;

  const parseVal = (val: string): number | undefined => {
    if (val === '__undefined__') return undefined;
    const num = parseInt(val, 10);
    return isNaN(num) ? undefined : num;
  };

  const fromSpeakerId = parseVal(fromSpeakerVal);
  const toSpeakerId = parseVal(toSpeakerVal);

  const targetCount = segments.filter((s) => s.speakerId === fromSpeakerId).length;

  const handleExecute = () => {
    if (fromSpeakerId === toSpeakerId) {
      alert('変換元と変換先のキャラクターが同じです。異なるキャラクターを選択してください。');
      return;
    }
    if (targetCount === 0) {
      alert('置換対象となるセグメントが存在しません。');
      return;
    }
    onApplySwap(fromSpeakerId, toSpeakerId);
    onClose();
  };

  const getCharName = (spkId: number | undefined): string => {
    if (spkId === undefined) return '未指定（全体デフォルト話者）';
    const char = characters.find((c) => c.speaker_id === spkId);
    return char ? `${char.name} (#${char.speaker_id})` : `話者ID #${spkId}`;
  };

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        background: 'rgba(8, 9, 10, 0.75)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
        animation: 'fadeIn 0.15s ease',
      }}
      onClick={onClose}
    >
      <div
        className="glass-panel"
        style={{
          width: '440px',
          background: 'var(--color-carbon)',
          border: '1px solid var(--color-smoke)',
          boxShadow: 'var(--shadow-popup)',
          borderRadius: 'var(--radius-containers)',
          padding: '24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '18px',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div
              style={{
                width: '28px',
                height: '28px',
                borderRadius: '6px',
                background: 'rgba(0, 245, 212, 0.12)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--color-signal-teal)',
              }}
            >
              <Users size={16} />
            </div>
            <div>
              <h3 style={{ fontSize: '15px', fontWeight: 510, color: 'var(--color-paper)' }}>
                話者一括置換 (配役変更)
              </h3>
              <span style={{ fontSize: '11.5px', color: 'var(--color-fog)' }}>
                台本内の特定話者のセリフを別の話者へ一括差し替え
              </span>
            </div>
          </div>
          <button
            type="button"
            className="btn-secondary"
            onClick={onClose}
            style={{ padding: '4px', border: 'none', background: 'transparent' }}
          >
            <X size={16} />
          </button>
        </div>

        {/* 話者選択フォーム */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div>
            <label className="input-label" style={{ marginBottom: '6px' }}>
              変換元の話者 (現在の配役)
            </label>
            <select
              className="styled-select"
              style={{ width: '100%', fontSize: '12.5px', height: '36px' }}
              value={fromSpeakerVal}
              onChange={(e) => setFromSpeakerVal(e.target.value)}
            >
              {uniqueSpeakerIds.map((spkId, idx) => (
                <option key={idx} value={spkId !== undefined ? String(spkId) : '__undefined__'}>
                  {getCharName(spkId)} ({segments.filter((s) => s.speakerId === spkId).length} 行)
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', color: 'var(--color-ash)' }}>
            <ArrowRight size={18} />
          </div>

          <div>
            <label className="input-label" style={{ marginBottom: '6px' }}>
              変換先の新しい話者
            </label>
            <select
              className="styled-select"
              style={{ width: '100%', fontSize: '12.5px', height: '36px' }}
              value={toSpeakerVal}
              onChange={(e) => setToSpeakerVal(e.target.value)}
            >
              <option value="__undefined__">未指定（全体デフォルト話者にリセット）</option>
              {characters.map((char) => (
                <option key={char.id} value={String(char.speaker_id ?? 0)}>
                  {char.name} (話者ID: #{char.speaker_id})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* プレビューインフォ */}
        <div
          style={{
            background: 'rgba(255, 255, 255, 0.03)',
            borderRadius: 'var(--radius-inputs)',
            padding: '10px 14px',
            border: '1px solid var(--color-graphite)',
            fontSize: '12px',
            color: 'var(--color-fog)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span>置換対象セグメント:</span>
          <span style={{ fontWeight: 600, color: targetCount > 0 ? 'var(--color-acid-lime)' : 'var(--color-ash)', fontFamily: 'var(--font-mono)' }}>
            {targetCount} / {segments.length} 行
          </span>
        </div>

        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '4px' }}>
          <button type="button" className="btn-secondary" onClick={onClose} style={{ padding: '8px 16px' }}>
            キャンセル
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={targetCount === 0 || fromSpeakerId === toSpeakerId}
            onClick={handleExecute}
            style={{ padding: '8px 20px', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <Check size={14} />
            <span>話者を一括置換</span>
          </button>
        </div>
      </div>
    </div>
  );
};
