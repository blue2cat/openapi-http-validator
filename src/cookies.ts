export function parseCookies(header: unknown): Record<string, string> {
  const cookies = new Map<string, string>();
  if (typeof header !== 'string') {
    return {};
  }
  for (const pair of header.split(';')) {
    const index = pair.indexOf('=');
    if (index < 1) {
      continue;
    }
    const name = pair.slice(0, index).trim();
    if (cookies.has(name)) {
      continue;
    }
    const raw = pair.slice(index + 1).trim();
    try {
      cookies.set(name, decodeURIComponent(raw));
    } catch {
      // A cookie need not be URI encoded.
      cookies.set(name, raw);
    }
  }
  return Object.fromEntries(cookies);
}
