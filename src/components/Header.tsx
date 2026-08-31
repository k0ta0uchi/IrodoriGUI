import React from 'react';
import { ServerStatus } from '../types';

interface HeaderProps {
  activeTab: string;
  status: ServerStatus;
}

export const Header: React.FC<HeaderProps> = ({ activeTab, status }) => {
  const getTabTitle = (tab: string) => {
    switch (tab) {
      case 'tts':
        return 'TTS / Voice Cloning';
      case 'voicedesign':
        return 'Multi-modal VoiceDesign';
      case 'characters':
        return 'Character Presets';
      case 'settings':
        return 'Model & Engine Settings';
      case 'history':
        return 'Audio History';
      case 'logs':
        return 'System Logs';
      default:
        return 'Irodori-TTS Studio';
    }
  };

  return (
    <header className="header-bar">
      <h1 className="page-title">{getTabTitle(activeTab)}</h1>
      <div className="server-badge">
        <span className={`status-dot ${status.is_running ? 'online' : ''}`} />
        <span>
          {status.is_running ? (
            <>VOICEVOX Engine <span style={{ color: 'var(--color-pulse-green)' }}>:50021</span></>
          ) : (
            <span style={{ color: 'var(--color-ash)' }}>Engine Connecting...</span>
          )}
        </span>
      </div>
    </header>
  );
};
