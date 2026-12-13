import axios from 'axios';

// In-memory CSRF token only (never persisted to localStorage or sessionStorage)
let inMemoryCsrfToken: string | null = null;

export function setCsrfToken(token: string | null) {
  inMemoryCsrfToken = token;
}

export function getCsrfToken(): string | null {
  return inMemoryCsrfToken;
}

// On Vercel deployments, always route /api/* through the same-origin proxy in vercel.json
// so HttpOnly session cookies are first-party and never blocked in Incognito/private mode.
const isVercelHost =
  typeof window !== 'undefined' &&
  window.location.hostname.endsWith('.vercel.app');

const baseURL = isVercelHost
  ? ''
  : (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

export const api = axios.create({
  baseURL,
  withCredentials: true,
  headers: {
    'X-Requested-With': 'XMLHttpRequest',
  },
});

api.interceptors.request.use((config) => {
  const method = (config.method || 'get').toLowerCase();
  if (['post', 'put', 'patch', 'delete'].includes(method) && inMemoryCsrfToken) {
    config.headers['X-CSRF-Token'] = inMemoryCsrfToken;
  }
  return config;
});

export function getDocumentStreamUrl(id: string, mode: 'view' | 'download'): string {
  return `${baseURL}/api/documents/${encodeURIComponent(id)}/${mode}`;
}
