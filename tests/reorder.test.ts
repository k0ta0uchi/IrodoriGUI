import { describe, it, expect } from 'vitest';
import { reorderArray } from '../src/utils/reorder';

describe('reorderArray', () => {
  const items = ['A', 'B', 'C', 'D', 'E'];

  it('moves item downwards correctly', () => {
    // Move 'B' (index 1) to index 3
    const result = reorderArray(items, 1, 3);
    expect(result).toEqual(['A', 'C', 'D', 'B', 'E']);
  });

  it('moves item upwards correctly', () => {
    // Move 'D' (index 3) to index 0
    const result = reorderArray(items, 3, 0);
    expect(result).toEqual(['D', 'A', 'B', 'C', 'E']);
  });

  it('returns same array if indices are identical', () => {
    const result = reorderArray(items, 2, 2);
    expect(result).toEqual(items);
  });

  it('returns same array if indices are out of bounds', () => {
    const result = reorderArray(items, -1, 3);
    expect(result).toEqual(items);
    const result2 = reorderArray(items, 1, 10);
    expect(result2).toEqual(items);
  });
});
