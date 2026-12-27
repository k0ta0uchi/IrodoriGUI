export type AppTheme = 'dark' | 'light';

export const THEME_STORAGE_KEY = 'irodori_gui_theme';

/**
 * Loads the persisted UI theme from localStorage, defaulting to 'dark'.
 */
export function loadSavedTheme(): AppTheme {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return saved === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

/**
 * Applies the selected theme to the document root and persists it to localStorage.
 */
export function applyTheme(theme: AppTheme): void {
  try {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.setAttribute('data-theme', theme);
    }
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage errors in restricted contexts
  }
}
