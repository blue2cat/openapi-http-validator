import { readFile } from 'node:fs/promises';

import { parse } from 'yaml';

import type { DocumentError, OpenApiDocument, RequestValues } from '../../src/index.ts';
import type { Case, CaseRequest, ExpectedIssue } from '../cases/types.ts';

/** What a runner saw: the response, and what the handler received. */
export interface Outcome {
  readonly status: number;
  readonly issues: readonly ExpectedIssue[];
  /** `undefined` when the handler didn't run. */
  readonly validated: RequestValues | undefined;
  /** `undefined` when the handler didn't run, or no operation matched. */
  readonly route: string | undefined;
  /** Lower-case names. */
  readonly headers: Readonly<Record<string, string>>;
  readonly body: unknown;
}

export interface StartupRejection {
  readonly startupError: DocumentError['code'];
}

export type Runner = (c: Case) => Promise<Outcome | StartupRejection>;

/** A case's request as it goes over HTTP. */
export interface WireRequest {
  readonly method: CaseRequest['method'];
  readonly url: string;
  /** Lower-case names. */
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string | undefined;
}

export function toWire({ method, url, headers = {}, json, body }: CaseRequest): WireRequest {
  const lower = lowerCaseKeys(headers);
  if (json === undefined) return { method, url, headers: lower, body };
  if (body !== undefined) throw new Error('A case request sets both `json` and `body`');
  return {
    method,
    url,
    headers: { 'content-type': 'application/json', ...lower },
    body: JSON.stringify(json),
  };
}

export function lowerCaseKeys(record: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(Object.entries(record).map(([k, v]) => [k.toLowerCase(), v]));
}

/** The `file:` URL of a fixture, from its path under `test/fixtures/`. */
export function fixtureUrl(name: string): URL {
  return new URL(`../fixtures/${name}`, import.meta.url);
}

export async function loadDocument(url: string | URL): Promise<unknown> {
  return parse(await readFile(new URL(url), 'utf8')) as unknown;
}

export function isDocument(value: unknown): value is OpenApiDocument {
  return typeof prop(value, 'openapi') === 'string';
}

export function prop(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function deepFreeze<T>(value: T, seen = new WeakSet<object>()): T {
  if (typeof value !== 'object' || value === null || seen.has(value)) return value;
  seen.add(value);
  Object.freeze(value);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Reflect.getOwnPropertyDescriptor(value, key);
    if (descriptor && 'value' in descriptor) deepFreeze(descriptor.value as unknown, seen);
  }
  return value;
}
