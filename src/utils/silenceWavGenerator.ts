/**
 * Generates a valid 16-bit PCM WAV byte array containing pure silence.
 * Default sample rate is 24000 Hz, 1 channel (mono), which matches Irodori-TTS output format.
 */
export function generateSilenceWavBytes(
  durationSeconds: number,
  sampleRate: number = 24000
): Uint8Array {
  const safeDuration = Math.max(0.1, Math.min(60.0, durationSeconds));
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const totalSamples = Math.floor(sampleRate * safeDuration);
  const dataSize = totalSamples * blockAlign;
  const bufferSize = 44 + dataSize; // 44 bytes for standard WAV header

  const buffer = new ArrayBuffer(bufferSize);
  const view = new DataView(buffer);

  // Helper to write ASCII strings
  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  // RIFF Chunk Descriptor
  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true); // file size - 8
  writeString(8, 'WAVE');

  // fmt Sub-chunk
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // SubChunk1Size (16 for PCM)
  view.setUint16(20, 1, true); // AudioFormat (1 = PCM)
  view.setUint16(22, numChannels, true); // NumChannels
  view.setUint32(24, sampleRate, true); // SampleRate
  view.setUint32(28, byteRate, true); // ByteRate
  view.setUint16(32, blockAlign, true); // BlockAlign
  view.setUint16(34, bitsPerSample, true); // BitsPerSample

  // data Sub-chunk
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  // Remaining bytes are already 0 (silence) by default in ArrayBuffer

  return new Uint8Array(buffer);
}

/**
 * Generates a base64 Data URL of a pure silence WAV file
 */
export function generateSilenceWavDataUrl(
  durationSeconds: number,
  sampleRate: number = 24000
): string {
  const bytes = generateSilenceWavBytes(durationSeconds, sampleRate);
  let binary = '';
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 = btoa(binary);
  return `data:audio/wav;base64,${base64}`;
}
