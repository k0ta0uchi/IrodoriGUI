import React, { useState, useMemo } from 'react';
import {
  Trash2,
  Music,
  Search,
  Star,
  Download,
  Layers,
  Settings,
  Scissors,
  Volume2,
  FolderOpen,
  UserPlus,
  Sparkles,
  CheckSquare,
  Square,
  Shuffle,
  ChevronDown,
  ChevronUp,
  Check,
  Filter,
  X,
  Plus,
  Copy,
  Users,
  FileText,
  ArrowUpDown,
} from 'lucide-react';
import { GenerationRecord, Character } from '../types';
import { invoke } from '@tauri-apps/api/core';
import { getApiUrl, getFileUrl } from '../utils/backendUrl';
import { save } from '@tauri-apps/plugin-dialog';
import { openFileDialog, saveFileDialog } from '../utils/dialog';
import { WaveformPlayer } from '../components/WaveformPlayer';
import { ABCompareModal } from '../components/ABCompareModal';
import { AudioTrimModal } from '../components/AudioTrimModal';
import { filterHistoryRecords } from '../utils/historyFilters';
import {
  calculateHistoryStats,
  filterUnfavoritedRecords,
  generateHistorySummaryText,
} from '../utils/historyStats';
import {
  sortHistoryRecords,
  HistorySortOption,
  HISTORY_SORT_OPTIONS,
} from '../utils/historySort';

interface HistoryViewProps {
  history: GenerationRecord[];
  setHistory?: React.Dispatch<React.SetStateAction<GenerationRecord[]>>;
  onDelete: (id: string) => void;
  onClear: () => void;
  onRestore?: (record: GenerationRecord) => void;
  onAppendToScript?: (record: GenerationRecord) => void;
  onAppendMultipleToScript?: (records: GenerationRecord[]) => void;
  characters?: Character[];
  setCharacters?: React.Dispatch<React.SetStateAction<Character[]>>;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  history,
  setHistory,
  onDelete,
  onClear,
  onRestore,
  onAppendToScript,
  onAppendMultipleToScript,
  characters = [],
  setCharacters,
}) => {
  // Filters & View Modes
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [speakerFilter, setSpeakerFilter] = useState<string>('');
  const [activeFilter, setActiveFilter] = useState<'all' | 'favorite' | 'tts' | 'voicedesign'>('all');
  const [viewMode, setViewMode] = useState<'flat' | 'stacked'>('flat');
  const [sortOption, setSortOption] = useState<HistorySortOption>('newest');

  // Multi-selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Modals & Panels
  const [abComparePair, setAbComparePair] = useState<[GenerationRecord, GenerationRecord] | null>(null);
  const [trimModalRecord, setTrimModalRecord] = useState<GenerationRecord | null>(null);
  const [showMergeModal, setShowMergeModal] = useState<boolean>(false);
  const [silenceMs, setSilenceMs] = useState<number>(200);
  const [isMerging, setIsMerging] = useState<boolean>(false);
  const [showAddCharModal, setShowAddCharModal] = useState<GenerationRecord | null>(null);
  const [selectedCharId, setSelectedCharId] = useState<string>('');
  const [newCharName, setNewCharName] = useState<string>('');
  const [processingId, setProcessingId] = useState<string | null>(null);

  // Calculate history stats
  const historyStats = useMemo(() => calculateHistoryStats(history), [history]);

  // Toggle selection
  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAll = (targetRecords: GenerationRecord[]) => {
    setSelectedIds(new Set(targetRecords.map((r) => r.id)));
  };

  const deselectAll = () => {
    setSelectedIds(new Set());
  };

  // Toggle Favorite
  const handleToggleFavorite = async (record: GenerationRecord) => {
    const newFav = !record.is_favorite;
    if (setHistory) {
      setHistory((prev) =>
        prev.map((r) => (r.id === record.id ? { ...r, is_favorite: newFav } : r))
      );
    }
    try {
      await invoke('toggle_generation_favorite', { id: record.id });
    } catch (e) {
      console.error('Failed to toggle favorite in database:', e);
    }
  };

  // Save single file
  const handleSaveSingle = async (record: GenerationRecord) => {
    try {
      const safeText = record.text.substring(0, 15).replace(/[\\/:*?"<>|]/g, '_');
      const defaultName = `irodori_${record.mode}_${safeText || record.id}.wav`;
      const targetPath = await saveFileDialog({
        title: '音声ファイルを保存',
        defaultName,
        filterName: 'WAV Audio',
        extensions: ['wav'],
      });
      if (targetPath) {
        await invoke('copy_audio_file', {
          source: record.path,
          destination: targetPath,
        });
        alert('ファイルを保存しました:\n' + targetPath);
      }
    } catch (err) {
      alert('保存エラー: ' + err);
    }
  };

  // Batch Export selected files
  const handleBatchExport = async () => {
    const selectedRecords = history.filter((r) => selectedIds.has(r.id));
    if (selectedRecords.length === 0) return;

    try {
      const paths = await openFileDialog({
        title: '出力先フォルダを選択してください',
        directory: true,
        multiple: false,
      });
      if (paths.length === 0) return;
      const destinationDir = paths[0];

      const files = selectedRecords.map((rec, idx) => {
        const safeText = rec.text.substring(0, 20).replace(/[\\/:*?"<>|]/g, '_').trim();
        const seq = String(idx + 1).padStart(3, '0');
        return {
          source_path: rec.path,
          file_name: `${seq}_${safeText || rec.id}.wav`,
        };
      });

      const copiedCount = await invoke<number>('batch_copy_files', {
        files,
        destination_dir: destinationDir,
      });

      const missing = selectedRecords.length - copiedCount;
      alert(
        `選択した ${copiedCount} 件の音声をフォルダに書き出しました！\n保存先: ${destinationDir}` +
          (missing > 0 ? `\n※ 元の音声ファイルが見つからなかった ${missing} 件は書き出せませんでした。` : '')
      );
      deselectAll();
    } catch (err) {
      alert('一括エクスポートエラー: ' + err);
    }
  };

  // Merge selected files into one WAV
  const handleMergeSelected = async () => {
    const selectedRecords = history.filter((r) => selectedIds.has(r.id));
    if (selectedRecords.length < 2) {
      alert('2件以上の音声を選択してください。');
      return;
    }

    const defaultName = `irodori_merged_${new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 14)}.wav`;
    const targetPath = await saveFileDialog({
      title: '結合WAVファイルの保存先を選択',
      defaultName,
      filterName: 'WAV Audio File',
      extensions: ['wav'],
    });

    if (!targetPath) return;

    setIsMerging(true);
    try {
      const res = await fetch(getApiUrl('/api/merge_wavs'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paths: selectedRecords.map((r) => r.path),
          output_path: targetPath,
          silence_ms: silenceMs,
        }),
      });

      const data = await res.json();
      if (data.status === 'success') {
        alert(`選択した ${selectedRecords.length} 件の音声を結合・保存しました！\n保存先: ${data.output_path}`);
        setShowMergeModal(false);
        deselectAll();
      } else {
        alert(`結合エラー: ${data.error || '不明なエラー'}`);
      }
    } catch (err: any) {
      alert(`通信エラー: ${err.message || err}`);
    } finally {
      setIsMerging(false);
    }
  };

  // Cleanup unfavorited records
  const handleCleanupUnfavorited = () => {
    const unfavorited = filterUnfavoritedRecords(history);
    if (unfavorited.length === 0) {
      alert('削除対象の未お気に入り履歴はありません。');
      return;
    }
    const keepCount = history.length - unfavorited.length;
    if (window.confirm(`⭐ お気に入り ${keepCount} 件を残し、それ以外の ${unfavorited.length} 件のテイクを削除しますか？\n（この操作は取り消せません）`)) {
      if (setHistory) {
        setHistory((prev) => prev.filter((r) => r.is_favorite));
      }
      setSelectedIds(new Set());
      alert(`${unfavorited.length} 件の未お気に入り履歴をクリーンアップしました。`);
    }
  };

  // Copy history list text to clipboard
  const handleCopyHistoryList = () => {
    const targetRecords = selectedIds.size > 0
      ? history.filter((r) => selectedIds.has(r.id))
      : filteredRecords;
    const summary = generateHistorySummaryText(targetRecords, characters);
    if (!summary) {
      alert('コピーする履歴がありません。');
      return;
    }
    navigator.clipboard.writeText(summary);
    alert(`${targetRecords.length} 件の履歴テキストをクリップボードにコピーしました！`);
  };

  // Show in Explorer
  const handleShowInFolder = async (path: string) => {
    try {
      await invoke('show_in_folder', { path });
    } catch (err) {
      alert('エクスプローラーを開けませんでした: ' + err);
    }
  };

  // Auto-Trim Silence
  const handleAutoTrimSilence = async (record: GenerationRecord) => {
    setProcessingId(record.id);
    try {
      const res = await fetch(getApiUrl('/api/trim_wav'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: record.path,
          auto_trim_silence: true,
          threshold_db: -42.0,
          fade_ms: 15,
        }),
      });
      const data = await res.json();
      if (data.status === 'success' && data.output_path) {
        const newRecord: GenerationRecord = {
          id: Math.random().toString(36).substring(2, 9),
          timestamp: new Date().toISOString(),
          text: record.text + ' [無音カット]',
          caption: record.caption,
          mode: record.mode,
          path: data.output_path,
          params_json: record.params_json,
          is_favorite: record.is_favorite,
        };
        await invoke('save_generations', { records: [newRecord] });
        if (setHistory) {
          setHistory((prev) => [newRecord, ...prev]);
        }
        alert('前後の無音をカットした新テイクを作成しました！');
      } else {
        alert('無音カットエラー: ' + (data.error || '不明なエラー'));
      }
    } catch (err: any) {
      alert('通信エラー: ' + (err.message || err));
    } finally {
      setProcessingId(null);
    }
  };

  // Volume Normalize
  const handleNormalize = async (record: GenerationRecord) => {
    setProcessingId(record.id);
    try {
      const res = await fetch(getApiUrl('/api/normalize_wav'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: record.path,
          target_db: -0.5,
        }),
      });
      const data = await res.json();
      if (data.status === 'success' && data.output_path) {
        const newRecord: GenerationRecord = {
          id: Math.random().toString(36).substring(2, 9),
          timestamp: new Date().toISOString(),
          text: record.text + ' [ノーマライズ]',
          caption: record.caption,
          mode: record.mode,
          path: data.output_path,
          params_json: record.params_json,
          is_favorite: record.is_favorite,
        };
        await invoke('save_generations', { records: [newRecord] });
        if (setHistory) {
          setHistory((prev) => [newRecord, ...prev]);
        }
        alert('音量を -0.5dB にノーマライズした新テイクを作成しました！');
      } else {
        alert('ノーマライズエラー: ' + (data.error || '不明なエラー'));
      }
    } catch (err: any) {
      alert('通信エラー: ' + (err.message || err));
    } finally {
      setProcessingId(null);
    }
  };

  // Add to Character Reference WAV or create new Character
  const handleAddToReference = () => {
    if (!showAddCharModal || !setCharacters) return;

    if (selectedCharId === '__new__') {
      if (!newCharName.trim()) {
        alert('新規キャラクターの名前を入力してください。');
        return;
      }
      const newChar: Character = {
        id: Math.random().toString(36).substring(2, 9),
        speaker_id: characters.length > 0 ? Math.max(...characters.map((c) => c.speaker_id)) + 1 : 0,
        speaker_uuid: Math.random().toString(36).substring(2, 12),
        name: newCharName.trim(),
        ref_wavs: [showAddCharModal.path],
        caption: showAddCharModal.caption || '',
      };
      setCharacters((prev) => [...prev, newChar]);
      alert(`新規キャラクター「${newChar.name}」を作成し、参照音声として登録しました！`);
    } else {
      const char = characters.find((c) => c.id === selectedCharId);
      if (!char) {
        alert('キャラクターを選択してください。');
        return;
      }
      setCharacters((prev) =>
        prev.map((c) =>
          c.id === selectedCharId
            ? { ...c, ref_wavs: [...c.ref_wavs, showAddCharModal.path] }
            : c
        )
      );
      alert(`キャラクター「${char.name}」の参照音声に追加しました！`);
    }

    setShowAddCharModal(null);
    setSelectedCharId('');
    setNewCharName('');
  };

  // Launch A/B Compare for 2 selected records
  const handleLaunchABCompare = () => {
    const selectedRecords = history.filter((r) => selectedIds.has(r.id));
    if (selectedRecords.length !== 2) {
      alert('A/B 比較を行うには、リストからちょうど 2 件の音声を選択してください。');
      return;
    }
    setAbComparePair([selectedRecords[0], selectedRecords[1]]);
  };

  // Filter & Search Logic
  const filteredRecords = useMemo(() => {
    let result = filterHistoryRecords(history, searchQuery, speakerFilter, activeFilter === 'favorite');
    if (activeFilter === 'tts') {
      result = result.filter((r) => r.mode === 'tts');
    } else if (activeFilter === 'voicedesign') {
      result = result.filter((r) => r.mode === 'voicedesign');
    }
    return sortHistoryRecords(result, sortOption);
  }, [history, searchQuery, speakerFilter, activeFilter, sortOption]);

  // Grouped takes by text for Stacked View
  const groupedTakes = useMemo(() => {
    const groups: { [key: string]: GenerationRecord[] } = {};
    for (const rec of filteredRecords) {
      const key = rec.text.trim();
      if (!groups[key]) groups[key] = [];
      groups[key].push(rec);
    }
    return Object.entries(groups).map(([text, records]) => ({
      text,
      records,
      latestTimestamp: records[0].timestamp,
    }));
  }, [filteredRecords]);

  if (history.length === 0) {
    return (
      <div className="glass-panel" style={{ textAlign: 'center', padding: '48px 24px', color: 'var(--color-ash)' }}>
        <Music size={36} style={{ opacity: 0.35, marginBottom: '12px', color: 'var(--accent-purple)' }} />
        <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--color-paper)', marginBottom: '4px' }}>
          生成された音声履歴がまだありません
        </div>
        <div style={{ fontSize: '12.5px', color: 'var(--color-mist)' }}>
          「音声合成 (TTS)」または「Voice Design」で音声を生成すると、ここに自動でストックされます。
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Upper Control Bar: Search, Filters & View Mode */}
      <div
        className="glass-panel"
        style={{
          padding: '14px 18px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          background: 'var(--color-obsidian)',
          border: '1px solid var(--color-graphite)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          {/* Search Box */}
          <div style={{ position: 'relative', flex: 1, minWidth: '240px' }}>
            <Search
              size={14}
              style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-fog)' }}
            />
            <input
              type="text"
              className="styled-input"
              placeholder="セリフ、プロンプト、IDで検索..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ paddingLeft: '34px', fontSize: '12.5px', height: '34px', width: '100%' }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                style={{
                  position: 'absolute',
                  right: '8px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--color-mist)',
                  cursor: 'pointer',
                  padding: '4px',
                }}
              >
                <X size={13} />
              </button>
            )}
          </div>

          {/* Speaker Filter Dropdown */}
          {characters.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <select
                className="styled-select"
                value={speakerFilter}
                onChange={(e) => setSpeakerFilter(e.target.value)}
                style={{ fontSize: '12px', height: '34px', padding: '0 10px', minWidth: '130px' }}
                title="特定の話者キャラクターのテイクのみに絞り込み"
              >
                <option value="">全話者</option>
                {characters.map((c) => (
                  <option key={c.id} value={String(c.speaker_id)}>
                    {c.name} (ID: {c.speaker_id})
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            className="btn-secondary"
            style={{
              fontSize: '11.5px',
              padding: '5px 10px',
              borderColor: activeFilter === 'favorite' ? '#f59e0b' : 'var(--color-graphite)',
              background: activeFilter === 'favorite' ? 'rgba(245, 158, 11, 0.15)' : 'transparent',
              color: activeFilter === 'favorite' ? '#f59e0b' : 'var(--color-mist)',
            }}
            onClick={() => setActiveFilter(activeFilter === 'favorite' ? 'all' : 'favorite')}
            title="お気に入りのみ表示 / すべて表示を切り替え"
          >
            <Star size={12} style={{ fill: activeFilter === 'favorite' ? 'currentColor' : 'none' }} />
            <span>お気に入り ({history.filter((h) => h.is_favorite).length})</span>
          </button>

          {/* Sort Order Selector */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
            <ArrowUpDown size={12} style={{ color: 'var(--color-fog)' }} />
            <select
              className="styled-select"
              value={sortOption}
              onChange={(e) => setSortOption(e.target.value as HistorySortOption)}
              style={{ fontSize: '11.5px', height: '32px', padding: '0 8px', minWidth: '125px' }}
              title="生成履歴の並び替え順序を変更"
            >
              {HISTORY_SORT_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* View Mode Toggle: Flat / Stacked */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <div style={{ display: 'flex', background: 'var(--color-surface)', borderRadius: 'var(--radius-inputs)', padding: '2px', border: '1px solid var(--color-graphite)' }}>
              <button
                type="button"
                onClick={() => setViewMode('flat')}
                style={{
                  padding: '4px 10px',
                  fontSize: '11.5px',
                  fontWeight: 500,
                  borderRadius: '4px',
                  border: 'none',
                  background: viewMode === 'flat' ? 'var(--accent-purple)' : 'transparent',
                  color: viewMode === 'flat' ? '#ffffff' : 'var(--color-mist)',
                  cursor: 'pointer',
                }}
              >
                リスト表示
              </button>
              <button
                type="button"
                onClick={() => setViewMode('stacked')}
                style={{
                  padding: '4px 10px',
                  fontSize: '11.5px',
                  fontWeight: 500,
                  borderRadius: '4px',
                  border: 'none',
                  background: viewMode === 'stacked' ? 'var(--accent-purple)' : 'transparent',
                  color: viewMode === 'stacked' ? '#ffffff' : 'var(--color-mist)',
                  cursor: 'pointer',
                }}
              >
                テイク束表示
              </button>
            </div>

            {/* 未お気に入りを一括クリーンアップ */}
            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: '11.5px', padding: '5px 10px', color: '#f59e0b', borderColor: 'rgba(245, 158, 11, 0.3)', display: 'flex', alignItems: 'center', gap: '4px' }}
              onClick={handleCleanupUnfavorited}
              title="⭐お気に入り以外の履歴を一括削除してストレージを整理"
            >
              <Trash2 size={13} />
              <span>未お気に入りを整理</span>
            </button>

            {/* Clear All Button */}
            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: '11.5px', padding: '5px 10px', color: 'var(--color-coral-red)', borderColor: 'rgba(235, 87, 87, 0.3)', display: 'flex', alignItems: 'center', gap: '4px' }}
              onClick={() => {
                if (window.confirm('生成履歴をすべて削除しますか？この操作は元に戻せません。')) {
                  onClear();
                }
              }}
            >
              <Trash2 size={13} />
              <span>全件削除</span>
            </button>
          </div>
        </div>

        {/* Filter Pills */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {[
              { id: 'all', label: `すべて (${history.length})` },
              { id: 'favorite', label: `⭐ お気に入り (${history.filter((h) => h.is_favorite).length})` },
              { id: 'tts', label: `🎙️ TTS (${history.filter((h) => h.mode === 'tts').length})` },
              { id: 'voicedesign', label: `🎭 VoiceDesign (${history.filter((h) => h.mode === 'voicedesign').length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveFilter(tab.id as any)}
                style={{
                  padding: '3px 10px',
                  fontSize: '11.5px',
                  borderRadius: '14px',
                  border: activeFilter === tab.id ? '1px solid var(--accent-purple)' : '1px solid var(--color-graphite)',
                  background: activeFilter === tab.id ? 'rgba(168, 85, 247, 0.15)' : 'var(--color-surface)',
                  color: activeFilter === tab.id ? 'var(--color-paper)' : 'var(--color-mist)',
                  cursor: 'pointer',
                  fontWeight: activeFilter === tab.id ? 600 : 400,
                  transition: 'all 0.15s ease',
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11.5px', color: 'var(--color-fog)' }}>
            <span>総再生時間: <strong style={{ color: 'var(--color-acid-lime)', fontFamily: 'var(--font-mono)' }}>{historyStats.formattedDuration}</strong></span>
            <span>｜</span>
            <span>該当: <strong style={{ color: 'var(--color-paper)' }}>{filteredRecords.length}</strong> 件</span>
          </div>
        </div>
      </div>

      {/* Multi-selection Action Toolbar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
          background: selectedIds.size > 0 ? 'rgba(168, 85, 247, 0.1)' : 'var(--color-obsidian)',
          padding: '8px 14px',
          borderRadius: 'var(--radius-inputs)',
          border: selectedIds.size > 0 ? '1px solid rgba(168, 85, 247, 0.3)' : '1px solid var(--color-graphite)',
          transition: 'all 0.2s ease',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            className="btn-secondary"
            style={{ fontSize: '11px', padding: '3px 8px' }}
            onClick={() => {
              if (selectedIds.size === filteredRecords.length && filteredRecords.length > 0) {
                deselectAll();
              } else {
                selectAll(filteredRecords);
              }
            }}
          >
            {selectedIds.size === filteredRecords.length && filteredRecords.length > 0 ? <CheckSquare size={13} /> : <Square size={13} />}
            <span>{selectedIds.size === filteredRecords.length && filteredRecords.length > 0 ? '全解除' : '全選択'}</span>
          </button>

          {selectedIds.size > 0 && (
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--accent-purple)' }}>
              {selectedIds.size} 件を選択中
            </span>
          )}
        </div>

        {/* Action Buttons for Selected */}
        {selectedIds.size > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            {selectedIds.size === 2 && (
              <button
                type="button"
                className="btn-secondary"
                style={{ fontSize: '11.5px', padding: '3px 10px', color: '#60a5fa', borderColor: 'rgba(96, 165, 250, 0.4)' }}
                onClick={handleLaunchABCompare}
                title="選択した2件を同一シーク位置で瞬時に切り替えて聞き比べます"
              >
                <Shuffle size={13} />
                <span>A/B 聞き比べ</span>
              </button>
            )}

            {selectedIds.size >= 2 && (
              <button
                type="button"
                className="btn-secondary"
                style={{ fontSize: '11.5px', padding: '3px 10px', color: '#a855f7', borderColor: 'rgba(168, 85, 247, 0.4)' }}
                onClick={() => setShowMergeModal(true)}
                title="選択した複数の音声を1本のWAVに結合して保存します"
              >
                <Layers size={13} />
                <span>1本に結合</span>
              </button>
            )}

            {onAppendMultipleToScript && (
              <button
                type="button"
                className="btn-secondary"
                style={{ fontSize: '11.5px', padding: '3px 10px', color: '#38bdf8', borderColor: 'rgba(56, 189, 248, 0.4)' }}
                onClick={() => {
                  const selectedRecords = history.filter((r) => selectedIds.has(r.id));
                  onAppendMultipleToScript(selectedRecords);
                }}
                title="選択したセリフと話者設定を現在の台本末尾に一括追加します"
              >
                <Plus size={13} />
                <span>台本に追加 ({selectedIds.size}件)</span>
              </button>
            )}

            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: '11.5px', padding: '3px 10px', color: '#4ade80', borderColor: 'rgba(74, 222, 128, 0.4)' }}
              onClick={handleBatchExport}
              title="選択した音声をフォルダに連番付きで一括保存します"
            >
              <Download size={13} />
              <span>まとめて保存</span>
            </button>

            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: '11.5px', padding: '3px 10px', color: 'var(--color-mist)', display: 'flex', alignItems: 'center', gap: '4px' }}
              onClick={handleCopyHistoryList}
              title="選択したテイクのセリフと話者リストをクリップボードにコピー"
            >
              <Copy size={13} />
              <span>リストをコピー</span>
            </button>

            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: '11.5px', padding: '3px 8px', color: 'var(--color-coral-red)', borderColor: 'rgba(235, 87, 87, 0.3)' }}
              onClick={() => {
                if (window.confirm(`選択した ${selectedIds.size} 件の履歴を削除しますか？`)) {
                  selectedIds.forEach((id) => onDelete(id));
                  deselectAll();
                }
              }}
            >
              <Trash2 size={13} />
              <span>選択削除</span>
            </button>
          </div>
        )}
      </div>

      {/* Main Records List (Flat View or Stacked View) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {viewMode === 'stacked' ? (
          // Stacked Takes View
          groupedTakes.map(({ text, records }) => {
            const hasSelected = records.some((r) => selectedIds.has(r.id));
            return (
              <div
                key={text}
                style={{
                  background: 'var(--color-obsidian)',
                  border: '1px solid var(--color-graphite)',
                  borderRadius: 'var(--radius-cards)',
                  padding: '14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Layers size={16} style={{ color: 'var(--accent-purple)' }} />
                    <span style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--color-paper)' }}>
                      {text}
                    </span>
                    <span
                      style={{
                        fontSize: '11px',
                        padding: '1px 7px',
                        borderRadius: '10px',
                        background: 'rgba(255, 255, 255, 0.08)',
                        color: 'var(--color-mist)',
                      }}
                    >
                      {records.length} テイク
                    </span>
                  </div>

                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ fontSize: '11px', padding: '2px 8px' }}
                    onClick={() => {
                      const ids = records.map((r) => r.id);
                      const allSelected = ids.every((id) => selectedIds.has(id));
                      setSelectedIds((prev) => {
                        const next = new Set(prev);
                        if (allSelected) ids.forEach((id) => next.delete(id));
                        else ids.forEach((id) => next.add(id));
                        return next;
                      });
                    }}
                  >
                    このグループを選択
                  </button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingLeft: '8px', borderLeft: '2px solid rgba(168, 85, 247, 0.3)' }}>
                  {records.map((record, takeIdx) => renderRecordCard(record, takeIdx + 1))}
                </div>
              </div>
            );
          })
        ) : (
          // Flat List View
          filteredRecords.map((record, i) => renderRecordCard(record, filteredRecords.length - i))
        )}
      </div>

      {/* A/B Compare Modal */}
      {abComparePair && (
        <ABCompareModal
          recordA={abComparePair[0]}
          recordB={abComparePair[1]}
          onClose={() => setAbComparePair(null)}
          onSelectBestTake={(winner) => {
            handleToggleFavorite({ ...winner, is_favorite: false });
            alert(`「${winner.text.substring(0, 15)}...」をお気に入り（採用テイク）にマークしました！`);
          }}
        />
      )}

      {/* Audio Waveform Trim Modal */}
      {trimModalRecord && (
        <AudioTrimModal
          record={trimModalRecord}
          onClose={() => setTrimModalRecord(null)}
          onTrimmed={(newRecord) => {
            if (setHistory) {
              setHistory((prev) => [newRecord, ...prev]);
            }
          }}
        />
      )}

      {/* Merge Modal Dialog */}
      {showMergeModal && (
        <div
          style={{
            position: 'fixed',
            top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(8, 9, 10, 0.85)',
            backdropFilter: 'blur(10px)',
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
              maxWidth: '520px',
              background: 'var(--color-obsidian)',
              border: '1px solid var(--color-graphite)',
              borderRadius: 'var(--radius-cards)',
              boxShadow: '0 24px 60px rgba(0,0,0,0.8)',
              padding: '24px',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--color-paper)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Layers size={17} style={{ color: 'var(--accent-purple)' }} />
                選択した音声を1本のWAVに結合
              </h3>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setShowMergeModal(false)}
                style={{ padding: '4px', borderRadius: '50%' }}
              >
                <X size={15} />
              </button>
            </div>

            <div style={{ fontSize: '12.5px', color: 'var(--color-mist)', lineHeight: 1.5 }}>
              選択された <b>{selectedIds.size} 件</b> の音声を、指定した無音間隔を挟んで1つの連続した WAV ファイルに結合します。
            </div>

            {/* Silence ms slider */}
            <div style={{ background: 'var(--color-surface)', padding: '12px', borderRadius: 'var(--radius-inputs)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-paper)' }}>
                  セリフ間の無音時間 (Silence)
                </span>
                <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--accent-purple)' }}>
                  {silenceMs} ms ({(silenceMs / 1000).toFixed(2)}秒)
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1000}
                step={50}
                value={silenceMs}
                onChange={(e) => setSilenceMs(parseInt(e.target.value, 10))}
                style={{ width: '100%', accentColor: 'var(--accent-purple)' }}
              />
              <div style={{ display: 'flex', gap: '6px', marginTop: '8px' }}>
                {[
                  { label: 'なし (0ms)', val: 0 },
                  { label: '標準 (150ms)', val: 150 },
                  { label: 'ゆったり (300ms)', val: 300 },
                  { label: '長め (500ms)', val: 500 },
                ].map((s) => (
                  <button
                    key={s.val}
                    type="button"
                    onClick={() => setSilenceMs(s.val)}
                    style={{
                      flex: 1,
                      padding: '3px 6px',
                      fontSize: '11px',
                      borderRadius: '4px',
                      border: silenceMs === s.val ? '1px solid var(--accent-purple)' : '1px solid var(--color-graphite)',
                      background: silenceMs === s.val ? 'rgba(168, 85, 247, 0.2)' : 'transparent',
                      color: silenceMs === s.val ? 'var(--color-paper)' : 'var(--color-mist)',
                      cursor: 'pointer',
                    }}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '8px' }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setShowMergeModal(false)}
                disabled={isMerging}
              >
                キャンセル
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={handleMergeSelected}
                disabled={isMerging}
                style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                <Layers size={14} />
                <span>{isMerging ? '結合中...' : '保存先を選んで結合'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add to Character Reference WAV Modal */}
      {showAddCharModal && (
        <div
          style={{
            position: 'fixed',
            top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(8, 9, 10, 0.85)',
            backdropFilter: 'blur(10px)',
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
              maxWidth: '480px',
              background: 'var(--color-obsidian)',
              border: '1px solid var(--color-graphite)',
              borderRadius: 'var(--radius-cards)',
              boxShadow: '0 24px 60px rgba(0,0,0,0.8)',
              padding: '24px',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--color-paper)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <UserPlus size={17} style={{ color: 'var(--accent-purple)' }} />
                キャラクターの参照音声に登録
              </h3>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setShowAddCharModal(null)}
                style={{ padding: '4px', borderRadius: '50%' }}
              >
                <X size={15} />
              </button>
            </div>

            <div style={{ fontSize: '12px', color: 'var(--color-mist)' }}>
              この音声（「{showAddCharModal.text.substring(0, 20)}...」）を話者の参照音声（ボイスクローン元）として登録します。
            </div>

            <div>
              <div className="input-label" style={{ marginBottom: '6px' }}>登録先のキャラクター</div>
              <select
                className="styled-select"
                value={selectedCharId}
                onChange={(e) => setSelectedCharId(e.target.value)}
              >
                <option value="">-- 登録先を選択 --</option>
                {characters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.ref_wavs.length} 音声登録済み)
                  </option>
                ))}
                <option value="__new__">✨ 新規キャラクターとして作成</option>
              </select>
            </div>

            {selectedCharId === '__new__' && (
              <div>
                <div className="input-label" style={{ marginBottom: '6px' }}>新しいキャラクターの名前</div>
                <input
                  type="text"
                  className="styled-input"
                  placeholder="例: マイキャラ1"
                  value={newCharName}
                  onChange={(e) => setNewCharName(e.target.value)}
                  style={{ width: '100%' }}
                />
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '8px' }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setShowAddCharModal(null)}
              >
                キャンセル
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={handleAddToReference}
                disabled={!selectedCharId}
              >
                登録する
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  // Helper: Render individual Record Card
  function renderRecordCard(record: GenerationRecord, displayNum?: number) {
    const isSelected = selectedIds.has(record.id);
    const dateStr = record.timestamp
      ? new Date(record.timestamp).toLocaleString('ja-JP')
      : '';
    const audioUrl = getFileUrl(record.path);
    const isProcessing = processingId === record.id;

    // Parse parameters for tooltip or metadata badge
    let parsedParams: any = {};
    try {
      if (record.params_json) parsedParams = JSON.parse(record.params_json);
    } catch {}

    return (
      <div
        key={record.id}
        style={{
          background: isSelected ? 'rgba(168, 85, 247, 0.07)' : 'var(--color-obsidian)',
          border: isSelected ? '1px solid var(--accent-purple)' : '1px solid var(--color-graphite)',
          borderRadius: 'var(--radius-cards)',
          padding: '14px 16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
          transition: 'all 0.15s ease',
        }}
      >
        {/* Card Header: Checkbox, Take info, Favorite Star, Date */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            {/* Checkbox */}
            <button
              type="button"
              onClick={() => toggleSelect(record.id)}
              style={{
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                color: isSelected ? 'var(--accent-purple)' : 'var(--color-fog)',
                padding: '2px',
                display: 'flex',
                alignItems: 'center',
              }}
            >
              {isSelected ? <CheckSquare size={16} /> : <Square size={16} />}
            </button>

            {/* Favorite Star */}
            <button
              type="button"
              onClick={() => handleToggleFavorite(record)}
              style={{
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                color: record.is_favorite ? '#eab308' : 'var(--color-fog)',
                padding: '2px',
                display: 'flex',
                alignItems: 'center',
                transition: 'all 0.15s ease',
              }}
              title={record.is_favorite ? 'お気に入り解除' : 'お気に入りに登録'}
            >
              <Star size={16} fill={record.is_favorite ? '#eab308' : 'none'} />
            </button>

            {/* Take Number & Mode Badge */}
            <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--color-paper)' }}>
              Take #{displayNum ?? record.id.substring(0, 4)}
            </span>
            <span
              className={record.mode === 'voicedesign' ? 'badge badge-violet' : 'badge badge-blue'}
              style={{ fontSize: '10.5px' }}
            >
              {record.mode === 'voicedesign' ? 'VoiceDesign' : 'TTS'}
            </span>

            {/* Parameter Pills */}
            {parsedParams.duration_scale && (
              <span style={{ fontSize: '10.5px', color: 'var(--color-mist)', background: 'rgba(255, 255, 255, 0.05)', padding: '1px 6px', borderRadius: '4px' }}>
                話速: {parsedParams.duration_scale}x
              </span>
            )}
            {parsedParams.cfg_scale_speaker && (
              <span style={{ fontSize: '10.5px', color: 'var(--color-mist)', background: 'rgba(255, 255, 255, 0.05)', padding: '1px 6px', borderRadius: '4px' }}>
                声CFG: {parsedParams.cfg_scale_speaker}
              </span>
            )}
            {parsedParams.num_steps && (
              <span style={{ fontSize: '10.5px', color: 'var(--color-mist)', background: 'rgba(255, 255, 255, 0.05)', padding: '1px 6px', borderRadius: '4px' }}>
                {parsedParams.num_steps} steps
              </span>
            )}
          </div>

          <div style={{ fontSize: '11px', color: 'var(--color-ash)', fontFamily: 'var(--font-mono)' }}>
            {dateStr}
          </div>
        </div>

        {/* Text & Caption */}
        <div>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px' }}>
            <div style={{ fontSize: '13.5px', color: 'var(--color-paper)', fontWeight: 500, lineHeight: 1.4, flex: 1 }}>
              {record.text}
            </div>
            <button
              type="button"
              className="btn-secondary"
              style={{ padding: '2px 8px', fontSize: '11px', flexShrink: 0, color: 'var(--color-fog)' }}
              onClick={() => {
                navigator.clipboard.writeText(record.text);
                alert('セリフをクリップボードにコピーしました！');
              }}
              title="このセリフをクリップボードにコピー"
            >
              <Copy size={12} />
              <span>コピー</span>
            </button>
          </div>
          {record.caption && (
            <div style={{ fontSize: '11.5px', color: '#f472b6', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <Sparkles size={12} />
              <span>演技プロンプト: {record.caption}</span>
            </div>
          )}
        </div>

        {/* Waveform Player */}
        <WaveformPlayer audioUrl={audioUrl} height={52} />

        {/* Action Toolbar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
            paddingTop: '6px',
            borderTop: '1px solid rgba(255, 255, 255, 0.04)',
          }}
        >
          {/* Left Actions: Restore & Edits */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            {/* Restore Settings */}
            {onRestore && (
              <button
                type="button"
                className="btn-secondary"
                style={{ fontSize: '11.5px', padding: '3px 8px', color: 'var(--accent-purple)', borderColor: 'rgba(168, 85, 247, 0.3)' }}
                onClick={() => onRestore(record)}
                title="当時の話速・CFG・シード・プロンプト・テキストをエディタに復元して再生成画面を開きます"
              >
                <Settings size={12} />
                <span>この設定を呼び出す</span>
              </button>
            )}

            {/* Append to Script */}
            {onAppendToScript && (
              <button
                type="button"
                className="btn-secondary"
                style={{ fontSize: '11.5px', padding: '3px 8px', color: '#38bdf8', borderColor: 'rgba(56, 189, 248, 0.3)' }}
                onClick={() => onAppendToScript(record)}
                title="このセリフと話者設定を現在の台本の末尾に1行追加します"
              >
                <Plus size={12} />
                <span>台本に追加</span>
              </button>
            )}

            {/* Visual Waveform Trim */}
            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: '11px', padding: '3px 8px', color: '#c084fc', borderColor: 'rgba(192, 132, 252, 0.3)' }}
              onClick={() => setTrimModalRecord(record)}
              disabled={isProcessing}
              title="波形を見ながら開始・終了位置を指定して切り出します"
            >
              <Scissors size={12} />
              <span>波形カット</span>
            </button>

            {/* Auto Trim Silence */}
            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: '11px', padding: '3px 8px' }}
              onClick={() => handleAutoTrimSilence(record)}
              disabled={isProcessing}
              title="前後の余分な無音を自動検出し、タイトにカットした新規テイクを生成します"
            >
              <Scissors size={12} />
              <span>無音カット</span>
            </button>

            {/* Normalize Volume */}
            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: '11px', padding: '3px 8px' }}
              onClick={() => handleNormalize(record)}
              disabled={isProcessing}
              title="音量を -0.5dB にノーマライズした新規テイクを生成します"
            >
              <Volume2 size={12} />
              <span>音量揃え</span>
            </button>

            {/* Add to Character Reference */}
            {setCharacters && (
              <button
                type="button"
                className="btn-secondary"
                style={{ fontSize: '11px', padding: '3px 8px' }}
                onClick={() => {
                  setShowAddCharModal(record);
                  setSelectedCharId(characters.length > 0 ? characters[0].id : '__new__');
                }}
                title="この音声をキャラクターの参照音声に追加、または新規キャラクターとして登録します"
              >
                <UserPlus size={12} />
                <span>参照音声に登録</span>
              </button>
            )}
          </div>

          {/* Right Actions: Folder, Save, Delete */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: '11px', padding: '3px 8px' }}
              onClick={() => handleShowInFolder(record.path)}
              title="Windows エクスプローラーで保存先フォルダを開きます"
            >
              <FolderOpen size={12} />
              <span>フォルダ</span>
            </button>

            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: '11px', padding: '3px 8px' }}
              onClick={() => handleSaveSingle(record)}
              title="別名で保存"
            >
              <Download size={12} />
              <span>保存</span>
            </button>

            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: '11px', padding: '3px 6px', color: 'var(--color-coral-red)' }}
              onClick={() => onDelete(record.id)}
              title="このテイクを削除"
            >
              <Trash2 size={12} />
            </button>
          </div>
        </div>
      </div>
    );
  }
};