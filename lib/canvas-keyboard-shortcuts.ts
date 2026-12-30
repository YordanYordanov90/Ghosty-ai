export function isEditableTarget(target: EventTarget | null): boolean {
  if (target == null || typeof HTMLElement === "undefined") return false;
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;

  const tag = target.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return true;

  return Boolean(target.closest('[contenteditable="true"]'));
}

export type CanvasKeyboardAction =
  | "zoom-in"
  | "zoom-out"
  | "undo"
  | "redo"
  | null;

/** Maps a keydown event to a canvas action when focus is not in an editable field. */
export function resolveCanvasKeyboardAction(e: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  defaultPrevented: boolean;
  target: EventTarget | null;
}): CanvasKeyboardAction {
  if (e.defaultPrevented) return null;
  if (isEditableTarget(e.target)) return null;

  const isMeta = e.metaKey || e.ctrlKey;

  if (e.key === "+" || e.key === "=") return "zoom-in";
  if (e.key === "-") return "zoom-out";

  if (!isMeta) return null;

  const key = e.key.toLowerCase();
  if (key === "z" && !e.shiftKey) return "undo";
  if (key === "z" && e.shiftKey) return "redo";
  if (key === "y") return "redo";

  return null;
}