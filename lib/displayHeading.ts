/**
 * UI-006. Korean writes in 어절 -- space-delimited chunks of a stem plus its
 * particles -- and the default `word-break: normal` treats every Hangul
 * syllable as its own break opportunity. On a display heading that produces
 * breaks *inside* a chunk ("선택하\n세요"), which reads to a Korean speaker the
 * way "Choo\nse" reads in English.
 *
 * `keep-all` restores the 어절 as the atomic unit. `break-word` stays alongside
 * it as the escape hatch the spec intends: a chunk that cannot fit on a line of
 * its own -- a long URL, a pasted identifier, a 200%-zoomed 320px viewport --
 * still breaks rather than overflowing its container.
 *
 * This class began as the only place `keep-all` applied. Scout kept observing
 * "활용합니 / 다." in body copy on cards and notices, so `app/globals.css` now
 * carries `:where(:lang(ko)) { word-break: keep-all; overflow-wrap: break-word }`
 * for all Korean text (owner decision, 2026-12-02). This class stays for
 * headings that need `break-keep` explicitly in a subtree whose `lang` differs.
 *
 * The earlier global rule, `:where(:lang(ko), :lang(zh)) { word-break: keep-all }`,
 * was tried twice and reverted twice. The current rule differs in the two ways
 * that mattered; the reasons are kept here rather than in the pull requests:
 *
 *   * Chinese does not put spaces between words. `keep-all` only permits breaks
 *     at spaces, so a Chinese sentence becomes one unbreakable token and
 *     overflows -- the `/pricing` heading measured 367px in a 320px viewport.
 *     The first attempt hid this behind `overflow-wrap: anywhere`, which then
 *     split Korean words at 200% zoom, because `anywhere` (unlike
 *     `break-word`) also applies while min-content width is computed. Each half
 *     of that pair covers for the other's damage.
 *   * Body copy was once left on the default to avoid ragged lines. A ragged
 *     right edge costs less than a word split in two, which is what operators
 *     kept reporting.
 *
 * So the global rule is ko only and uses `break-word`; do not add `zh` to it
 * and do not swap in `anywhere`. `tests/typographyPolicy.test.mjs` pins both.
 */
export function displayHeadingClass(lang: string): string {
  // `break-word` is not Korean-specific: it is the overflow escape hatch for
  // every language. UI-005 found the English comparison heading pushing
  // `/pricing` sideways at 320px with 200% zoom, where a 30px word is wider
  // than the whole column -- without it the browser has no legal break point
  // and overflows the page instead.
  return lang === "ko" ? "break-keep break-words" : "break-words";
}
