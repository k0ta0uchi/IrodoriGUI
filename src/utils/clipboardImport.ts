import { TextSegment } from '../types';
import { splitLongSegment, splitTextIntoSegments } from './textSplitter';

/**
 * Parse clipboard string into clean TextSegment array.
 * If text contains newline characters, it splits by line.
 * If text is a single paragraph with Japanese punctuation, it splits by sentence.
 */
export function parseClipboardTextToSegments(rawText: string): TextSegment[] {
  if (!rawText || !rawText.trim()) {
    return [];
  }

  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  let candidateTexts: string[] = [];

  if (lines.length > 1) {
    // One segment per line, but a line too long for one segment is split at its sentence ends
    candidateTexts = lines.flatMap(splitLongSegment);
  } else if (lines.length === 1) {
    // Single long line: split into sentences using splitTextIntoSegments
    candidateTexts = splitTextIntoSegments(lines[0]);
  }

  return candidateTexts.map((text, idx) => ({
    id: `seg_cb_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 6)}`,
    text,
    status: 'idle',
  }));
}
