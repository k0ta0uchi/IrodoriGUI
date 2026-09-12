import { GenerationRecord, Character } from '../types';
import { estimateSpokenDuration } from './durationEstimator';

export interface HistoryStats {
  totalCount: number;
  favoriteCount: number;
  ttsCount: number;
  voiceDesignCount: number;
  totalDurationSec: number;
  formattedDuration: string;
}

/**
 * Format seconds into MM:SS (or HH:MM:SS)
 */
export function formatHistoryDuration(totalSec: number): string {
  const rounded = Math.round(totalSec);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Extract speaker_id from record (field or params_json)
 */
export function extractSpeakerIdFromRecord(record: GenerationRecord): number | undefined {
  if (typeof record.speaker_id === 'number') {
    return record.speaker_id;
  }
  if (record.params_json) {
    try {
      const parsed = JSON.parse(record.params_json);
      if (typeof parsed.speaker_id === 'number') return parsed.speaker_id;
    } catch {
      // ignore
    }
  }
  return undefined;
}

/**
 * Calculate comprehensive stats for generation records.
 */
export function calculateHistoryStats(records: GenerationRecord[]): HistoryStats {
  let totalDurationSec = 0;
  let favoriteCount = 0;
  let ttsCount = 0;
  let voiceDesignCount = 0;

  for (const r of records) {
    const sec = typeof r.duration_sec === 'number' && r.duration_sec > 0
      ? r.duration_sec
      : estimateSpokenDuration(r.text || '');

    totalDurationSec += sec;

    if (r.is_favorite) {
      favoriteCount++;
    }
    if (r.mode === 'tts') {
      ttsCount++;
    } else if (r.mode === 'voicedesign') {
      voiceDesignCount++;
    }
  }

  return {
    totalCount: records.length,
    favoriteCount,
    ttsCount,
    voiceDesignCount,
    totalDurationSec: Math.round(totalDurationSec * 10) / 10,
    formattedDuration: formatHistoryDuration(totalDurationSec),
  };
}

/**
 * Filter records to find only unfavorited ones (candidates for cleanup).
 */
export function filterUnfavoritedRecords(records: GenerationRecord[]): GenerationRecord[] {
  return records.filter((r) => !r.is_favorite);
}

/**
 * Generate formatted text summary of records (e.g. for clipboard copying or archiving).
 */
export function generateHistorySummaryText(
  records: GenerationRecord[],
  characters: Character[] = []
): string {
  if (records.length === 0) return '';

  return records
    .map((r, idx) => {
      const speakerId = extractSpeakerIdFromRecord(r);
      const charName = speakerId !== undefined
        ? (characters.find((c) => c.speaker_id === speakerId)?.name || `話者(ID:${speakerId})`)
        : '未指定話者';
      const text = r.text || '(音声のみ)';
      const durationSec = typeof r.duration_sec === 'number' && r.duration_sec > 0
        ? r.duration_sec
        : estimateSpokenDuration(text);
      const durationStr = `${durationSec.toFixed(1)}s`;
      const star = r.is_favorite ? '⭐ ' : '';
      return `${star}${String(idx + 1).padStart(3, '0')}. 【${charName}】 ${text} [${durationStr}]`;
    })
    .join('\n');
}
