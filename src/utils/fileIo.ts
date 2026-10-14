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
