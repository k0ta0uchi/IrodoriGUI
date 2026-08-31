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
      <div className="glass-panel" style={{ textAlign: 'center', padding: '36px', color: 'var(--color-ash)' }}>
        <Music size={32} style={{ opacity: 0.4, marginBottom: '8px' }} />
        <div style={{ fontSize: '13px' }}>生成された音声履歴がまだありません。</div>
      </div>
    );
  }

  return (
    <div className="glass-panel">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
        <h3 style={{ fontSize: '15px', fontWeight: 510, letterSpacing: '-0.012em', color: 'var(--color-paper)' }}>
          生成音声履歴 ({history.length} 件)
        </h3>
        <button
          type="button"
          className="btn-secondary"
          style={{ fontSize: '11.5px', padding: '4px 10px', color: 'var(--color-coral-red)', borderColor: 'rgba(235, 87, 87, 0.3)' }}
          onClick={() => {
            if (window.confirm('生成履歴をすべて削除しますか？')) {
              onClear();
            }
          }}
        >
          <Trash2 size={13} />
          <span>全件削除</span>
        </button>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {history.map((record, i) => {
          const date = record.timestamp
            ? new Date(record.timestamp).toLocaleString('ja-JP')
            : record.timestamp;
          return (
            <div key={record.id} className="candidate-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: 0 }}>
                <div style={{
                  width: '28px', height: '28px', borderRadius: 'var(--radius-buttons)',
                  background: 'rgba(255, 255, 255, 0.05)', display: 'flex',
                  alignItems: 'center', justifyContent: 'center', color: 'var(--color-fog)'
                }}>
                  <Music size={15} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 510, fontSize: '13px', color: 'var(--color-paper)' }}>
                    候補 #{i + 1}
                    {record.mode === 'voicedesign' && (
                      <span className="badge badge-violet" style={{ marginLeft: '6px' }}>
                        VoiceDesign
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--color-mist)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {record.text}
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--color-ash)', fontFamily: 'var(--font-mono)' }}>{date}</div>
                </div>
              </div>

              <audio
                controls
                src={`http://127.0.0.1:50021/api/file?path=${encodeURIComponent(record.path)}`}
                style={{ width: '260px' }}
              >
                お使いのブラウザは audio 要素をサポートしていません。
              </audio>

              <div style={{ display: 'flex', gap: '6px', marginLeft: '10px' }}>
                <button type="button" className="btn-secondary" style={{ padding: '4px 10px', fontSize: '12px' }} onClick={() => handleSave(record)}>
                  <span>保存</span>
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ padding: '4px 8px', color: 'var(--color-coral-red)' }}
                  onClick={() => onDelete(record.id)}
                  title="削除"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};