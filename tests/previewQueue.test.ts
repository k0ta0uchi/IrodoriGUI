import { describe, expect, it } from 'vitest';
import { createPreviewQueue, PlayableAudio } from '../src/utils/previewQueue';

class FakeAudio implements PlayableAudio {
  volume = 1;
  onended: ((ev: any) => void) | null = null;
  onerror: ((ev: any) => void) | null = null;
  playing = false;
  constructor(public url: string, private log: string[], private failPlay = false) {}
  play() {
    if (this.failPlay) return Promise.reject(new Error('blocked'));
    this.playing = true;
    this.log.push(`play ${this.url}`);
    return Promise.resolve();
  }
  pause() {
    this.playing = false;
    this.log.push(`pause ${this.url}`);
  }
  finish() {
    this.playing = false;
    this.onended?.(undefined);
  }
}

function setup(failUrls: string[] = []) {
  const log: string[] = [];
  const made: FakeAudio[] = [];
  const queue = createPreviewQueue((url) => {
    const a = new FakeAudio(url, log, failUrls.includes(url));
    made.push(a);
    return a;
  });
  const playing = () => made.filter((a) => a.playing).map((a) => a.url);
  return { queue, log, made, playing };
}

describe('previewQueue', () => {
  it('plays batch previews one at a time in order (never overlapping)', () => {
    const { queue, made, playing } = setup();
    queue.enqueue('1');
    queue.enqueue('2');
    queue.enqueue('3');
    expect(playing()).toEqual(['1']);
    expect(queue.pending).toBe(2);

    made[0].finish();
    expect(playing()).toEqual(['2']);
    made[1].finish();
    expect(playing()).toEqual(['3']);
    made[2].finish();
    expect(playing()).toEqual([]);
    expect(queue.isPlaying).toBe(false);
  });

  it('playNow interrupts the current clip and drops the queue', () => {
    const { queue, made, playing } = setup();
    queue.enqueue('1');
    queue.enqueue('2');
    queue.playNow('single');
    expect(playing()).toEqual(['single']);
    expect(queue.pending).toBe(0);
    // A late `ended` from the interrupted clip must not advance anything
    made[0].onended?.(undefined);
    expect(playing()).toEqual(['single']);
  });

  it('clear stops playback and empties the queue', () => {
    const { queue, playing } = setup();
    queue.enqueue('1');
    queue.enqueue('2');
    queue.clear();
    expect(playing()).toEqual([]);
    expect(queue.pending).toBe(0);
    expect(queue.isPlaying).toBe(false);
  });

  it('skips a clip that cannot play and continues with the next', async () => {
    const { queue, playing } = setup(['bad']);
    queue.enqueue('bad');
    queue.enqueue('good');
    await Promise.resolve();
    await Promise.resolve();
    expect(playing()).toEqual(['good']);
  });

  it('pause holds the current clip and the queue; resume continues it', () => {
    const { queue, made, playing } = setup();
    queue.enqueue('1', 1, '#1');
    queue.enqueue('2', 1, '#2');
    queue.pause();
    expect(queue.getState()).toMatchObject({ isPlaying: true, isPaused: true, currentLabel: '#1', pending: 1 });
    expect(playing()).toEqual([]);
    // A clip generated while paused waits too
    queue.enqueue('3');
    expect(made.length).toBe(1);

    queue.resume();
    expect(playing()).toEqual(['1']);
    expect(queue.getState().isPaused).toBe(false);
    made[0].finish();
    expect(playing()).toEqual(['2']);
  });

  it('skip stops the current clip and plays the next one', () => {
    const { queue, playing } = setup();
    queue.enqueue('1', 1, '#1');
    queue.enqueue('2', 1, '#2');
    queue.skip();
    expect(playing()).toEqual(['2']);
    expect(queue.getState().currentLabel).toBe('#2');
    queue.skip();
    expect(playing()).toEqual([]);
    expect(queue.getState()).toMatchObject({ isPlaying: false, currentLabel: null, pending: 0 });
  });

  it('skipping a paused clip plays the next one unpaused', () => {
    const { queue, playing } = setup();
    queue.enqueue('1');
    queue.enqueue('2');
    queue.pause();
    queue.skip();
    expect(playing()).toEqual(['2']);
    expect(queue.getState().isPaused).toBe(false);
  });

  it('notifies subscribers of state changes until unsubscribed', () => {
    const { queue, made } = setup();
    const seen: string[] = [];
    const unsubscribe = queue.subscribe((s) => seen.push(`${s.currentLabel}:${s.isPaused}:${s.pending}`));
    queue.enqueue('1', 1, '#1');
    queue.enqueue('2', 1, '#2');
    queue.pause();
    queue.resume();
    made[0].finish();
    unsubscribe();
    queue.clear();
    expect(seen).toEqual(['#1:false:0', '#1:false:1', '#1:true:1', '#1:false:1', '#2:false:0']);
  });

  it('clamps volume to 0..1', () => {
    const { queue, made } = setup();
    queue.enqueue('loud', 1.8);
    expect(made[0].volume).toBe(1);
  });

  it('applies setMasterVolume immediately to playing and queued clips', () => {
    const { queue, made } = setup();
    queue.setMasterVolume(0.5);
    expect(queue.getMasterVolume()).toBe(0.5);
    queue.enqueue('1', 0.8);
    queue.enqueue('2', 1.0);
    expect(made[0].volume).toBeCloseTo(0.4, 5);

    queue.setMasterVolume(0.25);
    expect(made[0].volume).toBeCloseTo(0.2, 5);

    made[0].finish();
    expect(made[1].volume).toBeCloseTo(0.25, 5);
  });
});
