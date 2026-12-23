import type { Case, RunnerName } from '../cases/types.ts';

export function isEovRunner(name: RunnerName): boolean {
  return name.startsWith('eov-');
}

export function appliesTo(testCase: Case, name: RunnerName): boolean {
  if (name === 'core' && testCase.requires) {
    return false;
  }
  return testCase.runners?.includes(name) ?? true;
}
