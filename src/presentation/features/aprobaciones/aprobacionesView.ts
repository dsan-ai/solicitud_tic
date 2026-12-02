import { html, type TemplateResult } from 'lit-html';
import type { ApprovalAction, ApprovalTask, UserSession } from '../../../domain/entities/types';
import type { AppContainer } from '../../../domain/ports/repositories';
import { formatCOP } from '../../../domain/rules/pricing';
import { renderTextareaField } from '../../components/fields';
import { showToast } from '../../components/toast';

export interface AprobacionesState {
  loaded: boolean;
  tasks: readonly ApprovalTask[];
  comments: Record<string, string>;
}

export function createAprobacionesState(): AprobacionesState {
  return {
    loaded: false,
    tasks: [],
    comments: {},
  };
}

export function renderAprobacionesView(options: {
  readonly state: AprobacionesState;
  readonly container: AppContainer;
  readonly session: UserSession;
  readonly onUpdate: () => void;
}): TemplateResult {
  const { state, container, session, onUpdate } = options;

  async function reload(): Promise<void> {
    state.tasks = await container.approvals.listAll();
    onUpdate();
  }

  if (!state.loaded) {
    state.loaded = true;
    void reload();
  }

  async function decide(taskId: string, action: ApprovalAction): Promise<void> {
    const comment = state.comments[taskId] ?? '';
    if (action === 'rechazado' && comment.trim().length < 5) {
      showToast('Para rechazar una OC debes escribir el motivo (mín. 5 caracteres).', 'err');
      return;
    }
    try {
      await container.approvals.decide(taskId, action, comment, session);
      showToast(`Decisión "${action}" registrada en bitácora`, 'ok');
      await reload();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Error al procesar aprobación.', 'err');
    }
  }

  const pendientes = state.tasks.filter((t) => t.estado === 'pendiente');
  const historico = state.tasks.filter((t) => t.estado !== 'pendiente');

  return html`
    <section class="stack-md" aria-labelledby="aprob-title">
      <div class="section-header">
        <div>
          <h1 id="aprob-title">Centro de Aprobaciones de Órdenes de Compra</h1>
          <p class="muted">
            Las decisiones se registran con trazabilidad inmutable en servidor y avanzan o devuelven
            automáticamente la etapa de la OC.
          </p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" @click=${reload}>Actualizar</button>
      </div>

      ${pendientes.length === 0
        ? html`<div class="card">No hay órdenes de compra pendientes de firma en este momento.</div>`
        : html`
            <div class="stack-md">
              ${pendientes.map(
                (t) => html`
                  <article class="card stack-sm">
                    <div class="section-header">
                      <div>
                        <h2 class="mono">${t.numeroOrden}</h2>
                        <p class="muted">
                          ${t.empresa} · Solicitud ${t.solicitudCodigo} · Proveedor: ${t.proveedor}
                        </p>
                      </div>
                      <span class="badge badge-warning">${t.pasoEtiqueta}</span>
                    </div>
                    <p><strong>Valor total OC:</strong> ${formatCOP(t.totalOC)}</p>
                    ${renderTextareaField({
                      id: `apr-comm-${t.id}`,
                      label: 'Comentario / Observación',
                      rows: 2,
                      value: state.comments[t.id] ?? '',
                      placeholder: 'Opcional al aprobar; obligatorio al rechazar.',
                      onInput: (val) => {
                        state.comments[t.id] = val;
                      },
                    })}
                    <div class="row-actions">
                      <button
                        type="button"
                        class="btn btn-success btn-sm"
                        @click=${() => decide(t.id, 'aprobado')}
                      >
                        Aprobar OC
                      </button>
                      <button
                        type="button"
                        class="btn btn-secondary btn-sm"
                        @click=${() => decide(t.id, 'observado')}
                      >
                        Registrar observación
                      </button>
                      <button
                        type="button"
                        class="btn btn-danger btn-sm"
                        @click=${() => decide(t.id, 'rechazado')}
                      >
                        Rechazar OC
                      </button>
                    </div>
                  </article>
                `
              )}
            </div>
          `}

      ${historico.length > 0
        ? html`
            <section class="card stack-sm" aria-labelledby="apr-hist-title">
              <h2 id="apr-hist-title">Historial de decisiones</h2>
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>OC</th>
                      <th>Etapa</th>
                      <th>Proveedor</th>
                      <th>Estado</th>
                      <th>Comentario</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${historico.map(
                      (h) => html`
                        <tr>
                          <td class="mono">${h.numeroOrden}</td>
                          <td>${h.pasoEtiqueta}</td>
                          <td>${h.proveedor}</td>
                          <td>
                            <span
                              class="badge ${h.estado === 'aprobado'
                                ? 'badge-success'
                                : h.estado === 'rechazado'
                                  ? 'badge-danger'
                                  : 'badge-info'}"
                            >
                              ${h.estado}
                            </span>
                          </td>
                          <td>${h.comentario || '—'}</td>
                        </tr>
                      `
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          `
        : ''}
    </section>
  `;
}
