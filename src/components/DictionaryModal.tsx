import React, { useState, useEffect } from 'react';
import { X, Plus, Trash2, BookOpen, Check, HelpCircle } from 'lucide-react';
import { DictEntry, saveDictionary } from '../utils/dictionary';

interface DictionaryModalProps {
  isOpen: boolean;
  onClose: () => void;
  entries: DictEntry[];
  setEntries: React.Dispatch<React.SetStateAction<DictEntry[]>>;
  initialWord?: string;
}

export const DictionaryModal: React.FC<DictionaryModalProps> = ({
  isOpen,
  onClose,
  entries,
  setEntries,
  initialWord,
}) => {
  const [newWord, setNewWord] = useState('');
  const [newReading, setNewReading] = useState('');

  useEffect(() => {
    if (isOpen && initialWord) {
      setNewWord(initialWord);
    }
  }, [isOpen, initialWord]);

  if (!isOpen) return null;

  const handleAdd = () => {
    if (!newWord.trim() || !newReading.trim()) return;
    const newEntry: DictEntry = {
      id: 'dict_' + Date.now(),
      word: newWord.trim(),
      reading: newReading.trim(),
      enabled: true,
    };
    const updated = [newEntry, ...entries];
    setEntries(updated);
    saveDictionary(updated);
    setNewWord('');
    setNewReading('');
  };

  const handleToggle = (id: string) => {
    const updated = entries.map((e) => (e.id === id ? { ...e, enabled: !e.enabled } : e));
    setEntries(updated);
    saveDictionary(updated);
  };

  const handleDelete = (id: string) => {
    const updated = entries.filter((e) => e.id !== id);
    setEntries(updated);
    saveDictionary(updated);
  };

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.75)',
        backdropFilter: 'blur(8px)',
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
      }}
      onClick={onClose}
    >
      <div
        className="glass-panel"
        style={{
          width: '560px',
          maxWidth: '100%',
          maxHeight: '85vh',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
          padding: '20px',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <BookOpen size={18} style={{ color: 'var(--color-acid-lime)' }} />
            <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: 'var(--color-paper)' }}>
              カスタム発音・単語読み替え辞書
            </h3>
            <span className="badge badge-green" style={{ fontSize: '10.5px' }}>
              {entries.filter((e) => e.enabled).length} 件有効
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'none', border: 'none', color: 'var(--color-fog)', cursor: 'pointer' }}
          >
            <X size={18} />
          </button>
        </div>

        <div style={{ fontSize: '12px', color: 'var(--color-mist)', lineHeight: 1.5 }}>
          台本テキストに含まれる単語を、音声合成の直前に指定した「よみ」に自動変換します。
          （台本上の漢字や英語表記を崩さずに、正しい発音で読み上げさせることができます）
        </div>

        {/* Add Entry Form */}
        <div
          style={{
            background: 'var(--color-obsidian)',
            padding: '12px',
            borderRadius: 'var(--radius-inputs)',
            border: '1px solid var(--color-graphite)',
            display: 'flex',
            gap: '8px',
            alignItems: 'center',
          }}
        >
          <input
            type="text"
            className="styled-input"
            placeholder="対象単語 (例: YMM4, 紡乃)"
            value={newWord}
            onChange={(e) => setNewWord(e.target.value)}
            style={{ flex: 1, fontSize: '12px' }}
          />
          <span style={{ color: 'var(--color-fog)' }}>→</span>
          <input
            type="text"
            className="styled-input"
            placeholder="よみ (例: ワイエムエムフォー)"
            value={newReading}
            onChange={(e) => setNewReading(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
            style={{ flex: 1, fontSize: '12px' }}
          />
          <button
            type="button"
            className="btn-primary"
            onClick={handleAdd}
            disabled={!newWord.trim() || !newReading.trim()}
            style={{ fontSize: '12px', padding: '6px 14px' }}
          >
            <Plus size={13} />
            <span>追加</span>
          </button>
        </div>

        {/* Entry List */}
        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '350px' }}>
          {entries.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '30px', color: 'var(--color-fog)', fontSize: '12.5px' }}>
              登録されている単語はありません
            </div>
          ) : (
            entries.map((entry) => (
              <div
                key={entry.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 12px',
                  background: entry.enabled ? 'rgba(255, 255, 255, 0.03)' : 'rgba(0, 0, 0, 0.2)',
                  border: '1px solid var(--color-graphite)',
                  borderRadius: 'var(--radius-buttons)',
                  opacity: entry.enabled ? 1 : 0.5,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1 }}>
                  <input
                    type="checkbox"
                    checked={entry.enabled}
                    onChange={() => handleToggle(entry.id)}
                    style={{ accentColor: 'var(--color-acid-lime)', cursor: 'pointer' }}
                    title={entry.enabled ? '有効' : '無効'}
                  />
                  <span style={{ fontSize: '12.5px', fontWeight: 590, color: 'var(--color-paper)', minWidth: '90px' }}>
                    {entry.word}
                  </span>
                  <span style={{ fontSize: '11px', color: 'var(--color-fog)' }}>→</span>
                  <span style={{ fontSize: '12.5px', color: 'var(--color-acid-lime)', fontFamily: 'var(--font-mono)' }}>
                    {entry.reading}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => handleDelete(entry.id)}
                  style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', padding: '4px' }}
                  title="削除"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" className="btn-secondary" onClick={onClose} style={{ fontSize: '12px', padding: '6px 16px' }}>
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
};
