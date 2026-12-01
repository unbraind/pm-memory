/** Whole credential names share compound-prefix recognition without matching suffixes of ordinary setting names. */
export const CREDENTIAL_KEY = String.raw`(?<![A-Za-z0-9_])(?<![A-Za-z0-9]-)(?:(?:[A-Za-z0-9]+[_-])*(?:password|passphrase|passwd|pwd|secret|token|api[_ -]?key|access[_ -]?(?:token|key)|auth[_ -]?token|private[_ -]?key|client[_ -]?secret|secret[_ -]?(?:access[_ -]?)?key)|_authToken)(?![A-Za-z0-9_-])`;
/** Reuse the shared grammar for complete decoded JSON member names. */
export const CREDENTIAL_NAME = new RegExp(String.raw`^${CREDENTIAL_KEY}$`, 'i');
/** The full local reference spelling, including the existing optional explanatory annotation. */
const REFERENCE_NAME = String.raw`\$(?:\{[A-Za-z_][A-Za-z0-9_]*\}|[A-Za-z_][A-Za-z0-9_]*)`;
const EXPLANATION = String.raw`\([A-Za-z]+(?: [A-Za-z,.'-]+)+\)`;
const LINE_BREAK = /[\n\r\u2028\u2029]/;
type QuoteSpans = { ends: Int32Array; continued: Uint8Array };

/** Match a doubled apostrophe when its suffix can be read as part of the same scalar. */
function doubledApostrophe(value: string, at: number, spans: QuoteSpans): boolean {
  return value[at + 1] === "'" && (spans.ends[at + 2] !== 0 || spans.continued[at + 2] === 1);
}

/** Precompute greedy quote ends in one backwards pass; zero is invalid and negative is unterminated. */
export function quoteEnds(value: string, quote: string): QuoteSpans {
  const spans = { ends: new Int32Array(value.length + 2), continued: new Uint8Array(value.length + 2) };
  spans.ends[value.length] = -value.length - 1;
  for (let at = value.length - 1; at >= 0; at--) {
    const character = value[at];
    let next = at + 1;
    if (character === '\\') {
      if (next === value.length) continue;
      if (LINE_BREAK.test(value[next])) { spans.continued[at] = 1; continue; }
      next++;
    } else if (character === quote) {
      if (quote !== "'" || !doubledApostrophe(value, at, spans)) { spans.ends[at] = at + 1; continue; }
      next++;
    }
    spans.ends[at] = spans.ends[next];
    spans.continued[at] = spans.continued[next];
  }
  return spans;
}

/** A policy can exempt a complete placeholder after applying its own normalization. */
export type LiteralVerdict = boolean | 'placeholder';
type LiteralPolicy = (name: string, value: string) => LiteralVerdict;
const REFERENCE = new RegExp(REFERENCE_NAME, 'y');
const EMBEDDED_REFERENCE = new RegExp(String.raw`["']?${REFERENCE_NAME}`, 'y');
const ANNOTATION = new RegExp(EXPLANATION, 'y');
const BOUNDARY = /[\s"'\x60;,)}\]]/;
const DECLARATION = new RegExp(String.raw`(["']?)(${CREDENTIAL_KEY})\1\s*([=:])\s*`, 'gi');
const NEXT_DECLARATION = new RegExp(DECLARATION.source, 'iy');
const ACCOUNTING_WORD = /^[a-z]{8,19}[.,;:]?$/;
const RAW_SCALAR = /[^\s"'\x60<>]+/y;
const STATEMENT_WIRE_SCALAR = /[^\s"'\x60<>;]+/y;
// Keep the first wire delimiter for scalar policy without consuming the next member.
const CONTAINER_WIRE_SCALAR = /[^\s"'\x60<>;,)}\]]*[,)}\]]?/y;
const PIECE = /[^\\\s"'\x60<>$;,)}\]]+/y;
const NUMBER_BOUNDARY = /[\s;,)}\]\x60]/;
// A bare member lookahead must end no later than a bare value token. On malformed
// punctuation a failed member match then costs O(1) before the cursor advances.
const MEMBER = /[^\s'"\x60<>$;,(){}[\]:=]+/y;
const WRAPPER = /<[^<>]*>?/y;
const MAX_CONTAINER_FRAMES = 256;

/** Read a single token at the cursor without searching the rest of the input for another start. */
function token(pattern: RegExp, text: string, at: number): string {
  pattern.lastIndex = at;
  return pattern.exec(text)?.[0] ?? '';
}

/** Consume a contiguous run of ASCII digits without revisiting any position. */
function digitRunEnd(text: string, start: number): number {
  let at = start;
  while (at < text.length) {
    const code = text.charCodeAt(at);
    if (code < 48 || code > 57) break;
    at++;
  }
  return at;
}

/** Read a complete decimal token, leaving malformed or joined values to the literal scanner. */
function numericToken(text: string, start: number): string {
  let at = start + Number(text[start] === '-');
  if (text[at] === '0') {
    at++;
  } else {
    const end = digitRunEnd(text, at);
    if (end === at) return '';
    at = end;
  }
  if (text[at] === '.') {
    const digits = at + 1;
    at = digitRunEnd(text, digits);
    if (at === digits) return '';
  }
  if (text[at] === 'e' || text[at] === 'E') {
    const sign = text[at + 1];
    const digits = at + (sign === '+' || sign === '-' ? 2 : 1);
    at = digitRunEnd(text, digits);
    if (at === digits) return '';
  }
  return at === text.length || NUMBER_BOUNDARY.test(text[at]) ? text.slice(start, at) : '';
}

/** Return the end of a reference and its optional bounded annotation, or -1 for a refused continuation. */
function referenceEnd(text: string, at: number): number {
  const reference = token(REFERENCE, text, at);
  const end = at + reference.length;
  if (!reference || text[end] !== '(') return end;
  const annotation = token(ANNOTATION, text.slice(end, end + 200), 0);
  const after = end + annotation.length;
  if (!annotation || after < text.length && !BOUNDARY.test(text[after])) return -1;
  return after;
}

/** Classify decoded JSON scalars and text tokens with the same bounded reference grammar. */
export function isCompleteReference(text: string): boolean {
  return text.startsWith('$') && referenceEnd(text, 0) === text.length;
}

/** Recognize a whole scrubbed marker or letter-only placeholder. */
export function isCompletePlaceholder(text: string): boolean {
  return text === '[scrubbed]' || /^<(?:redacted|[A-Za-z]+(?:[ _-][A-Za-z]+)+)>$/i.test(text);
}

/** Decode the content of a quoted token, preserving invalid escapes verbatim. */
function decodeQuoted(raw: string, quote: string, closed: boolean): string {
  if (quote === "'") return raw.replace(/''/g, "'");
  if (closed && raw.includes('\\')) {
    let decoded: string;
    try { decoded = JSON.parse('"' + raw + '"') as string; }
    catch { decoded = raw; }
    return decoded;
  }
  return raw;
}

/** Skip escaped line breaks and read the rest of the quoted span in one forward pass. */
function continuedQuote(text: string, start: number, quote: string, spans: QuoteSpans): { piece: string; end: number } {
  let cursor = start + 1;
  let raw = '';
  while (cursor < text.length) {
    const current = text[cursor];
    if (current === quote) {
      if (quote !== "'" || !doubledApostrophe(text, cursor, spans)) break;
      raw += "''";
      cursor += 2;
    } else if (current === '\\') {
      const next = text[cursor + 1];
      if (next !== undefined && LINE_BREAK.test(next)) {
        cursor += next === '\r' && text[cursor + 2] === '\n' ? 3 : 2;
      } else {
        raw += text.slice(cursor, cursor + 2);
        cursor += 2;
      }
    } else {
      raw += current;
      cursor++;
    }
  }
  const closed = cursor < text.length;
  // An unterminated run of wire delimiters carries no scalar content.
  if (!closed && /^[\\'"]*$/.test(raw)) return { piece: '', end: text.length };
  return { piece: decodeQuoted(raw, quote, closed), end: closed ? cursor + 1 : text.length };
}

/** Distinguish compound values from the scrubbed scalar marker. */
function opensContainer(text: string, at: number): boolean {
  return text[at] === '{' || text[at] === '[' && !text.startsWith('[scrubbed]', at);
}

/** Keep a single cursor through assignment values and reuse quote boundaries across the entire inspection view. */
export function fallbackAssignments(text: string, doubleQuotes: QuoteSpans, refuses: LiteralPolicy): boolean {
  let singleQuotes: QuoteSpans | undefined;
  const quoteSpans = (at: number): QuoteSpans => text[at] === '"' ? doubleQuotes : singleQuotes ??= quoteEnds(text, "'");

  /** Containers repeat identical scalars in bulk; answer each name and value pair once per scan. */
  const verdicts = new Map<string, Map<string, LiteralVerdict>>();
  const policy = (name: string, value: string): LiteralVerdict => {
    let known = verdicts.get(name);
    if (known === undefined) { known = new Map(); verdicts.set(name, known); }
    const cached = known.get(value);
    if (cached !== undefined) return cached;
    const verdict = refuses(name, value);
    known.set(value, verdict);
    return verdict;
  };

  /** Read an ordinary quoted token up to its precomputed boundary. */
  const quoted = (at: number, end: number): string =>
    decodeQuoted(text.slice(at + 1, end > 0 ? end - 1 : text.length), text[at], end > 0);

  /** Keep the prior wire spelling refusals, including punctuation around unquoted scalars. */
  const wireScalar = (name: string, start: number, quotedKey: boolean, prose: boolean, insideContainer = false): boolean => {
    const valueQuote = text[start] === '"' || text[start] === "'";
    if (valueQuote && (quotedKey || quoteSpans(start).continued[start + 1] === 1)) return false;
    const rawStart = start + Number(valueQuote);
    if (text[start] === '"') {
      const quoteEnd = doubleQuotes.ends[rawStart];
      if (quoteEnd > 0) {
        const spelling = text.slice(rawStart, quoteEnd - 1);
        if (decodeQuoted(spelling, '"', true) !== spelling) return false;
      }
    }
    const end = referenceEnd(text, rawStart);
    if (end < 0) return true;
    if (end > rawStart && (quotedKey ? text[end - 1] === ')' : valueQuote || end === text.length || BOUNDARY.test(text[end]))) return false;
    const raw = insideContainer && !valueQuote ? text.slice(rawStart, end + token(CONTAINER_WIRE_SCALAR, text, end).length)
      : token(valueQuote ? RAW_SCALAR : STATEMENT_WIRE_SCALAR, text, rawStart);
    if (quotedKey) return raw !== '' && policy(name, raw) === true;
    return raw.length >= 8 && !(prose && ACCOUNTING_WORD.test(raw)) && policy(name, raw) === true;
  };

  /** Join adjacent literal pieces, including reference spellings glued to preceding bare text. */
  const scalar = (name: string, start: number, prose: boolean, quotedKey: boolean): number => {
    let at = start;
    const pieces: string[] = [];
    let proseWord = '';
    // Literal characters immediately before a dollar sign glue it into the value: it is not a standalone reference.
    let glued = false;
    while (at < text.length) {
      if (at > start && token(NEXT_DECLARATION, text, at)) break;
      const ch = text[at];
      if (ch === '\\') {
        // An escaped quote in wire text delimits pieces. A tail of escaped quotes has no literal content.
        if (at > start && quotedKey && (text[start] === '"' || text[start] === "'")) break;
        const slashes = token(/\\+/y, text, at);
        at += slashes.length;
        if (text[start] === '\\' && (text[at] === '"' || text[at] === "'")) { at++; glued = false; }
        else { pieces.push(slashes); glued = true; }
        continue;
      }
      if (ch === '$') {
        const end = referenceEnd(text, at);
        if (end < 0) return -1;
        if (end > at) {
          if (glued) pieces.push(text.slice(at, end));
          at = end;
          continue;
        }
      }
      if (ch === '<' || text.startsWith('[scrubbed]', at)) {
        const close = ch === '<' ? text.indexOf('>', at + 1) : at + '[scrubbed]'.length - 1;
        const wrapper = text.slice(at, close < 0 ? text.length : close + 1);
        if (policy(name, wrapper) === true) return -1;
        at += wrapper.length;
        glued = false;
        continue;
      }
      let piece: string;
      if (ch === '"' || ch === "'") {
        const contentStart = at + 1;
        const refEnd = referenceEnd(text, contentStart);
        const spans = quoteSpans(at);
        const end = !quotedKey && refEnd > contentStart && text[refEnd] === ch ? refEnd + 1 : spans.ends[contentStart];
        const first = at === start;
        if (end === 0) {
          ({ piece, end: at } = continuedQuote(text, at, ch, spans));
        } else {
          piece = quoted(at, end);
          at = end > 0 ? end : text.length;
        }
        const wrapper = token(WRAPPER, piece, 0);
        if (wrapper.endsWith('>') && policy(name, wrapper) === true) return -1;
        if (prose && first && ACCOUNTING_WORD.test(piece)) proseWord = piece;
        const ref = referenceEnd(piece, 0);
        if (ref < 0) return -1;
        // A second reference inside the same quote is part of the literal scalar.
        if (ref > 0 && !token(EMBEDDED_REFERENCE, piece, ref)) piece = piece.trimEnd().length === ref ? '' : piece.slice(ref);
        const verdict = piece === proseWord ? false : policy(name, piece);
        if (verdict === true) return -1;
        glued = false;
        if (ref === 0 && verdict === 'placeholder') continue;
      } else {
        piece = token(PIECE, text, at) || (ch === '$' ? '$' : '');
        if (!piece) break;
        if (prose && at === start && ACCOUNTING_WORD.test(piece)) proseWord = piece;
        at += piece.length;
        glued = true;
      }
      pieces.push(piece);
    }
    const literal = pieces.join('');
    return literal !== proseWord && policy(name, literal) === true ? -1 : at;
  };

  /** Walk member values and array elements iteratively, inheriting the nearest credential key. */
  const container = (rootName: string, start: number): number => {
    const frames = [{ close: text[start] === '{' ? '}' : ']', name: rootName }];
    let name = rootName;
    let at = start + 1;
    let member = true;
    let quotedMember: boolean | undefined;
    while (at < text.length && frames.length > 0) {
      const ch = text[at];
      const frame = frames.at(-1)!;
      if (opensContainer(text, at)) {
        if (frames.length >= MAX_CONTAINER_FRAMES) return -1;
        frames.push({ close: ch === '{' ? '}' : ']', name });
        member = true; quotedMember = undefined; at++; continue;
      }
      if (ch === frame.close) {
        frames.pop();
        name = frames.at(-1)?.name ?? rootName;
        member = true; quotedMember = undefined; at++; continue;
      }
      if (/[\s,]/.test(ch)) { at++; continue; }
      if (member && frame.close === '}') {
        const isQuote = ch === '"' || ch === "'";
        const spans = isQuote ? quoteSpans(at) : undefined;
        const continued = spans?.continued[at + 1] === 1 ? continuedQuote(text, at, ch, spans) : undefined;
        const end = continued?.end ?? (spans ? spans.ends[at + 1] : at + token(MEMBER, text, at).length);
        if (end > at) {
          let separator = end;
          while (separator < text.length && /\s/.test(text[separator])) separator++;
          if (text[separator] === ':' || text[separator] === '=') {
            const key = continued?.piece ?? (isQuote ? quoted(at, end) : text.slice(at, end));
            at = separator + 1;
            while (at < text.length && /\s/.test(text[at])) at++;
            name = frame.name;
            if (CREDENTIAL_NAME.test(key)) {
              name = key; quotedMember = isQuote;
            }
            member = false; continue;
          }
        }
      }
      const number = numericToken(text, at);
      if (number) {
        if (policy(name, String(Number(number))) === true) return -1;
        at += number.length;
      } else {
        // As in JSON, booleans and null are structural values; quoted spellings are strings.
        const keyword = token(/(?:true|false|null)(?=$|[\s,}\]])/y, text, at);
        if (keyword) {
          at += keyword.length;
        } else {
          if (quotedMember !== undefined && wireScalar(name, at, quotedMember, false, true)) return -1;
          const end = scalar(name, at, false, quotedMember === true);
          if (end < 0) return -1;
          at = Math.max(end, at + 1);
        }
      }
      member = true; quotedMember = undefined; name = frame.name;
    }
    return at;
  };

  const declarations = new RegExp(DECLARATION);
  for (let match; (match = declarations.exec(text)) !== null;) {
    const [, keyQuote, name, separator] = match;
    const start = declarations.lastIndex;
    const prose = !keyQuote && name.toLowerCase() === 'token' && separator === ':';
    let end: number;
    if (opensContainer(text, start)) {
      end = container(name, start);
    } else {
      const number = numericToken(text, start);
      if (number) {
        if (policy(name, String(Number(number))) === true) return true;
        end = start + number.length;
      } else {
        if (wireScalar(name, start, Boolean(keyQuote), prose)) return true;
        end = scalar(name, start, prose, Boolean(keyQuote));
      }
    }
    if (end < 0) return true;
    declarations.lastIndex = end;
  }
  return false;
}
