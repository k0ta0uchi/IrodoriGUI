import React from 'react';
import { HelpCircle, Keyboard, Moon, Sun } from 'lucide-react';
import { ServerStatus } from '../types';
import { AppTheme } from '../utils/theme';

interface HeaderProps {
  activeTab: string;
  status: ServerStatus;
  theme?: AppTheme;
  onToggleTheme?: () => void;
  onOpenTutorial?: () => void;
  onOpenIntegrationGuide?: () => void;
  onOpenShortcuts?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  status,
  theme = 'dark',
  onToggleTheme,
  onOpenTutorial,
  onOpenIntegrationGuide,
  onOpenShortcuts,
}) => {
  const getTabTitle = (tab: string) => {
    switch (tab) {
      case 'tts':
        return '音声合成 (TTS / Voice Clone)';
      case 'voicedesign':
        return '演技・声質デザイン (VoiceDesign)';
      case 'characters':
        return 'キャラクター管理 (VOICEVOX 話者)';
      case 'settings':
        return '環境設定 (Settings)';
      case 'history':
        return '生成履歴 (Audio History)';
      case 'logs':
        return 'システムログ (System Logs)';
      default:
        return 'Irodori-TTS Studio';
    }
  };

  return (
    <header className="header-bar">
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px' }}>
        <h1 className="page-title">{getTabTitle(activeTab)}</h1>
        <span style={{ fontSize: '11px', color: 'var(--color-ash)', fontWeight: 400 }}>
          Ultra High-Speed Desktop Engine
        </span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        {/* テーマ切替ボタン */}
        {onToggleTheme && (
          <button
            type="button"
            className="btn-secondary"
            onClick={onToggleTheme}
            style={{
              fontSize: '11.5px',
              padding: '4px 10px',
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
            }}
            title={theme === 'dark' ? 'ライトモードに切り替え' : 'ダークモードに切り替え'}
            aria-label={theme === 'dark' ? 'ライトモードに切り替え' : 'ダークモードに切り替え'}
          >
            {theme === 'dark' ? (
              <>
                <Sun size={13} style={{ color: '#f59e0b' }} />
                <span>ライト</span>
              </>
            ) : (
              <>
                <Moon size={13} style={{ color: 'var(--color-iris-violet)' }} />
                <span>ダーク</span>
              </>
            )}
          </button>
        )}

        {/* キーボードショートカット一覧ボタン */}
        {onOpenShortcuts && (
          <button
            type="button"
            className="btn-secondary"
            onClick={onOpenShortcuts}
            style={{
              fontSize: '11.5px',
              padding: '4px 10px',
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
            }}
            title="キーボードショートカット一覧を表示 (?)"
          >
            <Keyboard size={13} style={{ color: 'var(--color-signal-teal)' }} />
            <span>操作一覧</span>
          </button>
        )}

        {/* ガイドツアー呼び出しボタン */}
        {onOpenTutorial && (
          <button
            type="button"
            className="btn-secondary"
            onClick={onOpenTutorial}
            style={{
              fontSize: '11.5px',
              padding: '4px 10px',
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
            }}
            title="初回チュートリアルツアーを表示"
          >
            <HelpCircle size={13} style={{ color: 'var(--color-acid-lime)' }} />
            <span>ガイド</span>
          </button>
        )}

        {/* VOICEVOX 連携ステータスバッジ（クリックで外部連携ガイドモーダルを開く） */}
        <div
          className="server-badge"
          onClick={onOpenIntegrationGuide}
          style={{
            cursor: onOpenIntegrationGuide ? 'pointer' : 'default',
            userSelect: 'none',
            transition: 'border-color var(--transition-fast), background-color var(--transition-fast)',
          }}
          title={status.is_running ? 'クリックして YMM4・わんコメ連携ガイドを表示' : 'エンジン起動中...'}
        >
          <span className={`status-dot ${status.is_running ? 'online' : ''}`} />
          <span>
            {status.is_running ? (
              <>
                VOICEVOX Engine <span style={{ color: 'var(--color-pulse-green)', fontWeight: 600 }}>:50021</span>
              </>
            ) : (
              <span style={{ color: 'var(--color-ash)' }}>Engine Connecting...</span>
            )}
          </span>
        </div>
      </div>
    </header>
  );
};
