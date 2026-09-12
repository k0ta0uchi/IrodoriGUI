import { GenerationParams, TextSegment } from '../types';

export interface EmotionChip {
  label: string;
  prompt: string;
}

export const EMOTION_CHIPS: EmotionChip[] = [
  { label: '😊 喜・明るく', prompt: '明るく元気な声で、嬉しそうに微笑みながら。' },
  { label: '😠 怒・強く', prompt: '怒りを込めて、語気荒く強く言い放つように。' },
  { label: '😢 哀・悲痛', prompt: '悲しげに、涙声で震えながら絞り出すように。' },
  { label: '🤫 囁き・密やか', prompt: '耳元で囁くように、息を多く含んだ小さな声で。' },
  { label: '😮 叫び・切迫', prompt: '声を張り上げて、大声で切迫したように叫ぶ。' },
  { label: '😐 平静・淡々', prompt: '感情を抑えて、淡々と冷静に落ち着いた声で。' },
];

/**
 * Append or replace an emotion chip prompt into an existing prompt text.
 */
export function applyEmotionChip(currentPrompt: string, chipPrompt: string): string {
  const trimmed = currentPrompt.trim();
  if (!trimmed) return chipPrompt;
  if (trimmed.includes(chipPrompt)) return trimmed;
  return `${trimmed} ${chipPrompt}`;
}

/**
 * Resolve final generation parameters for a single segment, applying segment-level
 * overrides (caption, durationScale) while falling back to global parameters.
 */
export function resolveSegmentGenerationParams(
  baseParams: GenerationParams,
  segment: TextSegment,
  globalCaption?: string
): GenerationParams {
  const finalCaption = segment.caption && segment.caption.trim().length > 0
    ? segment.caption.trim()
    : (globalCaption && globalCaption.trim().length > 0 ? globalCaption.trim() : undefined);

  const finalDurationScale = typeof segment.durationScale === 'number' && segment.durationScale > 0
    ? segment.durationScale
    : baseParams.duration_scale;

  return {
    ...baseParams,
    text: segment.text,
    caption: finalCaption,
    duration_scale: finalDurationScale,
  };
}
