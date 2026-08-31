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
        return 'TTS & Voice Cloning';
      case 'voicedesign':
        return 'Multi-modal VoiceDesign';
      case 'characters':
        return 'Character Preset Manager';
      case 'settings':
        return 'Model & Inference Settings';
      case 'history':
        return 'Generated Audio History';
      case 'logs':
        return 'System & Python Logs';
      default:
        return 'Irodori-TTS Studio';
    }
  };

  return (
    <div className="header-bar">
      <div className="page-title">{getTabTitle(activeTab)}</div>
      <div className="server-badge">
        <span className={`status-dot ${status.is_running ? 'online' : ''}`} />
        <span>
          {status.is_running ? `Python Engine Connected (Port ${status.port})` : 'Connecting Engine...'}
        </span>
      </div>
    </div>
  );
};
