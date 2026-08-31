import React from 'react';
import { Plus, Trash2, UserCheck, FileAudio, Folder, ChevronUp, ChevronDown, Hash } from 'lucide-react';
import { Character } from '../types';
import { DropZone } from '../components/DropZone';
import { openFileDialog } from '../utils/dialog';

interface CharactersViewProps {
  characters: Character[];
  setCharacters: React.Dispatch<React.SetStateAction<Character[]>>;
}

export const CharactersView: React.FC<CharactersViewProps> = ({
  characters,
  setCharacters,
}) => {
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h3 style={{ fontSize: '18px', fontWeight: 600 }}>キャラクター プリセット & VOICEVOX ID 管理</h3>
          <div style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
            登録された各キャラクターには VOICEVOX 互換 Speaker ID が割り当てられ、YMM4 や VOICEVOX 連携アプリから即座に利用できます。
          </div>
        </div>
        <button type="button" className="btn-primary" onClick={handleAddCharacter}>
          <Plus size={18} />
          <span>新規キャラクターを追加</span>
        </button>
      </div>

      {characters.length === 0 ? (
        <div className="glass-panel" style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>
          キャラクターがまだ登録されていません。「＋ 新規キャラクターを追加」ボタンから追加してください。
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {characters.map((char, index) => (
            <div key={char.id} className="glass-panel" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', background: 'rgba(139, 92, 246, 0.2)', padding: '4px 10px', borderRadius: '6px', fontSize: '13px', fontWeight: 700, color: '#a78bfa' }}>
                    <Hash size={14} />
                    <span>VOICEVOX ID:</span>
                    <input
                      type="number"
                      style={{ width: '50px', background: 'transparent', border: 'none', color: '#fff', fontWeight: 700, fontSize: '14px', outline: 'none' }}
                      value={char.speaker_id ?? index}
                      onChange={(e) => handleUpdateCharacter(char.id, { speaker_id: parseInt(e.target.value) || 0 })}
                    />
                  </div>

                  <input
                    type="text"
                    className="styled-input"
                    style={{ fontWeight: 600, fontSize: '15px', maxWidth: '300px' }}
                    value={char.name}
                    onChange={(e) => handleUpdateCharacter(char.id, { name: e.target.value })}
                    placeholder="キャラクター名を入力"
                  />
                </div>

                <button
                  type="button"
                  className="btn-secondary"
                  style={{ color: '#ef4444', borderColor: 'rgba(239, 68, 68, 0.3)' }}
                  onClick={() => handleRemoveCharacter(char.id)}
                >
                  <Trash2 size={16} />
                  <span>削除</span>
                </button>
              </div>

              <div className="grid-2">
                {/* 参照音声 (WAV) */}
                <div>
                  <div className="input-label">① 参照音声ファイル (.wav, .mp3) - 上から順に結合</div>
                  <DropZone
                    onFilesDropped={(files) =>
                      handleUpdateCharacter(char.id, { ref_wavs: [...char.ref_wavs, ...files] })
                    }
                    acceptLabel="参照音声をドロップ"
                    acceptExtensions={['wav', 'mp3', 'flac']}
                    multiple={true}
                  >
                    <button type="button" className="btn-secondary" onClick={() => handleAddRefWavs(char.id)}>
                      <Plus size={14} />
                      <span>選択</span>
                    </button>
                  </DropZone>

                  {char.ref_wavs.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '8px' }}>
                      {char.ref_wavs.map((w, wi) => (
                        <div key={wi} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'rgba(10, 12, 18, 0.5)', padding: '6px 10px', borderRadius: '4px', fontSize: '12px' }}>
                          <span style={{ display: 'flex', alignItems: 'center', gap: '6px', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            <span style={{ fontWeight: 700, color: 'var(--accent-purple)' }}>#{wi + 1}</span>
                            <FileAudio size={13} color="#a78bfa" />
                            <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{w}</span>
                          </span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ padding: '2px 4px' }}
                              disabled={wi === 0}
                              onClick={() => handleMoveWavUp(char.id, wi)}
                            >
                              <ChevronUp size={13} />
                            </button>
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ padding: '2px 4px' }}
                              disabled={wi === char.ref_wavs.length - 1}
                              onClick={() => handleMoveWavDown(char.id, wi)}
                            >
                              <ChevronDown size={13} />
                            </button>
                            <button
                              type="button"
                              style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', marginLeft: '4px' }}
                              onClick={() =>
                                handleUpdateCharacter(char.id, {
                                  ref_wavs: char.ref_wavs.filter((_, idx) => idx !== wi),
                                })
                              }
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Speaker Embedding & LoRA */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div>
                    <div className="input-label">② Speaker Embedding (.safetensors, .pt)</div>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <input
                        type="text"
                        className="styled-input"
                        value={char.speaker_embed || ''}
                        onChange={(e) => handleUpdateCharacter(char.id, { speaker_embed: e.target.value })}
                        placeholder="パス未設定"
                      />
                      <button type="button" className="btn-secondary" onClick={() => handleSelectSpeakerEmbed(char.id)}>
                        <UserCheck size={15} />
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="input-label">③ LoRA アダプター ディレクトリ</div>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <input
                        type="text"
                        className="styled-input"
                        value={char.lora_adapter || ''}
                        onChange={(e) => handleUpdateCharacter(char.id, { lora_adapter: e.target.value })}
                        placeholder="パス未設定"
                      />
                      <button type="button" className="btn-secondary" onClick={() => handleSelectLora(char.id)}>
                        <Folder size={15} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* キャプション指示文書 */}
              <div>
                <div className="input-label">④ デフォルト/推奨キャプション (VoiceDesign用)</div>
                <textarea
                  className="text-textarea"
                  style={{ minHeight: '60px' }}
                  value={char.caption || ''}
                  onChange={(e) => handleUpdateCharacter(char.id, { caption: e.target.value })}
                  placeholder="キャラクターの声質・話し方・トーンの指示文書"
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
