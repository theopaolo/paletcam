/** @typedef {import("./recap-formations.js").Chip} Chip */
/** @typedef {import("./recap-formations.js").Formation} Formation */
/** @typedef {import("./recap-formations.js").Pose} Pose */

/**
 * What the stage plays behind a scene.
 * @typedef {object} Act
 * @property {Formation} formation
 * @property {string} sheet The color of the sheet, as CSS.
 * @property {{ x: number, y: number, from: number, to: number, isSquare?: boolean, charge?: number }} [flood]
 *   Where the sheet's color comes from and when, as shares of the move. By
 *   default it spreads from the finger at once. `charge` is when a drop of it
 *   begins to swell, before it bursts.
 * @property {() => boolean} [isResting] Nothing in it moves by itself any more.
 * @property {(context: CanvasRenderingContext2D, shown: number, time: number) => void} [drawUnder]
 * @property {(context: CanvasRenderingContext2D, shown: number, time: number) => void} [drawOver]
 */

/** A phone has more pixels than a flat chip needs. */
const MAX_PIXEL_RATIO = 2;
const GRAVITY = 2600;
/** Time goes on at its own pace on a slow phone: it skips frames, it does not play in slow motion. */
const LONGEST_STEP = 0.25;
/** Frames longer than this, this many times in a row, and the stage gets coarser. */
const SLOW_FRAME = 0.026;
const SLOW_FRAMES = 12;
/** A paused scene still gets to take its place, in seconds. */
const SETTLE_SECONDS = 2;
/** A new sheet covers the old one well before the chips have landed. */
export const QUICK_FLOOD = Object.freeze({ from: 0, to: 0.38 });

/** Shares of a "gather": all in one point, then a short breath before it opens. */
const GATHERED = 0.38;
const BLOOM = 0.44;

const clamp = (value) => Math.min(1, Math.max(0, value));
const mix = (from, to, share) => from + (to - from) * share;
/** Quick to leave, long to settle, no overshoot: paper sliding on a table. */
const slide = (t) => 1 - (1 - t ** 1.35) ** 4;
/** Falls, touches down at 72% and gives once. */
const drop = (t) => {
  const down = t / 0.72;
  return down < 1 ? down * down : 1 - 0.07 * (1 - ((t - 0.86) / 0.14) ** 2);
};
const pull = (t) => t ** 2.6;

/**
 * Moves the chips. A move is a share from 0 to 1 that either time or a finger
 * drives, so any move can be scrubbed, dropped half way or taken over by the
 * next one.
 * @param {HTMLCanvasElement} canvas
 * @param {Chip[]} chips
 * @param {{ isStill: boolean }} options
 */
export function createRecapStage(canvas, chips, { isStill }) {
  const context = /** @type {CanvasRenderingContext2D} */ (canvas.getContext("2d"));
  let width = 0;
  let height = 0;
  let ratio = 1;

  /** Where each chip is now. @type {Pose[]} */
  const shown = chips.map(() => ({ x: 0, y: 0, w: 0, h: 0, r: 0, o: 1 }));
  /** Where each chip was when the move began. @type {Pose[]} */
  let start = shown.map((pose) => ({ ...pose }));
  /** What a poke did to each chip: offset and speed. */
  const pokes = chips.map(() => ({ x: 0, y: 0, vx: 0, vy: 0, r: 0, vr: 0 }));
  let isPoked = false;

  /** @type {Act | null} */
  let act = null;
  /** @type {Act | null} */
  let last = null;
  let share = 1;
  /** How late each chip leaves, as a share of the move. */
  const delays = new Float32Array(chips.length);
  let isHeld = false;
  let isPaused = false;
  let direction = 1;
  let speed = 1;
  let ground = "";
  /** @type {{ color: string, x: number, y: number, from: number, to: number, isSquare?: boolean, charge?: number, share: number, isCurrent: boolean }[]} */
  let floods = [];
  let time = 0;
  /** The clock of the act being left, stopped while a finger may still bring it back. */
  let lastTime = 0;
  let frame = 0;
  let previousNow = 0;
  let finest = MAX_PIXEL_RATIO;
  let slowFrames = 0;
  /** A scene that does not move is drawn once more, then left alone. */
  let isSettled = false;
  /** @type {(() => void)[]} */
  const waiting = [];

  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    ratio = Math.min(finest, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    isSettled = false;
  }

  function setDelays() {
    const { order, stagger = 0 } = act?.formation ?? {};
    for (let index = 0; index < delays.length; index += 1) {
      delays[index] = (order?.(index) ?? 0) * stagger;
    }
  }

  /** Draws fewer pixels when the phone cannot keep up. @param {number} step */
  function watchPace(step) {
    slowFrames = step > SLOW_FRAME ? slowFrames + 1 : 0;
    if (slowFrames >= SLOW_FRAMES && ratio > 1) {
      finest = Math.max(1, ratio * 0.65);
      slowFrames = 0;
      resize();
    }
  }

  /** @param {number} index @param {number} at 0 to 1 @param {Pose} out */
  function place(index, at, out) {
    const { formation } = /** @type {Act} */ (act);
    const to = formation.pose(index, time);
    if (at >= 1) {
      Object.assign(out, to);
      return 0;
    }
    const from = start[index];
    const { seed } = chips[index];
    if (formation.path === "gather" && formation.center) {
      const { x, y } = formation.center;
      if (at < GATHERED) {
        // Sucked in on a spiral, faster and faster.
        const near = pull(at / GATHERED);
        const angle = Math.atan2(from.y - y, from.x - x) + near * 1.9;
        const reach = Math.hypot(from.x - x, from.y - y) * (1 - near);
        out.x = x + Math.cos(angle) * reach;
        out.y = y + Math.sin(angle) * reach;
        out.w = mix(from.w, 5, near);
        out.h = mix(from.h, 5, near);
        out.r = from.r + near * 3;
        out.o = from.o;
        return 0;
      }
      // A beat with everything in one point, then the bloom.
      const open = slide(clamp((at - BLOOM) / (1 - BLOOM)));
      const angle = Math.atan2(to.y - y, to.x - x) - (1 - open) * 1.4;
      const reach = Math.hypot(to.x - x, to.y - y) * open;
      out.x = x + Math.cos(angle) * reach;
      out.y = y + Math.sin(angle) * reach;
      out.w = to.w * open;
      out.h = to.h * open;
      out.r = to.r - (1 - open) * 1.4;
      out.o = to.o;
      return 0;
    }

    const ease = slide(at);
    if (formation.path === "drop") {
      out.x = mix(from.x, to.x, slide(clamp(at / 0.8)));
      out.y = mix(from.y, to.y, drop(at));
    } else {
      out.x = mix(from.x, to.x, ease);
      // Up and over rather than through the others, each a little differently.
      out.y = mix(from.y, to.y, ease) - Math.sin(ease * Math.PI) * (18 + seed * 46);
    }
    out.w = mix(from.w, to.w, ease);
    out.h = mix(from.h, to.h, ease);
    out.r = mix(from.r, to.r, ease);
    out.o = mix(from.o, to.o, ease);
    return (formation.turns ?? 0) * Math.PI * ease;
  }

  function fall(step) {
    isPoked = false;
    for (const poke of pokes) {
      if (!poke.y && !poke.vy && !poke.x) {
        continue;
      }
      poke.vy += GRAVITY * step;
      poke.x += poke.vx * step;
      poke.y += poke.vy * step;
      poke.r += poke.vr * step;
      if (poke.y >= 0 && poke.vy > 0) {
        poke.y = 0;
        poke.vy = poke.vy > 260 ? -poke.vy * 0.24 : 0;
      }
      if (poke.y === 0) {
        // Down again: it slides back into its place in the formation.
        const back = Math.exp(-step * 11);
        poke.vx = 0;
        poke.vr = 0;
        poke.x *= back;
        poke.r *= back;
        if (Math.abs(poke.x) < 0.2) {
          poke.x = 0;
          poke.r = 0;
        }
      }
      isPoked = true;
    }
  }

  function drawFlood(flood) {
    const at = clamp((flood.share - flood.from) / (flood.to - flood.from));
    const charge =
      flood.charge === undefined
        ? 0
        : slide(clamp((flood.share - flood.charge) / (flood.from - flood.charge)));
    if (at <= 0 && charge <= 0) {
      return;
    }
    const reach = Math.hypot(
      Math.max(flood.x, width - flood.x),
      Math.max(flood.y, height - flood.y),
    );
    context.fillStyle = flood.color;
    context.setTransform(ratio, 0, 0, ratio, flood.x * ratio, flood.y * ratio);
    const size = Math.max(charge * 17, reach * at ** 1.3 * 1.02);
    if (flood.isSquare) {
      context.rotate(Math.PI * (1 - slide(at)));
      const side = size * 1.45;
      context.fillRect(-side, -side, side * 2, side * 2);
      return;
    }
    context.beginPath();
    context.arc(0, 0, size, 0, Math.PI * 2);
    context.fill();
  }

  function draw() {
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.globalAlpha = 1;
    if (ground) {
      context.fillStyle = ground;
      context.fillRect(0, 0, width, height);
    } else {
      context.clearRect(0, 0, width, height);
    }
    floods.forEach(drawFlood);

    const paint = (layer) => {
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      if (last && share < 0.4) {
        last[layer]?.(context, 1 - share / 0.4, lastTime);
      }
      act?.[layer]?.(context, share, time);
      context.globalAlpha = 1;
    };
    paint("drawUnder");

    if (act) {
      const { formation } = act;
      const span = 1 - (formation.stagger ?? 0);
      chips.forEach((chip, index) => {
        const pose = shown[index];
        const turn = place(index, share >= 1 ? 1 : clamp((share - delays[index]) / span), pose);
        const facing = Math.cos(turn);
        const w = pose.w * Math.abs(facing);
        if (w < 0.3 || pose.o <= 0) {
          return;
        }
        const poke = pokes[index];
        const angle = pose.r + poke.r;
        const cos = Math.cos(angle) * ratio;
        const sin = Math.sin(angle) * ratio;
        context.setTransform(
          cos,
          sin,
          -sin,
          cos,
          (pose.x + poke.x) * ratio,
          (pose.y + poke.y) * ratio,
        );
        context.globalAlpha = pose.o;
        context.fillStyle = facing < 0 ? chip.back : chip.css;
        context.fillRect(-w / 2, -pose.h / 2, w, pose.h);
      });
      context.globalAlpha = 1;
    }
    paint("drawOver");
  }

  function tick(now) {
    const step = Math.min(LONGEST_STEP, (now - previousNow) / 1000);
    previousNow = now;
    const isFrozen = isPaused && time > SETTLE_SECONDS;
    const isMoving =
      share < 1 ||
      isHeld ||
      isPoked ||
      floods.length > 0 ||
      !(isFrozen || (act?.isResting?.() ?? false));
    if (isMoving) {
      watchPace(step);
    }
    if (act) {
      if (!isHeld && (share < 1 || direction < 0)) {
        share += ((step * 1000) / (act.formation.duration ?? 900)) * speed * direction;
        if (direction < 0 && share <= 0) {
          bringBack();
        } else if (share >= 1) {
          share = 1;
          last = null;
        }
      }
      if (!isHeld && !(isFrozen && share >= 1)) {
        time += step;
      }
      for (const flood of floods) {
        // One that was overtaken by a new move finishes on its own.
        flood.share = flood.isCurrent ? share : flood.share + step * 2.4;
      }
      while (direction > 0 && !isHeld && floods.length > 0 && floods[0].share >= floods[0].to) {
        ground = /** @type {any} */ (floods.shift()).color;
      }
      if (isPoked) {
        fall(Math.min(0.04, step));
      }
    }
    if (isMoving || !isSettled) {
      draw();
      isSettled = !isMoving;
    }
    if (share >= 1 && !isHeld) {
      for (const resolve of waiting.splice(0)) {
        resolve();
      }
    }
    frame = window.requestAnimationFrame(tick);
  }

  /** The move was let go of before it took: the act it left stands again. */
  function bringBack() {
    floods = floods.filter((flood) => !flood.isCurrent);
    act = last;
    last = null;
    setDelays();
    time = lastTime;
    share = 1;
    direction = 1;
    speed = 1;
  }

  return {
    resize,
    /** Stops what turns or breathes in a scene. Moves between scenes still play. @param {boolean} value */
    setPaused(value) {
      isPaused = value;
    },
    /**
     * Begins a move to the next act, from wherever the chips are.
     * @param {Act} next
     * @param {{ x: number, y: number }} from Where the finger is.
     * @param {{ isHeld?: boolean }} [options] Held, it waits for `scrub`.
     */
    move(next, from, { isHeld: held = false } = {}) {
      start = shown.map((pose, index) => ({
        ...pose,
        x: pose.x + pokes[index].x,
        y: pose.y + pokes[index].y,
        r: pose.r + pokes[index].r,
      }));
      for (const poke of pokes) {
        Object.assign(poke, { x: 0, y: 0, vx: 0, vy: 0, r: 0, vr: 0 });
      }
      for (const flood of floods) {
        flood.isCurrent = false;
      }
      last = act;
      lastTime = time;
      act = next;
      time = 0;
      setDelays();
      share = isStill ? 1 : 0;
      direction = 1;
      speed = 1;
      isHeld = held && !isStill;
      floods.push({
        color: next.sheet,
        ...(next.flood ?? { ...from, ...QUICK_FLOOD }),
        share,
        isCurrent: true,
      });
    },
    /** @param {number} value 0 to 1 */
    scrub(value) {
      if (isHeld) {
        share = clamp(value);
      }
    },
    /** Lets go of a held move. @param {boolean} isTaken @param {number} [boost] */
    release(isTaken, boost = 1) {
      if (!isHeld) {
        return;
      }
      isHeld = false;
      direction = isTaken ? 1 : -1;
      speed = isTaken ? boost : 2.6;
    },
    /** Puts the chips somewhere without a move. @param {Formation} formation */
    set(formation) {
      chips.forEach((_, index) => {
        Object.assign(shown[index], formation.pose(index, 0));
      });
    },
    /** Knocks the chips up and away from a finger. */
    poke(x, y) {
      if (isStill || share < 1) {
        return;
      }
      shown.forEach((pose, index) => {
        const dx = pose.x - x;
        const near = 1 - Math.hypot(dx, pose.y - y) / 190;
        if (near <= 0) {
          return;
        }
        const poke = pokes[index];
        poke.vy = -(260 + near * 1050 + chips[index].seed * 260);
        poke.vx = (dx / 190) * 420 + (chips[index].seed - 0.5) * 160;
        poke.vr = (chips[index].seed - 0.5) * 16;
        // Off the ground, or it would land before it leaves.
        poke.y = -0.01;
      });
      isPoked = true;
    },
    /** Resolves when nothing moves, for work that would drop frames. */
    whenCalm: () =>
      share >= 1 && !isHeld
        ? Promise.resolve()
        : new Promise((/** @type {(value?: any) => void} */ resolve) => waiting.push(resolve)),
    play() {
      previousNow = performance.now();
      frame = window.requestAnimationFrame(tick);
    },
    stop() {
      window.cancelAnimationFrame(frame);
      for (const resolve of waiting.splice(0)) {
        resolve();
      }
    },
  };
}
