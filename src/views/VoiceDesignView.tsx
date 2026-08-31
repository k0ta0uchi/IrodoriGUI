import React, { useState } from 'react';
import { Sparkles, Plus, Trash2, FileAudio, Users, ChevronUp, ChevronDown, Scissors, Layers, CheckCircle2, Play } from 'lucide-react';
import { DropZone } from '../components/DropZone';
import { CandidateAudio, Character, GenerationParams, TextSegment } from '../types';
import { openFileDialog } from '../utils/dialog';
import { splitTextIntoSegments } from '../utils/textSplitter';

interface VoiceDesignViewProps {
  onGenerate: (params: Partial<GenerationParams>) => Promise<CandidateAudio[]>;
  isGenerating: boolean;
  characters: Character[];
}

export const VoiceDesignView: React.FC<VoiceDesignViewProps> = ({ onGenerate, isGenerating, characters }) => {
  const [selectedCharId, setSelectedCharId] = useState<string>('');
  
  const [segments, setSegments] = useState<TextSegment[]>([
    {
      id: 'vd_seg_1',
      text: 'どうしてもっと早く教えてくれなかったの？私、ずっと待ってたのに。',
      status: 'idle',
    },
  ]);
  const [caption, setCaption] = useState('深く傷つき、今にも泣き出しそうな様子。声が震えており、悲痛なトーンで弱々しく話す。');
  const [refWavs, setRefWavs] = useState<string[]>([]);
  const [loraAdapter, setLoraAdapter] = useState<string>('');

  const handleSelectCharacter = (charId: string) => {
    setSelectedCharId(charId);
    if (!charId) return;

    const char = characters.find((c) => c.id === charId);
    if (char) {
      setRefWavs(char.ref_wavs || []);
      setLoraAdapter(char.lora_adapter || '');
      if (char.caption) {
        setCaption(char.caption);
      }
    }
  };

  const handleAddSegment = (initialText: string = '') => {
    const newSeg: TextSegment = {
      id: Math.random().toString(36).substring(2, 9),
      text: initialText,
      status: 'idle',
    };
    setSegments((prev) => [...prev, newSeg]);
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

  const handleAddRefWav = async () => {
    const paths = await openFileDialog({
      title: '参照音声ファイルを選択',
      filterName: 'Audio Files',
      extensions: ['wav', 'mp3', 'flac'],
      multiple: true,
    });
    if (paths.length > 0) {
      setRefWavs((prev) => [...prev, ...paths]);
    }
  };

  const handleRefWavsDropped = (files: string[]) => {
    setRefWavs((prev) => [...prev, ...files]);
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

  const handleSynthesizeSingle = async (segId: string) => {
    const seg = segments.find((s) => s.id === segId);
    if (!seg || !seg.text.trim() || !caption.trim()) return;

    setSegments((prev) =>
      prev.map((s) => (s.id === segId ? { ...s, status: 'generating' } : s))
    );

    const candidates = await onGenerate({
      text: seg.text,
      caption,
      ref_wavs: refWavs.length > 0 ? refWavs : undefined,
      lora_adapter: loraAdapter ? loraAdapter : undefined,
      no_ref: refWavs.length === 0,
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

  const handleSynthesizeAll = async () => {
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (!seg.text.trim()) continue;
      await handleSynthesizeSingle(seg.id);
    }
  };

  return (
    <div className="glass-panel" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* キャラクター選択 Dropdown */}
      {characters.length > 0 && (
        <div style={{ background: 'rgba(139, 92, 246, 0.1)', padding: '12px 16px', borderRadius: 'var(--radius-md)', border: '1px solid rgba(139, 92, 246, 0.3)' }}>
          <div className="input-label" style={{ color: 'var(--accent-purple)', marginBottom: '6px' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Users size={16} />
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
                [ID: {c.speaker_id ?? 0}] {c.name} {c.caption ? '[Caption]' : ''} {c.ref_wavs.length > 0 ? `(${c.ref_wavs.length} WAV)` : ''}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Segments Header & Controls */}
      <div>
        <div className="input-label" style={{ marginBottom: '12px' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '15px' }}>
            <Layers size={18} color="var(--accent-purple)" />
            VoiceDesign セグメントリスト ({segments.length} 件)
          </span>
          <button
            type="button"
            className="btn-secondary"
            style={{ fontSize: '12px', padding: '6px 12px' }}
            onClick={() => handleAddSegment('')}
          >
            <Plus size={14} />
            <span>セグメント追加</span>
          </button>
        </div>

        {/* Segment Cards List */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {segments.map((seg, idx) => (
            <div
              key={seg.id}
              style={{
                background: 'rgba(10, 12, 18, 0.5)',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--radius-md)',
                padding: '14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 700, fontSize: '13px', color: 'var(--accent-purple)' }}>
                  セグメント #{idx + 1}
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
                placeholder="読み上げる文章を入力してください..."
              />

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                {seg.outputPath ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--accent-emerald)' }}>
                    <CheckCircle2 size={15} />
                    <span>生成完了</span>
                    <audio controls src={`http://127.0.0.1:50021/api/file?path=${encodeURIComponent(seg.outputPath)}`} style={{ height: '28px', width: '220px', marginLeft: '10px' }} />
                  </div>
                ) : (
                  <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                    {seg.status === 'generating' ? 'VoiceDesign 処理中...' : '未生成'}
                  </span>
                )}

                <button
                  type="button"
                  className="btn-secondary"
                  style={{ fontSize: '12px', padding: '4px 12px' }}
                  disabled={isGenerating || !seg.text.trim() || !caption.trim()}
                  onClick={() => handleSynthesizeSingle(seg.id)}
                >
                  <Sparkles size={13} />
                  <span>このセグメントをVoiceDesign合成</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div>
        <div className="input-label">VoiceDesign キャプション (声質・話し方・トーンの指示文書)</div>
        <textarea
          className="text-textarea"
          style={{ minHeight: '80px' }}
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          placeholder="例: 落ち着いた明るい女性の声で、親しみやすくゆっくり読み上げてください。"
        />
      </div>

      <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '16px' }}>
        <div className="input-label">スタイル制御用 参照音声 (オプション) - 上から順に結合</div>
        <DropZone
          onFilesDropped={handleRefWavsDropped}
          acceptLabel="参照音声ファイルをドラッグ＆ドロップ"
          acceptExtensions={['wav', 'mp3', 'flac', 'm4a', 'ogg']}
          multiple={true}
        >
          <button type="button" className="btn-secondary" onClick={handleAddRefWav}>
            <Plus size={15} />
            <span>ファイルブラウザから選択</span>
          </button>
        </DropZone>

        {refWavs.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '10px' }}>
            {refWavs.map((wav, i) => (
              <div
                key={i}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  background: 'rgba(10, 12, 18, 0.6)', padding: '8px 12px', borderRadius: '6px', fontSize: '12px',
                  border: '1px solid var(--border-color)'
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '8px', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  <span style={{ fontWeight: 700, color: 'var(--accent-purple)', minWidth: '24px' }}>#{i + 1}</span>
                  <FileAudio size={14} color="#a78bfa" />
                  <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{wav}</span>
                </span>
                
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: '2px 6px' }}
                    disabled={i === 0}
                    onClick={() => handleMoveWavUp(i)}
                  >
                    <ChevronUp size={14} />
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: '2px 6px' }}
                    disabled={i === refWavs.length - 1}
                    onClick={() => handleMoveWavDown(i)}
                  >
                    <ChevronDown size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveWav(i)}
                    style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', marginLeft: '4px' }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <button
        type="button"
        className="btn-primary"
        disabled={isGenerating}
        onClick={handleSynthesizeAll}
      >
        <Sparkles size={18} />
        <span>{isGenerating ? 'VoiceDesign 全セグメント順次合成中...' : '全セグメントを一括VoiceDesign合成'}</span>
      </button>
    </div>
  );
};
