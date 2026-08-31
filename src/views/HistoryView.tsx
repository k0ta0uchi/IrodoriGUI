import React from 'react';
import { Trash2, Music } from 'lucide-react';
import { GenerationRecord } from '../types';
import { invoke } from '@tauri-apps/api/core';
import { save } from '@tauri-apps/plugin-dialog';

interface HistoryViewProps {
  history: GenerationRecord[];
  onDelete: (id: string) => void;
  onClear: () => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({ history, onDelete, onClear }) => {
  const handleSave = async (record: GenerationRecord) => {
    try {
      const targetPath = await save({
        defaultPath: `irodori_output_${record.id}.wav`,
        filters: [{ name: 'WAV Audio', extensions: ['wav'] }],
      });
      if (targetPath) {
        await invoke('copy_audio_file', {
          source: record.path,
          destination: targetPath,
        });
        alert('ファイルを保存しました: ' + targetPath);
      }
    } catch (err) {
      console.error(err);
      alert('保存エラー: ' + err);
    }
  };

  if (history.length === 0) {
    return (
      <div className="glass-panel" style={{ textAlign: 'center', padding: '40px', color: 'var(--text-secondary)' }}>
        <Music size={40} style={{ opacity: 0.5, marginBottom: '12px' }} />
        <div>生成された音声履歴がまだありません。</div>
      </div>
    );
  }

  return (
    <div className="glass-panel">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
        <h3 style={{ fontSize: '16px', fontWeight: 600 }}>生成音声履歴 ({history.length} 件)</h3>
        <button
          type="button"
          className="btn-secondary"
          style={{ fontSize: '12px', padding: '6px 12px', color: '#ef4444' }}
          onClick={() => {
            if (window.confirm('生成履歴をすべて削除しますか？')) {
              onClear();
            }
          }}
        >
          <Trash2 size={14} />
          <span>全件削除</span>
        </button>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {history.map((record, i) => {
          const date = record.timestamp
            ? new Date(record.timestamp).toLocaleString('ja-JP')
            : record.timestamp;
          return (
            <div key={record.id} className="candidate-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1, minWidth: 0 }}>
                <div style={{
                  width: '32px', height: '32px', borderRadius: '50%',
                  background: 'rgba(139, 92, 246, 0.2)', display: 'flex',
                  alignItems: 'center', justifyContent: 'center', color: '#a78bfa'
                }}>
                  <Music size={18} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: '14px' }}>
                    候補 #{i + 1}
                    {record.mode === 'voicedesign' && (
                      <span style={{ marginLeft: '8px', fontSize: '11px', color: 'var(--accent-purple)', background: 'rgba(139, 92, 246, 0.15)', padding: '2px 8px', borderRadius: '10px' }}>
                        VoiceDesign
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {record.text}
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{date}</div>
                </div>
              </div>

              <audio
                controls
                src={`http://127.0.0.1:50021/api/file?path=${encodeURIComponent(record.path)}`}
                style={{ width: '280px' }}
              >
                お使いのブラウザは audio 要素をサポートしていません。
              </audio>

              <button className="btn-secondary" onClick={() => handleSave(record)}>
                <span>保存</span>
              </button>

              <button
                type="button"
                style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', padding: '4px' }}
                onClick={() => onDelete(record.id)}
                title="この履歴を削除"
              >
                <Trash2 size={15} />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};