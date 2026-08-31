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
        <h3 style={{ fontSize: '15px', fontWeight: 510, letterSpacing: '-0.012em', color: 'var(--color-paper)' }}>推論 & システム ログ</h3>
        <button type="button" className="btn-secondary" onClick={onClearLogs} style={{ padding: '4px 10px', fontSize: '11.5px' }}>
          ログを消去
        </button>
      </div>

      <div
        style={{
          flex: 1,
          background: 'var(--color-void)',
          border: '1px solid var(--color-graphite)',
          borderRadius: 'var(--radius-inputs)',
          padding: '12px',
          fontFamily: 'var(--font-mono)',
          fontSize: '12px',
          lineHeight: '1.6',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '4px',
        }}
      >
        {logs.length === 0 ? (
          <div style={{ color: 'var(--color-ash)' }}>ログメッセージはありません。</div>
        ) : (
          logs.map((log) => {
            let color = 'var(--color-mist)';
            if (log.level === 'error') color = 'var(--color-coral-red)';
            if (log.level === 'warn') color = '#fbbf24';
            if (log.level === 'success') color = 'var(--color-pulse-green)';

            return (
              <div key={log.id} style={{ color }}>
                <span style={{ color: 'var(--color-ash)', marginRight: '8px' }}>[{log.timestamp}]</span>
                <span>{log.message}</span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
