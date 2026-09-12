/**
 * Irodori-TTS Studio - Project Session Persistence Utility (.irodori)
 */

import { TextSegment } from '../types';

export interface ProjectSession {
  version: string;
  projectName?: string;
  savedAt: string;
  selectedCharId?: string;
  caption?: string;
  segments: TextSegment[];
}

export function exportProjectSession(
  segments: TextSegment[],
  caption?: string,
  selectedCharId?: string,
  projectName?: string
): string {
  const session: ProjectSession = {
    version: '1.0',
    projectName: projectName || '無題のプロジェクト',
    savedAt: new Date().toISOString(),
    selectedCharId: selectedCharId || '',
    caption: caption || '',
    segments: segments.map((s) => ({
      id: s.id,
      text: s.text,
      status: s.status,
      outputPath: s.outputPath,
    })),
  };
  return JSON.stringify(session, null, 2);
}

export function importProjectSession(jsonStr: string): ProjectSession | null {
  if (!jsonStr || typeof jsonStr !== 'string') return null;
  try {
    const data = JSON.parse(jsonStr);
    if (!data || !Array.isArray(data.segments)) {
      return null;
    }
    return {
      version: data.version || '1.0',
      projectName: data.projectName || 'インポートしたプロジェクト',
      savedAt: data.savedAt || new Date().toISOString(),
      selectedCharId: data.selectedCharId || '',
      caption: data.caption || '',
      segments: data.segments.map((s: any, idx: number) => ({
        id: s.id || `seg_imported_${Date.now()}_${idx}`,
        text: typeof s.text === 'string' ? s.text : '',
        status: s.status || 'idle',
        outputPath: s.outputPath,
      })),
    };
  } catch (e) {
    console.warn('Failed parsing project session JSON:', e);
    return null;
  }
}
