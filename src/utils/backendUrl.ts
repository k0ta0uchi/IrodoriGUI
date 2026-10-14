/**
 * Centralized backend URL configuration.
 * All frontend requests to the Irodori backend or VOICEVOX API
 * must use this utility rather than hardcoding the URL.
 */

export const BACKEND_PORT = 50021;
export const BACKEND_BASE_URL = `http://127.0.0.1:${BACKEND_PORT}`;

export function getBackendUrl(): string {
  return BACKEND_BASE_URL;
}

export function getApiUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${BACKEND_BASE_URL}${cleanPath}`;
}

export function getFileUrl(filePath: string): string {
  return `${BACKEND_BASE_URL}/api/file?path=${encodeURIComponent(filePath)}`;
}
