// Both server variables and path parameters use nonempty names inside a single pair of braces.
interface Placeholder {
  name: string;
  start: number;
  end: number;
}

export function* matchPlaceholders(template: string): IterableIterator<Placeholder> {
  const placeholder = /\{([^{}]+)\}/g;
  for (const match of template.matchAll(placeholder)) {
    yield { name: match[1] ?? '', start: match.index, end: match.index + match[0].length };
  }
}

// Wildcards occupy a whole segment. Accept *name, {name}* and {name}(*).
const leadingStar = /^\*([^*{}]+)$/;
const trailingStar = /^\{([^{}]+)\}(?:\*|\(\*\))$/;

export function matchWildcardName(segment: string): string | undefined {
  const match = leadingStar.exec(segment) ?? trailingStar.exec(segment);
  return match?.[1];
}
