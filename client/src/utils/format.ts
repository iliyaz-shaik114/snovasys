export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(1)} ${units[idx]}`;
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function getApiErrorMessage(err: unknown, fallback = 'Request failed'): string {
  if (
    err &&
    typeof err === 'object' &&
    'response' in err &&
    err.response &&
    typeof err.response === 'object' &&
    'data' in err.response &&
    err.response.data &&
    typeof err.response.data === 'object'
  ) {
    const data = err.response.data as {
      error?: string;
      details?: Array<{ path?: string; message?: string }>;
    };
    if (Array.isArray(data.details) && data.details.length > 0) {
      return data.details.map((d) => d.message).filter(Boolean).join('; ');
    }
    if (typeof data.error === 'string' && data.error.length > 0) {
      return data.error;
    }
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}
