import { t } from "../../i18n.js";
import { boundaryFeedback, detentFeedback, unlockUiFeedback } from "../ui-feedback.js";

/**
 * One sheet of the deck. The stylesheet plays its entrance from
 * `data-playing`, "motion" or "still", there only while the sheet lies on top.
 * @typedef {object} RecapSheet
 * @property {HTMLElement} element
 * @property {() => void} [prepare] Called once, a few sheets ahead.
 * @property {() => void} [onEnter]
 * @property {() => void} [dispose]
 */

/** Sheets ahead that get to load their pictures. */
const PREPARE_AHEAD = 3;
const DRAG_START_PX = 8;
const TOSS_SHARE = 0.25;
const TOSS_SPEED = 0.4;
/** How far the deck gives at its ends, as a share of the finger's travel. */
const END_GIVE = 0.2;
/** Left share of the screen where a tap goes back. */
const BACK_SHARE = 0.3;
const SETTLE_MS = 460;
const GROW = { duration: 520, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };
/** @type {KeyframeAnimationOptions} */
const SHRINK = { duration: 340, easing: "cubic-bezier(0.5, 0, 0.15, 1)", fill: "forwards" };

const canMove = () => !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The deck cut down to the rectangle it grows from, or a slit at the foot of the screen. */
function cutTo(rect) {
  const { innerWidth: width, innerHeight: height } = window;
  return rect?.width
    ? `inset(${rect.top}px ${width - rect.right}px ${height - rect.bottom}px ${rect.left}px round 2px)`
    : `inset(${height}px 0px 0px 0px round 2px)`;
}

/**
 * A deck of full-screen sheets of paper, grown out of what was tapped. The top
 * one follows the finger and is tossed to the left; a drag the other way brings
 * the last one back.
 * @param {object} options
 * @param {string} options.label
 * @param {RecapSheet[]} options.sheets
 * @param {Element | null} [options.origin]
 */
export function openRecapDeck({ label, sheets, origin = null }) {
  const dialog = document.createElement("dialog");
  dialog.className = "recap";
  dialog.setAttribute("aria-label", label);

  const progress = document.createElement("div");
  progress.className = "recap-progress";
  progress.setAttribute("aria-hidden", "true");

  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "recap-close";
  closeButton.setAttribute("aria-label", t("recap.close"));

  dialog.append(progress, closeButton);
  const controller = new AbortController();
  const { signal } = controller;
  const prepared = new Set();
  let index = 0;
  let isLeaving = false;
  let settleTimer = 0;

  const setToss = (sheet, toss) => sheet?.element.style.setProperty("--toss", String(toss));

  function lay() {
    progress.hidden = sheets.length < 2;
    progress.replaceChildren(
      ...sheets.map((_, step) => {
        const mark = document.createElement("i");
        mark.classList.toggle("is-done", step <= index);
        return mark;
      }),
    );
    sheets.forEach((sheet, position) => {
      const { element } = sheet;
      if (!element.isConnected) {
        dialog.append(element);
      }
      element.style.zIndex = String(sheets.length - position);
      element.hidden = Math.abs(position - index) > 1;
      element.inert = position !== index;
      element.style.setProperty("--under", position > index ? "1" : "0");
      setToss(sheet, position < index ? 1 : 0);
      if (position <= index + PREPARE_AHEAD && !prepared.has(sheet)) {
        prepared.add(sheet);
        sheet.prepare?.();
      }
    });
    const current = sheets[index].element;
    // The close button and the marks take the ink of the sheet under them.
    dialog.style.cssText = current.style.cssText;
    dialog.style.removeProperty("z-index");
  }

  function play() {
    const current = sheets[index];
    current.element.dataset.playing = canMove() ? "motion" : "still";
    current.onEnter?.();
    window.clearTimeout(settleTimer);
    // The one leaving keeps its last frame until it is out of sight.
    settleTimer = window.setTimeout(() => {
      for (const sheet of sheets) {
        if (sheet !== sheets[index]) {
          delete sheet.element.dataset.playing;
        }
      }
    }, SETTLE_MS);
  }

  /** @param {number} step */
  function move(step) {
    const next = index + step;
    if (next < 0 || next >= sheets.length) {
      boundaryFeedback();
      lay();
      return;
    }
    index = next;
    detentFeedback("density", step > 0);
    lay();
    play();
  }

  async function close() {
    if (isLeaving) {
      return;
    }
    isLeaving = true;
    dialog.classList.add("is-leaving");
    if (canMove()) {
      const rect = origin?.isConnected ? origin.getBoundingClientRect() : null;
      const target = rect && rect.bottom > 0 && rect.top < window.innerHeight ? rect : null;
      await dialog
        .animate(
          [
            { clipPath: cutTo(new DOMRect(0, 0, innerWidth, innerHeight)) },
            { clipPath: cutTo(target) },
          ],
          SHRINK,
        )
        .finished.catch(() => {});
    }
    dialog.close();
  }

  // ── gestures ──

  /** @type {{ x: number, y: number, at: number, id: number } | null} */
  let press = null;
  let isDragging = false;
  /** The click a browser sends at the end of a drag. */
  let isStrayClick = false;
  let travel = 0;

  dialog.addEventListener(
    "pointerdown",
    (event) => {
      if (event.isPrimary) {
        press = { x: event.clientX, y: event.clientY, at: event.timeStamp, id: event.pointerId };
        isDragging = false;
        isStrayClick = false;
        travel = 0;
        unlockUiFeedback();
      }
    },
    { signal },
  );
  dialog.addEventListener(
    "pointermove",
    (event) => {
      if (!press || event.pointerId !== press.id || sheets.length < 2) {
        return;
      }
      travel = event.clientX - press.x;
      if (!isDragging) {
        if (
          Math.abs(travel) < DRAG_START_PX ||
          Math.abs(travel) < Math.abs(event.clientY - press.y)
        ) {
          return;
        }
        isDragging = true;
        dialog.setPointerCapture(press.id);
        dialog.classList.add("is-dragging");
      }
      const share = travel / dialog.clientWidth;
      const current = sheets[index];
      const previous = sheets[index - 1];
      const next = sheets[index + 1];
      if (share < 0) {
        const toss = next ? -share : -share * END_GIVE;
        setToss(previous, 1);
        setToss(current, toss);
        next?.element.style.setProperty("--under", String(1 - Math.min(1, toss)));
      } else {
        setToss(current, previous ? 0 : -share * END_GIVE);
        setToss(previous, 1 - share);
      }
    },
    { signal },
  );
  const release = (event) => {
    if (!press || event.pointerId !== press.id) {
      return;
    }
    const speed = Math.abs(travel) / Math.max(1, event.timeStamp - press.at);
    press = null;
    if (!isDragging) {
      return;
    }
    isDragging = false;
    isStrayClick = true;
    dialog.classList.remove("is-dragging");
    const isToss =
      event.type === "pointerup" &&
      (Math.abs(travel) > dialog.clientWidth * TOSS_SHARE || speed > TOSS_SPEED);
    if (isToss) {
      move(travel < 0 ? 1 : -1);
    } else {
      lay();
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
      if (event.target instanceof Element && !event.target.closest("button") && sheets.length > 1) {
        move(event.clientX < dialog.clientWidth * BACK_SHARE ? -1 : 1);
      }
    },
    { signal, capture: true },
  );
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
        move(event.key === "ArrowRight" ? 1 : -1);
      }
    },
    { signal },
  );
  dialog.addEventListener(
    "close",
    () => {
      controller.abort();
      window.clearTimeout(settleTimer);
      for (const sheet of sheets) {
        sheet.dispose?.();
      }
      dialog.remove();
    },
    { signal },
  );

  document.body.append(dialog);
  lay();
  dialog.showModal();
  // Off the close button, which would draw its ring. Keys still reach the deck.
  dialog.tabIndex = -1;
  dialog.focus();
  if (canMove()) {
    dialog.animate(
      [
        { clipPath: cutTo(origin?.getBoundingClientRect()) },
        { clipPath: cutTo(new DOMRect(0, 0, innerWidth, innerHeight)) },
      ],
      GROW,
    );
  }
  play();

  return {
    /** Slips a late sheet in, if its place is still ahead. @param {RecapSheet} sheet @param {number} position */
    insert(sheet, position) {
      if (!dialog.open || isLeaving || position <= index) {
        sheet.dispose?.();
        return false;
      }
      sheets.splice(position, 0, sheet);
      lay();
      return true;
    },
  };
}
