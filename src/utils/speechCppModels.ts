/**
 * speechCppModels.ts
 * speech.cpp のモデル選択肢と、モデルごとに自動で使われるサンプリング設定（表示用）。
 * 実際の値はバックエンドが決める: src-tauri/src/speech_cpp.rs の SynthOptions::with_model_defaults と
 * python_backend/speech_cpp_engine.py の sampling_options。ここはその表示用の写し。
 */

export type SpeechCppModelChoice = 'irodori-tts-mf' | 'irodori-tts' | 'irodori-tts-v5' | 'custom';

export const SPEECH_CPP_MODEL_CHOICES: { value: SpeechCppModelChoice; label: string }[] = [
  { value: 'irodori-tts-mf', label: 'Irodori-TTS MF（v4.1 高速・4 ステップ）' },
  { value: 'irodori-tts', label: 'Irodori-TTS 通常版（v4.1 高品質・CFG あり）' },
  { value: 'irodori-tts-v5', label: 'Irodori-TTS v5 Small（最新・感情タグ・長文対応）' },
  { value: 'custom', label: 'カスタム（モデル名 / GGUF パスを指定）' },
];

/** 保存されているモデル名に対応する選択肢。未設定は MF（既定値）、それ以外の値はカスタム。 */
export function speechCppModelChoice(model: string | undefined | null): SpeechCppModelChoice {
  if (model === undefined || model === null) return 'irodori-tts-mf';
  const m = model.trim();
  if (m === 'irodori-tts-mf' || m === 'irodori-tts' || m === 'irodori-tts-v5') return m;
  return 'custom';
}

export type SpeechCppModelProfile = 'mf' | 'full' | 'v5' | 'unknown';

/** モデル名 / GGUF パスから、受け付けるサンプリング設定の種類を判定する（バックエンドと同じ規則）。 */
export function speechCppModelProfile(model: string | undefined | null): SpeechCppModelProfile {
  const raw = (model ?? '').trim() || 'irodori-tts-mf';
  const name = (raw.split(/[\\/]/).pop() ?? '').toLowerCase().split(':')[0];
  if (!name.includes('irodori')) return 'unknown';
  const tokens = name.split(/[^a-z0-9]+/);
  if (tokens.includes('mf')) return 'mf';
  if (tokens.includes('v5')) return 'v5';
  return 'full';
}

/** 通常版（v4）で自動的に使う値（バックエンドの FULL_MODEL_* と同じ）。 */
export const FULL_MODEL_SAMPLING = { steps: 16, cfgText: 3.0, cfgSpeaker: 5.0, cfgInstructions: 3.0 };

/** v5 で自動的に使う値（バックエンドの V5_MODEL_* と同じ）。 */
export const V5_MODEL_SAMPLING = { steps: 40, cfgText: 3.0, cfgSpeaker: 5.0, cfgInstructions: 5.0 };

export function speechCppSamplingSummary(model: string | undefined | null): string {
  switch (speechCppModelProfile(model)) {
    case 'mf':
      return '自動設定: 4 ステップ（MeanFlow）。CFG はモデルに組み込み済みのため送りません。最速ですが、参照音声ありの短い文で余計な言葉が入ることがあります。';
    case 'full': {
      const s = FULL_MODEL_SAMPLING;
      return `自動設定: ${s.steps} ステップ / テキスト CFG ${s.cfgText} / 話者 CFG ${s.cfgSpeaker} / 指示 CFG ${s.cfgInstructions}。MF より約 4 倍遅い代わりに、短い文でも崩れにくくなります。`;
    }
    case 'v5': {
      const s = V5_MODEL_SAMPLING;
      return `自動設定: ${s.steps} ステップ / テキスト CFG ${s.cfgText} / 話者 CFG ${s.cfgSpeaker} / 指示 CFG ${s.cfgInstructions}。1段落一括（最大約60秒）と感情タグ（[calm]・<whisper>等）に対応。`;
    }
    default:
      return 'Irodori-TTS 以外のモデルのため、ステップ数と CFG はモデルの既定値のまま送りません。';
  }
}
