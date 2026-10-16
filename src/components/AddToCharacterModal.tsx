import React, { useState } from 'react';
import { UserPlus, X } from 'lucide-react';
import { Character } from '../types';
import {
  NEW_CHARACTER_TARGET,
  getNavigateAfterRegister,
  registerWavsToCharacter,
} from '../utils/characterRegistration';
import { showToast } from '../utils/toast';

interface AddToCharacterModalProps {
  characters: Character[];
  setCharacters: React.Dispatch<React.SetStateAction<Character[]>>;
  /** 登録する音声ファイル */
  wavPaths: string[];
  /** 新規作成時にキャラクターへ引き継ぐ演技指示 */
  caption?: string;
  /** 何を登録するかの説明 */
  description: React.ReactNode;
  onClose: () => void;
  /** 設定で「登録後にキャラクター管理へ移動」が有効なときに呼ばれる */
  onNavigateToCharacters?: () => void;
}

/** 音声をキャラクターの参照音声に登録する（既存キャラクターへの追加 / 新規作成）。 */
export const AddToCharacterModal: React.FC<AddToCharacterModalProps> = ({
  characters,
  setCharacters,
  wavPaths,
  caption,
  description,
  onClose,
  onNavigateToCharacters,
}) => {
  const [target, setTarget] = useState<string>(characters.length > 0 ? characters[0].id : NEW_CHARACTER_TARGET);
  const [newName, setNewName] = useState('');

  const handleRegister = () => {
    let result;
    try {
      result = registerWavsToCharacter(characters, target, wavPaths, { newName, caption });
    } catch (e: any) {
      alert(e.message || String(e));
      return;
    }
    setCharacters(result.characters);
    const name = result.character.name;
    const message = result.created
      ? `新規キャラクター「${name}」を作成し、${result.addedCount} 件の音声を参照音声に登録しました`
      : result.addedCount > 0
        ? `キャラクター「${name}」の参照音声に ${result.addedCount} 件追加しました`
        : `選んだ音声はすべて「${name}」に登録済みです`;
    onClose();
    if (onNavigateToCharacters && getNavigateAfterRegister()) {
      showToast(message, 'success');
      onNavigateToCharacters();
    } else {
      alert(message);
    }
  };

  return (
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
            onClick={onClose}
            style={{ padding: '4px', borderRadius: '50%' }}
          >
            <X size={15} />
          </button>
        </div>

        <div style={{ fontSize: '12px', color: 'var(--color-mist)' }}>{description}</div>

        <div>
          <div className="input-label" style={{ marginBottom: '6px' }}>登録先のキャラクター</div>
          <select
            className="styled-select"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          >
            {characters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.ref_wavs.length} 音声登録済み)
              </option>
            ))}
            <option value={NEW_CHARACTER_TARGET}>✨ 新規キャラクターとして作成</option>
          </select>
        </div>

        {target === NEW_CHARACTER_TARGET && (
          <div>
            <div className="input-label" style={{ marginBottom: '6px' }}>新しいキャラクターの名前</div>
            <input
              type="text"
              className="styled-input"
              placeholder="例: マイキャラ1"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              style={{ width: '100%' }}
              autoFocus
            />
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '8px' }}>
          <button type="button" className="btn-secondary" onClick={onClose}>
            キャンセル
          </button>
          <button type="button" className="btn-primary" onClick={handleRegister}>
            登録する
          </button>
        </div>
      </div>
    </div>
  );
};
