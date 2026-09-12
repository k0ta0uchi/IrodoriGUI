import { TextSegment } from '../types';

/**
 * Merge two adjacent text segments into a single segment.
 * Connects texts cleanly (removes excessive whitespaces between them).
 */
export function mergeAdjacentSegments(
  segments: TextSegment[],
  index: number
): { updatedSegments: TextSegment[]; success: boolean } {
  if (index < 0 || index >= segments.length - 1) {
    return { updatedSegments: segments, success: false };
  }

  const current = segments[index];
  const next = segments[index + 1];

  // Cleanly join texts
  const currentText = current.text.trim();
  const nextText = next.text.trim();

  let joinedText = '';
  if (!currentText) {
    joinedText = nextText;
  } else if (!nextText) {
    joinedText = currentText;
  } else {
    // If current text ends with punctuation or kana/kanji, join directly or with clean newline
    joinedText = `${currentText} ${nextText}`.replace(/\s+/g, ' ');
  }

  const mergedSegment: TextSegment = {
    ...current,
    text: joinedText,
    outputPath: undefined, // Reset output path as text changed
    status: 'idle',
  };

  const updatedSegments = [
    ...segments.slice(0, index),
    mergedSegment,
    ...segments.slice(index + 2),
  ];

  return { updatedSegments, success: true };
}
