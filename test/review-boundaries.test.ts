import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { Linter } from 'eslint';
import type { Rule, Scope } from 'eslint';
import type { NewExpression, CallExpression, Node, CatchClause, ArrowFunctionExpression, FunctionExpression, Identifier } from 'estree';
import parser from '@babel/eslint-parser';
import { readItemTransaction, readWorkspaceTransaction, WorkspaceTransactionInterruptedError } from '@unbrained/pm-cli/sdk';
import { MemoryError } from '../src/core.ts';
import { importIdentity, planError } from '../src/portable-plan.ts';
import { readTrackerOrigin } from '../src/portable-origin.ts';
import { copyPreviewFile } from '../src/portable-preview.ts';
import { tracker, snapshot, withoutGit } from './helpers.ts';
import { translate } from './fixtures/refusal-cause.ts';

const root = resolve(import.meta.dirname, '..');

/** Follow static imports so the default discovery contract covers helper transitivity too. */
function dependencies(files: string[]): Set<string> {
  const seen = new Set<string>();
  for (let file; (file = files.pop()) !== undefined;) {
    if (seen.has(file)) continue;
    seen.add(file);
    const source = parser.parse(readFileSync(file, 'utf8'), { requireConfigFile: false, babelOptions: { plugins: ['@babel/plugin-syntax-typescript'] }, sourceType: 'module' });
    for (const statement of source.body) {
      if (statement.type !== 'ImportDeclaration' || typeof statement.source.value !== 'string') continue;
      const specifier = statement.source.value;
      if (specifier.startsWith('.') && specifier.endsWith('.ts')) files.push(resolve(dirname(file), specifier));
    }
  }
  return seen;
}

test('default test and coverage discovery exclude every packed consumer and retain install acceptance', () => {
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string>; coverageGate: { tests: string[] } };
  const ordinary = [...globSync('test/*.test.ts', { cwd: root })].map(file => join(root, file));
  const covered = [...globSync(manifest.coverageGate.tests, { cwd: root })].map(file => join(root, file));
  assert.match(manifest.scripts.test, /test\/\*\.test\.ts/);
  const imports = dependencies([...ordinary, ...covered]);
  assert.equal(imports.has(join(root, 'test/consumer-helpers.ts')), false, 'Packed consumers require the explicit installation gate');
  for (const file of globSync('test/*consumer*.acceptance.ts', { cwd: root })) {
    assert.ok(manifest.scripts['test:install'].includes(file), `${file} must remain required by the release gate`);
  }
  assert.ok(manifest.scripts['test:install'].includes('test/install.acceptance.ts'));
  assert.ok(manifest.scripts['release:check'].includes('npm run test:install'));
});

/** Cause-audit rule: every catch translation into a typed package refusal must retain the caught error and must not re-code an existing typed error. */
function causeAuditRule(onTranslation: () => void): Rule.RuleModule {
  return { create(context: Rule.RuleContext) {
    const binding = (identifier: Identifier): Scope.Variable | undefined => {
      for (let scope: Scope.Scope | null = context.sourceCode.getScope(identifier); scope !== null; scope = scope.upper) {
        const found = scope.set.get(identifier.name);
        if (found !== undefined) return found;
      }
      return undefined;
    };
    const importedFrom = (identifier: Identifier, name: string): string | undefined => {
      const definition = binding(identifier)?.defs[0];
      if (definition?.type !== 'ImportBinding' || definition.node.type !== 'ImportSpecifier'
        || definition.node.imported.type !== 'Identifier' || definition.node.imported.name !== name) return undefined;
      const source = definition.parent.source.value;
      return typeof source === 'string' ? source : undefined;
    };
    const check = (node: NewExpression | CallExpression): void => {
      if (node.callee.type !== 'Identifier') return;
      const delegated = node.type === 'CallExpression' && ['refuseEntry', 'directoryRefusal', 'fileEvidenceRefusal', 'peerExportRefusal'].includes(node.callee.name);
      let position: number;
      if (node.type === 'NewExpression' && node.callee.name === 'MemoryError') {
        const category = node.arguments[0];
        // Established re-diagnosis categories re-wrap deliberately; content parsers omit raw syntax errors, which may contain refused input.
        // A variable category is audited like any literal one: only the three exclusions above are exempt.
        if (category?.type === 'Literal' && ['privacy', 'format', 'schema'].includes(String(category.value))) return;
        position = 3;
      } else if (node.type === 'CallExpression' && node.callee.name === 'refusal') position = 1;
      else if (delegated) position = 0;
      else return;
      const ancestors = context.sourceCode.getAncestors(node);
      const handler = ancestors.findLast((candidate, index): candidate is CatchClause | ArrowFunctionExpression | FunctionExpression => {
        if (candidate.type === 'CatchClause') return true;
        if (candidate.type !== 'ArrowFunctionExpression' && candidate.type !== 'FunctionExpression') return false;
        const call = ancestors[index - 1];
        if (call?.type !== 'CallExpression' || call.callee.type !== 'MemberExpression') return false;
        const { computed, property } = call.callee;
        const method = computed
          ? property.type === 'Literal' && property.value
          : property.type === 'Identifier' && property.name;
        return (method === 'catch' && call.arguments[0] === candidate)
          || (method === 'then' && call.arguments[1] === candidate);
      });
      if (handler === undefined) return;
      onTranslation();
      const promiseCallback = handler.type !== 'CatchClause';
      const parameter = promiseCallback ? handler.params[0] : handler.param;
      const caught = parameter?.type === 'Identifier' ? parameter.name : undefined;
      const original = promiseCallback && parameter?.type === 'Identifier'
        ? context.sourceCode.getDeclaredVariables(handler).find(variable => variable.identifiers.includes(parameter))
        : undefined;
      const isCaught = (value: Node | null | undefined): boolean => value?.type === 'Identifier' && value.name === caught
        && (!promiseCallback || (original !== undefined && binding(value) === original));
      const options = node.arguments[position];
      const retained = delegated
        ? isCaught(options)
        : caught !== undefined && options?.type === 'ObjectExpression' && options.properties.some(property => property.type === 'Property' && property.key.type === 'Identifier' && property.key.name === 'cause' && isCaught(property.value));
      if (!retained) context.report({ node, message: 'Operational translation loses the caught error' });
      // Malformed receipt parsers re-diagnose invalid persisted input; helper calls are audited for cause retention.
      // Recovery error identity is exercised against real native generations in merge-receipt.test.ts. Direct typed
      // constructions must additionally rethrow an existing typed error; the guard may be a conditional selecting the
      // caught typed error, a direct `caught instanceof MemoryError` rethrow, or a negated foreign-type test.
      if (caught === undefined || (node.type === 'CallExpression' && !delegated)) return;
      const isMemoryError = (value: Node): boolean => {
        if (value.type !== 'Identifier') return false;
        if (!promiseCallback) return value.name === 'MemoryError';
        const source = importedFrom(value, 'MemoryError');
        return source?.startsWith('.') === true && resolve(root, dirname(context.filename), source) === join(root, 'src/core.ts');
      };
      const memoryGuard = (test: Node): boolean => test.type === 'BinaryExpression' && test.operator === 'instanceof'
        && isCaught(test.left) && isMemoryError(test.right);
      const rejected = (value: Node | null | undefined): Node | undefined => {
        if (value?.type !== 'CallExpression' || value.optional || value.arguments.length !== 1) return undefined;
        const callee = value.callee;
        if (callee.type !== 'MemberExpression' || callee.computed || callee.optional
          || callee.object.type !== 'Identifier' || callee.object.name !== 'Promise'
          || !context.sourceCode.isGlobalReference(callee.object)
          || callee.property.type !== 'Identifier' || callee.property.name !== 'reject') return undefined;
        return value.arguments[0];
      };
      // All supported exits are in the same lexical exception region as the
      // translation, including the straight-line const carrier below. A nested
      // function or a protected try body is not proof of callback rejection.
      const escapesCallback = (): boolean => {
        for (let index = ancestors.length - 1; index >= 0; index--) {
          const ancestor = ancestors[index];
          if (ancestor === handler) return true;
          if (ancestor.type === 'ArrowFunctionExpression' || ancestor.type === 'FunctionExpression'
            || ancestor.type === 'FunctionDeclaration'
            || (ancestor.type === 'TryStatement' && ancestor.handler !== null
              && ancestor.block === ancestors[index + 1])) return false;
        }
        return false;
      };
      const returned = (value: Node, container: Node | undefined): boolean => handler.body === value
        || (container?.type === 'ReturnStatement' && container.argument === value);
      const exitsWithConst = (selection: Node, declarator: Node | undefined): boolean => {
        if (declarator?.type !== 'VariableDeclarator' || declarator.init !== selection || declarator.id.type !== 'Identifier') return false;
        const declaration = ancestors.at(-3);
        const block = ancestors.at(-4);
        if (declaration?.type !== 'VariableDeclaration' || declaration.kind !== 'const'
          || block?.type !== 'BlockStatement') return false;
        const name = declarator.id;
        const selected = context.sourceCode.getDeclaredVariables(declaration).find(variable => variable.identifiers.includes(name));
        if (selected === undefined || selected.references.some(reference => reference.isWrite() && !reference.init)) return false;
        // A straight-line exit in the same block cannot bypass the selection or return a fulfilled value.
        for (let index = block.body.indexOf(declaration) + 1; index < block.body.length; index++) {
          const statement = block.body[index];
          if (statement.type === 'ThrowStatement' || statement.type === 'ReturnStatement') {
            const value = statement.type === 'ThrowStatement' ? statement.argument : rejected(statement.argument);
            return value?.type === 'Identifier' && binding(value) === selected;
          }
          if (statement.type !== 'ExpressionStatement' && statement.type !== 'VariableDeclaration'
            && statement.type !== 'FunctionDeclaration' && statement.type !== 'EmptyStatement') return false;
        }
        return false;
      };
      const parent = ancestors.at(-1);
      const carrier = ancestors.at(-2);
      // Selecting the typed error only preserves a promise rejection if the
      // callback throws that selection or returns a rejection carrying it.
      const conditional = parent?.type === 'ConditionalExpression' && parent.alternate === node && memoryGuard(parent.test)
        && isCaught(parent.consequent) && (!promiseCallback
          || exitsWithConst(parent, carrier)
          || (carrier?.type === 'ThrowStatement' && carrier.argument === parent)
          || (carrier !== undefined && rejected(carrier) === parent && returned(carrier, ancestors.at(-3))));
      const wrapped = parent !== undefined && rejected(parent) === node;
      const choice = wrapped ? carrier : parent;
      const conditionalRejection = promiseCallback && choice?.type === 'ConditionalExpression'
        && choice.alternate === (wrapped ? parent : node) && memoryGuard(choice.test)
        && isCaught(rejected(choice.consequent)) && returned(choice, ancestors.at(wrapped ? -3 : -2));
      // Only known disjoint classes prove that a MemoryError will take the rethrow branch.
      // Error itself includes MemoryError, and an arbitrary constructor may do so too.
      const isForeign = (value: Node): boolean => {
        if (value.type !== 'Identifier') return false;
        if (!promiseCallback) return ['SyntaxError', 'PmCliError'].includes(value.name);
        return (value.name === 'SyntaxError' && context.sourceCode.isGlobalReference(value))
          || importedFrom(value, 'PmCliError') === '@unbrained/pm-cli/sdk';
      };
      const negatedForeign = (argument: Node): boolean => argument.type === 'BinaryExpression' && argument.operator === 'instanceof'
        && isCaught(argument.left) && isForeign(argument.right);
      // One sufficient operand makes an OR true for every typed error.
      // An AND with an unproven operand can still fall through.
      const guardTest = (test: Node): boolean => memoryGuard(test)
        || test.type === 'LogicalExpression' && test.operator === '||' && (guardTest(test.left) || guardTest(test.right))
        || test.type === 'UnaryExpression' && test.operator === '!' && negatedForeign(test.argument);
      const rethrowsTyped = conditional || conditionalRejection || handler.body.type === 'BlockStatement' && handler.body.body.some(statement => {
        if (statement.type !== 'IfStatement' || statement.range![1] > node.range![0]) return false;
        if (!guardTest(statement.test)) return false;
        const consequent = statement.consequent;
        const rethrow = consequent.type === 'BlockStatement' && consequent.body.length === 1 ? consequent.body[0] : consequent;
        if (rethrow?.type === 'ThrowStatement') return isCaught(rethrow.argument);
        return promiseCallback && rethrow?.type === 'ReturnStatement' && isCaught(rejected(rethrow.argument));
      });
      if (!rethrowsTyped || (promiseCallback && !escapesCallback())) context.report({ node, message: 'Operational translation re-codes an existing typed error' });
    };
    return { NewExpression: check, CallExpression: check };
  } };
}
/** Lint one source with the cause audit rule under the package's TypeScript configuration. */
function inspectSource(filename: string, source: string) {
  let translations = 0;
  const linter = new Linter();
  const messages = linter.verify(source, [{
    files: ['**/*.ts'],
    languageOptions: { parser, parserOptions: { requireConfigFile: false, babelOptions: { plugins: ['@babel/plugin-syntax-typescript'] } } },
    plugins: { audit: { rules: { cause: causeAuditRule(() => { translations++; }) } } },
    rules: { 'audit/cause': 'error' },
  }], { filename });
  return { messages, translations };
}

/** Read diagnostics without sharing a counter between synthetic audit runs. */
function auditSource(filename: string, source: string) { return inspectSource(filename, source).messages; }

/** Require each explicitly listed root entry before auditing the discovered corpus. */
function auditFiles(directory: string): string[] {
  const files = [...globSync(['src/**/*.ts', 'scripts/**/*.ts', 'index.ts', 'eslint.config.ts'], { cwd: directory })];
  for (const required of ['index.ts', 'eslint.config.ts']) assert.ok(files.includes(required), `Cause audit missing required root file: ${required}`);
  return files;
}

test('every operational catch translation preserves its original cause across package modules', () => {
  let translations = 0;
  for (const file of auditFiles(root)) {
    const result = inspectSource(file, readFileSync(join(root, file), 'utf8'));
    assert.deepEqual(result.messages, [], file);
    translations += result.translations;
  }
  assert.ok(translations >= 16, 'Audit must inspect operational translations throughout the package');
});

test('the cause audit rejects misleading guards and accepts braced rethrows', () => {
  for (const category of ["'transaction'", 'category', "`dynamic-${category}`"]) {
    const wrap = `throw new MemoryError(${category}, 'Typed refusal', 'Remedy', { cause });`;
    for (const body of [
      `${wrap} if (cause instanceof MemoryError) throw cause;`,
      `if (!(cause instanceof Error)) throw cause; ${wrap}`,
      `if (!(cause instanceof UnknownError)) throw cause; ${wrap}`,
      `if (cause instanceof MemoryError) { if (false) throw cause; } ${wrap}`,
    ]) {
      assert.ok(auditSource('synthetic-cause.ts', `try { operation(); } catch (cause) { ${body} }`).some(message => message.message === 'Operational translation re-codes an existing typed error'), body);
    }
    assert.deepEqual(auditSource('synthetic-cause.ts', `try { operation(); } catch (cause) { if (cause instanceof MemoryError) { throw cause; } ${wrap} }`), []);
  }
});

test('removing any direct typed rethrow guard is detected by the package cause audit', () => {
  let mutations = 0;
  for (const file of globSync('src/**/*.ts', { cwd: root })) {
    const source = readFileSync(join(root, file), 'utf8');
    for (const match of source.matchAll(/if \((\w+) instanceof MemoryError\) throw \1;/g)) {
      const mutated = source.slice(0, match.index) + source.slice(match.index + match[0].length);
      assert.ok(auditSource(file, mutated).some(message => message.message === 'Operational translation re-codes an existing typed error'), `${file}:${match.index}`);
      mutations++;
    }
  }
  assert.ok(mutations >= 12, 'Every direct guard added in this review must have a negative control');
});

test('the cause audit reports variable categories, bare catches and typed re-coding, and accepts established exclusions', () => {
  const reported = (source: string): boolean => auditSource('synthetic-cause.ts', source).length > 0;
  // Must-refuse corpus: every gap class reports.
  assert.ok(reported("import { MemoryError } from './core.ts';\nfunction translate(value: string, cause: unknown) { try { JSON.parse(value); } catch (cause) { throw new MemoryError(value, 'Typed refusal', 'Remedy'); } }"), 'A variable category without cause retention must report');
  assert.ok(reported("import { MemoryError } from './core.ts';\nfunction translate(value: string) { try { JSON.parse(value); } catch (cause) { throw new MemoryError(value, 'Typed refusal', 'Remedy', { cause }); } }"), 'A variable category without a typed rethrow guard must report');
  assert.ok(reported("import { MemoryError } from './core.ts';\nfunction translate() { try { JSON.parse('{'); } catch (cause) { throw new MemoryError('transaction', 'Typed refusal', 'Remedy', { cause }); } }"), 'A literal category without a typed rethrow guard must report');
  assert.ok(reported("import { MemoryError } from './core.ts';\nfunction translate() { try { JSON.parse('{'); } catch { throw new MemoryError('transaction', 'Typed refusal', 'Remedy'); } }"), 'A bare catch cannot retain the caught error and must report');
  assert.ok(reported("import { MemoryError } from './core.ts';\nfunction refusal(source: string): MemoryError { throw new MemoryError('conflict', 'Typed refusal', 'Remedy'); }\nfunction translate(source: string) { try { JSON.parse('{'); } catch (cause) { throw refusal(source); } }"), 'A refusal translation without cause retention must report');
  // Must-allow corpus: guarded, cause-retaining translations and the established re-diagnosis exclusions stay silent.
  assert.equal(reported("import { MemoryError } from './core.ts';\nfunction translate(value: string) { try { JSON.parse(value); } catch (cause) { if (cause instanceof MemoryError) throw cause; throw new MemoryError(value, 'Typed refusal', 'Remedy', { cause }); } }"), false, 'A guarded variable-category translation with cause must stay silent');
  assert.equal(reported("import { MemoryError } from './core.ts';\nfunction translate() { try { JSON.parse('{'); } catch (cause) { if (cause instanceof MemoryError) throw cause; throw new MemoryError('transaction', 'Typed refusal', 'Remedy', { cause }); } }"), false, 'A guarded literal-category translation with cause must stay silent');
  assert.equal(reported("import { MemoryError } from './core.ts';\nfunction refusal(source: string, cause?: ErrorOptions): MemoryError { throw new MemoryError('conflict', 'Typed refusal', 'Remedy', cause); }\nfunction translate(source: string) { try { JSON.parse('{'); } catch (cause) { if (cause instanceof MemoryError) throw cause; throw refusal(source, { cause }); } }"), false, 'A guarded refusal translation with cause must stay silent');
  assert.equal(reported("import { MemoryError } from './core.ts';\nfunction translate() { try { JSON.parse('{'); } catch (error) { const refusal = error instanceof MemoryError ? error : new MemoryError('sdk', 'Typed refusal', 'Remedy', { cause: error }); throw refusal; } }"), false, 'A conditional guard that selects the caught typed error must stay silent');
  assert.equal(reported("import { MemoryError } from './core.ts';\nfunction translate() { try { JSON.parse('{'); } catch (error) { if (!(error instanceof SyntaxError) || error.message !== 'conflict') throw error; throw new MemoryError('conflict', 'Typed refusal', 'Remedy', { cause: error }); } }"), false, 'A negated foreign-type guard that rethrows the caught error must stay silent');
  for (const category of ['privacy', 'format', 'schema']) {
    assert.equal(reported(`import { MemoryError } from './core.ts';\nfunction translate() { try { JSON.parse('{'); } catch { throw new MemoryError('${category}', 'Established re-diagnosis', 'Remedy'); } }`), false, `The established ${category} exclusion must stay silent`);
  }
});

test('the cause audit checks delegated refusals in promise catch callbacks', () => {
  const cases = [
    ['operation().catch((cause: unknown) => { throw refuseEntry(); });', ['loses the caught error', 're-codes an existing typed error']],
    ["operation()['catch'](function (cause) { throw directoryRefusal(cause); });", ['re-codes an existing typed error']],
    ['operation().catch(cause => { if (cause instanceof MemoryError) throw cause; throw fileEvidenceRefusal(cause); });', []],
    ['operation().catch(cause => { return cause instanceof MemoryError ? cause : refuseEntry(cause); });', ['re-codes an existing typed error']],
    ['operation().catch(cause => cause instanceof MemoryError ? cause : refuseEntry(cause));', ['re-codes an existing typed error']],
    ['operation().catch(cause => { if (cause instanceof MemoryError) return cause; throw refuseEntry(cause); });', ['re-codes an existing typed error']],
    ['operation().catch(cause => { if (cause instanceof MemoryError) return Promise.resolve(cause); throw refuseEntry(cause); });', ['re-codes an existing typed error']],
    ['operation().catch(cause => { if (cause instanceof MemoryError) { return Promise.reject(cause); } throw refuseEntry(cause); });', []],
    ['operation().catch(cause => { throw cause instanceof MemoryError ? cause : refuseEntry(cause); });', []],
    ['operation().catch(cause => Promise.reject(cause instanceof MemoryError ? cause : refuseEntry(cause)));', []],
    ['operation().catch(cause => cause instanceof MemoryError ? Promise.reject(cause) : Promise.reject(refuseEntry(cause)));', []],
    ['operation().catch(cause => { cause instanceof MemoryError ? Promise.reject(cause) : Promise.reject(refuseEntry(cause)); });', ['re-codes an existing typed error']],
    ['operation().catch(cause => { { const cause = new TypeError(); return Promise.reject(cause instanceof MemoryError ? cause : refuseEntry(cause)); } });', ['loses the caught error', 're-codes an existing typed error']],
    ['function run(Promise) { operation().catch(cause => { if (cause instanceof MemoryError) return Promise.reject(cause); throw refuseEntry(cause); }); }', ['re-codes an existing typed error']],
    ['operation().then(cause => refuseEntry(cause));', []],
    ["operation()['then'](undefined, function (cause) { throw directoryRefusal(cause); });", ['re-codes an existing typed error']],
    ['try { operation(); } catch (outer) { retry().catch(inner => { throw refuseEntry(outer); }); }', ['loses the caught error', 're-codes an existing typed error']],
  ] as const;
  for (const [source, expected] of cases) {
    const actual = auditSource('synthetic-promise-cause.ts', `import { MemoryError } from './src/core.ts';\n${source}`).map(message => message.message);
    assert.deepEqual(actual, expected.map(message => `Operational translation ${message}`), source);
  }
});

test('the promise refusal audit does not count nested-function returns', () => {
  const rejection = 'cause instanceof MemoryError ? Promise.reject(cause) : Promise.reject(refuseEntry(cause))';
  for (const nested of [
    `function inner() { return ${rejection}; } inner();`,
    `const inner = function () { return ${rejection}; }; inner();`,
    `const inner = () => { return ${rejection}; }; inner();`,
  ]) {
    const source = `import { MemoryError } from './src/core.ts'; operation().catch(cause => { ${nested} });`;
    assert.deepEqual(auditSource('synthetic-promise-cause.ts', source).map(message => message.message),
      ['Operational translation re-codes an existing typed error'], nested);
  }
  const callback = `import { MemoryError } from './src/core.ts'; operation().catch(cause => { { return ${rejection}; } });`;
  assert.deepEqual(auditSource('synthetic-promise-cause.ts', callback), []);
});

test('the promise refusal audit accepts unchanged const selections as rejection carriers', () => {
  const selection = 'failure = cause instanceof MemoryError ? cause : refuseEntry(cause);';
  const cases = [
    [`const ${selection} throw failure;`, false],
    [`{ const ${selection} return Promise.reject(failure); }`, false],
    [`const ${selection} recordFailure(); throw failure;`, false],
    [`const ${selection} return failure;`, true],
    [`const ${selection} Promise.reject(failure);`, true],
    [`let ${selection} throw failure;`, true],
    [`const ${selection} failure = replacement; throw failure;`, true],
    [`const ${selection} { const failure = new Error(); throw failure; }`, true],
    [`const ${selection} if (recover) return; throw failure;`, true],
    [`function inner() { const ${selection} throw failure; } inner();`, true],
    [`const ${selection} function inner() { throw failure; } inner();`, true],
  ] as const;
  for (const [body, flagged] of cases) {
    const source = `import { MemoryError } from './src/core.ts'; operation().catch(cause => { ${body} });`;
    assert.deepEqual(auditSource('synthetic-promise-cause.ts', source).map(message => message.message),
      flagged ? ['Operational translation re-codes an existing typed error'] : [], body);
  }
});

for (const handler of ['catch', 'then'] as const) {
  test(`the promise refusal audit requires an unprotected exit from .${handler} rejection handlers`, () => {
    const selection = 'cause instanceof MemoryError ? cause : refuseEntry(cause)';
    const diagnostic = 'Operational translation re-codes an existing typed error';
    for (const exit of [
      `const failure = ${selection}; throw failure;`,
      `throw ${selection};`,
      `const failure = ${selection}; return Promise.reject(failure);`,
      `return Promise.reject(${selection});`,
      'return cause instanceof MemoryError ? Promise.reject(cause) : Promise.reject(refuseEntry(cause));',
    ]) {
      const cases = [
        [exit, []],
        [`try { { ${exit} } } catch {}`, [diagnostic]],
        [`try { ${exit} } finally { cleanup(); }`, []],
      ] as const;
      for (const [body, expected] of cases) {
        const callback = `cause => { ${body} }`;
        const call = handler === 'then' ? `then(undefined, ${callback})` : `catch(${callback})`;
        const source = `import { MemoryError } from './src/core.ts'; operation().${call};`;
        assert.deepEqual(auditSource('synthetic-promise-cause.ts', source).map(message => message.message), expected, source);
      }
    }
  });
}

test('the promise refusal audit checks the bindings and sufficiency of rethrow guards', () => {
  const cases = [
    ['const MemoryError = TypeError; if (cause instanceof MemoryError) return Promise.reject(cause);', true],
    ['if (cause instanceof MemoryError) { const cause = new TypeError(); return Promise.reject(cause); }', true],
    ['if (cause instanceof MemoryError && retry) return Promise.reject(cause);', true],
    ['if (retry || (cause instanceof MemoryError && retryLater)) return Promise.reject(cause);', true],
    ['if (cause instanceof MemoryError || retry) return Promise.reject(cause);', false],
    ['if (retry || cause instanceof MemoryError) return Promise.reject(cause);', false],
    ['if (!(cause instanceof SyntaxError)) return Promise.reject(cause);', false],
    ['const SyntaxError = MemoryError; if (!(cause instanceof SyntaxError)) return Promise.reject(cause);', true],
  ] as const;
  for (const [guard, flagged] of cases) {
    const source = `import { MemoryError } from './src/core.ts'; operation().catch(cause => { ${guard} throw refuseEntry(cause); });`;
    assert.deepEqual(auditSource('synthetic-promise-cause.ts', source).map(message => message.message),
      flagged ? ['Operational translation re-codes an existing typed error'] : [], guard);
  }
});

test('the deliberate refusal fixture passes the audit and preserves the exact caught cause', () => {
  const path = 'test/fixtures/refusal-cause.ts';
  assert.deepEqual(auditSource(path, readFileSync(join(root, path), 'utf8')), []);
  const original = new SyntaxError('Synthetic original failure');
  assert.throws(() => translate('synthetic-source', original), error => {
    assert.ok(error instanceof MemoryError);
    assert.equal(error.code, 'conflict');
    assert.equal(error.cause, original);
    return true;
  });
});

test('domain causes preserve arbitrary thrown values without entering serialized diagnostics', () => {
  for (const cause of [new MemoryError('transaction', 'Typed SDK failure', 'Retry safely'), new Error('Synthetic private detail'), new AggregateError([], 'Multiple failures'), { detail: 'Synthetic private detail' }, 'Synthetic private detail', null, undefined, 0]) {
    const failure = new MemoryError('transaction', 'Safe public message', 'Safe public remedy', { cause });
    assert.equal(failure.cause, cause);
    assert.equal(Object.getOwnPropertyDescriptor(failure, 'cause')?.enumerable, false);
    assert.equal(JSON.stringify(failure).includes('Synthetic private detail'), false);
    assert.throws(() => planError(cause), error => {
      if (cause instanceof MemoryError) return error === cause;
      assert.ok(error instanceof MemoryError); assert.equal(error.cause, cause);
      assert.equal(Object.getOwnPropertyDescriptor(error, 'cause')?.enumerable, false);
      return true;
    });
  }
});

test('wide aggregate recovery retains the cause and selects the first interruption breadth-first', () => {
  const ordinary = new Error('Synthetic forward-write failure');
  const children = Array<Error>(150_000).fill(ordinary);
  const wrapped = new AggregateError(children);
  assert.throws(() => planError(wrapped), error => {
    assert.ok(error instanceof MemoryError, String(error));
    assert.equal(error.code, 'transaction');
    assert.equal(error.cause, wrapped);
    return true;
  });

  const deep = new WorkspaceTransactionInterruptedError();
  const first = new WorkspaceTransactionInterruptedError();
  const later = new WorkspaceTransactionInterruptedError();
  children[0] = new AggregateError([deep]);
  children[children.length - 2] = first;
  children[children.length - 1] = later;
  assert.throws(() => planError(new AggregateError(children)), error => error === first);
});

test('all namespace readers retain typed SDK errors and leave malformed non-git receipts intact', async t => {
  const target = await tracker(t); withoutGit(t, target.root);
  const input = 'cause-controls'; const candidate = 'stable-cause';
  const identity = await importIdentity(target.store, input, candidate);
  const directory = join(target.workspace, 'transactions', 'sdk'); await mkdir(directory, { recursive: true });
  for (const suffix of ['', '-nodes', '-snapshot']) {
    const id = identity.transactionId + suffix; const path = join(directory, id + '.json');
    await writeFile(path, JSON.stringify({ schemaVersion: 999 }));
    const receiptBefore = await readFile(path);
    const before = await snapshot(target.workspace);
    let original: Error | undefined;
    const reader = suffix === '-snapshot' ? readWorkspaceTransaction : readItemTransaction;
    await assert.rejects(reader(target.workspace, id), error => { assert.ok(error instanceof Error); original = error; return true; });
    await assert.rejects(importIdentity(target.store, input, candidate), error => {
      assert.ok(error instanceof MemoryError && error.code === 'transaction');
      assert.ok(error.cause instanceof Error);
      assert.equal(error.cause.constructor, original!.constructor);
      assert.equal(error.cause.message, original!.message);
      assert.equal(Object.getOwnPropertyDescriptor(error, 'cause')?.enumerable, false);
      return true;
    });
    assert.deepEqual(await snapshot(target.workspace), before);
    assert.deepEqual(await readFile(path), receiptBefore, `Malformed ${id} receipt bytes must not change`);
    // Leave a missing receipt for the next reader, confined to this temporary fixture.
    await rm(path);
  }
});

test('origin and preview operational failures retain their filesystem or parsing cause', async t => {
  const target = await tracker(t); withoutGit(t, target.root);
  const origin = join(target.workspace, 'memory-origin.json'); await writeFile(origin, 'not-json');
  await assert.rejects(readTrackerOrigin(target.store), error => error instanceof MemoryError && error.cause instanceof SyntaxError);
  const source = join(target.root, 'preview-link'); await symlink(origin, source);
  await assert.rejects(copyPreviewFile(source, join(target.root, 'output')), error => error instanceof MemoryError && error.cause instanceof Error && 'code' in error.cause && error.cause.code === 'ELOOP');
  assert.equal(await readFile(origin, 'utf8'), 'not-json');
});


test('cause audit counts belong to each invocation regardless of earlier synthetic runs', () => {
  const source = "try { operation(); } catch (cause) { if (cause instanceof MemoryError) throw cause; throw new MemoryError('transaction', 'Typed failure', 'Retry', { cause }); }";
  assert.equal(inspectSource('synthetic-cause.ts', source).translations, 1);
  assert.equal(inspectSource('synthetic-empty.ts', 'export const safe = true;').translations, 0);
  assert.equal(inspectSource('synthetic-cause.ts', source + '\n' + source).translations, 2);
  assert.equal(inspectSource('synthetic-cause.ts', source).translations, 1);
});

test('cause audit discovery refuses either missing required root file', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'memory-audit-roots-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const required = ['index.ts', 'eslint.config.ts'];
  for (const file of required) await writeFile(join(directory, file), 'export const safe = true;');
  assert.deepEqual(new Set(auditFiles(directory)), new Set(required));
  for (const missing of required) {
    await rm(join(directory, missing));
    assert.throws(() => auditFiles(directory), error => error instanceof Error && error.message === `Cause audit missing required root file: ${missing}`);
    await writeFile(join(directory, missing), 'export const safe = true;');
  }
});
