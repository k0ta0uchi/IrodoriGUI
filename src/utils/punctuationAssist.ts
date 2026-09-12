import { TextSegment } from '../types';

/**
 * Common Japanese particles and conjunctions where a pause/breath (comma) is naturally placed,
 * especially in long phrases.
 */
const SAFE_BREAK_PATTERNS = [
  // 接続詞・接続助詞
  /(けれども|けれど|ですが|ですが、?|だから|なので|しかし|ただし|また|そして|それから|ところで)(?![\s、。！？])/g,
  // 条件表現
  /([ぁ-んァ-ヶー一-龠]{2,})(したら|すれば|すると|なら|たら|ば)(?![\s、。！？])/g,
  // 理由・原因
  /([ぁ-んァ-ヶー一-龠]{2,})(から|ので)(?![\s、。！？])/g,
  // 主題・提示「〜については」「〜に関しては」「〜にとって」「〜において」
  /([ぁ-んァ-ヶー一-龠]{2,})(については|に関しては|にとって|において|として|というのは)(?![\s、。！？])/g,
];

/**
 * Natural phrasing and punctuation assist for Japanese TTS.
 * Automatically inserts Japanese commas ('、') after natural phrasing points
 * when a phrase is excessively long without pauses, improving TTS intonation and rhythm.
 *
 * @param text Original script text
 * @param minRunLength Minimum character run without punctuation before considering inserting comma (default 12)
 * @returns Cleaned text with commas and the count of inserted commas
 */
export function assistPunctuation(
  text: string,
  minRunLength: number = 12
): { text: string; insertedCount: number } {
  if (!text || text.trim().length === 0) {
    return { text, insertedCount: 0 };
  }

  let result = text;
  let insertedCount = 0;

  // Split by line to preserve line breaks
  const lines = result.split('\n');
  const processedLines = lines.map((line) => {
    // If the line already has plenty of punctuation, or is short, leave as is
    if (line.length < minRunLength) return line;

    // Check chunks between existing punctuation marks
    const delimiterRegex = /([、。！？!?…〜~\s]+)/;
    const parts = line.split(delimiterRegex);

    for (let i = 0; i < parts.length; i += 2) {
      let chunk = parts[i];
      if (chunk.length >= minRunLength) {
        // Find safe break points within this long chunk
        // 1. Topic particles: 「については」「に関しては」「というのは」
        chunk = chunk.replace(
          /([ぁ-んァ-ヶー一-龠]{2,}(?:については|に関しては|にとって|において|として|というのは))([ぁ-んァ-ヶー一-龠]{2,})/g,
          (match, p1, p2) => {
            insertedCount++;
            return `${p1}、${p2}`;
          }
        );

        // 2. Conjunctions: 「ですから」「なので」「しかし」「けれど」「ただし」
        chunk = chunk.replace(
          /(^|[ぁ-んァ-ヶー一-龠]{2,})(ですから|なので|しかし|けれども|けれど|だから|ただし)([ぁ-んァ-ヶー一-龠]{2,})/g,
          (match, p1, p2, p3) => {
            insertedCount++;
            return `${p1}${p2}、${p3}`;
          }
        );

        // 3. Conditional / Cause: 「〜したら」「〜すれば」「〜なので」
        if (chunk.length >= minRunLength + 2) {
          chunk = chunk.replace(
            /([ぁ-んァ-ヶー一-龠]{2,})(したら|すれば|すると|たら|から)([ぁ-んァ-ヶー一-龠]{3,})/g,
            (match, p1, p2, p3) => {
              insertedCount++;
              return `${p1}${p2}、${p3}`;
            }
          );
        }

        // 4. Topic particle 「は」 (only when preceding length >= 3 and following >= 4, and no other commas near)
        if (chunk.length >= minRunLength + 4 && !chunk.includes('、')) {
          chunk = chunk.replace(
            /([一-龠]{2,}|[ぁ-んァ-ヶー]{3,})(は)([一-龠ぁ-んァ-ヶー]{4,})/g,
            (match, p1, p2, p3) => {
              insertedCount++;
              return `${p1}${p2}、${p3}`;
            }
          );
        }

        parts[i] = chunk;
      }
    }

    return parts.join('');
  });

  return {
    text: processedLines.join('\n'),
    insertedCount,
  };
}

/**
 * Apply punctuation assist to all segments in a script
 */
export function assistSegmentsPunctuation(
  segments: TextSegment[],
  minRunLength: number = 12
): { updatedSegments: TextSegment[]; totalInserted: number; modifiedCount: number } {
  let totalInserted = 0;
  let modifiedCount = 0;

  const updatedSegments = segments.map((seg) => {
    const { text, insertedCount } = assistPunctuation(seg.text, minRunLength);
    if (insertedCount > 0 && text !== seg.text) {
      totalInserted += insertedCount;
      modifiedCount++;
      return { ...seg, text };
    }
    return seg;
  });

  return {
    updatedSegments,
    totalInserted,
    modifiedCount,
  };
}
