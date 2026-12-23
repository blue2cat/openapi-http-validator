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
    const { definition } = parameter;
    const { in: location, name } = definition;
    const header =
      location === 'header' && typeof name === 'string' ? name.toLowerCase() : undefined;
    // OpenAPI says these declarations SHALL be ignored. Media and security checks cover them.
    if (header === 'accept' || header === 'content-type' || header === 'authorization') {
      continue;
    }

    if (typeof name !== 'string') {
      throw new TypeError('Expected a named parameter');
    }

    const check = compileParameterValue(parameter);
    if (location === 'query') {
      checks.query.set(name, compileFieldCheck(definition, check));
      continue;
    }

    if (location === 'cookie') {
      checks.cookie.set(name, compileFieldCheck(definition, check));
      continue;
    }

    if (location === 'path') {
      checks.path.set(name, compilePathOrHeaderCheck(definition, check));
      continue;
    }

    if (header === undefined) {
      throw new TypeError('Unsupported parameter location');
    }

    checks.header.set(header, compilePathOrHeaderCheck(definition, check));
  }
  return checks;
}

function compileFieldCheck(
  definition: Parameter['definition'],
  check: ParameterValueCheck,
): FieldCheck {
  const { in: location, style, explode } = definition;
  const isCookie = location === 'cookie';
  if (isCookie && style !== undefined && style !== 'form') {
    throw new TypeError('Cookie parameters require form style');
  }

  const isDelimited = style === 'spaceDelimited' || style === 'pipeDelimited';
  if (style !== undefined && style !== 'form' && style !== 'deepObject' && !isDelimited) {
    throw new TypeError('Unsupported query parameter style');
  }

  if (isDelimited && check.kind === 'scalar') {
    throw new TypeError('Delimited query parameters require an array or object');
  }

  if (style === 'deepObject' && (check.kind !== 'object' || explode === false)) {
    throw new TypeError('deepObject requires an exploded object');
  }

  return {
    ...check,
    style: style ?? 'form',
    explode: isDelimited ? explode === true : explode !== false,
    allowEmpty: isCookie || definition.allowEmptyValue === true,
    allowReserved: isCookie || definition.allowReserved === true,
  };
}

function compilePathOrHeaderCheck(
  definition: Parameter['definition'],
  check: ParameterValueCheck,
): PathOrHeaderCheck {
  const style = definition.style ?? 'simple';
  if (definition.in === 'header' && style !== 'simple') {
    throw new TypeError('Only simple header parameters are supported');
  }

  if (style !== 'simple' && style !== 'label' && style !== 'matrix') {
    throw new TypeError('Unsupported path parameter style');
  }

  return { ...check, style, explode: definition.explode === true };
}
