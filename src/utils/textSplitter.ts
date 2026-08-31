/**
 * スマートテキスト分割ユーティリティ
 * 句点 (。), 感嘆符/疑問符 (！, ?, !), 改行, 括弧などの自然な切れ目で長文をセグメントに分割します。
 */

export function splitTextIntoSegments(rawText: string): string[] {
  if (!rawText || !rawText.trim()) return [];

  // 正規表現で 句点(。), 改行(\n), 感嘆符/疑問符(！!？?), 三点リーダー(…) で分割しつつ区切り文字を保持
  const rawChunks = rawText.split(/(?<=[。\n！？!?…」』）\)])/g);

  const segments: string[] = [];
  let currentBuffer = '';

  for (const chunk of rawChunks) {
    const trimmed = chunk.trim();
    if (!trimmed) continue;

    currentBuffer += chunk;

    // 句点・改行・記号で終わっており、かつある程度の長さに達していればセグメント確定
    if (/[。\n！？!?…」』）\)]$/.test(chunk) || currentBuffer.length >= 80) {
      const finalSeg = currentBuffer.trim();
      if (finalSeg) {
        segments.push(finalSeg);
      }
      currentBuffer = '';
    }
  }

  if (currentBuffer.trim()) {
    segments.push(currentBuffer.trim());
  }

  // もし全く分割されなかった場合は改行や空白でフォールバック
  if (segments.length === 0 && rawText.trim()) {
    return [rawText.trim()];
  }

  return segments;
}
