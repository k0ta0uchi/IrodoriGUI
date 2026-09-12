import { TextSegment } from '../types';

/**
 * Converts full-width alphanumeric characters (０-９, Ａ-Ｚ, ａ-ｚ) to standard half-width.
 */
export function convertFullWidthToHalfWidth(str: string): string {
  return str.replace(/[！-～]/g, (char) => {
    const code = char.charCodeAt(0);
    // Convert ASCII range 0x21-0x7E from full-width (0xFF01-0xFF5E)
    // Exclude special punctuation like 。、！？ if desired, but 0xFF01-0xFF5E are full-width ASCII
    // Specifically convert full-width 0-9, A-Z, a-z
    if (code >= 0xff10 && code <= 0xff19) {
      // 0-9
      return String.fromCharCode(code - 0xfee0);
    }
    if ((code >= 0xff21 && code <= 0xff3a) || (code >= 0xff41 && code <= 0xff5a)) {
      // A-Z, a-z
      return String.fromCharCode(code - 0xfee0);
    }
    return char;
  });
}

/**
 * Removes zero-width spaces, controls chars, and normalizes erratic whitespaces.
 */
export function cleanInvisibleCharacters(str: string): string {
  return str
    // Remove zero-width spaces, soft hyphens, zero-width non-joiners
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
    // Replace non-breaking spaces with normal space
    .replace(/\u00A0/g, ' ')
    // Normalize consecutive spaces/tabs to single space
    .replace(/[ \t]+/g, ' ')
    // Remove leading/trailing spaces on each line
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .trim();
}

/**
 * Comprehensively sanitizes script text for optimal TTS pronunciation and formatting.
 */
export function sanitizeScriptText(text: string): string {
  if (!text) return '';
  let sanitized = convertFullWidthToHalfWidth(text);
  sanitized = cleanInvisibleCharacters(sanitized);
  return sanitized;
}

/**
 * Sanitizes all text segments in the script array.
 */
export function sanitizeAllSegments(
  segments: TextSegment[]
): { updatedSegments: TextSegment[]; modifiedCount: number } {
  let modifiedCount = 0;
  const updatedSegments = segments.map((seg) => {
    const cleaned = sanitizeScriptText(seg.text);
    if (cleaned !== seg.text) {
      modifiedCount++;
      return {
        ...seg,
        text: cleaned,
      };
    }
    return seg;
  });

  return { updatedSegments, modifiedCount };
}
