/**
 * settingsBackup.ts
 * Export and import full generation settings / parameters as JSON.
 */

import { GenerationParams } from '../types';

export interface SettingsBackupFile {
  version: '1.0';
  exportedAt: string;
  params: GenerationParams;
}

export function exportSettingsToJson(params: GenerationParams): string {
  const backup: SettingsBackupFile = {
    version: '1.0',
    exportedAt: new Date().toISOString(),
    params,
  };
  return JSON.stringify(backup, null, 2);
}

export function importSettingsFromJson(jsonStr: string): GenerationParams | null {
  try {
    const data = JSON.parse(jsonStr);
    if (!data || typeof data !== 'object') return null;

    // Support both direct params or wrapped format
    if (data.params && typeof data.params === 'object') {
      return data.params as GenerationParams;
    }
    // If user loaded raw params object
    if (data.checkpoint || data.num_steps !== undefined || data.cfg_scale_text !== undefined) {
      return data as GenerationParams;
    }
    return null;
  } catch (e) {
    console.warn('Failed to parse settings JSON:', e);
    return null;
  }
}
