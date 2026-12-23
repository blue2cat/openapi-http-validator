import type { Case, SerDes } from './types.ts';

const codecs: readonly SerDes[] = [
  ...['date', 'date-time'].map((format) => ({
    format,
    deserialize: (value: string) => new Date(value),
    serialize: (value: unknown) => {
      if (!(value instanceof Date)) throw new TypeError('Expected Date');
      return format === 'date' ? value.toISOString().slice(0, 10) : value.toISOString();
    },
  })),
  {
    format: 'mongo-objectid',
    deserialize: (id) => ({ id }),
    serialize: (value) =>
      typeof value === 'object' && value && 'id' in value ? String(value.id) : String(value),
  },
];
const serializers = codecs.map(({ format, serialize }) => ({
  format,
  ...(serialize && { serialize }),
}));
const lists: readonly SerDes[] = [
  ...codecs,
  {
    format: 'string-list',
    deserialize: (value) => value.split(',').map((item) => item.trim()),
    serialize: (value) => (Array.isArray(value) ? value.join(',') : String(value)),
  },
];
const date = new Date('2020-12-20T07:28:19.213Z');
export const serializationCases: readonly Case[] = [
  {
    id: 'serialization.nested-get',
    from: '699.spec.ts › 699 › should control GOOD id format and get a response in expected format',
    spec: 'eov/resources/699.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: codecs,
      customFormats: { 'string-list': () => true },
    },
    request: { method: 'GET', url: '/v1/users/5fdefd13a6640bb5fb5fa925' },
    expect: {
      status: 200,
      validated: { path: { id: { id: '5fdefd13a6640bb5fb5fa925' } } },
      body: {
        id: '5fdefd13a6640bb5fb5fa925',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-12-20',
        shortOrLong: 'a',
        history: [{ modificationDate: '2020-12-20' }],
        historyWithoutRef: [{ modificationDate: '2020-12-20' }],
      },
    },
    respond: {
      body: {
        id: { id: '5fdefd13a6640bb5fb5fa925' },
        creationDateTime: date,
        creationDate: date,
        shortOrLong: 'a',
        history: [{ modificationDate: date }],
        historyWithoutRef: [{ modificationDate: date }],
      },
    },
  },
  {
    id: 'serialization.nested-post',
    from: '699.spec.ts › 699 › should POST also works with deserialize on request then serialize en response',
    spec: 'eov/resources/699.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: codecs,
      customFormats: { 'string-list': () => true },
    },
    request: {
      method: 'POST',
      url: '/v1/users',
      json: {
        id: '5fdefd13a6640bb5fb5fa925',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-12-20',
        shortOrLong: 'ab',
        history: [{ modificationDate: '2020-12-20' }],
        historyWithoutRef: [{ modificationDate: '2020-12-20' }],
      },
    },
    expect: {
      status: 200,
      validated: {
        body: {
          id: { id: '5fdefd13a6640bb5fb5fa925' },
          creationDateTime: new Date('2020-12-20T07:28:19.213Z'),
          creationDate: new Date('2020-12-20T00:00:00.000Z'),
          shortOrLong: { id: 'ab' },
          history: [{ modificationDate: new Date('2020-12-20T00:00:00.000Z') }],
          historyWithoutRef: [{ modificationDate: new Date('2020-12-20T00:00:00.000Z') }],
        },
      },
      body: {
        id: '5fdefd13a6640bb5fb5fa925',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-12-20',
        shortOrLong: 'ab',
        history: [{ modificationDate: '2020-12-20' }],
        historyWithoutRef: [{ modificationDate: '2020-12-20' }],
      },
    },
    respond: {
      body: {
        id: { id: '5fdefd13a6640bb5fb5fa925' },
        creationDateTime: date,
        creationDate: date,
        shortOrLong: 'ab',
        history: [{ modificationDate: date }],
        historyWithoutRef: [{ modificationDate: date }],
      },
    },
  },
  {
    id: 'serialization.nested-invalid-date',
    from: '699.spec.ts › 699 › should POST throw error on invalid schema Date',
    spec: 'eov/resources/699.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: codecs,
      customFormats: { 'string-list': () => true },
    },
    request: {
      method: 'POST',
      url: '/v1/users',
      json: {
        id: '5fdefd13a6640bb5fb5fa925',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-12-20',
        history: [{ modificationDate: '2020-1f-20' }],
        historyWithoutRef: [{ modificationDate: '2020-12-20' }],
      },
    },
    expect: {
      status: 400,
      issues: [{ in: 'body', path: '/history/0/modificationDate', code: 'format' }],
    },
  },
  {
    id: 'serialization.inline-invalid-date',
    from: '699.spec.ts › 699 › should POST throw error on invalid schema Date (2)',
    spec: 'eov/resources/699.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: codecs,
      customFormats: { 'string-list': () => true },
    },
    request: {
      method: 'POST',
      url: '/v1/users',
      json: {
        id: '5fdefd13a6640bb5fb5fa925',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-12-20',
        history: [{ modificationDate: '2020-12-20' }],
        historyWithoutRef: [{ modificationDate: '2020-1f-20' }],
      },
    },
    expect: {
      status: 400,
      issues: [{ in: 'body', path: '/historyWithoutRef/0/modificationDate', code: 'format' }],
    },
  },
  {
    id: 'serialization.serialize-nested-get',
    from: '699.spec.ts › 699 serialize response components only › should control GOOD id format and get a response in expected format',
    spec: 'eov/resources/699.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: serializers,
      customFormats: { 'string-list': () => true },
    },
    request: { method: 'GET', url: '/v1/users/5fdefd13a6640bb5fb5fa925' },
    expect: {
      status: 200,
      validated: { path: { id: '5fdefd13a6640bb5fb5fa925' } },
      body: {
        id: '5fdefd13a6640bb5fb5fa925',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-12-20',
        shortOrLong: 'a',
        history: [{ modificationDate: '2020-12-20' }],
        historyWithoutRef: [{ modificationDate: '2020-12-20' }],
      },
    },
    respond: {
      body: {
        id: { id: '5fdefd13a6640bb5fb5fa925' },
        creationDateTime: date,
        creationDate: date,
        shortOrLong: 'a',
        history: [{ modificationDate: date }],
        historyWithoutRef: [{ modificationDate: date }],
      },
    },
  },
  {
    id: 'serialization.serialize-nested-post',
    from: '699.spec.ts › 699 serialize response components only › should POST also works with deserialize on request then serialize en response',
    spec: 'eov/resources/699.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: serializers,
      customFormats: { 'string-list': () => true },
    },
    request: {
      method: 'POST',
      url: '/v1/users',
      json: {
        id: '5fdefd13a6640bb5fb5fa925',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-12-20',
        history: [{ modificationDate: '2020-12-20' }],
        historyWithoutRef: [{ modificationDate: '2020-12-20' }],
      },
    },
    expect: {
      status: 200,
      validated: {
        body: {
          id: '5fdefd13a6640bb5fb5fa925',
          creationDateTime: '2020-12-20T07:28:19.213Z',
          creationDate: '2020-12-20',
          history: [{ modificationDate: '2020-12-20' }],
          historyWithoutRef: [{ modificationDate: '2020-12-20' }],
        },
      },
      body: {
        id: '5fdefd13a6640bb5fb5fa925',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-12-20',
        history: [{ modificationDate: '2020-12-20' }],
        historyWithoutRef: [{ modificationDate: '2020-12-20' }],
      },
    },
    respond: {
      body: {
        id: { id: '5fdefd13a6640bb5fb5fa925' },
        creationDateTime: date,
        creationDate: date,
        history: [{ modificationDate: date }],
        historyWithoutRef: [{ modificationDate: date }],
      },
    },
  },
  {
    id: 'serialization.serialize-nested-invalid-date',
    from: '699.spec.ts › 699 serialize response components only › should POST throw error on invalid schema Date',
    spec: 'eov/resources/699.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: serializers,
      customFormats: { 'string-list': () => true },
    },
    request: {
      method: 'POST',
      url: '/v1/users',
      json: {
        id: '5fdefd13a6640bb5fb5fa925',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-12-20',
        history: [{ modificationDate: '2020-1f-20' }],
        historyWithoutRef: [{ modificationDate: '2020-12-20' }],
      },
    },
    expect: {
      status: 400,
      issues: [{ in: 'body', path: '/history/0/modificationDate', code: 'format' }],
    },
    respond: {
      body: {
        id: { id: '5fdefd13a6640bb5fb5fa925' },
        creationDateTime: date,
        creationDate: date,
        history: [{ modificationDate: null }],
        historyWithoutRef: [{ modificationDate: date }],
      },
    },
  },
  {
    id: 'serialization.serialize-inline-invalid-date',
    from: '699.spec.ts › 699 serialize response components only › should POST throw error on invalid schema Date (2)',
    spec: 'eov/resources/699.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: serializers,
      customFormats: { 'string-list': () => true },
    },
    request: {
      method: 'POST',
      url: '/v1/users',
      json: {
        id: '5fdefd13a6640bb5fb5fa925',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-12-20',
        history: [{ modificationDate: '2020-12-20' }],
        historyWithoutRef: [{ modificationDate: '2020-1f-20' }],
      },
    },
    expect: {
      status: 400,
      issues: [{ in: 'body', path: '/historyWithoutRef/0/modificationDate', code: 'format' }],
    },
    respond: {
      body: {
        id: { id: '5fdefd13a6640bb5fb5fa925' },
        creationDateTime: date,
        creationDate: date,
        history: [{ modificationDate: date }],
        historyWithoutRef: [{ modificationDate: null }],
      },
    },
  },
  {
    id: 'serialization.nested-wrong-type',
    from: '699.spec.ts › 699 serialize response components only › should throw error 500 on invalid object type instead of Date expected',
    spec: 'eov/resources/699.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: serializers,
      customFormats: { 'string-list': () => true },
    },
    request: {
      method: 'GET',
      url: '/v1/users/5fdefd13a6640bb5fb5fa925?baddateresponse=functionNotExists',
    },
    expect: {
      status: 500,
      issues: [{ in: 'response', path: '/history/0/modificationDate', code: 'serdes' }],
      validated: {
        path: { id: '5fdefd13a6640bb5fb5fa925' },
        query: { baddateresponse: 'functionNotExists' },
      },
    },
    respond: {
      body: {
        id: { id: '5fdefd13a6640bb5fb5fa925' },
        creationDateTime: date,
        creationDate: date,
        shortOrLong: 'a',
        history: [{ modificationDate: {} }],
        historyWithoutRef: [{ modificationDate: date }],
      },
    },
  },
  {
    id: 'serialization.inline-wrong-type',
    from: '699.spec.ts › 699 serialize response components only › should throw error 500 on invalid object type instead of Date expected (2)',
    spec: 'eov/resources/699.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: serializers,
      customFormats: { 'string-list': () => true },
    },
    request: {
      method: 'GET',
      url: '/v1/users/5fdefd13a6640bb5fb5fa925?baddateresponse=functionNotExistsWithoutRef',
    },
    expect: {
      status: 500,
      issues: [{ in: 'response', path: '/historyWithoutRef/0/modificationDate', code: 'serdes' }],
      validated: {
        path: { id: '5fdefd13a6640bb5fb5fa925' },
        query: { baddateresponse: 'functionNotExistsWithoutRef' },
      },
    },
    respond: {
      body: {
        id: { id: '5fdefd13a6640bb5fb5fa925' },
        creationDateTime: date,
        creationDate: date,
        shortOrLong: 'a',
        history: [{ modificationDate: date }],
        historyWithoutRef: [{ modificationDate: {} }],
      },
    },
  },
  {
    id: 'serialization.additional-properties',
    from: '821.spec.ts › issue #821 - serialization inside addiotionalProperties › serializa both outer and inner date in addiotionalProperties',
    spec: 'eov/resources/699.yaml',
    options: { validateRequests: true, validateResponses: true },
    request: { method: 'GET', url: '/test' },
    expect: {
      status: 200,
      body: {
        outer_date: '2020-12-20T07:28:19.213Z',
        other_info: { something: { inner_date: '2020-12-20T07:28:19.213Z' } },
      },
    },
    respond: {
      status: 200,
      body: { outer_date: date, other_info: { something: { inner_date: date } } },
    },
  },
  {
    id: 'serialization.invalid-path-id',
    from: 'serdes.spec.ts › serdes › should control BAD id format and throw an error',
    spec: 'eov/resources/serdes.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: codecs,
      customFormats: { 'string-list': () => true },
    },
    request: { method: 'GET', url: '/v1/users/1234' },
    expect: { status: 400, issues: [{ in: 'path', path: '/id', code: 'pattern' }] },
    respond: {
      body: {
        id: { id: '5fdefd13a6640bb5fb5fa925' },
        creationDateTime: date,
        creationDate: date,
        shortOrLong: 'a',
      },
    },
  },
  {
    id: 'serialization.query-dates',
    from: 'serdes.spec.ts › serdes › should control GOOD id format and get a response in expected format',
    spec: 'eov/resources/serdes.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: codecs,
      customFormats: { 'string-list': () => true },
    },
    request: {
      method: 'GET',
      url: '/v1/users/5fdefd13a6640bb5fb5fa925?date-time-from-inline=2019-11-20T01%3A11%3A54.930Z&date-time-from-schema=2020-11-20T01%3A11%3A54.930Z',
    },
    expect: {
      status: 200,
      validated: {
        path: { id: { id: '5fdefd13a6640bb5fb5fa925' } },
        query: {
          'date-time-from-inline': new Date('2019-11-20T01:11:54.930Z'),
          'date-time-from-schema': new Date('2020-11-20T01:11:54.930Z'),
        },
      },
      body: {
        id: '5fdefd13a6640bb5fb5fa925',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-12-20',
        shortOrLong: 'a',
      },
    },
    respond: {
      body: {
        id: { id: '5fdefd13a6640bb5fb5fa925' },
        creationDateTime: date,
        creationDate: date,
        shortOrLong: 'a',
      },
    },
  },
  {
    id: 'serialization.body-dates',
    from: 'serdes.spec.ts › serdes › should POST also works with deserialize on request then serialize en response',
    spec: 'eov/resources/serdes.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: codecs,
      customFormats: { 'string-list': () => true },
    },
    request: {
      method: 'POST',
      url: '/v1/users',
      json: {
        id: '5fdefd13a6640bb5fb5fa925',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDateTimeInline: '2019-11-21T07:24:19.213Z',
        creationDate: '2020-12-20',
        shortOrLong: 'ab',
      },
    },
    expect: {
      status: 200,
      validated: {
        body: {
          id: { id: '5fdefd13a6640bb5fb5fa925' },
          creationDateTime: new Date('2020-12-20T07:28:19.213Z'),
          creationDateTimeInline: new Date('2019-11-21T07:24:19.213Z'),
          creationDate: new Date('2020-12-20T00:00:00.000Z'),
          shortOrLong: { id: 'ab' },
        },
      },
      body: {
        id: '5fdefd13a6640bb5fb5fa925',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDateTimeInline: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-12-20',
        shortOrLong: 'ab',
      },
    },
    respond: {
      body: {
        id: { id: '5fdefd13a6640bb5fb5fa925' },
        creationDateTime: date,
        creationDateTimeInline: date,
        creationDate: date,
        shortOrLong: 'ab',
      },
    },
  },
  {
    id: 'serialization.invalid-body-id',
    from: 'serdes.spec.ts › serdes › should POST throw error on invalid schema ObjectId',
    spec: 'eov/resources/serdes.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: codecs,
      customFormats: { 'string-list': () => true },
    },
    request: {
      method: 'POST',
      url: '/v1/users',
      json: {
        id: '5fdefd13a6640bb5fb5fa',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-12-20',
        shortOrLong: 'abcd',
      },
    },
    expect: { status: 400, issues: [{ in: 'body', path: '/id', code: 'pattern' }] },
  },
  {
    id: 'serialization.invalid-date',
    from: 'serdes.spec.ts › serdes › should POST throw error on invalid schema Date',
    spec: 'eov/resources/serdes.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: codecs,
      customFormats: { 'string-list': () => true },
    },
    request: {
      method: 'POST',
      url: '/v1/users',
      json: {
        id: '5fdefd13a6640bb5fb5fa925',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-1f-20',
      },
    },
    expect: { status: 400, issues: [{ in: 'body', path: '/creationDate', code: 'format' }] },
  },
  {
    id: 'serialization.any-of',
    from: 'serdes.spec.ts › serdes › should enforce anyOf validations',
    spec: 'eov/resources/serdes.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: codecs,
      customFormats: { 'string-list': () => true },
    },
    request: {
      method: 'POST',
      url: '/v1/users',
      json: {
        id: '5fdefd13a6640bb5fb5fa925',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-12-20',
        shortOrLong: 'abc',
      },
    },
    expect: {
      status: 400,
      issues: [
        { in: 'body', path: '/shortOrLong', code: 'maxLength' },
        { in: 'body', path: '/shortOrLong', code: 'minLength' },
        { in: 'body', path: '/shortOrLong', code: 'anyOf' },
      ],
    },
  },
  {
    id: 'serialization.serialize-invalid-path-id',
    from: 'serdes.spec.ts › serdes serialize response components only › should control BAD id format and throw an error',
    spec: 'eov/resources/serdes.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: serializers,
      customFormats: { 'string-list': () => true },
    },
    request: { method: 'GET', url: '/v1/users/1234' },
    expect: { status: 400, issues: [{ in: 'path', path: '/id', code: 'pattern' }] },
    respond: {
      body: {
        id: { id: '5fdefd13a6640bb5fb5fa925' },
        creationDateTime: date,
        creationDate: date,
        shortOrLong: 'a',
      },
    },
  },
  {
    id: 'serialization.serialize-get',
    from: 'serdes.spec.ts › serdes serialize response components only › should control GOOD id format and get a response in expected format',
    spec: 'eov/resources/serdes.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: serializers,
      customFormats: { 'string-list': () => true },
    },
    request: { method: 'GET', url: '/v1/users/5fdefd13a6640bb5fb5fa925' },
    expect: {
      status: 200,
      validated: { path: { id: '5fdefd13a6640bb5fb5fa925' } },
      body: {
        id: '5fdefd13a6640bb5fb5fa925',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-12-20',
        shortOrLong: 'a',
      },
    },
    respond: {
      body: {
        id: { id: '5fdefd13a6640bb5fb5fa925' },
        creationDateTime: date,
        creationDate: date,
        shortOrLong: 'a',
      },
    },
  },
  {
    id: 'serialization.serialize-post',
    from: 'serdes.spec.ts › serdes serialize response components only › should POST also works with deserialize on request then serialize en response',
    spec: 'eov/resources/serdes.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: serializers,
      customFormats: { 'string-list': () => true },
    },
    request: {
      method: 'POST',
      url: '/v1/users',
      json: {
        id: '5fdefd13a6640bb5fb5fa925',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-12-20',
      },
    },
    expect: {
      status: 200,
      validated: {
        body: {
          id: '5fdefd13a6640bb5fb5fa925',
          creationDateTime: '2020-12-20T07:28:19.213Z',
          creationDate: '2020-12-20',
        },
      },
      body: {
        id: '5fdefd13a6640bb5fb5fa925',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-12-20',
      },
    },
    respond: {
      body: { id: { id: '5fdefd13a6640bb5fb5fa925' }, creationDateTime: date, creationDate: date },
    },
  },
  {
    id: 'serialization.serialize-invalid-id',
    from: 'serdes.spec.ts › serdes serialize response components only › should POST throw error on invalid schema ObjectId',
    spec: 'eov/resources/serdes.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: serializers,
      customFormats: { 'string-list': () => true },
    },
    request: {
      method: 'POST',
      url: '/v1/users',
      json: {
        id: '5fdefd13a6640bb5fb5fa',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-12-20',
      },
    },
    expect: { status: 400, issues: [{ in: 'body', path: '/id', code: 'pattern' }] },
    respond: {
      body: { id: { id: '5fdefd13a6640bb5fb5fa' }, creationDateTime: date, creationDate: date },
    },
  },
  {
    id: 'serialization.serialize-invalid-date',
    from: 'serdes.spec.ts › serdes serialize response components only › should POST throw error on invalid schema Date',
    spec: 'eov/resources/serdes.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: serializers,
      customFormats: { 'string-list': () => true },
    },
    request: {
      method: 'POST',
      url: '/v1/users',
      json: {
        id: '5fdefd13a6640bb5fb5fa925',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-1f-20',
      },
    },
    expect: { status: 400, issues: [{ in: 'body', path: '/creationDate', code: 'format' }] },
    respond: {
      body: {
        id: { id: '5fdefd13a6640bb5fb5fa925' },
        creationDateTime: date,
        creationDate: '2020-1f-20',
      },
    },
  },
  {
    id: 'serialization.serialize-wrong-type',
    from: 'serdes.spec.ts › serdes serialize response components only › should throw error 500 on invalid object type instead of Date expected',
    spec: 'eov/resources/serdes.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: serializers,
      customFormats: { 'string-list': () => true },
    },
    request: {
      method: 'GET',
      url: '/v1/users/5fdefd13a6640bb5fb5fa925?baddateresponse=functionNotExists',
    },
    expect: {
      status: 500,
      issues: [{ in: 'response', path: '/creationDate', code: 'serdes' }],
      validated: {
        path: { id: '5fdefd13a6640bb5fb5fa925' },
        query: { baddateresponse: 'functionNotExists' },
      },
    },
    respond: {
      body: {
        id: { id: '5fdefd13a6640bb5fb5fa925' },
        creationDateTime: date,
        creationDate: {},
        shortOrLong: 'a',
      },
    },
  },
  {
    id: 'serialization.serialize-any-of',
    from: 'serdes.spec.ts › serdes serialize response components only › should enforce anyOf validations',
    spec: 'eov/resources/serdes.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: serializers,
      customFormats: { 'string-list': () => true },
    },
    request: {
      method: 'POST',
      url: '/v1/users',
      json: {
        id: '5fdefd13a6640bb5fb5fa925',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-12-20',
        shortOrLong: 'abc',
      },
    },
    expect: {
      status: 400,
      issues: [
        { in: 'body', path: '/shortOrLong', code: 'maxLength' },
        { in: 'body', path: '/shortOrLong', code: 'minLength' },
        { in: 'body', path: '/shortOrLong', code: 'anyOf' },
      ],
    },
    respond: {
      body: {
        id: { id: '5fdefd13a6640bb5fb5fa925' },
        creationDateTime: date,
        creationDate: date,
        shortOrLong: 'abc',
      },
    },
  },
  {
    id: 'serialization.list-invalid-path-id',
    from: 'serdes.spec.ts › serdes with array type string-list › should control BAD id format and throw an error',
    spec: 'eov/resources/serdes.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: lists,
    },
    request: { method: 'GET', url: '/v1/users/1234' },
    expect: { status: 400, issues: [{ in: 'path', path: '/id', code: 'pattern' }] },
    respond: {
      body: {
        id: { id: '5fdefd13a6640bb5fb5fa925' },
        creationDateTime: date,
        creationDate: date,
        shortOrLong: 'a',
      },
    },
  },
  {
    id: 'serialization.list-get',
    from: 'serdes.spec.ts › serdes with array type string-list › should control GOOD id format and get a response in expected format',
    spec: 'eov/resources/serdes.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: lists,
    },
    request: { method: 'GET', url: '/v1/users/5fdefd13a6640bb5fb5fa925' },
    expect: {
      status: 200,
      validated: { path: { id: { id: '5fdefd13a6640bb5fb5fa925' } } },
      body: {
        id: '5fdefd13a6640bb5fb5fa925',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-12-20',
        shortOrLong: 'a',
        tags: 'aa,bb,cc',
      },
    },
    respond: {
      body: {
        id: { id: '5fdefd13a6640bb5fb5fa925' },
        creationDateTime: date,
        creationDate: date,
        shortOrLong: 'a',
        tags: ['aa', 'bb', 'cc'],
      },
    },
  },
  {
    id: 'serialization.list-post',
    from: 'serdes.spec.ts › serdes with array type string-list › should POST also works with deserialize on request then serialize en response',
    spec: 'eov/resources/serdes.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: lists,
    },
    request: {
      method: 'POST',
      url: '/v1/users',
      json: {
        id: '5fdefd13a6640bb5fb5fa925',
        tags: 'aa,bb,cc',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-12-20',
        shortOrLong: 'abcdef',
      },
    },
    expect: {
      status: 200,
      validated: {
        body: {
          id: { id: '5fdefd13a6640bb5fb5fa925' },
          tags: ['aa', 'bb', 'cc'],
          creationDateTime: new Date('2020-12-20T07:28:19.213Z'),
          creationDate: new Date('2020-12-20T00:00:00.000Z'),
          shortOrLong: { id: 'abcdef' },
        },
      },
      body: {
        id: '5fdefd13a6640bb5fb5fa925',
        tags: 'aa,bb,cc',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-12-20',
        shortOrLong: 'abcdef',
      },
    },
    respond: {
      body: {
        id: { id: '5fdefd13a6640bb5fb5fa925' },
        tags: ['aa', 'bb', 'cc'],
        creationDateTime: date,
        creationDate: date,
        shortOrLong: 'abcdef',
      },
    },
  },
  {
    id: 'serialization.list-invalid-id',
    from: 'serdes.spec.ts › serdes with array type string-list › should POST throw error on invalid schema ObjectId',
    spec: 'eov/resources/serdes.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: lists,
    },
    request: {
      method: 'POST',
      url: '/v1/users',
      json: {
        id: '5fdefd13a6640bb5fb5fa',
        tags: 'aa,bb,cc',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-12-20',
      },
    },
    expect: { status: 400, issues: [{ in: 'body', path: '/id', code: 'pattern' }] },
  },
  {
    id: 'serialization.list-invalid-date',
    from: 'serdes.spec.ts › serdes with array type string-list › should POST throw error on invalid schema Date',
    spec: 'eov/resources/serdes.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: lists,
    },
    request: {
      method: 'POST',
      url: '/v1/users',
      json: {
        id: '5fdefd13a6640bb5fb5fa925',
        tags: 'aa,bb,cc',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-1f-20',
      },
    },
    expect: { status: 400, issues: [{ in: 'body', path: '/creationDate', code: 'format' }] },
  },
  {
    id: 'serialization.list-non-string',
    from: 'serdes.spec.ts › serdes with array type string-list › should POST throw error for deserialize on request of non-string format',
    spec: 'eov/resources/serdes.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: lists,
    },
    request: {
      method: 'POST',
      url: '/v1/users',
      json: {
        id: '5fdefd13a6640bb5fb5fa925',
        tags: ['aa', 'bb', 'cc'],
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-12-20',
      },
    },
    expect: { status: 400, issues: [{ in: 'body', path: '/tags', code: 'x-eov-type' }] },
  },
  {
    id: 'serialization.list-any-of',
    from: 'serdes.spec.ts › serdes with array type string-list › should enforce anyOf validations',
    spec: 'eov/resources/serdes.yaml',
    options: {
      validateRequests: { coerceBody: true },
      validateResponses: { coerceBody: true },
      serDes: lists,
    },
    request: {
      method: 'POST',
      url: '/v1/users',
      json: {
        id: '5fdefd13a6640bb5fb5fa925',
        creationDateTime: '2020-12-20T07:28:19.213Z',
        creationDate: '2020-12-20',
        shortOrLong: 'abc',
      },
    },
    expect: {
      status: 400,
      issues: [
        { in: 'body', path: '/shortOrLong', code: 'maxLength' },
        { in: 'body', path: '/shortOrLong', code: 'minLength' },
        { in: 'body', path: '/shortOrLong', code: 'anyOf' },
      ],
    },
  },
  {
    id: 'serialization.single-tag',
    from: 'serialized.objects.spec.ts › express-openapi-validator › should explode query param object and return 400 if number not number[] is passed',
    spec: 'eov/resources/serialized.objects.yaml',
    request: { method: 'GET', url: '/v1/tags?tag_ids=1' },
    expect: { status: 200, validated: { query: { settings: { tag_ids: [1], state: 'default' } } } },
    options: {},
  },
];
