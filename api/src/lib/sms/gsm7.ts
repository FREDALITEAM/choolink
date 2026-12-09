/** GSM 03.38 basic set. Anything else makes the whole SMS UCS-2 (70 characters per segment instead of 160). */
const BASIC = "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const EXTENDED = "^{}\\[~]|€"; // each takes 2 septets

export const isGsm7 = (s: string): boolean => [...s].every((c) => BASIC.includes(c) || EXTENDED.includes(c));
/** Septets used (extended characters count twice, a line break counts once). */
export const gsm7Length = (s: string): number => [...s].reduce((n, c) => n + (EXTENDED.includes(c) ? 2 : 1), 0);

/** Makes free text safe for a single GSM-7 segment: common lookalikes are mapped, accents folded, everything else dropped. */
export function toGsm7(s: string): string {
  const map: Record<string, string> = { "’": "'", "‘": "'", "“": '"', "”": '"', "–": "-", "—": "-", "…": "...", " ": " ", "\t": " " };
  let out = "";
  for (const raw of s) {
    for (const c of map[raw] ?? raw) {
      if (c !== "\n" && c !== "\r" && BASIC.includes(c) && !EXTENDED.includes(c)) { out += c; continue; }
      const folded = c.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      if (folded && [...folded].every((x) => x !== "\n" && x !== "\r" && BASIC.includes(x))) out += folded; // emoji and other scripts are dropped
    }
  }
  return out.replace(/\s+/g, " ").trim();
}

/** Cuts `s` so it uses at most `max` septets. */
export function fitGsm7(s: string, max: number): string {
  let out = "";
  for (const c of s) { if (gsm7Length(out + c) > max) break; out += c; }
  return out.trim();
}
