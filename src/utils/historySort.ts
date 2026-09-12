import { GenerationRecord } from '../types';

export type HistorySortOption =
  | 'newest'
  | 'oldest'
  | 'duration_desc'
  | 'duration_asc'
  | 'length_desc'
  | 'length_asc';

export interface SortOptionLabel {
  id: HistorySortOption;
  label: string;
}

export const HISTORY_SORT_OPTIONS: SortOptionLabel[] = [
  { id: 'newest', label: '最新順' },
  { id: 'oldest', label: '作成順 (古い順)' },
  { id: 'duration_desc', label: '尺が長い順' },
  { id: 'duration_asc', label: '尺が短い順' },
  { id: 'length_desc', label: '文字数が多い順' },
  { id: 'length_asc', label: '文字数が少ない順' },
];

/**
 * Sorts generation history records according to the specified sort option
 */
export function sortHistoryRecords(
  records: GenerationRecord[],
  sortOption: HistorySortOption = 'newest'
): GenerationRecord[] {
  const cloned = [...records];

  switch (sortOption) {
    case 'oldest':
      return cloned.sort((a, b) => {
        const timeA = new Date(a.timestamp).getTime() || 0;
        const timeB = new Date(b.timestamp).getTime() || 0;
        return timeA - timeB;
      });

    case 'duration_desc':
      return cloned.sort((a, b) => (b.duration_sec || 0) - (a.duration_sec || 0));

    case 'duration_asc':
      return cloned.sort((a, b) => (a.duration_sec || 0) - (b.duration_sec || 0));

    case 'length_desc':
      return cloned.sort((a, b) => (b.text || '').length - (a.text || '').length);

    case 'length_asc':
      return cloned.sort((a, b) => (a.text || '').length - (b.text || '').length);

    case 'newest':
    default:
      return cloned.sort((a, b) => {
        const timeA = new Date(a.timestamp).getTime() || 0;
        const timeB = new Date(b.timestamp).getTime() || 0;
        return timeB - timeA;
      });
  }
}
