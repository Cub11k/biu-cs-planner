/**
 * Test-only: the course numbers and Academic Years that a line breaks inside, in what is drawn under
 * `within`. Asked at every width `box` is given, since where a line breaks is the width's and the font's.
 */
export function brokenAcross(within: HTMLElement, box: HTMLElement, widths: { from: number; to: number }): string[] {
  const broken = new Set<string>();
  let asked = 0;
  const was = box.style.width;
  for (let width = widths.from; width <= widths.to; width += 2) {
    box.style.width = `${width}px`;
    const texts = document.createTreeWalker(within, NodeFilter.SHOW_TEXT);
    for (let text = texts.nextNode(); text !== null; text = texts.nextNode()) {
      for (const found of (text.nodeValue ?? "").matchAll(/\d+-\d+/g)) {
        const range = document.createRange();
        range.setStart(text, found.index);
        range.setEnd(text, found.index + found[0].length);
        const tops = new Set([...range.getClientRects()].map(({ top }) => Math.round(top)));
        asked += tops.size > 0 ? 1 : 0;
        if (tops.size > 1) broken.add(`${found[0]} at ${width}`);
      }
    }
  }
  box.style.width = was;
  if (asked === 0) throw new Error("no course number and no Academic Year is drawn here");
  return [...broken];
}
