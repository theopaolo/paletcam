const dialog = /** @type {HTMLDialogElement | null} */ (document.getElementById("catchNoteDialog"));
const input = /** @type {HTMLTextAreaElement | null} */ (document.getElementById("catchNoteInput"));

/**
 * Opens the sheet a note is written on. There is no cancel: every way out
 * saves, and so does leaving the app, which phones may kill in the background.
 * A failed save brings the sheet back with the text still in it.
 * @param {string} note
 * @param {(text: string) => Promise<boolean>} onSave
 */
export function openNoteEditor(note, onSave) {
  if (!dialog || !input || dialog.open) {
    return;
  }

  const controller = new AbortController();
  const { signal } = controller;
  let savedText = note;
  const save = async () => {
    const text = input.value;
    if (text === savedText) {
      return true;
    }
    if (!(await onSave(text))) {
      return false;
    }
    savedText = text;
    return true;
  };

  dialog.addEventListener(
    "close",
    async () => {
      // Focus is back on the card, and after typing it would draw its ring.
      /** @type {HTMLElement | null} */ (document.activeElement)?.blur();
      if (await save()) {
        controller.abort();
      } else {
        dialog.showModal();
      }
    },
    { signal },
  );
  // The sheet's own box is covered by its form, so a click on the dialog
  // itself landed on the backdrop.
  dialog.addEventListener("click", (event) => event.target === dialog && dialog.close(), {
    signal,
  });
  dialog.addEventListener(
    "keydown",
    (event) => {
      // The panel manager closes the viewer on Escape, the sheet goes first.
      event.stopPropagation();
      // A note is one paragraph: Enter, "done" on the phone keyboard, ends it.
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        dialog.close();
      }
    },
    { signal },
  );
  document.addEventListener("visibilitychange", () => document.hidden && void save(), { signal });

  input.value = note;
  dialog.showModal();
}
