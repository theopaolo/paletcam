import { fitPrint } from "./print-flight.js";

/**
 * Holds a catch between the fingers in the viewer: two of them bring it closer
 * and turn it, one moves it around once it is close, a tap puts it back.
 */

/**
 * Where a held print is, from its place at rest in the middle of the frame.
 * @typedef {{ x: number, y: number, scale: number, angle: number }} PrintPose
 * @typedef {{ x: number, y: number }} Point
 * @typedef {{ width: number, height: number }} Size
 * @typedef {{ slide: HTMLElement, holder: HTMLElement, image: HTMLImageElement, loadState: string, isFlipped: boolean }} HeldSlide
 */

const MIN_SCALE = 0.6;
const MAX_SCALE = 6;
/** Let go below this, the print goes back to its place. */
const PUT_DOWN_SCALE = 1.15;
/** A pinch always turns a little: this close to a quarter turn, the print squares up. */
const SQUARE_UP_DEGREES = 10;
/** How far a print thrown aside glides on, as time at the speed it left the finger. */
const GLIDE_MS = 160;
/** A finger that rested this long before leaving did not throw anything. */
const THROW_TIMEOUT_MS = 60;
const TAP_SLOP_PX = 8;
const VERSO_RATIO = 1.22;

/** @type {Readonly<PrintPose>} */
const REST = Object.freeze({ x: 0, y: 0, scale: 1, angle: 0 });

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** @param {Point} point @param {number} degrees @param {number} [scale] @returns {Point} */
function turn({ x, y }, degrees, scale = 1) {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians) * scale;
  const sin = Math.sin(radians) * scale;
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}

/** @param {Point[]} fingers One or two. */
function getGrip([a, b = a]) {
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    spread: Math.hypot(b.x - a.x, b.y - a.y) || 1,
    angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
  };
}

/**
 * Keeps the point of the print under the fingers there as they move.
 * @param {PrintPose} pose @param {Point[]} from @param {Point[]} to
 * @returns {PrintPose}
 */
export function followFingers(pose, from, to) {
  const before = getGrip(from);
  const after = getGrip(to);
  const scale = clamp((pose.scale * after.spread) / before.spread, MIN_SCALE, MAX_SCALE);
  // The short way round when the angle passes from 180 to -180.
  const degrees = ((after.angle - before.angle + 540) % 360) - 180;
  const arm = turn({ x: pose.x - before.x, y: pose.y - before.y }, degrees, scale / pose.scale);
  return { x: after.x + arm.x, y: after.y + arm.y, scale, angle: pose.angle + degrees };
}

/**
 * Where a print comes to rest once let go: back in its place when it is barely
 * bigger, otherwise squared up and never past its own edge.
 * @param {PrintPose} pose @param {Size} print @param {Size} frame
 * @returns {PrintPose}
 */
export function settlePose(pose, print, frame) {
  if (pose.scale < PUT_DOWN_SCALE) {
    return { ...REST, angle: Math.round(pose.angle / 360) * 360 };
  }
  const square = Math.round(pose.angle / 90) * 90;
  const angle = Math.abs(square - pose.angle) <= SQUARE_UP_DEGREES ? square : pose.angle;
  // Turned around the middle of the frame, so what is looked at stays there.
  const { x, y } = turn(pose, angle - pose.angle);
  const radians = (angle * Math.PI) / 180;
  const cos = Math.abs(Math.cos(radians)) * pose.scale;
  const sin = Math.abs(Math.sin(radians)) * pose.scale;
  const reachX = Math.max(0, (print.width * cos + print.height * sin - frame.width) / 2);
  const reachY = Math.max(0, (print.width * sin + print.height * cos - frame.height) / 2);
  return {
    x: clamp(x, -reachX, reachX),
    y: clamp(y, -reachY, reachY),
    scale: pose.scale,
    angle,
  };
}

/** Reads the pose as it shows, even halfway through its way back. @returns {PrintPose} */
function readPose(holder) {
  const { translate, scale, rotate } = getComputedStyle(holder);
  const [x, y] = translate.split(" ").map(Number.parseFloat);
  return {
    x: x || 0,
    y: y || 0,
    scale: Number.parseFloat(scale) || 1,
    angle: Number.parseFloat(rotate) || 0,
  };
}

/** @param {HTMLElement} holder @param {PrintPose} pose */
function applyPose(holder, { x, y, scale, angle }) {
  Object.assign(holder.style, {
    translate: `${x}px ${y}px`,
    scale: String(scale),
    rotate: `${angle}deg`,
  });
}

/**
 * @param {object} options
 * @param {HTMLElement} options.track
 * @param {() => HeldSlide | null} options.getActiveSlide
 * @param {() => void} options.alignTrack Squares the active slide in the frame, when the first finger had begun a swipe.
 * @param {AbortSignal} options.signal
 */
export function bindPrintHold({ track, getActiveSlide, alignTrack, signal }) {
  /** @type {HeldSlide | null} the slide whose print is away from its place */
  let held = null;
  /** @type {PrintPose} */
  let pose = REST;
  /** @type {Point[] | null} */
  let fingers = null;
  let middle = { x: 0, y: 0 };
  let start = { x: 0, y: 0 };
  let speed = { x: 0, y: 0 };
  let movedAt = 0;
  let isTap = false;

  /** @param {TouchEvent} event */
  const readFingers = (event) =>
    Array.from(event.touches)
      .slice(0, 2)
      .map((touch) => ({ x: touch.clientX - middle.x, y: touch.clientY - middle.y }));

  /** @param {Event} event */
  const claim = (event) => {
    if (event.cancelable) {
      event.preventDefault();
    }
  };

  function release() {
    const releasedPose = held ? readPose(held.holder) : REST;
    if (held) {
      held.holder.classList.remove("is-held");
      held.holder.removeAttribute("style");
      track.classList.remove("is-zoomed");
    }
    held = null;
    fingers = null;
    return releasedPose;
  }

  /** @param {PrintPose} nextPose */
  function rest(nextPose) {
    if (!held) {
      return;
    }
    held.holder.classList.remove("is-held");
    applyPose(held.holder, nextPose);
    if (nextPose.scale === 1) {
      track.classList.remove("is-zoomed");
      held = null;
    }
  }

  /** @param {TouchEvent} event */
  function handleStart(event) {
    if (!held) {
      const slide = event.touches.length === 2 ? getActiveSlide() : null;
      if (!slide || (slide.loadState !== "loaded" && !slide.isFlipped)) {
        return;
      }
      held = slide;
      // Taking the scroll away also ends a swipe the first finger had begun.
      track.classList.add("is-zoomed");
      alignTrack();
    }
    if (event.touches.length > 1) {
      claim(event);
    }
    if (!fingers) {
      const box = held.slide.getBoundingClientRect();
      middle = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      pose = readPose(held.holder);
      held.holder.classList.add("is-held");
      applyPose(held.holder, pose);
    }
    fingers = readFingers(event);
    isTap = fingers.length === 1;
    start = fingers[0];
    speed = { x: 0, y: 0 };
  }

  /** @param {TouchEvent} event */
  function handleMove(event) {
    if (!held || !fingers) {
      return;
    }
    claim(event);
    const nextFingers = readFingers(event);
    const nextPose = followFingers(pose, fingers, nextFingers);
    const elapsed = Math.max(1, event.timeStamp - movedAt);
    speed = { x: (nextPose.x - pose.x) / elapsed, y: (nextPose.y - pose.y) / elapsed };
    movedAt = event.timeStamp;
    pose = nextPose;
    fingers = nextFingers;
    isTap &&= Math.hypot(fingers[0].x - start.x, fingers[0].y - start.y) < TAP_SLOP_PX;
    applyPose(held.holder, pose);
  }

  /** @param {TouchEvent} event */
  function handleEnd(event) {
    if (!held || !fingers) {
      return;
    }
    // No click follows: it would turn the print over.
    claim(event);
    if (event.touches.length > 0) {
      fingers = readFingers(event);
      speed = { x: 0, y: 0 };
      return;
    }
    fingers = null;
    const { holder, image, isFlipped } = held;
    const frame = new DOMRect(0, 0, holder.offsetWidth, holder.offsetHeight);
    const ratio = isFlipped ? VERSO_RATIO : image.naturalHeight / image.naturalWidth;
    const glide = event.timeStamp - movedAt < THROW_TIMEOUT_MS ? GLIDE_MS : 0;
    const thrown = { ...pose, x: pose.x + speed.x * glide, y: pose.y + speed.y * glide };
    rest(settlePose(isTap ? { ...pose, scale: 1 } : thrown, fitPrint(frame, ratio), frame));
  }

  // Touch events, not pointer events, so the moves can be kept from scrolling.
  const options = { passive: false, signal };
  track.addEventListener("touchstart", handleStart, options);
  track.addEventListener("touchmove", handleMove, options);
  track.addEventListener("touchend", handleEnd, options);
  track.addEventListener("touchcancel", handleEnd, options);
  // iOS Safari zooms the page on its own gesture events unless they are cancelled.
  track.addEventListener("gesturestart", claim, options);

  return {
    /** The slide whose print is held or zoomed. */
    getHeld: () => held,
    /** Drops the print in its place at once, and tells where it was. */
    release,
  };
}
