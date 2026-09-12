import { TextSegment } from '../types';
import { estimateSpokenDuration } from './durationEstimator';

export interface ScriptStats {
  totalSegments: number;
  activeSegments: number;
  completedSegments: number;
  totalCharacters: number;
  totalEstimatedSeconds: number;
  formattedDuration: string;
  progressPercent: number;
}

/**
 * Format total seconds into MM:SS (or MMM:SS for long duration)
 */
export function formatDurationMinutesSeconds(totalSeconds: number): string {
  const rounded = Math.round(totalSeconds);
  const minutes = Math.floor(rounded / 60);
  const seconds = rounded % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Calculate comprehensive statistics for the given script segments,
 * taking speech speed and skipped/muted status into account.
 */
export function calculateScriptStats(segments: TextSegment[], speed: number = 1.0): ScriptStats {
  const totalSegments = segments.length;
  const activeList = segments.filter((s) => !s.muted && !s.skipped);
  const activeSegments = activeList.length;
  const completedSegments = activeList.filter((s) => !!s.outputPath).length;

  let totalCharacters = 0;
  let totalEstimatedSeconds = 0;

  for (const seg of activeList) {
    const cleanLen = seg.text.replace(/\s+/g, '').length;
    totalCharacters += cleanLen;
    totalEstimatedSeconds += estimateSpokenDuration(seg.text, speed);
  }

  const progressPercent =
    activeSegments > 0 ? Math.round((completedSegments / activeSegments) * 100) : 0;

  return {
    totalSegments,
    activeSegments,
    completedSegments,
    totalCharacters,
    totalEstimatedSeconds,
    formattedDuration: formatDurationMinutesSeconds(totalEstimatedSeconds),
    progressPercent,
  };
}
