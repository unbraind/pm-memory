import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { test } from 'node:test';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import type { CallExpression, NewExpression } from 'estree';
import parser from '@babel/eslint-parser';

const root = resolve(import.meta.dirname, '..');

// Each exception must name the file and exact call text and document the tuple's fixed arity.
// None are currently needed. An array literal passed as one argument is not an argument spread.
const fixedTupleCalls = new Set<string>();

const boundedArguments: Rule.RuleModule = {
  meta: { schema: [] },
  create(context) {
    const source = context.sourceCode;
    const check = (call: CallExpression | NewExpression) => {
      for (const arg of call.arguments) {
        if (arg.type !== 'SpreadElement') continue;
        if (arg.argument.type === 'Identifier' && fixedTupleCalls.has(`${context.filename}: ${source.getText(call)}`)) continue;
        context.report({ node: arg, message: 'Avoid spreading an unbounded iterable into an argument list. Use a loop or pass the iterable as one argument.' });
      }
    };
    return { CallExpression: check, NewExpression: check };
  },
};

const linter = new Linter();
/** Parse TypeScript and visit argument spreads, including optional calls and constructors. */
function inspect(filename: string, input: string) {
  return linter.verify(input, [{
    files: ['**/*.{js,jsx,ts,tsx,cjs,mjs,cts,mts}'],
    languageOptions: { parser, parserOptions: { requireConfigFile: false, babelOptions: { plugins: ['@babel/plugin-syntax-typescript'] } } },
    plugins: { spread: { rules: { bounded: boundedArguments } } },
    rules: { 'spread/bounded': 'error' },
  }], { filename, allowInlineConfig: false });
}

test('the argument-spread audit rejects computed operands and permits array and object spread', () => {
  const messages = inspect('synthetic.ts', [
    'out.push(...input);',
    'Math.max(...rows.map(row => row.score));',
    'call?.(...iterator);',
    'new Container(...rows);',
    'new AggregateError([...errors]);',
    'const copy = { ...obj, rows: [...input] };',
    'function forward(...args: unknown[]) { return args; }',
  ].join('\n'));
  assert.deepEqual(messages.map(message => [message.ruleId, message.line]), [1, 2, 3, 4].map(line => ['spread/bounded', line]));
});

test('authored source and tooling do not spread unbounded call arguments', () => {
  const failures: string[] = [];
  for (const directory of ['src', 'scripts', 'test/support']) {
    const entries = readdirSync(join(root, directory), { recursive: true, withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !/\.[cm]?[jt]sx?$/.test(entry.name)) continue;
      const path = join(entry.parentPath, entry.name);
      const filename = relative(root, path);
      for (const issue of inspect(filename, readFileSync(path, 'utf8'))) failures.push(`${filename}:${issue.line}:${issue.column}: ${issue.message}`);
    }
  }
  assert.deepEqual(failures, []);
});
