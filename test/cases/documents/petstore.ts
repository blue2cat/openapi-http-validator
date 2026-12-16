import type { Case } from '../types.ts';

export const petstoreCases: readonly Case[] = [
  {
    id: 'documents/petstore-accepts-documented-get',
    from: 'petstore.spec.ts › petstore › should return 200',
    spec: 'eov/inline/petstore.yaml',
    request: { method: 'GET', url: '/v1/pets' },
    expect: { status: 200 },
  },
];
