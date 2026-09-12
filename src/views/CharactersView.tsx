import React, { useState, useRef, useEffect } from 'react';
import { Plus, Trash2, UserCheck, FileAudio, Folder, ChevronUp, ChevronDown, Hash, Copy, Search, Star, Play, Square, Mic, Download, Upload, ArrowUpDown } from 'lucide-react';
import { Character } from '../types';
import { DropZone } from '../components/DropZone';
import { openFileDialog, saveFileDialog } from '../utils/dialog';
import { getPinnedCharacterIds, togglePinnedCharacterId } from '../utils/characterFavorites';
import {
  exportCharactersToJson,
  parseCharactersFromJson,
  sortCharactersBy,
  calculateCharacterStats,
  CharacterSortMode,
} from '../utils/characterExportImport';

interface CharactersViewProps {
  characters: Character[];
  setCharacters: React.Dispatch<React.SetStateAction<Character[]>>;
  onSelectForTTS?: (characterId: string) => void;
}

export const CharactersView: React.FC<CharactersViewProps> = ({
  characters,
  setCharacters,
  onSelectForTTS,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<CharacterSortMode>('pins');
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => getPinnedCharacterIds());
  const [playingWavPath, setPlayingWavPath] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Toggle play/pause for reference WAV
  const handleTogglePlayWav = (wavPath: string) => {
    if (playingWavPath === wavPath) {
      if (audioRef.current) {
        audioRef.current.pause();
      }
      setPlayingWavPath(null);
    } else {
      setPlayingWavPath(wavPath);
      if (audioRef.current) {
        audioRef.current.src = `http://127.0.0.1:50021/api/file?path=${encodeURIComponent(wavPath)}`;
        audioRef.current.play().catch((err) => {
          console.warn('Reference wav playback error:', err);
          setPlayingWavPath(null);
        });
      }
    }
  };

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
      }
    };
  }, []);

  const handleTogglePin = (id: string) => {
    const updated = togglePinnedCharacterId(id);
    setPinnedIds([...updated]);
  };

  const handleAddCharacter = () => {
    // Generate next unique speaker_id and standard UUIDv4
    const maxSpeakerId = characters.reduce((max, c) => Math.max(max, c.speaker_id ?? 0), -1);
    const newChar: Character = {
      id: Math.random().toString(36).substring(2, 9),
      speaker_id: maxSpeakerId + 1,
      speaker_uuid: crypto.randomUUID ? crypto.randomUUID() : 'f47ac10b-58cc-4372-a567-' + Math.random().toString(16).substring(2, 14),
      name: `新規キャラクター #${characters.length + 1}`,
      ref_wavs: [],
      speaker_embed: '',
      lora_adapter: '',
      caption: '',
    };
    setCharacters((prev) => [...prev, newChar]);
  };

  const handleDuplicateCharacter = (id: string) => {
    const src = characters.find((c) => c.id === id);
    if (!src) return;
    const maxSpeakerId = characters.reduce((max, c) => Math.max(max, c.speaker_id ?? 0), -1);
    const newChar: Character = {
      ...src,
      id: Math.random().toString(36).substring(2, 9),
      speaker_id: maxSpeakerId + 1,
      speaker_uuid: crypto.randomUUID ? crypto.randomUUID() : 'f47ac10b-58cc-4372-a567-' + Math.random().toString(16).substring(2, 14),
      name: `${src.name} (コピー)`,
      ref_wavs: [...src.ref_wavs],
    };
    setCharacters((prev) => [...prev, newChar]);
  };

  const handleRemoveCharacter = (id: string) => {
    setCharacters((prev) => prev.filter((c) => c.id !== id));
  };

  const handleUpdateCharacter = (id: string, updates: Partial<Character>) => {
    setCharacters((prev) =>
      prev.map((c) => (c.id === id ? { ...c, ...updates } : c))
    );
  };

  const handleAddRefWavs = async (id: string) => {
    const paths = await openFileDialog({
      title: '参照音声ファイルを選択',
      filterName: 'Audio Files',
      extensions: ['wav', 'mp3', 'flac'],
      multiple: true,
    });
    if (paths.length > 0) {
      const char = characters.find((c) => c.id === id);
      if (char) {
        handleUpdateCharacter(id, { ref_wavs: [...char.ref_wavs, ...paths] });
      }
    }
  };

  const handleMoveWavUp = (id: string, index: number) => {
    if (index <= 0) return;
    const char = characters.find((c) => c.id === id);
    if (!char) return;
    const next = [...char.ref_wavs];
    const temp = next[index - 1];
    next[index - 1] = next[index];
    next[index] = temp;
    handleUpdateCharacter(id, { ref_wavs: next });
  };

  const handleMoveWavDown = (id: string, index: number) => {
    const char = characters.find((c) => c.id === id);
    if (!char || index >= char.ref_wavs.length - 1) return;
    const next = [...char.ref_wavs];
    const temp = next[index + 1];
    next[index + 1] = next[index];
    next[index] = temp;
    handleUpdateCharacter(id, { ref_wavs: next });
  };

  const handleSelectSpeakerEmbed = async (id: string) => {
    const paths = await openFileDialog({
      title: 'Speaker Embedding を選択',
      filterName: 'Speaker Embedding',
      extensions: ['safetensors', 'pt'],
      multiple: false,
    });
    if (paths.length > 0) {
      handleUpdateCharacter(id, { speaker_embed: paths[0] });
    }
  };

  const handleSelectLora = async (id: string) => {
    const paths = await openFileDialog({
      title: 'LoRA ディレクトリを選択',
      directory: true,
      multiple: false,
    });
    if (paths.length > 0) {
      handleUpdateCharacter(id, { lora_adapter: paths[0] });
    }
  };

  // Export all characters as JSON backup
  const handleExportCharacters = async () => {
    if (characters.length === 0) return;
    const jsonStr = exportCharactersToJson(characters);
    const savePath = await saveFileDialog({
      title: 'キャラクター設定をバックアップ保存',
      defaultName: `characters_backup_${new Date().toISOString().slice(0, 10)}.json`,
      filterName: 'JSON Files (*.json)',
      extensions: ['json'],
    });
    if (!savePath) return;

    try {
      const res = await fetch('http://127.0.0.1:50021/api/save_text_file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: savePath, content: jsonStr }),
      });
      const data = await res.json();
      if (data.status === 'success') {
        alert(`キャラクター設定 (${characters.length} 件) をバックアップしました！\n${data.path}`);
      } else {
        alert(`保存エラー: ${data.error || '不明なエラー'}`);
      }
    } catch (e: any) {
      alert(`保存エラー: ${e.message || e}`);
    }
  };

  // Import characters from JSON backup
  const handleImportCharacters = async () => {
    const paths = await openFileDialog({
      title: 'キャラクター設定JSONファイルを開く',
      filterName: 'JSON Files (*.json)',
      extensions: ['json'],
      multiple: false,
    });
    if (paths.length === 0) return;

    try {
      const res = await fetch(`http://127.0.0.1:50021/api/file?path=${encodeURIComponent(paths[0])}`);
      const content = await res.text();
      const result = parseCharactersFromJson(content);
      if (result.success && result.characters && result.characters.length > 0) {
        const shouldAppend = characters.length > 0 && window.confirm(
          `インポートするキャラクター: ${result.characters.length} 件\n\n現在の ${characters.length} 件のキャラクターに追加しますか？\n（「キャンセル」を押すと現在のキャラクターを上書きします）`
        );

        if (shouldAppend) {
          const existingIds = new Set(characters.map((c) => c.id));
          let maxSpeakerId = characters.reduce((max, c) => Math.max(max, c.speaker_id ?? 0), -1);
          const merged = [...characters];
          for (const incoming of result.characters) {
            maxSpeakerId++;
            const finalId = existingIds.has(incoming.id) ? Math.random().toString(36).substring(2, 9) : incoming.id;
            merged.push({
              ...incoming,
              id: finalId,
              speaker_id: maxSpeakerId,
            });
          }
          setCharacters(merged);
          alert(`${result.characters.length} 件のキャラクターを追加インポートしました！`);
        } else {
          setCharacters(result.characters);
          alert(`${result.characters.length} 件のキャラクターをインポート（上書き）しました！`);
        }
      } else {
        alert('キャラクターの復元に失敗しました: ' + (result.error || 'データが無効です'));
      }
    } catch (e: any) {
      alert(`読込エラー: ${e.message || e}`);
    }
  };

  const stats = calculateCharacterStats(characters, pinnedIds);

  const filteredCharacters = sortCharactersBy(
    characters.filter((c) => {
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        c.name.toLowerCase().includes(q) ||
        (c.caption && c.caption.toLowerCase().includes(q)) ||
        String(c.speaker_id).includes(q)
      );
    }),
    sortMode,
    pinnedIds
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', flexWrap: 'wrap' }}>
            <h3 style={{ fontSize: '15px', fontWeight: 510, letterSpacing: '-0.012em', color: 'var(--color-paper)' }}>
              キャラクター管理 (VOICEVOX 話者設定)
            </h3>
            <span style={{ fontSize: '11px', color: 'var(--color-fog)', fontFamily: 'var(--font-mono)' }}>
              登録: <strong style={{ color: 'var(--color-paper)' }}>{stats.totalCount}</strong> 人 ｜
              ⭐ ピン留め: <strong style={{ color: 'var(--color-acid-lime)' }}>{stats.pinnedCount}</strong> 人 ｜
              🎙️ 参照音声設定済: <strong style={{ color: 'var(--color-signal-teal)' }}>{stats.withAudioCount}</strong> 人
              {searchQuery.trim() && (
                <span style={{ color: 'var(--color-signal-teal)', marginLeft: '6px' }}>
                  (該当: {filteredCharacters.length} 人)
                </span>
              )}
            </span>
          </div>
          <div style={{ fontSize: '12px', color: 'var(--color-fog)', marginTop: '2px' }}>
            登録したキャラクターは VOICEVOX 話者として YMM4 や わんコメ から直接呼び出せます。
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {/* ソートセレクター */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <ArrowUpDown size={13} style={{ color: 'var(--color-ash)' }} />
            <select
              className="styled-select"
              style={{ fontSize: '11.5px', height: '32px', padding: '0 8px' }}
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as CharacterSortMode)}
              title="キャラクター一覧の並び順を変更"
            >
              <option value="pins">⭐ ピン留め優先</option>
              <option value="name">🔤 名前昇順 (A-Z/あ-ん)</option>
              <option value="id">🔢 話者ID順 (#0, #1...)</option>
              <option value="hasAudio">🎙️ 参照音声あり優先</option>
            </select>
          </div>

          {/* 検索入力欄 */}
          <div style={{ position: 'relative', width: '180px' }}>
            <Search size={13} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-ash)', pointerEvents: 'none' }} />
            <input
              type="text"
              className="styled-input"
              style={{ paddingLeft: '30px', fontSize: '12px', height: '32px' }}
              placeholder="話者名・ID検索..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          {/* バックアップ保存ボタン */}
          <button
            type="button"
            className="btn-secondary"
            style={{ fontSize: '12px', height: '32px', padding: '0 10px', display: 'flex', alignItems: 'center', gap: '4px' }}
            onClick={handleExportCharacters}
            disabled={characters.length === 0}
            title="全キャラクターの設定をJSONファイルとしてバックアップ保存"
          >
            <Download size={13} />
            <span>バックアップ</span>
          </button>

          {/* 復元ボタン */}
          <button
            type="button"
            className="btn-secondary"
            style={{ fontSize: '12px', height: '32px', padding: '0 10px', display: 'flex', alignItems: 'center', gap: '4px' }}
            onClick={handleImportCharacters}
            title="バックアップしたJSONファイルからキャラクター設定を復元（追加/上書き）"
          >
            <Upload size={13} />
            <span>復元</span>
          </button>

          <button type="button" className="btn-primary" style={{ height: '32px', padding: '0 12px' }} onClick={handleAddCharacter}>
            <Plus size={15} />
            <span>新規追加</span>
          </button>
        </div>
      </div>

      {characters.length === 0 ? (
        <div className="glass-panel" style={{ textAlign: 'center', padding: '36px', color: 'var(--color-ash)', fontSize: '13px' }}>
          キャラクターが登録されていません。「＋ 新しいキャラクターを追加」ボタンから追加してください。
        </div>
      ) : filteredCharacters.length === 0 ? (
        <div className="glass-panel" style={{ textAlign: 'center', padding: '36px', color: 'var(--color-ash)', fontSize: '13px' }}>
          該当するキャラクターが見つかりません。検索条件を変更してください。
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {filteredCharacters.map((char, index) => {
            const isPinned = pinnedIds.includes(char.id);
            return (
              <div
                key={char.id}
                className="glass-panel"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '14px',
                  borderColor: isPinned ? 'rgba(251, 191, 36, 0.3)' : undefined,
                  boxShadow: isPinned ? '0 0 16px rgba(251, 191, 36, 0.06)' : undefined,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--color-graphite)', paddingBottom: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px', background: 'var(--color-obsidian)', border: '1px solid var(--color-graphite)', padding: '3px 8px', borderRadius: 'var(--radius-badges)', fontSize: '12px', fontFamily: 'var(--font-mono)', color: 'var(--color-mist)' }}>
                      <Hash size={12} style={{ color: 'var(--color-ash)' }} />
                      <span style={{ color: 'var(--color-fog)' }}>話者ID:</span>
                      <input
                        type="number"
                        style={{ width: '45px', background: 'transparent', border: 'none', color: 'var(--color-paper)', fontWeight: 510, fontSize: '12px', outline: 'none', fontFamily: 'var(--font-mono)' }}
                        value={char.speaker_id ?? index}
                        onChange={(e) => handleUpdateCharacter(char.id, { speaker_id: parseInt(e.target.value) || 0 })}
                      />
                    </div>

                    <input
                      type="text"
                      className="styled-input"
                      style={{ fontWeight: 510, fontSize: '13px', maxWidth: '280px' }}
                      value={char.name}
                      onChange={(e) => handleUpdateCharacter(char.id, { name: e.target.value })}
                      placeholder="キャラクター名を入力"
                    />
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    {onSelectForTTS && (
                      <button
                        type="button"
                        className="btn-primary"
                        style={{
                          padding: '4px 10px',
                          fontSize: '12px',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '5px',
                        }}
                        onClick={() => onSelectForTTS(char.id)}
                        title="このキャラクターを選択して台本作成画面に切り替えます"
                      >
                        <Mic size={13} />
                        <span>台本を作成</span>
                      </button>
                    )}

                    <button
                      type="button"
                      className="btn-secondary"
                      style={{
                        padding: '4px 8px',
                        fontSize: '12px',
                        color: isPinned ? '#fbbf24' : 'var(--color-fog)',
                        borderColor: isPinned ? 'rgba(251, 191, 36, 0.4)' : undefined,
                        background: isPinned ? 'rgba(251, 191, 36, 0.1)' : undefined,
                      }}
                      onClick={() => handleTogglePin(char.id)}
                      title={isPinned ? 'ピン留めを解除' : 'このキャラクターをお気に入りにピン留め（先頭に固定）'}
                    >
                      <Star size={13} style={{ fill: isPinned ? '#fbbf24' : 'none' }} />
                      <span>{isPinned ? 'ピン留め中' : 'ピン留め'}</span>
                    </button>

                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '4px 10px', fontSize: '12px' }}
                      onClick={() => handleDuplicateCharacter(char.id)}
                      title="このキャラクターを複製"
                    >
                      <Copy size={13} />
                      <span>複製</span>
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ color: 'var(--color-coral-red)', borderColor: 'rgba(235, 87, 87, 0.3)', padding: '4px 10px', fontSize: '12px' }}
                      onClick={() => handleRemoveCharacter(char.id)}
                    >
                      <Trash2 size={13} />
                      <span>削除</span>
                    </button>
                  </div>
                </div>

              <div className="grid-2">
                {/* 参照音声 (WAV) */}
                <div>
                  <div className="input-label" style={{ fontSize: '11px' }}>① 真似したい声（参照音声ファイル / WAV・MP3）</div>
                  <DropZone
                    onFilesDropped={(files) =>
                      handleUpdateCharacter(char.id, { ref_wavs: [...char.ref_wavs, ...files] })
                    }
                    acceptLabel="音声ファイルをドロップ"
                    acceptExtensions={['wav', 'mp3', 'flac']}
                    multiple={true}
                  >
                    <button type="button" className="btn-secondary" onClick={() => handleAddRefWavs(char.id)}>
                      <Plus size={13} />
                      <span>音声ファイルを追加</span>
                    </button>
                  </DropZone>

                  {char.ref_wavs.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', marginTop: '6px' }}>
                      {char.ref_wavs.map((w, wi) => (
                        <div key={wi} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--color-obsidian)', padding: '5px 8px', borderRadius: 'var(--radius-badges)', fontSize: '11px', border: `1px solid ${playingWavPath === w ? 'var(--color-acid-lime)' : 'var(--color-graphite)'}` }}>
                          <span style={{ display: 'flex', alignItems: 'center', gap: '6px', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            <button
                              type="button"
                              style={{
                                background: playingWavPath === w ? 'var(--color-acid-lime)' : 'rgba(255,255,255,0.08)',
                                border: 'none',
                                color: playingWavPath === w ? 'var(--color-void)' : 'var(--color-mist)',
                                cursor: 'pointer',
                                borderRadius: '50%',
                                width: '20px',
                                height: '20px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}
                              onClick={() => handleTogglePlayWav(w)}
                              title={playingWavPath === w ? 'プレビュー停止' : 'この参照音声を試聴'}
                            >
                              {playingWavPath === w ? <Square size={10} fill="currentColor" /> : <Play size={10} fill="currentColor" />}
                            </button>
                            <span style={{ fontWeight: 510, color: 'var(--color-fog)', fontFamily: 'var(--font-mono)' }}>#{wi + 1}</span>
                            <FileAudio size={12} style={{ color: 'var(--color-mist)' }} />
                            <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: playingWavPath === w ? 'var(--color-paper)' : 'var(--color-mist)' }}>{w}</span>
                          </span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ padding: '2px 4px' }}
                              disabled={wi === 0}
                              onClick={() => handleMoveWavUp(char.id, wi)}
                            >
                              <ChevronUp size={11} />
                            </button>
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ padding: '2px 4px' }}
                              disabled={wi === char.ref_wavs.length - 1}
                              onClick={() => handleMoveWavDown(char.id, wi)}
                            >
                              <ChevronDown size={11} />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateCharacter(char.id, {
                                  ref_wavs: char.ref_wavs.filter((_, idx) => idx !== wi),
                                })
                              }
                              style={{ background: 'none', border: 'none', color: 'var(--color-coral-red)', cursor: 'pointer', marginLeft: '4px' }}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Speaker Embedding & LoRA */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div>
                    <div className="input-label" style={{ fontSize: '11px' }}>② 学習済み話者ファイル (.safetensors / 任意)</div>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <input
                        type="text"
                        className="styled-input"
                        value={char.speaker_embed || ''}
                        onChange={(e) => handleUpdateCharacter(char.id, { speaker_embed: e.target.value })}
                        placeholder="未設定"
                      />
                      <button type="button" className="btn-secondary" onClick={() => handleSelectSpeakerEmbed(char.id)}>
                        <UserCheck size={13} />
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="input-label" style={{ fontSize: '11px' }}>③ 追加学習モデル (LoRA ディレクトリ / 任意)</div>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <input
                        type="text"
                        className="styled-input"
                        value={char.lora_adapter || ''}
                        onChange={(e) => handleUpdateCharacter(char.id, { lora_adapter: e.target.value })}
                        placeholder="未設定"
                      />
                      <button type="button" className="btn-secondary" onClick={() => handleSelectLora(char.id)}>
                        <Folder size={13} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* キャプション指示文書 */}
              <div>
                <div className="input-label" style={{ fontSize: '11px' }}>④ 演技・話し方の指示プロンプト (任意)</div>
                <textarea
                  className="text-textarea"
                  style={{ minHeight: '50px', fontSize: '12px' }}
                  value={char.caption || ''}
                  onChange={(e) => handleUpdateCharacter(char.id, { caption: e.target.value })}
                  placeholder="キャラクターの声質・話し方・トーンの指示文書 (例: 落ち着いた大人の女性。優しく微笑むように話す)"
                />
              </div>
            </div>
          );
        })}
        </div>
      )}

      {/* 参照音声プレビュー用オーディオ要素 */}
      <audio
        ref={audioRef}
        onEnded={() => setPlayingWavPath(null)}
        style={{ display: 'none' }}
      />
    </div>
  );
};
