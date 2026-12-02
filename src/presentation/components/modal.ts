import { html, render, type TemplateResult } from 'lit-html';

let activeDialog: HTMLDialogElement | null = null;
let lastFocusedElement: HTMLElement | null = null;

function cleanupDialog(): void {
  if (activeDialog) {
    activeDialog.remove();
    activeDialog = null;
  }
  if (lastFocusedElement && typeof lastFocusedElement.focus === 'function') {
    lastFocusedElement.focus();
  }
  lastFocusedElement = null;
}

export function closeModal(): void {
  if (activeDialog && activeDialog.open) {
    activeDialog.close();
  } else {
    cleanupDialog();
  }
}

function buildModalContent(
  title: string,
  bodyTemplate: TemplateResult,
  footerTemplate?: TemplateResult
): TemplateResult {
  return html`
    <div class="modal-header">
      <h2 id="modal-dialog-title">${title}</h2>
      <button
        type="button"
        class="btn btn-ghost btn-sm"
        aria-label="Cerrar ventana"
        @click=${() => closeModal()}
      >
        Cerrar
      </button>
    </div>
    <div class="modal-body">${bodyTemplate}</div>
    ${footerTemplate ? html`<div class="modal-footer">${footerTemplate}</div>` : ''}
  `;
}

export function openModal(
  title: string,
  bodyTemplate: TemplateResult,
  footerTemplate?: TemplateResult
): void {
  closeModal();
  lastFocusedElement =
    document.activeElement instanceof HTMLElement ? document.activeElement : null;

  const dialog = document.createElement('dialog');
  dialog.className = 'modal-dialog';
  dialog.setAttribute('aria-labelledby', 'modal-dialog-title');
  dialog.addEventListener('close', () => cleanupDialog());

  render(buildModalContent(title, bodyTemplate, footerTemplate), dialog);
  document.body.appendChild(dialog);
  activeDialog = dialog;
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  }
}

export function updateModal(
  title: string,
  bodyTemplate: TemplateResult,
  footerTemplate?: TemplateResult
): void {
  if (!activeDialog) {
    openModal(title, bodyTemplate, footerTemplate);
    return;
  }
  render(buildModalContent(title, bodyTemplate, footerTemplate), activeDialog);
}

export function openConfirmModal(options: {
  readonly title: string;
  readonly message: string;
  readonly confirmLabel?: string;
  readonly danger?: boolean;
  readonly onConfirm: () => Promise<void> | void;
}): void {
  const { title, message, confirmLabel = 'Confirmar', danger = false, onConfirm } = options;
  openModal(
    title,
    html`<p>${message}</p>`,
    html`
      <button
        type="button"
        class="btn btn-secondary"
        data-testid="modal-cancel-btn"
        @click=${() => closeModal()}
      >
        Cancelar
      </button>
      <button
        type="button"
        class="btn ${danger ? 'btn-danger' : 'btn-primary'}"
        data-testid="modal-confirm-btn"
        @click=${async () => {
          closeModal();
          await onConfirm();
        }}
      >
        ${confirmLabel}
      </button>
    `
  );
}
