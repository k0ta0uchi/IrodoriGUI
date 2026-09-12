import React, { useState, useMemo } from 'react';
import { Search, Replace, X, Check, ArrowRight } from 'lucide-react';
import { TextSegment } from '../types';
import { findQueryMatches, replaceQueryInSegments } from '../utils/scriptSearchReplace';

interface SearchReplaceModalProps {
  isOpen: boolean;
  onClose: () => void;
  segments: TextSegment[];
  onApplyReplace: (updatedSegments: TextSegment[], count: number) => void;
}

export const SearchReplaceModal: React.FC<SearchReplaceModalProps> = ({
  isOpen,
  onClose,
  segments,
  onApplyReplace,
}) => {
  const [query, setQuery] = useState<string>('');
  const [replacement, setReplacement] = useState<string>('');

  const matches = useMemo(() => {
    return findQueryMatches(segments, query);
  }, [segments, query]);

  const totalMatchesCount = useMemo(() => {
    return matches.reduce((acc, m) => acc + m.count, 0);
  }, [matches]);

  if (!isOpen) return null;

  const handleReplaceAll = () => {
    if (!query) return;
    const { updatedSegments, replaceCount } = replaceQueryInSegments(segments, query, replacement);
    onApplyReplace(updatedSegments, replaceCount);
    onClose();
  };

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        background: 'rgba(8, 9, 10, 0.75)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        padding: '20px',
      }}
      onClick={onClose}
    >
      <div
        className="glass-panel"
        style={{
          width: '100%',
          maxWidth: '560px',
          padding: '24px',
          borderRadius: '12px',
          background: 'var(--color-obsidian)',
          border: '1px solid var(--color-graphite)',
          boxShadow: '0 20px 50px rgba(0, 0, 0, 0.6)',
          display: 'flex',
          flexDirection: 'column',
          gap: '18px',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '8px',
                background: 'rgba(56, 189, 248, 0.15)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#38bdf8',
              }}
            >
              <Replace size={18} />
            </div>
            <div>
              <h3 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--color-paper)', margin: 0 }}>
                台本テキストの一括検索・置換
              </h3>
              <p style={{ fontSize: '11.5px', color: 'var(--color-fog)', margin: 0 }}>
                台本全体のキーワードを一括で検出し、指定の文字列に置き換えます
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--color-fog)',
              cursor: 'pointer',
              padding: '4px',
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Inputs */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div>
            <label style={{ fontSize: '11.5px', color: 'var(--color-fog)', display: 'block', marginBottom: '4px' }}>
              検索する文字列
            </label>
            <div style={{ position: 'relative' }}>
              <input
                type="text"
                className="input-field"
                placeholder="置換したい単語や表現を入力..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoFocus
                style={{ width: '100%', paddingLeft: '32px', fontSize: '13px' }}
              />
              <Search
                size={14}
                style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-fog)' }}
              />
            </div>
          </div>

          <div>
            <label style={{ fontSize: '11.5px', color: 'var(--color-fog)', display: 'block', marginBottom: '4px' }}>
              置換後の文字列
            </label>
            <input
              type="text"
              className="input-field"
              placeholder="新しい文字列（空欄にすると削除）..."
              value={replacement}
              onChange={(e) => setReplacement(e.target.value)}
              style={{ width: '100%', fontSize: '13px' }}
            />
          </div>
        </div>

        {/* Search Results Summary & Preview */}
        <div
          style={{
            background: 'rgba(0, 0, 0, 0.25)',
            border: '1px solid rgba(255, 255, 255, 0.05)',
            borderRadius: '8px',
            padding: '12px',
            maxHeight: '180px',
            overflowY: 'auto',
          }}
        >
          {query.trim() === '' ? (
            <div style={{ fontSize: '12px', color: 'var(--color-fog)', textAlign: 'center', padding: '10px 0' }}>
              検索文字列を入力してください
            </div>
          ) : matches.length === 0 ? (
            <div style={{ fontSize: '12px', color: 'var(--color-fog)', textAlign: 'center', padding: '10px 0' }}>
              一致するセグメントは見つかりませんでした
            </div>
          ) : (
            <div>
              <div style={{ fontSize: '11.5px', color: '#38bdf8', fontWeight: 600, marginBottom: '8px' }}>
                {matches.length} 行で合計 {totalMatchesCount} 件の一致が見つかりました
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {matches.map((m) => {
                  const seg = segments[m.segmentIndex];
                  return (
                    <div
                      key={m.segmentId}
                      style={{
                        fontSize: '11.5px',
                        padding: '6px 8px',
                        background: 'rgba(255, 255, 255, 0.03)',
                        borderRadius: '4px',
                        borderLeft: '2px solid #38bdf8',
                      }}
                    >
                      <span style={{ color: 'var(--color-fog)', marginRight: '6px' }}>#{m.segmentIndex + 1}:</span>
                      <span style={{ color: 'var(--color-mist)' }}>{seg.text}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px' }}>
          <button type="button" className="btn-secondary" onClick={onClose} style={{ fontSize: '12px', padding: '6px 14px' }}>
            キャンセル
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={!query || totalMatchesCount === 0}
            onClick={handleReplaceAll}
            style={{ fontSize: '12px', padding: '6px 16px', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <Check size={14} />
            <span>すべて置換 ({totalMatchesCount}件)</span>
          </button>
        </div>
      </div>
    </div>
  );
};
