import { t } from "../../i18n.js";
import { boundaryFeedback, detentFeedback, unlockUiFeedback } from "../ui-feedback.js";
import { pressInto } from "./recap-formations.js";
import { createRecapStage, QUICK_FLOOD } from "./recap-stage.js";

/** @typedef {import("./recap-scenes.js").RecapScene} RecapScene */

/** Scenes ahead that get to load their pictures. */
const PREPARE_AHEAD = 3;
const DRAG_START_PX = 8;
/** How much of a move a finger can play before it lets go. */
const SCRUB_REACH = 0.5;
const TAKE_SHARE = 0.18;
const TAKE_SPEED = 0.35;
/** How far the page gives when there is nothing further, as a share of the finger's travel. */
const END_GIVE = 0.14;
/** Left share of the screen where a tap goes back. */
const BACK_SHARE = 0.3;
const LEAVE_MS = 200;
/** How long a scene stays once its words are in, before the page turns by itself. */
const STAY_MS = 6000;
/** A finger down longer than this was holding the story, not tapping it. */
const HOLD_MS = 350;

/**
 * A story told by paper chips on one full-screen stage. A tap turns the page, a
 * finger dragged across plays the move between two scenes at its own pace. Left
 * alone it goes on by itself up to the last scene, and waits while a finger is
 * down or the pause button is on.
 * @param {object} options
 * @param {string} options.label
 * @param {import("./recap-formations.js").Chip[]} options.chips
 * @param {RecapScene[]} options.scenes
 * @param {Element | null} [options.origin] What was tapped: the chips come out of it.
 */
export function openRecapDeck({ label, chips, scenes, origin = null }) {
  const isStill = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const dialog = document.createElement("dialog");
  dialog.className = "recap";
  dialog.setAttribute("aria-label", label);

  const canvas = document.createElement("canvas");
  canvas.className = "recap-stage";
  canvas.setAttribute("aria-hidden", "true");
  const progress = document.createElement("div");
  progress.className = "recap-progress";
  progress.setAttribute("aria-hidden", "true");
  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "recap-close";
  closeButton.setAttribute("aria-label", t("recap.close"));
  const pauseButton = document.createElement("button");
  pauseButton.type = "button";
  pauseButton.className = "recap-pause";
  dialog.append(
    canvas,
    ...scenes.map(({ element }) => element),
    progress,
    pauseButton,
    closeButton,
  );

  const stage = createRecapStage(canvas, chips, { isStill });
  const controller = new AbortController();
  const { signal } = controller;
  const prepared = new Set();
  let index = 0;
  let isLeaving = false;
  /** @type {number[]} */
  let timers = [];
  /** Fills the mark of the current scene, and turns the page when it is full. @type {Animation | null} */
  let stay = null;
  let isFingerDown = false;
  /** Paused with the button, until it is pressed again. */
  let isPaused = false;

  /** @param {RecapScene} scene */
  function direct(scene) {
    const box = scene.art.getBoundingClientRect();
    return scene.direct(chips, {
      width: dialog.clientWidth,
      height: dialog.clientHeight,
      art: { x: box.left, y: box.top, w: box.width, h: box.height },
    });
  }

  function syncMarks() {
    progress.hidden = scenes.length < 2;
    // The marks stay the same elements: one of them may be filling.
    while (progress.childElementCount < scenes.length) {
      const mark = document.createElement("i");
      mark.append(document.createElement("b"));
      progress.append(mark);
    }
    [...progress.children].forEach((mark, step) => {
      mark.classList.toggle("is-done", step < index || (step === index && !canGoOn()));
    });
  }

  function syncPauseButton() {
    // Nothing to pause where nothing turns by itself.
    pauseButton.hidden = !canGoOn();
    // The last scene has no button to resume it, and its poster has to print.
    stage.setPaused(isPaused && canGoOn());
    pauseButton.classList.toggle("is-paused", isPaused);
    pauseButton.setAttribute("aria-label", t(isPaused ? "recap.resume" : "recap.pause"));
  }

  function togglePause() {
    if (!canGoOn()) {
      return;
    }
    isPaused = !isPaused;
    detentFeedback("count");
    syncPauseButton();
    syncStay();
  }

  /** The last scene stays, and nothing turns by itself under reduced motion. */
  const canGoOn = () => !isStill && index < scenes.length - 1;

  /** The bar is the clock: what it shows cannot drift from when the page turns. */
  function beginStay() {
    const fill = progress.children[index]?.firstElementChild;
    if (!fill || !canGoOn() || isLeaving) {
      return;
    }
    stay = fill.animate([{ scale: "0 1" }, { scale: "1 1" }], {
      duration: STAY_MS,
      fill: "forwards",
    });
    stay.onfinish = () => {
      turn(1, { x: dialog.clientWidth, y: dialog.clientHeight / 2 }, { isSilent: true });
    };
    syncStay();
  }

  /** Someone is playing with the scene: it gets its whole time again. */
  function restartStay() {
    if (stay && stay.playState !== "finished") {
      stay.currentTime = 0;
    }
  }

  function syncStay() {
    if (!stay || stay.playState === "finished") {
      return;
    }
    const isRunning = !(isPaused || isFingerDown || document.hidden || isLeaving);
    if (isRunning) {
      stay.play();
    } else {
      stay.pause();
    }
    scenes[index].onRun?.(isRunning);
  }

  /** Brings in the words of the current scene in time with the move. */
  function speak(act, played = 0) {
    const scene = scenes[index];
    const duration = act.formation.duration ?? 900;
    const flood = act.flood ?? QUICK_FLOOD;
    const later = (at, run) => {
      const wait = isStill ? 0 : Math.max(0, at - played * duration);
      timers.push(window.setTimeout(run, wait));
    };
    for (const timer of timers) {
      window.clearTimeout(timer);
    }
    timers = [];
    stay?.cancel();
    stay = null;
    for (const [position, { element, onRun }] of scenes.entries()) {
      if (position !== index && !isStill) {
        onRun?.(false);
      }
      element.inert = position !== index;
      if (position !== index && "playing" in element.dataset) {
        delete element.dataset.playing;
        element.dataset.leaving = "";
        later(played * duration + LEAVE_MS, () => {
          delete element.dataset.leaving;
          element.style.removeProperty("--out");
        });
      }
    }
    later((flood.from + (flood.to - flood.from) * 0.4) * duration, () => {
      dialog.style.setProperty("--ink", scene.ink);
    });
    later(scene.textAt, () => {
      delete scene.element.dataset.leaving;
      scene.element.style.removeProperty("--out");
      scene.element.dataset.playing = isStill ? "still" : "motion";
      scene.onEnter?.();
      beginStay();
    });
    syncMarks();
    syncPauseButton();
    // A button of the scene just left may have held it, or the pause button that just hid.
    const isOnControl =
      document.activeElement === closeButton ||
      (document.activeElement === pauseButton && !pauseButton.hidden);
    if (!isOnControl) {
      dialog.focus({ preventScroll: true });
    }
    for (const ahead of scenes.slice(0, index + PREPARE_AHEAD + 1)) {
      if (!prepared.has(ahead)) {
        prepared.add(ahead);
        ahead.prepare?.(stage.whenCalm);
      }
    }
  }

  /** @param {number} step @param {{ x: number, y: number }} from @param {{ isSilent?: boolean }} [options] */
  function turn(step, from, { isSilent = false } = {}) {
    if (!scenes[index + step]) {
      boundaryFeedback();
      return;
    }
    index += step;
    if (!isSilent) {
      detentFeedback("density", step > 0);
    }
    const act = direct(scenes[index]);
    stage.move(act, from);
    speak(act);
  }

  async function close() {
    if (isLeaving) {
      return;
    }
    isLeaving = true;
    syncStay();
    dialog.classList.add("is-leaving");
    if (!isStill) {
      const rect = origin?.isConnected ? origin.getBoundingClientRect() : null;
      const isSeen = rect && rect.width > 0 && rect.bottom > 0 && rect.top < window.innerHeight;
      const x = isSeen ? rect.left + rect.width / 2 : window.innerWidth / 2;
      const y = isSeen ? rect.top + rect.height / 2 : window.innerHeight;
      const reach = Math.hypot(window.innerWidth, window.innerHeight);
      await dialog
        .animate(
          [
            { clipPath: `circle(${reach}px at ${x}px ${y}px)` },
            { clipPath: `circle(0px at ${x}px ${y}px)` },
          ],
          { duration: 380, easing: "cubic-bezier(0.5, 0, 0.1, 1)", fill: "forwards" },
        )
        .finished.catch(() => {});
    }
    dialog.close();
  }

  // ── gestures ──

  /** @type {{ x: number, y: number, at: number, id: number } | null} */
  let press = null;
  /** @type {{ step: number, act: import("./recap-stage.js").Act | null, share: number } | null} */
  let drag = null;
  /** The click a browser sends at the end of a drag. */
  let isStrayClick = false;

  dialog.addEventListener(
    "pointerdown",
    (event) => {
      if (event.isPrimary) {
        press = { x: event.clientX, y: event.clientY, at: event.timeStamp, id: event.pointerId };
        drag = null;
        isStrayClick = false;
        isFingerDown = true;
        syncStay();
        unlockUiFeedback();
      }
    },
    { signal },
  );
  dialog.addEventListener(
    "pointermove",
    (event) => {
      if (!press || event.pointerId !== press.id || scenes.length < 2) {
        return;
      }
      const travel = event.clientX - press.x;
      if (!drag) {
        if (
          Math.abs(travel) < DRAG_START_PX ||
          Math.abs(travel) < Math.abs(event.clientY - press.y)
        ) {
          return;
        }
        const step = travel < 0 ? 1 : -1;
        const next = scenes[index + step];
        drag = { step, act: next ? direct(next) : null, share: 0 };
        dialog.setPointerCapture(press.id);
        dialog.classList.add("is-dragging");
        if (drag.act) {
          // The next sheet comes in from the side the finger pulls on.
          const x = step > 0 ? dialog.clientWidth : 0;
          stage.move(drag.act, { x, y: event.clientY }, { isHeld: true });
        }
      }
      const along = Math.max(0, -travel * drag.step) / dialog.clientWidth;
      if (!drag.act) {
        dialog.style.setProperty("--give", `${travel * END_GIVE}px`);
        return;
      }
      drag.share = Math.min(SCRUB_REACH, along * 0.72);
      stage.scrub(drag.share);
      scenes[index].element.style.setProperty("--out", String(Math.min(1, drag.share * 3.4)));
    },
    { signal },
  );
  const release = (event) => {
    if (!press || event.pointerId !== press.id) {
      return;
    }
    const travel = event.clientX - press.x;
    const held = event.timeStamp - press.at;
    const speed = Math.abs(travel) / Math.max(1, held);
    press = null;
    isFingerDown = false;
    syncStay();
    if (!drag) {
      const isOnControl = event.target instanceof Element && event.target.closest("button");
      isStrayClick = held > HOLD_MS && !isOnControl;
      return;
    }
    const { step, act, share } = drag;
    drag = null;
    isStrayClick = true;
    dialog.classList.remove("is-dragging");
    dialog.style.removeProperty("--give");
    if (!act) {
      boundaryFeedback();
      return;
    }
    const isTaken =
      event.type === "pointerup" &&
      -travel * step > 0 &&
      (share > TAKE_SHARE || (speed > TAKE_SPEED && Math.abs(travel) > 24));
    // A flick plays the rest faster.
    stage.release(isTaken, 1 + Math.min(0.5, speed * 0.3));
    if (isTaken) {
      index += step;
      detentFeedback("density", step > 0);
      speak(act, share);
    } else {
      scenes[index].element.style.setProperty("--out", "0");
    }
  };
  dialog.addEventListener("pointerup", release, { signal });
  dialog.addEventListener("pointercancel", release, { signal });
  dialog.addEventListener(
    "click",
    (event) => {
      if (isStrayClick) {
        isStrayClick = false;
        event.stopPropagation();
        event.preventDefault();
        return;
      }
      if (!(event.target instanceof Element) || event.target.closest("button")) {
        return;
      }
      const { clientX: x, clientY: y } = event;
      if (scenes[index].isPlayground?.(x, y)) {
        detentFeedback("look");
        stage.poke(x, y);
        restartStay();
      } else if (scenes.length > 1) {
        turn(x < dialog.clientWidth * BACK_SHARE ? -1 : 1, { x, y });
      }
    },
    { signal, capture: true },
  );
  // Holding a finger down stops the story, it should not open a menu. The poster keeps its own.
  dialog.addEventListener(
    "contextmenu",
    (event) => {
      if (!(event.target instanceof Element && event.target.closest(".recap-paper"))) {
        event.preventDefault();
      }
    },
    { signal },
  );
  document.addEventListener("visibilitychange", syncStay, { signal });
  pauseButton.addEventListener("click", togglePause, { signal });
  closeButton.addEventListener("click", () => void close(), { signal });
  dialog.addEventListener(
    "cancel",
    (event) => {
      event.preventDefault();
      void close();
    },
    { signal },
  );
  dialog.addEventListener(
    "keydown",
    (event) => {
      // The panel manager would close the collection under the deck.
      event.stopPropagation();
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        const step = event.key === "ArrowRight" ? 1 : -1;
        turn(step, { x: step > 0 ? dialog.clientWidth : 0, y: dialog.clientHeight / 2 });
      } else if (event.key === " " && event.target === dialog) {
        event.preventDefault();
        togglePause();
      }
    },
    { signal },
  );
  window.addEventListener(
    "resize",
    () => {
      stage.resize();
      stage.move(direct(scenes[index]), { x: 0, y: 0 });
    },
    { signal },
  );
  dialog.addEventListener(
    "close",
    () => {
      controller.abort();
      stage.stop();
      timers.forEach(window.clearTimeout);
      stay?.cancel();
      for (const scene of scenes) {
        scene.dispose?.();
      }
      dialog.remove();
    },
    { signal },
  );

  document.body.append(dialog);
  dialog.showModal();
  // Off the close button, which would draw its ring. Keys still reach the deck.
  dialog.tabIndex = -1;
  dialog.focus();

  stage.resize();
  const opening = direct(scenes[0]);
  const rect = origin?.getBoundingClientRect();
  const from = rect?.width
    ? { x: rect.left, y: rect.top, w: rect.width, h: rect.height }
    : { x: window.innerWidth / 2 - 20, y: window.innerHeight, w: 40, h: 50 };
  const room = scenes[0].art.getBoundingClientRect();
  stage.set(
    pressInto(
      opening.formation,
      { x: room.left, y: room.top, w: room.width, h: room.height },
      from,
    ),
  );
  stage.move(opening, { x: from.x + from.w / 2, y: from.y + from.h / 2 });
  stage.play();
  speak(opening);

  return {
    /** Slips a late scene in, if its place is still ahead. @param {RecapScene} scene @param {number} position */
    insert(scene, position) {
      if (!dialog.open || isLeaving || position <= index) {
        scene.dispose?.();
        return false;
      }
      scenes[position].element.before(scene.element);
      scenes.splice(position, 0, scene);
      scene.element.inert = true;
      syncMarks();
      if (position <= index + PREPARE_AHEAD) {
        prepared.add(scene);
        scene.prepare?.(stage.whenCalm);
      }
      return true;
    },
  };
}
