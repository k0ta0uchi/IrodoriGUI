import { describe, it, expect, beforeEach } from 'vitest';
import {
  loadQuickPresets,
  saveQuickPresets,
  updateQuickPresetSlot,
  DEFAULT_QUICK_PRESETS,
} from '../src/utils/quickPresets';

const mockStorage: Record<string, string> = {};
global.localStorage = {
  getItem: (key: string) => mockStorage[key] || null,
  setItem: (key: string, value: string) => {
    mockStorage[key] = value;
  },
  removeItem: (key: string) => {
    delete mockStorage[key];
  },
  clear: () => {
    for (const k in mockStorage) delete mockStorage[k];
  },
  length: 0,
  key: () => null,
} as any;

describe('quickPresets', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('loads default presets when storage is empty', () => {
    const presets = loadQuickPresets();
    expect(presets.length).toBe(3);
    expect(presets[0].name).toContain('会話');
  });

  it('updates a preset slot with custom params', () => {
    const updated = updateQuickPresetSlot('preset_conversation', {
      duration_scale: 1.2,
      cfg_scale_text: 4.5,
    });
    const target = updated.find((p) => p.id === 'preset_conversation');
    expect(target?.duration_scale).toBe(1.2);
    expect(target?.cfg_scale_text).toBe(4.5);
  });
});
