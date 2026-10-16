/**
 * File writes requested by the UI. These run as Tauri commands (not HTTP endpoints), so no web
 * page can trigger them (D4). Results keep the `{ status, ... }` / `{ status, error }` shape the
 * views already handle.
 */
import { invoke } from '@tauri-apps/api/core';

export interface SaveTextFileResult {
  status: 'success' | 'error';
  path?: string;
  error?: string;
}

export async function saveTextFile(path: string, content: string): Promise<SaveTextFileResult> {
  try {
    return await invoke<SaveTextFileResult>('save_text_file', { path, content });
  } catch (e) {
    return { status: 'error', error: String(e) };
  }
}

export interface AudioExportItem {
  source_path: string;
  target_name: string;
}

export interface BatchExportAudioResult {
  status: 'success' | 'error';
  copied_count?: number;
  destination_dir?: string;
  error?: string;
}

export async function batchExportAudio(
  destinationDir: string,
  items: AudioExportItem[],
  scriptText?: string
): Promise<BatchExportAudioResult> {
  try {
    return await invoke<BatchExportAudioResult>('batch_export_audio', {
      destination_dir: destinationDir,
      items,
      script_text: scriptText ?? null,
    });
  } catch (e) {
    return { status: 'error', error: String(e) };
  }
}

const isDataUrl = (path: string) => path.startsWith('data:');

/** Copy a generated audio file (or a silence segment's data URL) to `destination`. Throws on failure. */
export async function saveAudioAs(source: string, destination: string): Promise<void> {
  if (isDataUrl(source)) {
    await invoke('write_data_url_audio', { data_url: source, destination });
  } else {
    await invoke('copy_audio_file', { source, destination });
  }
}

/**
 * A file path for audio that may be a data URL (silence segments), so path-based tools such as
 * merge and batch export include it instead of skipping it. Throws on failure.
 */
export async function ensureAudioFile(path: string): Promise<string> {
  if (!isDataUrl(path)) return path;
  return await invoke<string>('write_data_url_audio', { data_url: path, destination: null });
}
