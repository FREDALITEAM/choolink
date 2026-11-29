/**
 * Automatic capitalisation of text that people type, applied on the server so every way into the system (forms, imports, API)
 * stores the same result. All formatters are idempotent: formatting an already formatted value changes nothing.
 *
 *   blockCaps   GH-ACCRA-01                          (block letters, for codes)
 *   personName  emmanuel kojo asare -> Emmanuel Kojo Asare   (first, last and other names, guardian names)
 *   title       head of department -> Head of Department      (job titles, destinations, role, fee and service names)
 *   label       house four -> House Four                       (class, house, programme, year group, address and town names)
 *   sentence    the student is sick -> The student is sick    (reasons, descriptions, notes, comments: first letter only)
 *
 * Careful rules: a word that already has a capital in it is left alone when it is mixed ("McDonald", "iPhone") or, for titles and
 * labels, when it is all capitals ("ICT", "SHS", "GHS"). Person names written in ALL CAPITALS or all lower case are fixed
 * ("ASARE" -> "Asare") because that is almost always how they are typed by mistake.
 */
export type TextFormat = "blockCaps" | "personName" | "title" | "label" | "sentence";

const SMALL_WORDS = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "in", "nor", "of", "on", "or", "the", "to", "vs", "via", "with"]);
const ROMAN_SUFFIX = /^(?:II|III|IV|VI|VII|VIII|IX)$/;

const upperFirst = (s: string) => (s === "" ? s : s.charAt(0).toLocaleUpperCase() + s.slice(1));
const isAllLower = (s: string) => s === s.toLocaleLowerCase();
const isAllUpper = (s: string) => s === s.toLocaleUpperCase();
const hasLetter = (s: string) => /\p{L}/u.test(s);

/** Splits a word into letter runs and the separators between them, keeping everything. */
const splitKeep = (s: string, sep: RegExp) => s.split(sep);

function personWord(word: string): string {
  // Separators inside a name: hyphen, apostrophe, full stop (D'Souza, Mary-Ann, J.K.).
  return splitKeep(word, /([-'’.])/).map((seg) => {
    if (seg === "" || !hasLetter(seg)) return seg;
    if (ROMAN_SUFFIX.test(seg)) return seg;
    if (isAllLower(seg) || isAllUpper(seg)) return upperFirst(seg.toLocaleLowerCase());
    return seg; // mixed case such as McDonald: left as typed
  }).join("");
}

function personName(s: string): string {
  return s.split(" ").map(personWord).join(" ");
}

/** Capitalises one word of a title or label. `small` keeps little words such as "of" in lower case. */
function titleWord(word: string, small: boolean): string {
  const m = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u.exec(word);
  if (!m || m[2] === "") return word;
  const [, lead, core, tail] = m;
  if (!hasLetter(core)) return word;
  if (!isAllLower(core)) return word; // already has a capital (ICT, SHS, McDonald, iPhone): leave as typed
  if (/^(?:\p{L}\.)+\p{L}?$/u.test(core)) return lead + core.toLocaleUpperCase() + tail; // abbreviations such as p.o. -> P.O.
  if (small && SMALL_WORDS.has(core)) return word;
  // Hyphens and slashes start a new part (Head-Teacher, Teaching/Learning); an apostrophe does not (Parent's).
  const parts = core.split(/([-/])/).map((p) => (p === "-" || p === "/" ? p : upperFirst(p)));
  return lead + parts.join("") + tail;
}

function title(s: string, small: boolean): string {
  const words = s.split(" ");
  const last = words.length - 1;
  return words.map((w, i) => titleWord(w, small && i !== 0 && i !== last)).join(" ");
}

function sentence(s: string): string {
  // Capitalise the first letter, but only when the text starts with a letter (not "2 days off", not "12 noon").
  const m = /^([^\p{L}\p{N}]*)(\p{L})/u.exec(s);
  if (!m) return s;
  const idx = m[1].length;
  const ch = s.charAt(idx);
  const up = ch.toLocaleUpperCase();
  return up === ch ? s : s.slice(0, idx) + up + s.slice(idx + 1);
}

/** Formats a value. The input should already be trimmed (and, for everything except "sentence", have its spaces collapsed). */
export function formatText(s: string, format: TextFormat): string {
  if (s === "") return s;
  switch (format) {
    case "blockCaps": return s.toLocaleUpperCase();
    case "personName": return personName(s);
    case "title": return title(s, true);
    case "label": return title(s, false);
    case "sentence": return sentence(s);
  }
}
