import { describe, it, expect } from 'vitest';
import {
  isFeatureSupported,
  getFeatureDisabledReason,
  isParamSupported,
  getParamDisabledReason,
  filterParamsForBackend,
} from '../src/utils/backendCapabilities';
import { GenerationParams } from '../src/types';
import { DEFAULT_GENERATION_PARAMS } from '../src/utils/paramsDiff';

describe('backendCapabilities - Matrix & Feature checks', () => {
  it('speech.cpp capability matrix identifies supported and unsupported features', () => {
    // Supported
    expect(isFeatureSupported('speech_cpp', 'voice_synthesis')).toBe(true);
    expect(isFeatureSupported('speech_cpp', 'ref_wav_clone')).toBe(true);
    expect(isFeatureSupported('speech_cpp', 'prompt_caption')).toBe(true);
    expect(isFeatureSupported('speech_cpp', 'pad_silence')).toBe(true);

    // Unsupported
    expect(isFeatureSupported('speech_cpp', 'lora_adapter')).toBe(false);
    expect(isFeatureSupported('speech_cpp', 'convrot_int8')).toBe(false);
    expect(isFeatureSupported('speech_cpp', 'tea_cache')).toBe(false);
    expect(isFeatureSupported('speech_cpp', 'torch_compile')).toBe(false);
    expect(isFeatureSupported('speech_cpp', 'advanced_cfg')).toBe(false);
    expect(isFeatureSupported('speech_cpp', 'speaker_embed')).toBe(false);

    // Reasons
    const loraReason = getFeatureDisabledReason('speech_cpp', 'lora_adapter');
    expect(loraReason).toContain('speech.cpp');
    expect(loraReason).toContain('保持');
  });

  it('isParamSupported properly checks individual GenerationParams keys', () => {
    expect(isParamSupported('speech_cpp', 'num_steps')).toBe(true);
    expect(isParamSupported('speech_cpp', 'text')).toBe(true);
    expect(isParamSupported('speech_cpp', 'lora_adapter')).toBe(false);
    expect(isParamSupported('speech_cpp', 'tea_cache_strength')).toBe(false);
    expect(isParamSupported('speech_cpp', 'compile_model')).toBe(false);
    expect(isParamSupported('speech_cpp', 'sway_coeff')).toBe(false);

    expect(getParamDisabledReason('speech_cpp', 'lora_adapter')).toBeTruthy();
    expect(getParamDisabledReason('speech_cpp', 'num_steps')).toBeNull();
  });

  it('filterParamsForBackend strips unsupported parameters cleanly', () => {
    const userParams: GenerationParams = {
      ...DEFAULT_GENERATION_PARAMS,
      inference_backend: 'speech_cpp',
      lora_adapter: 'models/lora/my_custom_voice.safetensors',
      tea_cache_strength: 0.85,
      compile_model: true,
      sway_coeff: -0.5,
      num_steps: 25,
    };

    const requestPayload = filterParamsForBackend(userParams, 'speech_cpp');
    expect(requestPayload.lora_adapter).toBeUndefined();
    expect(requestPayload.compile_model).toBe(false);
    expect(requestPayload.tea_cache_strength).toBe(0);
    expect(requestPayload.num_steps).toBe(25);
  });
});
