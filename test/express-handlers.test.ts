import express from 'express';
import express4 from 'express4';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { middleware, type Middleware } from '../src/express.ts';
import { isValidationError, type Operation } from '../src/index.ts';

const parameters = [{ in: 'path', name: 'id', required: true, schema: { type: 'integer' } }];
const responses = { 200: { description: 'OK' } };
const get = { operationId: 'getPet', 'x-handler': 'pets', parameters, responses };
const apiSpec = {
  openapi: '3.1.0',
  info: { title: 'Handlers', version: '1' },
  paths: { '/pets/{id}': { get, delete: { parameters, responses } } },
};

const read: express4.RequestHandler = (req, res) => res.json(req.params);
const remove: express.RequestHandler = (_req, res) => res.status(204).end();
type Response = express.Response | express4.Response;

function fallback(_req: unknown, res: Response) {
  res.sendStatus(418);
}

function fail(error: Error, _req: unknown, res: Response, _next: unknown) {
  const status = isValidationError(error) ? error.status : 502;
  res.status(status).send(error.name);
}

function createClient(version: number, check: Middleware) {
  if (version === 4) {
    const app = express4();
    app.use(check, fallback, fail);
    return request(app);
  }

  const app = express();
  app.use(check, fallback, fail);
  return request(app);
}

it('rejects ready when an operation has no handler', async () => {
  const check = middleware({
    apiSpec,
    resolveHandler: (operation) => (operation.operationId ? read : undefined),
  });

  await expect(check.ready).rejects.toThrow(TypeError);
});

describe.each([4, 5])('Express %i resolved handlers', (version) => {
  it('resolves once per operation and dispatches with converted path values', async () => {
    const resolveHandler = vi.fn<(operation: Operation) => typeof read | typeof remove>(
      (operation) => (operation.definition['x-handler'] === 'pets' ? read : remove),
    );
    const check = middleware({
      apiSpec,
      resolveHandler,
      writeBack: true,
      ignoreUndocumented: true,
    });
    await check.ready;
    expect(resolveHandler).toHaveBeenCalledTimes(2);

    const client = createClient(version, check);
    await client.get('/pets/42').expect(200, { id: 42 });
    await client.get('/pets/invalid').expect(400);
    await client.delete('/pets/42').expect(204);
    await client.get('/other').expect(418);
    expect(resolveHandler).toHaveBeenCalledTimes(2);
  });

  it.each([undefined, false, 'route', 'router'])(
    'treats a handler rejection with %s as an error',
    async (reason) => {
      const check = middleware({
        apiSpec,
        validateResponses: true,
        /* oxlint-disable-next-line typescript/prefer-promise-reject-errors -- Exercise non-Error rejections from application handlers. */
        resolveHandler: () => () => Promise.reject(reason),
      });

      const client = createClient(version, check);
      const result = await client.get('/pets/42').expect(502);
      expect(result.text).toBe('Error');
    },
  );

  it('keeps response checks active when the handler calls next(null)', async () => {
    const check = middleware({
      apiSpec,
      validateResponses: true,
      resolveHandler: () => (_req, _res, next) => next(null),
    });

    const client = createClient(version, check);
    const result = await client.get('/pets/42').expect(500);
    expect(result.text).toBe('ValidationError');
  });

  it('forwards handler rejections without validating the error response', async () => {
    const check = middleware({
      apiSpec,
      validateResponses: true,
      resolveHandler: () => Promise.resolve(() => Promise.reject(new Error('failed'))),
    });

    const client = createClient(version, check);
    const result = await client.get('/pets/42').expect(502);
    expect(result.text).toBe('Error');
  });
});
