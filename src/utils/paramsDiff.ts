import { GenerationParams } from '../types';

export const DEFAULT_GENERATION_PARAMS: GenerationParams = {
  checkpoint: 'Irodori-TTS-v4.1-Small-int8-convrot.safetensors',
  model_device: 'cuda',
  model_precision: 'int8-convrot',
  codec_device: 'cuda',
  codec_precision: 'bf16',
  text: '',
  num_candidates: 1,
  num_steps: 20,
  cfg_scale_text: 3.0,
  cfg_scale_caption: 3.5,
  cfg_scale_speaker: 5.0,
  cfg_scale_voice_caption: 3.0,
  cfg_scale_tag: 5.0,
  cfg_guidance_mode: 'independent',
  cfg_min_t: 0.5,
  cfg_max_t: 1.0,
  cfg_min_t_voice_caption: 0.7,
  cfg_min_t_instructions: 0.7,
  cfg_min_t_tag: 0.7,
  t_schedule_mode: 'linear',
  sway_coeff: -1.0,
  duration_scale: 1.0,
  seconds: 0,
  max_ref_seconds: 30.0,
  ref_normalize_db: -16.0,
  ref_ensure_max: true,
  trim_tail: true,
  tail_window_size: 20,
  tail_std_threshold: 0.05,
  tail_mean_threshold: 0.1,
  decode_mode: 'sequential',
  context_kv_cache: true,
  max_text_len: 256,
  max_caption_len: 512,
  debug_logs: false,
  preload_model_on_startup: true,
  compile_model: false,
  compile_dynamic: false,
  tea_cache_strength: 0.7,
  tea_cache_cosine_threshold: 0.0,
  tea_cache_warmup_steps: 2,
  tea_cache_max_skip_ratio: 0.5,
  pad_start_ms: 50,
  pad_end_ms: 150,
  inference_backend: 'speech_cpp',
  speech_cpp_binary: 'speech',
  speech_cpp_model: 'irodori-tts-mf',
  speech_cpp_device: 'vulkan',
  speech_cpp_port: 50022,
};

/**
 * Check whether a specific parameter differs from its default value
 */
export function isParamModified<K extends keyof GenerationParams>(
  key: K,
  currentParams: GenerationParams,
  defaultParams: GenerationParams = DEFAULT_GENERATION_PARAMS
): boolean {
  if (currentParams[key] === undefined) return false;
  return currentParams[key] !== defaultParams[key];
}

/**
 * Get all modified parameter keys
 */
export function getModifiedParamKeys(
  currentParams: GenerationParams,
  defaultParams: GenerationParams = DEFAULT_GENERATION_PARAMS
): (keyof GenerationParams)[] {
  const keys = Object.keys(defaultParams) as (keyof GenerationParams)[];
  return keys.filter((key) => {
    // text, caption, prompt fields don't count as settings modifications
    if (key === 'text' || key === 'caption' || (key as string) === 'prompt') return false;
    return isParamModified(key, currentParams, defaultParams);
  });
}

/**
 * Reset a single parameter to its default value
 */
export function resetSingleParam<K extends keyof GenerationParams>(
  currentParams: GenerationParams,
  key: K,
  defaultParams: GenerationParams = DEFAULT_GENERATION_PARAMS
): GenerationParams {
  return {
    ...currentParams,
    [key]: defaultParams[key],
  };
}

/**
 * Format parameter default value for readable tooltip display
 */
export function formatDefaultValue<K extends keyof GenerationParams>(
  key: K,
  defaultParams: GenerationParams = DEFAULT_GENERATION_PARAMS
): string {
  const val = defaultParams[key];
  if (typeof val === 'boolean') {
    return val ? 'ON' : 'OFF';
  }
  if (val === undefined || val === null) {
    return 'なし';
  }
  return String(val);
}
