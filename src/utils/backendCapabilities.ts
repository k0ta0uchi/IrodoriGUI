/**
 * backendCapabilities.ts
 * Capability matrix and validation helpers for PyTorch and speech.cpp inference backends.
 */

import { BackendType, GenerationParams } from '../types';

export type BackendFeature =
  | 'voice_synthesis'
  | 'ref_wav_clone'
  | 'prompt_caption'
  | 'speaker_embed'
  | 'lora_adapter'
  | 'convrot_int8'
  | 'tea_cache'
  | 'torch_compile'
  | 'advanced_cfg'
  | 'speaker_kv_cache'
  | 'precision_selection'
  | 'pad_silence';

export interface FeatureCapability {
  name: string;
  description: string;
  supported: boolean;
  unsupportedReason?: string;
}

export const BACKEND_CAPABILITIES: Record<BackendType, Record<BackendFeature, FeatureCapability>> = {
  pytorch: {
    voice_synthesis: {
      name: '基本音声合成',
      description: 'PyTorch Flow Matching による高品質音声合成',
      supported: true,
    },
    ref_wav_clone: {
      name: '参照音声クローン',
      description: '参照音声 WAV からの声質クローニング',
      supported: true,
    },
    prompt_caption: {
      name: '指示プロンプト / キャプション',
      description: 'テキスト指示による感情・声質コントロール',
      supported: true,
    },
    speaker_embed: {
      name: '話者埋め込みベクトル',
      description: '事前抽出された話者埋め込みファイル (.safetensors / .pt)',
      supported: true,
    },
    lora_adapter: {
      name: 'LoRA アダプター',
      description: 'ファインチューニングされた LoRA 重みの動的適用',
      supported: true,
    },
    convrot_int8: {
      name: 'ConvRot INT8 量子化',
      description: '高速かつ低VRAMな INT8 重み量子化推論',
      supported: true,
    },
    tea_cache: {
      name: 'TeaCache 高速化',
      description: 'DiT ステップ間の冗長計算をスキップする適応キャッシュ',
      supported: true,
    },
    torch_compile: {
      name: 'Torch Compile',
      description: 'PyTorch 2.0+ の JIT コンパイルによる最適化',
      supported: true,
    },
    advanced_cfg: {
      name: '詳細 CFG スケジュール',
      description: 'Independent / Joint CFG ガイダンスモードと sway_coeff 等の精密調整',
      supported: true,
    },
    speaker_kv_cache: {
      name: '話者 KV キャッシュ',
      description: '話者コンテキストの KV キャッシュ制御とスケーリング',
      supported: true,
    },
    precision_selection: {
      name: '精度選択 (FP32/BF16/FP16/INT8)',
      description: 'モデルおよびコーデックの演算精度選択',
      supported: true,
    },
    pad_silence: {
      name: '無音パディング',
      description: '生成音声の文頭・文末の無音ミリ秒調整',
      supported: true,
    },
  },
  speech_cpp: {
    voice_synthesis: {
      name: '基本音声合成',
      description: 'speech.cpp (C++ / Vulkan / CPU) による超高速推論',
      supported: true,
    },
    ref_wav_clone: {
      name: '参照音声クローン',
      description: '参照音声 WAV によるクローニング (--add-voice / voice)',
      supported: true,
    },
    prompt_caption: {
      name: '指示プロンプト / キャプション',
      description: 'テキスト指示による声質コントロール (--instructions)',
      supported: true,
    },
    speaker_embed: {
      name: '話者埋め込みベクトル',
      description: '事前抽出された話者埋め込みファイル (.safetensors / .pt)',
      supported: false,
      unsupportedReason: 'speech.cpp では未対応です。参照音声 WAV をご利用ください（設定値は保持されます）。',
    },
    lora_adapter: {
      name: 'LoRA アダプター',
      description: 'ファインチューニングされた LoRA 重みの動的適用',
      supported: false,
      unsupportedReason: 'speech.cpp は現在 LoRA アダプターの動的適用に対応していません（設定値は保持されます）。',
    },
    convrot_int8: {
      name: 'ConvRot INT8 量子化',
      description: 'PyTorch 用 ConvRot INT8 重み',
      supported: false,
      unsupportedReason: 'speech.cpp では GGUF 形式の量子化モデルを使用します（設定値は保持されます）。',
    },
    tea_cache: {
      name: 'TeaCache 高速化',
      description: 'DiT ステップ間の冗長計算スキップ',
      supported: false,
      unsupportedReason: 'speech.cpp はネイティブ C++ で高速化されているため TeaCache は非対応です（設定値は保持されます）。',
    },
    torch_compile: {
      name: 'Torch Compile',
      description: 'PyTorch JIT コンパイル',
      supported: false,
      unsupportedReason: 'speech.cpp は C++ ネイティブ実行のため Torch Compile は不要です（設定値は保持されます）。',
    },
    advanced_cfg: {
      name: '詳細 CFG スケジュール',
      description: 'sway_coeff やガイダンスモード等の細密制御',
      supported: false,
      unsupportedReason: 'speech.cpp は標準 CFG スケールのみ対応しています（詳細設定値は保持されます）。',
    },
    speaker_kv_cache: {
      name: '話者 KV キャッシュ',
      description: '話者コンテキストの KV キャッシュ制御',
      supported: false,
      unsupportedReason: 'speech.cpp バックエンドでは未対応です（設定値は保持されます）。',
    },
    precision_selection: {
      name: '精度選択 (FP32/BF16/FP16/INT8)',
      description: '演算精度の直接選択',
      supported: false,
      unsupportedReason: 'speech.cpp では読み込む GGUF モデルの量子化型に依存します（設定値は保持されます）。',
    },
    pad_silence: {
      name: '無音パディング',
      description: '生成音声の文頭・文末の無音ミリ秒調整',
      supported: true,
    },
  },
};

/**
 * Mapping between GenerationParams keys and their corresponding BackendFeature
 */
export const PARAM_FEATURE_MAP: Partial<Record<keyof GenerationParams, BackendFeature>> = {
  lora_adapter: 'lora_adapter',
  tea_cache_strength: 'tea_cache',
  tea_cache_cosine_threshold: 'tea_cache',
  tea_cache_warmup_steps: 'tea_cache',
  tea_cache_max_skip_ratio: 'tea_cache',
  compile_model: 'torch_compile',
  compile_dynamic: 'torch_compile',
  cfg_guidance_mode: 'advanced_cfg',
  cfg_min_t: 'advanced_cfg',
  cfg_max_t: 'advanced_cfg',
  sway_coeff: 'advanced_cfg',
  t_schedule_mode: 'advanced_cfg',
  speaker_kv_scale: 'speaker_kv_cache',
  speaker_kv_min_t: 'speaker_kv_cache',
  speaker_kv_max_layers: 'speaker_kv_cache',
  speaker_uncond_mode: 'speaker_kv_cache',
  model_precision: 'precision_selection',
  codec_precision: 'precision_selection',
  speaker_embed: 'speaker_embed',
};

/**
 * Check if a feature is supported by the active backend
 */
export function isFeatureSupported(backend: BackendType = 'pytorch', feature: BackendFeature): boolean {
  const cap = BACKEND_CAPABILITIES[backend]?.[feature];
  return cap ? cap.supported : true;
}

/**
 * Get the reason why a feature is disabled (if any)
 */
export function getFeatureDisabledReason(
  backend: BackendType = 'pytorch',
  feature: BackendFeature
): string | null {
  const cap = BACKEND_CAPABILITIES[backend]?.[feature];
  if (!cap || cap.supported) return null;
  return cap.unsupportedReason || `${backend} バックエンドでは未対応です。`;
}

/**
 * Check if a specific GenerationParams key is supported by the active backend
 */
export function isParamSupported(backend: BackendType = 'pytorch', paramKey: keyof GenerationParams): boolean {
  const feature = PARAM_FEATURE_MAP[paramKey];
  if (!feature) return true;
  return isFeatureSupported(backend, feature);
}

/**
 * Get the disabled reason for a specific parameter key
 */
export function getParamDisabledReason(
  backend: BackendType = 'pytorch',
  paramKey: keyof GenerationParams
): string | null {
  const feature = PARAM_FEATURE_MAP[paramKey];
  if (!feature) return null;
  return getFeatureDisabledReason(backend, feature);
}

/**
 * Filter out unsupported parameters for speech.cpp to prevent invalid configurations
 */
export function filterParamsForBackend(
  params: GenerationParams,
  backend: BackendType = 'pytorch'
): GenerationParams {
  if (backend === 'pytorch') {
    return { ...params };
  }

  // Clone params
  const cleanParams: GenerationParams = { ...params };

  // Clear unsupported fields for speech.cpp
  if (!isFeatureSupported('speech_cpp', 'lora_adapter')) {
    delete cleanParams.lora_adapter;
  }
  if (!isFeatureSupported('speech_cpp', 'speaker_embed')) {
    delete cleanParams.speaker_embed;
  }
  if (!isFeatureSupported('speech_cpp', 'tea_cache')) {
    cleanParams.tea_cache_strength = 0;
  }
  if (!isFeatureSupported('speech_cpp', 'torch_compile')) {
    cleanParams.compile_model = false;
    cleanParams.compile_dynamic = false;
  }

  return cleanParams;
}
