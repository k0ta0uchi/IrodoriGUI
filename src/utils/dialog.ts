import { open, save } from '@tauri-apps/plugin-dialog';
import { invoke } from '@tauri-apps/api/core';

export interface PickOptions {
  title?: string;
  filterName?: string;
  extensions?: string[];
  multiple?: boolean;
  directory?: boolean;
}

export async function openFileDialog(options: PickOptions): Promise<string[]> {
  const {
    title = 'ファイルを選択',
    filterName = 'Files',
    extensions = [],
    multiple = false,
    directory = false,
  } = options;

  // Primary attempt using @tauri-apps/plugin-dialog JS API
  try {
    const filters = extensions.length > 0 ? [{ name: filterName, extensions }] : undefined;
    const result = await open({
      title,
      multiple,
      directory,
      filters,
    });

    if (result) {
      if (Array.isArray(result)) {
        return result;
      }
      return [result];
    }
    return [];
  } catch (jsErr) {
    console.warn('[Dialog] JS open API failed, falling back to Rust command:', jsErr);
    // Fallback to Rust command
    try {
      const res = await invoke<string[]>('pick_file_dialog', {
        title,
        filterName,
        extensions,
        multiple,
        directory,
      });
      return res || [];
    } catch (rustErr) {
      console.error('[Dialog] Rust pick_file_dialog command failed:', rustErr);
      return [];
    }
  }
}

export interface SaveOptions {
  title?: string;
  defaultName?: string;
  filterName?: string;
  extensions?: string[];
}

export async function saveFileDialog(options: SaveOptions): Promise<string | null> {
  const {
    title = 'ファイルを保存',
    defaultName = '',
    filterName = 'Files',
    extensions = [],
  } = options;

  try {
    const filters = extensions.length > 0 ? [{ name: filterName, extensions }] : undefined;
    const result = await save({
      title,
      defaultPath: defaultName,
      filters,
    });
    return result || null;
  } catch (jsErr) {
    console.warn('[Dialog] JS save API failed, falling back to Rust command:', jsErr);
    try {
      const res = await invoke<string | null>('save_file_dialog', {
        title,
        defaultName,
        filterName,
        extensions,
      });
      return res || null;
    } catch (rustErr) {
      console.error('[Dialog] Rust save_file_dialog command failed:', rustErr);
      return null;
    }
  }
}
