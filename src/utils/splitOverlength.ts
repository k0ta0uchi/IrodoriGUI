import { TextSegment } from '../types';

/**
 * Splits a long text string into chunks not exceeding `maxLen` (default 250),
 * cutting at sentence boundaries (。, ！, ？, \n) or clause boundaries (、, ,) where possible.
 */
export function splitOverlengthText(text: string, maxLen: number = 250): string[] {
  if (!text || text.length <= maxLen) {
    return [text];
  }

  const chunks: string[] = [];
  let remaining = text.trim();

  while (remaining.length > maxLen) {
    // Look for sentence boundaries within maxLen
    const slice = remaining.slice(0, maxLen);
    
    // Priority 1: Sentence enders (。, ！, !, ？, ?, \n)
    let cutIndex = -1;
    for (let i = slice.length - 1; i >= Math.floor(maxLen * 0.4); i--) {
      const char = slice[i];
      if (['。', '！', '!', '？', '?', '\n'].includes(char)) {
        cutIndex = i + 1;
        break;
      }
    }

    // Priority 2: Clause boundaries (、, ,, …)
    if (cutIndex === -1) {
      for (let i = slice.length - 1; i >= Math.floor(maxLen * 0.4); i--) {
        const char = slice[i];
        if (['、', ',', '…'].includes(char)) {
          cutIndex = i + 1;
          break;
        }
      }
    }

    // Priority 3: Space boundaries
    if (cutIndex === -1) {
      for (let i = slice.length - 1; i >= Math.floor(maxLen * 0.4); i--) {
        if (slice[i] === ' ') {
          cutIndex = i + 1;
          break;
        }
      }
    }

    // Fallback: Hard cut at maxLen
    if (cutIndex === -1) {
      cutIndex = maxLen;
    }

    const chunk = remaining.slice(0, cutIndex).trim();
    if (chunk) {
      chunks.push(chunk);
    }
    remaining = remaining.slice(cutIndex).trim();
  }

  if (remaining.length > 0) {
    chunks.push(remaining);
  }

  return chunks;
}

/**
 * Scans an array of segments and splits any segment whose text exceeds `maxLen`.
 * Preserves speakerId and caption on all generated chunks.
 */
export function autoSplitOverlengthSegments(
  segments: TextSegment[],
  maxLen: number = 250
): { updatedSegments: TextSegment[]; splitCount: number } {
  let splitCount = 0;
  const updatedSegments: TextSegment[] = [];

  for (const seg of segments) {
    if (seg.text.length <= maxLen) {
      updatedSegments.push(seg);
    } else {
      const parts = splitOverlengthText(seg.text, maxLen);
      if (parts.length > 1) {
        splitCount++;
        parts.forEach((part, index) => {
          updatedSegments.push({
            id: index === 0 ? seg.id : `seg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
            text: part,
            speakerId: seg.speakerId,
            caption: seg.caption,
            status: 'idle',
            muted: seg.muted,
          });
        });
      } else {
        updatedSegments.push(seg);
      }
    }
  }

  return { updatedSegments, splitCount };
}
