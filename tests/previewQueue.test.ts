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

  it('clamps volume to 0..1', () => {
    const { queue, made } = setup();
    queue.enqueue('loud', 1.8);
    expect(made[0].volume).toBe(1);
  });
});
