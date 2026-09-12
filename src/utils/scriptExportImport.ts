/**
 * Script Import (CSV/TSV) and SRT Subtitle Export Utility
 */

export interface ParsedScriptRow {
  text: string;
  speakerName?: string;
  caption?: string;
}

/**
 * CSV または TSV 形式の台本テキストをパースします。
 * カンマ区切りまたはタブ区切りを自動判定。
 * 形式1: セリフのみ
 * 形式2: キャラ名, セリフ
 * 形式3: キャラ名, セリフ, 演技指示
 */
export function parseCsvOrTsvScript(content: string): ParsedScriptRow[] {
  if (!content || typeof content !== 'string') return [];

  const lines = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const results: ParsedScriptRow[] = [];

  const isTsv = content.includes('\t');
  const delimiter = isTsv ? '\t' : ',';

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    // ヘッダー行のスキップ (キャラ名,セリフ... 等)
    if (trimmed.startsWith('キャラ') || trimmed.startsWith('話者') || trimmed.toLowerCase().startsWith('speaker')) {
      continue;
    }

    const cols = trimmed.split(delimiter).map((c) => c.trim().replace(/^["']|["']$/g, ''));
    if (cols.length === 1) {
      if (cols[0]) results.push({ text: cols[0] });
    } else if (cols.length === 2) {
      results.push({ speakerName: cols[0], text: cols[1] });
    } else if (cols.length >= 3) {
      results.push({ speakerName: cols[0], text: cols[1], caption: cols[2] });
    }
  }

  return results;
}

/**
 * ミリ秒を SRT タイムコード形式 (HH:MM:SS,mmm) に変換
 */
export function formatSrtTime(totalSec: number): string {
  const ms = Math.floor((totalSec % 1) * 1000);
  const totalSeconds = Math.floor(totalSec);
  const s = totalSeconds % 60;
  const m = Math.floor(totalSeconds / 60) % 60;
  const h = Math.floor(totalSeconds / 3600);

  const pad = (n: number, z: number = 2) => String(n).padStart(z, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms, 3)}`;
}

/**
 * セグメント一覧と音声秒数から SRT 字幕テキストを生成
 */
export function generateSrtSubtitles(
  segments: { text: string; durationSec: number }[],
  gapSec: number = 0.15
): string {
  let currentTime = 0.0;
  const srtBlocks: string[] = [];

  segments.forEach((seg, idx) => {
    if (!seg.text.trim()) return;

    const duration = Math.max(0.5, seg.durationSec || 1.0);
    const startTime = currentTime;
    const endTime = startTime + duration;

    const block = [
      String(idx + 1),
      `${formatSrtTime(startTime)} --> ${formatSrtTime(endTime)}`,
      seg.text.trim(),
      '',
    ].join('\n');

    srtBlocks.push(block);
    currentTime = endTime + gapSec;
  });

  return srtBlocks.join('\n');
}
