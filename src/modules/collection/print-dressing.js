/**
 * What the app lays over a polaroid's picture without touching the picture
 * itself: the user's note in place of the brand line, and the ribbon of a
 * favourite, which the stylesheet draws from the `is-favorite` class around it.
 * Exports keep the plain picture.
 * @param {string | null | undefined} note
 */
export function createPrintDressing(note) {
  const dressing = document.createElement("span");
  dressing.className = "print-dressing";
  dressing.setAttribute("aria-hidden", "true");
  setPrintNote(dressing, note);
  return dressing;
}

/** @param {Element | null | undefined} dressing @param {string | null | undefined} note */
export function setPrintNote(dressing, note) {
  if (!dressing) {
    return;
  }
  dressing.textContent = "";
  if (note) {
    const caption = document.createElement("span");
    caption.className = "print-caption";
    const text = document.createElement("span");
    text.textContent = note;
    caption.appendChild(text);
    dressing.appendChild(caption);
  }
}

/**
 * Old captures can be taller than today's polaroid: the dressing takes the
 * proportions of the picture once they are known.
 * @param {HTMLElement} host @param {HTMLImageElement} image
 */
export function fitPrintDressing(host, image) {
  if (image.naturalWidth) {
    host.style.setProperty("--print-ratio", String(image.naturalHeight / image.naturalWidth));
  }
}
