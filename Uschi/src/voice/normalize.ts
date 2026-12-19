/** Lowercase, punctuation to spaces, single spaces - "Uschi, starte Wetter!" -> "uschi starte wetter". */
export function normalizeUtterance(text: string): string {
  return text
    .toLowerCase()
    .replace(/[-–]/g, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}
