import { describe, it, expect } from 'vitest';
import {
  DEFAULT_PLAYBACK_RATES,
  getNextPlaybackRate,
  formatAudioSec,
  formatAudioTime,
} from '../src/utils/audioPlaybackHelpers';

describe('audioPlaybackHelpers', () => {
  it('has valid playback rate presets starting with slow audition 0.75x', () => {
    expect(DEFAULT_PLAYBACK_RATES).toEqual([0.75, 1.0, 1.25, 1.5, 2.0]);
  });

  it('cycles through playback rates cyclically', () => {
    expect(getNextPlaybackRate(0.75)).toBe(1.0);
    expect(getNextPlaybackRate(1.0)).toBe(1.25);
    expect(getNextPlaybackRate(1.25)).toBe(1.5);
    expect(getNextPlaybackRate(1.5)).toBe(2.0);
    expect(getNextPlaybackRate(2.0)).toBe(0.75);
    // Unknown rate falls back to 1.0
    expect(getNextPlaybackRate(0.3)).toBe(1.0);
  });

  it('formats seconds into precise audition time string (formatAudioSec)', () => {
    expect(formatAudioSec(0)).toBe('0.0s');
    expect(formatAudioSec(1.23)).toBe('1.2s');
    expect(formatAudioSec(15.89)).toBe('15.8s');
    expect(formatAudioSec(-1)).toBe('0.0s');
    expect(formatAudioSec(NaN)).toBe('0.0s');
  });

  it('formats seconds into standard MM:SS time string (formatAudioTime)', () => {
    expect(formatAudioTime(0)).toBe('0:00');
    expect(formatAudioTime(5)).toBe('0:05');
    expect(formatAudioTime(65)).toBe('1:05');
    expect(formatAudioTime(125)).toBe('2:05');
    expect(formatAudioTime(-10)).toBe('0:00');
  });
});
