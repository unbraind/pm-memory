/**
 * Whether two words are forms of one word, for example "photos" and "photo" or "deletion" and "deleting".
 *
 * A common beginning alone is no evidence: "policy" and "police" share five letters. So the rest of both words has to be an
 * ending, and the two endings have to belong together. The lists hold endings, not words, so names and new words work too.
 */

/** Read one group of endings. An underscore stands for no ending. */
const endings = (text: string): ReadonlySet<string> => new Set(text.split(' '));
/** Endings that nearly every word can take, after a stem that is a word and after one that lost its final e. */
const COMMON = ['_ s es ed edly ing ings er ers ly ness able', 'e es ed edly ing ings er ers ely eness able ten'] as const;
/** Endings of one derivation. Different ones do not belong together: "general" and "generation" are two words. */
const FAMILIES = [
  'ion ions ive ives ively ivity or ors', 'ate ates ated ating ation ations ative ator ators ability', 'ment ments ement ements', 'al als ally',
  'ent ents ently ence ences ency encies', 'ance ances', 'ison isons', 'ee ees', 'ure ures', 'ic ics ical ically icity', 'ren',
];
/** Endings that replace one another, with the shortest stem that they need. A short stem is too often another word, as in "mission" and "miss". */
const PAIRED: readonly (readonly [number, string])[] = [
  [4, 'y ies ied ying ier iers iest ily iness ication ications ical ically ize izes ized izing ization ise ises ised ising isation'],
  [4, 'ify ifies ified ifying ifier ifiers ification ifications'],
  [4, 'al ally ality alities alize alizes alized alizing alization alise alises alised alising alisation'],
  [4, 'er ers ered ering ery eries'],
  [4, 'd de ds des ded ding der ders sion sions sive'],
  [5, 't ts ted ting ter ters sion sions'],
  [5, 'e es ed ing ity ities'],
  [5, 'ant ants ance ances antly'],
  [5, 'le ly ility ilities'],
  [5, 'is es e ed ing tic tics'],
  [5, 'ism istic istically ist ists'],
  [4, 'ic ics ical ically icity'],
  [5, 'ic ical ically ion ions'],
  // German: Datei and Dateien, Projekt and Projekte.
  [5, '_ e en em er ern es n'],
];
/** Every group with the shortest stem that it needs. */
const GROUPS: readonly (readonly [number, ReadonlySet<string>])[] = [
  ...COMMON.map(common => [4, endings(common)] as const),
  ...COMMON.flatMap(common => FAMILIES.map(family => [5, endings(`${common} ${family}`)] as const)),
  ...PAIRED.map(([shortest, group]) => [shortest, endings(group)] as const),
];
/** After an e, one letter is enough: dated and dates, given and give. */
const AFTER_E = endings('_ s d r rs st n');
/** Endings that double the consonant before them, as in "planned". */
const DOUBLING = endings('ed ing ings er ers able');

/** Take the ending of a word after a stem, without a doubled consonant. */
function ending(word: string, stem: number): string {
  const rest = word.slice(stem);
  if (rest === '') return '_';
  return rest[0] === word[stem - 1] && !/[aeiou]/u.test(rest[0]) && DOUBLING.has(rest.slice(1)) ? rest.slice(1) : rest;
}

/**
 * Recognize forms of one word. Codes with digits have no other forms.
 *
 * @param left - A word in lower case.
 * @param right - Another word in lower case.
 * @returns True when both words have a common stem and endings that belong together.
 */
export function sameWord(left: string, right: string): boolean {
  if (/\P{L}/u.test(left + right)) return false;
  let common = 0;
  while (common < left.length && left[common] === right[common]) common++;
  if (common < 4) return false;
  // The endings are those of languages with Latin letters. Elsewhere, a long common beginning has to do.
  if (/\P{Script=Latin}/u.test(left + right)) return common >= 0.6 * Math.max(left.length, right.length);
  for (let stem = common; stem >= 4; stem--) {
    const first = ending(left, stem), second = ending(right, stem);
    if (GROUPS.some(([shortest, group]) => stem >= shortest && group.has(first) && group.has(second))) return true;
    if (left[stem - 1] === 'e' && AFTER_E.has(first) && AFTER_E.has(second)) return true;
  }
  return false;
}
