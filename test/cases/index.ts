import { petstoreCases } from './documents/petstore.ts';
import { parameterCases } from './parameters.ts';
import { expressRoutingCases } from './routing/express.ts';
import { ignorePathCases } from './routing/ignore-paths.ts';
import { methodCases } from './routing/methods.ts';
import { pathParamCases } from './routing/path-params.ts';
import { precedenceCases } from './routing/precedence.ts';
import { serverCases } from './routing/servers.ts';
import { specialCharacterCases } from './routing/special-characters.ts';
import { wildcardCases } from './routing/wildcards.ts';
import type { Case } from './types.ts';

export const cases: readonly Case[] = [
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
];

/** EOV tests deliberately not ported. */
export const dropped: readonly { readonly from: string; readonly reason: string }[] = [];
