/**
 * batchExportAudio.ts
 * Export all generated segment audio files into a destination directory with sequential numbering.
 */

import { TextSegment } from '../types';

export interface BatchExportItem {
  sourcePath: string;
  targetFileName: string;
  text: string;
  speakerId?: number;
}

export function buildBatchExportPlan(
  segments: TextSegment[],
  prefix: string = ''
): BatchExportItem[] {
  const items: BatchExportItem[] = [];
  let seq = 1;

  for (const seg of segments) {
    if (!seg.outputPath) continue;

    const padSeq = String(seq).padStart(3, '0');
    // Sanitize text for filename (take first 12 safe chars)
    const cleanText = seg.text
      .replace(/[\/\\:*?"<>|\r\n\t]/g, '')
      .replace(/\s+/g, '_')
      .slice(0, 15);

    const safePrefix = prefix ? `${prefix}_` : '';
    const targetFileName = `${safePrefix}${padSeq}_${cleanText || 'voice'}.wav`;

    items.push({
      sourcePath: seg.outputPath,
      targetFileName,
      text: seg.text,
      speakerId: seg.speakerId,
    });

    seq++;
  }

  return items;
}

export function generateScriptTextSummary(items: BatchExportItem[]): string {
  const lines = items.map((item, idx) => {
    const padSeq = String(idx + 1).padStart(3, '0');
    const spk = item.speakerId !== undefined ? `[話者ID: ${item.speakerId}] ` : '';
    return `${padSeq}\t${item.targetFileName}\t${spk}${item.text}`;
  });
  return lines.join('\n');
}
