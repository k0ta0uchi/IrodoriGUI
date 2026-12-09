import { describe, it, expect } from 'vitest';
import { speechCppModelChoice, speechCppModelProfile, speechCppSamplingSummary } from '../src/utils/speechCppModels';

describe('speechCppModels', () => {
  it('maps stored model names to the select choices', () => {
    expect(speechCppModelChoice(undefined)).toBe('irodori-tts-mf');
    expect(speechCppModelChoice('irodori-tts-mf')).toBe('irodori-tts-mf');
    expect(speechCppModelChoice('irodori-tts')).toBe('irodori-tts');
    expect(speechCppModelChoice('irodori-tts-v5')).toBe('irodori-tts-v5');
    expect(speechCppModelChoice('irodori-tts-large')).toBe('custom');
    expect(speechCppModelChoice('')).toBe('custom');
  });

  it('tells MF from the full model and v5 like the backend does', () => {
    expect(speechCppModelProfile('irodori-tts-mf')).toBe('mf');
    expect(speechCppModelProfile(String.raw`C:\models\Irodori-TTS-866M-MF-v4.1-F16.gguf`)).toBe('mf');
    expect(speechCppModelProfile('')).toBe('mf');
    expect(speechCppModelProfile('irodori-tts')).toBe('full');
    expect(speechCppModelProfile('irodori-tts-large:q8_0')).toBe('full');
    expect(speechCppModelProfile('irodori-tts-v5')).toBe('v5');
    expect(speechCppModelProfile('irodori-tts-v5:q8_0')).toBe('v5');
    expect(speechCppModelProfile(String.raw`C:\models\Irodori-TTS-1.3B-v5-Q8_0.gguf`)).toBe('v5');
    expect(speechCppModelProfile('qwen3-tts-0.6b')).toBe('unknown');
    expect(speechCppSamplingSummary('irodori-tts')).toContain('16 ステップ');
    expect(speechCppSamplingSummary('irodori-tts-v5')).toContain('40 ステップ');
  });
});
