import { describe, it, expect } from 'vitest';
import {
  BACKEND_CAPABILITIES,
  isFeatureSupported,
  getFeatureDisabledReason,
  isParamSupported,
  getParamDisabledReason,
  filterParamsForBackend,
} from '../src/utils/backendCapabilities';
import { GenerationParams } from '../src/types';
import { DEFAULT_GENERATION_PARAMS } from '../src/utils/paramsDiff';

describe('backendCapabilities - Matrix & Feature checks', () => {
  it('PyTorch supports all standard features', () => {
    expect(isFeatureSupported('pytorch', 'voice_synthesis')).toBe(true);
    expect(isFeatureSupported('pytorch', 'ref_wav_clone')).toBe(true);
    expect(isFeatureSupported('pytorch', 'prompt_caption')).toBe(true);
    expect(isFeatureSupported('pytorch', 'lora_adapter')).toBe(true);
    expect(isFeatureSupported('pytorch', 'convrot_int8')).toBe(true);
    expect(isFeatureSupported('pytorch', 'tea_cache')).toBe(true);
    expect(isFeatureSupported('pytorch', 'torch_compile')).toBe(true);
    expect(isFeatureSupported('pytorch', 'advanced_cfg')).toBe(true);
    expect(getFeatureDisabledReason('pytorch', 'tea_cache')).toBeNull();
  });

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
    // PyTorch
    expect(isParamSupported('pytorch', 'num_steps')).toBe(true);
    expect(isParamSupported('pytorch', 'lora_adapter')).toBe(true);
    expect(isParamSupported('pytorch', 'tea_cache_strength')).toBe(true);
    expect(isParamSupported('pytorch', 'compile_model')).toBe(true);

    // speech.cpp
    expect(isParamSupported('speech_cpp', 'num_steps')).toBe(true);
    expect(isParamSupported('speech_cpp', 'text')).toBe(true);
    expect(isParamSupported('speech_cpp', 'lora_adapter')).toBe(false);
    expect(isParamSupported('speech_cpp', 'tea_cache_strength')).toBe(false);
    expect(isParamSupported('speech_cpp', 'compile_model')).toBe(false);
    expect(isParamSupported('speech_cpp', 'sway_coeff')).toBe(false);

    expect(getParamDisabledReason('speech_cpp', 'lora_adapter')).toBeTruthy();
    expect(getParamDisabledReason('speech_cpp', 'num_steps')).toBeNull();
  });

  it('preserves parameter values when switching backends without data loss', () => {
    // Simulating user setting custom parameters
    const userParams: GenerationParams = {
      ...DEFAULT_GENERATION_PARAMS,
      inference_backend: 'pytorch',
      lora_adapter: 'models/lora/my_custom_voice.safetensors',
      tea_cache_strength: 0.85,
      compile_model: true,
      sway_coeff: -0.5,
      num_steps: 25,
    };

    // User switches to speech.cpp in UI:
    const paramsInSpeechCppMode: GenerationParams = {
      ...userParams,
      inference_backend: 'speech_cpp',
    };

    // UI disables unsupported controls, but the user values remain untouched in state!
    expect(paramsInSpeechCppMode.lora_adapter).toBe('models/lora/my_custom_voice.safetensors');
    expect(paramsInSpeechCppMode.tea_cache_strength).toBe(0.85);
    expect(paramsInSpeechCppMode.compile_model).toBe(true);
    expect(paramsInSpeechCppMode.sway_coeff).toBe(-0.5);

    // Filter for request payload safely strips them for the speech.cpp runner
    const requestPayload = filterParamsForBackend(paramsInSpeechCppMode, 'speech_cpp');
    expect(requestPayload.lora_adapter).toBeUndefined();
    expect(requestPayload.compile_model).toBe(false);
    expect(requestPayload.tea_cache_strength).toBe(0);

    // When switching back to PyTorch, all user settings are completely intact!
    const restoredParams: GenerationParams = {
      ...paramsInSpeechCppMode,
      inference_backend: 'pytorch',
    };
    expect(restoredParams.lora_adapter).toBe('models/lora/my_custom_voice.safetensors');
    expect(restoredParams.tea_cache_strength).toBe(0.85);
    expect(restoredParams.compile_model).toBe(true);
    expect(restoredParams.sway_coeff).toBe(-0.5);
    expect(restoredParams.num_steps).toBe(25);
  });
});
