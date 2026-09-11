import React, { useState, useRef, useEffect } from 'react';
import { X, Play, Pause, RotateCcw, Check, Sparkles, Volume2 } from 'lucide-react';
import { GenerationRecord } from '../types';

interface ABCompareModalProps {
  recordA: GenerationRecord;
  recordB: GenerationRecord;
  onClose: () => void;
  onSelectBestTake?: (winnerRecord: GenerationRecord) => void;
}

export const ABCompareModal: React.FC<ABCompareModalProps> = ({
  recordA,
  recordB,
  onClose,
  onSelectBestTake,
}) => {
  const [activeTrack, setActiveTrack] = useState<'A' | 'B'>('A');
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);

  const audioARef = useRef<HTMLAudioElement | null>(null);
  const audioBRef = useRef<HTMLAudioElement | null>(null);

  const urlA = `http://127.0.0.1:50021/api/file?path=${encodeURIComponent(recordA.path)}`;
  const urlB = `http://127.0.0.1:50021/api/file?path=${encodeURIComponent(recordB.path)}`;

  // Parse parameters
  const paramsA = recordA.params_json ? JSON.parse(recordA.params_json) : {};
  const paramsB = recordB.params_json ? JSON.parse(recordB.params_json) : {};

  // Setup audio elements
  useEffect(() => {
    const audioA = new Audio(urlA);
    const audioB = new Audio(urlB);
    audioARef.current = audioA;
    audioBRef.current = audioB;

    const handleLoadedMetadata = () => {
      const maxDur = Math.max(audioA.duration || 0, audioB.duration || 0);
      if (maxDur > 0) setDuration(maxDur);
    };

    const handleTimeUpdate = () => {
      const cur = activeTrack === 'A' ? audioA.currentTime : audioB.currentTime;
      setCurrentTime(cur);
    };

    const handleEnded = () => {
      setIsPlaying(false);
      setCurrentTime(0);
      audioA.currentTime = 0;
      audioB.currentTime = 0;
    };

    audioA.addEventListener('loadedmetadata', handleLoadedMetadata);
    audioB.addEventListener('loadedmetadata', handleLoadedMetadata);
    audioA.addEventListener('timeupdate', handleTimeUpdate);
    audioB.addEventListener('timeupdate', handleTimeUpdate);
    audioA.addEventListener('ended', handleEnded);
    audioB.addEventListener('ended', handleEnded);

    return () => {
      audioA.pause();
      audioB.pause();
      audioARef.current = null;
      audioBRef.current = null;
    };
  }, [urlA, urlB]);

  // Switch Track seamlessly at the same playback position
  const switchTrack = (target: 'A' | 'B') => {
    if (target === activeTrack) return;
    const currentAudio = activeTrack === 'A' ? audioARef.current : audioBRef.current;
    const targetAudio = target === 'A' ? audioARef.current : audioBRef.current;

    if (currentAudio && targetAudio) {
      const pos = currentAudio.currentTime;
      currentAudio.pause();
      targetAudio.currentTime = pos;
      if (isPlaying) {
        targetAudio.play().catch((e) => console.warn(e));
      }
    }
    setActiveTrack(target);
  };

  const togglePlay = () => {
    const activeAudio = activeTrack === 'A' ? audioARef.current : audioBRef.current;
    if (!activeAudio) return;

    if (isPlaying) {
      activeAudio.pause();
      setIsPlaying(false);
    } else {
      activeAudio.play().then(() => setIsPlaying(true)).catch((e) => console.warn(e));
    }
  };

  // Keyboard shortcut listener for A, B, and Space
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        switchTrack('A');
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        switchTrack('B');
      } else if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTrack, isPlaying]);

  return (
    <div
      style={{
        position: 'fixed',
        top: 0, left: 0, right: 0, bottom: 0,
        background: 'rgba(8, 9, 10, 0.85)',
        backdropFilter: 'blur(12px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 99999,
        padding: '20px',
      }}
    >
      <div
        className="glass-panel"
        style={{
          width: '100%',
          maxWidth: '680px',
          background: 'var(--color-obsidian)',
          border: '1px solid var(--color-graphite)',
          borderRadius: 'var(--radius-cards)',
          boxShadow: '0 24px 60px rgba(0,0,0,0.8)',
          padding: '24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '20px',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h3 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--color-paper)', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Sparkles size={18} style={{ color: 'var(--accent-purple)' }} />
              A / B テイク比較リスニング
            </h3>
            <div style={{ fontSize: '12px', color: 'var(--color-mist)', marginTop: '2px' }}>
              キーボードの <b>[A]</b> / <b>[B]</b> キーで瞬時に音声を切り替えて聞き比べができます（Spaceキーで再生/停止）
            </div>
          </div>
          <button
            type="button"
            className="btn-secondary"
            onClick={onClose}
            style={{ padding: '6px', borderRadius: '50%' }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Track A Card */}
        <div
          onClick={() => switchTrack('A')}
          style={{
            padding: '16px',
            borderRadius: 'var(--radius-inputs)',
            border: activeTrack === 'A' ? '2px solid var(--accent-purple)' : '1px solid var(--color-graphite)',
            background: activeTrack === 'A' ? 'rgba(168, 85, 247, 0.08)' : 'rgba(255, 255, 255, 0.02)',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            position: 'relative',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span
                style={{
                  width: '28px',
                  height: '28px',
                  borderRadius: '50%',
                  background: activeTrack === 'A' ? 'var(--accent-purple)' : 'var(--color-surface)',
                  color: '#ffffff',
                  fontWeight: 700,
                  fontSize: '13px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                A
              </span>
              <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-paper)' }}>
                テイク A
              </span>
              {activeTrack === 'A' && (
                <span className="badge badge-violet" style={{ fontSize: '11px' }}>
                  再生中 (Active)
                </span>
              )}
            </div>

            {onSelectBestTake && (
              <button
                type="button"
                className="btn-secondary"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectBestTake(recordA);
                  onClose();
                }}
                style={{ fontSize: '11.5px', padding: '3px 8px', color: '#4ade80', borderColor: 'rgba(74, 222, 128, 0.4)' }}
              >
                <Check size={13} />
                <span>こちらを採用</span>
              </button>
            )}
          </div>

          <div style={{ fontSize: '13px', color: 'var(--color-paper)', marginBottom: '8px' }}>
            {recordA.text}
          </div>

          <div style={{ display: 'flex', gap: '8px', fontSize: '11px', color: 'var(--color-mist)', flexWrap: 'wrap' }}>
            <span>話速: {paramsA.duration_scale ?? 1.0}x</span>
            <span>•</span>
            <span>話者CFG: {paramsA.cfg_scale_speaker ?? 2.2}</span>
            <span>•</span>
            <span>ステップ: {paramsA.num_steps ?? 25}</span>
            <span>•</span>
            <span>シード: {paramsA.seed ?? 'なし'}</span>
          </div>
        </div>

        {/* Track B Card */}
        <div
          onClick={() => switchTrack('B')}
          style={{
            padding: '16px',
            borderRadius: 'var(--radius-inputs)',
            border: activeTrack === 'B' ? '2px solid #3b82f6' : '1px solid var(--color-graphite)',
            background: activeTrack === 'B' ? 'rgba(59, 130, 246, 0.08)' : 'rgba(255, 255, 255, 0.02)',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            position: 'relative',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span
                style={{
                  width: '28px',
                  height: '28px',
                  borderRadius: '50%',
                  background: activeTrack === 'B' ? '#3b82f6' : 'var(--color-surface)',
                  color: '#ffffff',
                  fontWeight: 700,
                  fontSize: '13px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                B
              </span>
              <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-paper)' }}>
                テイク B
              </span>
              {activeTrack === 'B' && (
                <span className="badge badge-sky" style={{ fontSize: '11px' }}>
                  再生中 (Active)
                </span>
              )}
            </div>

            {onSelectBestTake && (
              <button
                type="button"
                className="btn-secondary"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectBestTake(recordB);
                  onClose();
                }}
                style={{ fontSize: '11.5px', padding: '3px 8px', color: '#4ade80', borderColor: 'rgba(74, 222, 128, 0.4)' }}
              >
                <Check size={13} />
                <span>こちらを採用</span>
              </button>
            )}
          </div>

          <div style={{ fontSize: '13px', color: 'var(--color-paper)', marginBottom: '8px' }}>
            {recordB.text}
          </div>

          <div style={{ display: 'flex', gap: '8px', fontSize: '11px', color: 'var(--color-mist)', flexWrap: 'wrap' }}>
            <span>話速: {paramsB.duration_scale ?? 1.0}x</span>
            <span>•</span>
            <span>話者CFG: {paramsB.cfg_scale_speaker ?? 2.2}</span>
            <span>•</span>
            <span>ステップ: {paramsB.num_steps ?? 25}</span>
            <span>•</span>
            <span>シード: {paramsB.seed ?? 'なし'}</span>
          </div>
        </div>

        {/* Global Playback & Switching Controller */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'var(--color-surface)',
            padding: '12px 18px',
            borderRadius: 'var(--radius-inputs)',
            border: '1px solid var(--color-graphite)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button
              type="button"
              onClick={togglePlay}
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '50%',
                background: isPlaying ? 'var(--accent-purple)' : 'rgba(255,255,255,0.1)',
                border: 'none',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              {isPlaying ? <Pause size={16} /> : <Play size={16} style={{ marginLeft: '2px' }} />}
            </button>

            <button
              type="button"
              onClick={() => {
                const a = audioARef.current;
                const b = audioBRef.current;
                if (a && b) {
                  a.currentTime = 0;
                  b.currentTime = 0;
                  setCurrentTime(0);
                  if (!isPlaying) togglePlay();
                }
              }}
              style={{
                width: '32px',
                height: '32px',
                background: 'transparent',
                border: 'none',
                color: 'var(--color-mist)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
              title="最初に戻る"
            >
              <RotateCcw size={15} />
            </button>

            {/* Quick A/B Switch Pill Buttons */}
            <div style={{ display: 'flex', borderRadius: 'var(--radius-buttons)', overflow: 'hidden', border: '1px solid var(--color-graphite)' }}>
              <button
                type="button"
                onClick={() => switchTrack('A')}
                style={{
                  padding: '5px 14px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  border: 'none',
                  background: activeTrack === 'A' ? 'var(--accent-purple)' : 'transparent',
                  color: activeTrack === 'A' ? '#ffffff' : 'var(--color-mist)',
                  transition: 'all 0.15s ease',
                }}
              >
                Track A
              </button>
              <button
                type="button"
                onClick={() => switchTrack('B')}
                style={{
                  padding: '5px 14px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  border: 'none',
                  background: activeTrack === 'B' ? '#3b82f6' : 'transparent',
                  color: activeTrack === 'B' ? '#ffffff' : 'var(--color-mist)',
                  transition: 'all 0.15s ease',
                }}
              >
                Track B
              </button>
            </div>
          </div>

          <div style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', color: 'var(--color-paper)' }}>
            {currentTime.toFixed(1)}s / {duration.toFixed(1)}s
          </div>
        </div>
      </div>
    </div>
  );
};
