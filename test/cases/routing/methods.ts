import type { Case } from '../types.ts';

export const methodCases: readonly Case[] = [
  {
    id: 'routing/method-not-allowed-lists-documented-methods',
    from: 'allow.header.spec.ts › express-openapi-validator › adds "Allow" header to 405 - Method Not Allowed',
    spec: 'eov/inline/allow.header.yaml',
    request: { method: 'PUT', url: '/v1/pets/greebo' },
    expect: {
      status: 405,
      issues: [{ in: 'method', path: '', code: 'method_not_allowed' }],
      headers: { allow: 'GET, POST' },
    },
    differs: {
      reason:
        'We list methods in document order. EOV sorts routes with a comparator that ranks two methods of one path ahead of each other, so its order is arbitrary; its own test checks only which methods are listed.',
      eov: {
        status: 405,
        issues: [{ in: 'method', path: '', code: 'method_not_allowed' }],
        headers: { allow: 'POST, GET' },
      },
    },
  },
];
