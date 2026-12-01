import assert from 'node:assert/strict';
import { access, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { exportDir, get, importDir, observe, remember, renew } from '../index.ts';
import { snapshot, tracker, withoutGit } from './helpers.ts';
import { privacy } from '../src/core.ts';
import { fallbackAssignments, isCompletePlaceholder, quoteEnds } from '../src/assignment.ts';

const refusal = { code: 'privacy', message: 'Credential-shaped memory refused' };
const reference = '${X}';
const placeholder = '<secret-manager-reference>';

/** Record each literal offered to an accepting assignment policy. */
function scannedLiterals(text: string): string[] {
  const seen: string[] = [];
  assert.equal(fallbackAssignments(text, quoteEnds(text, '"'), (_, literal) => {
    seen.push(literal);
    return isCompletePlaceholder(literal.trim()) ? 'placeholder' : false;
  }), false);
  return seen;
}

/** Exercise each semantic value as structured JSON, free text, and text carried in a JSON member. */
const descendants = [
  { label: 'numeric member', json: { password: { value: 123456789 } }, text: "{'password': {'value': 123456789}}" },
  { label: 'array element', json: { pwd: [1, 123456789] }, text: "{'pwd': [1, 123456789]}" },
  { label: 'mixed containers', json: { pwd: [{ inner: [123456789] }] }, text: "{pwd: [ {inner: [123456789]} ]}" },
  { label: 'duplicate nested member', json: '{"pwd":{"value":123456789,"value":1}}', text: "pwd: {value: 123456789, value: 1}" },
  { label: 'number in exponent notation', json: { pwd: { value: 1e8 } }, text: "'pwd': { value: 1e8 }" },
  { label: 'escaped member name', json: { pwd: { 'part"name': 123456789 } }, text: String.raw`{'pwd': {"part\"name": 123456789}}` },
  { label: 'escaped quote', json: { pwd: { value: 'ab"cdefgh' } }, text: String.raw`{'pwd': {value: "ab\"cdefgh"}}` },
];
for (const { label, json, text } of descendants) test(label + ' receives the credential policy in each representation', () => {
  for (const input of [typeof json === 'string' ? json : JSON.stringify(json), text, JSON.stringify({ note: text })]) {
    assert.throws(() => privacy(input), refusal);
  }
});

const suffixes = [
  ['initial reference quote', 'password="${X}ab""cdefgh"'],
  ['memory-only key', 'pwd="${X}ab""cdefgh"'],
  ['quoted reference then literal', 'pwd=${X}"${Y}"abcdefgh'],
  ['closed reference then wrapper', 'pwd="${X}"<12345678>'],
  ['unquoted reference then wrapper', 'pwd=${X}<12345678>'],
  ['quoted reference suffix then wrapper', 'pwd=${X}"${Y}"<12345678>'],
  ['complete bare reference after a braced reference', 'pwd=${X}"${Y}"$Z"abcdefgh"'],
  ['literal split between bare and quoted pieces', 'pwd=${X}ab"cd""efgh"'],
  ['split literal under a container member', "{'pwd': { value: '${X}ab'\"cdefgh\" }}"],
];
for (const [label, text] of suffixes) test(label + ' refuses plain and JSON-carried text', () => {
  for (const input of [text, JSON.stringify(text), JSON.stringify({ note: text })]) assert.throws(() => privacy(input), refusal);
});

test('a backslash line break continues a quoted scalar into one inspected value', () => {
  const breakLine = String.fromCharCode(10);
  const refused = 'pwd: "abc\\' + breakLine + 'defghijk"';
  const short = 'pwd: "ab\\' + breakLine + 'c"';
  let joined = '';
  assert.ok(fallbackAssignments(refused, quoteEnds(refused, '"'), (_, value) => { joined = value; return value === 'abcdefghijk'; }));
  assert.equal(joined, 'abcdefghijk', 'the continuation leaves one decoded value');
  assert.equal(fallbackAssignments(short, quoteEnds(short, '"'), (_, value) => value.length >= 8), false);
  for (const input of [
    refused, 'pwd: "abc\\' + breakLine + 'defghijk',
    'pwd: "ab\\"cdefgh\\' + breakLine + 'ijk"',
    'pwd: "$Y(no\\' + breakLine + 'valid annotation',
    "{'pwd': \"$Y(\\" + breakLine + 'no)"}',
  ]) assert.throws(() => privacy(input), refusal, input);
  for (const input of [
    short, 'pwd: "${X}ab\\' + breakLine + 'c"', 'pwd: "${X}\\' + breakLine + '"',
    "pwd: 'ab\\" + breakLine + "c'", 'token: "accoun\\' + breakLine + 'tingabcd"',
    'pwd: "ab\\' + breakLine + 'c',
  ]) assert.doesNotThrow(() => privacy(input), input);
});

test('continued quotes decode valid escapes and retain invalid escapes', () => {
  for (const lineBreak of ['\n', '\r\n', '\r', '\u2028', '\u2029']) {
    const prefix = "'pwd': \"ab\\";
    const valid = prefix + lineBreak + 'cde\\"f"';
    const invalid = prefix + lineBreak + 'cde\\qf"';
    const continued = valid + "'g'";
    assert.doesNotThrow(() => privacy(valid));
    assert.throws(() => privacy(invalid), refusal);
    assert.throws(() => privacy(continued), refusal);
    for (const [input, expected] of [[valid, 'abcde"f'], [invalid, 'abcde\\qf'], [continued, 'abcde"fg']]) {
      const seen: string[] = [];
      fallbackAssignments(input, quoteEnds(input, '"'), (_, value) => { seen.push(value); return false; });
      assert.equal(seen.at(-1), expected);
    }
  }
});

test('continued single quotes preserve doubled apostrophes on both sides of the break', () => {
  const continuation = '\\' + '\n';
  for (const raw of ["ab''" + continuation + 'c', 'ab' + continuation + "''c"]) {
    const text = "'pwd': '" + raw + "'";
    const seen: string[] = [];
    assert.equal(fallbackAssignments(text, quoteEnds(text, '"'), (_, literal) => { seen.push(literal); return false; }), false);
    assert.deepEqual(seen, ["ab'c"], raw);
  }
});

test('wire policy checks decoded continuations for unquoted keys', () => {
  const continuation = '\\' + '\n';
  for (const quote of ['"', "'"]) {
    const short = quote + 'abcdefg' + continuation + quote;
    const long = quote + 'abcdefg' + continuation + 'h' + quote;
    assert.equal(quoteEnds(short, quote).ends[1], 0);
    assert.doesNotThrow(() => privacy('pwd=' + short));
    assert.doesNotThrow(() => privacy('pwd:{pwd:' + short + '}'));
    assert.throws(() => privacy('pwd=' + long), refusal);
    assert.throws(() => privacy('pwd=' + quote + 'abcdefg\\' + quote), refusal);
  }
});

test('continued quoted wrappers reach policy in their decoded spelling', () => {
  const continuation = '\\' + '\n';
  for (const quote of ['"', "'"]) {
    const allowed = 'pwd=' + quote + '<redac' + continuation + 'ted>' + quote;
    const refused = 'pwd=' + quote + '<1234' + continuation + '5678>' + quote;
    assert.doesNotThrow(() => privacy(allowed));
    assert.throws(() => privacy(refused), refusal);
    const withTail = refused.slice(0, -1) + 'ok' + quote;
    assert.ok(fallbackAssignments(withTail, quoteEnds(withTail, '"'), (_, literal) => literal === '<12345678>'));
  }
});

test('closed quoted escapes reach policy at the decoded length', () => {
  for (const [prefix, close] of [['pwd={pwd:', '}'], ['pwd={"pwd":', '}'], ['api key=', '']]) {
    const render = (value: string) => prefix + '"' + value + '"' + close;
    for (const [wire, decoded] of [['abcdef\\n', 'abcdef\n'], ['abcdefg\\n', 'abcdefg\n'], ['abcdef\\q', 'abcdef\\q']]) {
      assert.deepEqual(scannedLiterals(render(wire)), [decoded]);
    }
  }
  // Public cases cover a memory-only bare key, a quoted inner member under
  // bare outer pwd, and JSON. The SDK also checks the scalar's wire spelling
  // when the inner pwd member is bare.
  assert.throws(() => privacy('pwd={pwd:"abcdef\\n"}'), refusal);
  for (const input of ['api key="abcdef\\n"', 'pwd={"pwd":"abcdef\\n"}', '{"pwd":{"pwd":"abcdef\\n"}}']) {
    assert.doesNotThrow(() => privacy(input));
    assert.throws(() => privacy(input.replace('abcdef', 'abcdefg')), refusal);
  }
  assert.throws(() => privacy('api key="abcdef\\q"'), refusal);
});

test('a closing angle bracket in prose cannot complete a quoted wrapper', () => {
  for (const quote of ['"', "'"]) {
    const render = (value: string) => 'pwd: {value: ' + quote + value + quote + ', flag: true} >';
    const short = render('<a');
    assert.doesNotThrow(() => privacy(short));
    assert.deepEqual(scannedLiterals(short), ['<a']);
    assert.throws(() => privacy(render('<12345678>')), refusal);
  }
});

test('only whole quoted placeholders stay out of the joined literal', () => {
  for (const marker of ['<redacted>', '<secret-manager-reference>', '[scrubbed]']) {
    const quoted = JSON.stringify(marker);
    const text = 'pwd=' + quoted + '"a"';
    assert.doesNotThrow(() => privacy('pwd=' + marker + '"a"'));
    assert.doesNotThrow(() => privacy(text));
    assert.deepEqual(scannedLiterals(text), [marker, 'a']);
    assert.throws(() => privacy('pwd=' + JSON.stringify(marker + 'a')), refusal);
    assert.throws(() => privacy('pwd="abcd"' + quoted + '"efgh"'), refusal);
  }
});

test('normalized placeholder exemptions also apply to quoted literal joins', () => {
  for (const marker of ['＜ｒｅｄａｃｔｅｄ＞', '［ｓｃｒｕｂｂｅｄ］', '%3Credacted%3E', '<redac\u200bted>']) {
    const quoted = JSON.stringify(marker);
    const prefix = "'api key': ";
    assert.doesNotThrow(() => privacy(prefix + quoted + '"a"'));
    assert.throws(() => privacy(prefix + JSON.stringify(marker + 'a')), refusal);
    assert.throws(() => privacy(prefix + '"abcd"' + quoted + '"efgh"'), refusal);
  }
  assert.doesNotThrow(() => privacy("'pwd': " + JSON.stringify('<redac\u200bted>') + '"a"'));
});

test('continued quoted member names inherit or replace the credential name', () => {
  const continuation = '\\' + '\n';
  for (const quote of ['"', "'"]) {
    const key = (prefix: string, suffix: string) => quote + prefix + continuation + suffix + quote;
    const name = key('long_field', '_name');
    const nested = key('pass', 'word');
    assert.doesNotThrow(() => privacy('pwd:{' + name + ':1}'));
    assert.throws(() => privacy('pwd:{' + name + '}'), refusal);
    const seen: string[] = [];
    const text = 'pwd:{' + name + ':1,' + nested + '=2}';
    assert.equal(fallbackAssignments(text, quoteEnds(text, '"'), (name, value) => {
      seen.push(name + ':' + value);
      return false;
    }), false);
    assert.deepEqual(seen, ['pwd:1', 'password:2']);
  }
});

test('quoted reference names contribute no characters to the joined literal', () => {
  for (const key of ["'pwd': ", 'pwd=']) {
    for (const name of ['X', 'LONG_REFERENCE']) {
      for (const continuation of ['', '\\' + '\n']) {
        const reference = '$' + '{' + name + '}';
        const prefix = key + "'" + reference + 'a' + continuation + 'b' + "'";
        assert.doesNotThrow(() => privacy(prefix + '"cdefg"'));
        assert.throws(() => privacy(prefix + '"cdefgh"'), refusal);
        assert.throws(() => privacy(key + "'" + reference + '(no' + continuation + ')ab' + "'" + '"cdefg"'), refusal);
      }
    }
  }
});

test('standalone numeric descendants use only the canonical decimal value', () => {
  for (const prefix of ['pwd: { value: ', "pwd: { 'pwd': ", 'pwd: { pwd: ']) {
    const input = prefix + '1.0000000000 }';
    const seen: string[] = [];
    fallbackAssignments(input, quoteEnds(input, '"'), (_, value) => { seen.push(value); return false; });
    assert.deepEqual(seen, ['1']);
    assert.doesNotThrow(() => privacy(input));
    assert.throws(() => privacy(prefix + '1e8 }'), refusal);
  }
  assert.doesNotThrow(() => privacy('{"pwd":{"value":1.0000000000}}'));
  assert.throws(() => privacy('{"pwd":{"value":1e8}}'), refusal);
  assert.doesNotThrow(() => privacy('pwd: { value: 1e8"a" }'));
  assert.throws(() => privacy('pwd: { value: 1.0000000000"a" }'), refusal);
  assert.doesNotThrow(() => privacy('pwd=1e2'));
  assert.throws(() => privacy('pwd=1e8;'), refusal);
  for (const [value, expected] of [
    ['-0', '0'], ['0.25', '0.25'], ['-12.5e-2', '-0.125'], ['2E+2', '200'], ['1e0', '1'],
    ['01', '01'], ['-00', '-00'], ['+1', '+1'], ['-.5', '-.5'], ['1.', '1.'],
    ['1e', '1e'], ['1e+', '1e+'], ['1E-', '1E-'], ['0xFF', '0xFF'], ['1.2.3', '1.2.3'],
  ]) {
    const text = 'pwd:[' + value + ']';
    const seen: string[] = [];
    fallbackAssignments(text, quoteEnds(text, '"'), (_, literal) => { seen.push(literal); return false; });
    assert.deepEqual(seen, [expected], value);
  }
});

test('standalone root numbers go only to canonical policy', () => {
  for (const prefix of ['pwd=', "'pwd': "]) {
    const text = prefix + '1.0000000000';
    assert.doesNotThrow(() => privacy(text));
    assert.deepEqual(scannedLiterals(text), ['1']);
    assert.throws(() => privacy(prefix + '1e8'), refusal);
    assert.throws(() => privacy(text + '"a"'), refusal);
    assert.throws(() => privacy(text + '; pwd=abcdefgh'), refusal);
  }
});

test('long digit runs are classified without regex token lookahead', t => {
  const digits = '1'.repeat(100_000);
  const prefix = 'pwd:[';
  for (const [value, expected] of [[digits, 'Infinity'], [digits + 'a', digits + 'a']]) {
    const text = prefix + value + ']';
    const doubleEnds = quoteEnds(text, '"');
    const seen: string[] = [];
    const exec = RegExp.prototype.exec;
    const charCodeAt = String.prototype.charCodeAt;
    let matchedNumericRun = false;
    let digitReads = 0;
    RegExp.prototype.exec = function (this: RegExp, input: string) {
      const match = exec.call(this, input);
      // The numeric array element reaches the numeric scanner before any literal-token regex.
      if (input === text && match?.index === prefix.length && match[0] === digits) matchedNumericRun = true;
      return match;
    };
    String.prototype.charCodeAt = function (this: string, index: number) {
      if (this === text && index >= prefix.length && index < prefix.length + digits.length) digitReads++;
      return charCodeAt.call(this, index);
    };
    const start = performance.now();
    try {
      fallbackAssignments(text, doubleEnds, (_, literal) => { seen.push(literal); return false; });
    } finally {
      RegExp.prototype.exec = exec;
      String.prototype.charCodeAt = charCodeAt;
    }
    const elapsed = performance.now() - start;
    assert.equal(matchedNumericRun, false, 'a regex consumed the complete numeric token');
    assert.ok(seen.length === 1 && seen[0] === expected, 'expected one canonical number or one joined literal');
    assert.equal(digitReads, digits.length, 'the numeric lookahead reads each digit once');
    t.diagnostic((value === digits ? 'Numeric' : 'Literal') + ' classification took ' + elapsed.toFixed(1) + ' ms');
  }
});

test('containers use their descendants while scrubbed remains a scalar', () => {
  for (const [allowed, refused] of [
    ["{'pwd':[null,false,true]}", "{'pwd':[null,false,123456789]}"],
    ["{'pwd':{x:null,y:false,z:true}}", "{'pwd':{x:null,y:false,z:123456789}}"],
    ["pwd: {inner: {'pwd':[null,false,true]}}", "pwd: {inner: {'pwd':[null,false,123456789]}}"],
    ["pwd: {inner: {'pwd':{x:null,y:false,z:true}}}", "pwd: {inner: {'pwd':{x:null,y:false,z:123456789}}}"],
    ['pwd=[scrubbed]', 'pwd:[scrubbed,123456789]'],
  ]) {
    assert.doesNotThrow(() => privacy(allowed));
    assert.throws(() => privacy(refused), refusal);
  }
});

test('credential members recognize bare structural keywords before checking literals', () => {
  for (const key of ['pwd', "'pwd'"]) for (const value of ['true', 'false', 'null']) {
    const text = 'pwd:{' + key + ':' + value + ',other:false}';
    const seen: string[] = [];
    const record = (_: string, literal: string) => { seen.push(literal); return false; };
    assert.doesNotThrow(() => privacy(text));
    fallbackAssignments(text, quoteEnds(text, '"'), record);
    assert.deepEqual(seen, []);
    const quoted = 'pwd:{' + key + ':"' + value + '",other:false}';
    fallbackAssignments(quoted, quoteEnds(quoted, '"'), record);
    assert.deepEqual(seen, [value]);
    assert.throws(() => privacy('pwd:{' + key + ':' + value + 'abcdef,other:false}'), refusal);
  }
});

test('unterminated assignment containers stay within a fixed frame budget', () => {
  const budget = 256;
  const text = 'pwd=' + '[{'.repeat(50_000);
  const quotes = quoteEnds(text, '"');
  // Only the container stack grows during this delimiter-only scan. Stop at
  // the first excess push so a regressed scanner cannot exhaust the runner.
  const push = Array.prototype.push;
  let peak = 0;
  Array.prototype.push = function <T>(this: T[], ...items: T[]): number {
    peak = Math.max(peak, this.length + items.length);
    if (peak > budget) throw new RangeError('Container frame budget exceeded at ' + peak);
    return push.apply(this, items);
  };
  let refused: boolean;
  try { refused = fallbackAssignments(text, quotes, () => false); }
  finally { Array.prototype.push = push; }
  assert.ok(refused);
  assert.ok(peak <= budget);

  const balanced = (depth: number) => 'pwd=' + '['.repeat(depth) + '0' + ']'.repeat(depth);
  assert.doesNotThrow(() => privacy(balanced(budget)));
  assert.throws(() => privacy(balanced(budget + 1)), refusal);
  assert.doesNotThrow(() => privacy('pwd=[' + '[0],'.repeat(budget + 1) + '0]'));
});

test('a bare reference glued to literal characters counts as one literal', () => {
  const glue = '{pwd: {value: Pa55w0r$d1234}}';
  let seen = '';
  assert.ok(fallbackAssignments(glue, quoteEnds(glue, '"'), (_, value) => { seen = value; return value === 'Pa55w0r$d1234'; }));
  assert.equal(seen, 'Pa55w0r$d1234');
  const digits = '{pwd: {value: Pa55w0r$123456}}';
  assert.ok(fallbackAssignments(digits, quoteEnds(digits, '"'), (_, value) => value === 'Pa55w0r$123456'));
  for (const input of [
    glue, digits, JSON.stringify({ note: glue }), '{pwd: {value: abcde${X}fgh}}',
  ]) assert.throws(() => privacy(input), refusal, input);
  for (const input of [
    '{pwd: {value: ${X}abc}}', 'pwd=$BUILD_KEY(provided by the environment)',
  ]) assert.doesNotThrow(() => privacy(input), input);
});

test('identical repeated scalars answer the literal policy once per scan', () => {
  const repeated = 'pwd: { entries: [' + 'abc, '.repeat(200) + 'abcdefgh] }';
  let calls = 0;
  assert.ok(fallbackAssignments(repeated, quoteEnds(repeated, '"'), (name, value) => {
    calls++;
    assert.equal(name, 'pwd');
    return value === 'abcdefgh';
  }));
  assert.equal(calls, 2, 'one policy answer per distinct scalar value in a scan');
});

test('glued references validate the annotation and retain its closing delimiter', () => {
  for (const ref of ['$Y', '${Y}']) {
    const annotated = ref + '(a b)';
    assert.deepEqual(scannedLiterals('pwd=[x' + annotated + ',z]'), ['x' + annotated, 'z']);
    assert.deepEqual(scannedLiterals('pwd=[' + annotated + ',z]'), ['z']);
    for (const tail of ['(1)', '(a b', '(a b)x', '(a ' + 'b'.repeat(197) + ')']) {
      const text = 'pwd=[x' + ref + tail + ']';
      assert.equal(fallbackAssignments(text, quoteEnds(text, '"'), () => false), true, tail);
    }
  }
  assert.throws(() => privacy('pwd=x$Y(1)'), refusal);
  assert.doesNotThrow(() => privacy('pwd=x$Y'));
});

test('both privacy guides disclose the pinned SDK container gap and its trackers', async () => {
  const trackers = ['https://github.com/unbraind/pm-cli/issues/1802', 'https://github.com/unbraind/pm-memory/issues/58'];
  const linksBothTrackers = (paragraph: string) => {
    const links = new Set(Array.from(paragraph.matchAll(/\]\(([^()\s]+)\)/g), match => match[1]));
    return trackers.every(target => links.has(target));
  };
  for (const file of ['README.md', 'docs/sdk-adoption.md']) {
    const guide = await readFile(new URL('../' + file, import.meta.url), 'utf8');
    const disclosure = guide.split('\n\n').find(linksBothTrackers);
    assert.ok(disclosure, file + ' must link the upstream fix and package adoption tracker');
    for (const target of trackers) {
      assert.equal(linksBothTrackers(disclosure.replace(target + ')', target + '0)')), false, 'Wrong issue accepted for ' + target);
    }
    assert.match(disclosure, /SDK.*misses numeric descendants under password keys/i);
    assert.match(disclosure, /(?:nested|nesting).*prose/i);
    assert.match(disclosure, /(?:literal fragments.*references|references.*literal fragments)/i);
  }
  assert.throws(() => privacy("Config: {'pwd': {value: 123456789}}"), refusal);
  assert.throws(() => privacy('pwd=${X}"abcdefgh"'), refusal);
});

test('the SDK guide examples distinguish standalone and glued reference spellings', async () => {
  const guide = await readFile(new URL('../docs/sdk-adoption.md', import.meta.url), 'utf8');
  assert.ok(/standalone environment reference[^.\n]*contributes no literal characters/i.test(guide), 'Qualify the standalone exemption');
  assert.ok(/preceding bare character[^.\n]*reference spelling count as literal/i.test(guide), 'Disclose the glued reference spelling');
  for (const [assignment, literals] of [
    ['pwd=$SOURCE', []], ['pwd=x$SOURCE', ['x$SOURCE']], ['pwd="${X}ab"', ['ab']],
  ] as const) {
    assert.ok(guide.includes('`' + assignment + '`'), 'Missing reference example ' + assignment);
    assert.deepEqual(scannedLiterals(assignment), literals, assignment);
  }
});

test('complete references, placeholders, short values, sibling fields and prose stay public', () => {
  const safe = { pwd: [{ long_member_name: reference }, placeholder, '[scrubbed]', 123], note: 'a longer ordinary sibling' };
  for (const text of [
    JSON.stringify({ pwd: [{ value: '${BUILD_PASSWORD}' }] }), JSON.stringify(safe), "{'pwd': [{ long_member_name: '${X}'}, '<secret-manager-reference>', '[scrubbed]', 123], note: 'a longer ordinary sibling'}",
    "pwd: { nested: [<secret-manager-reference>, ${X}, [scrubbed]] }", "pwd: { a: 1e2 }",
    'pwd="${X}ab""cdefg"', 'pwd="${X}"${LONG_REFERENCE}', 'pwd=$BUILD_KEY(provided by the environment)',
    'password: \\ab', 'The password is supplied by the deployment process.',
  ]) for (const input of [text, JSON.stringify({ note: text })]) assert.doesNotThrow(() => privacy(input), input);
});

test('the container cursor visits each scalar once through a late numeric descendant at 100 and 500 KB', () => {
  for (const size of [100_000, 500_000]) {
    const prefix = "pwd: { entries: [";
    // Distinct values keep every scalar a separate policy pair now that one scan answers
    // each identical pair once; the visit count still proves one pass over each element.
    const count = Math.floor((size - prefix.length - 20) / 8);
    const entries = Array.from({ length: count }, (_, index) => String(index + 1));
    const text = prefix + entries.join(', ') + ', 123456789] }';
    const padded = text.padEnd(size);
    let visited = 0;
    const refused = fallbackAssignments(padded, quoteEnds(padded, '"'), (name, value) => {
      assert.equal(name, 'pwd');
      visited++;
      return value === '123456789';
    });
    assert.equal(refused, true);
    assert.equal(visited, count + 1);
    const late = "'pwd': { entry: [" + ' '.repeat(size - 30);
    assert.throws(() => privacy(late + '123456789]}'), refusal);
    assert.doesNotThrow(() => privacy(late + '123]}'));
  }
});

test('an invalid escape keeps its raw spelling while a valid escape decodes one joined value', () => {
  const seen: string[] = [];
  const recorded = (_: string, value: string) => { seen.push(value); return false; };
  const invalid = 'pwd=${X}"ab\\cdefgh"';
  assert.equal(fallbackAssignments(invalid, quoteEnds(invalid, '"'), recorded), false);
  assert.ok(seen.length > 0 && seen.every(value => value === 'ab\\cdefgh'), 'an invalid escape keeps its raw spelling');
  const valid = 'pwd=${X}"ab\\"cdefgh"';
  const decoded: string[] = [];
  assert.equal(fallbackAssignments(valid, quoteEnds(valid, '"'), (_, value) => { decoded.push(value); return false; }), false);
  assert.ok(decoded.length > 0 && decoded.every(value => value === 'ab"cdefgh'), 'a valid escape decodes');
  assert.equal(fallbackAssignments(invalid, quoteEnds(invalid, '"'), (_, value) => value === 'ab\\cdefgh'), true);
});

/** Assert a work bound by counting characters consumed by input-matching expressions. */
function assertLinearMatchSpans(text: string, inspect: () => void): void {
  let matchedBytes = 0;
  const exec = RegExp.prototype.exec;
  // Count matched spans without retaining the millions of individual calls.
  RegExp.prototype.exec = function (this: RegExp, input: string) {
    const match = exec.call(this, input);
    if (input === text && match) {
      matchedBytes += match[0].length;
      assert.ok(matchedBytes <= text.length * 4, 'Overlapping matches rescan the input');
    }
    return match;
  };
  try { inspect(); }
  finally { RegExp.prototype.exec = exec; }
}

test('malformed member punctuation consumes bounded token spans before a real value', () => {
  const text = "pwd: { " + ';'.repeat(500_000) + " value: 123456789 }";
  assertLinearMatchSpans(text, () => {
    assert.ok(fallbackAssignments(text, quoteEnds(text, '"'), (_, value) => value === '123456789'));
  });
});

test('compact credential members only inspect their own wire value', () => {
  const values = Array.from({ length: 128 }, (_, index) => 'v' + index);
  const text = 'pwd:{' + values.map(value => 'pwd:' + value).join(',') + '}';
  const seen: string[] = [];
  assertLinearMatchSpans(text, () => {
    assert.equal(fallbackAssignments(text, quoteEnds(text, '"'), (_, value) => { seen.push(value); return false; }), false);
  });
  assert.deepEqual(seen, values);
});

test('compact semicolon assignments only inspect their own wire value', () => {
  const values = Array.from({ length: 128 }, (_, index) => 'v' + index);
  for (const key of ['pwd', "'pwd'"]) {
    const text = values.map(value => key + '=' + value).join(';');
    assertLinearMatchSpans(text, () => assert.deepEqual(scannedLiterals(text), values));
  }
  assert.doesNotThrow(() => privacy('pwd=ab;pwd=cd'));
  assert.doesNotThrow(() => privacy('pwd:{pwd=abcdefg;pwd=cd}'));
  assert.throws(() => privacy('pwd="abc;defg"'), refusal);
});

test('admission and both transfer formats share the fallback verdict in a non-git tracker', async t => {
  const target = await tracker(t); withoutGit(t, target.root);
  const options = target.options;
  const body = descendants[0].text;
  const source = join(target.root, 'input.md'); await writeFile(source, body);
  const saved = await remember('Ordinary guidance about the password field', { ...options, kind: 'reference' });
  const before = await snapshot(target.workspace);
  await assert.rejects(remember(body, { ...options, kind: 'reference' }), refusal);
  await assert.rejects(renew(saved.slug, { ...options, from: '2026-01-01T00:00:00.000Z', until: '2027-01-01T00:00:00.000Z', evidence: body }), refusal);
  await assert.rejects(observe(saved.slug, { ...options, recall: 'a'.repeat(24), task: 'task', feedback: 'helpful', outcome: 'improved', attribution: 'isolated', evidence: body }), refusal);
  for (const from of ['agents-md', 'claude-code'] as const) await assert.rejects(importDir(source, { ...options, from }), { code: 'privacy' });
  assert.deepEqual(await snapshot(target.workspace), before);
  await target.client.update(saved.id, { body });
  assert.equal((await get(saved.slug, options)).body, body);
  const retained = await snapshot(target.workspace);
  for (const to of ['agents-md', 'claude-code'] as const) {
    const output = join(target.root, to);
    await assert.rejects(exportDir(output, { ...options, to }), { code: 'privacy' });
    await assert.rejects(access(output), { code: 'ENOENT' });
  }
  assert.deepEqual(await snapshot(target.workspace), retained);
});

test('wire refusals survive container boundaries, invalid annotations and JSON member names', () => {
  for (const input of [
    "'pwd': ${LONG_REFERENCE},", "pwd: { inner: { 'pwd': ${LONG_REFERENCE}, other: 0 } }",
    "pwd: { 'pwd': '${X}''${Y}' }", JSON.stringify({ 'pwd=abcdefgh': 0 }), 'pwd=${X}"$Y("', 'token: accounting"abcd"',
    'pwd=${X}<ab<1234>', 'pwd: { nested: { _authToken=x } }',
    "{'pwd': {value: \\abcdefgh}}",
    'pwd=${X}"ab\\cdefgh"', 'pwd="ab"$Y(1)',
  ]) assert.throws(() => privacy(input), refusal, input);
  for (const input of [
    'token: "accounting"', "pwd: { nested: [null, false, true] }", "pwd: { key = $ }",
    "pwd: { key: 'ab' }", "'pwd': ", 'pwd="a"', "pwd: { entry: [1, 2",
  ]) assert.doesNotThrow(() => privacy(input), input);
});

test('a malformed wire tail of escaped quotes retains its admission verdict', () => {
  const delimiter = String.fromCharCode(92, 34);
  const body = '"password": ' + delimiter.repeat(50_000);
  assert.doesNotThrow(() => privacy(body));
  assert.throws(() => privacy(body + 'abcdefgh'), refusal);
  for (const ending of ['', '\n']) {
    assert.doesNotThrow(() => privacy('"password": "' + "'".repeat(8) + '\\' + ending));
    assert.throws(() => privacy("'pwd': \"abcdefgh\\" + ending), refusal);
  }
  for (const quote of ['"', "'"]) {
    const text = "'pwd': " + quote + 'abc' + quote + delimiter;
    const seen: string[] = [];
    fallbackAssignments(text, quoteEnds(text, '"'), (_, value) => { seen.push(value); return false; });
    assert.deepEqual(seen, ['abc']);
  }
  const wrapped = "'pwd': \"<12345678>\"";
  assert.ok(fallbackAssignments(wrapped, quoteEnds(wrapped, '"'), (_, value) => value === '<12345678>'));
});

test('the annotation length boundary agrees for JSON values and fallback assignments', () => {
  const render = (ref: string) => [JSON.stringify({ pwd: ref }), "'pwd': '" + ref + "'", 'pwd=' + ref];
  const prefix = '${X}(a ';
  for (const input of render(prefix + 'b'.repeat(196) + ')')) assert.doesNotThrow(() => privacy(input), input);
  for (const input of render(prefix + 'b'.repeat(197) + ')')) assert.throws(() => privacy(input), refusal, input);
});

test('quoted credential keys read a bounded bare annotation before wire policy', () => {
  const ref = '${X}(provided by the environment)';
  for (const [prefix, close] of [["'pwd': ", ''], ["pwd:{'pwd':", '}']]) {
    assert.doesNotThrow(() => privacy(prefix + ref + close));
    assert.doesNotThrow(() => privacy(prefix + ref + '"abcdefg"' + close));
    assert.throws(() => privacy(prefix + ref + '"abcdefgh"' + close), refusal);
    assert.throws(() => privacy(prefix + '${X}(provided)' + close), refusal);
  }
});
