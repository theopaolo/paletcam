import { t } from "../../i18n.js";
import { toRgbCss } from "../color-format.js";
import { boundaryFeedback, detentFeedback, unlockUiFeedback } from "../ui-feedback.js";
import { applyNotePaper, formatNoteDate } from "./note-paper.js";

const byId = (id) => document.getElementById(id);
const dialog = /** @type {HTMLDialogElement | null} */ (byId("catchNoteDialog"));
const paper = /** @type {HTMLFormElement | null} */ (byId("catchNotePaper"));
const input = /** @type {HTMLTextAreaElement | null} */ (byId("catchNoteInput"));
const print = /** @type {HTMLImageElement | null} */ (byId("catchNotePrint"));
const dateLabel = byId("catchNoteDate");
const timeLabel = byId("catchNoteTime");
const inkBar = byId("catchNoteInk");

/**
 * A damped spring as a `linear()` easing: overshoots once, then rests.
 * @param {number} damping 1 stops dead, lower values swing further past the end.
 */
function createSpringEasing(damping) {
  const steps = 32;
  // The envelope e^(-damping * w * t) is down to 0.5% at t = 1.
  const w = Math.log(200) / damping;
  const swing = w * Math.sqrt(1 - damping ** 2);
  const points = Array.from({ length: steps + 1 }, (_, step) => {
    const t = step / steps;
    const rest =
      Math.exp(-damping * w * t) *
      (Math.cos(swing * t) + ((damping * w) / swing) * Math.sin(swing * t));
    return step === steps ? 1 : Number((1 - rest).toFixed(4));
  });
  return `linear(${points.join(", ")})`;
}

const LIFT = { duration: 560, easing: createSpringEasing(0.72) };
/** Holds its last frame until the dialog has closed. @type {KeyframeAnimationOptions} */
const LAND = { duration: 360, easing: "cubic-bezier(0.5, 0, 0.15, 1)", fill: "forwards" };

/**
 * Moves the sheet between the slip on the card and its place mid-screen. The
 * whole sheet travels while its paper unfolds from the height of the slip.
 * @param {HTMLElement | null} slip
 * @param {"lift" | "land"} direction
 * @returns {Promise<(() => void) | undefined>} lets go of the last frame
 */
async function travel(slip, direction) {
  if (!dialog || !paper || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return;
  }
  const from = slip?.isConnected ? slip.getBoundingClientRect() : null;
  if (!from?.width) {
    return;
  }

  const to = dialog.getBoundingClientRect();
  const x = from.left + from.width / 2 - (to.left + to.width / 2);
  const y = from.top + from.height / 2 - (to.top + to.height / 2);
  const fold = Math.max(0, (to.height - from.height) / 2);
  const onCard = {
    sheet: { transform: `translate(${x}px, ${y}px) scale(${from.width / to.width})` },
    paper: { clipPath: `inset(${fold}px 0 round 2px)` },
  };
  const inHand = { sheet: { transform: "none" }, paper: { clipPath: "inset(0 0 round 0.75rem)" } };
  const [start, end] = direction === "lift" ? [onCard, inHand] : [inHand, onCard];
  const timing = direction === "lift" ? LIFT : LAND;
  const animations = [
    dialog.animate([start.sheet, end.sheet], timing),
    paper.animate([start.paper, end.paper], timing),
  ];
  await Promise.allSettled(animations.map((animation) => animation.finished));
  return () => {
    for (const animation of animations) {
      animation.cancel();
    }
  };
}

/** Keeps the sheet in the middle of what the phone keyboard leaves visible. */
function centerSheet() {
  const viewport = window.visualViewport;
  if (viewport) {
    dialog?.style.setProperty("--sheet-room", `${viewport.height}px`);
    dialog?.style.setProperty("--sheet-center", `${viewport.offsetTop + viewport.height / 2}px`);
  }
}

/** @param {Palette} palette @param {string} photoSource */
function dressSheet(palette, photoSource) {
  if (!dialog || !input || !print || !inkBar) {
    return;
  }
  applyNotePaper(dialog, palette);
  dialog.classList.toggle("has-print", Boolean(photoSource));
  print.hidden = !photoSource;
  if (photoSource) {
    print.src = photoSource;
  }
  if (dateLabel) {
    dateLabel.textContent = formatNoteDate(palette.timestamp);
  }
  if (timeLabel) {
    timeLabel.textContent = formatNoteDate(palette.timestamp, {
      weekday: "long",
      hour: "numeric",
      minute: "2-digit",
    });
  }
  const stops = palette.colors.map(
    (color, index) =>
      `${toRgbCss(color)} ${(index / palette.colors.length) * 100}% ${((index + 1) / palette.colors.length) * 100}%`,
  );
  inkBar.style.setProperty("--ink-colors", `linear-gradient(to right, ${stops.join(", ")})`);
}

/**
 * Lifts the slip off the back of a catch to write on it. There is no cancel:
 * every way out saves, and so does leaving the app, which phones may kill in
 * the background. A failed save keeps the sheet open with the text still in it.
 * @param {object} options
 * @param {Palette} options.palette
 * @param {string} options.photoSource The catch as the viewer shows it, or "".
 * @param {() => HTMLElement | null} options.getSlip Where the sheet comes from and goes back to.
 * @param {(text: string) => Promise<boolean>} options.onSave
 * @param {() => void} options.onClosed
 */
export function openNoteEditor({ palette, photoSource, getSlip, onSave, onClosed }) {
  if (!dialog || !input || !inkBar || dialog.open) {
    return false;
  }

  const controller = new AbortController();
  const { signal } = controller;
  let savedText = palette.note ?? "";
  let isLeaving = false;

  const save = async () => {
    const text = input.value;
    if (text === savedText) {
      return true;
    }
    dialog.classList.remove("is-refused");
    if (!(await onSave(text))) {
      // Said on the sheet: a toast would sit under the backdrop.
      dialog.classList.add("is-refused");
      if (timeLabel) {
        timeLabel.textContent = t("collection.note.failed");
      }
      return false;
    }
    savedText = text;
    return true;
  };

  const syncInk = () => {
    inkBar.style.setProperty("--written", String(input.value.length / input.maxLength));
    dialog.classList.toggle("is-changed", input.value !== (palette.note ?? ""));
  };

  const leave = async () => {
    if (isLeaving) {
      return;
    }
    isLeaving = true;
    const hasChanged = input.value !== savedText;
    if (!(await save())) {
      isLeaving = false;
      boundaryFeedback();
      return;
    }
    if (hasChanged) {
      detentFeedback("density", true);
    }
    input.blur();
    dialog.classList.add("is-leaving");
    const release = await travel(getSlip(), "land");
    dialog.close();
    release?.();
  };

  dialog.addEventListener(
    "close",
    async () => {
      // A second Android back press closes the dialog without asking first.
      if (!isLeaving && !(await save())) {
        dialog.showModal();
        return;
      }
      controller.abort();
      // Focus is back on the card, and after typing it would draw its ring.
      /** @type {HTMLElement | null} */ (document.activeElement)?.blur();
      dialog.classList.remove("is-leaving", "is-changed", "is-refused");
      onClosed();
    },
    { signal },
  );
  dialog.addEventListener(
    "cancel",
    (event) => {
      event.preventDefault();
      void leave();
    },
    { signal },
  );
  paper?.addEventListener(
    "submit",
    (event) => {
      event.preventDefault();
      void leave();
    },
    { signal },
  );
  // Everything visible is a child, so a click on the dialog itself landed on
  // the backdrop.
  dialog.addEventListener("click", (event) => event.target === dialog && void leave(), { signal });
  dialog.addEventListener(
    "keydown",
    (event) => {
      // The panel manager closes the viewer on Escape, the sheet goes first.
      event.stopPropagation();
      // A note is one paragraph: Enter, "done" on the phone keyboard, ends it.
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        void leave();
      }
    },
    { signal },
  );
  input.addEventListener(
    "input",
    () => {
      syncInk();
      if (input.value.length >= input.maxLength) {
        boundaryFeedback();
      }
    },
    { signal },
  );
  document.addEventListener("visibilitychange", () => document.hidden && void save(), { signal });
  window.visualViewport?.addEventListener("resize", centerSheet, { signal });
  window.visualViewport?.addEventListener("scroll", centerSheet, { signal });

  unlockUiFeedback();
  dressSheet(palette, photoSource);
  input.value = savedText;
  syncInk();
  centerSheet();
  dialog.showModal();
  // Inside the tap, or iOS keeps its keyboard down.
  input.focus({ preventScroll: true });
  input.setSelectionRange(savedText.length, savedText.length);
  void travel(getSlip(), "lift");
  return true;
}
