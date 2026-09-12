/**
 * 音声検聴用再生速度プリセット (スロー検聴 0.75x 〜 高速確認 2.0x)
 */
export const DEFAULT_PLAYBACK_RATES: readonly number[] = [0.75, 1.0, 1.25, 1.5, 2.0];

/**
 * 現在の再生速度から次の速度へサイクリックに切り替えます
 */
export function getNextPlaybackRate(
  currentRate: number,
  rates: readonly number[] = DEFAULT_PLAYBACK_RATES
): number {
  const index = rates.indexOf(currentRate);
  if (index === -1) {
    // 現在のレートがリストにない場合は最も近いレートまたは1.0を基準に次へ
    return 1.0;
  }
  return rates[(index + 1) % rates.length];
}

/**
 * 秒数を検聴用フォーマット（例: "1.2s", "12.5s", "0.0s"）に変換します
 */
export function formatAudioSec(sec: number): string {
  if (isNaN(sec) || sec < 0) return '0.0s';
  const s = Math.floor(sec);
  const ms = Math.floor((sec % 1) * 10);
  return `${s}.${ms}s`;
}

/**
 * 秒数を分秒フォーマット（例: "0:05", "1:23"）に変換します
 */
export function formatAudioTime(seconds: number): string {
  if (isNaN(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
