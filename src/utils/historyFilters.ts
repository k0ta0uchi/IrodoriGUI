import { GenerationRecord } from '../types';

/**
 * Filters generation history records by search query, speaker id, and favorite status.
 */
export function filterHistoryRecords(
  records: GenerationRecord[],
  query: string = '',
  speakerIdFilter: string = '',
  favoritesOnly: boolean = false
): GenerationRecord[] {
  const q = query.trim().toLowerCase();

  return records.filter((rec) => {
    // 1. Favorites filter
    if (favoritesOnly && !rec.is_favorite) {
      return false;
    }

    // 2. Speaker filter
    if (speakerIdFilter) {
      let recSpeakerId: string | undefined;
      try {
        if (rec.params_json) {
          const parsed = JSON.parse(rec.params_json);
          if (parsed.speaker_id !== undefined) {
            recSpeakerId = String(parsed.speaker_id);
          }
        }
      } catch (e) {
        // Ignore parse error
      }
      if (recSpeakerId !== speakerIdFilter) {
        return false;
      }
    }

    // 3. Query filter (matches text or caption)
    if (q) {
      const matchText = rec.text.toLowerCase().includes(q);
      const matchCaption = rec.caption ? rec.caption.toLowerCase().includes(q) : false;
      if (!matchText && !matchCaption) {
        return false;
      }
    }

    return true;
  });
}
