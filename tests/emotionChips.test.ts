import { describe, it, expect } from 'vitest';
import { EMOTION_CHIPS, applyEmotionChip, resolveSegmentGenerationParams } from '../src/utils/emotionChips';
import { TextSegment, GenerationParams } from '../src/types';

describe('emotionChips utility', () => {
  it('defines standard Japanese emotion chips', () => {
    expect(EMOTION_CHIPS.length).toBeGreaterThanOrEqual(5);
    expect(EMOTION_CHIPS.some(c => c.label.includes('喜'))).toBe(true);
    expect(EMOTION_CHIPS.some(c => c.label.includes('怒'))).toBe(true);
    expect(EMOTION_CHIPS.some(c => c.label.includes('哀'))).toBe(true);
    expect(EMOTION_CHIPS.some(c => c.label.includes('囁き'))).toBe(true);
  });

  it('applies emotion chip to existing text cleanly', () => {
    expect(applyEmotionChip('', '明るく元気な声で。')).toBe('明るく元気な声で。');
    expect(applyEmotionChip('落ち着いた声。', '囁くように。')).toBe('落ち着いた声。 囁くように。');
    // Does not duplicate if already identical
    expect(applyEmotionChip('明るく元気な声で。', '明るく元気な声で。')).toBe('明るく元気な声で。');
  });

  it('resolves segment generation params with segment-level overrides', () => {
    const baseParams: GenerationParams = {
      checkpoint: 'model.safetensors',
      model_device: 'cuda',
      model_precision: 'fp16',
      codec_device: 'cuda',
      codec_precision: 'fp16',
      text: 'グローバルのテキスト',
      caption: 'グローバルの指示プロンプト',
      num_candidates: 1,
      num_steps: 25,
      cfg_scale_text: 2.0,
      cfg_scale_caption: 2.0,
      t_schedule_mode: 'linear',
      sway_coeff: 1.0,
      duration_scale: 1.0,
    };

    const segmentWithoutOverride: TextSegment = {
      id: '1',
      text: 'セリフ1',
    };

    const resolved1 = resolveSegmentGenerationParams(baseParams, segmentWithoutOverride, 'グローバルの指示プロンプト');
    expect(resolved1.text).toBe('セリフ1');
    expect(resolved1.caption).toBe('グローバルの指示プロンプト');
    expect(resolved1.duration_scale).toBe(1.0);

    const segmentWithOverride: TextSegment = {
      id: '2',
      text: 'セリフ2',
      caption: 'セグメント固有の怒りの演技',
      durationScale: 0.85,
    };

    const resolved2 = resolveSegmentGenerationParams(baseParams, segmentWithOverride, 'グローバルの指示プロンプト');
    expect(resolved2.text).toBe('セリフ2');
    expect(resolved2.caption).toBe('セグメント固有の怒りの演技');
    expect(resolved2.duration_scale).toBe(0.85);
  });
});
