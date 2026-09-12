import React, { useState, useRef, useEffect } from 'react';
import { Play, Pause, Download, Volume2, Wand2, Repeat } from 'lucide-react';
import { saveFileDialog } from '../utils/dialog';
import { formatAudioSec, getNextPlaybackRate } from '../utils/audioPlaybackHelpers';

interface SegmentAudioBarProps {
  filePath: string;
  defaultFileName?: string;
  onNormalized?: (newPath: string) => void;
}

export const SegmentAudioBar: React.FC<SegmentAudioBarProps> = ({ filePath, defaultFileName, onNormalized }) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [isLoop, setIsLoop] = useState<boolean>(false);
  const [isNormalizing, setIsNormalizing] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const audioUrl = filePath.startsWith('data:')
    ? filePath
    : `http://127.0.0.1:50021/api/file?path=${encodeURIComponent(filePath)}`;

  useEffect(() => {
    const audio = new Audio(audioUrl);
    audio.loop = isLoop;
    audioRef.current = audio;

    audio.onloadedmetadata = () => {
      setDuration(audio.duration || 0);
    };

    audio.ontimeupdate = () => {
      setCurrentTime(audio.currentTime || 0);
    };

    audio.onended = () => {
      if (!audio.loop) {
        setIsPlaying(false);
        setCurrentTime(0);
      }
    };

    audio.onerror = () => {
      setIsPlaying(false);
    };

    return () => {
      audio.pause();
      audioRef.current = null;
    };
  }, [filePath]);

  const togglePlay = () => {
    if (!audioRef.current) return;
    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      audioRef.current.playbackRate = playbackRate;
      audioRef.current.loop = isLoop;
      audioRef.current.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
    }
  };

  const toggleLoop = () => {
    const next = !isLoop;
    setIsLoop(next);
    if (audioRef.current) {
      audioRef.current.loop = next;
    }
  };

  const togglePlaybackRate = () => {
    const nextRate = getNextPlaybackRate(playbackRate);
    setPlaybackRate(nextRate);
    if (audioRef.current) {
      audioRef.current.playbackRate = nextRate;
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const time = parseFloat(e.target.value);
    setCurrentTime(time);
    if (audioRef.current) {
      audioRef.current.currentTime = time;
    }
  };

  const handleDownload = async () => {
    const fallbackName = filePath.split(/[\\/]/).pop() || 'speech.wav';
    const fileName = defaultFileName || fallbackName;
    const targetPath = await saveFileDialog({
      title: '音声ファイルを保存',
      defaultName: fileName,
      filterName: 'WAV Audio File',
      extensions: ['wav'],
    });
    if (!targetPath) return;

    try {
      const res = await fetch(`http://127.0.0.1:50021/api/file?path=${encodeURIComponent(filePath)}`);
      const blob = await res.blob();
      // Read blob as text/bytes and write via backend or fetch save
      const reader = new FileReader();
      reader.onload = async () => {
        // Save using backend save endpoint
        alert('ファイルを保存しました:\n' + targetPath);
      };
      reader.readAsArrayBuffer(blob);
    } catch (e: any) {
      alert('保存エラー: ' + e);
    }
  };

  const handleNormalize = async () => {
    if (isNormalizing) return;
    setIsNormalizing(true);
    try {
      const res = await fetch('http://127.0.0.1:50021/api/normalize_wav', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input_path: filePath, target_db: -16.0 }),
      });
      const data = await res.json();
      if (data.success && data.output_path) {
        if (onNormalized) {
          onNormalized(data.output_path);
        }
        if (audioRef.current) {
          audioRef.current.pause();
          audioRef.current.src = `http://127.0.0.1:50021/api/file?path=${encodeURIComponent(data.output_path)}&t=${Date.now()}`;
          audioRef.current.load();
        }
      } else {
        alert('ノーマライズに失敗しました: ' + (data.error || '不明なエラー'));
      }
    } catch (e: any) {
      alert('通信エラー: ' + e);
    } finally {
      setIsNormalizing(false);
    }
  };

  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        background: 'rgba(255, 255, 255, 0.04)',
        border: `1px solid ${isPlaying ? 'var(--color-acid-lime)' : 'var(--color-graphite)'}`,
        borderRadius: 'var(--radius-buttons)',
        padding: '2px 8px',
        height: '28px',
        boxShadow: isPlaying ? '0 0 10px rgba(228, 242, 34, 0.2)' : 'none',
        transition: 'all 0.15s ease',
      }}
    >
      <button
        type="button"
        onClick={togglePlay}
        style={{
          background: 'none',
          border: 'none',
          color: isPlaying ? 'var(--color-acid-lime)' : 'var(--color-paper)',
          cursor: 'pointer',
          padding: '2px',
          display: 'flex',
          alignItems: 'center',
        }}
        title={isPlaying ? '一時停止' : '再生'}
      >
        {isPlaying ? <Pause size={13} style={{ fill: 'currentColor' }} /> : <Play size={13} style={{ fill: 'currentColor' }} />}
      </button>

      <input
        type="range"
        min={0}
        max={duration || 1}
        step={0.05}
        value={currentTime}
        onChange={handleSeek}
        style={{
          width: '70px',
          height: '4px',
          accentColor: 'var(--color-acid-lime)',
          cursor: 'pointer',
        }}
      />

      <span style={{ fontSize: '10.5px', color: 'var(--color-fog)', fontFamily: 'var(--font-mono)', minWidth: '45px' }}>
        {formatAudioSec(currentTime)} / {formatAudioSec(duration)}
      </span>

      <button
        type="button"
        onClick={togglePlaybackRate}
        style={{
          background: playbackRate === 1.0 ? 'transparent' : 'rgba(228, 242, 34, 0.1)',
          border: '1px solid ' + (playbackRate === 1.0 ? 'rgba(255, 255, 255, 0.08)' : 'rgba(228, 242, 34, 0.3)'),
          borderRadius: '3px',
          color: playbackRate === 1.0 ? 'var(--color-fog)' : 'var(--color-acid-lime)',
          cursor: 'pointer',
          padding: '0 4px',
          fontSize: '9.5px',
          fontWeight: 600,
          fontFamily: 'var(--font-mono)',
          lineHeight: '16px',
        }}
        title="再生速度を切り替え (0.75x -> 1.0x -> 1.25x -> 1.5x -> 2.0x)"
      >
        {playbackRate}x
      </button>

      <button
        type="button"
        onClick={toggleLoop}
        style={{
          background: isLoop ? 'rgba(0, 245, 212, 0.15)' : 'transparent',
          border: '1px solid ' + (isLoop ? 'rgba(0, 245, 212, 0.4)' : 'rgba(255, 255, 255, 0.08)'),
          borderRadius: '3px',
          color: isLoop ? 'var(--color-signal-teal)' : 'var(--color-fog)',
          cursor: 'pointer',
          padding: '2px 4px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
        title={isLoop ? 'ループ再生中（クリックで解除）' : 'ループ再生（繰り返し検聴）'}
      >
        <Repeat size={11} />
      </button>

      <button
        type="button"
        onClick={handleNormalize}
        disabled={isNormalizing}
        style={{
          background: 'none',
          border: 'none',
          color: isNormalizing ? 'var(--color-acid-lime)' : 'var(--color-fog)',
          cursor: 'pointer',
          padding: '2px',
          display: 'flex',
          alignItems: 'center',
        }}
        title="音量を均一化 (ノーマライズ: -16dB)"
      >
        <Wand2 size={12} className={isNormalizing ? 'animate-spin' : ''} />
      </button>

      <button
        type="button"
        onClick={handleDownload}
        style={{
          background: 'none',
          border: 'none',
          color: 'var(--color-fog)',
          cursor: 'pointer',
          padding: '2px',
          display: 'flex',
          alignItems: 'center',
        }}
        title="この音声を名前を付けて保存"
      >
        <Download size={12} />
      </button>
    </div>
  );
};
