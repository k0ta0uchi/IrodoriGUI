/**
 * reorder.ts
 * Utility to reorder array elements immutably, useful for drag-and-drop or list reordering.
 */

export function reorderArray<T>(list: T[], startIndex: number, endIndex: number): T[] {
  if (startIndex < 0 || startIndex >= list.length || endIndex < 0 || endIndex >= list.length) {
    return list;
  }
  if (startIndex === endIndex) return list;

  const result = Array.from(list);
  const [removed] = result.splice(startIndex, 1);
  result.splice(endIndex, 0, removed);

  return result;
}
