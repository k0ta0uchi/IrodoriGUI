import { describe, it, expect } from 'vitest';
import {
  isSpeechCppMfModel,
  isSpeechCppV5Model,
  recommendedParamsForSpeechCppModel,
  speechCppModelChoice,
  speechCppModelProfile,
  speechCppSamplingSummary,
  speechCppStepsConfig,
  supportsSpeechCppVoiceCaption,
} from '../src/utils/speechCppModels';

describe('speechCppModels', () => {
  it('maps stored model names to the select choices', () => {
    expect(speechCppModelChoice(undefined)).toBe('irodori-tts-mf');
    expect(speechCppModelChoice('irodori-tts-mf')).toBe('irodori-tts-mf');
    expect(speechCppModelChoice('irodori-tts')).toBe('irodori-tts');
    expect(speechCppModelChoice('irodori-tts-v5')).toBe('irodori-tts-v5');
    expect(speechCppModelChoice('irodori-tts-v5-mf')).toBe('irodori-tts-v5-mf');
    expect(speechCppModelChoice('irodori-tts-v5-mf:q6_k')).toBe('irodori-tts-v5-mf:q6_k');
    expect(speechCppModelChoice('irodori-tts-v5-mf:q5_k')).toBe('irodori-tts-v5-mf:q5_k');
    expect(speechCppModelChoice('irodori-tts-v5-mf:q4_k')).toBe('irodori-tts-v5-mf:q4_k');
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
    expect(speechCppModelProfile('irodori-tts-v5-mf')).toBe('v5-mf');
    expect(speechCppModelProfile('irodori-tts-v5-mf:q8_0')).toBe('v5-mf');
    expect(speechCppModelProfile(String.raw`C:\models\Irodori-TTS-1.3B-MF-v5-Q8_0.gguf`)).toBe('v5-mf');
    expect(speechCppModelProfile('qwen3-tts-0.6b')).toBe('unknown');
    expect(speechCppSamplingSummary('irodori-tts')).toContain('16 ステップ');
    expect(speechCppSamplingSummary('irodori-tts-v5')).toContain('40 ステップ');
    expect(speechCppSamplingSummary('irodori-tts-v5-mf')).toContain('4 ステップ');

    expect(isSpeechCppMfModel('irodori-tts-mf')).toBe(true);
    expect(isSpeechCppMfModel('irodori-tts-v5-mf')).toBe(true);
    expect(isSpeechCppMfModel('irodori-tts-v5')).toBe(false);
    expect(isSpeechCppV5Model('irodori-tts-v5')).toBe(true);
    expect(isSpeechCppV5Model('irodori-tts-v5-mf')).toBe(true);
    expect(isSpeechCppV5Model('irodori-tts-mf')).toBe(false);
    expect(supportsSpeechCppVoiceCaption('irodori-tts-v5')).toBe(true);
    expect(supportsSpeechCppVoiceCaption('irodori-tts-v5-mf')).toBe(false);

    expect(speechCppStepsConfig('irodori-tts-mf')).toEqual({ editable: false, min: 4, max: 4, defaultSteps: 4 });
    expect(speechCppStepsConfig('irodori-tts-v5-mf')).toEqual({ editable: true, min: 2, max: 4, defaultSteps: 4 });
    expect(speechCppStepsConfig('irodori-tts-v5-mf:q4_k')).toEqual({ editable: true, min: 2, max: 4, defaultSteps: 4 });
    expect(speechCppStepsConfig('irodori-tts-v5')).toEqual({ editable: true, min: 4, max: 60, defaultSteps: 40 });
  });

  it('returns recommended slider parameters per model profile', () => {
    expect(recommendedParamsForSpeechCppModel('irodori-tts-mf')).toEqual({ num_steps: 4 });
    expect(recommendedParamsForSpeechCppModel('irodori-tts-v5-mf')).toEqual({ num_steps: 4 });
    expect(recommendedParamsForSpeechCppModel('irodori-tts')).toEqual({
      num_steps: 16,
      cfg_scale_text: 3.0,
      cfg_scale_speaker: 5.0,
      cfg_scale_caption: 3.0,
    });
    expect(recommendedParamsForSpeechCppModel('irodori-tts-v5')).toEqual({
      num_steps: 40,
      cfg_scale_text: 3.0,
      cfg_scale_speaker: 5.0,
      cfg_scale_caption: 5.0,
    });
    expect(recommendedParamsForSpeechCppModel('qwen3-tts-0.6b')).toEqual({});
  });
});
