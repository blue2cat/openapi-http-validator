import type { HttpRequest, HeaderValues } from '../types.ts';

export function normalizeHeaders(request: Pick<HttpRequest, 'headers'>): HeaderValues {
  const headers = new Map<string, string | string[]>();
  for (const [name, value] of Object.entries(request.headers ?? {})) {
    if (value === undefined || (typeof value !== 'string' && value.length === 0)) {
      continue;
    }

    const key = name.toLowerCase();
    const previous = headers.get(key);
    if (previous === undefined) {
      headers.set(key, typeof value === 'string' ? value : [...value]);
      continue;
    }

    const lines = typeof previous === 'string' ? [previous] : previous;
    if (typeof value === 'string') {
      lines.push(value);
    } else {
      for (const line of value) {
        lines.push(line);
      }
    }

    headers.set(key, lines);
  }
  return Object.fromEntries(headers);
}
