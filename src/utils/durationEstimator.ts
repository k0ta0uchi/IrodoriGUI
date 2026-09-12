/**
 * durationEstimator.ts
 * Estimates spoken duration (in seconds) for Japanese text taking into account speed / duration_scale.
 */

export function estimateSpokenDuration(text: string, durationScale: number = 1.0): number {
  if (!text) return 0;

  // Strip whitespace, tabs, and newlines
  const cleaned = text.replace(/[\s\n\r]/g, '');
  if (!cleaned.length) return 0;

  // Average Japanese speech rate: ~5.5 characters per second at normal speed
  const baseCharsPerSecond = 5.5;

  // Punctuation pauses
  const fullPauses = (cleaned.match(/[。！？\n]/g) || []).length * 0.4;
  const commaPauses = (cleaned.match(/[、,]/g) || []).length * 0.2;
  const ellipsesPauses = (cleaned.match(/[…〜~]/g) || []).length * 0.3;

  const rawSeconds = (cleaned.length / baseCharsPerSecond) + fullPauses + commaPauses + ellipsesPauses;

  // durationScale in Irodori-TTS: 1.0 is default, higher is slower, lower is faster
  // E.g. scale 1.2 -> duration is longer (slower speech)
  const scale = durationScale > 0 ? durationScale : 1.0;
  const estimated = rawSeconds * scale;

  return Math.max(0.5, Math.round(estimated * 10) / 10);
}
