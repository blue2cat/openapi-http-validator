export function collectFields(
  fields: Iterable<readonly [string, string]>,
): Record<string, string | string[]> {
  const values = new Map<string, string | string[]>();
  for (const [name, value] of fields) {
    const previous = values.get(name);
    if (previous === undefined) {
      values.set(name, value);
    } else if (typeof previous === 'string') {
      values.set(name, [previous, value]);
    } else {
      previous.push(value);
    }
  }
  return Object.fromEntries(values);
}
