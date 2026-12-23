import express from 'express';
import express4 from 'express4';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { middleware, type ExpressOptions } from '../src/express.ts';
import type { ValidationError } from '../src/index.ts';

const schema = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'integer' } },
  additionalProperties: false,
};
const json = { 'application/json': { schema } };
const text = { 'text/plain': { schema: { type: 'string', minLength: 3 } } };
const headers = { 'X-Count': { required: true, schema: { type: 'integer', minimum: 1 } } };
const responses = {
  200: { description: 'OK', content: json },
  201: { description: 'Created', headers, content: json },
  202: { description: 'Accepted', content: text },
  204: { description: 'Empty' },
  503: { description: 'Unavailable', content: json },
};
const apiSpec = {
  openapi: '3.1.0',
  info: { title: 'Responses', version: '1' },
  paths: { '/': { get: { responses }, head: { responses } } },
};
const options = { coerceBody: true, removeAdditionalProperties: true };
type Response = express.Response | express4.Response;

function fail(error: ValidationError, _request: unknown, response: Response, _next: unknown) {
  response.status(error.status).json({ issues: error.issues });
}

it('rejects an asynchronous response error handler at startup', () => {
  const ready = Promise.resolve();
  const onError = async () => {
    await ready;
  };

  const settings = { apiSpec, validateResponses: { onError } };
  expect(() => middleware(settings)).toThrow(TypeError);
});

describe.each([4, 5])('Express %i', (version) => {
  function serve(
    send: (response: Response) => void,
    settings: ExpressOptions['validateResponses'] = options,
  ) {
    const check = middleware({ apiSpec, validateResponses: settings });
    return createClient([check], send);
  }

  function createClient(
    checks: ReturnType<typeof middleware>[],
    send: (response: Response) => void,
  ) {
    function route(_req: unknown, response: Response) {
      send(response);
    }
    if (version === 4) {
      const app = express4();
      app.use(...checks, route);
      app.use(fail);
      return request(app);
    }
    const app = express();
    app.use(...checks, route);
    app.use(fail);
    return request(app);
  }

  it.each(['json', 'send', 'end'] as const)(
    'sends transformed JSON once through %s',
    async (method) => {
      const body = Object.freeze({ id: '7', extra: true });
      const client = serve((response) => {
        response.status(201).set('X-Count', '2').set('ETag', '"old"').cookie('id', '7');
        if (method === 'end') {
          response.type('json').end(JSON.stringify(body));
          return;
        }
        response[method](body);
      });

      const result = await client.get('/').expect(201);

      expect(result.text).toBe('{"id":7}');
      expect(result.headers['x-count']).toBe('2');
      expect(result.headers['set-cookie']).toHaveLength(1);
      expect(result.headers.etag).not.toBe('"old"');
    },
  );

  it('rejects invalid headers and clears the rejected representation before error handling', async () => {
    const client = serve((response) => {
      response
        .status(201)
        .cookie('id', '7')
        .set('X-Count', '0')
        .set('Content-Encoding', 'gzip')
        .send({ id: 7 });
    });

    const result = await client.get('/').expect(500);

    expect(result.headers['set-cookie']).toBeUndefined();
    expect(result.headers['content-encoding']).toBeUndefined();
    expect(result.body).toMatchObject({
      issues: [{ in: 'header', path: '/x-count', code: 'minimum' }],
    });
  });

  it('lets Express compute HEAD headers and suppress JSON without validating the body', async () => {
    const client = serve((response) => response.json({ missing: true }));

    const result = await client.head('/').expect(200);

    expect(result.headers['content-length']).toBe('16');
    expect(result.text).toBeUndefined();
  });

  it('still checks required HEAD headers', async () => {
    const client = serve((response) => response.status(201).json({ id: 1 }));

    const result = await client.head('/');
    expect(result.status).toBe(500);
  });

  it('checks text and serialized JSON sent with send', async () => {
    const short = serve((response) => response.status(202).type('text').send('no'));
    const invalid = serve((response) => response.type('json').send('{'));
    const valid = serve((response) => response.type('json').send('{"id":"2","secret":1}'));

    const first = await short.get('/').expect(500);
    const second = await invalid.get('/').expect(500);
    await valid.get('/').expect(200, '{"id":2}');

    expect(first.body).toMatchObject({ issues: [{ in: 'response', path: '', code: 'minLength' }] });
    expect(second.body).toMatchObject({
      issues: [{ in: 'response', path: '', code: 'malformed_json' }],
    });
  });

  it('replaces malformed UTF-8 before validating buffered text', async () => {
    const bytes = Buffer.from([97, 255, 98]);
    const client = serve((response) => response.status(202).type('text').end(bytes));

    const result = await client.get('/').expect(202);

    expect(result.text).toBe('a\uFFFDb');
  });

  it('validates a buffered JSON byte sequence and numeric headers', async () => {
    const client = serve((response) => {
      response.status(201).type('json');
      response.setHeader('X-Count', 2);
      response.end(Buffer.from('{"id":"4","other":2}'));
    });

    const result = await client.get('/').expect(201);

    expect(result.text).toBe('{"id":4}');
    expect(result.headers['x-count']).toBe('2');
  });

  it('checks the bytes decoded by end and preserves its callback', async () => {
    const done = vi.fn<() => void>();
    const bytes = Buffer.from('{"id":"4","extra":true}');
    const encoded = bytes.toString('base64');
    const client = serve((response) => response.type('json').end(encoded, 'base64', done));

    await client.get('/').expect(200, { id: 4 });

    expect(done).toHaveBeenCalledOnce();
  });

  it('checks the decoded length of encoded text', async () => {
    const client = serve((response) => response.status(202).type('text').end('6162', 'hex'));

    const result = await client.get('/').expect(500);

    expect(result.body).toMatchObject({
      issues: [{ in: 'response', path: '', code: 'minLength' }],
    });
  });

  it.each(['send', 'json'] as const)(
    'preserves how Express handles a second status argument to %s',
    async (method) => {
      const client = serve((response) => {
        Reflect.apply(response[method], response, [{ id: '4' }, 503]);
      });

      const result = await client.get('/');

      expect(result.status).toBe(version === 4 ? 503 : 200);
      expect(result.body).toEqual({ id: 4 });
    },
  );

  it('checks UTF-8 text bytes passed directly to end', async () => {
    const client = serve((response) => {
      response.status(202).type('text').end(Buffer.from('café'));
    });

    const result = await client.get('/').expect(202);

    expect(result.text).toBe('café');
  });

  it('checks empty responses and preserves end callbacks', async () => {
    const done = vi.fn<() => void>();
    const empty = serve((response) => response.status(204).end(done));
    const head = serve((response) => response.end());
    const missing = serve((response) => response.end());

    await empty.get('/').expect(204);
    await head.head('/').expect(200);
    const result = await missing.get('/').expect(500);

    expect(done).toHaveBeenCalledOnce();
    expect(result.body).toMatchObject({ issues: [{ in: 'response', path: '', code: 'required' }] });
  });

  it('checks application errors and lets the error handler reply', async () => {
    const valid = serve((response) => response.status(503).json({ id: '1' }));
    const invalid = serve((response) => response.status(503).send({}));

    await valid.get('/').expect(503, { id: 1 });
    const result = await invalid.get('/').expect(500);

    expect(result.body).toMatchObject({
      issues: [{ in: 'response', path: '/id', code: 'required' }],
    });
  });

  it('reports a failure once and sends the original body when onError returns', async () => {
    const onError = vi.fn<() => void>();
    const original = { extra: true };
    const client = serve((response) => response.json(original), { ...options, onError });

    await client.get('/').expect(200, original);

    expect(onError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ status: 500 }),
      original,
      expect.objectContaining({ originalUrl: '/' }),
    );
  });

  it('forwards errors thrown by onError', async () => {
    const client = serve((response) => response.json({}), {
      onError(error) {
        throw error;
      },
    });

    const result = await client.get('/').expect(500);

    expect(result.body).toMatchObject({
      issues: [{ in: 'response', path: '/id', code: 'required' }],
    });
  });

  it('runs stacked checks once and bypasses both for error responses', async () => {
    const onError = vi.fn<() => void>();
    const first = middleware({ apiSpec, validateResponses: { onError } });
    const second = middleware({ apiSpec, validateResponses: true });
    const client = createClient([first, second], (response) => response.json({}));

    const result = await client.get('/').expect(500);

    expect(onError).toHaveBeenCalledOnce();
    expect(result.body).toMatchObject({
      issues: [{ in: 'response', path: '/id', code: 'required' }],
    });
  });

  it('bypasses pending response checks for a later request validation error', async () => {
    const onError = vi.fn<() => void>();
    const first = middleware({ apiSpec, validateResponses: { onError } });
    const paths = { '/': { post: { responses } } };
    const second = middleware({ apiSpec: { ...apiSpec, paths } });
    const client = createClient([first, second], (response) => response.end());

    const result = await client.get('/').expect(405);

    expect(result.body).toMatchObject({
      issues: [{ in: 'method', path: '', code: 'method_not_allowed' }],
    });

    expect(onError).not.toHaveBeenCalled();
  });

  it('leaves a stream alone once writes have committed the headers', async () => {
    const onError = vi.fn<() => void>();
    const client = serve(
      (response) => {
        response.write('first');
        response.end('second');
      },
      { onError },
    );

    await client.get('/').expect(200, 'firstsecond');

    expect(onError).not.toHaveBeenCalled();
  });
});
