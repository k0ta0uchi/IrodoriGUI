import { GenerationParams } from '../types';

export interface QuickPreset {
  id: string;
  name: string;
  duration_scale: number;
  cfg_scale_text: number;
  cfg_scale_speaker: number;
  num_steps: number;
}

export const STORAGE_KEY_QUICK_PRESETS = 'irodori_quick_presets';

export const DEFAULT_QUICK_PRESETS: QuickPreset[] = [
  {
    id: 'preset_conversation',
    name: '会話 (標準)',
    duration_scale: 1.0,
    cfg_scale_text: 3.0,
    cfg_scale_speaker: 5.0,
    num_steps: 20,
  },
  {
    id: 'preset_narration',
    name: 'ナレーション (丁寧)',
    duration_scale: 0.9,
    cfg_scale_text: 2.5,
    cfg_scale_speaker: 4.5,
    num_steps: 25,
  },
  {
    id: 'preset_expressive',
    name: '感情強調 (メリハリ)',
    duration_scale: 1.1,
    cfg_scale_text: 3.8,
    cfg_scale_speaker: 5.5,
    num_steps: 25,
  },
];

export function loadQuickPresets(): QuickPreset[] {
  if (typeof localStorage === 'undefined') return DEFAULT_QUICK_PRESETS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY_QUICK_PRESETS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (e) {
    console.warn('Failed to load quick presets:', e);
  }
  return DEFAULT_QUICK_PRESETS;
}

export function saveQuickPresets(presets: QuickPreset[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY_QUICK_PRESETS, JSON.stringify(presets));
  } catch (e) {
    console.warn('Failed to save quick presets:', e);
  }
}

export function updateQuickPresetSlot(
  slotId: string,
  currentParams: Partial<GenerationParams>
): QuickPreset[] {
  const presets = loadQuickPresets();
  const updated = presets.map((p) => {
    if (p.id === slotId) {
      return {
        ...p,
        duration_scale: currentParams.duration_scale ?? p.duration_scale,
        cfg_scale_text: currentParams.cfg_scale_text ?? p.cfg_scale_text,
        cfg_scale_speaker: currentParams.cfg_scale_speaker ?? p.cfg_scale_speaker,
        num_steps: currentParams.num_steps ?? p.num_steps,
      };
    }
    return p;
  });
  saveQuickPresets(updated);
  return updated;
}
