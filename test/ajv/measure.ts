import assert from 'node:assert/strict';

import { loadDocuments } from '../../src/core/documents/load.ts';
import { compileContext, compileValue } from '../../src/core/schema/context.ts';

const documentUrl = 'https://example.org/api';
const component = documentUrl + '#/components/schemas/';

function largeSpec(count: number) {
  const schemas: Record<string, unknown> = {};
  for (let index = 0; index < count; index++) {
    schemas[index] = {
      type: 'object',
      required: ['id'],
      properties: { id: { type: 'integer', minimum: index } },
    };
  }
  return { openapi: '3.1.0', components: { schemas } };
}

async function chain(length: number) {
  const root = { openapi: '3.1.0', components: { schemas: { 0: { $ref: '0' } } } };
  return loadDocuments(root, {
    documentUrl,
    readDocument: async (url) => {
      const target = new URL(url);
      const index = Number(target.pathname.slice(1));
      return index + 1 === length ? { type: 'integer' } : { $ref: String(index + 1) };
    },
  });
}

function retainedHeap(): number {
  assert(global.gc);
  global.gc();
  return process.memoryUsage().heapUsed;
}

async function measure(kind: 'large' | 'chain', size: number) {
  const source = largeSpec(kind === 'large' ? size : 0);
  const before = retainedHeap();
  const start = performance.now();
  const documents =
    kind === 'large' ? await loadDocuments(source, { documentUrl }) : await chain(size);
  const loaded = performance.now();
  const context = compileContext(documents);
  const count = kind === 'large' ? size : 1;
  const validators = Array.from({ length: count }, (_, index) =>
    compileValue(context, component + index),
  );
  const end = performance.now();
  const retained = retainedHeap() - before;

  for (const validate of validators) {
    const value = kind === 'large' ? { id: size } : size;
    assert.equal(validate({ value }), true);
    assert.equal(validate({ value: null }), false);
  }
  console.log({
    kind,
    size,
    files: documents.byUrl.size,
    loadMs: loaded - start,
    startupMs: end - start,
    retainedMiB: retained / 2 ** 20,
  });
}

async function main() {
  await measure('large', 1000);
  await measure('chain', 100);
}

void main();
