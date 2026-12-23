import type { OperationDeclarations, Parameter } from '../operations.ts';
import type { createParameterCompiler } from './compile.ts';
import type { PathOrHeaderCheck } from './path-and-header.ts';
import type { FieldCheck } from './query-and-cookie.ts';

type CompileParameterValue = ReturnType<typeof createParameterCompiler>;
type ParameterValueCheck = ReturnType<CompileParameterValue>;

export interface ParameterChecks {
  readonly path: Map<string, PathOrHeaderCheck>;
  readonly header: Map<string, PathOrHeaderCheck>;
  readonly query: Map<string, FieldCheck>;
  readonly cookie: Map<string, FieldCheck>;
}

// OpenAPI says these declarations SHALL be ignored. Media and security checks cover them.
const ignoredHeaders: ReadonlySet<string> = new Set(['accept', 'content-type', 'authorization']);

/** Checks each declaration's serialization at startup and groups the results by location. */
export function compileParameterChecks(
  parameters: OperationDeclarations['parameters'],
  compileParameterValue: CompileParameterValue,
): ParameterChecks {
  const checks: ParameterChecks = {
    path: new Map(),
    header: new Map(),
    query: new Map(),
    cookie: new Map(),
  };
  for (const parameter of parameters) {
    const { location, name } = parameter;
    if (location === 'header' && ignoredHeaders.has(name)) {
      continue;
    }

    const check = compileParameterValue(parameter);
    switch (location) {
      case 'query':
      case 'cookie':
        checks[location].set(name, compileFieldCheck(parameter, check));
        break;
      case 'path':
      case 'header':
        checks[location].set(name, compilePathOrHeaderCheck(parameter, check));
        break;
      default:
        throw new TypeError('Unsupported parameter location');
    }
  }
  return checks;
}

function compileFieldCheck(parameter: Parameter, check: ParameterValueCheck): FieldCheck {
  const { location, style, explode, allowEmptyValue, allowReserved } = parameter;
  const isCookie = location === 'cookie';
  if (isCookie && style !== 'form') {
    throw new TypeError('Cookie parameters require form style');
  }

  const isDelimited = style === 'spaceDelimited' || style === 'pipeDelimited';
  if (style !== 'form' && style !== 'deepObject' && !isDelimited) {
    throw new TypeError('Unsupported query parameter style');
  }

  if (isDelimited && check.kind === 'scalar') {
    throw new TypeError('Delimited query parameters require an array or object');
  }

  if (style === 'deepObject' && (check.kind !== 'object' || !explode)) {
    throw new TypeError('deepObject requires an exploded object');
  }

  return {
    ...check,
    style,
    explode,
    allowEmpty: isCookie || allowEmptyValue,
    allowReserved: isCookie || allowReserved,
  };
}

function compilePathOrHeaderCheck(
  { location, style, explode }: Parameter,
  check: ParameterValueCheck,
): PathOrHeaderCheck {
  if (location === 'header' && style !== 'simple') {
    throw new TypeError('Only simple header parameters are supported');
  }

  if (style !== 'simple' && style !== 'label' && style !== 'matrix') {
    throw new TypeError('Unsupported path parameter style');
  }

  return { ...check, style, explode };
}
