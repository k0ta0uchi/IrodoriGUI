import React, { useEffect, useState } from 'react';
import { Cpu, HardDrive } from 'lucide-react';
import { SystemStats } from '../types';
import { invoke } from '@tauri-apps/api/core';
import { getApiUrl } from '../utils/backendUrl';

interface SystemMonitorProps {
  serverRunning?: boolean;
}

export const SystemMonitor: React.FC<SystemMonitorProps> = () => {
  const [stats, setStats] = useState<SystemStats | null>(null);

  useEffect(() => {
    let isMounted = true;

    const fetchStats = async () => {
      // 1. Try Tauri native IPC first (instant Windows RAM + GPU VRAM)
      try {
        const data = await invoke<any>('fetch_system_stats');
        if (data && data.ram && isMounted) {
          setStats(data);
          return;
        }
      } catch {
        // Fallback to direct HTTP fetch
      }

      // 2. Direct HTTP fetch fallback to Python server
      try {
        const res = await fetch(getApiUrl('/api/system_stats'));
        if (res.ok) {
          const data = await res.json();
          if (data && data.ram && isMounted) {
            setStats(data);
          }
        }
      } catch {
        // Silently ignore during server restart
      }
    };

    fetchStats();
    const interval = setInterval(fetchStats, 2000);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, []);

  const ramPercent = stats?.ram?.percent ?? 0;
  const ramUsed = stats?.ram?.used_gb ?? 0;
  const ramTotal = stats?.ram?.total_gb ?? 0;

  const hasGpu = stats?.vram?.has_gpu ?? false;
  const vramPercent = stats?.vram?.percent ?? 0;
  const vramUsed = stats?.vram?.used_gb ?? 0;
  const vramTotal = stats?.vram?.total_gb ?? 0;

  const getBarColor = (percent: number) => {
    if (percent > 90) return 'var(--color-coral-red)';
    if (percent > 75) return '#fbbf24';
    return 'var(--color-pulse-green)';
  };

  return (
    <div
      style={{
        padding: '10px 12px',
        borderRadius: 'var(--radius-cards)',
        backgroundColor: 'var(--color-obsidian)',
        border: '1px solid var(--color-graphite)',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        marginTop: 'auto',
      }}
    >
      {/* RAM Section */}
      <div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '11px',
            marginBottom: '4px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', color: 'var(--color-fog)' }}>
            <Cpu size={12} style={{ color: 'var(--color-ash)' }} />
            <span>RAM</span>
          </div>
          <div style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--color-mist)' }}>
            <span>{ramUsed.toFixed(1)}</span>
            <span style={{ color: 'var(--color-ash)' }}> / {ramTotal.toFixed(1)} GB</span>
            <span style={{ marginLeft: '4px', color: getBarColor(ramPercent) }}>({ramPercent.toFixed(0)}%)</span>
          </div>
        </div>

        <div
          style={{
            width: '100%',
            height: '3px',
            borderRadius: 'var(--radius-pills)',
            backgroundColor: 'rgba(255, 255, 255, 0.05)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              width: `${Math.min(100, Math.max(0, ramPercent))}%`,
              height: '100%',
              backgroundColor: getBarColor(ramPercent),
              transition: 'width 0.3s ease',
            }}
          />
        </div>
      </div>

      {/* GPU VRAM Section */}
      <div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '11px',
            marginBottom: '4px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', color: 'var(--color-fog)' }}>
            <HardDrive size={12} style={{ color: 'var(--color-ash)' }} />
            <span>GPU VRAM</span>
          </div>
          <div style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--color-mist)' }}>
            {hasGpu ? (
              <>
                <span>{vramUsed.toFixed(2)}</span>
                <span style={{ color: 'var(--color-ash)' }}> / {vramTotal.toFixed(1)} GB</span>
                <span style={{ marginLeft: '4px', color: getBarColor(vramPercent) }}>({vramPercent.toFixed(0)}%)</span>
              </>
            ) : (
              <span style={{ color: 'var(--color-ash)' }}>N/A (CPU)</span>
            )}
          </div>
        </div>

        <div
          style={{
            width: '100%',
            height: '3px',
            borderRadius: 'var(--radius-pills)',
            backgroundColor: 'rgba(255, 255, 255, 0.05)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              width: `${hasGpu ? Math.min(100, Math.max(0, vramPercent)) : 0}%`,
              height: '100%',
              backgroundColor: hasGpu ? getBarColor(vramPercent) : 'var(--color-ash)',
              transition: 'width 0.3s ease',
            }}
          />
        </div>
      </div>
    </div>
  );
};
