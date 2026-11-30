/** Whole credential names share compound-prefix recognition without matching suffixes of ordinary setting names. */
export const CREDENTIAL_KEY = String.raw`(?<![A-Za-z0-9_])(?<![A-Za-z0-9]-)(?:(?:[A-Za-z0-9]+[_-])*(?:password|passphrase|passwd|pwd|secret|token|api[_ -]?key|access[_ -]?(?:token|key)|auth[_ -]?token|private[_ -]?key|client[_ -]?secret|secret[_ -]?(?:access[_ -]?)?key)|_authToken)(?![A-Za-z0-9_-])`;
/** Reuse the shared grammar for complete decoded JSON member names. */
export const CREDENTIAL_NAME = new RegExp(String.raw`^${CREDENTIAL_KEY}$`, 'i');
/** The full local reference spelling, including the existing optional explanatory annotation. */
const REFERENCE_NAME = String.raw`\$(?:\{[A-Za-z_][A-Za-z0-9_]*\}|[A-Za-z_][A-Za-z0-9_]*)`;
const EXPLANATION = String.raw`\([A-Za-z]+(?: [A-Za-z,.'-]+)+\)`;
/** Precompute greedy quote ends in one backwards pass; zero is invalid and negative is unterminated. */
export function quoteEnds(value: string, quote: string): Int32Array {
  const ends = new Int32Array(value.length + 2); ends[value.length] = -value.length - 1;
  for (let at = value.length - 1; at >= 0; at--) {
    const character = value[at];
    if (character === '\\') ends[at] = at + 1 < value.length && !/[\n\r\u2028\u2029]/.test(value[at + 1]) ? ends[at + 2] : 0;
    else if (character === quote) ends[at] = quote === "'" && value[at + 1] === quote && ends[at + 2] !== 0 ? ends[at + 2] : at + 1;
    else ends[at] = ends[at + 1];
  }
  return ends;
}

type LiteralPolicy = (name: string, value: string) => boolean;
const REFERENCE = new RegExp(REFERENCE_NAME, 'y');
const ANNOTATION = new RegExp(EXPLANATION, 'y');
const BOUNDARY = /[\s"'\x60;,)}\]]/;
const DECLARATION = new RegExp(String.raw`(["']?)(${CREDENTIAL_KEY})\1\s*([=:])\s*`, 'gi');
const NEXT_DECLARATION = new RegExp(DECLARATION.source, 'iy');
const ACCOUNTING_WORD = /^[a-z]{8,19}[.,;:]?$/;
const RAW_SCALAR = /[^\s"'\x60<>]+/y;
const PIECE = /[^\\\s"'\x60<>$;,)}\]]+/y;
// A bare member lookahead must end no later than a bare value token. On malformed
// punctuation a failed member match then costs O(1) before the cursor advances.
const MEMBER = /[^\s'"\x60<>$;,(){}[\]:=]+/y;
const WRAPPER = /<[^<>]*>?/y;
/** A reference glued to literal characters is not standalone; its whole spelling counts as literal. */
const GLUED_REFERENCE = /\$(?:\{[A-Za-z_][A-Za-z0-9_]*\}|[A-Za-z_][A-Za-z0-9_]*)/y;

/** Read a single token at the cursor without searching the rest of the input for another start. */
function token(pattern: RegExp, text: string, at: number): string {
  pattern.lastIndex = at;
  return pattern.exec(text)?.[0] ?? '';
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

/** Keep a single cursor through assignment values and reuse quote boundaries across the entire inspection view. */
export function fallbackAssignments(text: string, doubleEnds: Int32Array, refuses: LiteralPolicy): boolean {
  let singleEnds: Int32Array | undefined;
  const endQuote = (at: number): number => (text[at] === '"' ? doubleEnds : singleEnds ??= quoteEnds(text, "'"))[at + 1];

  /** Containers repeat identical scalars in bulk; answer each name and value pair once per scan. */
  const verdicts = new Map<string, Map<string, boolean>>();
  const policy = (name: string, value: string): boolean => {
    let known = verdicts.get(name);
    if (known === undefined) { known = new Map(); verdicts.set(name, known); }
    const cached = known.get(value);
    if (cached !== undefined) return cached;
    const verdict = refuses(name, value);
    known.set(value, verdict);
    return verdict;
  };

  /** Decode only a delimited scalar. An invalid escape retains its original literal spelling. */
  const quoted = (at: number, end: number): string => {
    const raw = text.slice(at + 1, end > 0 ? end - 1 : text.length);
    if (text[at] === "'") return raw.replace(/''/g, "'");
    if (end > 0 && raw.includes('\\')) {
      let decoded: string;
      try {
        decoded = JSON.parse(text.slice(at, end)) as string;
      } catch { decoded = raw; }
      return decoded;
    }
    return raw;
  };

  /** Keep the prior wire spelling refusals, including punctuation around unquoted scalars. */
  const wireScalar = (name: string, start: number, quotedKey: boolean, prose: boolean): boolean => {
    const valueQuote = text[start] === '"' || text[start] === "'";
    if (quotedKey) {
      if (valueQuote) return false;
      const raw = token(RAW_SCALAR, text, start);
      return raw !== '' && policy(name, raw);
    }
    const rawStart = start + Number(valueQuote);
    const end = referenceEnd(text, rawStart);
    if (end < 0) return true;
    if (end > rawStart && (end === text.length || BOUNDARY.test(text[end]))) return false;
    const raw = token(RAW_SCALAR, text, rawStart);
    return raw.length >= 8 && !(prose && ACCOUNTING_WORD.test(raw)) && policy(name, raw);
  };

  /** Join adjacent literal pieces; references and placeholders do not contribute literal characters. */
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
        if (glued) {
          const found = token(GLUED_REFERENCE, text, at) || '$';
          pieces.push(found);
          at += found.length;
          continue;
        }
        const end = referenceEnd(text, at);
        if (end < 0) return -1;
        if (end > at) { at = end; glued = false; continue; }
      }
      if (ch === '<' || text.startsWith('[scrubbed]', at)) {
        const close = ch === '<' ? text.indexOf('>', at + 1) : at + '[scrubbed]'.length - 1;
        const wrapper = text.slice(at, close < 0 ? text.length : close + 1);
        if (policy(name, wrapper)) return -1;
        at += wrapper.length;
        glued = false;
        continue;
      }
      let piece: string;
      if (ch === '"' || ch === "'") {
        const wrapper = token(WRAPPER, text, at + 1);
        if (wrapper.endsWith('>') && policy(name, wrapper)) return -1;
        const refEnd = referenceEnd(text, at + 1);
        const end = !quotedKey && refEnd > at + 1 && text[refEnd] === ch ? refEnd + 1 : endQuote(at);
        if (end === 0) {
          // A backslash before a line break makes quoteEnds report an invalid span. ES2019+ and YAML
          // double-quoted scalars continue the value there: the pair leaves the decoded content,
          // and one forward pass finds the closing quote without rescanning the input.
          let cursor = at + 1;
          let continued = '';
          while (cursor < text.length) {
            const current = text[cursor];
            if (current === '\\') {
              if (cursor + 1 < text.length && /[\n\r\u2028\u2029]/.test(text[cursor + 1])) { cursor += 2; continue; }
              continued += text.slice(cursor, Math.min(cursor + 2, text.length));
              cursor += 2;
              continue;
            }
            if (current === ch) break;
            continued += current;
            cursor++;
          }
          if (prose && at === start && ACCOUNTING_WORD.test(continued)) proseWord = continued;
          if (continued !== proseWord && policy(name, continued)) return -1;
          const ref = referenceEnd(continued, 0);
          if (ref < 0) return -1;
          if (ref > 0) continued = continued.trimEnd().length === ref ? '' : continued.slice(ref);
          pieces.push(continued);
          at = cursor < text.length ? cursor : text.length;
          glued = false;
          continue;
        }
        piece = quoted(at, end);
        if (prose && at === start && ACCOUNTING_WORD.test(piece)) proseWord = piece;
        at = end > 0 ? end : text.length;
        if (piece !== proseWord && policy(name, piece)) return -1;
        const ref = referenceEnd(piece, 0);
        if (ref < 0) return -1;
        if (ref > 0) piece = piece.trimEnd().length === ref ? '' : piece.slice(ref);
        glued = false;
      } else {
        piece = token(PIECE, text, at) || (ch === '$' ? '$' : '');
        if (!piece) break;
        if (prose && at === start && ACCOUNTING_WORD.test(piece)) proseWord = piece;
        at += piece.length;
        if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[Ee][+-]?\d+)?$/.test(piece) && String(Number(piece)) !== piece && policy(name, String(Number(piece)))) return -1;
        glued = true;
      }
      pieces.push(piece);
    }
    const literal = pieces.join('');
    return literal !== proseWord && policy(name, literal) ? -1 : at;
  };

  /** Walk member values and array elements iteratively, inheriting the nearest credential key. */
  const container = (rootName: string, start: number): number => {
    const frames = [{ close: text[start] === '{' ? '}' : ']', name: rootName }];
    let name = rootName;
    let at = start + 1;
    let member = true;
    let quotedMember = false;
    while (at < text.length && frames.length > 0) {
      const ch = text[at];
      const frame = frames.at(-1)!;
      if (ch === '{' || ch === '[' && !text.startsWith('[scrubbed]', at)) {
        frames.push({ close: ch === '{' ? '}' : ']', name });
        member = true; quotedMember = false; at++; continue;
      }
      if (ch === frame.close) {
        frames.pop();
        name = frames.at(-1)?.name ?? rootName;
        member = true; quotedMember = false; at++; continue;
      }
      if (/[\s,]/.test(ch)) { at++; continue; }
      if (member && frame.close === '}') {
        const isQuote = ch === '"' || ch === "'";
        const end = isQuote ? endQuote(at) : at + token(MEMBER, text, at).length;
        if (end > at) {
          let separator = end;
          while (separator < text.length && /\s/.test(text[separator])) separator++;
          if (text[separator] === ':' || text[separator] === '=') {
            const key = isQuote ? quoted(at, end) : text.slice(at, end);
            at = separator + 1;
            while (at < text.length && /\s/.test(text[at])) at++;
            name = frame.name;
            if (CREDENTIAL_NAME.test(key)) {
              name = key; quotedMember = isQuote;
              if (wireScalar(name, at, isQuote, false)) return -1;
            }
            member = false; continue;
          }
        }
      }
      // As in JSON, booleans and null are structural values; quoted spellings are strings.
      const keyword = token(/(?:true|false|null)(?=$|[\s,}\]])/y, text, at);
      const end = keyword ? at + keyword.length : scalar(name, at, false, quotedMember);
      if (end < 0) return -1;
      at = Math.max(end, at + 1);
      member = true; quotedMember = false; name = frame.name;
    }
    return at;
  };

  const declarations = new RegExp(DECLARATION);
  for (let match; (match = declarations.exec(text)) !== null;) {
    const [, keyQuote, name, separator] = match;
    const start = declarations.lastIndex;
    const ch = text[start];
    const prose = !keyQuote && name.toLowerCase() === 'token' && separator === ':';
    if (wireScalar(name, start, Boolean(keyQuote), prose)) return true;
    const end = ch === '{' || ch === '[' && !text.startsWith('[scrubbed]', start)
      ? container(name, start) : scalar(name, start, prose, Boolean(keyQuote));
    if (end < 0) return true;
    declarations.lastIndex = end;
  }
  return false;
}
