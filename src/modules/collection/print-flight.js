/**
 * Moves a catch around the app as one physical print: from its place in a
 * gallery to the viewer, back again, onto the undo slip and off it.
 */

/**
 * A place a print can be: its center and size on screen, how it leans, and how
 * much of it shows (a mosaic tile cuts the photo out of its polaroid).
 * @typedef {object} PrintSpot
 * @property {number} x
 * @property {number} y
 * @property {number} width
 * @property {number} height
 * @property {string} [rotate]
 * @property {[number, number, number, number]} [cut] Hidden share of each side, clockwise from the top, in %.
 * @property {HTMLElement} [element] What stands there, hidden while the print is away.
 * @property {HTMLImageElement | null} [image] The polaroid shown there.
 */

const LIFT_MS = 480;
const RETURN_MS = 380;
const PICK_UP_MS = 130;
const TOSS_MS = 360;
/** A thrown print melts into the one on the slip, which has no note or ribbon. */
const MELT_MS = 110;
const EASE_LIFT = "cubic-bezier(0.22, 1.1, 0.36, 1)";
const EASE_RETURN = "cubic-bezier(0.4, 0, 0.2, 1)";

export function canFlyPrints() {
  return !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/** @param {DOMRect} rect @returns {PrintSpot} */
export function toSpot(rect) {
  return {
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2,
    width: rect.width,
    height: rect.height,
  };
}

/** Whether the middle of the element is on screen and not scrolled out of its gallery. */
function isInView(element) {
  const rect = element.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const frame = element.closest(".collection-panel-body")?.getBoundingClientRect();
  return (
    rect.width > 0 &&
    x > 0 &&
    x < window.innerWidth &&
    y > (frame?.top ?? 0) &&
    y < (frame?.bottom ?? window.innerHeight)
  );
}

/** How far a slip that is still sliding in stands from where it will stop. */
function getSlipTravel(element) {
  const slip = element.closest(".toast");
  return slip ? new DOMMatrixReadOnly(getComputedStyle(slip).transform).m42 : 0;
}

/**
 * Reads where a print lies: a gallery card, a calendar day, the undo slip's
 * thumbnail or the last-catch thumbnail.
 * @param {HTMLElement | null | undefined} element
 * @returns {PrintSpot | null}
 */
export function findPrintSpot(element) {
  if (!element?.isConnected || !isInView(element)) {
    return null;
  }

  const image = /** @type {HTMLImageElement | null} */ (
    element instanceof HTMLImageElement ? element : element.querySelector(".palette-card-image")
  );
  const loadedImage = image?.naturalWidth && !image.hidden ? image : null;
  // These lean, so their bounding box is wider than they are.
  const leaning = /** @type {HTMLElement | null} */ (
    element.matches(".toast-print, .output-img")
      ? element
      : element.querySelector(".calendar-print")
  );
  if (leaning) {
    const spot = toSpot(leaning.getBoundingClientRect());
    return {
      ...spot,
      y: spot.y - getSlipTravel(leaning),
      width: leaning.offsetWidth,
      height: leaning.offsetHeight,
      rotate: getComputedStyle(leaning.closest(".toast-pile") ?? leaning).rotate,
      element: leaning,
      image: leaning.matches(".output-img") ? null : loadedImage,
    };
  }
  if (!loadedImage) {
    return null;
  }

  const whole = loadedImage.getBoundingClientRect();
  const shown = (
    loadedImage.closest(".palette-swatch-media") ?? loadedImage
  ).getBoundingClientRect();
  const share = (hidden, total) => Math.max(0, (hidden / total) * 100);
  return {
    ...toSpot(whole),
    cut: [
      share(shown.top - whole.top, whole.height),
      share(whole.right - shown.right, whole.width),
      share(whole.bottom - shown.bottom, whole.height),
      share(shown.left - whole.left, whole.width),
    ],
    element:
      /** @type {HTMLElement | null} */ (
        loadedImage.closest(".palette-swatch-media, .palette-card-trigger")
      ) ?? loadedImage,
    image: loadedImage,
  };
}

/** The box a polaroid fills inside a frame, whole and centered. */
export function fitPrint(frame, ratio) {
  const width = Math.min(frame.width, frame.height / ratio);
  return new DOMRect(
    frame.left + (frame.width - width) / 2,
    frame.top + (frame.height - width * ratio) / 2,
    width,
    width * ratio,
  );
}

/**
 * A loose print above everything, at rest in `box`.
 * @param {Node[]} content
 * @param {DOMRect} box
 * @param {import("./print-hold.js").PrintPose} [pose] How the fingers left it, when it does not start at rest.
 */
export function createLoosePrint(content, box, pose = { x: 0, y: 0, scale: 1, angle: 0 }) {
  const print = document.createElement("div");
  print.className = "loose-print";
  print.setAttribute("aria-hidden", "true");
  Object.assign(print.style, {
    left: `${box.left}px`,
    top: `${box.top}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
  });
  const cutout = document.createElement("div");
  cutout.className = "loose-print-cutout";
  cutout.append(...content);
  print.appendChild(cutout);
  document.body.appendChild(print);
  const home = toSpot(box);
  /** @type {PrintSpot} */
  const start = {
    x: home.x + pose.x,
    y: home.y + pose.y,
    width: home.width * pose.scale,
    height: home.height * pose.scale,
    rotate: `${pose.angle}deg`,
  };

  const toFrame = (spot) => ({
    translate: `${spot.x - home.x}px ${spot.y - home.y}px`,
    scale: `${spot.width / home.width} ${spot.height / home.height}`,
    rotate: spot.rotate && spot.rotate !== "none" ? spot.rotate : "0deg",
  });
  // The negative margin keeps what overhangs the print, like its ribbon.
  const toCut = (spot) => ({
    clipPath: `inset(${(spot.cut ?? [0, 0, 0, 0]).map((side) => `${side || -10}%`).join(" ")})`,
  });
  const isCut = (spot) => Boolean(spot.cut?.some((side) => side > 1));
  const settle = (animations) =>
    Promise.allSettled(animations.map((animation) => animation.finished));

  /**
   * @param {PrintSpot} from @param {PrintSpot} to
   * @param {KeyframeAnimationOptions} timing
   */
  const fly = async (from, to, timing) => {
    const options = /** @type {KeyframeAnimationOptions} */ ({ fill: "both", ...timing });
    const animations = [print.animate([toFrame(from), toFrame(to)], options)];
    // Cutting repaints the print at every frame, so only a tile's photo pays for it.
    if (isCut(from) || isCut(to)) {
      print.classList.add("is-cutout");
      animations.push(cutout.animate([toCut(from), toCut(to)], options));
    }
    await settle(animations);
  };
  const held = {
    ...home,
    y: home.y - 10,
    width: home.width * 0.95,
    height: home.height * 0.95,
    rotate: "-3deg",
  };

  return {
    element: print,
    remove: () => print.remove(),
    /** From where it lies up to the viewer. @param {PrintSpot} from */
    liftFrom: (from) => fly(from, home, { duration: LIFT_MS, easing: EASE_LIFT }),
    /** Down to its place in a gallery. @param {PrintSpot} to */
    returnTo: (to) => fly(start, to, { duration: RETURN_MS, easing: EASE_RETURN }),
    /** The hand taking it, played while the app works out where it goes. */
    pickUp: () => void fly(start, held, { duration: PICK_UP_MS, easing: "ease-out" }),
    /** Thrown from the hand onto the slip, or off the screen. @param {PrintSpot | null} to */
    async toss(to) {
      cutout.animate(
        [{ transform: "none" }, { transform: "rotate(-9deg)", offset: 0.4 }, { transform: "none" }],
        { duration: TOSS_MS, easing: "ease-in-out" },
      );
      await fly(held, to ?? { ...home, y: window.innerHeight + home.height, rotate: "-28deg" }, {
        duration: TOSS_MS,
        easing: "cubic-bezier(0.45, 0.05, 0.25, 1)",
      });
    },
    /** Gives way to what now stands in its place. */
    async melt() {
      await settle([
        print.animate([{ opacity: 1 }, { opacity: 0 }], { duration: MELT_MS, fill: "forwards" }),
      ]);
      print.remove();
    },
  };
}

/** The slip gives a little under the print that lands on it. @param {PrintSpot | null} spot */
export function pressSlip(spot) {
  spot?.element
    ?.closest(".toast")
    ?.animate([{ translate: "0 0" }, { translate: "0 4px" }, { translate: "0 0" }], {
      duration: 200,
      easing: "ease-out",
    });
}

/**
 * Hides what stands at a spot while its print is in the air. By opacity, so it
 * can still take the focus back from the viewer.
 * @param {PrintSpot | null} spot
 * @returns {() => void} puts it back
 */
export function vacate(spot) {
  const element = spot?.element;
  if (!element) {
    return () => {};
  }
  element.style.opacity = "0";
  return () => element.style.removeProperty("opacity");
}
