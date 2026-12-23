import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';

import { createMiddleware as createFetch, type WebOptions } from '../src/fetch.ts';
import { createMiddleware as createHono, type Variables } from '../src/hono.ts';

const schema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'integer' } },
  additionalProperties: false,
};
const json = { description: 'Pet', content: { 'application/vnd.pet+json': { schema } } };
const responses = {
  200: json,
  201: {
    description: 'Text',
    content: { 'text/plain': { schema: { type: 'string', minLength: 2 } } },
  },
  202: { description: 'Stream', content: { '*/*': {} } },
  203: {
    ...json,
    headers: { 'Set-Cookie': { required: true, schema: { type: 'string', pattern: '^a=' } } },
  },
  204: { description: 'Empty' },
  503: json,
};
const spec = {
  openapi: '3.1.0',
  info: { title: 'Web responses', version: '1' },
  paths: { '/': { get: { responses } } },
};

async function fetchHandler(options: WebOptions) {
  const run = await createFetch(spec, options);
  return (response: Response) => run(new Request('https://example.org/'), () => response);
}

async function honoHandler(options: WebOptions) {
  const middleware = await createHono(spec, options);
  return (response: Response) => {
    const app = new Hono<{ Variables: Variables }>();
    app.use(middleware);
    app.get('/', () => response);
    return app.request('/');
  };
}

const cookies = ['a=1; Expires=Wed, 21 Oct 2037 07:28:00 GMT', 'b=2; HttpOnly', 'b=2; HttpOnly'];
const metadata = {
  'content-encoding': 'identity',
  etag: '"original"',
  'content-md5': 'md5',
  digest: 'digest',
  'content-digest': 'content',
  'repr-digest': 'representation',
};

function petResponse(text: string) {
  const bytes = new TextEncoder().encode(text);
  const headers = new Headers(metadata);
  headers.set('content-length', String(bytes.length));
  headers.set('x-trace', 'pet');
  for (const cookie of cookies) {
    headers.append('set-cookie', cookie);
  }
  return new Response(bytes, { status: 503, statusText: 'Busy', headers });
}

async function expectFailure(response: Response, code: string, path = '') {
  expect(response.status).toBe(500);
  expect(Object.fromEntries(response.headers)).toEqual({ 'content-type': 'application/json' });
  await expect(response.json()).resolves.toEqual({ issues: [{ in: 'response', path, code }] });
}

describe.each([
  { adapter: 'Fetch', create: fetchHandler },
  { adapter: 'Hono', create: honoHandler },
])('$adapter responses', ({ create }) => {
  const options = { validateResponses: { coerceBody: true, removeAdditionalProperties: true } };

  it('sends transformed JSON with the declared type and both cookies', async () => {
    const send = await create(options);
    const original = petResponse('{"id":"4","extra":true}');

    const response = await send(original);

    expect(response.status).toBe(503);
    expect(response.statusText).toBe('Busy');
    expect(response.headers.getSetCookie()).toEqual(cookies);
    expect(response.headers.get('x-trace')).toBe('pet');
    expect(response.headers.get('content-type')).toBe('application/vnd.pet+json');
    for (const name of [...Object.keys(metadata), 'content-length']) {
      expect(response.headers.has(name)).toBe(false);
    }
    expect(original.headers.get('etag')).toBe('"original"');
    await expect(response.text()).resolves.toBe('{"id":4}');
  });

  it('preserves unchanged bytes, validators and cookies even with transformations enabled', async () => {
    const send = await create(options);
    const text = ' { "id": 4.0 }\n';
    const original = petResponse(text);
    original.headers.set('content-type', 'Application/Vnd.Pet+Json; charset=UTF-8');

    const response = await send(original);

    expect(response.status).toBe(503);
    expect(response.statusText).toBe('Busy');
    expect([...response.headers]).toEqual([...original.headers]);
    expect(response.headers.getSetCookie()).toEqual(cookies);
    await expect(response.text()).resolves.toBe(text);
  });

  it('checks every Set-Cookie field before sending the response', async () => {
    const send = await create(options);
    const headers = new Headers();
    headers.append('set-cookie', 'b=2');
    headers.append('set-cookie', 'a=1');
    const bytes = new TextEncoder().encode('{"id":4}');

    const response = await send(new Response(bytes, { status: 203, headers }));

    expect(response.status).toBe(500);
    expect(response.headers.getSetCookie()).toEqual([]);
    await expect(response.json()).resolves.toEqual({
      issues: [{ in: 'header', path: '/set-cookie', code: 'pattern' }],
    });
  });

  it('sends the headers checked before reading the stream', async () => {
    const send = await create(options);
    const bytes = new TextEncoder().encode('{"id":4}');
    const stream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          original.headers.set('x-trace', 'changed');
          original.headers.append('set-cookie', 'b=2');
          original.headers.set('content-encoding', 'gzip');
          controller.enqueue(bytes);
          controller.close();
        },
      },
      { highWaterMark: 0 },
    );
    const headers = { 'x-trace': 'original', 'set-cookie': 'a=1' };
    const original = new Response(stream, { headers });

    const response = await send(original);

    expect(response.status).toBe(200);
    expect(response.headers.get('x-trace')).toBe('original');
    expect(response.headers.getSetCookie()).toEqual(['a=1']);
    expect(response.headers.has('content-encoding')).toBe(false);
    await expect(response.json()).resolves.toEqual({ id: 4 });
  });

  it('returns a clean error when nested JSON exceeds the runtime stack', async () => {
    const send = await create(options);
    const nested = '['.repeat(50000) + '0' + ']'.repeat(50000);
    const headers = { 'content-type': 'application/json', 'set-cookie': 'a=1' };
    const original = new Response(nested, { status: 202, headers });

    const response = await send(original);

    expect(response.headers.getSetCookie()).toEqual([]);
    await expectFailure(response, 'body_read_failed');
  });

  it('discards headers and cookies on rejected JSON', async () => {
    const send = await create(options);
    const response = await send(petResponse('{}'));

    expect(response.headers.getSetCookie()).toEqual([]);
    await expectFailure(response, 'required', '/id');
  });

  it('checks text and counts UTF-8 bytes independently from the request limit', async () => {
    const send = await create({
      validateResponses: true,
      maxResponseBodyBytes: 5,
      maxRequestBodyBytes: 0,
    });
    const response = await send(new Response('café', { status: 201 }));

    expect(response.status).toBe(201);
    expect(response.headers.get('content-type')).toBe('text/plain;charset=UTF-8');
    await expect(response.text()).resolves.toBe('café');
    const invalid = await send(new Response('x', { status: 201 }));
    await expectFailure(invalid, 'minLength');
  });

  it('cancels an oversized stream even when Content-Length understates the size', async () => {
    const send = await create({ validateResponses: true, maxResponseBodyBytes: 4 });
    const cancel = vi.fn<() => void>();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(4));
        controller.enqueue(new Uint8Array(1));
      },
      cancel,
    });
    const response = await send(new Response(stream, { headers: { 'content-length': '1' } }));

    await expectFailure(response, 'body_too_large');
    expect(cancel).toHaveBeenCalledOnce();
  });

  it.each([
    ['text/event-stream', 'identity', 'unsupported_media_type'],
    ['application/octet-stream', 'identity', 'unsupported_media_type'],
    ['text/plain; charset=latin1', 'identity', 'unsupported_media_type'],
    ['application/json', 'gzip', 'unsupported_content_encoding'],
  ])('rejects %s with %s encoding without pulling', async (type, encoding, code) => {
    const send = await create(options);
    const cancel = vi.fn<() => void>();
    const pull = vi.fn<() => void>();
    const stream = new ReadableStream({ pull, cancel }, { highWaterMark: 0 });
    const headers = { 'content-type': type, 'content-encoding': encoding };

    const response = await send(new Response(stream, { status: 202, headers }));

    await expectFailure(response, code);
    expect(pull).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('keeps bodyless response metadata and checks missing bodies', async () => {
    const send = await create(options);
    const response = await send(new Response(null, { status: 204, headers: { etag: '"v1"' } }));

    expect(response.status).toBe(204);
    expect(response.body).toBeNull();
    expect(response.headers.get('etag')).toBe('"v1"');
    const missing = await send(new Response(null));
    await expectFailure(missing, 'required');
  });

  it('drops an incorrect length on an unchanged body', async () => {
    const send = await create(options);
    const original = petResponse('{"id":4}');
    original.headers.set('content-length', '1');

    const response = await send(original);

    expect(response.headers.has('content-length')).toBe(false);
    expect(response.headers.get('etag')).toBe('"original"');
    await expect(response.text()).resolves.toBe('{"id":4}');
  });

  it('rejects a locked stream without taking ownership of the reader', async () => {
    const send = await create(options);
    const original = petResponse('{"id":4}');
    const reader = original.body?.getReader();

    const response = await send(original);

    expect(original.body?.locked).toBe(true);
    reader?.releaseLock();
    await expectFailure(response, 'body_consumed');
  });

  it('rejects malformed UTF-8 even inside a JSON string', async () => {
    const send = await create(options);
    const bytes = new Uint8Array([34, 255, 34]);

    const response = await send(new Response(bytes));

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      issues: [{ in: 'response', path: '', code: 'malformed_utf8' }],
    });
  });

  it('reports malformed input and stream failures', async () => {
    const send = await create(options);
    const broken = new ReadableStream({
      start(controller) {
        controller.error(new Error('failed'));
      },
    });
    const consumed = petResponse('{}');
    await consumed.text();

    const malformed = await send(petResponse('{'));
    const invalidBytes = new Uint8Array([255]);
    const invalidText = await send(new Response(invalidBytes));
    const failed = await send(new Response(broken));
    const reused = await send(consumed);

    expect(consumed.bodyUsed).toBe(true);
    await expectFailure(malformed, 'malformed_json');
    await expectFailure(invalidText, 'malformed_utf8');
    await expectFailure(failed, 'body_read_failed');
    await expectFailure(reused, 'body_consumed');
  });

  it('leaves streams unread with validation disabled', async () => {
    const send = await create({ maxResponseBodyBytes: 0 });
    const original = petResponse('invalid');

    const response = await send(original);

    expect(response.bodyUsed).toBe(false);
    await expect(response.text()).resolves.toBe('invalid');
  });

  it.each(['maxBodyBytes', 'maxResponseBytes'])('rejects the former %s option', async (name) => {
    const legacyOptions = { validateResponses: true, [name]: 1024 };
    await expect(create(legacyOptions)).rejects.toThrow(TypeError);
  });

  it('rejects invalid response limits at startup', async () => {
    await expect(create({ maxResponseBodyBytes: -1 })).rejects.toThrow(TypeError);
  });
});
