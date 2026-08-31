import React, { useEffect, useState } from 'react';
import { Cpu, HardDrive } from 'lucide-react';
import { SystemStats } from '../types';
import { invoke } from '@tauri-apps/api/core';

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
      } catch (ipcErr) {
        // Fallback to direct HTTP fetch
      }

      // 2. Direct HTTP fetch fallback to Python server
      try {
        const res = await fetch('http://127.0.0.1:50021/api/system_stats');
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

    // Immediate initial fetch
    fetchStats();

    // 2-second interval polling
    const interval = setInterval(fetchStats, 2000);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, []);

  // Helper to determine colorful gradient and glow based on usage percentage
  const getGradientAndColor = (percent: number) => {
    const p = Math.max(0, Math.min(100, isNaN(percent) ? 0 : percent));
    if (p < 50) {
      return {
        gradient: 'linear-gradient(90deg, #2563eb, #06b6d4)',
        textColor: '#38bdf8',
        shadow: 'rgba(6, 182, 212, 0.3)',
      };
    } else if (p < 75) {
      return {
        gradient: 'linear-gradient(90deg, #0ea5e9, #10b981)',
        textColor: '#34d399',
        shadow: 'rgba(16, 185, 129, 0.3)',
      };
    } else if (p < 88) {
      return {
        gradient: 'linear-gradient(90deg, #f59e0b, #ea580c)',
        textColor: '#fbbf24',
        shadow: 'rgba(245, 158, 11, 0.4)',
      };
    } else {
      return {
        gradient: 'linear-gradient(90deg, #ef4444, #b91c1c)',
        textColor: '#f87171',
        shadow: 'rgba(239, 68, 68, 0.5)',
      };
    }
  };

  const ramPercent = stats?.ram?.percent ?? 0;
  const ramUsed = stats?.ram?.used_gb ?? 0;
  const ramTotal = stats?.ram?.total_gb ?? 0;
  const ramFree = stats?.ram?.free_gb ?? 0;

  const ramStyle = getGradientAndColor(ramPercent);

  const hasGpu = stats?.vram?.has_gpu ?? false;
  const vramPercent = stats?.vram?.percent ?? 0;
  const vramUsed = stats?.vram?.used_gb ?? 0;
  const vramTotal = stats?.vram?.total_gb ?? 0;
  const vramFree = stats?.vram?.free_gb ?? 0;

  const vramStyle = hasGpu
    ? getGradientAndColor(vramPercent)
    : { gradient: '#475569', textColor: '#94a3b8', shadow: 'none' };

  return (
    <div
      style={{
        padding: '12px 14px',
        margin: '12px 6px 4px 6px',
        borderRadius: 'var(--radius-md)',
        background: 'rgba(11, 15, 25, 0.75)',
        backdropFilter: 'blur(8px)',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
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
          <span
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              fontWeight: 600,
              color: 'var(--text-secondary)',
            }}
          >
            <Cpu size={13} color={ramStyle.textColor} />
            RAM
          </span>
          <span style={{ fontWeight: 700, color: ramStyle.textColor, fontSize: '11px' }}>
            {ramTotal > 0 ? (
              <>
                {ramPercent}%{' '}
                <span style={{ fontWeight: 400, color: 'var(--text-muted)', fontSize: '10px' }}>
                  ({ramUsed} / {ramTotal} GB)
                </span>
              </>
            ) : (
              <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>読込中...</span>
            )}
          </span>
        </div>

        {/* RAM Progress Bar */}
        <div
          style={{
            height: '6px',
            borderRadius: '3px',
            background: 'rgba(255, 255, 255, 0.08)',
            overflow: 'hidden',
            position: 'relative',
          }}
        >
          <div
            style={{
              width: `${Math.min(100, Math.max(2, ramPercent))}%`,
              height: '100%',
              borderRadius: '3px',
              background: ramStyle.gradient,
              boxShadow: `0 0 8px ${ramStyle.shadow}`,
              transition: 'width 0.6s cubic-bezier(0.4, 0, 0.2, 1), background 0.6s ease',
            }}
          />
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', fontSize: '9.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
          {ramTotal > 0 ? `空き: ${ramFree} GB` : '空き容量を計算中...'}
        </div>
      </div>

      {/* VRAM Section */}
      {hasGpu ? (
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
            <span
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                fontWeight: 600,
                color: 'var(--text-secondary)',
              }}
            >
              <HardDrive size={13} color={vramStyle.textColor} />
              VRAM (GPU)
            </span>
            <span style={{ fontWeight: 700, color: vramStyle.textColor, fontSize: '11px' }}>
              {vramPercent}%{' '}
              <span style={{ fontWeight: 400, color: 'var(--text-muted)', fontSize: '10px' }}>
                ({vramUsed} / {vramTotal} GB)
              </span>
            </span>
          </div>

          {/* VRAM Progress Bar */}
          <div
            style={{
              height: '6px',
              borderRadius: '3px',
              background: 'rgba(255, 255, 255, 0.08)',
              overflow: 'hidden',
              position: 'relative',
            }}
          >
            <div
              style={{
                width: `${Math.min(100, Math.max(2, vramPercent))}%`,
                height: '100%',
                borderRadius: '3px',
                background: vramStyle.gradient,
                boxShadow: `0 0 8px ${vramStyle.shadow}`,
                transition: 'width 0.6s cubic-bezier(0.4, 0, 0.2, 1), background 0.6s ease',
              }}
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', fontSize: '9.5px', color: 'var(--text-muted)', marginTop: '2px' }}>
            空き: {vramFree} GB
          </div>
        </div>
      ) : (
        <div style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '4px' }}>
          <HardDrive size={12} />
          <span>{stats ? 'GPU (CUDA) 検出待機中' : 'システムリソース取得中...'}</span>
        </div>
      )}
    </div>
  );
};
