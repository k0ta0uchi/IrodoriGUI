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
    <div className="sidebar" style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '16px 10px 12px 10px' }}>
      <div className="brand">
        <div className="brand-icon">彩</div>
        <div className="brand-title">Irodori-TTS</div>
      </div>

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px', overflowY: 'auto' }}>
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.id}
              className={`nav-item ${activeTab === item.id ? 'active' : ''}`}
              onClick={() => setActiveTab(item.id)}
            >
              <Icon className="nav-icon" />
              <span>{item.label}</span>
            </div>
          );
        })}
      </div>

      {/* Real-time Colorful RAM & VRAM Gauge Monitor */}
      <SystemMonitor serverRunning={serverRunning} />
    </div>
  );
};
