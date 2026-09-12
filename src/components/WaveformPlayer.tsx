import React, { useRef, useEffect, useState, useCallback } from 'react';
import { Play, Pause, RotateCcw, Repeat, FastForward, Volume2, VolumeX } from 'lucide-react';
import { getNextPlaybackRate } from '../utils/audioPlaybackHelpers';

interface WaveformPlayerProps {
  audioUrl: string;
  height?: number;
  waveColor?: string;
  progressColor?: string;
  onEnded?: () => void;
  autoPlay?: boolean;
}

export const WaveformPlayer: React.FC<WaveformPlayerProps> = ({
  audioUrl,
  height = 56,
  waveColor = 'rgba(168, 85, 247, 0.25)',
  progressColor = '#a855f7',
  onEnded,
  autoPlay = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [duration, setDuration] = useState<number>(0);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [isLooping, setIsLooping] = useState<boolean>(false);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [isHovered, setIsHovered] = useState<boolean>(false);
  const [hoverPosition, setHoverPosition] = useState<number | null>(null);

  // Audio Peaks extraction using Web Audio API
  useEffect(() => {
    let isCancelled = false;
    const fetchAndDecode = async () => {
      try {
        const response = await fetch(audioUrl);
        const arrayBuffer = await response.arrayBuffer();
        if (isCancelled) return;

        const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
        const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
        if (isCancelled) return;

        const channelData = audioBuffer.getChannelData(0);
        const totalSamples = channelData.length;
        const numBars = 140;
        const step = Math.floor(totalSamples / numBars);
        const calculatedPeaks: number[] = [];

        for (let i = 0; i < numBars; i++) {
          let max = 0;
          const start = i * step;
          const end = Math.min(start + step, totalSamples);
          for (let j = start; j < end; j += Math.max(1, Math.floor(step / 30))) {
            const abs = Math.abs(channelData[j]);
            if (abs > max) max = abs;
          }
          calculatedPeaks.push(Math.min(1.0, max));
        }

        if (!isCancelled) {
          setPeaks(calculatedPeaks);
          setDuration(audioBuffer.duration);
        }
        audioCtx.close();
      } catch (err) {
        console.warn('Waveform peaks extraction fallback:', err);
        // Fallback dummy peak distribution
        const dummy = Array.from({ length: 140 }, () => 0.15 + Math.random() * 0.4);
        if (!isCancelled) setPeaks(dummy);
      }
    };

    fetchAndDecode();
    return () => {
      isCancelled = true;
    };
  }, [audioUrl]);

  // Handle Audio playback lifecycle
  useEffect(() => {
    const audio = new Audio(audioUrl);
    audioRef.current = audio;
    audio.playbackRate = playbackRate;
    audio.loop = isLooping;

    const handleTimeUpdate = () => {
      setCurrentTime(audio.currentTime);
    };

    const handleLoadedMetadata = () => {
      if (audio.duration && !isNaN(audio.duration)) {
        setDuration(audio.duration);
      }
    };

    const handleAudioEnded = () => {
      if (!isLooping) {
        setIsPlaying(false);
        setCurrentTime(0);
        if (onEnded) onEnded();
      }
    };

    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('loadedmetadata', handleLoadedMetadata);
    audio.addEventListener('ended', handleAudioEnded);

    if (autoPlay) {
      audio.play().then(() => setIsPlaying(true)).catch((e) => console.warn('Autoplay prevented:', e));
    }

    return () => {
      audio.pause();
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata);
      audio.removeEventListener('ended', handleAudioEnded);
      audioRef.current = null;
    };
  }, [audioUrl]);

  // Play/Pause toggle
  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;

    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      audio.playbackRate = playbackRate;
      audio.play().then(() => setIsPlaying(true)).catch((e) => console.warn('Playback error:', e));
    }
  };

  // Playback Rate cycle
  const cycleRate = () => {
    const nextRate = getNextPlaybackRate(playbackRate);
    setPlaybackRate(nextRate);
    if (audioRef.current) {
      audioRef.current.playbackRate = nextRate;
    }
  };

  // Toggle loop
  const toggleLoop = () => {
    const nextLoop = !isLooping;
    setIsLooping(nextLoop);
    if (audioRef.current) {
      audioRef.current.loop = nextLoop;
    }
  };

  // Seek handler
  const handleSeek = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const audio = audioRef.current;
    if (!canvas || !audio || duration === 0) return;

    const rect = canvas.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const ratio = Math.max(0, Math.min(1, clickX / rect.width));
    const targetTime = ratio * duration;

    audio.currentTime = targetTime;
    setCurrentTime(targetTime);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const ratio = Math.max(0, Math.min(1, clickX / rect.width));
    setHoverPosition(ratio);
  };

  // Canvas drawing
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    ctx.clearRect(0, 0, width, height);

    if (peaks.length === 0) {
      // Loading placeholder bars
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      const barW = width / 60;
      for (let i = 0; i < 60; i++) {
        const h = 8 + Math.sin(i * 0.3) * 6;
        ctx.fillRect(i * barW + 1, (height - h) / 2, barW - 2, h);
      }
      return;
    }

    const progressRatio = duration > 0 ? currentTime / duration : 0;
    const barWidth = width / peaks.length;
    const gap = 1.2;

    for (let i = 0; i < peaks.length; i++) {
      const barRatio = i / peaks.length;
      const peakVal = Math.max(0.08, peaks[i]);
      const barHeight = Math.max(3, peakVal * (height - 8));
      const x = i * barWidth;
      const y = (height - barHeight) / 2;
      const actualWidth = Math.max(1.5, barWidth - gap);

      if (barRatio <= progressRatio) {
        // Played section (accent gradient)
        const grad = ctx.createLinearGradient(0, y, 0, y + barHeight);
        grad.addColorStop(0, '#c084fc');
        grad.addColorStop(1, '#9333ea');
        ctx.fillStyle = grad;
      } else {
        // Unplayed section
        ctx.fillStyle = waveColor;
      }

      // Draw rounded rectangle bar
      ctx.beginPath();
      ctx.roundRect(x, y, actualWidth, barHeight, 2);
      ctx.fill();
    }

    // Draw playhead cursor
    const cursorX = progressRatio * width;
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(168, 85, 247, 0.6)';
    ctx.shadowBlur = 6;
    ctx.fillRect(cursorX - 1, 2, 2, height - 4);
    ctx.shadowBlur = 0;

    // Hover guide if active
    if (hoverPosition !== null && isHovered) {
      const hoverX = hoverPosition * width;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
      ctx.fillRect(hoverX - 0.5, 4, 1, height - 8);
    }
  }, [peaks, currentTime, duration, height, waveColor, progressColor, hoverPosition, isHovered]);

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60);
    const ms = Math.floor((secs % 1) * 10);
    return `${m}:${s.toString().padStart(2, '0')}.${ms}`;
  };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
        background: 'rgba(0, 0, 0, 0.25)',
        padding: '10px 14px',
        borderRadius: 'var(--radius-inputs)',
        border: '1px solid rgba(255, 255, 255, 0.06)',
      }}
    >
      {/* Waveform Canvas */}
      <div style={{ position: 'relative', width: '100%', height: `${height}px`, cursor: 'pointer' }}>
        <canvas
          ref={canvasRef}
          onClick={handleSeek}
          onMouseMove={handleMouseMove}
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => {
            setIsHovered(false);
            setHoverPosition(null);
          }}
          style={{ width: '100%', height: '100%', display: 'block' }}
        />
      </div>

      {/* Playback Controls & Timers */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {/* Play/Pause Button */}
          <button
            type="button"
            onClick={togglePlay}
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '50%',
              background: isPlaying ? 'var(--accent-purple)' : 'var(--color-surface)',
              border: '1px solid rgba(255, 255, 255, 0.15)',
              color: isPlaying ? '#ffffff' : 'var(--color-paper)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
            title={isPlaying ? '一時停止' : '再生'}
          >
            {isPlaying ? <Pause size={14} /> : <Play size={14} style={{ marginLeft: '2px' }} />}
          </button>

          {/* Replay 0s Button */}
          <button
            type="button"
            onClick={() => {
              if (audioRef.current) {
                audioRef.current.currentTime = 0;
                setCurrentTime(0);
                if (!isPlaying) {
                  audioRef.current.play().then(() => setIsPlaying(true));
                }
              }
            }}
            style={{
              width: '28px',
              height: '28px',
              borderRadius: 'var(--radius-buttons)',
              background: 'transparent',
              border: 'none',
              color: 'var(--color-mist)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
            title="先頭から再生"
          >
            <RotateCcw size={13} />
          </button>

          {/* Loop Toggle */}
          <button
            type="button"
            onClick={toggleLoop}
            style={{
              width: '28px',
              height: '28px',
              borderRadius: 'var(--radius-buttons)',
              background: isLooping ? 'rgba(168, 85, 247, 0.2)' : 'transparent',
              border: isLooping ? '1px solid var(--accent-purple)' : 'none',
              color: isLooping ? 'var(--accent-purple)' : 'var(--color-mist)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
            title={isLooping ? 'ループ再生ON' : 'ループ再生OFF'}
          >
            <Repeat size={13} />
          </button>

          {/* Playback Rate Cycle */}
          <button
            type="button"
            onClick={cycleRate}
            style={{
              padding: '2px 7px',
              borderRadius: '4px',
              background: playbackRate !== 1.0 ? 'rgba(59, 130, 246, 0.15)' : 'var(--color-surface)',
              border: playbackRate !== 1.0 ? '1px solid rgba(59, 130, 246, 0.4)' : '1px solid var(--color-graphite)',
              color: playbackRate !== 1.0 ? '#60a5fa' : 'var(--color-mist)',
              fontSize: '11px',
              fontFamily: 'var(--font-mono)',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '3px',
            }}
            title="再生速度を変更 (0.75x -> 1.0x -> 1.25x -> 1.5x -> 2.0x)"
          >
            <FastForward size={11} />
            <span>{playbackRate}x</span>
          </button>
        </div>

        {/* Time Display */}
        <div style={{ fontSize: '11.5px', fontFamily: 'var(--font-mono)', color: 'var(--color-mist)', userSelect: 'none' }}>
          <span style={{ color: 'var(--color-paper)', fontWeight: 600 }}>{formatTime(currentTime)}</span>
          <span style={{ margin: '0 4px', opacity: 0.4 }}>/</span>
          <span>{formatTime(duration)}</span>
        </div>
      </div>
    </div>
  );
};
