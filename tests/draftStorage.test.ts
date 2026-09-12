import { describe, it, expect, beforeEach } from 'vitest';
import {
  saveScriptDraft,
  loadScriptDraft,
  clearScriptDraft,
  hasScriptDraft,
  SCRIPT_DRAFT_STORAGE_KEY,
} from '../src/utils/draftStorage';
import { TextSegment } from '../src/types';

// Mock localStorage for test environment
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

describe('draftStorage - auto-save and draft recovery', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('saves and loads a valid script draft', () => {
    const mockSegments: TextSegment[] = [
      { id: 'seg1', text: 'こんにちは、世界！', status: 'idle' },
      { id: 'seg2', text: '今日もいい天気ですね。', status: 'completed', outputPath: 'C:/test.wav' },
    ];

    const success = saveScriptDraft({
      segments: mockSegments,
      selectedCharId: 'char-1',
      activeSegmentId: 'seg1',
    });

    expect(success).toBe(true);

    const loaded = loadScriptDraft();
    expect(loaded).not.toBeNull();
    expect(loaded?.segments).toHaveLength(2);
    expect(loaded?.segments[0].text).toBe('こんにちは、世界！');
    expect(loaded?.selectedCharId).toBe('char-1');
    expect(loaded?.activeSegmentId).toBe('seg1');
    expect(typeof loaded?.updatedAt).toBe('number');
  });

  it('detects when a meaningful draft exists via hasScriptDraft', () => {
    expect(hasScriptDraft()).toBe(false);

    // Draft with only empty text segment
    saveScriptDraft({
      segments: [{ id: 'seg1', text: '   ', status: 'idle' }],
    });
    expect(hasScriptDraft()).toBe(false);

    // Draft with valid text
    saveScriptDraft({
      segments: [{ id: 'seg1', text: 'セリフあり', status: 'idle' }],
    });
    expect(hasScriptDraft()).toBe(true);
  });

  it('clears the draft and handles invalid JSON gracefully', () => {
    saveScriptDraft({
      segments: [{ id: 'seg1', text: 'テストセリフ', status: 'idle' }],
    });
    expect(hasScriptDraft()).toBe(true);

    clearScriptDraft();
    expect(loadScriptDraft()).toBeNull();
    expect(hasScriptDraft()).toBe(false);

    // Invalid JSON in localStorage
    localStorage.setItem(SCRIPT_DRAFT_STORAGE_KEY, 'invalid json {[');
    expect(loadScriptDraft()).toBeNull();
    expect(hasScriptDraft()).toBe(false);
  });
});
