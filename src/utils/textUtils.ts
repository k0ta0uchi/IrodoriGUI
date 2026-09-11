/**
 * Irodori-TTS Studio - Text & Speech Calculation Utilities
 */

export interface SplitOptions {
  /** 改行で分割するかどうか (デフォルト: true) */
  byNewline?: boolean;
  /** 句読点（。！？!?など）で分割するかどうか (デフォルト: true) */
  byPunctuation?: boolean;
  /** 1セグメントあたりの最大文字数 (0以下の場合は無制限) */
  maxCharLength?: number;
}

/**
 * 日本語テキストを文・発話セグメント単位にインテリジェントに分割します。
 */
export function splitTextToSegments(text: string, options: SplitOptions = {}): string[] {
  const {
    byNewline = true,
    byPunctuation = true,
    maxCharLength = 120,
  } = options;

  if (!text || typeof text !== 'string') {
    return [];
  }

  // 改行コード正規化
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  let rawChunks: string[] = [];

  if (byNewline) {
    // 空行で区切られた段落または行単位で分割
    const lines = normalized.split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed) rawChunks.push(trimmed);
    }
  } else {
    rawChunks = [normalized];
  }

  if (!byPunctuation) {
    return enforceMaxLength(rawChunks, maxCharLength);
  }

  // 句読点（。！？!?）でさらに自然に分割
  const punctuatedChunks: string[] = [];
  const punctRegex = /([^。！？!?]+[。！？!?]+)/g;

  for (const chunk of rawChunks) {
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = punctRegex.exec(chunk)) !== null) {
      const part = match[0].trim();
      if (part) {
        punctuatedChunks.push(part);
      }
      lastIndex = punctRegex.lastIndex;
    }

    if (lastIndex < chunk.length) {
      const remainder = chunk.slice(lastIndex).trim();
      if (remainder) {
        punctuatedChunks.push(remainder);
      }
    }
  }

  const result = punctuatedChunks.length > 0 ? punctuatedChunks : rawChunks;
  return enforceMaxLength(result, maxCharLength);
}

/**
 * 指定文字数を超えるチャンクを、読点（、,）やスペースなど自然な位置で再分割
 */
function enforceMaxLength(chunks: string[], maxLength: number): string[] {
  if (maxLength <= 0) return chunks;

  const result: string[] = [];
  for (const chunk of chunks) {
    if (chunk.length <= maxLength) {
      result.push(chunk);
      continue;
    }

    let remaining = chunk;
    while (remaining.length > maxLength) {
      let splitAt = -1;
      const sub = remaining.slice(0, maxLength);
      const commaIndex = Math.max(sub.lastIndexOf('、'), sub.lastIndexOf(','), sub.lastIndexOf(' '));

      if (commaIndex > maxLength * 0.4) {
        splitAt = commaIndex + 1;
      } else {
        splitAt = maxLength;
      }

      result.push(remaining.slice(0, splitAt).trim());
      remaining = remaining.slice(splitAt).trim();
    }
    if (remaining.length > 0) {
      result.push(remaining);
    }
  }

  return result.filter((s) => s.length > 0);
}

/**
 * 発話速度（文字数とduration_scale）から推定発話秒数を計算します。
 * 標準的な日本語音声合成の発話速度: 約 6.5 文字/秒
 */
export function estimateSpeechDuration(
  text: string,
  durationScale: number = 1.0
): { charCount: number; estimatedSeconds: number } {
  if (!text) {
    return { charCount: 0, estimatedSeconds: 0 };
  }

  const cleaned = text.replace(/\s+/g, '');
  const charCount = cleaned.length;

  if (charCount === 0) {
    return { charCount: 0, estimatedSeconds: 0 };
  }

  const CHARS_PER_SECOND = 6.5;
  const baseSeconds = (charCount / CHARS_PER_SECOND) + 0.3;
  const estimatedSeconds = Math.max(0.5, Math.round(baseSeconds * (durationScale || 1.0) * 10) / 10);

  return { charCount, estimatedSeconds };
}

/**
 * 秒数を人間にとって読みやすい形式（「1.2秒」または「1分23秒」）に整形します。
 */
export function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return '0.0秒';

  if (seconds < 60) {
    return `${seconds.toFixed(1)}秒`;
  }

  const minutes = Math.floor(seconds / 60);
  const remainingSec = Math.round(seconds % 60);
  if (remainingSec === 0) {
    return `${minutes}分`;
  }
  return `${minutes}分${remainingSec}秒`;
}
