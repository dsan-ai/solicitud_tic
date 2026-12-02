import { html, type TemplateResult } from 'lit-html';
import {
  mantenimientoCloseSchema,
  mantenimientoCreateSchema,
} from '../../../application/schemas/validation';
import type { ActivoTIC, MantenimientoRegistro, UserSession } from '../../../domain/entities/types';
import { hasPermission } from '../../../domain/permissions/roles';
import type { AppContainer } from '../../../domain/ports/repositories';
import { formatCOP } from '../../../domain/rules/pricing';
import { renderInputField, renderSelectField, renderTextareaField } from '../../components/fields';
import { closeModal, openModal } from '../../components/modal';
import { showToast } from '../../components/toast';

export interface MantenimientoViewState {
  loaded: boolean;
  activos: readonly ActivoTIC[];
  mantenimientos: readonly MantenimientoRegistro[];
  search: string;
}

export function createMantenimientoState(): MantenimientoViewState {
  return {
    loaded: false,
    activos: [],
    mantenimientos: [],
    search: '',
  };
}

export function renderMantenimientoView(options: {
  readonly state: MantenimientoViewState;
  readonly container: AppContainer;
  readonly session: UserSession;
  readonly onUpdate: () => void;
}): TemplateResult {
  const { state, container, session, onUpdate } = options;

  async function reload(): Promise<void> {
    const [activos, mantos] = await Promise.all([
      container.activos.listAll(),
      container.activos.listMantenimientos(),
    ]);
    state.activos = activos.filter((a) => a.estadoCicloVida !== 'dado_de_baja');
    state.mantenimientos = mantos;
    onUpdate();
  }

  if (!state.loaded) {
    state.loaded = true;
    void reload();
  }

  const canManage = hasPermission(session, 'mantenimiento:manage');

  function openNewMantoModal(activo: ActivoTIC, tipoInicial: 'preventivo' | 'correctivo'): void {
    const today = new Date().toISOString().slice(0, 10);
    const nextDate = new Date();
    nextDate.setMonth(nextDate.getMonth() + 6);
    const draft = {
      tipo: tipoInicial,
      prioridad: 'media' as MantenimientoRegistro['prioridad'],
      fechaInicio: today,
      proximoPreventivo: tipoInicial === 'preventivo' ? nextDate.toISOString().slice(0, 10) : '',
      descripcion: '',
      costo: 0,
    };
    let formError = '';

    const renderModal = (): void => {
      openModal(
        `Registrar ${draft.tipo === 'preventivo' ? 'Mantenimiento' : 'Falla'} — ${activo.codigoInventario}`,
        html`
          <form
            class="stack-md"
            novalidate
            @submit=${async (ev: Event) => {
              ev.preventDefault();
              const parsed = mantenimientoCreateSchema.safeParse({
                activoId: activo.id,
                tipo: draft.tipo,
                prioridad: draft.prioridad,
                fechaInicio: draft.fechaInicio,
                proximoPreventivo: draft.proximoPreventivo || null,
                descripcion: draft.descripcion,
                costo: draft.costo,
              });
              if (!parsed.success) {
                formError = parsed.error.issues[0]?.message ?? 'Datos inválidos.';
                renderModal();
                return;
              }
              const isPreventivo = parsed.data.tipo === 'preventivo';
              await container.activos.addMantenimiento(
                {
                  ...parsed.data,
                  estado: isPreventivo ? 'cerrada' : 'abierta',
                  fechaCierre: isPreventivo ? parsed.data.fechaInicio : null,
                  solucion: isPreventivo ? 'Mantenimiento preventivo ejecutado.' : '',
                  tecnicoNombre: session.nombre,
                },
                session
              );
              closeModal();
              showToast('Registro de mantenimiento guardado', 'ok');
              await reload();
            }}
          >
            ${formError ? html`<div class="alert alert-danger">${formError}</div>` : ''}
            <div class="grid-2">
              ${renderSelectField({
                id: 'mto-tipo',
                label: 'Tipo',
                required: true,
                value: draft.tipo,
                options: [
                  { value: 'preventivo', label: 'Mantenimiento Preventivo' },
                  { value: 'correctivo', label: 'Falla / Reparación Correctiva' },
                ],
                onChange: (v) => {
                  draft.tipo = v as 'preventivo' | 'correctivo';
                  renderModal();
                },
              })}
              ${renderSelectField({
                id: 'mto-prio',
                label: 'Prioridad',
                required: true,
                value: draft.prioridad,
                options: [
                  { value: 'alta', label: 'Alta' },
                  { value: 'media', label: 'Media' },
                  { value: 'baja', label: 'Baja' },
                ],
                onChange: (v) => {
                  draft.prioridad = v as MantenimientoRegistro['prioridad'];
                },
              })}
              ${renderInputField({
                id: 'mto-fecha',
                label: 'Fecha',
                type: 'date',
                required: true,
                value: draft.fechaInicio,
                onInput: (v) => {
                  draft.fechaInicio = v;
                },
              })}
              ${draft.tipo === 'preventivo'
                ? renderInputField({
                    id: 'mto-prox',
                    label: 'Próximo preventivo',
                    type: 'date',
                    value: draft.proximoPreventivo,
                    onInput: (v) => {
                      draft.proximoPreventivo = v;
                    },
                  })
                : renderInputField({
                    id: 'mto-costo',
                    label: 'Costo estimado (COP)',
                    type: 'number',
                    min: 0,
                    value: draft.costo,
                    onInput: (v) => {
                      draft.costo = Number(v) || 0;
                    },
                  })}
            </div>
            ${renderTextareaField({
              id: 'mto-desc',
              label: 'Descripción del trabajo o falla',
              required: true,
              value: draft.descripcion,
              onInput: (v) => {
                draft.descripcion = v;
              },
            })}
            <div class="row-actions">
              <button type="button" class="btn btn-secondary" @click=${() => closeModal()}>
                Cancelar
              </button>
              <button type="submit" class="btn btn-primary">Guardar</button>
            </div>
          </form>
        `
      );
    };
    renderModal();
  }

  function openCloseRepairModal(reg: MantenimientoRegistro): void {
    let fechaCierre = new Date().toISOString().slice(0, 10);
    let solucion = '';
    let costo = reg.costo;
    let formError = '';

    const renderClose = (): void => {
      openModal(
        'Cerrar Reparación Abierta',
        html`
          <form
            class="stack-md"
            novalidate
            @submit=${async (ev: Event) => {
              ev.preventDefault();
              const parsed = mantenimientoCloseSchema.safeParse({ fechaCierre, solucion, costo });
              if (!parsed.success) {
                formError = parsed.error.issues[0]?.message ?? 'Datos inválidos.';
                renderClose();
                return;
              }
              await container.activos.closeMantenimiento(
                reg.id,
                parsed.data.solucion,
                parsed.data.costo,
                parsed.data.fechaCierre,
                session
              );
              closeModal();
              showToast('Reparación cerrada', 'ok');
              await reload();
            }}
          >
            ${formError ? html`<div class="alert alert-danger">${formError}</div>` : ''}
            <p class="muted"><strong>Falla reportada:</strong> ${reg.descripcion}</p>
            <div class="grid-2">
              ${renderInputField({
                id: 'close-fecha',
                label: 'Fecha de cierre',
                type: 'date',
                required: true,
                value: fechaCierre,
                onInput: (v) => {
                  fechaCierre = v;
                },
              })}
              ${renderInputField({
                id: 'close-costo',
                label: 'Costo final (COP)',
                type: 'number',
                min: 0,
                value: costo,
                onInput: (v) => {
                  costo = Number(v) || 0;
                },
              })}
            </div>
            ${renderTextareaField({
              id: 'close-sol',
              label: 'Solución aplicada',
              required: true,
              value: solucion,
              onInput: (v) => {
                solucion = v;
              },
            })}
            <div class="row-actions">
              <button type="button" class="btn btn-secondary" @click=${() => closeModal()}>
                Cancelar
              </button>
              <button type="submit" class="btn btn-success">Cerrar reparación</button>
            </div>
          </form>
        `
      );
    };
    renderClose();
  }

  const abiertas = state.mantenimientos.filter((m) => m.estado === 'abierta');
  const q = state.search.trim().toLowerCase();
  const activosFiltered = state.activos.filter(
    (a) =>
      !q ||
      a.codigoInventario.toLowerCase().includes(q) ||
      a.serial.toLowerCase().includes(q) ||
      a.tipoEquipo.toLowerCase().includes(q) ||
      a.responsableNombre.toLowerCase().includes(q)
  );

  return html`
    <section class="stack-md" aria-labelledby="mto-heading">
      <div class="section-header">
        <div>
          <h1 id="mto-heading">Mantenimiento Preventivo y Reparaciones</h1>
          <p class="muted">Cronograma técnico de equipos activos y seguimiento de fallas abiertas.</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" @click=${reload}>Actualizar</button>
      </div>

      <div class="grid-kpi">
        <div class="kpi-card">
          <p class="kpi-value">${state.activos.length}</p>
          <p class="kpi-label">Equipos Activos</p>
        </div>
        <div class="kpi-card">
          <p class="kpi-value">${abiertas.length}</p>
          <p class="kpi-label">Reparaciones Abiertas</p>
        </div>
        <div class="kpi-card">
          <p class="kpi-value">
            ${state.mantenimientos.filter((m) => m.tipo === 'preventivo').length}
          </p>
          <p class="kpi-label">Preventivos Registrados</p>
        </div>
      </div>

      ${renderInputField({
        id: 'mto-search',
        label: 'Buscar equipo por código, serial o responsable',
        value: state.search,
        onInput: (v) => {
          state.search = v;
          onUpdate();
        },
      })}

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Equipo</th>
              <th>Responsable</th>
              <th>Último Registro</th>
              <th>Reparaciones Abiertas</th>
              <th>Acciones</th>
            </tr>
          </thead>
          <tbody>
            ${activosFiltered.map((a) => {
              const hist = state.mantenimientos.filter((m) => m.activoId === a.id);
              const openRep = hist.find((m) => m.estado === 'abierta');
              const last = hist[0];
              return html`
                <tr>
                  <td>
                    <strong>${a.tipoEquipo}</strong>
                    <div class="muted mono">${a.codigoInventario} · ${a.serial}</div>
                  </td>
                  <td>
                    ${a.responsableNombre}
                    <div class="muted">${a.sede}</div>
                  </td>
                  <td>
                    ${last
                      ? html`${last.fechaInicio} (${last.tipo})
                          <div class="muted">${formatCOP(last.costo)}</div>`
                      : 'Sin historial'}
                  </td>
                  <td>
                    ${openRep
                      ? html`<span class="badge badge-danger">${openRep.prioridad}: ${openRep.descripcion.slice(0, 36)}</span>`
                      : html`<span class="badge badge-success">Al día</span>`}
                  </td>
                  <td>
                    ${canManage
                      ? html`
                          <div class="row-actions">
                            <button
                              type="button"
                              class="btn btn-primary btn-sm"
                              @click=${() => openNewMantoModal(a, 'preventivo')}
                            >
                              Preventivo
                            </button>
                            <button
                              type="button"
                              class="btn btn-secondary btn-sm"
                              @click=${() => openNewMantoModal(a, 'correctivo')}
                            >
                              Reportar Falla
                            </button>
                            ${openRep
                              ? html`
                                  <button
                                    type="button"
                                    class="btn btn-success btn-sm"
                                    @click=${() => openCloseRepairModal(openRep)}
                                  >
                                    Cerrar Falla
                                  </button>
                                `
                              : ''}
                          </div>
                        `
                      : html`<span class="muted">Solo lectura</span>`}
                  </td>
                </tr>
              `;
            })}
          </tbody>
        </table>
      </div>
    </section>
  `;
}
