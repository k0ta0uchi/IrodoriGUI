import React from 'react';
import { Mic, Sparkles, Settings, History, Terminal, Users } from 'lucide-react';
import { SystemMonitor } from './SystemMonitor';

interface SidebarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  serverRunning: boolean;
}

export const Sidebar: React.FC<SidebarProps> = ({ activeTab, setActiveTab, serverRunning }) => {
  const navItems = [
    { id: 'tts', label: 'TTS / Voice Clone', icon: Mic },
    { id: 'voicedesign', label: 'VoiceDesign', icon: Sparkles },
    { id: 'characters', label: 'Characters', icon: Users },
    { id: 'settings', label: 'Settings', icon: Settings },
    { id: 'history', label: 'Audio History', icon: History },
    { id: 'logs', label: 'Console Logs', icon: Terminal },
  ];

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-icon">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 2v20M17 5v14M7 9v6M22 10v4M2 11v2"/>
          </svg>
        </div>
        <div className="brand-title">Irodori Studio</div>
        <div className="brand-version">v4.1</div>
      </div>

      <nav style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '2px', overflowY: 'auto' }}>
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              type="button"
              key={item.id}
              className={`nav-item ${activeTab === item.id ? 'active' : ''}`}
              onClick={() => setActiveTab(item.id)}
            >
              <Icon className="nav-icon" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Real-time Precision RAM & VRAM Monitor */}
      <SystemMonitor serverRunning={serverRunning} />
    </aside>
  );
};
