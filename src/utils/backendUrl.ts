/**
 * Centralized backend URL configuration.
 * All frontend requests to the Irodori backend or VOICEVOX API
 * must use this utility rather than hardcoding the URL.
 */
import { convertFileSrc } from '@tauri-apps/api/core';

export const BACKEND_PORT = 50021;
export const BACKEND_BASE_URL = `http://127.0.0.1:${BACKEND_PORT}`;

export function getBackendUrl(): string {
  return BACKEND_BASE_URL;
}

export function getApiUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${BACKEND_BASE_URL}${cleanPath}`;
}

/**
 * URL for reading a local file (audio playback, text imports) inside the app.
 * Served by the Tauri asset protocol, which only the app's own webview can use;
 * the HTTP `/api/file` endpoint is limited to the output folder for external tools (D4).
 * Pass `cacheBust` to force a reload of a file that was rewritten in place.
 */
export function getFileUrl(filePath: string, cacheBust?: string | number): string {
  const url = convertFileSrc(filePath);
  return cacheBust === undefined ? url : `${url}?t=${encodeURIComponent(String(cacheBust))}`;
}
