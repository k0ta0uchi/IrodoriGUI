import { TextSegment } from '../types';

export type RubyCleanMode = 'keep_kanji' | 'keep_reading';

/**
 * Regex for Japanese Ruby / Furigana patterns:
 * 1. Aozora Bunko style: ｜漢字《かんじ》 or 漢字《かんじ》
 * 2. Full-width/Half-width parentheses: 漢字（かんじ） or 漢字(かんじ)
 * 3. Bracket ruby: 漢字[かんじ] or 漢字［かんじ］
 */
const AOZORA_RUBY_REGEX = /｜?([一-龠々〆ヵヶ]+)《([^》]+)》/g;
const PAREN_RUBY_REGEX = /([一-龠々〆ヵヶ]+)[（\(]([ぁ-んァ-ヶー]+)[）\)]/g;
const BRACKET_RUBY_REGEX = /([一-龠々〆ヵヶ]+)[\[［]([ぁ-んァ-ヶー]+)[\]］]/g;

/**
 * Cleans furigana / ruby annotations from text based on specified mode.
 * - 'keep_kanji': keeps the kanji and removes the reading annotations.
 * - 'keep_reading': removes the kanji and replaces with the reading.
 */
export function cleanRubyFromText(
  text: string,
  mode: RubyCleanMode = 'keep_kanji'
): string {
  if (!text) return '';

  let result = text;

  if (mode === 'keep_kanji') {
    // Replace with first capture group (Kanji)
    result = result.replace(AOZORA_RUBY_REGEX, '$1');
    result = result.replace(PAREN_RUBY_REGEX, '$1');
    result = result.replace(BRACKET_RUBY_REGEX, '$1');
  } else {
    // Replace with second capture group (Reading)
    result = result.replace(AOZORA_RUBY_REGEX, '$2');
    result = result.replace(PAREN_RUBY_REGEX, '$2');
    result = result.replace(BRACKET_RUBY_REGEX, '$2');
  }

  return result;
}

/**
 * Cleans furigana from segments. Can be scoped to selected segment IDs.
 */
export function cleanRubyFromSegments(
  segments: TextSegment[],
  mode: RubyCleanMode = 'keep_kanji',
  targetIds?: Set<string>
): { updatedSegments: TextSegment[]; modifiedCount: number } {
  let modifiedCount = 0;

  const updatedSegments = segments.map((seg) => {
    if (targetIds && targetIds.size > 0 && !targetIds.has(seg.id)) {
      return seg;
    }

    const cleanedText = cleanRubyFromText(seg.text, mode);
    if (cleanedText !== seg.text) {
      modifiedCount++;
      return {
        ...seg,
        text: cleanedText,
        outputPath: undefined,
        status: 'idle' as const,
      };
    }
    return seg;
  });

  return { updatedSegments, modifiedCount };
}
