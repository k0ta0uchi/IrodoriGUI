import React, { useState, useEffect, useRef } from 'react';
import { Hash, X, CornerDownLeft, ArrowUp, ArrowDown } from 'lucide-react';

interface GotoLineModalProps {
  isOpen: boolean;
  totalLines: number;
  currentLineIndex: number; // 0-indexed
  onJump: (lineIndex: number) => void; // 0-indexed
  onClose: () => void;
}

export const GotoLineModal: React.FC<GotoLineModalProps> = ({
  isOpen,
  totalLines,
  currentLineIndex,
  onJump,
  onClose,
}) => {
  const [targetLine, setTargetLine] = useState<string>(String(currentLineIndex + 1));
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setTargetLine(String(currentLineIndex + 1));
      setTimeout(() => {
        if (inputRef.current) {
          inputRef.current.focus();
          inputRef.current.select();
        }
      }, 50);
    }
  }, [isOpen, currentLineIndex]);

  if (!isOpen) return null;

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const lineNum = parseInt(targetLine, 10);
    if (isNaN(lineNum) || lineNum < 1 || lineNum > totalLines) {
      alert(`1 から ${totalLines} までの行番号を入力してください。`);
      return;
    }
    onJump(lineNum - 1);
    onClose();
  };

  const handleQuickJump = (lineNum: number) => {
    onJump(lineNum - 1);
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
        zIndex: 1000,
        animation: 'fadeIn 0.15s ease',
      }}
      onClick={onClose}
    >
      <div
        className="glass-panel"
        style={{
          width: '360px',
          background: 'var(--color-carbon)',
          border: '1px solid var(--color-smoke)',
          boxShadow: 'var(--shadow-popup)',
          borderRadius: 'var(--radius-containers)',
          padding: '20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div
              style={{
                width: '28px',
                height: '28px',
                borderRadius: '6px',
                background: 'rgba(228, 242, 34, 0.12)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--color-acid-lime)',
              }}
            >
              <Hash size={16} />
            </div>
            <div>
              <h3 style={{ fontSize: '14px', fontWeight: 510, color: 'var(--color-paper)' }}>
                指定行へジャンプ
              </h3>
              <span style={{ fontSize: '11px', color: 'var(--color-fog)' }}>
                全 {totalLines} 行中 (1 〜 {totalLines})
              </span>
            </div>
          </div>
          <button
            type="button"
            className="btn-secondary"
            onClick={onClose}
            style={{ padding: '4px', border: 'none', background: 'transparent' }}
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', gap: '8px' }}>
            <input
              ref={inputRef}
              type="number"
              min={1}
              max={totalLines}
              value={targetLine}
              onChange={(e) => setTargetLine(e.target.value)}
              className="styled-input"
              style={{
                fontSize: '15px',
                fontFamily: 'var(--font-mono)',
                padding: '8px 12px',
                flex: 1,
              }}
              placeholder={`1 〜 ${totalLines}`}
            />
            <button
              type="submit"
              className="btn-primary"
              style={{ padding: '0 16px', display: 'flex', alignItems: 'center', gap: '4px' }}
            >
              <CornerDownLeft size={14} />
              <span>移動</span>
            </button>
          </div>

          {/* クイックジャンプチップ */}
          <div style={{ display: 'flex', gap: '6px' }}>
            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: '11px', padding: '3px 8px', flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '3px' }}
              onClick={() => handleQuickJump(1)}
              title="台本の最初の行へ移動"
            >
              <ArrowUp size={11} />
              <span>先頭 (1)</span>
            </button>
            {totalLines > 2 && (
              <button
                type="button"
                className="btn-secondary"
                style={{ fontSize: '11px', padding: '3px 8px', flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                onClick={() => handleQuickJump(Math.round(totalLines / 2))}
                title="台本の中間行へ移動"
              >
                <span>中間 ({Math.round(totalLines / 2)})</span>
              </button>
            )}
            <button
              type="button"
              className="btn-secondary"
              style={{ fontSize: '11px', padding: '3px 8px', flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '3px' }}
              onClick={() => handleQuickJump(totalLines)}
              title="台本の末尾行へ移動"
            >
              <ArrowDown size={11} />
              <span>末尾 ({totalLines})</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
