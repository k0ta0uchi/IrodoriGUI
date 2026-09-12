/**
 * textCleaner.ts
 * Clean and format Japanese text script to optimize for TTS inference and natural phrasing.
 */

export interface CleanTextOptions {
  normalizeNumbers?: boolean; // Convert full-width numbers to half-width
  normalizeAlphanumeric?: boolean; // Convert full-width latin letters to half-width
  cleanExcessivePunctuation?: boolean; // Reduce repeated '...' or '!!!' to clean rhythm
  cleanWhitespace?: boolean; // Remove leading/trailing spaces and collapse duplicate spaces
}

export function cleanScriptText(text: string, options: CleanTextOptions = {}): string {
  if (!text) return '';

  const opts: CleanTextOptions = {
    normalizeNumbers: true,
    normalizeAlphanumeric: true,
    cleanExcessivePunctuation: true,
    cleanWhitespace: true,
    ...options,
  };

  let cleaned = text;

  // 1. Full-width alphanumeric to half-width (0-9, A-Z, a-z)
  if (opts.normalizeNumbers) {
    cleaned = cleaned.replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
  }
  if (opts.normalizeAlphanumeric) {
    cleaned = cleaned.replace(/[Ａ-Ｚａ-ｚ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
  }

  // 2. Clean excessive punctuation
  if (opts.cleanExcessivePunctuation) {
    // Collapse multiple exclamation/question marks (e.g. ！！！ -> ！)
    cleaned = cleaned.replace(/[！!]{2,}/g, '！');
    cleaned = cleaned.replace(/[？?]{2,}/g, '？');
    // Normalize ellipses: multiple dots or leader dots to standard triple dot or …
    cleaned = cleaned.replace(/[・.]{3,}/g, '…');
    cleaned = cleaned.replace(/[…]{2,}/g, '…');
    // Remove isolated weird symbols that break TTS
    cleaned = cleaned.replace(/[～~]{2,}/g, '〜');
  }

  // 3. Clean whitespace
  if (opts.cleanWhitespace) {
    // Replace full-width space with single half-width space for non-Japanese words or strip inside Japanese
    cleaned = cleaned.replace(/\u3000/g, ' ');
    cleaned = cleaned.replace(/[ \t]+/g, ' ');
    cleaned = cleaned.trim();
  }

  return cleaned;
}
