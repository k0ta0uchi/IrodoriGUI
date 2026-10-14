import { describe, it, expect } from 'vitest';
import { exportSettingsToJson, importSettingsFromJson } from '../src/utils/settingsBackup';
import { GenerationParams } from '../src/types';

describe('settingsBackup - export and import', () => {
  const dummyParams: GenerationParams = {
    checkpoint: 'test.safetensors',
    model_device: 'cuda',
    model_precision: 'int8-convrot',
    codec_device: 'cuda',
    codec_precision: 'bf16',
    text: '',
    num_steps: 25,
    cfg_scale_text: 3.5,
    cfg_scale_caption: 4.0,
    t_schedule_mode: 'linear',
    sway_coeff: -1.0,
    pad_start_ms: 60,
    pad_end_ms: 180,
  };

  it('exports params to valid json string', () => {
    const jsonStr = exportSettingsToJson(dummyParams);
    expect(jsonStr).toContain('test.safetensors');
    expect(jsonStr).toContain('exportedAt');
  });

  it('imports params from wrapped backup file', () => {
    const jsonStr = exportSettingsToJson(dummyParams);
    const restored = importSettingsFromJson(jsonStr);
    expect(restored).not.toBeNull();
    expect(restored?.checkpoint).toBe('test.safetensors');
    expect(restored?.num_steps).toBe(25);
    expect(restored?.pad_start_ms).toBe(60);
  });

  it('imports raw params json directly', () => {
    const rawJson = JSON.stringify(dummyParams);
    const restored = importSettingsFromJson(rawJson);
    expect(restored).not.toBeNull();
    expect(restored?.cfg_scale_text).toBe(3.5);
  });

  it('returns null on invalid json', () => {
    const restored = importSettingsFromJson('not json');
    expect(restored).toBeNull();
  });

  it('preserves inference backend and speech.cpp configuration in backup', () => {
    const backendParams: GenerationParams = {
      ...dummyParams,
      inference_backend: 'speech_cpp',
      speech_cpp_binary: 'C:\\speech\\speech.exe',
      speech_cpp_model: 'irodori-tts-mf',
      speech_cpp_device: 'vulkan',
      speech_cpp_port: 8088,
    };
    const jsonStr = exportSettingsToJson(backendParams);
    const restored = importSettingsFromJson(jsonStr);
    expect(restored).not.toBeNull();
    expect(restored?.inference_backend).toBe('speech_cpp');
    expect(restored?.speech_cpp_binary).toBe('C:\\speech\\speech.exe');
    expect(restored?.speech_cpp_model).toBe('irodori-tts-mf');
    expect(restored?.speech_cpp_device).toBe('vulkan');
    expect(restored?.speech_cpp_port).toBe(8088);
  });
});
