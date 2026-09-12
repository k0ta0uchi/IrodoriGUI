import { TextSegment } from '../types';

/**
 * Punctuation marks that already mark the end of an utterance
 */
const EXISTING_END_MARKS = /[。！？!?…〜~]$/;

/**
 * Append Japanese period ('。') to end of sentence if not already punctuated.
 * Preserves trailing whitespaces properly.
 */
export function addTrailingPeriod(text: string): string {
  if (!text || !text.trim()) return text;

  // Split into content and trailing whitespaces/newlines
  const match = text.match(/^(.*?)(\s*)$/s);
  if (!match) return text;

  const content = match[1];
  const trailingWhitespace = match[2];

  if (!content) return text;

  // If already ends with punctuation mark, don't add
  if (EXISTING_END_MARKS.test(content)) {
    return text;
  }

  return `${content}。${trailingWhitespace}`;
}

/**
 * Remove trailing Japanese period ('。') from sentence.
 * Keeps exclamation/question marks ('！', '？', '…') intact.
 */
export function removeTrailingPeriod(text: string): string {
  if (!text || !text.trim()) return text;

  const match = text.match(/^(.*?)(\s*)$/s);
  if (!match) return text;

  let content = match[1];
  const trailingWhitespace = match[2];

  if (content.endsWith('。')) {
    content = content.slice(0, -1);
    return `${content}${trailingWhitespace}`;
  }

  return text;
}

/**
 * Add trailing period ('。') to all segments that don't end in punctuation
 */
export function addPeriodsToSegments(segments: TextSegment[]): {
  updatedSegments: TextSegment[];
  modifiedCount: number;
} {
  let modifiedCount = 0;
  const updatedSegments = segments.map((seg) => {
    const updated = addTrailingPeriod(seg.text);
    if (updated !== seg.text) {
      modifiedCount++;
      return { ...seg, text: updated };
    }
    return seg;
  });

  return { updatedSegments, modifiedCount };
}

/**
 * Remove trailing period ('。') from all segments
 */
export function removePeriodsFromSegments(segments: TextSegment[]): {
  updatedSegments: TextSegment[];
  modifiedCount: number;
} {
  let modifiedCount = 0;
  const updatedSegments = segments.map((seg) => {
    const updated = removeTrailingPeriod(seg.text);
    if (updated !== seg.text) {
      modifiedCount++;
      return { ...seg, text: updated };
    }
    return seg;
  });

  return { updatedSegments, modifiedCount };
}
