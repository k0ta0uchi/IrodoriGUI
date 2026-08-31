import React from 'react';
import { LogMessage } from '../types';

interface LogsViewProps {
  logs: LogMessage[];
  onClearLogs: () => void;
}

export const LogsView: React.FC<LogsViewProps> = ({ logs, onClearLogs }) => {
  return (
    <div className="glass-panel" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
        <h3 style={{ fontSize: '15px', fontWeight: 600 }}>推論 & システム ログ</h3>
        <button className="btn-secondary" onClick={onClearLogs} style={{ padding: '4px 10px', fontSize: '12px' }}>
          ログを消去
        </button>
      </div>

      <div
        style={{
          flex: 1,
          background: 'rgba(5, 7, 12, 0.8)',
          borderRadius: '8px',
          padding: '12px',
          fontFamily: 'monospace',
          fontSize: '13px',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
        }}
      >
        {logs.length === 0 ? (
          <div style={{ color: 'var(--text-muted)' }}>ログメッセージはありません。</div>
        ) : (
          logs.map((log) => {
            let color = '#d1d5db';
            if (log.level === 'error') color = '#f87171';
            if (log.level === 'warn') color = '#fbbf24';
            if (log.level === 'success') color = '#34d399';

            return (
              <div key={log.id} style={{ color }}>
                <span style={{ opacity: 0.6, marginRight: '8px' }}>[{log.timestamp}]</span>
                <span>{log.message}</span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
