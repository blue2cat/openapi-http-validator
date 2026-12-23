import { DocumentError } from '../../../src/index.ts';
import type { Case } from '../../cases/types.ts';
import type { StartupRejection } from '../helpers.ts';

export function startupRejection(error: unknown, testCase: Case): StartupRejection {
  if (error instanceof DocumentError && error.code === testCase.startupError) {
    return { startupError: error.code };
  }
  throw error;
}
