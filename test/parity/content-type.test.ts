import { findResponseContent } from 'express-openapi-validator/dist/middlewares/util.js';
import { it, expect } from 'vitest';

// HTTP alone can't distinguish a match from EOV's fallback to the first schema.
const json = 'application/json';
const charset = 'application/json; charset=utf-8';
it.each([
  { accept: ['*/*'], first: json, expected: json },
  { accept: ['application/*'], first: json, expected: json },
  { accept: [], first: json, expected: null },
  { accept: [json], first: charset, expected: charset },
  { accept: [charset], first: json, expected: json },
])('selects $expected for $accept with $first first', ({ accept, first, expected }) => {
  expect(findResponseContent(accept, [first, 'application/xml'])).toBe(expected);
});
