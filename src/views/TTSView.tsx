import React, { useState, useRef, useEffect } from 'react';
import {
  Play,
  Plus,
  Trash2,
  FileAudio,
  UserCheck,
  Users,
  ChevronUp,
  ChevronDown,
  Scissors,
  Layers,
  CheckCircle2,
  CheckSquare,
  Square,
  Download,
  Volume2,
} from 'lucide-react';
import { EmojiPalette } from '../components/EmojiPalette';
import { DropZone } from '../components/DropZone';
import { AudioPlayer } from '../components/AudioPlayer';
import { QuickSettingsBar } from '../components/QuickSettingsBar';
import { CandidateAudio, Character, GenerationParams, TextSegment } from '../types';
import { openFileDialog, saveFileDialog } from '../utils/dialog';
import { splitTextIntoSegments } from '../utils/textSplitter';

interface TTSViewProps {
  onGenerate: (params: Partial<GenerationParams>) => Promise<CandidateAudio[]>;
  isGenerating: boolean;
  characters: Character[];
  params: GenerationParams;
  setParams: React.Dispatch<React.SetStateAction<GenerationParams>>;
  onNavigateToSettings?: () => void;
  restoreText?: string | null;
  onClearRestoreText?: () => void;
}

export const TTSView: React.FC<TTSViewProps> = ({
  onGenerate,
  isGenerating,
  characters,
  params,
  setParams,
  onNavigateToSettings,
  restoreText,
  onClearRestoreText,
}) => {
  const [selectedCharId, setSelectedCharId] = useState<string>('');
  
  // Multi-segment state
  const [segments, setSegments] = useState<TextSegment[]>([
    {
      id: 'seg_1',
      text: 'こんにちは、私はAIです。これは音声合成のテストです。😊',
      status: 'idle',
    },
  ]);
  const [activeSegmentId, setActiveSegmentId] = useState<string>('seg_1');

  // Handle history restore
  useEffect(() => {
    if (restoreText) {
      setSegments([
        {
          id: 'seg_restored_' + Date.now(),
          text: restoreText,
          status: 'idle',
        },
      ]);
      setActiveSegmentId('seg_restored_' + Date.now());
      if (onClearRestoreText) onClearRestoreText();
    }
  }, [restoreText]);

  // Segment Selection & Continuous Playback & Audio Merge
  const [selectedSegmentIds, setSelectedSegmentIds] = useState<Set<string>>(new Set());
  const [isPlayingAll, setIsPlayingAll] = useState<boolean>(false);
  const [currentPlayingSegmentId, setCurrentPlayingSegmentId] = useState<string | null>(null);
  const [isMerging, setIsMerging] = useState<boolean>(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // アンマウント時に連続再生を停止
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  // Shared settings
  const [refWavs, setRefWavs] = useState<string[]>([]);
  const [speakerEmbed, setSpeakerEmbed] = useState<string>('');
  const [loraAdapter, setLoraAdapter] = useState<string>('');
  const [noRef, setNoRef] = useState<boolean>(false);
  const [showEmoji, setShowEmoji] = useState<boolean>(true);

  const handleSelectCharacter = (charId: string) => {
    setSelectedCharId(charId);
    if (!charId) return;

    const char = characters.find((c) => c.id === charId);
    if (char) {
      setRefWavs(char.ref_wavs || []);
      setSpeakerEmbed(char.speaker_embed || '');
      setLoraAdapter(char.lora_adapter || '');
      setNoRef(false);
    }
  };

  // Segment Selection Handlers
  const handleToggleSelect = (id: string) => {
    setSelectedSegmentIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleSelectAll = () => {
    const doneIds = segments.filter((s) => s.outputPath).map((s) => s.id);
    setSelectedSegmentIds(new Set(doneIds));
  };

  const handleDeselectAll = () => {
    setSelectedSegmentIds(new Set());
  };

  // Continuous Sequential Playback
  const handlePlayAll = () => {
    const generatedSegs = segments.filter((s) => s.outputPath);
    if (generatedSegs.length === 0) {
      alert('再生可能な音声がありません。先に音声を生成してください。');
      return;
    }

    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }

    setIsPlayingAll(true);
    let currentIndex = 0;

    const playNext = () => {
      if (currentIndex >= generatedSegs.length) {
        setIsPlayingAll(false);
        setCurrentPlayingSegmentId(null);
        audioRef.current = null;
        return;
      }

      const currentSeg = generatedSegs[currentIndex];
      setCurrentPlayingSegmentId(currentSeg.id);

      // 自動スクロール
      const elem = document.getElementById(`tts-seg-${currentSeg.id}`);
      if (elem) {
        elem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }

      const url = `http://127.0.0.1:50021/api/file?path=${encodeURIComponent(currentSeg.outputPath!)}`;
      const audio = new Audio(url);
      audioRef.current = audio;

      audio.onended = () => {
        currentIndex++;
        playNext();
      };

      audio.onerror = (e) => {
        console.error('Playback error for segment:', currentSeg.id, e);
        currentIndex++;
        playNext();
      };

      audio.play().catch((err) => {
        console.warn('Play prevented or interrupted:', err);
        currentIndex++;
        playNext();
      });
    };

    playNext();
  };

  const handleStopAll = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    setIsPlayingAll(false);
    setCurrentPlayingSegmentId(null);
  };

  // Export Selected Segments Merged to Single WAV
  const handleExportMergedWav = async () => {
    const selectedPaths = segments
      .filter((s) => selectedSegmentIds.has(s.id) && s.outputPath)
      .map((s) => s.outputPath!);

    if (selectedPaths.length === 0) {
      alert('結合する音声が選択されていません。');
      return;
    }

    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const timestamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const defaultFileName = `irodori_merged_${timestamp}.wav`;

    const savePath = await saveFileDialog({
      title: '結合したWAVファイルの保存先を選択',
      defaultName: defaultFileName,
      filterName: 'WAV Audio File',
      extensions: ['wav'],
    });

    if (!savePath) return;

    setIsMerging(true);
    try {
      const res = await fetch('http://127.0.0.1:50021/api/merge_wavs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paths: selectedPaths,
          output_path: savePath,
          silence_ms: 150,
        }),
      });

      const data = await res.json();
      if (data.status === 'success') {
        alert(`選択した ${selectedPaths.length} 件の音声を結合・保存しました！\n保存先: ${data.output_path}`);
      } else {
        alert(`結合エラー: ${data.error || '不明なエラーが発生しました'}`);
      }
    } catch (err: any) {
      alert(`通信エラー: ${err.message || err}`);
    } finally {
      setIsMerging(false);
    }
  };

  // Segment Management
  const handleAddSegment = (initialText: string = '') => {
    const newSeg: TextSegment = {
      id: Math.random().toString(36).substring(2, 9),
      text: initialText,
      status: 'idle',
    };
    setSegments((prev) => [...prev, newSeg]);
    setActiveSegmentId(newSeg.id);
  };

  const handleRemoveSegment = (id: string) => {
    if (segments.length <= 1) return;
    setSegments((prev) => prev.filter((s) => s.id !== id));
    setSelectedSegmentIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const handleUpdateSegment = (id: string, text: string) => {
    setSegments((prev) =>
      prev.map((s) => (s.id === id ? { ...s, text } : s))
    );
  };

  const handleMoveSegmentUp = (index: number) => {
    if (index <= 0) return;
    setSegments((prev) => {
      const next = [...prev];
      const temp = next[index - 1];
      next[index - 1] = next[index];
      next[index] = temp;
      return next;
    });
  };

  const handleMoveSegmentDown = (index: number) => {
    if (index >= segments.length - 1) return;
    setSegments((prev) => {
      const next = [...prev];
      const temp = next[index + 1];
      next[index + 1] = next[index];
      next[index] = temp;
      return next;
    });
  };

  // Smart Split
  const handleAutoSplitSegment = (id: string) => {
    const target = segments.find((s) => s.id === id);
    if (!target || !target.text.trim()) return;

    const splitTexts = splitTextIntoSegments(target.text);
    if (splitTexts.length <= 1) return;

    const targetIdx = segments.findIndex((s) => s.id === id);
    const newSegs: TextSegment[] = splitTexts.map((txt) => ({
      id: Math.random().toString(36).substring(2, 9),
      text: txt,
      status: 'idle',
    }));

    setSegments((prev) => [
      ...prev.slice(0, targetIdx),
      ...newSegs,
      ...prev.slice(targetIdx + 1),
    ]);
  };

  const handlePasteOnSegment = (id: string, e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pastedText = e.clipboardData.getData('text');
    if (pastedText) {
      // 貼り付けられたテキストを感情表現を含む発話単位で自動分割
      const splitTexts = splitTextIntoSegments(pastedText);
      if (splitTexts.length > 1) {
        e.preventDefault();
        const targetIdx = segments.findIndex((s) => s.id === id);
        const newSegs: TextSegment[] = splitTexts.map((txt) => ({
          id: Math.random().toString(36).substring(2, 9),
          text: txt,
          status: 'idle',
        }));

        setSegments((prev) => [
          ...prev.slice(0, targetIdx),
          ...newSegs,
          ...prev.slice(targetIdx + 1),
        ]);
      }
    }
  };

  const handleInsertEmoji = (emoji: string) => {
    if (!activeSegmentId) return;
    setSegments((prev) =>
      prev.map((s) => (s.id === activeSegmentId ? { ...s, text: s.text + emoji } : s))
    );
  };

  // Reference Audio Handlers
  const handleAddRefWav = async () => {
    const paths = await openFileDialog({
      title: '参照音声ファイルを選択',
      filterName: 'Audio Files',
      extensions: ['wav', 'mp3', 'flac'],
      multiple: true,
    });
    if (paths.length > 0) {
      setRefWavs((prev) => [...prev, ...paths]);
      setNoRef(false);
    }
  };

  const handleSelectSpeakerEmbed = async () => {
    const paths = await openFileDialog({
      title: 'Speaker Embedding を選択',
      filterName: 'Speaker Embedding',
      extensions: ['safetensors', 'pt'],
      multiple: false,
    });
    if (paths.length > 0) {
      setSpeakerEmbed(paths[0]);
      setNoRef(false);
    }
  };

  const handleRefWavsDropped = (files: string[]) => {
    setRefWavs((prev) => [...prev, ...files]);
    setNoRef(false);
  };

  const handleSpeakerEmbedDropped = (files: string[]) => {
    if (files.length > 0) {
      setSpeakerEmbed(files[0]);
      setNoRef(false);
    }
  };

  const handleRemoveWav = (index: number) => {
    setRefWavs((prev) => prev.filter((_, i) => i !== index));
  };

  const handleMoveWavUp = (index: number) => {
    if (index <= 0) return;
    setRefWavs((prev) => {
      const next = [...prev];
      const temp = next[index - 1];
      next[index - 1] = next[index];
      next[index] = temp;
      return next;
    });
  };

  const handleMoveWavDown = (index: number) => {
    if (index >= refWavs.length - 1) return;
    setRefWavs((prev) => {
      const next = [...prev];
      const temp = next[index + 1];
      next[index + 1] = next[index];
      next[index] = temp;
      return next;
    });
  };

  // Single Segment Synthesis
  const handleSynthesizeSingle = async (segId: string) => {
    const seg = segments.find((s) => s.id === segId);
    if (!seg || !seg.text.trim()) return;

    setSegments((prev) =>
      prev.map((s) => (s.id === segId ? { ...s, status: 'generating' } : s))
    );

    const candidates = await onGenerate({
      text: seg.text,
      ref_wavs: refWavs.length > 0 ? refWavs : undefined,
      speaker_embed: speakerEmbed ? speakerEmbed : undefined,
      lora_adapter: loraAdapter ? loraAdapter : undefined,
      no_ref: noRef || (refWavs.length === 0 && !speakerEmbed),
    });

    if (candidates && candidates.length > 0) {
      setSegments((prev) =>
        prev.map((s) =>
          s.id === segId ? { ...s, status: 'done', outputPath: candidates[0].path } : s
        )
      );
      setSelectedSegmentIds((prev) => new Set([...prev, segId]));
    } else {
      setSegments((prev) =>
        prev.map((s) => (s.id === segId ? { ...s, status: 'error' } : s))
      );
    }
  };

  // Batch Synthesis All Segments
  const handleSynthesizeAll = async () => {
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (!seg.text.trim()) continue;
      await handleSynthesizeSingle(seg.id);
    }
  };

  return (
    <div className="glass-panel" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* キャラクター選択 Dropdown */}
      {characters.length > 0 && (
        <div style={{ background: 'var(--color-obsidian)', padding: '12px 16px', borderRadius: 'var(--radius-inputs)', border: '1px solid var(--color-graphite)' }}>
          <div className="input-label" style={{ color: 'var(--color-mist)', marginBottom: '6px' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Users size={14} style={{ color: 'var(--color-fog)' }} />
              話者キャラクターを選択
            </span>
          </div>
          <select
            className="styled-select"
            value={selectedCharId}
            onChange={(e) => handleSelectCharacter(e.target.value)}
          >
            <option value="">-- 手動指定 または キャラクターを選択 --</option>
            {characters.map((c) => (
              <option key={c.id} value={c.id}>
                [ID: {c.speaker_id ?? 0}] {c.name} {c.ref_wavs.length > 0 ? `(${c.ref_wavs.length} 音声)` : ''} {c.speaker_embed ? '[Embed]' : ''} {c.lora_adapter ? '[LoRA]' : ''}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* クイック音声調整バー (話速・話者類似度・ステップ数・シード等のインライン調整) */}
      <QuickSettingsBar
        params={params}
        setParams={setParams}
        showCaptionControl={false}
        onNavigateToSettings={onNavigateToSettings}
      />

      {/* Segments Header & Controls */}
      <div>
        <div className="input-label" style={{ marginBottom: '10px' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: 'var(--color-paper)', fontWeight: 510 }}>
            <Layers size={15} style={{ color: 'var(--color-fog)' }} />
            読み上げテキスト ({segments.length} 行)
          </span>
          <div style={{ display: 'flex', gap: '6px' }}>
            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: '12px', padding: '4px 10px' }}
              onClick={() => setShowEmoji(!showEmoji)}
            >
              {showEmoji ? '絵文字非表示' : '絵文字パレット'}
            </button>
            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: '12px', padding: '4px 10px' }}
              onClick={() => handleAddSegment('')}
            >
              <Plus size={13} />
              <span>追加</span>
            </button>
          </div>
        </div>

        {showEmoji && <EmojiPalette onInsertEmoji={handleInsertEmoji} />}

        {/* セグメントが2個以上ある時の操作ツールバー（選択、全再生、結合保存） */}
        {segments.length >= 2 && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '8px 12px',
              background: 'var(--color-obsidian)',
              border: '1px solid var(--color-graphite)',
              borderRadius: 'var(--radius-inputs)',
              marginTop: '10px',
              flexWrap: 'wrap',
              gap: '8px',
            }}
          >
            {/* 左側: 選択ステータス & 選択ボタン */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '11.5px', color: 'var(--color-fog)' }}>
                選択: <strong style={{ color: segments.filter((s) => selectedSegmentIds.has(s.id) && s.outputPath).length > 0 ? 'var(--color-acid-lime)' : 'var(--color-mist)' }}>{segments.filter((s) => selectedSegmentIds.has(s.id) && s.outputPath).length}</strong> / {segments.filter((s) => s.outputPath).length} 件 (生成済み)
              </span>
              <button
                type="button"
                className="btn-secondary"
                style={{ fontSize: '11px', padding: '3px 8px' }}
                onClick={handleSelectAll}
                disabled={segments.filter((s) => s.outputPath).length === 0}
                title="生成済みのセグメントをすべて選択"
              >
                <CheckSquare size={12} />
                <span>すべて選択</span>
              </button>
              <button
                type="button"
                className="btn-secondary"
                style={{ fontSize: '11px', padding: '3px 8px' }}
                onClick={handleDeselectAll}
                disabled={segments.filter((s) => selectedSegmentIds.has(s.id) && s.outputPath).length === 0}
                title="選択を解除"
              >
                <Square size={12} />
                <span>選択解除</span>
              </button>
            </div>

            {/* 右側: 順番に再生 & 1つのWAVとして保存 */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-secondary"
                style={{
                  fontSize: '11.5px',
                  padding: '4px 10px',
                  borderColor: isPlayingAll ? 'var(--color-acid-lime)' : 'var(--color-graphite)',
                  color: isPlayingAll ? 'var(--color-acid-lime)' : 'var(--color-mist)',
                }}
                onClick={isPlayingAll ? handleStopAll : handlePlayAll}
                disabled={segments.filter((s) => s.outputPath).length === 0}
                title={isPlayingAll ? '連続再生を停止' : '生成済みのセグメントを上から順番に再生'}
              >
                {isPlayingAll ? (
                  <>
                    <Square size={12} style={{ fill: 'currentColor' }} />
                    <span>再生を停止</span>
                  </>
                ) : (
                  <>
                    <Play size={12} style={{ fill: 'currentColor' }} />
                    <span>順番に再生 ({segments.filter((s) => s.outputPath).length} 件)</span>
                  </>
                )}
              </button>

              <button
                type="button"
                className="btn-primary"
                style={{
                  fontSize: '11.5px',
                  padding: '4px 12px',
                }}
                onClick={handleExportMergedWav}
                disabled={segments.filter((s) => selectedSegmentIds.has(s.id) && s.outputPath).length === 0 || isMerging}
                title="選択したセグメントの音声を結合して1つのWAVファイルとして保存"
              >
                <Download size={13} />
                <span>{isMerging ? '結合保存中...' : `1つのWAVとして保存 (${segments.filter((s) => selectedSegmentIds.has(s.id) && s.outputPath).length} 件)`}</span>
              </button>
            </div>
          </div>
        )}

        {/* Segment Cards List */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '10px' }}>
          {segments.map((seg, idx) => {
            const isCurrentPlaying = currentPlayingSegmentId === seg.id;
            const isSelected = selectedSegmentIds.has(seg.id);

            return (
              <div
                key={seg.id}
                id={`tts-seg-${seg.id}`}
                onClick={() => setActiveSegmentId(seg.id)}
                style={{
                  background: isCurrentPlaying
                    ? 'rgba(228, 242, 34, 0.05)'
                    : isSelected
                    ? 'rgba(255, 255, 255, 0.03)'
                    : activeSegmentId === seg.id
                    ? 'var(--color-obsidian)'
                    : 'rgba(255, 255, 255, 0.015)',
                  border: isCurrentPlaying
                    ? '1px solid var(--color-acid-lime)'
                    : isSelected
                    ? '1px solid var(--color-smoke)'
                    : activeSegmentId === seg.id
                    ? '1px solid var(--color-smoke)'
                    : '1px solid var(--color-graphite)',
                  boxShadow: isCurrentPlaying
                    ? '0 0 14px rgba(228, 242, 34, 0.25)'
                    : activeSegmentId === seg.id
                    ? 'var(--shadow-inset-border)'
                    : 'none',
                  borderRadius: 'var(--radius-inputs)',
                  padding: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  transition: 'all var(--transition-fast)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    {/* 選択チェックボックス (2個以上のとき表示) */}
                    {segments.length >= 2 && (
                      <label
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          cursor: seg.outputPath ? 'pointer' : 'not-allowed',
                          opacity: seg.outputPath ? 1 : 0.4,
                        }}
                        title={seg.outputPath ? '結合保存の対象に選択' : '未生成の行は選択できません'}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          disabled={!seg.outputPath}
                          onChange={() => handleToggleSelect(seg.id)}
                          style={{
                            width: '15px',
                            height: '15px',
                            accentColor: 'var(--color-acid-lime)',
                            cursor: seg.outputPath ? 'pointer' : 'not-allowed',
                          }}
                        />
                      </label>
                    )}

                    <span
                      style={{
                        fontWeight: 510,
                        fontSize: '12px',
                        color: isCurrentPlaying ? 'var(--color-acid-lime)' : activeSegmentId === seg.id ? 'var(--color-paper)' : 'var(--color-fog)',
                        fontFamily: 'var(--font-mono)',
                      }}
                    >
                      行 #{idx + 1}
                    </span>

                    {isCurrentPlaying && (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '2px 6px',
                          borderRadius: 'var(--radius-badges)',
                          background: 'rgba(228, 242, 34, 0.15)',
                          color: 'var(--color-acid-lime)',
                          fontSize: '10.5px',
                          fontWeight: 600,
                          animation: 'pulse 1.5s infinite',
                        }}
                      >
                        <Volume2 size={12} />
                        <span>再生中</span>
                      </span>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: '2px 8px', fontSize: '11px' }}
                    onClick={() => handleAutoSplitSegment(seg.id)}
                    title="句点や改行でこの行を分割"
                  >
                    <Scissors size={13} />
                    <span>文末で区切る</span>
                  </button>

                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: '2px 6px' }}
                    disabled={idx === 0}
                    onClick={() => handleMoveSegmentUp(idx)}
                  >
                    <ChevronUp size={13} />
                  </button>

                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: '2px 6px' }}
                    disabled={idx === segments.length - 1}
                    onClick={() => handleMoveSegmentDown(idx)}
                  >
                    <ChevronDown size={13} />
                  </button>

                  {segments.length > 1 && (
                    <button
                      type="button"
                      style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', padding: '2px' }}
                      onClick={() => handleRemoveSegment(seg.id)}
                      title="この行を削除"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>

              <textarea
                className="text-textarea"
                style={{ minHeight: '65px' }}
                value={seg.text}
                onChange={(e) => handleUpdateSegment(seg.id, e.target.value)}
                onPaste={(e) => handlePasteOnSegment(seg.id, e)}
                placeholder="読み上げさせたい文章を入力（句点や改行で自動で区切られます）..."
              />

              {/* Segment Result / Single Synthesize Action */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                {seg.outputPath ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--accent-emerald)' }}>
                    <CheckCircle2 size={15} />
                    <span>生成完了</span>
                    <audio controls src={`http://127.0.0.1:50021/api/file?path=${encodeURIComponent(seg.outputPath)}`} style={{ height: '28px', width: '220px', marginLeft: '10px' }} />
                  </div>
                ) : (
                  <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                    {seg.status === 'generating' ? '音声を生成中...' : '未生成'}
                  </span>
                )}

                <button
                  type="button"
                  className="btn-secondary"
                  style={{ fontSize: '12px', padding: '4px 12px' }}
                  disabled={isGenerating || !seg.text.trim()}
                  onClick={() => handleSynthesizeSingle(seg.id)}
                >
                  <Play size={13} />
                  <span>この行を生成</span>
                </button>
              </div>
            </div>
          );
        })}
        </div>
      </div>

      {/* 参照音声 (Voice Cloning) 設定 */}
      <div style={{ borderTop: '1px solid var(--color-graphite)', paddingTop: '16px' }}>
        <div className="input-label">
          <span style={{ color: 'var(--color-paper)', fontWeight: 510 }}>真似したい声（参照音声 / 声クローン）</span>
          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '12px', color: 'var(--color-fog)' }}>
            <input
              type="checkbox"
              checked={noRef}
              onChange={(e) => setNoRef(e.target.checked)}
            />
            参照音声なし（モデル標準の声）
          </label>
        </div>

        {!noRef && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '8px' }}>
            {/* DropZone for Reference Audio */}
            <div>
              <div style={{ fontSize: '12px', fontWeight: 510, color: 'var(--color-fog)', marginBottom: '4px' }}>
                ① 参照音声ファイル（WAV / MP3）- 複数指定で自然にブレンド
              </div>
              <DropZone
                onFilesDropped={handleRefWavsDropped}
                acceptLabel="真似したい音声ファイルをドラッグ＆ドロップ"
                acceptExtensions={['wav', 'mp3', 'flac', 'm4a', 'ogg']}
                multiple={true}
              >
                <button type="button" className="btn-secondary" onClick={handleAddRefWav}>
                  <Plus size={14} />
                  <span>音声ファイルを選択</span>
                </button>
              </DropZone>

              {refWavs.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '8px' }}>
                  {refWavs.map((wav, i) => (
                    <div
                      key={i}
                      style={{
                        fontSize: '12px',
                        background: 'var(--color-obsidian)',
                        border: '1px solid var(--color-graphite)',
                        padding: '6px 12px',
                        borderRadius: 'var(--radius-buttons)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', overflow: 'hidden' }}>
                        <FileAudio size={14} style={{ color: 'var(--color-acid-lime)', flexShrink: 0 }} />
                        <span style={{ color: 'var(--color-mist)', fontFamily: 'var(--font-mono)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {wav}
                        </span>
                      </div>
                      
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ padding: '2px 6px' }}
                          disabled={i === 0}
                          onClick={() => handleMoveWavUp(i)}
                        >
                          <ChevronUp size={12} />
                        </button>
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ padding: '2px 6px' }}
                          disabled={i === refWavs.length - 1}
                          onClick={() => handleMoveWavDown(i)}
                        >
                          <ChevronDown size={12} />
                        </button>
                        <button
                          type="button"
                          style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', padding: '2px' }}
                          onClick={() => handleRemoveWav(i)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* DropZone for Speaker Embedding */}
            <div>
              <div style={{ fontSize: '12px', fontWeight: 510, color: 'var(--color-fog)', marginBottom: '4px' }}>
                ② 学習済み話者ファイル（.safetensors / 任意）
              </div>
              <DropZone
                onFilesDropped={handleSpeakerEmbedDropped}
                acceptLabel="学習済み話者ファイルをドラッグ＆ドロップ"
                acceptExtensions={['safetensors', 'pt']}
                multiple={false}
              >
                <button type="button" className="btn-secondary" onClick={handleSelectSpeakerEmbed}>
                  <UserCheck size={14} />
                  <span>話者ファイルを選択 (.safetensors)</span>
                </button>
              </DropZone>

              {speakerEmbed && (
                <div style={{ fontSize: '12px', background: 'var(--color-obsidian)', border: '1px solid var(--color-graphite)', padding: '6px 12px', borderRadius: 'var(--radius-buttons)', marginTop: '6px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: 'var(--color-mist)', fontFamily: 'var(--font-mono)' }}>Embedding: {speakerEmbed}</span>
                  <button
                    type="button"
                    style={{ background: 'none', border: 'none', color: 'var(--color-coral-red)', cursor: 'pointer', fontWeight: 510 }}
                    onClick={() => setSpeakerEmbed('')}
                  >
                    削除
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Global Actions (Acid Lime CTA) */}
      <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
        <button
          type="button"
          className="btn-primary"
          style={{ flex: 1, padding: '12px 20px', fontSize: '14px' }}
          disabled={isGenerating}
          onClick={handleSynthesizeAll}
        >
          <Play size={16} />
          <span>{isGenerating ? '全行を順次生成中...' : '⚡ すべての行を一括生成'}</span>
        </button>
      </div>
    </div>
  );
};
