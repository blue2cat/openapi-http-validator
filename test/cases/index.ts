import { accessCases } from './access-cases.ts';
import { bodyCases } from './bodies.ts';
import { documentsCases } from './documents-cases.ts';
import { petstoreCases } from './documents/petstore.ts';
import { operationsCases } from './operations-cases.ts';
import { parameterCases } from './parameters.ts';
import { queryCases } from './query.ts';
import { responsesCases } from './responses-cases.ts';
import { expressRoutingCases } from './routing/express.ts';
import { ignorePathCases } from './routing/ignore-paths.ts';
import { methodCases } from './routing/methods.ts';
import { pathParamCases } from './routing/path-params.ts';
import { precedenceCases } from './routing/precedence.ts';
import { serverCases } from './routing/servers.ts';
import { specialCharacterCases } from './routing/special-characters.ts';
import { wildcardCases } from './routing/wildcards.ts';
import { schemaCases } from './schemas.ts';
import { securityCases } from './security-cases.ts';
import { serializationCases } from './serialization-cases.ts';
import type { Case } from './types.ts';
import { uploadsCases } from './uploads-cases.ts';

export const cases: readonly Case[] = [
  ...documentsCases,
  ...responsesCases,
  ...serializationCases,
  ...operationsCases,
  ...uploadsCases,
  ...accessCases,
  ...securityCases,
  ...bodyCases,
  ...schemaCases,
  ...petstoreCases,
  ...parameterCases,
  ...pathParamCases,
  ...precedenceCases,
  ...serverCases,
  ...specialCharacterCases,
  ...wildcardCases,
  ...ignorePathCases,
  ...methodCases,
  ...expressRoutingCases,
  ...queryCases,
];

/** EOV tests deliberately not ported. */
export const dropped: readonly { readonly from: string; readonly reason: string }[] = [
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Basic functionality › should handle empty strings',
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Basic functionality › should parse simple key-value pairs',
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Basic functionality › should handle question mark prefix',
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Bracket notation › should parse single bracket notation',
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Bracket notation › should parse multiple bracket notations for the same key',
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Bracket notation › should handle multiple main keys with bracket notation',
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Array values › should parse comma-separated values as arrays',
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Array values › should handle comma-separated numeric values',
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Array values › should handle arrays with indexed notation',
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Array values › should handle mixed array and scalar values',
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Nested structures › should handle arbitrary depth objects',
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Nested structures › should handle deeply nested arrays',
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Nested structures › should handle arrays inside objects inside arrays',
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Type conversion › should convert numeric values to numbers',
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Type conversion › should convert numeric values in arrays',
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Type conversion › should not convert numeric strings that are not actually numbers',
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Type conversion › should handle empty values correctly',
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Edge cases › should handle URL encoded characters',
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Edge cases › should handle parameters without values',
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Edge cases › should handle malformed input',
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Edge cases › should handle arrays with missing indices',
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Edge cases › should handle non-sequential array indices',
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Edge cases › should handle repeated keys with different values',
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Edge cases › should handle special characters in keys',
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Combined cases › should handle the filter names example',
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Combined cases › should handle mixed object and array with complex nesting',
  'query.str.to.json.spec.ts › Enhanced Query String Parser › Combined cases › should handle a complex real-world API query',
].map((from) => ({
  from,
  reason: 'parseQueryString is defined only in the upstream test file and never runs in EOV.',
}));
