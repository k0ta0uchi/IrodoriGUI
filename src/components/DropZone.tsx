import React, { useState, useEffect, useRef } from 'react';
import { UploadCloud } from 'lucide-react';
import { getCurrentWindow } from '@tauri-apps/api/window';

interface DropZoneProps {
  onFilesDropped: (files: string[]) => void;
  acceptLabel: string;
  acceptExtensions: string[];
  multiple?: boolean;
  children?: React.ReactNode;
}

export const DropZone: React.FC<DropZoneProps> = ({
  onFilesDropped,
  acceptLabel,
  acceptExtensions,
  multiple = false,
  children,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const zoneRef = useRef<HTMLDivElement>(null);

  // Tauri Native Drag and Drop Listener
  useEffect(() => {
    let unlisten: (() => void) | null = null;

    const setupTauriDropListener = async () => {
      try {
        const appWindow = getCurrentWindow();
        unlisten = await appWindow.onDragDropEvent((event) => {
          const payload = event.payload;

          if (payload.type === 'over') {
            const { x, y } = payload.position;
            if (zoneRef.current) {
              const rect = zoneRef.current.getBoundingClientRect();
              // Check if mouse position is inside this dropzone bounds
              if (
                x >= rect.left &&
                x <= rect.right &&
                y >= rect.top &&
                y <= rect.bottom
              ) {
                setIsDragging(true);
              } else {
                setIsDragging(false);
              }
            }
          } else if (payload.type === 'drop') {
            const { x, y } = payload.position;
            let isInside = false;

            if (zoneRef.current) {
              const rect = zoneRef.current.getBoundingClientRect();
              if (
                x >= rect.left &&
                x <= rect.right &&
                y >= rect.top &&
                y <= rect.bottom
              ) {
                isInside = true;
              }
            }

            setIsDragging(false);

            if (isInside && payload.paths && payload.paths.length > 0) {
              const filteredPaths: string[] = [];
              for (const filePath of payload.paths) {
                const ext = filePath.split('.').pop()?.toLowerCase() || '';
                if (acceptExtensions.length === 0 || acceptExtensions.includes(ext)) {
                  filteredPaths.push(filePath);
                  if (!multiple) break;
                }
              }
              if (filteredPaths.length > 0) {
                onFilesDropped(filteredPaths);
              }
            }
          } else if (payload.type === 'leave') {
            setIsDragging(false);
          }
        });
      } catch (err) {
        console.warn('[DropZone] Tauri onDragDropEvent not available, fallback to HTML5 DnD:', err);
      }
    };

    setupTauriDropListener();

    return () => {
      if (unlisten) unlisten();
    };
  }, [acceptExtensions, multiple, onFilesDropped]);

  // HTML5 Drag and Drop Handlers (Fallback for web/dev preview)
  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    const droppedFiles: string[] = [];
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      for (let i = 0; i < e.dataTransfer.files.length; i++) {
        const file = e.dataTransfer.files[i];
        const filePath = (file as any).path || (file as any).name || '';
        if (filePath) {
          const ext = filePath.split('.').pop()?.toLowerCase() || '';
          if (acceptExtensions.length === 0 || acceptExtensions.includes(ext)) {
            droppedFiles.push(filePath);
            if (!multiple) break;
          }
        }
      }
    }

    if (droppedFiles.length > 0) {
      onFilesDropped(droppedFiles);
    }
  };

  return (
    <div
      ref={zoneRef}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`drop-zone ${isDragging ? 'dragging' : ''}`}
    >
      <div className="drop-zone-content">
        <UploadCloud className="drop-icon" size={24} />
        <div style={{ fontSize: '13px', fontWeight: 500 }}>
          {isDragging ? 'ここにドロップして追加' : acceptLabel}
        </div>
        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
          ドラッグ＆ドロップ または ボタンから選択 ({acceptExtensions.map((e) => `.${e}`).join(', ')})
        </div>
        {children && <div style={{ marginTop: '8px' }}>{children}</div>}
      </div>
    </div>
  );
};
