/**
 * Auto-preview playback that never overlaps: clips play one at a time, in order.
 * Batch generation enqueues each finished line; a single generation interrupts (playNow).
 */

export interface PlayableAudio {
  volume: number;
  onended: ((ev: any) => void) | null;
  onerror: ((ev: any) => void) | null;
  play(): Promise<void>;
  pause(): void;
}

export type AudioFactory = (url: string) => PlayableAudio;

export interface PreviewQueue {
  /** Play after everything already queued. */
  enqueue(url: string, volume?: number): void;
  /** Stop whatever plays, drop the queue, and play this now. */
  playNow(url: string, volume?: number): void;
  /** Stop playback and drop the queue. */
  clear(): void;
  readonly pending: number;
  readonly isPlaying: boolean;
}

export function createPreviewQueue(
  factory: AudioFactory = (url) => new Audio(url)
): PreviewQueue {
  const queue: { url: string; volume: number }[] = [];
  let current: PlayableAudio | null = null;

  const playNext = () => {
    const next = queue.shift();
    if (!next) {
      current = null;
      return;
    }
    const audio = factory(next.url);
    audio.volume = Math.max(0, Math.min(1, next.volume));
    current = audio;
    const advance = () => {
      if (current !== audio) return; // superseded by clear / playNow
      audio.onended = null;
      audio.onerror = null;
      playNext();
    };
    audio.onended = advance;
    audio.onerror = advance;
    audio.play().catch((err) => {
      console.warn('Auto preview playback prevented:', err);
      advance();
    });
  };

  const stopCurrent = () => {
    if (current) {
      const audio = current;
      current = null;
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
    }
  };

  return {
    enqueue(url, volume = 1) {
      queue.push({ url, volume });
      if (!current) playNext();
    },
    playNow(url, volume = 1) {
      queue.length = 0;
      stopCurrent();
      queue.push({ url, volume });
      playNext();
    },
    clear() {
      queue.length = 0;
      stopCurrent();
    },
    get pending() {
      return queue.length;
    },
    get isPlaying() {
      return current !== null;
    },
  };
}
