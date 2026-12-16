import { petstoreCases } from './documents/petstore.ts';
import { pathParamCases } from './routing/path-params.ts';
import type { Case } from './types.ts';

export const cases: readonly Case[] = [...petstoreCases, ...pathParamCases];

/** EOV tests deliberately not ported. */
export const dropped: readonly { readonly from: string; readonly reason: string }[] = [];
