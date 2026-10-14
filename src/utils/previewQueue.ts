/**
 * Auto-preview playback that never overlaps: clips play one at a time, in order.
 * Batch generation enqueues each finished line; a single generation interrupts (playNow).
 * The UI can pause / resume, skip the current clip, or stop everything.
 */

export interface PlayableAudio {
  volume: number;
  onended: ((ev: any) => void) | null;
  onerror: ((ev: any) => void) | null;
  play(): Promise<void>;
  pause(): void;
}

export type AudioFactory = (url: string) => PlayableAudio;

export interface PreviewQueueState {
  isPlaying: boolean;
  isPaused: boolean;
  /** Label of the clip now playing (e.g. the line number), if any. */
  currentLabel: string | null;
  pending: number;
}

export interface PreviewQueue {
  /** Play after everything already queued. */
  enqueue(url: string, volume?: number, label?: string): void;
  /** Stop whatever plays, drop the queue, and play this now. */
  playNow(url: string, volume?: number, label?: string): void;
  /** Pause the current clip (queued clips wait). */
  pause(): void;
  /** Resume a paused clip. */
  resume(): void;
  /** Stop the current clip and go on with the next queued one. */
  skip(): void;
  /** Stop playback and drop the queue. */
  clear(): void;
  getState(): PreviewQueueState;
  /** Called on every state change; returns an unsubscribe function. */
  subscribe(listener: (state: PreviewQueueState) => void): () => void;
  readonly pending: number;
  readonly isPlaying: boolean;
}

interface Clip {
  url: string;
  volume: number;
  label: string | null;
}

export function createPreviewQueue(
  factory: AudioFactory = (url) => new Audio(url)
): PreviewQueue {
  const queue: Clip[] = [];
  let current: PlayableAudio | null = null;
  let currentLabel: string | null = null;
  let paused = false;
  const listeners = new Set<(state: PreviewQueueState) => void>();

  const getState = (): PreviewQueueState => ({
    isPlaying: current !== null,
    isPaused: current !== null && paused,
    currentLabel: current ? currentLabel : null,
    pending: queue.length,
  });
  const notify = () => {
    const state = getState();
    listeners.forEach((l) => l(state));
  };

  const playNext = () => {
    paused = false;
    const next = queue.shift();
    if (!next) {
      current = null;
      currentLabel = null;
      notify();
      return;
    }
    const audio = factory(next.url);
    audio.volume = Math.max(0, Math.min(1, next.volume));
    current = audio;
    currentLabel = next.label;
    const advance = () => {
      if (current !== audio) return; // superseded by skip / clear / playNow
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
    notify();
  };

  const stopCurrent = () => {
    if (current) {
      const audio = current;
      current = null;
      currentLabel = null;
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
    }
    paused = false;
  };

  return {
    enqueue(url, volume = 1, label) {
      queue.push({ url, volume, label: label ?? null });
      if (!current) playNext();
      else notify();
    },
    playNow(url, volume = 1, label) {
      queue.length = 0;
      stopCurrent();
      queue.push({ url, volume, label: label ?? null });
      playNext();
    },
    pause() {
      if (!current || paused) return;
      paused = true;
      current.pause();
      notify();
    },
    resume() {
      if (!current || !paused) return;
      paused = false;
      const audio = current;
      audio.play().catch((err) => {
        console.warn('Auto preview resume prevented:', err);
        if (current === audio) playNext();
      });
      notify();
    },
    skip() {
      if (!current) return;
      stopCurrent();
      playNext();
    },
    clear() {
      queue.length = 0;
      stopCurrent();
      notify();
    },
    getState,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    get pending() {
      return queue.length;
    },
    get isPlaying() {
      return current !== null;
    },
  };
}
