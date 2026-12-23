import type { Case, RunnerName } from '../cases/types.ts';
export function isEovRunner(name: RunnerName): boolean {
  return name.startsWith('eov-');
}

export function appliesTo(c: Case, name: RunnerName): boolean {
  // EOV inherits component maps and accepts slashless OpenAPI pointers.
  // Strict loading rejects these documents before any HTTP request can run.
  const requiresMapInheritance = c.spec === 'eov/resources/openapi.yaml';
  const requiresSlashlessPointers = c.spec === 'eov/resources/path.level.parameters.yaml';
  if (name === 'core' && (requiresMapInheritance || requiresSlashlessPointers)) {
    return false;
  }
  return c.runners?.includes(name) ?? true;
}
