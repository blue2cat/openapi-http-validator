export function parseCookieFields(header: unknown): Map<string, string[]> {
  const fields = new Map<string, string[]>();
  if (typeof header !== 'string') {
    return fields;
  }

  for (const pair of header.split(';')) {
    const index = pair.indexOf('=');
    if (index < 1) {
      continue;
    }

    const name = pair.slice(0, index).trim();
    const raw = pair.slice(index + 1).trim();
    const values = fields.get(name) ?? [];
    values.push(raw);
    fields.set(name, values);
  }
  return fields;
}

export function decodeCookie(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    // A cookie need not be URI encoded.
    return raw;
  }
}

export function parseCookies(header: unknown): Record<string, string> {
  const cookies = new Map<string, string>();
  for (const [name, [first = '']] of parseCookieFields(header)) {
    cookies.set(name, decodeCookie(first));
  }
  return Object.fromEntries(cookies);
}
