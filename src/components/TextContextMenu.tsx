import React, { useEffect, useRef, useState } from 'react';
import {
  Scissors,
  Copy,
  Clipboard,
  CheckSquare,
  Sparkles,
  Type,
  Quote,
  Languages,
  BookOpen,
  Play,
  Dices,
  Combine,
  Plus,
  Clock,
  VolumeX,
  Volume2,
  Trash2,
} from 'lucide-react';
import { cleanScriptText } from '../utils/textCleaner';
import { assistPunctuation } from '../utils/punctuationAssist';
import { addTrailingPeriod, removeTrailingPeriod } from '../utils/periodNormalizer';
import { stripOuterQuotes, wrapWithQuotes } from '../utils/quoteNormalizer';
import { cleanRubyFromText } from '../utils/rubyCleaner';

export interface ContextMenuTarget {
  x: number;
  y: number;
  field?: 'text' | 'caption' | 'globalCaption';
  segmentId?: string;
  segmentIndex?: number;
  selectedText: string;
  selectionStart: number;
  selectionEnd: number;
  fullText: string;
  textareaRef?: HTMLTextAreaElement | HTMLInputElement | null;
  hasAudio?: boolean;
  isMuted?: boolean;
  isLastSegment?: boolean;
}

export interface TextContextMenuProps {
  target: ContextMenuTarget | null;
  onClose: () => void;
  onUpdateText?: (newText: string, target: ContextMenuTarget) => void;
  onSynthesize?: (segmentId: string) => void;
  onSynthesizeNewSeed?: (segmentId: string) => void;
  onSplitSegment?: (segmentId: string) => void;
  onMergeWithNext?: (index: number) => void;
  onDuplicateSegment?: (index: number) => void;
  onInsertSegmentBelow?: (index: number) => void;
  onInsertSilenceBelow?: (index: number) => void;
  onToggleMute?: (segmentId: string) => void;
  onRemoveSegment?: (segmentId: string) => void;
  onOpenDictionaryWithWord?: (word: string) => void;
}

export const TextContextMenu: React.FC<TextContextMenuProps> = ({
  target,
  onClose,
  onUpdateText,
  onSynthesize,
  onSynthesizeNewSeed,
  onSplitSegment,
  onMergeWithNext,
  onDuplicateSegment,
  onInsertSegmentBelow,
  onInsertSilenceBelow,
  onToggleMute,
  onRemoveSegment,
  onOpenDictionaryWithWord,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });

  // 画面端クランプ（見切れ防止）
  useEffect(() => {
    if (!target) return;
    const padding = 12;
    let nextX = target.x;
    let nextY = target.y;

    if (menuRef.current) {
      const rect = menuRef.current.getBoundingClientRect();
      if (nextX + rect.width > window.innerWidth - padding) {
        nextX = Math.max(padding, window.innerWidth - rect.width - padding);
      }
      if (nextY + rect.height > window.innerHeight - padding) {
        nextY = Math.max(padding, window.innerHeight - rect.height - padding);
      }
    } else {
      if (nextX + 260 > window.innerWidth - padding) {
        nextX = Math.max(padding, window.innerWidth - 260 - padding);
      }
      if (nextY + 420 > window.innerHeight - padding) {
        nextY = Math.max(padding, window.innerHeight - 420 - padding);
      }
    }

    setPos({ x: nextX, y: nextY });
  }, [target]);

  // クリック外検知 & ESCキーで閉じる
  useEffect(() => {
    if (!target) return;

    const handleMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [target, onClose]);

  if (!target) return null;

  const hasSelection = target.selectedText.length > 0;
  const isSegmentText = target.field === 'text' && target.segmentId !== undefined && target.segmentIndex !== undefined;

  // --- クリップボード操作 ---
  const handleCut = async () => {
    const textToCut = hasSelection ? target.selectedText : target.fullText;
    try {
      await navigator.clipboard.writeText(textToCut);
    } catch {
      // Fallback
    }
    if (onUpdateText) {
      if (hasSelection) {
        const next =
          target.fullText.slice(0, target.selectionStart) +
          target.fullText.slice(target.selectionEnd);
        onUpdateText(next, target);
      } else {
        onUpdateText('', target);
      }
    }
    onClose();
  };

  const handleCopy = async () => {
    const textToCopy = hasSelection ? target.selectedText : target.fullText;
    try {
      await navigator.clipboard.writeText(textToCopy);
    } catch {
      // Fallback
    }
    onClose();
  };

  const handlePaste = async () => {
    try {
      const pasteText = await navigator.clipboard.readText();
      if (pasteText && onUpdateText) {
        const next =
          target.fullText.slice(0, target.selectionStart) +
          pasteText +
          target.fullText.slice(target.selectionEnd);
        onUpdateText(next, target);
      }
    } catch {
      // Clipboard read permission fallback
    }
    onClose();
  };

  const handleSelectAll = () => {
    if (target.textareaRef) {
      target.textareaRef.focus();
      target.textareaRef.select();
    }
    onClose();
  };

  // --- テキスト整形 ---
  const handleCleanText = () => {
    if (onUpdateText) {
      onUpdateText(cleanScriptText(target.fullText), target);
    }
    onClose();
  };

  const handlePunctuationAssist = () => {
    if (onUpdateText) {
      const res = assistPunctuation(target.fullText);
      onUpdateText(res.text, target);
    }
    onClose();
  };

  const handleTogglePeriod = () => {
    if (onUpdateText) {
      const text = target.fullText;
      const isEndsWithPeriod = text.trim().endsWith('。');
      const next = isEndsWithPeriod ? removeTrailingPeriod(text) : addTrailingPeriod(text);
      onUpdateText(next, target);
    }
    onClose();
  };

  const handleToggleQuotes = () => {
    if (onUpdateText) {
      const text = target.fullText;
      const trimmed = text.trim();
      const isQuoted =
        (trimmed.startsWith('「') && trimmed.endsWith('」')) ||
        (trimmed.startsWith('『') && trimmed.endsWith('』'));
      const next = isQuoted ? stripOuterQuotes(text) : wrapWithQuotes(text);
      onUpdateText(next, target);
    }
    onClose();
  };

  const handleRubyKeepReading = () => {
    if (onUpdateText) {
      onUpdateText(cleanRubyFromText(target.fullText, 'keep_reading'), target);
    }
    onClose();
  };

  const handleRubyKeepKanji = () => {
    if (onUpdateText) {
      onUpdateText(cleanRubyFromText(target.fullText, 'keep_kanji'), target);
    }
    onClose();
  };

  // 句点・鍵括弧の現在の状態
  const trimmed = target.fullText.trim();
  const hasPeriod = trimmed.endsWith('。');
  const isQuoted =
    (trimmed.startsWith('「') && trimmed.endsWith('」')) ||
    (trimmed.startsWith('『') && trimmed.endsWith('』'));

  return (
    <div
      ref={menuRef}
      className="context-menu-wrapper"
      style={{ left: `${pos.x}px`, top: `${pos.y}px` }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* 1. 基本編集・クリップボード */}
      <div className="context-menu-category">編集</div>
      <button
        type="button"
        className="context-menu-item"
        onClick={handleCut}
        title="選択テキストまたは全文を切り取り"
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Scissors size={13} style={{ color: 'var(--color-mist)' }} />
          <span>切り取り</span>
        </span>
        <span className="context-menu-shortcut">Ctrl+X</span>
      </button>

      <button
        type="button"
        className="context-menu-item"
        onClick={handleCopy}
        title="選択テキストまたは全文をコピー"
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Copy size={13} style={{ color: 'var(--color-mist)' }} />
          <span>コピー</span>
        </span>
        <span className="context-menu-shortcut">Ctrl+C</span>
      </button>

      <button
        type="button"
        className="context-menu-item"
        onClick={handlePaste}
        title="クリップボードからテキストを貼り付け"
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Clipboard size={13} style={{ color: 'var(--color-mist)' }} />
          <span>貼り付け</span>
        </span>
        <span className="context-menu-shortcut">Ctrl+V</span>
      </button>

      <button
        type="button"
        className="context-menu-item"
        onClick={handleSelectAll}
        title="テキストをすべて選択"
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <CheckSquare size={13} style={{ color: 'var(--color-mist)' }} />
          <span>すべて選択</span>
        </span>
        <span className="context-menu-shortcut">Ctrl+A</span>
      </button>

      {/* 2. 辞書登録（選択時のみ表示） */}
      {hasSelection && onOpenDictionaryWithWord && (
        <>
          <div className="context-menu-divider" />
          <div className="context-menu-category">辞書登録</div>
          <button
            type="button"
            className="context-menu-item"
            onClick={() => {
              onOpenDictionaryWithWord(target.selectedText.trim());
              onClose();
            }}
            title="選択した単語を単語辞書に新規登録"
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--color-acid-lime)' }}>
              <BookOpen size={13} />
              <span>
                「{target.selectedText.length > 8 ? `${target.selectedText.slice(0, 8)}…` : target.selectedText}」を辞書に登録
              </span>
            </span>
          </button>
        </>
      )}

      {/* 3. テキスト整形・補正 */}
      <div className="context-menu-divider" />
      <div className="context-menu-category">テキスト整形</div>

      <button
        type="button"
        className="context-menu-item"
        onClick={handleCleanText}
        title="全角半角正規化・余分な空白の除去"
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Sparkles size={13} style={{ color: 'var(--color-acid-lime)' }} />
          <span>表記クリーンアップ</span>
        </span>
      </button>

      <button
        type="button"
        className="context-menu-item"
        onClick={handlePunctuationAssist}
        title="長文の適切な位置に読点（、）を自動挿入して息継ぎを改善"
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Type size={13} style={{ color: 'var(--color-signal-teal)' }} />
          <span>読点（、）自動補正</span>
        </span>
      </button>

      <button
        type="button"
        className="context-menu-item"
        onClick={handleTogglePeriod}
        title={hasPeriod ? '文末の句点（。）を除去' : '文末に句点（。）を付与'}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ fontSize: '13px', fontWeight: 'bold', width: '13px', textAlign: 'center', color: 'var(--color-mist)' }}>。</span>
          <span>{hasPeriod ? '文末の句点を除去' : '文末に句点（。）を付与'}</span>
        </span>
      </button>

      <button
        type="button"
        className="context-menu-item"
        onClick={handleToggleQuotes}
        title={isQuoted ? '鍵括弧「」を除去' : '鍵括弧「」で囲む'}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Quote size={13} style={{ color: 'var(--color-mist)' }} />
          <span>{isQuoted ? '鍵括弧「」を除去' : '鍵括弧「」で囲む'}</span>
        </span>
      </button>

      <button
        type="button"
        className="context-menu-item"
        onClick={handleRubyKeepReading}
        title="ルビ注記（漢字《かんじ》）を読み仮名に置換"
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Languages size={13} style={{ color: 'var(--color-signal-teal)' }} />
          <span>ルビを読み仮名に置換</span>
        </span>
      </button>

      <button
        type="button"
        className="context-menu-item"
        onClick={handleRubyKeepKanji}
        title="ルビ注記を除去して漢字のみ残す"
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Languages size={13} style={{ color: 'var(--color-fog)' }} />
          <span>ルビを除去（漢字残し）</span>
        </span>
      </button>

      {/* 4. 台本セグメント操作（セグメント本文の場合） */}
      {isSegmentText && (
        <>
          <div className="context-menu-divider" />
          <div className="context-menu-category">台本行操作</div>

          {onSynthesize && (
            <button
              type="button"
              className="context-menu-item"
              onClick={() => {
                onSynthesize(target.segmentId!);
                onClose();
              }}
              title="この行の音声を合成"
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--color-paper)' }}>
                <Play size={13} style={{ color: 'var(--color-acid-lime)', fill: 'currentColor' }} />
                <span>この行を生成</span>
              </span>
              <span className="context-menu-shortcut">Ctrl+Enter</span>
            </button>
          )}

          {target.hasAudio && onSynthesizeNewSeed && (
            <button
              type="button"
              className="context-menu-item"
              onClick={() => {
                onSynthesizeNewSeed(target.segmentId!);
                onClose();
              }}
              title="シード値を変更して別テイクを生成"
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--accent-purple, #c084fc)' }}>
                <Dices size={13} />
                <span>別テイクを生成</span>
              </span>
            </button>
          )}

          {onSplitSegment && (
            <button
              type="button"
              className="context-menu-item"
              onClick={() => {
                onSplitSegment(target.segmentId!);
                onClose();
              }}
              title="句点や改行でこの行を新しい行へ分割"
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Scissors size={13} style={{ color: 'var(--color-signal-teal)' }} />
                <span>文末で区切る (行分割)</span>
              </span>
            </button>
          )}

          {!target.isLastSegment && onMergeWithNext && (
            <button
              type="button"
              className="context-menu-item"
              onClick={() => {
                onMergeWithNext(target.segmentIndex!);
                onClose();
              }}
              title="下の行の文章と結合して1つの行にします"
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Combine size={13} style={{ color: 'var(--color-mist)' }} />
                <span>下の行と結合</span>
              </span>
            </button>
          )}

          {onInsertSegmentBelow && (
            <button
              type="button"
              className="context-menu-item"
              onClick={() => {
                onInsertSegmentBelow(target.segmentIndex!);
                onClose();
              }}
              title="この行の直下に新しい行を追加"
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Plus size={13} style={{ color: 'var(--color-mist)' }} />
                <span>下に行を追加</span>
              </span>
            </button>
          )}

          {onInsertSilenceBelow && (
            <button
              type="button"
              className="context-menu-item"
              onClick={() => {
                onInsertSilenceBelow(target.segmentIndex!);
                onClose();
              }}
              title="この行の直下に無音(間/ポーズ)セグメントを挿入"
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--color-signal-teal)' }}>
                <Clock size={13} />
                <span>下に間(無音)を追加</span>
              </span>
            </button>
          )}

          {onDuplicateSegment && (
            <button
              type="button"
              className="context-menu-item"
              onClick={() => {
                onDuplicateSegment(target.segmentIndex!);
                onClose();
              }}
              title="この行を複製"
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Copy size={13} style={{ color: 'var(--color-mist)' }} />
                <span>この行を複製</span>
              </span>
            </button>
          )}

          {onToggleMute && (
            <button
              type="button"
              className="context-menu-item"
              onClick={() => {
                onToggleMute(target.segmentId!);
                onClose();
              }}
              title="この行のスキップ(ミュート)状態を切り替え"
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                {target.isMuted ? (
                  <>
                    <Volume2 size={13} style={{ color: 'var(--color-signal-teal)' }} />
                    <span>ミュート解除</span>
                  </>
                ) : (
                  <>
                    <VolumeX size={13} style={{ color: 'var(--color-fog)' }} />
                    <span>スキップ (ミュート)</span>
                  </>
                )}
              </span>
            </button>
          )}

          {onRemoveSegment && (
            <button
              type="button"
              className="context-menu-item"
              style={{ color: 'var(--color-coral-red)' }}
              onClick={() => {
                onRemoveSegment(target.segmentId!);
                onClose();
              }}
              title="この行を台本から削除"
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Trash2 size={13} />
                <span>この行を削除</span>
              </span>
            </button>
          )}
        </>
      )}
    </div>
  );
};
