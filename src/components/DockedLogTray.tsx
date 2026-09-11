import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Terminal,
  ChevronUp,
  ChevronDown,
  Search,
  Copy,
  Check,
  Trash2,
  ArrowDownCircle,
  X,
  AlertCircle,
  AlertTriangle,
  Info,
  Bug,
  Download,
} from 'lucide-react';
import { LogMessage } from '../types';

interface DockedLogTrayProps {
  logs: LogMessage[];
  onClearLogs: () => void;
}

const STORAGE_KEY_HEIGHT = 'irodori_log_tray_height';
const STORAGE_KEY_EXPANDED = 'irodori_log_tray_expanded';

export const DockedLogTray: React.FC<DockedLogTrayProps> = ({ logs, onClearLogs }) => {
  // Height & Expand state
  const [isExpanded, setIsExpanded] = useState<boolean>(() => {
    return localStorage.getItem(STORAGE_KEY_EXPANDED) === 'true';
  });
  const [trayHeight, setTrayHeight] = useState<number>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_HEIGHT);
    return saved ? Math.max(140, Math.min(600, parseInt(saved, 10))) : 240;
  });

  // Search & Filter state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeLevel, setActiveLevel] = useState<'all' | 'info' | 'warn' | 'error' | 'debug'>('all');
  const [autoScroll, setAutoScroll] = useState<boolean>(true);
  const [copied, setCopied] = useState<boolean>(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const isDraggingRef = useRef<boolean>(false);
  const startYRef = useRef<number>(0);
  const startHeightRef = useRef<number>(trayHeight);

  // Auto-save expand state
  const toggleExpanded = () => {
    setIsExpanded((prev) => {
      const next = !prev;
      localStorage.setItem(STORAGE_KEY_EXPANDED, String(next));
      return next;
    });
  };

  // Keyboard shortcut: Ctrl + ` or Ctrl + L to toggle log tray
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === '`' || e.key === 'l' || e.key === 'L')) {
        // Only if not focused in another text input
        const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
        if (tag !== 'input' && tag !== 'textarea') {
          e.preventDefault();
          toggleExpanded();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Drag resize handlers
  const handleMouseDownResize = (e: React.MouseEvent) => {
    e.preventDefault();
    isDraggingRef.current = true;
    startYRef.current = e.clientY;
    startHeightRef.current = trayHeight;

    const handleMouseMove = (ev: MouseEvent) => {
      if (!isDraggingRef.current) return;
      const deltaY = startYRef.current - ev.clientY;
      const maxAllowed = Math.floor(window.innerHeight * 0.75);
      const newHeight = Math.max(140, Math.min(maxAllowed, startHeightRef.current + deltaY));
      setTrayHeight(newHeight);
      localStorage.setItem(STORAGE_KEY_HEIGHT, String(newHeight));
    };

    const handleMouseUp = () => {
      isDraggingRef.current = false;
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  // Auto scroll to bottom on new logs
  useEffect(() => {
    if (isExpanded && autoScroll && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [logs, isExpanded, autoScroll]);

  // Counts of errors and warnings
  const counts = useMemo(() => {
    let error = 0;
    let warn = 0;
    let debug = 0;
    let info = 0;
    for (const l of logs) {
      if (l.level === 'error') error++;
      else if (l.level === 'warn') warn++;
      else if (l.level === 'debug') debug++;
      else info++;
    }
    return { error, warn, debug, info, total: logs.length };
  }, [logs]);

  // Filtered logs
  const filteredLogs = useMemo(() => {
    return logs.filter((log) => {
      if (activeLevel !== 'all') {
        if (activeLevel === 'info' && log.level !== 'info' && log.level !== 'success') return false;
        if (activeLevel === 'warn' && log.level !== 'warn') return false;
        if (activeLevel === 'error' && log.level !== 'error') return false;
        if (activeLevel === 'debug' && log.level !== 'debug') return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return log.message.toLowerCase().includes(q) || log.timestamp.includes(q);
      }
      return true;
    });
  }, [logs, activeLevel, searchQuery]);

  // Copy filtered logs
  const handleCopyLogs = () => {
    const text = filteredLogs
      .map((l) => `[${l.timestamp}] [${l.level.toUpperCase()}] ${l.message}`)
      .join('\n');
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  // Download log file
  const handleDownloadLogFile = () => {
    const text = logs
      .map((l) => `[${l.timestamp}] [${l.level.toUpperCase()}] ${l.message}`)
      .join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `irodori_log_${new Date().toISOString().replace(/[:.]/g, '-')}.log`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const latestLog = logs[logs.length - 1];

  const getLevelColor = (level: string) => {
    switch (level) {
      case 'error':
        return { text: '#ef4444', bg: 'rgba(239, 68, 68, 0.15)', border: 'rgba(239, 68, 68, 0.3)' };
      case 'warn':
        return { text: '#f59e0b', bg: 'rgba(245, 158, 11, 0.15)', border: 'rgba(245, 158, 11, 0.3)' };
      case 'debug':
        return { text: '#c084fc', bg: 'rgba(192, 132, 252, 0.15)', border: 'rgba(192, 132, 252, 0.3)' };
      case 'success':
        return { text: '#4ade80', bg: 'rgba(74, 222, 128, 0.15)', border: 'rgba(74, 222, 128, 0.3)' };
      default:
        return { text: '#60a5fa', bg: 'rgba(96, 165, 250, 0.12)', border: 'rgba(96, 165, 250, 0.25)' };
    }
  };

  return (
    <div
      style={{
        position: 'sticky',
        bottom: 0,
        left: 0,
        right: 0,
        zIndex: 9000,
        background: 'var(--color-obsidian)',
        borderTop: '1px solid var(--color-graphite)',
        boxShadow: isExpanded ? '0 -8px 32px rgba(0, 0, 0, 0.75)' : 'none',
        display: 'flex',
        flexDirection: 'column',
        transition: isDraggingRef.current ? 'none' : 'height 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
      }}
    >
      {/* Drag Resize Handle (Visible only when expanded) */}
      {isExpanded && (
        <div
          onMouseDown={handleMouseDownResize}
          style={{
            height: '6px',
            width: '100%',
            cursor: 'row-resize',
            background: 'transparent',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            userSelect: 'none',
          }}
          title="ドラッグして高さを調整"
        >
          <div
            style={{
              width: '40px',
              height: '3px',
              borderRadius: '2px',
              background: 'rgba(255, 255, 255, 0.2)',
              transition: 'background 0.15s ease',
            }}
          />
        </div>
      )}

      {/* Docked Bar Header (Always visible at the bottom) */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '5px 14px',
          height: '34px',
          background: isExpanded ? 'rgba(0, 0, 0, 0.4)' : 'transparent',
          borderBottom: isExpanded ? '1px solid var(--color-graphite)' : 'none',
          userSelect: 'none',
        }}
      >
        {/* Left: Terminal Icon, Title & Badges & Preview */}
        <div
          onClick={toggleExpanded}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            cursor: 'pointer',
            flex: 1,
            minWidth: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
            <Terminal size={14} style={{ color: isExpanded ? 'var(--accent-purple)' : 'var(--color-fog)' }} />
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--color-paper)' }}>
              システムログ
            </span>

            {/* Error badge */}
            {counts.error > 0 && (
              <span
                style={{
                  fontSize: '10.5px',
                  padding: '1px 6px',
                  borderRadius: '10px',
                  background: 'rgba(239, 68, 68, 0.2)',
                  color: '#ef4444',
                  fontWeight: 600,
                  border: '1px solid rgba(239, 68, 68, 0.4)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '3px',
                }}
              >
                <AlertCircle size={10} />
                {counts.error}
              </span>
            )}

            {/* Warn badge */}
            {counts.warn > 0 && (
              <span
                style={{
                  fontSize: '10.5px',
                  padding: '1px 6px',
                  borderRadius: '10px',
                  background: 'rgba(245, 158, 11, 0.2)',
                  color: '#f59e0b',
                  fontWeight: 600,
                  border: '1px solid rgba(245, 158, 11, 0.4)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '3px',
                }}
              >
                <AlertTriangle size={10} />
                {counts.warn}
              </span>
            )}
          </div>

          {/* Latest line preview (collapsed mode only) */}
          {!isExpanded && latestLog && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '11.5px',
                color: 'var(--color-mist)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                fontFamily: 'var(--font-mono)',
                opacity: 0.85,
                marginLeft: '8px',
              }}
            >
              <span style={{ color: getLevelColor(latestLog.level).text }}>
                [{latestLog.level.toUpperCase()}]
              </span>
              <span>{latestLog.message}</span>
            </div>
          )}
        </div>

        {/* Right: Shortcut hint & Toggle Chevron */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
          <span style={{ fontSize: '10.5px', color: 'var(--color-ash)', fontFamily: 'var(--font-mono)' }}>
            Ctrl + `
          </span>
          <button
            type="button"
            onClick={toggleExpanded}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--color-fog)',
              cursor: 'pointer',
              padding: '4px',
              display: 'flex',
              alignItems: 'center',
            }}
            title={isExpanded ? 'ログを折りたたむ' : 'ログを展開する'}
          >
            {isExpanded ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
          </button>
        </div>
      </div>

      {/* Expanded Body Panel */}
      {isExpanded && (
        <div style={{ height: `${trayHeight}px`, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          {/* Controls Bar: Search, Filters & Actions */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '8px 14px',
              background: 'rgba(0, 0, 0, 0.25)',
              borderBottom: '1px solid rgba(255, 255, 255, 0.05)',
              gap: '10px',
              flexWrap: 'wrap',
            }}
          >
            {/* Search Input */}
            <div style={{ position: 'relative', width: '220px' }}>
              <Search
                size={13}
                style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-fog)' }}
              />
              <input
                type="text"
                placeholder="ログを検索..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{
                  width: '100%',
                  height: '28px',
                  paddingLeft: '30px',
                  paddingRight: '24px',
                  fontSize: '11.5px',
                  background: 'var(--color-surface)',
                  border: '1px solid var(--color-graphite)',
                  borderRadius: '4px',
                  color: 'var(--color-paper)',
                }}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  style={{
                    position: 'absolute',
                    right: '6px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--color-mist)',
                    cursor: 'pointer',
                    padding: '2px',
                  }}
                >
                  <X size={12} />
                </button>
              )}
            </div>

            {/* Level Filter Pills */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              {[
                { id: 'all', label: `ALL (${counts.total})` },
                { id: 'info', label: `INFO (${counts.info})`, color: '#60a5fa' },
                { id: 'warn', label: `WARN (${counts.warn})`, color: '#f59e0b' },
                { id: 'error', label: `ERROR (${counts.error})`, color: '#ef4444' },
                { id: 'debug', label: `DEBUG (${counts.debug})`, color: '#c084fc' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveLevel(tab.id as any)}
                  style={{
                    padding: '2px 8px',
                    fontSize: '10.5px',
                    fontFamily: 'var(--font-mono)',
                    fontWeight: 600,
                    borderRadius: '4px',
                    border: activeLevel === tab.id ? '1px solid var(--accent-purple)' : '1px solid var(--color-graphite)',
                    background: activeLevel === tab.id ? 'rgba(168, 85, 247, 0.2)' : 'var(--color-surface)',
                    color: activeLevel === tab.id ? '#ffffff' : (tab.color || 'var(--color-mist)'),
                    cursor: 'pointer',
                  }}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Action Tools */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginLeft: 'auto' }}>
              {/* Auto Scroll Toggle */}
              <button
                type="button"
                onClick={() => setAutoScroll(!autoScroll)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '3px 8px',
                  fontSize: '11px',
                  borderRadius: '4px',
                  border: autoScroll ? '1px solid var(--accent-purple)' : '1px solid var(--color-graphite)',
                  background: autoScroll ? 'rgba(168, 85, 247, 0.15)' : 'var(--color-surface)',
                  color: autoScroll ? 'var(--accent-purple)' : 'var(--color-mist)',
                  cursor: 'pointer',
                }}
                title={autoScroll ? '自動スクロール有効' : '自動スクロール無効'}
              >
                <ArrowDownCircle size={12} />
                <span>自動追従</span>
              </button>

              {/* Copy Filtered Logs */}
              <button
                type="button"
                onClick={handleCopyLogs}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '3px 8px',
                  fontSize: '11px',
                  borderRadius: '4px',
                  border: '1px solid var(--color-graphite)',
                  background: 'var(--color-surface)',
                  color: copied ? '#4ade80' : 'var(--color-paper)',
                  cursor: 'pointer',
                }}
                title="表示中のログをクリップボードにコピー"
              >
                {copied ? <Check size={12} /> : <Copy size={12} />}
                <span>{copied ? 'コピー完了' : 'コピー'}</span>
              </button>

              {/* Download log file */}
              <button
                type="button"
                onClick={handleDownloadLogFile}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '3px 8px',
                  fontSize: '11px',
                  borderRadius: '4px',
                  border: '1px solid var(--color-graphite)',
                  background: 'var(--color-surface)',
                  color: 'var(--color-paper)',
                  cursor: 'pointer',
                }}
                title="ログファイル (.log) を保存"
              >
                <Download size={12} />
              </button>

              {/* Clear Logs */}
              <button
                type="button"
                onClick={onClearLogs}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '3px 8px',
                  fontSize: '11px',
                  borderRadius: '4px',
                  border: '1px solid rgba(239, 68, 68, 0.3)',
                  background: 'var(--color-surface)',
                  color: 'var(--color-coral-red)',
                  cursor: 'pointer',
                }}
                title="ログを消去"
              >
                <Trash2 size={12} />
                <span>クリア</span>
              </button>
            </div>
          </div>

          {/* Log Output Console Stream */}
          <div
            ref={scrollRef}
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '10px 14px',
              fontFamily: 'var(--font-mono)',
              fontSize: '11.5px',
              lineHeight: 1.5,
              background: 'rgba(0, 0, 0, 0.5)',
              display: 'flex',
              flexDirection: 'column',
              gap: '2px',
            }}
          >
            {filteredLogs.length === 0 ? (
              <div style={{ color: 'var(--color-ash)', textAlign: 'center', padding: '30px 0' }}>
                ログがありません
              </div>
            ) : (
              filteredLogs.map((log) => {
                const color = getLevelColor(log.level);
                return (
                  <div
                    key={log.id}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '8px',
                      wordBreak: 'break-all',
                      padding: '1px 0',
                    }}
                  >
                    {/* Timestamp */}
                    <span style={{ color: 'var(--color-ash)', flexShrink: 0 }}>
                      {log.timestamp}
                    </span>

                    {/* Level Badge */}
                    <span
                      style={{
                        padding: '0 5px',
                        borderRadius: '3px',
                        fontSize: '10px',
                        fontWeight: 700,
                        color: color.text,
                        background: color.bg,
                        border: `1px solid ${color.border}`,
                        flexShrink: 0,
                      }}
                    >
                      {log.level.toUpperCase()}
                    </span>

                    {/* Log Message Text */}
                    <span
                      style={{
                        color: log.level === 'error' ? '#fca5a5' : log.level === 'warn' ? '#fde047' : log.level === 'debug' ? '#e9d5ff' : 'var(--color-mist)',
                        flex: 1,
                      }}
                    >
                      {log.message}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
