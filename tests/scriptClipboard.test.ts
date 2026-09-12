import { describe, it, expect } from 'vitest';
import { generatePlainScriptText, generateDialogueScriptText } from '../src/utils/scriptClipboard';
import { TextSegment, Character } from '../src/types';

describe('scriptClipboard', () => {
  const sampleSegments: TextSegment[] = [
    { id: '1', text: 'こんにちは。', speakerId: 1 },
    { id: '2', text: 'やあ、元気？', speakerId: 2 },
    { id: '3', text: '   ', speakerId: 1 }, // Empty
  ];

  const sampleCharacters: Character[] = [
    { id: 'c1', speaker_id: 1, speaker_uuid: 'u1', name: 'アリス', ref_wavs: [] },
    { id: 'c2', speaker_id: 2, speaker_uuid: 'u2', name: 'ボブ', ref_wavs: [] },
  ];

  it('generates plain script text correctly', () => {
    const plain = generatePlainScriptText(sampleSegments);
    expect(plain).toBe('こんにちは。\nやあ、元気？');
  });

  it('generates dialogue script text with speaker brackets', () => {
    const dialogue = generateDialogueScriptText(sampleSegments, sampleCharacters);
    expect(dialogue).toBe('【アリス】こんにちは。\n【ボブ】やあ、元気？');
  });

  it('uses default speaker name when character is not found', () => {
    const unmappedSegments: TextSegment[] = [{ id: '1', text: 'テストです。' }];
    const dialogue = generateDialogueScriptText(unmappedSegments, sampleCharacters, 'ナレーション');
    expect(dialogue).toBe('【ナレーション】テストです。');
  });
});
