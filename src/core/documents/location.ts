import { appendPointer, encodePointerFragment } from '../json-pointer.ts';

/** A value with its document URL and JSON Pointer. */
export interface Located {
  readonly url: string;
  readonly pointer: string;
  readonly value: unknown;
}

export function child(at: Located, key: string | number): Located {
  const { url, pointer, value: parent } = at;
  const value = isRecord(parent) || isList(parent) ? own(parent, String(key)) : undefined;
  return { url, pointer: appendPointer(pointer, key), value };
}

export function formatLocation({ url, pointer }: Pick<Located, 'url' | 'pointer'>): string {
  return `${url}#${encodePointerFragment(pointer)}`;
}

export function isList(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isReference(value: unknown): value is { readonly $ref: string } {
  return isRecord(value) && typeof own(value, '$ref') === 'string';
}

export function own(value: object, key: string): unknown {
  return Object.hasOwn(value, key) ? (Reflect.get(value, key) as unknown) : undefined;
}
