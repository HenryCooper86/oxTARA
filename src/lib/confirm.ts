// In-app confirmation service. Replaces `window.confirm` for destructive
// actions: `confirmAction(...)` resolves true (confirmed) or false (cancelled,
// Escape, backdrop, or no dialog host mounted). The dialog itself is rendered
// once by `ConfirmHost` (components/ui/confirm-dialog.tsx), mounted next to
// ToastHost in App.tsx.
//
// A plain module-level queue rather than store state on purpose: the lib
// layer (project-exchange) needs to ask too, and a pending confirmation holds
// a promise resolver, which has no business in serialisable app state.
// Requests made while one is showing queue behind it, in order.

export interface ConfirmOptions {
  /** Short dialog title, e.g. "Delete control?". */
  title: string;
  /** Body text. A blank line ("\n\n") starts a new paragraph. */
  message: string;
  /** Names the action on the confirm button: "Delete control", "Move to Trash". */
  confirmLabel: string;
  cancelLabel?: string;
  /** "danger" styles the confirm button as destructive. Default "danger": every current caller is destructive. */
  tone?: "danger" | "default";
}

export interface ConfirmRequest extends ConfirmOptions {
  id: number;
}

interface Pending { request: ConfirmRequest; resolve: (confirmed: boolean) => void }

let nextId = 1;
let hosts = 0;
let queue: Pending[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  // No host mounted (e.g. a bare unit test): nothing could ever answer, so
  // decline rather than hang -- destructive actions must never proceed unasked.
  if (hosts === 0) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    queue = [...queue, { request: { ...options, id: nextId++ }, resolve }];
    emit();
  });
}

/** The request currently on screen, or undefined. Referentially stable between changes. */
export function currentConfirmRequest(): ConfirmRequest | undefined {
  return queue[0]?.request;
}

export function settleConfirm(id: number, confirmed: boolean): void {
  const pending = queue.find((entry) => entry.request.id === id);
  if (!pending) return;
  queue = queue.filter((entry) => entry !== pending);
  pending.resolve(confirmed);
  emit();
}

export function subscribeConfirm(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Called by ConfirmHost while mounted. When the last host goes away, anything pending is declined. */
export function registerConfirmHost(): () => void {
  hosts++;
  return () => {
    hosts--;
    if (hosts > 0) return;
    const abandoned = queue;
    queue = [];
    for (const entry of abandoned) entry.resolve(false);
    emit();
  };
}
