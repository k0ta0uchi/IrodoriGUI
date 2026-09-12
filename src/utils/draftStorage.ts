import { TextSegment } from '../types';

export const SCRIPT_DRAFT_STORAGE_KEY = 'irodori_script_draft_v1';

export interface ScriptDraft {
  segments: TextSegment[];
  selectedCharId?: string | null;
  activeSegmentId?: string;
  updatedAt: number;
}

/**
 * Save current script state to localStorage as a draft
 */
export function saveScriptDraft(draft: Omit<ScriptDraft, 'updatedAt'>): boolean {
  try {
    const data: ScriptDraft = {
      ...draft,
      updatedAt: Date.now(),
    };
    localStorage.setItem(SCRIPT_DRAFT_STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch (err) {
    console.warn('Failed to save script draft:', err);
    return false;
  }
}

/**
 * Load script draft from localStorage
 */
export function loadScriptDraft(): ScriptDraft | null {
  try {
    const raw = localStorage.getItem(SCRIPT_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ScriptDraft;
    if (parsed && Array.isArray(parsed.segments) && parsed.segments.length > 0) {
      return parsed;
    }
    return null;
  } catch (err) {
    console.warn('Failed to load script draft:', err);
    return null;
  }
}

/**
 * Clear the current script draft from localStorage
 */
export function clearScriptDraft(): void {
  try {
    localStorage.removeItem(SCRIPT_DRAFT_STORAGE_KEY);
  } catch (err) {
    console.warn('Failed to clear script draft:', err);
  }
}

/**
 * Check if a valid script draft exists in localStorage
 */
export function hasScriptDraft(): boolean {
  try {
    const draft = loadScriptDraft();
    if (!draft) return false;
    // Considered valid draft if there are segments with non-empty text
    return draft.segments.some((s) => s.text.trim().length > 0);
  } catch {
    return false;
  }
}
