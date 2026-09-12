import { describe, it, expect } from 'vitest';
import {
  generateSilenceWavBytes,
  generateSilenceWavDataUrl,
} from '../src/utils/silenceWavGenerator';

describe('silenceWavGenerator utility', () => {
  it('generates a valid WAV buffer with correct RIFF headers', () => {
    const bytes = generateSilenceWavBytes(1.0, 24000);

    // Header checks
    const headerStr = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    expect(headerStr).toBe('RIFF');

    const waveStr = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    expect(waveStr).toBe('WAVE');

    const fmtStr = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    expect(fmtStr).toBe('fmt ');

    const dataStr = String.fromCharCode(bytes[36], bytes[37], bytes[38], bytes[39]);
    expect(dataStr).toBe('data');

    // Total size check: 44 bytes header + (24000 * 2 bytes = 48000 bytes) = 48044 bytes
    expect(bytes.length).toBe(44 + 48000);
  });

  it('clamps minimum duration to 0.1s', () => {
    const bytes = generateSilenceWavBytes(0.01, 24000);
    // 0.1s * 24000 samples * 2 bytes = 4800 bytes data + 44 bytes header = 4844
    expect(bytes.length).toBe(44 + 4800);
  });

  it('generates a valid data URI', () => {
    const dataUrl = generateSilenceWavDataUrl(0.5, 24000);
    expect(dataUrl.startsWith('data:audio/wav;base64,')).toBe(true);
    expect(dataUrl.length).toBeGreaterThan(100);
  });
});
