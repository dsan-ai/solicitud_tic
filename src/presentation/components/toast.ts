import { html, render } from 'lit-html';

export type ToastType = 'ok' | 'err' | 'info';

interface ToastItem {
  readonly id: number;
  readonly message: string;
  readonly type: ToastType;
}

let nextToastId = 1;
let activeToasts: ToastItem[] = [];

function renderToasts(): void {
  const region = document.getElementById('toast-region');
  if (!region) return;
  render(
    html`${activeToasts.map(
      (t) => html`<div class="toast toast-${t.type}">${t.message}</div>`
    )}`,
    region
  );
}

export function showToast(message: string, type: ToastType = 'ok'): void {
  const id = nextToastId++;
  activeToasts = [...activeToasts, { id, message, type }];
  renderToasts();
  setTimeout(() => {
    activeToasts = activeToasts.filter((t) => t.id !== id);
    renderToasts();
  }, 4200);
}
