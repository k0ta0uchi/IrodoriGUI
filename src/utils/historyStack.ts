/**
 * HistoryStack.ts
 * Generic Undo/Redo history stack manager.
 */
export class HistoryStack<T> {
  private past: T[] = [];
  private present: T;
  private future: T[] = [];
  private maxHistory: number;

  constructor(initialPresent: T, maxHistory: number = 20) {
    this.present = initialPresent;
    this.maxHistory = maxHistory;
  }

  /**
   * Push a new state. Clears redo future.
   */
  public push(newPresent: T): void {
    // If exact same object or identical value, avoid unnecessary push
    if (this.present === newPresent) return;

    this.past.push(this.present);
    if (this.past.length > this.maxHistory) {
      this.past.shift();
    }
    this.present = newPresent;
    this.future = [];
  }

  /**
   * Undo to previous state. Returns previous present or null.
   */
  public undo(): T | null {
    if (this.past.length === 0) return null;

    const previous = this.past.pop()!;
    this.future.unshift(this.present);
    this.present = previous;
    return this.present;
  }

  /**
   * Redo to future state. Returns next present or null.
   */
  public redo(): T | null {
    if (this.future.length === 0) return null;

    const next = this.future.shift()!;
    this.past.push(this.present);
    this.present = next;
    return this.present;
  }

  public canUndo(): boolean {
    return this.past.length > 0;
  }

  public canRedo(): boolean {
    return this.future.length > 0;
  }

  public getPresent(): T {
    return this.present;
  }

  public clear(newPresent?: T): void {
    if (newPresent !== undefined) {
      this.present = newPresent;
    }
    this.past = [];
    this.future = [];
  }
}
