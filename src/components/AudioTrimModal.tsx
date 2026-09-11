import React, { useState, useRef, useEffect } from 'react';
import { X, Play, Pause, Scissors, RotateCcw, Check, Sparkles } from 'lucide-react';
import { GenerationRecord } from '../types';
import { invoke } from '@tauri-apps/api/core';

interface AudioTrimModalProps {
  record: GenerationRecord;
  onClose: () => void;
  onTrimmed: (newRecord: GenerationRecord) => void;
}

export const AudioTrimModal: React.FC<AudioTrimModalProps> = ({
  record,
  onClose,
  onTrimmed,
}) => {
  const [duration, setDuration] = useState<number>(0);
  const [startSec, setStartSec] = useState<number>(0);
  const [endSec, setEndSec] = useState<number>(0);
  const [fadeMs, setFadeMs] = useState<number>(15);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [peaks, setPeaks] = useState<number[]>([]);

  const audioUrl = `http://127.0.0.1:50021/api/file?path=${encodeURIComponent(record.path)}`;

  // Extract Peaks & Setup Audio
  useEffect(() => {
    let isCancelled = false;
    const fetchAndDecode = async () => {
      try {
        const res = await fetch(audioUrl);
        const buf = await res.arrayBuffer();
        if (isCancelled) return;

        const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
        const decoded = await audioCtx.decodeAudioData(buf);
        if (isCancelled) return;

        const channelData = decoded.getChannelData(0);
        const total = channelData.length;
        const numBars = 160;
        const step = Math.floor(total / numBars);
        const calcPeaks: number[] = [];

        for (let i = 0; i < numBars; i++) {
          let m = 0;
          const s = i * step;
          const e = Math.min(s + step, total);
          for (let j = s; j < e; j += Math.max(1, Math.floor(step / 30))) {
            const val = Math.abs(channelData[j]);
            if (val > m) m = val;
          }
          calcPeaks.push(Math.min(1.0, m));
        }

        if (!isCancelled) {
          setPeaks(calcPeaks);
          setDuration(decoded.duration);
          setEndSec(decoded.duration);
        }
        audioCtx.close();
      } catch (e) {
        console.warn('Trim modal waveform extraction fallback:', e);
      }
    };

    fetchAndDecode();

    const audio = new Audio(audioUrl);
    audioRef.current = audio;

    const handleTimeUpdate = () => {
      setCurrentTime(audio.currentTime);
      if (endSec > 0 && audio.currentTime >= endSec) {
        audio.pause();
        audio.currentTime = startSec;
        setIsPlaying(false);
      }
    };

    const handleLoadedMetadata = () => {
      if (audio.duration && !isNaN(audio.duration)) {
        setDuration(audio.duration);
        setEndSec(audio.duration);
      }
    };

    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('loadedmetadata', handleLoadedMetadata);

    return () => {
      isCancelled = true;
      audio.pause();
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata);
      audioRef.current = null;
    };
  }, [audioUrl]);

  // Preview Selected Range
  const togglePlayRange = () => {
    const audio = audioRef.current;
    if (!audio) return;

    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      audio.currentTime = startSec;
      audio.play().then(() => setIsPlaying(true)).catch((e) => console.warn(e));
    }
  };

  // Draw Waveform with In/Out Region Overlay
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || duration === 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = 72;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    ctx.clearRect(0, 0, width, height);

    const startRatio = startSec / duration;
    const endRatio = endSec / duration;
    const currentRatio = currentTime / duration;

    // Draw bars
    const barW = width / Math.max(1, peaks.length);
    for (let i = 0; i < peaks.length; i++) {
      const barRatio = i / peaks.length;
      const isInside = barRatio >= startRatio && barRatio <= endRatio;
      const peakVal = Math.max(0.08, peaks[i]);
      const barH = Math.max(3, peakVal * (height - 12));
      const x = i * barW;
      const y = (height - barH) / 2;

      if (isInside) {
        if (barRatio <= currentRatio && isPlaying) {
          ctx.fillStyle = '#c084fc';
        } else {
          ctx.fillStyle = '#a855f7';
        }
      } else {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      }

      ctx.beginPath();
      ctx.roundRect(x, y, Math.max(1.5, barW - 1), barH, 2);
      ctx.fill();
    }

    // In-point boundary line
    const inX = startRatio * width;
    ctx.fillStyle = '#4ade80';
    ctx.fillRect(inX - 1, 0, 2, height);

    // Out-point boundary line
    const outX = endRatio * width;
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(outX - 1, 0, 2, height);

    // Playhead
    if (isPlaying) {
      const playheadX = currentRatio * width;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(playheadX - 1, 4, 2, height - 8);
    }
  }, [peaks, duration, startSec, endSec, currentTime, isPlaying]);

  // Execute Trim
  const handleExecuteTrim = async () => {
    if (startSec >= endSec) {
      alert('開始位置は終了位置より前に設定してください。');
      return;
    }

    setIsSaving(true);
    try {
      const res = await fetch('http://127.0.0.1:50021/api/trim_wav', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: record.path,
          start_sec: startSec,
          end_sec: endSec,
          fade_ms: fadeMs,
          auto_trim_silence: false,
        }),
      });

      const data = await res.json();
      if (data.status === 'success' && data.output_path) {
        const newRecord: GenerationRecord = {
          id: Math.random().toString(36).substring(2, 9),
          timestamp: new Date().toISOString(),
          text: `${record.text} [${startSec.toFixed(2)}s-${endSec.toFixed(2)}s]`,
          caption: record.caption,
          mode: record.mode,
          path: data.output_path,
          params_json: record.params_json,
          is_favorite: record.is_favorite,
        };
        await invoke('save_generations', { records: [newRecord] });
        onTrimmed(newRecord);
        alert('トリミングした新規テイクを保存しました！');
        onClose();
      } else {
        alert('トリミングエラー: ' + (data.error || '不明なエラー'));
      }
    } catch (err: any) {
      alert('通信エラー: ' + (err.message || err));
    } finally {
      setIsSaving(false);
    }
  };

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
          maxWidth: '640px',
          background: 'var(--color-obsidian)',
          border: '1px solid var(--color-graphite)',
          borderRadius: 'var(--radius-cards)',
          boxShadow: '0 24px 60px rgba(0,0,0,0.8)',
          padding: '24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '18px',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h3 style={{ fontSize: '16px', fontWeight: 600, color: 'var(--color-paper)', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Scissors size={17} style={{ color: 'var(--accent-purple)' }} />
              波形トリミング編集 (イン点・アウト点)
            </h3>
            <div style={{ fontSize: '12px', color: 'var(--color-mist)', marginTop: '2px' }}>
              不要な息継ぎや前後の余白をカットし、新しいテイクとして保存します
            </div>
          </div>
          <button
            type="button"
            className="btn-secondary"
            onClick={onClose}
            style={{ padding: '6px', borderRadius: '50%' }}
          >
            <X size={15} />
          </button>
        </div>

        {/* Text preview */}
        <div style={{ fontSize: '13px', color: 'var(--color-paper)', background: 'rgba(255,255,255,0.03)', padding: '10px 14px', borderRadius: 'var(--radius-inputs)' }}>
          {record.text}
        </div>

        {/* Waveform with Selection Area */}
        <div
          style={{
            background: 'rgba(0, 0, 0, 0.4)',
            padding: '12px',
            borderRadius: 'var(--radius-inputs)',
            border: '1px solid var(--color-graphite)',
          }}
        >
          <canvas
            ref={canvasRef}
            style={{ width: '100%', height: '72px', display: 'block' }}
          />

          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '6px', fontSize: '11px', fontFamily: 'var(--font-mono)', color: 'var(--color-mist)' }}>
            <span style={{ color: '#4ade80' }}>▶ 開始: {startSec.toFixed(2)}s</span>
            <span style={{ color: 'var(--accent-purple)', fontWeight: 600 }}>選択区間: {Math.max(0, endSec - startSec).toFixed(2)}s</span>
            <span style={{ color: '#ef4444' }}>■ 終了: {endSec.toFixed(2)}s / {duration.toFixed(2)}s</span>
          </div>
        </div>

        {/* Sliders for In/Out points */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
          <div>
            <div className="input-label" style={{ marginBottom: '4px', display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: '#4ade80' }}>開始イン点 (Start)</span>
              <span>{startSec.toFixed(2)}s</span>
            </div>
            <input
              type="range"
              min={0}
              max={Math.max(0.1, duration)}
              step={0.02}
              value={startSec}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                setStartSec(Math.min(v, endSec - 0.05));
              }}
              style={{ width: '100%', accentColor: '#4ade80' }}
            />
          </div>

          <div>
            <div className="input-label" style={{ marginBottom: '4px', display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: '#ef4444' }}>終了アウト点 (End)</span>
              <span>{endSec.toFixed(2)}s</span>
            </div>
            <input
              type="range"
              min={0}
              max={Math.max(0.1, duration)}
              step={0.02}
              value={endSec}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                setEndSec(Math.max(v, startSec + 0.05));
              }}
              style={{ width: '100%', accentColor: '#ef4444' }}
            />
          </div>
        </div>

        {/* Preview Control & Actions */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
          <button
            type="button"
            className="btn-secondary"
            onClick={togglePlayRange}
            style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 14px' }}
          >
            {isPlaying ? <Pause size={14} /> : <Play size={14} />}
            <span>{isPlaying ? '一時停止' : '選択区間を試聴'}</span>
          </button>

          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              className="btn-secondary"
              onClick={onClose}
              disabled={isSaving}
            >
              キャンセル
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={handleExecuteTrim}
              disabled={isSaving}
              style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <Scissors size={14} />
              <span>{isSaving ? '保存中...' : '新テイクとして保存'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
