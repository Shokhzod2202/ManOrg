/**
 * Decided 2026-11-30: one clear answer after every action. A large message slides in at the top
 * of the screen: green "done" or red "not saved", with what happened. Pages call toast.ok; any
 * refused change (POST, PUT, PATCH, DELETE) shows toast.error from the API layer by itself.
 */
export interface Toast {
  id: number;
  kind: 'ok' | 'error';
  title: string;
  detail?: string;
}

type Listener = (toasts: Toast[]) => void;
let items: Toast[] = [];
let next = 1;
const listeners = new Set<Listener>();
const emit = () => listeners.forEach((l) => l(items));

function show(kind: Toast['kind'], title: string, detail?: string) {
  const id = next++;
  // The same message twice in a row is shown once, fresh.
  items = [
    ...items.filter((x) => !(x.title === title && x.detail === detail)),
    { id, kind, title, detail },
  ].slice(-3);
  emit();
  // Decided 2026-12-04: "done" goes sooner (it covered the page too long); errors stay to be read.
  setTimeout(() => dismiss(id), kind === 'ok' ? 2500 : 7000);
}

export function dismiss(id: number) {
  items = items.filter((x) => x.id !== id);
  emit();
}

export function subscribe(l: Listener): () => void {
  listeners.add(l);
  l(items);
  return () => {
    listeners.delete(l);
  };
}

export const toast = {
  ok: (title: string, detail?: string) => show('ok', title, detail),
  error: (title: string, detail?: string) => show('error', title, detail),
};
