// Checks on the public types. Most of the work happens at compile time:
// `pnpm typecheck` fails if an @ts-expect-error line stops being an error.
import { describe, expectTypeOf, it } from 'vitest';
import type {
  OpenApiDocument,
  RequestOptions,
  RequestResult,
  RequestValues,
  ResponseOptions,
  RouteMatch,
  SecurityOptions,
  ValidationError,
  ValidatorOptions,
} from '../../src/index.ts';

const takesDocument = (doc: OpenApiDocument): OpenApiDocument => doc;

describe('OpenApiDocument', () => {
  it('accepts object literals, including x- extensions', () => {
    takesDocument({
      openapi: '3.1.0',
      info: { title: 't', version: '1' },
      paths: {},
      'x-internal': true,
    });
    expectTypeOf<{ openapi: '3.0.3'; paths: object }>().toExtend<OpenApiDocument>();
  });

  it('accepts documents typed by other libraries', () => {
    // An interface without an index signature, like openapi-types' Document.
    interface ThirdPartyDocument {
      openapi: string;
      info: { title: string; version: string };
      paths: Record<string, unknown>;
    }
    expectTypeOf<ThirdPartyDocument>().toExtend<OpenApiDocument>();
  });

  // oxlint-disable-next-line vitest/expect-expect -- only @ts-expect-error checks, which `pnpm typecheck` enforces
  it('rejects misspelled top-level keys and a missing openapi field', () => {
    // @ts-expect-error -- `path` is not a top-level field; `paths` is
    takesDocument({ openapi: '3.1.0', path: {} });
    // @ts-expect-error -- `openapi` is required
    takesDocument({ paths: {} });
  });
});

describe('results', () => {
  it('narrow on kind', () => {
    expectTypeOf<
      Extract<RequestResult, { kind: 'valid' }>['values']
    >().toEqualTypeOf<RequestValues>();
    expectTypeOf<
      Extract<RequestResult, { kind: 'invalid' }>['error']
    >().toEqualTypeOf<ValidationError>();
    expectTypeOf<Extract<RouteMatch, { kind: 'method_not_allowed' }>['allow']>().toEqualTypeOf<
      readonly string[]
    >();
  });
});

describe('options', () => {
  it('are read-only, so the validator can promise not to change them', () => {
    expectTypeOf<ValidatorOptions>().toEqualTypeOf<Readonly<ValidatorOptions>>();
    expectTypeOf<RequestOptions>().toEqualTypeOf<Readonly<RequestOptions>>();
    expectTypeOf<ResponseOptions>().toEqualTypeOf<Readonly<ResponseOptions>>();
    expectTypeOf<SecurityOptions>().toEqualTypeOf<Readonly<SecurityOptions>>();
  });
});
