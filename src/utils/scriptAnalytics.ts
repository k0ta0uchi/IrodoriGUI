import { TextSegment, Character } from '../types';
import { estimateSpokenDuration } from './durationEstimator';

export interface SpeakerAllocation {
  speakerId?: number;
  speakerName: string;
  lineCount: number;
  charCount: number;
  charPercentage: number;
  estimatedDurationSec: number;
  completedCount: number;
}

export interface ScriptAnalyticsSummary {
  totalSegments: number;
  totalCharacters: number;
  totalEstimatedDurationSec: number;
  averageCharsPerLine: number;
  maxLineChars: number;
  minLineChars: number;
  completedSegments: number;
  completionPercentage: number;
  speakerAllocations: SpeakerAllocation[];
}

/**
 * Calculates comprehensive script analytics including per-character dialogue allocations
 */
export function calculateScriptAnalytics(
  segments: TextSegment[],
  characters: Character[] = [],
  durationScale: number = 1.0
): ScriptAnalyticsSummary {
  const totalSegments = segments.length;
  if (totalSegments === 0) {
    return {
      totalSegments: 0,
      totalCharacters: 0,
      totalEstimatedDurationSec: 0,
      averageCharsPerLine: 0,
      maxLineChars: 0,
      minLineChars: 0,
      completedSegments: 0,
      completionPercentage: 0,
      speakerAllocations: [],
    };
  }

  // Create character map for quick name lookup
  const charMap = new Map<number, string>();
  for (const c of characters) {
    if (typeof c.speaker_id === 'number') {
      charMap.set(c.speaker_id, c.name);
    }
  }

  let totalCharacters = 0;
  let totalEstimatedDurationSec = 0;
  let completedSegments = 0;
  let maxLineChars = 0;
  let minLineChars = Infinity;

  // Map of speakerId (or -1 for unassigned) to stats
  const speakerStatsMap = new Map<
    number,
    {
      speakerId?: number;
      speakerName: string;
      lineCount: number;
      charCount: number;
      estimatedDurationSec: number;
      completedCount: number;
    }
  >();

  for (const seg of segments) {
    const textLen = (seg.text || '').length;
    totalCharacters += textLen;

    const segDurationScale =
      typeof seg.durationScale === 'number' && seg.durationScale > 0
        ? seg.durationScale
        : durationScale;
    const dur = estimateSpokenDuration(seg.text || '', segDurationScale);
    totalEstimatedDurationSec += dur;

    if (textLen > maxLineChars) maxLineChars = textLen;
    if (textLen < minLineChars) minLineChars = textLen;

    const isCompleted = Boolean(seg.outputPath && seg.status === 'done');
    if (isCompleted) completedSegments++;

    const key = seg.speakerId !== undefined ? seg.speakerId : -1;
    let entry = speakerStatsMap.get(key);
    if (!entry) {
      const name =
        seg.speakerId !== undefined
          ? charMap.get(seg.speakerId) || `話者ID: ${seg.speakerId}`
          : '未割当 (デフォルト)';
      entry = {
        speakerId: seg.speakerId,
        speakerName: name,
        lineCount: 0,
        charCount: 0,
        estimatedDurationSec: 0,
        completedCount: 0,
      };
      speakerStatsMap.set(key, entry);
    }

    entry.lineCount += 1;
    entry.charCount += textLen;
    entry.estimatedDurationSec += dur;
    if (isCompleted) entry.completedCount += 1;
  }

  if (minLineChars === Infinity) minLineChars = 0;

  const averageCharsPerLine = Math.round(totalCharacters / totalSegments);
  const completionPercentage =
    totalSegments > 0 ? Math.round((completedSegments / totalSegments) * 100) : 0;

  const speakerAllocations: SpeakerAllocation[] = Array.from(
    speakerStatsMap.values()
  )
    .map((entry) => ({
      ...entry,
      charPercentage:
        totalCharacters > 0
          ? Math.round((entry.charCount / totalCharacters) * 1000) / 10
          : 0,
      estimatedDurationSec: Math.round(entry.estimatedDurationSec * 10) / 10,
    }))
    .sort((a, b) => b.charCount - a.charCount);

  return {
    totalSegments,
    totalCharacters,
    totalEstimatedDurationSec: Math.round(totalEstimatedDurationSec * 10) / 10,
    averageCharsPerLine,
    maxLineChars,
    minLineChars,
    completedSegments,
    completionPercentage,
    speakerAllocations,
  };
}

/**
 * Generates a formatted markdown report of the script analytics
 */
export function generateScriptAnalyticsReport(
  analytics: ScriptAnalyticsSummary
): string {
  const min = Math.floor(analytics.totalEstimatedDurationSec / 60);
  const sec = Math.round(analytics.totalEstimatedDurationSec % 60);
  const durStr = `${min}分${sec.toString().padStart(2, '0')}秒`;

  const lines = [
    '# 台本アナリティクス & 配役構成レポート',
    '',
    `## 全体統計`,
    `- 総セグメント数: ${analytics.totalSegments} 行`,
    `- 総文字数: ${analytics.totalCharacters.toLocaleString()} 文字`,
    `- 推定完成尺: 約 ${durStr} (${analytics.totalEstimatedDurationSec} 秒)`,
    `- 1行平均文字数: ${analytics.averageCharsPerLine} 文字 (最長: ${analytics.maxLineChars}字 / 最短: ${analytics.minLineChars}字)`,
    `- 音声生成完了率: ${analytics.completionPercentage}% (${analytics.completedSegments}/${analytics.totalSegments} 行)`,
    '',
    `## キャラクター別配役配分`,
    '| 話者名 | 行数 | 文字数 | 比率 | 推定尺 | 生成済 |',
    '|---|---|---|---|---|---|',
  ];

  for (const s of analytics.speakerAllocations) {
    const sMin = Math.floor(s.estimatedDurationSec / 60);
    const sSec = Math.round(s.estimatedDurationSec % 60);
    const sDur = `${sMin}分${sSec.toString().padStart(2, '0')}秒`;
    lines.push(
      `| ${s.speakerName} | ${s.lineCount}行 | ${s.charCount}字 | ${s.charPercentage}% | ${sDur} | ${s.completedCount}/${s.lineCount} |`
    );
  }

  return lines.join('\n');
}
