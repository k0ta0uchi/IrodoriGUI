/**
 * speechCppModels.ts
 * speech.cpp のモデル選択肢と、モデルごとに自動で使われるサンプリング設定（表示用）。
 * 実際の値はバックエンドが決める: src-tauri/src/speech_cpp.rs の SynthOptions::with_model_defaults。
 * ここはその表示用の写し。
 */

export type SpeechCppModelChoice =
  | 'irodori-tts-mf'
  | 'irodori-tts'
  | 'irodori-tts-v5'
  | 'irodori-tts-v5-mf'
  | 'irodori-tts-v5-mf:q6_k'
  | 'irodori-tts-v5-mf:q5_k'
  | 'irodori-tts-v5-mf:q4_k'
  | 'custom';

export const SPEECH_CPP_MODEL_CHOICES: { value: SpeechCppModelChoice; label: string }[] = [
  { value: 'irodori-tts-mf', label: 'Irodori-TTS MF（v4.1 高速・4 ステップ）' },
  { value: 'irodori-tts', label: 'Irodori-TTS 通常版（v4.1 高品質・CFG あり）' },
  { value: 'irodori-tts-v5', label: 'Irodori-TTS v5 Small（最新・感情タグ・長文対応）' },
  { value: 'irodori-tts-v5-mf', label: 'Irodori-TTS v5 Small MF（Q8_0 標準・1.65GB・2〜4 ステップ）' },
  { value: 'irodori-tts-v5-mf:q6_k', label: 'Irodori-TTS v5 Small MF（Q6_K 軽量・1.39GB）' },
  { value: 'irodori-tts-v5-mf:q5_k', label: 'Irodori-TTS v5 Small MF（Q5_K 高速・1.24GB）' },
  { value: 'irodori-tts-v5-mf:q4_k', label: 'Irodori-TTS v5 Small MF（Q4_K 最速・1.11GB）' },
  { value: 'custom', label: 'カスタム（モデル名 / GGUF パスを指定）' },
];

/** 保存されているモデル名に対応する選択肢。未設定は MF（既定値）、それ以外の値はカスタム。 */
export function speechCppModelChoice(model: string | undefined | null): SpeechCppModelChoice {
  if (model === undefined || model === null) return 'irodori-tts-mf';
  const m = model.trim();
  if (
    m === 'irodori-tts-mf' ||
    m === 'irodori-tts' ||
    m === 'irodori-tts-v5' ||
    m === 'irodori-tts-v5-mf' ||
    m === 'irodori-tts-v5-mf:q6_k' ||
    m === 'irodori-tts-v5-mf:q5_k' ||
    m === 'irodori-tts-v5-mf:q4_k'
  ) {
    return m;
  }
  return 'custom';
}

export type SpeechCppModelProfile = 'mf' | 'full' | 'v5' | 'v5-mf' | 'unknown';

/** モデル名 / GGUF パスから、受け付けるサンプリング設定の種類を判定する（バックエンドと同じ規則）。 */
export function speechCppModelProfile(model: string | undefined | null): SpeechCppModelProfile {
  const raw = (model ?? '').trim() || 'irodori-tts-mf';
  const name = (raw.split(/[\\/]/).pop() ?? '').toLowerCase().split(':')[0];
  if (!name.includes('irodori')) return 'unknown';
  const tokens = name.split(/[^a-z0-9]+/);
  const hasMf = tokens.includes('mf');
  const hasV5 = tokens.includes('v5');
  if (hasV5 && hasMf) return 'v5-mf';
  if (hasMf) return 'mf';
  if (hasV5) return 'v5';
  return 'full';
}

export function isSpeechCppMfModel(model: string | undefined | null): boolean {
  const p = speechCppModelProfile(model);
  return p === 'mf' || p === 'v5-mf';
}

export function isSpeechCppV5Model(model: string | undefined | null): boolean {
  const p = speechCppModelProfile(model);
  return p === 'v5' || p === 'v5-mf';
}

export function supportsSpeechCppVoiceCaption(model: string | undefined | null): boolean {
  return speechCppModelProfile(model) === 'v5';
}

export interface SpeechCppStepsConfig {
  editable: boolean;
  min: number;
  max: number;
  defaultSteps: number;
}

export function speechCppStepsConfig(model: string | undefined | null): SpeechCppStepsConfig {
  switch (speechCppModelProfile(model)) {
    case 'v5-mf':
      return { editable: true, min: 2, max: 4, defaultSteps: 4 };
    case 'mf':
      return { editable: false, min: 4, max: 4, defaultSteps: 4 };
    case 'full':
      return { editable: true, min: 4, max: 40, defaultSteps: FULL_MODEL_SAMPLING.steps };
    case 'v5':
      return { editable: true, min: 4, max: 60, defaultSteps: V5_MODEL_SAMPLING.steps };
    default:
      return { editable: true, min: 2, max: 60, defaultSteps: 16 };
  }
}

/** 通常版（v4）で自動的に使う値（バックエンドの FULL_MODEL_* と同じ）。 */
export const FULL_MODEL_SAMPLING = { steps: 16, cfgText: 3.0, cfgSpeaker: 5.0, cfgInstructions: 3.0 };

/** v5 で自動的に使う値（バックエンドの V5_MODEL_* と同じ）。 */
export const V5_MODEL_SAMPLING = { steps: 40, cfgText: 3.0, cfgSpeaker: 5.0, cfgInstructions: 5.0 };

export function recommendedParamsForSpeechCppModel(model: string | undefined | null): {
  num_steps?: number;
  cfg_scale_text?: number;
  cfg_scale_speaker?: number;
  cfg_scale_caption?: number;
} {
  switch (speechCppModelProfile(model)) {
    case 'mf':
    case 'v5-mf':
      return { num_steps: 4 };
    case 'full':
      return {
        num_steps: FULL_MODEL_SAMPLING.steps,
        cfg_scale_text: FULL_MODEL_SAMPLING.cfgText,
        cfg_scale_speaker: FULL_MODEL_SAMPLING.cfgSpeaker,
        cfg_scale_caption: FULL_MODEL_SAMPLING.cfgInstructions,
      };
    case 'v5':
      return {
        num_steps: V5_MODEL_SAMPLING.steps,
        cfg_scale_text: V5_MODEL_SAMPLING.cfgText,
        cfg_scale_speaker: V5_MODEL_SAMPLING.cfgSpeaker,
        cfg_scale_caption: V5_MODEL_SAMPLING.cfgInstructions,
      };
    default:
      return {};
  }
}

export function speechCppSamplingSummary(model: string | undefined | null): string {
  switch (speechCppModelProfile(model)) {
    case 'mf':
      return '自動設定: 4 ステップ固定（MeanFlow）。CFG はモデルに組み込み済みのため非対応・送信されません（該当スライダーは無効化されます）。';
    case 'full': {
      const s = FULL_MODEL_SAMPLING;
      return `推奨初期値: ${s.steps} ステップ / テキスト CFG ${s.cfgText} / 話者 CFG ${s.cfgSpeaker} / 指示 CFG ${s.cfgInstructions}。下のスライダーで調整できます。`;
    }
    case 'v5': {
      const s = V5_MODEL_SAMPLING;
      return `推奨初期値: ${s.steps} ステップ / テキスト CFG ${s.cfgText} / 話者 CFG ${s.cfgSpeaker} / 指示 CFG ${s.cfgInstructions}。下のスライダーで調整できます（段落一括・感情タグ対応）。`;
    }
    case 'v5-mf':
      return '自動設定: 既定 4 ステップ（2〜4 ステップ変更可 / v5 MeanFlow）。感情タグ・段落一括・継続発話・話し方指示に対応。CFG 系と声質説明 (voice_caption) は非対応です。';
    default:
      return 'Irodori-TTS 以外のモデルのため、ステップ数と CFG はモデルの既定値のまま送りません。';
  }
}
