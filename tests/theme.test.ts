import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyTheme, loadSavedTheme, THEME_STORAGE_KEY } from '../src/utils/theme';

describe('theme utilities', () => {
  const storage = new Map<string, string>();
  const attrs = new Map<string, string>();

  beforeEach(() => {
    storage.clear();
    attrs.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storage.set(k, v);
      },
      removeItem: (k: string) => {
        storage.delete(k);
      },
      clear: () => storage.clear(),
    });
    vi.stubGlobal('document', {
      documentElement: {
        setAttribute: (k: string, v: string) => attrs.set(k, v),
        getAttribute: (k: string) => attrs.get(k) ?? null,
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defaults to dark when nothing is stored or stored value is invalid', () => {
    expect(loadSavedTheme()).toBe('dark');
    localStorage.setItem(THEME_STORAGE_KEY, 'sepia');
    expect(loadSavedTheme()).toBe('dark');
  });

  it('applies and persists light and dark themes', () => {
    applyTheme('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(loadSavedTheme()).toBe('light');

    applyTheme('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(loadSavedTheme()).toBe('dark');
  });
});
