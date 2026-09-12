import React, { useState } from 'react';
import { Download, Play, Music, Repeat } from 'lucide-react';
import { CandidateAudio } from '../types';
import { invoke } from '@tauri-apps/api/core';
import { save } from '@tauri-apps/plugin-dialog';

interface AudioPlayerProps {
  candidate: CandidateAudio;
  index: number;
}

export const AudioPlayer: React.FC<AudioPlayerProps> = ({ candidate, index }) => {
  const [isLoop, setIsLoop] = useState<boolean>(false);
  // Use Python server audio endpoint for universal cross-platform playback
  const audioSrc = `http://127.0.0.1:50021/api/file?path=${encodeURIComponent(candidate.path)}`;

  const handleSave = async () => {
    try {
      const targetPath = await save({
        defaultPath: `irodori_output_cand${index + 1}.wav`,
        filters: [{ name: 'WAV Audio', extensions: ['wav'] }],
      });
      if (targetPath) {
        await invoke('copy_audio_file', {
          source: candidate.path,
          destination: targetPath,
        });
        alert('ファイルを保存しました: ' + targetPath);
      }
    } catch (err) {
      console.error(err);
      alert('保存エラー: ' + err);
    }
  };

  return (
    <div className="candidate-card">
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        <div style={{
          width: '32px', height: '32px', borderRadius: '50%',
          background: 'rgba(139, 92, 246, 0.2)', display: 'flex',
          alignItems: 'center', justifyContent: 'center', color: '#a78bfa'
        }}>
          <Music size={18} />
        </div>
        <div>
          <div style={{ fontWeight: 600, fontSize: '14px' }}>候補 #{index + 1}</div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{candidate.timestamp}</div>
        </div>
      </div>

      <audio controls loop={isLoop} src={audioSrc} style={{ width: '280px' }}>
        お使いのブラウザは audio 要素をサポートしていません。
      </audio>

      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => setIsLoop(!isLoop)}
          style={{
            borderColor: isLoop ? 'var(--color-signal-teal)' : undefined,
            color: isLoop ? 'var(--color-signal-teal)' : undefined,
            background: isLoop ? 'rgba(0, 245, 212, 0.12)' : undefined,
          }}
          title={isLoop ? 'ループ再生中（クリックで解除）' : 'ループ再生（繰り返し試聴）'}
        >
          <Repeat size={14} />
          <span>{isLoop ? 'ループ中' : 'ループ'}</span>
        </button>

        <button className="btn-secondary" onClick={handleSave}>
          <Download size={15} />
          <span>保存</span>
        </button>
      </div>
    </div>
  );
};
