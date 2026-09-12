import { TextSegment } from '../types';

/**
 * Matching bracket / quote pairs
 */
const QUOTE_PAIRS = [
  { open: '「', close: '」' },
  { open: '『', close: '』' },
  { open: '（', close: '）' },
  { open: '(', close: ')' },
  { open: '"', close: '"' },
  { open: '“', close: '”' },
  { open: '【', close: '】' },
];

/**
 * Strips outer matched quotes / brackets from a single text line
 */
export function stripOuterQuotes(text: string): string {
  if (!text || !text.trim()) return text;

  // Preserve leading and trailing whitespace
  const match = text.match(/^(\s*)(.*?)(\s*)$/s);
  if (!match) return text;

  const leading = match[1];
  let content = match[2];
  const trailing = match[3];

  if (!content) return text;

  for (const pair of QUOTE_PAIRS) {
    if (content.startsWith(pair.open) && content.endsWith(pair.close) && content.length >= pair.open.length + pair.close.length) {
      content = content.slice(pair.open.length, content.length - pair.close.length).trim();
      return `${leading}${content}${trailing}`;
    }
  }

  return text;
}

/**
 * Wraps text in Japanese quotes (「...」) if not already quoted
 */
export function wrapWithQuotes(text: string): string {
  if (!text || !text.trim()) return text;

  const match = text.match(/^(\s*)(.*?)(\s*)$/s);
  if (!match) return text;

  const leading = match[1];
  const content = match[2];
  const trailing = match[3];

  if (!content) return text;

  // If already wrapped in any quote pair, leave as is
  for (const pair of QUOTE_PAIRS) {
    if (content.startsWith(pair.open) && content.endsWith(pair.close)) {
      return text;
    }
  }

  return `${leading}「${content}」${trailing}`;
}

/**
 * Strip outer quotes from all segments in a script
 */
export function stripQuotesFromSegments(segments: TextSegment[]): {
  updatedSegments: TextSegment[];
  modifiedCount: number;
} {
  let modifiedCount = 0;
  const updatedSegments = segments.map((seg) => {
    const updated = stripOuterQuotes(seg.text);
    if (updated !== seg.text) {
      modifiedCount++;
      return { ...seg, text: updated };
    }
    return seg;
  });

  return { updatedSegments, modifiedCount };
}

/**
 * Wrap all segments in Japanese quotes (「...」)
 */
export function wrapQuotesOnSegments(segments: TextSegment[]): {
  updatedSegments: TextSegment[];
  modifiedCount: number;
} {
  let modifiedCount = 0;
  const updatedSegments = segments.map((seg) => {
    const updated = wrapWithQuotes(seg.text);
    if (updated !== seg.text) {
      modifiedCount++;
      return { ...seg, text: updated };
    }
    return seg;
  });

  return { updatedSegments, modifiedCount };
}
