import React, { useState } from 'react';
import { Play, Plus, Trash2, FileAudio, UserCheck, Users, ChevronUp, ChevronDown, Scissors, Layers, CheckCircle2 } from 'lucide-react';
import { EmojiPalette } from '../components/EmojiPalette';
import { DropZone } from '../components/DropZone';
import { AudioPlayer } from '../components/AudioPlayer';
import { CandidateAudio, Character, GenerationParams, TextSegment } from '../types';
import { openFileDialog } from '../utils/dialog';
import { splitTextIntoSegments } from '../utils/textSplitter';

interface TTSViewProps {
  onGenerate: (params: Partial<GenerationParams>) => Promise<CandidateAudio[]>;
  isGenerating: boolean;
  characters: Character[];
}

export const TTSView: React.FC<TTSViewProps> = ({ onGenerate, isGenerating, characters }) => {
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
    if (pastedText && pastedText.length > 50 && (pastedText.includes('。') || pastedText.includes('\n'))) {
      // Auto split on paste if long text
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
              登録キャラクターから適用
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
                [ID: {c.speaker_id ?? 0}] {c.name} {c.ref_wavs.length > 0 ? `(${c.ref_wavs.length} WAV)` : ''} {c.speaker_embed ? '[Embed]' : ''} {c.lora_adapter ? '[LoRA]' : ''}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Segments Header & Controls */}
      <div>
        <div className="input-label" style={{ marginBottom: '10px' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: 'var(--color-paper)', fontWeight: 510 }}>
            <Layers size={15} style={{ color: 'var(--color-fog)' }} />
            テキスト セグメントリスト ({segments.length} 件)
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

        {/* Segment Cards List */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '10px' }}>
          {segments.map((seg, idx) => (
            <div
              key={seg.id}
              onClick={() => setActiveSegmentId(seg.id)}
              style={{
                background: activeSegmentId === seg.id ? 'var(--color-obsidian)' : 'rgba(255, 255, 255, 0.015)',
                border: activeSegmentId === seg.id ? '1px solid var(--color-smoke)' : '1px solid var(--color-graphite)',
                boxShadow: activeSegmentId === seg.id ? 'var(--shadow-inset-border)' : 'none',
                borderRadius: 'var(--radius-inputs)',
                padding: '12px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                transition: 'all var(--transition-fast)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 510, fontSize: '12px', color: activeSegmentId === seg.id ? 'var(--color-paper)' : 'var(--color-fog)', fontFamily: 'var(--font-mono)' }}>
                  SEG #{idx + 1}
                </span>

                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: '2px 8px', fontSize: '11px' }}
                    onClick={() => handleAutoSplitSegment(seg.id)}
                    title="句点や改行でこのセグメントを分割"
                  >
                    <Scissors size={13} />
                    <span>自動分割</span>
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
                      title="セグメント削除"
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
                placeholder="文章を入力 (句点や改行で自動分割されます)..."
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
                    {seg.status === 'generating' ? '合成処理中...' : '未生成'}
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
                  <span>このセグメントを合成</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 参照音声 (Voice Cloning) 設定 */}
      <div style={{ borderTop: '1px solid var(--color-graphite)', paddingTop: '16px' }}>
        <div className="input-label">
          <span style={{ color: 'var(--color-paper)', fontWeight: 510 }}>参照音声 (Voice Cloning / Speaker Embedding)</span>
          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '12px', color: 'var(--color-fog)' }}>
            <input
              type="checkbox"
              checked={noRef}
              onChange={(e) => setNoRef(e.target.checked)}
            />
            参照音声なし (ベースモデル声)
          </label>
        </div>

        {!noRef && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '8px' }}>
            {/* DropZone for Reference Audio */}
            <div>
              <div style={{ fontSize: '12px', fontWeight: 510, color: 'var(--color-fog)', marginBottom: '4px' }}>
                ① 参照音声ファイル (.wav, .mp3, .flac) - 順次結合 (Concat) されます
              </div>
              <DropZone
                onFilesDropped={handleRefWavsDropped}
                acceptLabel="参照音声ファイルをドラッグ＆ドロップ"
                acceptExtensions={['wav', 'mp3', 'flac', 'm4a', 'ogg']}
                multiple={true}
              >
                <button type="button" className="btn-secondary" onClick={handleAddRefWav}>
                  <Plus size={14} />
                  <span>参照ファイルを選択</span>
                </button>
              </DropZone>

              {refWavs.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '8px' }}>
                  {refWavs.map((wav, i) => (
                    <div
                      key={i}
                      style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                        background: 'var(--color-obsidian)', padding: '6px 10px', borderRadius: 'var(--radius-buttons)', fontSize: '12px',
                        border: '1px solid var(--color-graphite)'
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: '8px', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        <span style={{ fontWeight: 510, color: 'var(--color-fog)', minWidth: '20px', fontFamily: 'var(--font-mono)' }}>#{i + 1}</span>
                        <FileAudio size={13} style={{ color: 'var(--color-mist)' }} />
                        <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--color-mist)' }}>{wav}</span>
                      </span>
                      
                      <div style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ padding: '2px 5px' }}
                          disabled={i === 0}
                          onClick={() => handleMoveWavUp(i)}
                        >
                          <ChevronUp size={12} />
                        </button>
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ padding: '2px 5px' }}
                          disabled={i === refWavs.length - 1}
                          onClick={() => handleMoveWavDown(i)}
                        >
                          <ChevronDown size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveWav(i)}
                          style={{ background: 'none', border: 'none', color: 'var(--color-coral-red)', cursor: 'pointer', marginLeft: '4px' }}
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
                ② Speaker Embedding (.safetensors, .pt)
              </div>
              <DropZone
                onFilesDropped={handleSpeakerEmbedDropped}
                acceptLabel="Speaker Embedding ファイルをドラッグ＆ドロップ"
                acceptExtensions={['safetensors', 'pt']}
                multiple={false}
              >
                <button type="button" className="btn-secondary" onClick={handleSelectSpeakerEmbed}>
                  <UserCheck size={14} />
                  <span>Embedding ファイルを選択</span>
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
          <span>{isGenerating ? '全セグメント順次合成中...' : '全セグメントを一括合成'}</span>
        </button>
      </div>
    </div>
  );
};
