import React from 'react';
import { Pause, Play, SkipForward, Square } from 'lucide-react';
import { PreviewQueueState } from '../utils/previewQueue';

interface AutoplayControlsProps {
  state: PreviewQueueState;
  onTogglePause: () => void;
  onSkip: () => void;
  onStop: () => void;
}

const buttonBase: React.CSSProperties = {
  width: '30px',
  height: '30px',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: 'var(--radius-buttons)',
  cursor: 'pointer',
  padding: 0,
  flexShrink: 0,
};

/** Auto-preview status and controls (pause / resume, skip the line, stop playback). */
export const AutoplayControls: React.FC<AutoplayControlsProps> = ({ state, onTogglePause, onSkip, onStop }) => {
  if (!state.isPlaying) return null;
  const pauseLabel = state.isPaused ? '自動再生を再開' : '自動再生を一時停止';
  const status = `${state.isPaused ? '一時停止中' : '再生'} ${state.currentLabel ?? ''}${state.pending > 0 ? `・待ち ${state.pending}` : ''}`;

  return (
    <div
      role="group"
      aria-label="自動再生の操作"
      style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}
    >
      <span
        style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--color-acid-lime)', whiteSpace: 'nowrap' }}
        title={state.pending > 0 ? `自動再生: ${state.currentLabel ?? ''}（あと ${state.pending} 件が順番待ち）` : `自動再生: ${state.currentLabel ?? ''}`}
      >
        {status}
      </span>
      <button
        type="button"
        onClick={onTogglePause}
        title={pauseLabel}
        aria-label={pauseLabel}
        style={{ ...buttonBase, background: 'var(--color-acid-lime)', border: '1px solid var(--color-acid-lime)', color: 'var(--color-void)' }}
      >
        {state.isPaused ? <Play size={15} fill="currentColor" /> : <Pause size={15} fill="currentColor" />}
      </button>
      <button
        type="button"
        onClick={onSkip}
        title="この行をスキップして次へ"
        aria-label="この行をスキップして次へ"
        style={{ ...buttonBase, background: 'transparent', border: '1px solid var(--color-smoke)', color: 'var(--color-paper)' }}
      >
        <SkipForward size={15} />
      </button>
      <button
        type="button"
        onClick={onStop}
        title="自動再生を停止（順番待ちを破棄し、この一括生成でこれから生成される音声も再生しません。生成は続きます）"
        aria-label="再生を停止"
        style={{ ...buttonBase, background: 'rgba(235, 87, 87, 0.12)', border: '1px solid rgba(235, 87, 87, 0.5)', color: 'var(--color-coral-red)' }}
      >
        <Square size={13} fill="currentColor" />
      </button>
    </div>
  );
};
