import { describe, it, expect } from 'vitest';
import { HistoryStack } from '../src/utils/historyStack';

describe('HistoryStack utility', () => {
  it('manages undo and redo states correctly', () => {
    const stack = new HistoryStack<string>('State 1', 5);
    expect(stack.canUndo()).toBe(false);
    expect(stack.canRedo()).toBe(false);
    expect(stack.getPresent()).toBe('State 1');

    stack.push('State 2');
    expect(stack.canUndo()).toBe(true);
    expect(stack.canRedo()).toBe(false);
    expect(stack.getPresent()).toBe('State 2');

    stack.push('State 3');
    expect(stack.getPresent()).toBe('State 3');

    // Undo to State 2
    const undone = stack.undo();
    expect(undone).toBe('State 2');
    expect(stack.getPresent()).toBe('State 2');
    expect(stack.canUndo()).toBe(true);
    expect(stack.canRedo()).toBe(true);

    // Undo to State 1
    stack.undo();
    expect(stack.getPresent()).toBe('State 1');
    expect(stack.canUndo()).toBe(false);

    // Redo to State 2
    const redone = stack.redo();
    expect(redone).toBe('State 2');
    expect(stack.getPresent()).toBe('State 2');

    // Redo to State 3
    stack.redo();
    expect(stack.getPresent()).toBe('State 3');
    expect(stack.canRedo()).toBe(false);
  });

  it('limits history to maxHistory count', () => {
    const stack = new HistoryStack<number>(0, 3);
    stack.push(1);
    stack.push(2);
    stack.push(3);
    stack.push(4); // should drop 0

    stack.undo(); // 3
    stack.undo(); // 2
    stack.undo(); // 1
    expect(stack.canUndo()).toBe(false);
    expect(stack.getPresent()).toBe(1);
  });

  it('clears future on new push after undo', () => {
    const stack = new HistoryStack<string>('A', 5);
    stack.push('B');
    stack.push('C');
    stack.undo(); // present = B, future = [C]

    stack.push('D'); // future should be cleared
    expect(stack.canRedo()).toBe(false);
    expect(stack.getPresent()).toBe('D');

    // Test clear with new present
    stack.clear('Reset');
    expect(stack.canUndo()).toBe(false);
    expect(stack.canRedo()).toBe(false);
    expect(stack.getPresent()).toBe('Reset');
  });
});
