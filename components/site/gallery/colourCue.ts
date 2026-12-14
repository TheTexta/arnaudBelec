let segmenter: Intl.Segmenter | undefined;

// Each clipped slot carries a two-character strip. Its previous face is
// decorative, so copying or reading the cue gives only the new destination.
export function colourCue(label: HTMLElement, text: string) {
  if (!label.hidden && label.textContent === text) return;
  const previous = label.hidden ? [] : Array.from(label.querySelectorAll<HTMLElement>(".cue-line > span"));
  label.hidden = false;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || !Intl.Segmenter) {
    label.textContent = text;
    return;
  }
  const line = document.createElement("span");
  line.className = "cue-line";
  segmenter ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
  const letters = Array.from(segmenter.segment(text), ({ segment }) => segment);
  const widths = previous.map((slot) => slot.getBoundingClientRect().width);
  const slots: HTMLSpanElement[] = [];
  for (let i = 0; i < Math.max(letters.length, previous.length); i++) {
    const slot = document.createElement("span");
    const glyph = document.createElement("i");
    glyph.textContent = letters[i] ?? "";
    const old = previous[i]?.textContent ?? "";
    if (previous.length && old !== glyph.textContent) {
      glyph.dataset.letter = old;
      slot.style.setProperty("--lift", Math.random() < 0.5 ? "-100%" : "100%");
      slot.style.setProperty("--lag", `${Math.round(Math.random() * 90)}ms`);
    }
    slot.append(glyph);
    line.append(slot);
    slots.push(slot);
  }
  label.replaceChildren(line);
  if (!previous.length) return;
  const next = slots.map((slot) => slot.getBoundingClientRect().width);
  slots.forEach((slot, i) => {
    const width = widths[i] ?? 0;
    if (width === next[i]) return;
    slot.animate({ width: [`${width}px`, `${next[i]}px`] }, {
      duration: 315, delay: parseFloat(slot.style.getPropertyValue("--lag")) || 0,
      easing: "cubic-bezier(.35,.04,.16,1)", fill: "backwards",
    });
  });
}
