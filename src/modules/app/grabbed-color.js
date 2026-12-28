/**
 * The show of a color grabbed on the frame. The pin is already set when it
 * starts, so skipping it (reduced motion) loses nothing. Curves and timings
 * are in palette-locks.css.
 */

function toCss({ r, g, b }) {
  return `rgb(${r} ${g} ${b})`;
}

/** Adds a class that starts an animation, from its beginning if it was running. */
function restart(element, className) {
  element.classList.remove(className);
  void element.offsetWidth;
  element.classList.add(className);
}

/**
 * Sends a chip of the color from the tapped point to the number of its stripe.
 * @param {{
 *   frame: HTMLElement | null,
 *   hint: Element | null | undefined,
 *   point: { x: number, y: number },
 *   color: RgbColor,
 *   replaced: RgbColor,
 * }} options `frame` covers the preview, `replaced` is the stripe's old color
 */
export function playGrabbedColor({ frame, hint, point, color, replaced }) {
  if (
    !frame ||
    !(hint instanceof HTMLElement) ||
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  ) {
    return;
  }

  const from = frame.getBoundingClientRect();
  const to = hint.firstElementChild?.getBoundingClientRect();
  if (!to || from.width <= 0) {
    return;
  }
  const startX = from.left + point.x * from.width;
  const startY = from.top + point.y * from.height;

  const chip = document.createElement("div");
  chip.className = "grabbed-chip";
  chip.setAttribute("aria-hidden", "true");
  for (const [name, value] of Object.entries({
    "--grab-color": toCss(color),
    "--from-x": `${startX}px`,
    "--from-y": `${startY}px`,
    "--travel-x": `${to.left + to.width / 2 - startX}px`,
    "--travel-y": `${to.top + to.height / 2 - startY}px`,
  })) {
    chip.style.setProperty(name, value);
  }

  hint.style.setProperty("--grab-replaced", toCss(replaced));
  restart(hint, "is-landing");
  document.body.append(chip);

  // allSettled: a cancelled animation (app sent to the background) rejects.
  void Promise.allSettled(chip.getAnimations().map((animation) => animation.finished)).then(() =>
    chip.remove(),
  );
  // The flood is the last to end. Children bubble their own animationend.
  hint.onanimationend = (event) => {
    if (event.animationName === "grab-flood") {
      hint.classList.remove("is-landing");
    }
  };
}

/** No stripe left to take the color: the locks say so. @param {HTMLElement | null} overlay */
export function shakeLocks(overlay) {
  if (!overlay) {
    return;
  }
  restart(overlay, "is-full");
  overlay.onanimationend = (event) => {
    if (event.animationName === "locks-shake") {
      overlay.classList.remove("is-full");
    }
  };
}
