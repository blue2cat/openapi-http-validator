export function parseParameterObject(
  items: readonly string[],
): { ok: true; value: Record<string, string> } | { ok: false; code: 'type' } {
  const properties = new Map<string, string>();
  for (let index = 0; index < items.length; index += 2) {
    const key = items[index];
    const value = items[index + 1];
    if (key === undefined || value === undefined || properties.has(key)) {
      return { ok: false, code: 'type' };
    }

    properties.set(key, value);
  }
  return { ok: true, value: Object.fromEntries(properties) };
}
