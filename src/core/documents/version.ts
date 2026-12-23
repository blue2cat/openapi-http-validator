import { isRecord, own } from './location.ts';

export type Version = '3.0' | '3.1';

export function sourceVersion(document: unknown, inherited: Version = '3.1'): Version {
  const version = isRecord(document) ? own(document, 'openapi') : undefined;
  if (typeof version !== 'string') {
    return inherited;
  }

  if (version.startsWith('3.0.')) {
    return '3.0';
  }

  if (version.startsWith('3.1.')) {
    return '3.1';
  }

  return inherited;
}
