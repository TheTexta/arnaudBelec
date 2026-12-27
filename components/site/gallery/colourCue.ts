let segmenter: Intl.Segmenter | undefined;

type Slot = { slot: HTMLSpanElement; glyph: HTMLElement; next: string };

function createCue(label: HTMLElement, animateEntry: boolean) {
  const line = document.createElement("span");
  line.className = "cue-line";
  line.setAttribute("aria-hidden", "true");
  const readable = document.createElement("span");
  readable.className = "sr-only";
  label.replaceChildren(readable, line);
  // Changes in the length of the colour must not renumber the title.
  const groups = Array.from({ length: 3 }, () => {
    const part = document.createElement("span");
    line.append(part);
    return { part, slots: [] as Slot[] };
  });
  let initial = !animateEntry;
  let scheduled = false;

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      if (label.isConnected && !label.hidden && line.parentNode === label) render();
    });
  }

  function target({ part, slots }: typeof groups[number], letters: string[]) {
    while (slots.length < letters.length) {
      const slot = document.createElement("span");
      const glyph = document.createElement("i");
      slot.append(glyph);
      part.append(slot);
      slots.push({ slot, glyph, next: "" });
    }
    slots.forEach((item, i) => { item.next = letters[i] ?? ""; });
  }

  function render() {
    // A moving slot owns both its faces until it lands. Read the latest
    // destination only for free slots, batching width reads around the writes.
    const changes = groups.flatMap(({ slots }) => slots.filter(({ glyph, next }) =>
      glyph.dataset.letter === undefined && glyph.textContent !== next,
    ));
    const before = changes.map(({ slot }) => initial ? 0 : slot.getBoundingClientRect().width);
    for (const { glyph, next } of changes) {
      if (!initial) glyph.dataset.letter = glyph.textContent ?? "";
      glyph.textContent = next;
    }
    if (initial) {
      initial = false;
      return;
    }
    const widths = changes.map(({ slot }) => slot.getBoundingClientRect().width);
    changes.forEach((item, index) => {
      const { slot, glyph } = item;
      const timing = {
        duration: 315, delay: Math.round(Math.random() * 90),
        easing: "cubic-bezier(.35,.04,.16,1)", fill: "backwards" as const,
      };
      const lift = Math.random() < .5 ? "-100%" : "100%";
      glyph.style.setProperty("--lift", lift);
      if (before[index] !== widths[index]) slot.animate({ width: [`${before[index]}px`, `${widths[index]}px`] }, timing);
      const push = glyph.animate({ transform: [`translateY(${lift})`, "translateY(0)"] }, timing);
      push.onfinish = () => {
        delete glyph.dataset.letter;
        if (glyph.textContent !== item.next) schedule();
      };
    });
  }

  return (text: string, title: string, colour?: string) => {
    if (readable.textContent === text) return;
    readable.textContent = text;
    segmenter ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
    target(groups[0], colour ? Array.from(segmenter.segment(colour), ({ segment }) => segment) : []);
    target(groups[1], colour ? [" → "] : []);
    target(groups[2], Array.from(segmenter.segment(title), ({ segment }) => segment));
    if (initial) render();
    else schedule();
  };
}

const cues = new WeakMap<HTMLElement, ReturnType<typeof createCue>>();

// The button keeps the hint's accessible name and hit area. Its visible
// characters share the same slots as the sampled title in both directions.
export function showHint(label: HTMLElement, hint: string) {
  if (!hint) {
    label.hidden = true;
    return;
  }
  label.setAttribute("aria-hidden", "true");
  // A dismissed hint returns from blank on the next photograph. A fresh
  // surface (first paint or dialog portal) already has the button text.
  updateCue(label, hint, undefined, label.hidden && cues.has(label));
}

export function colourCue(label: HTMLElement, title: string, colour?: string) {
  label.removeAttribute("aria-hidden");
  updateCue(label, title, colour);
}

function updateCue(label: HTMLElement, title: string, colour?: string, animateEntry = false) {
  const text = colour ? `${colour} → ${title}` : title;
  const hidden = label.hidden;
  label.hidden = false;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || !Intl.Segmenter) {
    cues.delete(label);
    if (label.textContent !== text) label.textContent = text;
    return;
  }
  let update = cues.get(label);
  if (hidden || !update) {
    update = createCue(label, animateEntry);
    cues.set(label, update);
  }
  update(text, title, colour);
}
