export interface GenerationParams {
  checkpoint: string;
  model_device: string;
  model_precision: string;
  codec_device: string;
  codec_precision: string;
  text: string;
  caption?: string;
  voice_caption?: string;
  original_audio?: string;
  original_text?: string;
  ref_wavs?: string[];
  ref_wav?: string;
  speaker_embed?: string;
  no_ref?: boolean;
  num_candidates: number;
  num_steps: number;
  cfg_scale?: number;
  cfg_scale_text: number;
  cfg_scale_caption: number;
  cfg_scale_speaker?: number;
  cfg_scale_voice_caption?: number;
  cfg_scale_tag?: number;
  cfg_guidance_mode?: 'independent' | 'joint' | 'alternating';
  cfg_min_t?: number;
  cfg_max_t?: number;
  cfg_min_t_voice_caption?: number;
  cfg_min_t_instructions?: number;
  cfg_min_t_tag?: number;
  t_schedule_mode: string;
  sway_coeff: number;
  duration_scale?: number;
  seconds?: number;
  truncation_factor?: number;
  rescale_k?: number;
  rescale_sigma?: number;
  seed?: number;
  speaker_kv_scale?: number;
  speaker_kv_min_t?: number;
  speaker_kv_max_layers?: number;
  speaker_uncond_mode?: 'mask' | 'noise';
  max_ref_seconds?: number;
  ref_normalize_db?: number;
  ref_ensure_max?: boolean;
  trim_tail?: boolean;
  tail_window_size?: number;
  tail_std_threshold?: number;
  tail_mean_threshold?: number;
  decode_mode?: 'sequential' | 'batch';
  context_kv_cache?: boolean;
  max_text_len?: number;
  max_caption_len?: number;
  lora_adapter?: string;
  debug_logs?: boolean;
  preload_model_on_startup?: boolean;
  compile_model?: boolean;
  compile_dynamic?: boolean;
  tea_cache_strength?: number;
  tea_cache_cosine_threshold?: number;
  tea_cache_warmup_steps?: number;
  tea_cache_max_skip_ratio?: number;
  pad_start_ms?: number;
  pad_end_ms?: number;
  inference_backend?: BackendType;
  speech_cpp_binary?: string;
  speech_cpp_model?: string;
  speech_cpp_device?: 'vulkan' | 'cpu';
  speech_cpp_port?: number;
  speech_cpp_max_ref_seconds?: number;
  speech_cpp_eager_start?: boolean;
}

export type BackendType = 'speech_cpp';

export interface SystemStats {
  ram: {
    total_gb: number;
    used_gb: number;
    free_gb: number;
    percent: number;
  };
  vram: {
    has_gpu: boolean;
    device_name?: string;
    total_gb: number;
    used_gb: number;
    free_gb: number;
    percent: number;
  };
}

export interface CandidateAudio {
  id: string;
  path: string;
  timestamp: string;
  text: string;
  caption?: string;
  mode: 'tts' | 'voicedesign';
  durationSec?: number;
}

export interface TextSegment {
  id: string;
  text: string;
  status?: 'idle' | 'generating' | 'done' | 'error';
  outputPath?: string;
  speakerId?: number;
  caption?: string;
  durationScale?: number;
  volume?: number;
  muted?: boolean;
  skipped?: boolean;
  isSilence?: boolean;
  silenceDuration?: number;
}

export interface Character {
  id: string;
  speaker_id: number;
  speaker_uuid: string;
  name: string;
  ref_wavs: string[];
  speaker_embed?: string;
  lora_adapter?: string;
  caption?: string;
}

export interface ServerStatus {
  is_running: boolean;
  port: number;
  server_info?: {
    status: string;
    inference_backend?: string;
    speech_cpp_running?: boolean;
    speech_cpp_model?: string;
    characters_count?: number;
  };
}

export interface LogMessage {
  id: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'success' | 'debug';
  message: string;
}

export interface GenerationRecord {
  id: string;
  timestamp: string;
  text: string;
  caption?: string | null;
  mode: 'tts' | 'voicedesign';
  path: string;
  params_json: string;
  is_favorite?: boolean;
  tags?: string;
  duration_sec?: number;
  speaker_id?: number;
}
