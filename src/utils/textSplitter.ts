/**
 * スマートテキスト分割ユーティリティ
 *
 * 【分割ルール】
 * - 分割単位は「感情表現を含む、一まとまりの発話」。
 * - …・……・...・読点（、,）では分割しない（ためらいや間として文章の中に残す）。
 * - 文末の記号は一続きで扱う（……？」や ！？ を途中で切らない）。
 * - 括弧・かぎ括弧の内側は、原則ひとまとまりにする（「……一体、何の目的で……？」は1セグメント）。
 * - 文末の絵文字は直前の文章に付ける（こんにちは。😊✨ を1セグメントにし、絵文字だけの行も前の文章に結合）。
 * - 通常の分割候補は、括弧の外側の 。！？!? と改行。ただし直後に続く閉じ括弧・文末記号・同一行の絵文字まで取り込んでから区切る。
 * - 記号・絵文字だけのセグメントを作らない（末尾の表現は前へ、導入の表現は後ろへ結合。全体が記号のみならそのまま残す）。
 */

const BRACKET_PAIRS: Record<string, string> = {
  '「': '」',
  '『': '』',
  '（': '）',
  '(': ')',
  '【': '】',
  '《': '》',
  '〈': '〉',
  '〔': '〕',
  '［': '］',
  '{': '}',
  '｛': '｝',
  '“': '”',
};

const OPEN_BRACKETS = new Set<string>(Object.keys(BRACKET_PAIRS));
const CLOSE_BRACKETS = new Set<string>(Object.values(BRACKET_PAIRS));

// スコープタグ: <soft>...</soft>, <whisper>...</whisper>, <emphasis>...</emphasis> など
const SCOPED_TAG_AT_START = /^<(\/?)([a-zA-Z][a-zA-Z0-9_-]*)>/;

/**
 * Irodori-TTS v5 のタグ（`[...]` 自由タグ・`<tag>...</tag>` スコープタグ）を除去した文字列を返します。
 */
export function stripIrodoriTags(text: string): string {
  return text
    .replace(/\[[^\]\n]*\]/g, '')
    .replace(/<\/?[a-zA-Z][a-zA-Z0-9_-]*>/g, '');
}

// 文末終止符（括弧の外側でのみ分割候補となる）
const TERMINATING_PUNCTUATION = /[。！？!?]/;

// 終止符または閉じ括弧の直後に続く文末記号（連続する感嘆符・疑問符、三点リーダー、長音符、波ダッシュ、閉じ括弧等）
const TRAILING_PUNCT_REGEX = /[。！？!?…‥.ー〜~～」』）\)】》〉〕”'’]/u;

/**
 * 指定インデックスから絵文字（セレクタ・スキンカラー修飾子・ゼロ幅接合子含む）が始まるか判定し、その文字長を返します。
 */
function matchEmojiAt(str: string, index: number): number {
  const sub = str.slice(index);
  const match = sub.match(
    /^(?:\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?(?:[\u{1F3FB}-\u{1F3FF}])?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?(?:[\u{1F3FB}-\u{1F3FF}])?)*)/u
  );
  return match && match[0] ? match[0].length : 0;
}

/**
 * 独立した発話（タグを除いた上で意味のある文字/言葉を含む、あるいは括弧付きの発話）であるかを判定します。
 */
function isStandaloneSegment(text: string): boolean {
  const trimmed = stripIrodoriTags(text).trim();
  if (!trimmed) return false;
  // 言語文字（ひらがな、カタカナ、漢字、アルファベット等）や数字を含むか
  if (/[\p{L}\p{N}]/u.test(trimmed)) return true;
  // 括弧で囲まれた発話（例: 「……？」など、文字がなくても会話・セリフとして成立するもの）
  if (/^[「『（(【《〈〔].+[」』）)】》〉〕]$/u.test(trimmed)) return true;
  return false;
}

function isTagOnlySegment(text: string): boolean {
  return text.trim().length > 0 && stripIrodoriTags(text).trim().length === 0;
}

export function splitTextIntoSegments(rawText: string): string[] {
  if (!rawText || !rawText.trim()) return [];

  // 正規化: CRLF を LF に統一
  const text = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  const rawSegments: string[] = [];
  let current = '';
  const bracketStack: string[] = [];
  const scopedTagStack: string[] = [];
  let inlineTagDepth = 0;
  let inDoubleQuote = false;

  let i = 0;
  const n = text.length;

  while (i < n) {
    const char = text[i];

    // [ ... ] 自由タグ（中身で分割せず、閉じた直後も分割確定しない）
    if (char === '[') {
      inlineTagDepth++;
      current += char;
      i++;
      continue;
    }
    if (char === ']' && inlineTagDepth > 0) {
      inlineTagDepth--;
      current += char;
      i++;
      continue;
    }

    // <tag> / </tag> スコープタグ
    if (char === '<') {
      const tagMatch = text.slice(i).match(SCOPED_TAG_AT_START);
      if (tagMatch) {
        const isClosing = tagMatch[1] === '/';
        const tagName = tagMatch[2].toLowerCase();
        if (isClosing) {
          const idx = scopedTagStack.lastIndexOf(tagName);
          if (idx !== -1) {
            scopedTagStack.splice(idx, 1);
          }
        } else {
          scopedTagStack.push(tagName);
        }
        current += tagMatch[0];
        i += tagMatch[0].length;
        continue;
      }
    }

    // インラインタグまたはスコープタグの内側では分割しない
    if (inlineTagDepth > 0 || scopedTagStack.length > 0) {
      current += char;
      i++;
      continue;
    }

    // 半角ダブルクォートのトグルハンドリング
    if (char === '"') {
      inDoubleQuote = !inDoubleQuote;
      current += char;
      i++;
      continue;
    }

    // 開き括弧
    if (OPEN_BRACKETS.has(char)) {
      bracketStack.push(BRACKET_PAIRS[char]);
      current += char;
      i++;
      continue;
    }

    // 閉じ括弧
    if (CLOSE_BRACKETS.has(char)) {
      if (bracketStack.length > 0 && bracketStack[bracketStack.length - 1] === char) {
        bracketStack.pop();
      }
      current += char;
      i++;

      // すべての括弧が閉じた直後（depth === 0）
      if (bracketStack.length === 0 && !inDoubleQuote) {
        // 直後に続く文末記号、同一行の絵文字、スペースを先読みして取り込む
        let j = i;
        while (j < n) {
          const nextChar = text[j];
          if (nextChar === '\n' || nextChar === '\r') break;

          if (TRAILING_PUNCT_REGEX.test(nextChar)) {
            current += nextChar;
            if (
              CLOSE_BRACKETS.has(nextChar) &&
              bracketStack.length > 0 &&
              bracketStack[bracketStack.length - 1] === nextChar
            ) {
              bracketStack.pop();
            }
            j++;
            continue;
          }

          const emojiLen = matchEmojiAt(text, j);
          if (emojiLen > 0) {
            current += text.slice(j, j + emojiLen);
            j += emojiLen;
            continue;
          }

          if (nextChar === ' ' || nextChar === '\t' || nextChar === '　') {
            // スペースの直後に記号や絵文字が続くか確認
            let k = j;
            while (k < n && (text[k] === ' ' || text[k] === '\t' || text[k] === '　')) k++;
            if (k < n && (TRAILING_PUNCT_REGEX.test(text[k]) || matchEmojiAt(text, k) > 0)) {
              current += text.slice(j, k);
              j = k;
              continue;
            }
            break;
          }

          break;
        }
        i = j;

        // 括弧が閉じ、直後の記号・絵文字も取り込んだのでここでセグメント確定
        if (current.trim()) {
          rawSegments.push(current.trim());
          current = '';
        }
      }
      continue;
    }

    // 括弧の内側にいる場合は、そのままバッファに追加して進む（内側では分割しない）
    if (bracketStack.length > 0 || inDoubleQuote) {
      current += char;
      i++;
      continue;
    }

    // --- ここから下は括弧の外側 (bracket depth === 0) ---

    // 改行の場合
    if (char === '\n') {
      if (current.trim()) {
        rawSegments.push(current.trim());
        current = '';
      }
      i++;
      continue;
    }

    // 文末終止符（。！？!?）の場合
    if (TERMINATING_PUNCTUATION.test(char)) {
      current += char;
      i++;

      // 直後に続く文末記号、同一行の絵文字、スペースを先読みして取り込む
      let j = i;
      while (j < n) {
        const nextChar = text[j];
        if (nextChar === '\n' || nextChar === '\r') break;

        if (TRAILING_PUNCT_REGEX.test(nextChar)) {
          current += nextChar;
          if (
            CLOSE_BRACKETS.has(nextChar) &&
            bracketStack.length > 0 &&
            bracketStack[bracketStack.length - 1] === nextChar
          ) {
            bracketStack.pop();
          }
          j++;
          continue;
        }

        const emojiLen = matchEmojiAt(text, j);
        if (emojiLen > 0) {
          current += text.slice(j, j + emojiLen);
          j += emojiLen;
          continue;
        }

        if (nextChar === ' ' || nextChar === '\t' || nextChar === '　') {
          // スペースの直後に記号や絵文字が続くか確認
          let k = j;
          while (k < n && (text[k] === ' ' || text[k] === '\t' || text[k] === '　')) k++;
          if (k < n && (TRAILING_PUNCT_REGEX.test(text[k]) || matchEmojiAt(text, k) > 0)) {
            current += text.slice(j, k);
            j = k;
            continue;
          }
          break;
        }

        break;
      }
      i = j;

      if (current.trim()) {
        rawSegments.push(current.trim());
        current = '';
      }
      continue;
    }

    // 通常の文字（ひらがな、カタカナ、漢字、リーダー …、読点 、 など）
    current += char;
    i++;
  }

  if (current.trim()) {
    rawSegments.push(current.trim());
  }

  // フェーズ 2: タグ・記号・絵文字のみのセグメントのマージ処理
  // - タグのみ（例: `[calm]`）は後ろの発話を修飾するため次のセグメントの先頭へ結合する（末尾にある場合のみ前へ）。
  // - 記号・絵文字のみのセグメントは直前のセグメントの末尾へ結合する。
  const mergedSegments: string[] = [];
  let pendingLeadingPrefix = '';

  for (const seg of rawSegments) {
    const trimmed = seg.trim();
    if (!trimmed) continue;

    if (isStandaloneSegment(trimmed)) {
      mergedSegments.push(pendingLeadingPrefix + trimmed);
      pendingLeadingPrefix = '';
    } else if (isTagOnlySegment(trimmed)) {
      pendingLeadingPrefix += trimmed;
    } else {
      // 記号や絵文字のみのセグメント
      if (mergedSegments.length > 0 && !pendingLeadingPrefix) {
        mergedSegments[mergedSegments.length - 1] += trimmed;
      } else {
        pendingLeadingPrefix += trimmed;
      }
    }
  }

  if (pendingLeadingPrefix) {
    if (mergedSegments.length > 0) {
      mergedSegments[mergedSegments.length - 1] += pendingLeadingPrefix;
    } else {
      mergedSegments.push(pendingLeadingPrefix);
    }
  }

  // フェーズ 3: 長すぎるセグメント（長いかぎ括弧のセリフなど）を内側の文末で分ける
  return mergedSegments.flatMap((s) => splitLongSegment(s.trim()));
}

/** これより長いセグメントは、内側の文末で分ける（括弧の内側でも）。 */
export const LONG_SEGMENT_CHARS = 80;
/** これより短い断片は単独のセグメントにせず、隣に結合する（短すぎると音声合成が崩れやすい）。 */
export const SMALL_SEGMENT_CHARS = 25;
/** 短い断片を結合したまとまりの上限（speech.cpp 版の 1 リクエストの上限と同じ）。 */
const MAX_MERGED_SEGMENT_CHARS = 100;

/**
 * 長いセグメントをタグの内側（`[...]` や `<tag>...</tag>`）を壊さずに文末単位へ分解します。
 */
function splitSentencesPreservingTags(segment: string): string[] {
  const sentences: string[] = [];
  let current = '';
  let inlineTagDepth = 0;
  const scopedTagStack: string[] = [];
  let i = 0;
  const n = segment.length;

  while (i < n) {
    const char = segment[i];

    if (char === '[') {
      inlineTagDepth++;
      current += char;
      i++;
      continue;
    }
    if (char === ']' && inlineTagDepth > 0) {
      inlineTagDepth--;
      current += char;
      i++;
      continue;
    }
    if (char === '<') {
      const tagMatch = segment.slice(i).match(SCOPED_TAG_AT_START);
      if (tagMatch) {
        const isClosing = tagMatch[1] === '/';
        const tagName = tagMatch[2].toLowerCase();
        if (isClosing) {
          const idx = scopedTagStack.lastIndexOf(tagName);
          if (idx !== -1) scopedTagStack.splice(idx, 1);
        } else {
          scopedTagStack.push(tagName);
        }
        current += tagMatch[0];
        i += tagMatch[0].length;
        continue;
      }
    }

    if (inlineTagDepth === 0 && scopedTagStack.length === 0 && TERMINATING_PUNCTUATION.test(char)) {
      current += char;
      i++;
      while (i < n && TRAILING_PUNCT_REGEX.test(segment[i])) {
        current += segment[i];
        i++;
      }
      sentences.push(current);
      current = '';
      continue;
    }

    current += char;
    i++;
  }

  if (current) {
    sentences.push(current);
  }
  return sentences;
}

/**
 * LONG_SEGMENT_CHARS を超えるセグメントを、内側の文末で LONG_SEGMENT_CHARS 以内のまとまりに分けます。
 * 文字は一切足さないので、分けた結果をつなげると元に戻ります（開き括弧は先頭、閉じ括弧は末尾のまとまりに残る）。
 * SMALL_SEGMENT_CHARS 未満の断片は、収まる範囲で隣のまとまりに結合します。
 * `[...]` や `<tag>...</tag>` の内側では分割しません。
 */
export function splitLongSegment(segment: string): string[] {
  if (segment.length <= LONG_SEGMENT_CHARS) return [segment];
  const sentences = splitSentencesPreservingTags(segment);
  if (sentences.length <= 1) return [segment];

  const chunks: string[] = [];
  for (const s of sentences) {
    const last = chunks.length - 1;
    if (last >= 0 && chunks[last].length + s.length <= LONG_SEGMENT_CHARS) {
      chunks[last] += s;
    } else {
      chunks.push(s);
    }
  }

  for (let i = 0; i < chunks.length && chunks.length > 1; ) {
    if (chunks[i].trim().length >= SMALL_SEGMENT_CHARS) {
      i++;
      continue;
    }
    const prev = i > 0 ? chunks[i - 1].length : Infinity;
    const next = i + 1 < chunks.length ? chunks[i + 1].length : Infinity;
    const fitsPrev = prev + chunks[i].length <= MAX_MERGED_SEGMENT_CHARS;
    const fitsNext = next + chunks[i].length <= MAX_MERGED_SEGMENT_CHARS;
    if (fitsPrev && (!fitsNext || prev <= next)) {
      chunks[i - 1] += chunks[i];
      chunks.splice(i, 1);
    } else if (fitsNext) {
      chunks[i + 1] = chunks[i] + chunks[i + 1];
      chunks.splice(i, 1);
    } else {
      i++;
    }
  }
  return chunks.map((c) => c.trim()).filter((c) => c);
}
