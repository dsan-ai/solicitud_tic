import { html, type TemplateResult } from 'lit-html';
import { cancelSolicitudSchema, ocSchema, remisionSchema } from '../../../application/schemas/validation';
import { generateId } from '../../../application/services/security';
import {
  resolveEmpresaDesign,
  type Empresa,
  type OCItem,
  type OrdenCompra,
  type Proveedor,
  type Remision,
  type RemisionItem,
  type Solicitud,
  type UserSession,
} from '../../../domain/entities/types';
import { hasPermission } from '../../../domain/permissions/roles';
import type { AppContainer } from '../../../domain/ports/repositories';
import {
  calculateSolicitudProgress,
  getOCStepLabel,
  isOCCompleted,
  mapInternalStepToPublicStage,
  OC_FIRST_STEP,
  OC_STEPS,
  PUBLIC_TRACK_STAGES,
  SOLICITUD_STEPS,
} from '../../../domain/rules/lifecycle';
import {
  calculateOCTotals,
  calculatePaymentSummary,
  formatCOP,
  parseIvaRate,
} from '../../../domain/rules/pricing';
import { renderInputField, renderSelectField, renderTextareaField } from '../../components/fields';
import { renderCorporateFormatHeaderCard } from '../../components/formatHeader';
import { closeModal, openConfirmModal, openModal } from '../../components/modal';
import { showToast } from '../../components/toast';

export interface ComprasViewState {
  loaded: boolean;
  solicitudes: readonly Solicitud[];
  ordenes: readonly OrdenCompra[];
  remisiones: readonly Remision[];
  proveedores: readonly Proveedor[];
  empresas: readonly Empresa[];
  filterEstado: 'all' | 'en_curso' | 'completada' | 'cancelada';
  filterYear: string;
  filterMonth: string;
  collapsedMonthGroups: Record<string, boolean>;
  search: string;
  viewMode: 'list' | 'kanban';
  selectedSolicitudId: string | null;
  detailTab: 'gestion' | 'oc' | 'requisicion' | 'remisiones';
  inspectedStepId: number | null;
  internalFlowExpanded: boolean;
  advanceNote: string;
  abonoMonto: string;
  abonoFecha: string;
  abonoRef: string;
}

export const SPANISH_MONTHS: ReadonlyArray<readonly [string, string]> = [
  ['01', 'Enero'],
  ['02', 'Febrero'],
  ['03', 'Marzo'],
  ['04', 'Abril'],
  ['05', 'Mayo'],
  ['06', 'Junio'],
  ['07', 'Julio'],
  ['08', 'Agosto'],
  ['09', 'Septiembre'],
  ['10', 'Octubre'],
  ['11', 'Noviembre'],
  ['12', 'Diciembre'],
];

export function getDefaultYearForEstado(
  estado: ComprasViewState['filterEstado'],
  now: Date = new Date()
): string {
  if (estado === 'completada' || estado === 'cancelada') {
    return String(now.getFullYear());
  }
  return '';
}

export interface ParsedYearMonth {
  readonly year: string;
  readonly month: string;
  readonly key: string;
}

export function parseSolicitudYearMonth(createdAt: string): ParsedYearMonth | null {
  const match = /^(\d{4})-(\d{2})/.exec(createdAt.trim());
  if (!match) return null;
  const year = match[1];
  const month = match[2];
  if (!year || !month) return null;
  const isValidMonth = SPANISH_MONTHS.some(([m]) => m === month);
  if (!isValidMonth) return null;
  return { year, month, key: `${year}-${month}` };
}

export interface SolicitudMonthGroup {
  readonly key: string;
  readonly label: string;
  readonly items: readonly Solicitud[];
}

export function groupSolicitudesByMonth(
  solicitudes: readonly Solicitud[]
): readonly SolicitudMonthGroup[] {
  const buckets = new Map<string, Solicitud[]>();
  for (const sol of solicitudes) {
    const parsed = parseSolicitudYearMonth(sol.createdAt);
    const key = parsed ? parsed.key : 'sin-fecha';
    const list = buckets.get(key) ?? [];
    list.push(sol);
    buckets.set(key, list);
  }

  const sortedKeys = [...buckets.keys()].sort((a, b) => {
    if (a === 'sin-fecha') return 1;
    if (b === 'sin-fecha') return -1;
    return b.localeCompare(a);
  });

  return sortedKeys.map((key) => {
    const items = [...(buckets.get(key) ?? [])].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    if (key === 'sin-fecha') {
      return { key, label: 'Sin fecha registrada', items };
    }
    const [year, month] = key.split('-');
    const monthName = SPANISH_MONTHS.find(([m]) => m === month)?.[1] ?? month ?? '';
    return {
      key,
      label: `${monthName} ${year ?? ''}`.trim(),
      items,
    };
  });
}

export function createComprasState(): ComprasViewState {
  return {
    loaded: false,
    solicitudes: [],
    ordenes: [],
    remisiones: [],
    proveedores: [],
    empresas: [],
    filterEstado: 'all',
    filterYear: '',
    filterMonth: '',
    collapsedMonthGroups: {},
    search: '',
    viewMode: 'list',
    selectedSolicitudId: null,
    detailTab: 'gestion',
    inspectedStepId: null,
    internalFlowExpanded: false,
    advanceNote: '',
    abonoMonto: '',
    abonoFecha: new Date().toISOString().slice(0, 10),
    abonoRef: '',
  };
}

export function renderComprasView(options: {
  readonly state: ComprasViewState;
  readonly container: AppContainer;
  readonly session: UserSession;
  readonly onUpdate: () => void;
}): TemplateResult {
  const { state, container, session, onUpdate } = options;

  async function reloadData(): Promise<void> {
    const [sols, ords, rems, provs, emps] = await Promise.all([
      container.solicitudes.listAll(),
      container.ordenes.listAll(),
      container.remisiones.listAll(),
      container.catalogs.listProveedores(),
      container.catalogs.listEmpresas(),
    ]);
    state.solicitudes = sols;
    state.ordenes = ords;
    state.remisiones = rems;
    state.proveedores = provs;
    state.empresas = emps;
    if (!state.selectedSolicitudId && sols[0]) {
      state.selectedSolicitudId = sols[0].id;
    }
    onUpdate();
  }

  if (!state.loaded) {
    state.loaded = true;
    void reloadData();
  }

  const canAdvanceSol = hasPermission(session, 'solicitudes:advance');
  const canCancelSol = hasPermission(session, 'solicitudes:cancel');
  const canManageOC = hasPermission(session, 'oc:manage');
  const canManageRem = hasPermission(session, 'remisiones:manage');

  const kpis = {
    total: state.solicitudes.length,
    enCurso: state.solicitudes.filter((s) => s.estado === 'en_curso').length,
    completadas: state.solicitudes.filter((s) => s.estado === 'completada').length,
    canceladas: state.solicitudes.filter((s) => s.estado === 'cancelada').length,
  };

  const yearSet = new Set<string>();
  for (const sol of state.solicitudes) {
    const ym = parseSolicitudYearMonth(sol.createdAt);
    if (ym) yearSet.add(ym.year);
  }
  if (state.filterYear) {
    yearSet.add(state.filterYear);
  }
  const availableYears = [...yearSet].sort((a, b) => b.localeCompare(a));

  const query = state.search.trim().toLowerCase();
  const filtered = state.solicitudes.filter((sol) => {
    if (state.filterEstado !== 'all' && sol.estado !== state.filterEstado) return false;
    if (state.filterYear || state.filterMonth) {
      const ym = parseSolicitudYearMonth(sol.createdAt);
      if (state.filterYear && ym?.year !== state.filterYear) return false;
      if (state.filterMonth && ym?.month !== state.filterMonth) return false;
    }
    if (!query) return true;
    const ocs = state.ordenes.filter((o) => o.solicitudId === sol.id);
    return (
      sol.codigo.toLowerCase().includes(query) ||
      sol.solicitante.nombre.toLowerCase().includes(query) ||
      sol.solicitante.empresa.toLowerCase().includes(query) ||
      ocs.some((o) => o.numeroOrden.toLowerCase().includes(query))
    );
  });
  const monthGroups = groupSolicitudesByMonth(filtered);

  const selected = state.solicitudes.find((s) => s.id === state.selectedSolicitudId) ?? null;
  const selectedEmpresa = selected
    ? state.empresas.find(
        (e) => e.nombre.trim().toLowerCase() === selected.solicitante.empresa.trim().toLowerCase()
      )
    : undefined;
  const selectedOCs = selected
    ? state.ordenes.filter((o) => o.solicitudId === selected.id)
    : [];
  const selectedRems = selected
    ? state.remisiones.filter((r) => r.solicitudId === selected.id)
    : [];

  function openOCModal(sol: Solicitud, existing?: OrdenCompra): void {
    const draft = {
      numeroOrden:
        existing?.numeroOrden ??
        `OC-${new Date().getFullYear()}-${String(state.ordenes.length + 1).padStart(3, '0')}`,
      fecha: existing?.fecha ?? new Date().toISOString().slice(0, 10),
      proveedor: existing?.proveedor ?? (state.proveedores[0]?.razonSocial ?? ''),
      proveedorNit: existing?.proveedorNit ?? (state.proveedores[0]?.nit ?? ''),
      formaPago: existing?.formaPago ?? 'Crédito 30 días',
      cotizacionRef: existing?.cotizacionRef ?? '',
      descuento: existing?.descuento ?? 0,
      observaciones: existing?.observaciones ?? '',
      elaboradoPor: existing?.elaboradoPor ?? session.nombre,
      revisoPor: existing?.revisoPor ?? '',
      voboPor: existing?.voboPor ?? '',
      items: existing
        ? existing.items.map((it) => ({ ...it }))
        : sol.items.map((it) => ({
            id: generateId('oci'),
            solicitudItemId: it.id,
            descripcion: it.descripcion,
            cantidad: it.cantidad,
            valorUnitario: 0,
            ivaRate: 19,
          })),
    };
    let formError = '';

    const renderOCFormModal = (): void => {
      const totals = calculateOCTotals(draft.items, draft.descuento);
      openModal(
        existing ? `Editar ${existing.numeroOrden}` : `Nueva Orden de Compra (${sol.codigo})`,
        html`
          <form
            class="stack-md"
            novalidate
            @submit=${async (ev: Event) => {
              ev.preventDefault();
              const parsed = ocSchema.safeParse({
                solicitudId: sol.id,
                solicitudCodigo: sol.codigo,
                ...draft,
              });
              if (!parsed.success) {
                formError = parsed.error.issues[0]?.message ?? 'Datos inválidos.';
                renderOCFormModal();
                return;
              }
              try {
                await container.ordenes.save(
                  {
                    ...(existing ? { id: existing.id } : {}),
                    solicitudId: sol.id,
                    solicitudCodigo: sol.codigo,
                    numeroOrden: parsed.data.numeroOrden,
                    fecha: parsed.data.fecha,
                    proveedor: parsed.data.proveedor,
                    proveedorNit: parsed.data.proveedorNit,
                    formaPago: parsed.data.formaPago,
                    cotizacionRef: parsed.data.cotizacionRef,
                    descuento: parsed.data.descuento,
                    observaciones: parsed.data.observaciones,
                    pagadoCompleto: existing?.pagadoCompleto ?? false,
                    elaboradoPor: parsed.data.elaboradoPor,
                    revisoPor: parsed.data.revisoPor,
                    voboPor: parsed.data.voboPor,
                    items: parsed.data.items,
                  },
                  session
                );
                closeModal();
                showToast('Orden de compra guardada', 'ok');
                await reloadData();
              } catch (err) {
                formError = err instanceof Error ? err.message : 'Error guardando OC.';
                renderOCFormModal();
              }
            }}
          >
            ${formError ? html`<div class="alert alert-danger">${formError}</div>` : ''}
            <div class="grid-2">
              ${renderInputField({
                id: 'oc-num',
                label: 'Número de Orden',
                required: true,
                value: draft.numeroOrden,
                onInput: (v) => {
                  draft.numeroOrden = v;
                },
              })}
              ${renderInputField({
                id: 'oc-fecha',
                label: 'Fecha',
                type: 'date',
                required: true,
                value: draft.fecha,
                onInput: (v) => {
                  draft.fecha = v;
                },
              })}
              ${renderSelectField({
                id: 'oc-prov',
                label: 'Proveedor',
                required: true,
                value: draft.proveedor,
                options: state.proveedores.map((p) => ({
                  value: p.razonSocial,
                  label: `${p.razonSocial} (${p.nit})`,
                })),
                onChange: (v) => {
                  draft.proveedor = v;
                  const match = state.proveedores.find((p) => p.razonSocial === v);
                  if (match) draft.proveedorNit = match.nit;
                  renderOCFormModal();
                },
              })}
              ${renderInputField({
                id: 'oc-nit',
                label: 'NIT Proveedor',
                required: true,
                value: draft.proveedorNit,
                onInput: (v) => {
                  draft.proveedorNit = v;
                },
              })}
              ${renderSelectField({
                id: 'oc-pago',
                label: 'Forma de pago',
                required: true,
                value: draft.formaPago,
                options: [
                  { value: 'Contado', label: 'Contado' },
                  { value: 'Crédito 15 días', label: 'Crédito 15 días' },
                  { value: 'Crédito 30 días', label: 'Crédito 30 días' },
                  { value: 'Crédito 60 días', label: 'Crédito 60 días' },
                  { value: 'Anticipado', label: 'Anticipado' },
                ],
                onChange: (v) => {
                  draft.formaPago = v;
                },
              })}
              ${renderInputField({
                id: 'oc-cot',
                label: 'N° Cotización',
                value: draft.cotizacionRef,
                onInput: (v) => {
                  draft.cotizacionRef = v;
                },
              })}
            </div>

            <div class="stack-sm">
              <div class="section-header">
                <strong>Ítems de la Orden (admite IVA 0 % exento o 19 %)</strong>
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  @click=${() => {
                    draft.items.push({
                      id: generateId('oci'),
                      solicitudItemId: null,
                      descripcion: '',
                      cantidad: 1,
                      valorUnitario: 0,
                      ivaRate: 19,
                    });
                    renderOCFormModal();
                  }}
                >
                  Agregar fila
                </button>
              </div>
              ${draft.items.map(
                (it: OCItem, idx: number) => html`
                  <div class="card-subtle grid-3">
                    <div class="span-full">
                      ${renderInputField({
                        id: `oci-desc-${idx}`,
                        label: `Ítem #${idx + 1}`,
                        required: true,
                        value: it.descripcion,
                        onInput: (v) => {
                          draft.items[idx] = { ...it, descripcion: v };
                        },
                      })}
                    </div>
                    ${renderInputField({
                      id: `oci-qty-${idx}`,
                      label: 'Cantidad',
                      type: 'number',
                      min: 1,
                      value: it.cantidad,
                      onInput: (v) => {
                        draft.items[idx] = { ...it, cantidad: Number(v) || 0 };
                      },
                    })}
                    ${renderInputField({
                      id: `oci-vu-${idx}`,
                      label: 'Valor Unitario (COP)',
                      type: 'number',
                      min: 0,
                      value: it.valorUnitario,
                      onInput: (v) => {
                        draft.items[idx] = { ...it, valorUnitario: Number(v) || 0 };
                      },
                    })}
                    ${renderInputField({
                      id: `oci-iva-${idx}`,
                      label: '% IVA (0 - 100)',
                      type: 'number',
                      min: 0,
                      max: 100,
                      value: it.ivaRate,
                      onInput: (v) => {
                        const num = v === '' ? 0 : Number(v);
                        draft.items[idx] = { ...it, ivaRate: Number.isFinite(num) ? num : 19 };
                      },
                    })}
                  </div>
                `
              )}
            </div>

            <div class="grid-2">
              ${renderInputField({
                id: 'oc-desc',
                label: 'Descuento (COP)',
                type: 'number',
                min: 0,
                value: draft.descuento,
                onInput: (v) => {
                  draft.descuento = Number(v) || 0;
                },
              })}
              ${renderInputField({
                id: 'oc-elab',
                label: 'Elaborado por',
                value: draft.elaboradoPor,
                onInput: (v) => {
                  draft.elaboradoPor = v;
                },
              })}
            </div>

            ${renderTextareaField({
              id: 'oc-obs',
              label: 'Observaciones',
              value: draft.observaciones,
              onInput: (v) => {
                draft.observaciones = v;
              },
            })}

            <div class="card-subtle">
              <p>
                <strong>Subtotal:</strong> ${formatCOP(totals.subtotal)} ·
                <strong>IVA:</strong> ${formatCOP(totals.totalIva)} ·
                <strong>Total estimado:</strong> ${formatCOP(totals.total)}
              </p>
            </div>

            <div class="row-actions">
              <button type="button" class="btn btn-secondary" @click=${() => closeModal()}>
                Cancelar
              </button>
              <button type="submit" class="btn btn-primary">Guardar Orden de Compra</button>
            </div>
          </form>
        `
      );
    };
    renderOCFormModal();
  }

  function openRemisionModal(sol: Solicitud): void {
    const ocs = state.ordenes.filter((o) => o.solicitudId === sol.id);
    const firstOc = ocs[0];
    if (!firstOc) {
      showToast('Primero debes crear una Orden de Compra para registrar remisiones.', 'info');
      return;
    }

    const draft: {
      ocId: string;
      numeroRemision: string;
      fechaEntrega: string;
      observaciones: string;
      items: RemisionItem[];
    } = {
      ocId: firstOc.id,
      numeroRemision: `REM-${Math.floor(1000 + Math.random() * 9000)}`,
      fechaEntrega: new Date().toISOString().slice(0, 10),
      observaciones: '',
      items: firstOc.items.flatMap((it) =>
        Array.from({ length: Math.max(1, Math.round(it.cantidad)) }, (_, idx) => ({
          id: generateId('remi'),
          ocItemId: it.id,
          descripcion: `${it.descripcion} (U${idx + 1})`,
          serial: '',
          estadoFisico: 'bueno',
          recibido: true,
          registradoInventario: false,
        }))
      ),
    };
    let formError = '';

    const renderRemModal = (): void => {
      openModal(
        `Registrar Remisión — ${sol.codigo}`,
        html`
          <form
            class="stack-md"
            novalidate
            @submit=${async (ev: Event) => {
              ev.preventDefault();
              const chosenOc = ocs.find((o) => o.id === draft.ocId);
              const parsed = remisionSchema.safeParse({
                solicitudId: sol.id,
                solicitudCodigo: sol.codigo,
                ocId: draft.ocId,
                numeroOrden: chosenOc?.numeroOrden ?? '',
                numeroRemision: draft.numeroRemision,
                fechaEntrega: draft.fechaEntrega,
                observaciones: draft.observaciones,
                items: draft.items,
              });
              if (!parsed.success) {
                formError = parsed.error.issues[0]?.message ?? 'Revisa los seriales ingresados.';
                renderRemModal();
                return;
              }
              try {
                await container.remisiones.create(parsed.data, session);
                closeModal();
                showToast('Remisión registrada; equipos enviados a Bandeja de Inventario', 'ok');
                await reloadData();
              } catch (err) {
                formError = err instanceof Error ? err.message : 'Error registrando remisión.';
                renderRemModal();
              }
            }}
          >
            ${formError ? html`<div class="alert alert-danger">${formError}</div>` : ''}
            <div class="grid-3">
              ${renderSelectField({
                id: 'rem-oc',
                label: 'Orden de Compra',
                required: true,
                value: draft.ocId,
                options: ocs.map((o) => ({ value: o.id, label: `${o.numeroOrden} · ${o.proveedor}` })),
                onChange: (v) => {
                  draft.ocId = v;
                  const ocObj = ocs.find((o) => o.id === v);
                  if (ocObj) {
                    draft.items = ocObj.items.map((it) => ({
                      id: generateId('remi'),
                      ocItemId: it.id,
                      descripcion: it.descripcion,
                      serial: '',
                      estadoFisico: 'bueno',
                      recibido: true,
                      registradoInventario: false,
                    }));
                  }
                  renderRemModal();
                },
              })}
              ${renderInputField({
                id: 'rem-num',
                label: 'Número de Remisión',
                required: true,
                value: draft.numeroRemision,
                onInput: (v) => {
                  draft.numeroRemision = v;
                },
              })}
              ${renderInputField({
                id: 'rem-fecha',
                label: 'Fecha recepción',
                type: 'date',
                required: true,
                value: draft.fechaEntrega,
                onInput: (v) => {
                  draft.fechaEntrega = v;
                },
              })}
            </div>

            <div class="stack-sm">
              <strong>Unidades recibidas y seriales únicos</strong>
              ${draft.items.map(
                (it: RemisionItem, idx: number) => html`
                  <div class="card-subtle grid-3">
                    ${renderInputField({
                      id: `remi-desc-${idx}`,
                      label: 'Equipo / Descripción',
                      required: true,
                      value: it.descripcion,
                      onInput: (v) => {
                        draft.items[idx] = { ...it, descripcion: v };
                      },
                    })}
                    ${renderInputField({
                      id: `remi-ser-${idx}`,
                      label: 'Serial único',
                      required: true,
                      value: it.serial,
                      placeholder: 'SN-XXXX',
                      onInput: (v) => {
                        draft.items[idx] = { ...it, serial: v };
                      },
                    })}
                    ${renderSelectField({
                      id: `remi-est-${idx}`,
                      label: 'Estado físico',
                      value: it.estadoFisico,
                      options: [
                        { value: 'bueno', label: 'Bueno' },
                        { value: 'danado', label: 'Dañado' },
                        { value: 'incompleto', label: 'Incompleto' },
                      ],
                      onChange: (v) => {
                        draft.items[idx] = {
                          ...it,
                          estadoFisico: v as RemisionItem['estadoFisico'],
                        };
                      },
                    })}
                  </div>
                `
              )}
            </div>

            <div class="row-actions">
              <button type="button" class="btn btn-secondary" @click=${() => closeModal()}>
                Cancelar
              </button>
              <button type="submit" class="btn btn-primary">Guardar Remisión</button>
            </div>
          </form>
        `
      );
    };
    renderRemModal();
  }

  function openCancelAdminModal(sol: Solicitud): void {
    let motivo = '';
    let errText = '';
    const renderCancel = (): void => {
      openModal(
        `Cancelar solicitud ${sol.codigo}`,
        html`
          <form
            class="stack-md"
            novalidate
            @submit=${async (ev: Event) => {
              ev.preventDefault();
              const parsed = cancelSolicitudSchema.safeParse({ motivo });
              if (!parsed.success) {
                errText = parsed.error.issues[0]?.message ?? 'Motivo inválido.';
                renderCancel();
                return;
              }
              await container.solicitudes.cancelAdmin(sol.id, parsed.data.motivo, session);
              closeModal();
              showToast(`Solicitud ${sol.codigo} cancelada`, 'ok');
              await reloadData();
            }}
          >
            ${renderTextareaField({
              id: 'adm-cancel-reason',
              label: 'Motivo de cancelación',
              required: true,
              value: motivo,
              error: errText || undefined,
              onInput: (v) => {
                motivo = v;
              },
            })}
            <div class="row-actions">
              <button type="button" class="btn btn-secondary" @click=${() => closeModal()}>Volver</button>
              <button type="submit" class="btn btn-danger">Confirmar cancelación</button>
            </div>
          </form>
        `
      );
    };
    renderCancel();
  }

  function renderInternal16Stepper(sol: Solicitud): TemplateResult {
    const progress16Pct =
      sol.estado === 'completada'
        ? 100
        : Math.round((sol.pasoActual / SOLICITUD_STEPS.length) * 100);
    const activeInspectId = state.inspectedStepId ?? sol.pasoActual;
    const inspectedStep =
      SOLICITUD_STEPS.find((s) => s.id === activeInspectId) ?? SOLICITUD_STEPS[0]!;
    const inspectedPubStage = mapInternalStepToPublicStage(inspectedStep.id);

    let stageStatusLabel = 'Pendiente';
    let stageBadgeClass = 'badge-neutral';
    if (sol.estado === 'completada' || inspectedStep.id < sol.pasoActual) {
      stageStatusLabel = 'Completada';
      stageBadgeClass = 'badge-success';
    } else if (sol.estado === 'cancelada' && inspectedStep.id === sol.pasoActual) {
      stageStatusLabel = 'Detenida por cancelación';
      stageBadgeClass = 'badge-danger';
    } else if (sol.estado === 'en_curso' && inspectedStep.id === sol.pasoActual) {
      stageStatusLabel = 'Etapa actual';
      stageBadgeClass = 'badge-info';
    }

    const histMatches = sol.historial.filter((h) => h.paso === inspectedStep.id);
    const latestHist = histMatches[histMatches.length - 1] ?? null;

    return html`
      <div
        class="card-subtle internal-flow-accordion ${state.internalFlowExpanded ? 'is-expanded' : ''}"
      >
        <button
          type="button"
          class="internal-flow-toggle"
          data-testid="compras-16-stepper-toggle"
          aria-expanded=${state.internalFlowExpanded ? 'true' : 'false'}
          aria-controls="compras-16-stepper-body"
          @click=${() => {
            state.internalFlowExpanded = !state.internalFlowExpanded;
            onUpdate();
          }}
        >
          <div class="track-progress-header">
            <span>Flujo interno de compra (16 etapas)</span>
            <span class="internal-flow-toggle-meta">
              <span class="mono">${progress16Pct}%</span>
              <span class="muted">
                ${state.internalFlowExpanded ? 'Ocultar etapas' : 'Ver etapas'}
              </span>
              <span class="internal-flow-chevron" aria-hidden="true">▾</span>
            </span>
          </div>
          <div class="progress-bar" aria-hidden="true">
            <div class="progress-fill" style="width:${progress16Pct}%"></div>
          </div>
        </button>

        <div
          id="compras-16-stepper-body"
          class="internal-flow-collapse ${state.internalFlowExpanded ? 'is-open' : ''}"
          data-testid="compras-16-stepper-body"
          aria-hidden=${state.internalFlowExpanded ? 'false' : 'true'}
          ?inert=${!state.internalFlowExpanded}
        >
          <div class="internal-flow-collapse-inner stack-sm">
            <ol
              class="internal-stepper"
              data-testid="compras-16-stepper"
              aria-label="Línea de tiempo interna de 16 etapas"
            >
              ${SOLICITUD_STEPS.map((step) => {
                const isDone = sol.estado === 'completada' || step.id < sol.pasoActual;
                const isCancelledAtStep =
                  sol.estado === 'cancelada' && step.id === sol.pasoActual;
                const isActive = sol.estado === 'en_curso' && step.id === sol.pasoActual;
                const stepStateClass = isDone
                  ? 'is-done'
                  : isCancelledAtStep
                    ? 'is-cancelled'
                    : isActive
                      ? 'is-active'
                      : 'is-pending';
                const isSelected = inspectedStep.id === step.id;
                return html`
                  <li>
                    <button
                      type="button"
                      class="internal-step-btn ${stepStateClass} ${isSelected ? 'is-selected' : ''}"
                      data-testid=${`internal-step-${step.id}`}
                      aria-pressed=${isSelected ? 'true' : 'false'}
                      @click=${() => {
                        state.inspectedStepId = step.id;
                        onUpdate();
                      }}
                    >
                      <span class="internal-step-num" aria-hidden="true">
                        ${isDone ? '✓' : step.id}
                      </span>
                      <span class="internal-step-label">${step.label}</span>
                    </button>
                  </li>
                `;
              })}
            </ol>
            <div class="internal-step-inspector" data-testid="internal-step-inspector">
              <div class="section-header">
                <strong>
                  Paso ${inspectedStep.id}/${SOLICITUD_STEPS.length}: ${inspectedStep.label}
                </strong>
                <span class="badge ${stageBadgeClass}">${stageStatusLabel}</span>
              </div>
              <p class="muted">
                Vista solicitante: Etapa ${inspectedPubStage.id}/${PUBLIC_TRACK_STAGES.length} —
                ${inspectedPubStage.label}
              </p>
              <p class="muted">
                ${latestHist
                  ? `${latestHist.fechaISO} · ${latestHist.actorNombre}${latestHist.nota ? ` — ${latestHist.nota}` : ''}`
                  : 'Sin registro de ejecución aún.'}
              </p>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderRequisicionTab(sol: Solicitud, empresa?: Empresa): TemplateResult {
    const design = resolveEmpresaDesign(empresa);
    return html`
      <div class="stack-md">
        <div class="section-header">
          <h3>Detalle de la requisición</h3>
          <button
            type="button"
            class="btn btn-primary btn-sm"
            data-testid="btn-download-requisicion-pdf"
            @click=${async () => {
              const { generateRequisicionPdf } = await import(
                '../../../infrastructure/documents/pdfGenerator'
              );
              await generateRequisicionPdf(sol, empresa);
              showToast('PDF de Requisición generado', 'ok');
            }}
          >
            Descargar PDF Requisición
          </button>
        </div>
        ${renderCorporateFormatHeaderCard({
          title: 'REQUISICIÓN DE COMPRA TIC',
          empresaNombre: empresa?.nombre ?? sol.solicitante.empresa,
          ...(empresa?.nit ? { nit: empresa.nit } : {}),
          ...(empresa?.prefijoInventario ? { prefijo: empresa.prefijoInventario } : {}),
          branding: design.branding,
          formato: design.formatoRequisicion,
          testId: 'requisicion-format-header',
        })}
        <div class="table-wrap" data-testid="compras-requisicion-table">
          <table class="data-table">
            <thead>
              <tr>
                <th># ítem</th>
                <th>Cantidad</th>
                <th>Elemento</th>
                <th>Para quién va</th>
                <th>Cargo</th>
                <th>Motivo</th>
                <th>Observaciones</th>
              </tr>
            </thead>
            <tbody>
              ${sol.items.map((it, idx) => {
                const recs = it.receptores;
                const paraQuienList =
                  recs.length === 0
                    ? [sol.solicitante.nombre]
                    : [
                        ...new Set(
                          recs.map((rec) =>
                            rec.mismoSolicitante || !rec.nombre.trim()
                              ? sol.solicitante.nombre
                              : rec.nombre
                          )
                        ),
                      ];
                const cargosList =
                  recs.length === 0
                    ? [sol.solicitante.cargo]
                    : [
                        ...new Set(
                          recs.map((rec) =>
                            rec.mismoSolicitante || !rec.cargo.trim()
                              ? sol.solicitante.cargo
                              : rec.cargo
                          )
                        ),
                      ];
                const rawAreas =
                  recs.length === 0
                    ? [sol.solicitante.area]
                    : [
                        ...new Set(
                          recs
                            .map((rec) =>
                              rec.mismoSolicitante || !rec.area.trim()
                                ? sol.solicitante.area
                                : rec.area
                            )
                            .map((a) => a.trim())
                            .filter(Boolean)
                        ),
                      ];
                const areasList = rawAreas.length > 0 ? rawAreas : [sol.solicitante.area];
                const motivoTexto =
                  it.motivo === 'Otros' && it.motivoDetalle.trim()
                    ? `Otros: ${it.motivoDetalle.trim()}`
                    : it.motivo;
                return html`
                  <tr>
                    <td class="mono">${idx + 1}</td>
                    <td class="mono">${it.cantidad}</td>
                    <td><strong>${it.descripcion}</strong></td>
                    <td>${paraQuienList.join(', ')}</td>
                    <td>${cargosList.join(', ')}</td>
                    <td>${motivoTexto}</td>
                    <td>${areasList.join(', ')}</td>
                  </tr>
                `;
              })}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  return html`
    <section class="stack-md" aria-labelledby="compras-heading">
      <div class="section-header">
        <div>
          <h1 id="compras-heading">Gestión de Compras y Solicitudes TIC</h1>
          <p class="muted">
            Seguimiento integral de solicitudes, órdenes de compra (pasos 8 a 21), pagos y
            remisiones.
          </p>
        </div>
        <div class="row-actions">
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            @click=${() => {
              state.viewMode = state.viewMode === 'list' ? 'kanban' : 'list';
              onUpdate();
            }}
          >
            ${state.viewMode === 'list' ? 'Vista Kanban' : 'Vista Lista'}
          </button>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            @click=${async () => {
              const { exportSolicitudesExcel } = await import(
                '../../../infrastructure/documents/excelExporter'
              );
              await exportSolicitudesExcel(state.solicitudes, state.ordenes);
              showToast('Reporte Excel descargado', 'ok');
            }}
          >
            Exportar Excel
          </button>
          <button type="button" class="btn btn-secondary btn-sm" @click=${reloadData}>
            Actualizar
          </button>
        </div>
      </div>

      <div class="grid-kpi">
        <div class="kpi-card">
          <p class="kpi-value">${kpis.total}</p>
          <p class="kpi-label">Total Solicitudes</p>
        </div>
        <div class="kpi-card">
          <p class="kpi-value">${kpis.enCurso}</p>
          <p class="kpi-label">En curso</p>
          <p class="kpi-sub">Excluye canceladas</p>
        </div>
        <div class="kpi-card">
          <p class="kpi-value">${kpis.completadas}</p>
          <p class="kpi-label">Completadas</p>
        </div>
        <div class="kpi-card">
          <p class="kpi-value">${kpis.canceladas}</p>
          <p class="kpi-label">Canceladas</p>
        </div>
      </div>

      <div class="card stack-sm">
        <div class="compras-filters-grid">
          ${renderInputField({
            id: 'compras-search',
            label: 'Buscar por código, solicitante, empresa o N° OC',
            value: state.search,
            placeholder: 'Ej: SOL-DEMO001 o OC-2026-001',
            onInput: (val) => {
              state.search = val;
              onUpdate();
            },
          })}
          ${renderSelectField({
            id: 'compras-filter',
            label: 'Estado',
            value: state.filterEstado === 'all' ? '' : state.filterEstado,
            placeholderOption: 'Todos los estados',
            options: [
              { value: 'en_curso', label: 'En curso' },
              { value: 'completada', label: 'Completadas' },
              { value: 'cancelada', label: 'Canceladas' },
            ],
            onChange: (val) => {
              const nextEstado = (val || 'all') as ComprasViewState['filterEstado'];
              state.filterEstado = nextEstado;
              state.filterYear = getDefaultYearForEstado(nextEstado);
              onUpdate();
            },
          })}
          ${renderSelectField({
            id: 'compras-filter-year',
            label: 'Año',
            value: state.filterYear,
            placeholderOption: 'Todos',
            options: availableYears.map((y) => ({ value: y, label: y })),
            onChange: (val) => {
              state.filterYear = val;
              onUpdate();
            },
          })}
          ${renderSelectField({
            id: 'compras-filter-month',
            label: 'Mes',
            value: state.filterMonth,
            placeholderOption: 'Todos',
            options: SPANISH_MONTHS.map(([value, label]) => ({ value, label })),
            onChange: (val) => {
              state.filterMonth = val;
              onUpdate();
            },
          })}
        </div>
      </div>

      ${state.viewMode === 'kanban'
        ? html`
            <div class="kanban-board">
              ${[
                { title: 'Recepción y Cotización (1-4)', filter: (s: Solicitud) => s.estado === 'en_curso' && s.pasoActual <= 4 },
                { title: 'Firmas y Aprobación (5-8)', filter: (s: Solicitud) => s.estado === 'en_curso' && s.pasoActual >= 5 && s.pasoActual <= 8 },
                { title: 'Pago, Entrega y Cierre (9-16)', filter: (s: Solicitud) => s.estado === 'en_curso' && s.pasoActual >= 9 },
                { title: 'Completadas / Canceladas', filter: (s: Solicitud) => s.estado !== 'en_curso' },
              ].map((col) => {
                const colItems = filtered.filter(col.filter);
                return html`
                  <section class="kanban-col">
                    <h2>${col.title} (${colItems.length})</h2>
                    ${colItems.map(
                      (s) => html`
                        <button
                          type="button"
                          class="list-item-btn"
                          @click=${() => {
                            state.selectedSolicitudId = s.id;
                            state.inspectedStepId = null;
                            state.internalFlowExpanded = false;
                            state.viewMode = 'list';
                            onUpdate();
                          }}
                        >
                          <strong class="mono">${s.codigo}</strong>
                          <span>${s.solicitante.nombre}</span>
                          <span class="muted">${s.solicitante.empresa} · Paso ${s.pasoActual}/16</span>
                        </button>
                      `
                    )}
                  </section>
                `;
              })}
            </div>
          `
        : html`
            <div class="split-pane">
              <section class="stack-sm" aria-label="Listado de solicitudes">
                ${filtered.length === 0
                  ? html`<div class="card">No hay solicitudes con los filtros aplicados.</div>`
                  : monthGroups.map((group) => {
                      const isCollapsed = Boolean(state.collapsedMonthGroups[group.key]);
                      return html`
                        <div class="month-accordion-group" data-month-key=${group.key}>
                          <button
                            type="button"
                            class="month-accordion-header"
                            data-testid=${`month-accordion-toggle-${group.key}`}
                            aria-expanded=${isCollapsed ? 'false' : 'true'}
                            aria-controls=${`month-group-panel-${group.key}`}
                            @click=${() => {
                              state.collapsedMonthGroups[group.key] = !isCollapsed;
                              onUpdate();
                            }}
                          >
                            <span>${group.label} (${group.items.length})</span>
                            <span class="month-accordion-chevron" aria-hidden="true">
                              ${isCollapsed ? '▸' : '▾'}
                            </span>
                          </button>
                          ${!isCollapsed
                            ? html`
                                <div
                                  id=${`month-group-panel-${group.key}`}
                                  class="month-accordion-panel stack-sm"
                                  data-testid=${`month-accordion-panel-${group.key}`}
                                >
                                  ${group.items.map((sol) => {
                                    const pct = calculateSolicitudProgress(
                                      sol,
                                      state.ordenes.filter((o) => o.solicitudId === sol.id)
                                    );
                                    return html`
                                      <button
                                        type="button"
                                        class="list-item-btn"
                                        aria-current=${selected?.id === sol.id ? 'true' : 'false'}
                                        @click=${() => {
                                          state.selectedSolicitudId = sol.id;
                                          state.inspectedStepId = null;
                                          state.internalFlowExpanded = false;
                                          onUpdate();
                                        }}
                                      >
                                        <div class="section-header">
                                          <strong class="mono">${sol.codigo}</strong>
                                          <span
                                            class="badge ${sol.estado === 'cancelada'
                                              ? 'badge-danger'
                                              : sol.estado === 'completada'
                                                ? 'badge-success'
                                                : 'badge-info'}"
                                          >
                                            ${sol.estado === 'cancelada' ? 'Cancelada' : `${pct}%`}
                                          </span>
                                        </div>
                                        <span>${sol.solicitante.nombre}</span>
                                        <span class="muted">${sol.solicitante.empresa}</span>
                                        <div class="progress-bar">
                                          <div class="progress-fill" style="width:${pct}%"></div>
                                        </div>
                                      </button>
                                    `;
                                  })}
                                </div>
                              `
                            : ''}
                        </div>
                      `;
                    })}
              </section>

              ${selected
                ? html`
                    <section class="card stack-md" aria-label="Detalle de solicitud">
                      <div class="section-header">
                        <div>
                          <h2 class="mono">${selected.codigo}</h2>
                          <p class="muted">
                            ${selected.solicitante.nombre} · ${selected.solicitante.empresa}
                          </p>
                          <p class="muted">
                            Vista solicitante: Etapa
                            ${mapInternalStepToPublicStage(selected.pasoActual).id}/${PUBLIC_TRACK_STAGES.length}
                            — ${mapInternalStepToPublicStage(selected.pasoActual).label}
                          </p>
                        </div>
                        <span class="badge badge-info">
                          Paso ${selected.pasoActual}/${SOLICITUD_STEPS.length}:
                          ${SOLICITUD_STEPS.find((s) => s.id === selected.pasoActual)?.label ?? ''}
                        </span>
                      </div>

                      ${renderInternal16Stepper(selected)}

                      <div class="tablist" role="tablist" aria-label="Secciones de la solicitud">
                        ${(
                          [
                            ['gestion', 'Gestión'],
                            ['oc', `Órdenes de Compra (${selectedOCs.length})`],
                            ['requisicion', 'Requisición'],
                            ['remisiones', `Remisiones (${selectedRems.length})`],
                          ] as const
                        ).map(
                          ([tabId, label]) => html`
                            <button
                              type="button"
                              role="tab"
                              class="tab-btn"
                              aria-selected=${state.detailTab === tabId ? 'true' : 'false'}
                              @click=${() => {
                                state.detailTab = tabId;
                                onUpdate();
                              }}
                            >
                              ${label}
                            </button>
                          `
                        )}
                      </div>

                      ${state.detailTab === 'gestion'
                        ? html`
                            <div class="stack-md">
                              ${canAdvanceSol && selected.estado === 'en_curso'
                                ? html`
                                    <div class="card-subtle stack-sm">
                                      ${renderInputField({
                                        id: 'sol-adv-note',
                                        label: 'Nota de avance',
                                        value: state.advanceNote,
                                        placeholder: 'Observación opcional del avance...',
                                        onInput: (v) => {
                                          state.advanceNote = v;
                                        },
                                      })}
                                      <div class="row-actions">
                                        <button
                                          type="button"
                                          class="btn btn-success btn-sm"
                                          @click=${async () => {
                                            await container.solicitudes.advanceStep(
                                              selected.id,
                                              state.advanceNote,
                                              session
                                            );
                                            state.advanceNote = '';
                                            showToast('Paso avanzado', 'ok');
                                            await reloadData();
                                          }}
                                        >
                                          Avanzar paso
                                        </button>
                                        ${selected.pasoActual > 1
                                          ? html`
                                              <button
                                                type="button"
                                                class="btn btn-secondary btn-sm"
                                                @click=${() => {
                                                  openConfirmModal({
                                                    title: 'Retroceder etapa',
                                                    message: `¿Confirmas retroceder la solicitud ${selected.codigo} al paso anterior?`,
                                                    onConfirm: async () => {
                                                      await container.solicitudes.stepBack(
                                                        selected.id,
                                                        state.advanceNote,
                                                        session
                                                      );
                                                      state.advanceNote = '';
                                                      await reloadData();
                                                    },
                                                  });
                                                }}
                                              >
                                                Retroceder
                                              </button>
                                            `
                                          : ''}
                                        ${canCancelSol
                                          ? html`
                                              <button
                                                type="button"
                                                class="btn btn-danger btn-sm"
                                                @click=${() => openCancelAdminModal(selected)}
                                              >
                                                Cancelar solicitud
                                              </button>
                                            `
                                          : ''}
                                      </div>
                                    </div>
                                  `
                                : ''}

                              <div class="card-subtle stack-sm">
                                <strong>Ítems solicitados</strong>
                                <ul>
                                  ${selected.items.map(
                                    (it) => html`
                                      <li>
                                        <strong>${it.cantidad}x ${it.descripcion}</strong> — Motivo:
                                        ${it.motivo}
                                        ${it.observaciones ? ` (${it.observaciones})` : ''}
                                      </li>
                                    `
                                  )}
                                </ul>
                              </div>

                              <div class="stack-sm">
                                <strong>Historial de actividad</strong>
                                <div class="table-wrap">
                                  <table class="data-table">
                                    <thead>
                                      <tr>
                                        <th>Fecha</th>
                                        <th>Etapa</th>
                                        <th>Actor</th>
                                        <th>Nota</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      ${selected.historial.map(
                                        (h) => html`
                                          <tr>
                                            <td>${h.fechaISO}</td>
                                            <td>${h.etiqueta}</td>
                                            <td>${h.actorNombre}</td>
                                            <td>${h.nota}</td>
                                          </tr>
                                        `
                                      )}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            </div>
                          `
                        : state.detailTab === 'oc'
                          ? html`
                              <div class="stack-md">
                                <div class="section-header">
                                  <h3>Órdenes de Compra asociadas</h3>
                                  ${canManageOC
                                    ? html`
                                        <button
                                          type="button"
                                          class="btn btn-primary btn-sm"
                                          @click=${() => openOCModal(selected)}
                                        >
                                          Nueva Orden de Compra
                                        </button>
                                      `
                                    : ''}
                                </div>

                                ${selectedOCs.length === 0
                                  ? html`<p class="muted">No hay órdenes de compra creadas para esta solicitud.</p>`
                                  : selectedOCs.map((oc) => {
                                      const totals = calculateOCTotals(oc.items, oc.descuento);
                                      const paySummary = calculatePaymentSummary(
                                        totals.total,
                                        oc.pagos,
                                        oc.pagadoCompleto
                                      );
                                      const completed = isOCCompleted(oc.pasoOc);
                                      return html`
                                        <article class="card-subtle stack-sm">
                                          <div class="section-header">
                                            <div>
                                              <strong class="mono">${oc.numeroOrden}</strong>
                                              <p class="muted">
                                                ${oc.proveedor} (NIT ${oc.proveedorNit}) · ${oc.formaPago}
                                              </p>
                                            </div>
                                            <span
                                              class="badge ${completed ? 'badge-success' : 'badge-info'}"
                                            >
                                              ${completed
                                                ? 'Completada (21/21)'
                                                : `Paso ${oc.pasoOc - OC_FIRST_STEP + 1}/${OC_STEPS.length}: ${getOCStepLabel(oc.pasoOc)}`}
                                            </span>
                                          </div>

                                          <div class="table-wrap">
                                            <table class="data-table">
                                              <thead>
                                                <tr>
                                                  <th>Descripción</th>
                                                  <th>Cant.</th>
                                                  <th>Unit.</th>
                                                  <th>IVA</th>
                                                  <th>Total</th>
                                                </tr>
                                              </thead>
                                              <tbody>
                                                ${oc.items.map((it) => {
                                                  const rate = parseIvaRate(it.ivaRate);
                                                  const lineTotal =
                                                    it.cantidad * it.valorUnitario * (1 + rate);
                                                  return html`
                                                    <tr>
                                                      <td>${it.descripcion}</td>
                                                      <td>${it.cantidad}</td>
                                                      <td>${formatCOP(it.valorUnitario)}</td>
                                                      <td>${Math.round(rate * 100)}%</td>
                                                      <td>${formatCOP(lineTotal)}</td>
                                                    </tr>
                                                  `;
                                                })}
                                              </tbody>
                                            </table>
                                          </div>

                                          <p>
                                            <strong>Total OC:</strong> ${formatCOP(totals.total)} ·
                                            <strong>Pagado:</strong> ${formatCOP(paySummary.totalPagado)} ·
                                            <strong>Saldo:</strong> ${formatCOP(paySummary.saldoPendiente)}
                                          </p>

                                          <div class="row-actions">
                                            ${canManageOC && !completed
                                              ? html`
                                                  <button
                                                    type="button"
                                                    class="btn btn-success btn-sm"
                                                    @click=${async () => {
                                                      await container.ordenes.advanceStep(
                                                        oc.id,
                                                        'Avance de OC',
                                                        session
                                                      );
                                                      showToast('Etapa de OC avanzada', 'ok');
                                                      await reloadData();
                                                    }}
                                                  >
                                                    Avanzar etapa OC
                                                  </button>
                                                `
                                              : ''}
                                            ${canManageOC && oc.pasoOc > OC_FIRST_STEP
                                              ? html`
                                                  <button
                                                    type="button"
                                                    class="btn btn-secondary btn-sm"
                                                    @click=${async () => {
                                                      await container.ordenes.stepBack(oc.id, session);
                                                      await reloadData();
                                                    }}
                                                  >
                                                    Retroceder OC
                                                  </button>
                                                `
                                              : ''}
                                            ${canManageOC
                                              ? html`
                                                  <button
                                                    type="button"
                                                    class="btn btn-secondary btn-sm"
                                                    @click=${() => openOCModal(selected, oc)}
                                                  >
                                                    Editar OC
                                                  </button>
                                                  <button
                                                    type="button"
                                                    class="btn btn-secondary btn-sm"
                                                    @click=${async () => {
                                                      await container.ordenes.togglePagadoCompleto(
                                                        oc.id,
                                                        !oc.pagadoCompleto,
                                                        session
                                                      );
                                                      await reloadData();
                                                    }}
                                                  >
                                                    ${oc.pagadoCompleto
                                                      ? 'Desmarcar pagado'
                                                      : 'Marcar pagado completo'}
                                                  </button>
                                                `
                                              : ''}
                                            <button
                                              type="button"
                                              class="btn btn-primary btn-sm"
                                              @click=${async () => {
                                                const { generateOrdenCompraPdf } = await import(
                                                  '../../../infrastructure/documents/pdfGenerator'
                                                );
                                                await generateOrdenCompraPdf(
                                                  oc,
                                                  selected,
                                                  selectedEmpresa
                                                );
                                                showToast('PDF generado', 'ok');
                                              }}
                                            >
                                              Descargar PDF
                                            </button>
                                          </div>

                                          ${canManageOC
                                            ? html`
                                                <form
                                                  class="grid-3"
                                                  @submit=${async (ev: Event) => {
                                                    ev.preventDefault();
                                                    const monto = Number(state.abonoMonto);
                                                    if (!Number.isFinite(monto) || monto <= 0) {
                                                      showToast('Ingresa un monto de abono válido.', 'err');
                                                      return;
                                                    }
                                                    await container.ordenes.addPayment(
                                                      oc.id,
                                                      {
                                                        monto,
                                                        fecha: state.abonoFecha,
                                                        referencia: state.abonoRef,
                                                      },
                                                      session
                                                    );
                                                    state.abonoMonto = '';
                                                    state.abonoRef = '';
                                                    showToast('Abono registrado', 'ok');
                                                    await reloadData();
                                                  }}
                                                >
                                                  ${renderInputField({
                                                    id: `abono-monto-${oc.id}`,
                                                    label: 'Nuevo abono (COP)',
                                                    type: 'number',
                                                    min: 1,
                                                    value: state.abonoMonto,
                                                    onInput: (v) => {
                                                      state.abonoMonto = v;
                                                    },
                                                  })}
                                                  ${renderInputField({
                                                    id: `abono-fecha-${oc.id}`,
                                                    label: 'Fecha pago',
                                                    type: 'date',
                                                    value: state.abonoFecha,
                                                    onInput: (v) => {
                                                      state.abonoFecha = v;
                                                    },
                                                  })}
                                                  <div class="field">
                                                    <label class="field-label" for=${`abono-ref-${oc.id}`}>
                                                      Referencia
                                                    </label>
                                                    <div class="row-actions">
                                                      <input
                                                        class="input"
                                                        id=${`abono-ref-${oc.id}`}
                                                        .value=${state.abonoRef}
                                                        placeholder="Comprobante"
                                                        @input=${(e: Event) => {
                                                          state.abonoRef = (
                                                            e.currentTarget as HTMLInputElement
                                                          ).value;
                                                        }}
                                                      />
                                                      <button type="submit" class="btn btn-secondary btn-sm">
                                                        Registrar abono
                                                      </button>
                                                    </div>
                                                  </div>
                                                </form>
                                              `
                                            : ''}
                                        </article>
                                      `;
                                    })}
                              </div>
                            `
                          : state.detailTab === 'requisicion'
                            ? renderRequisicionTab(selected, selectedEmpresa)
                            : html`
                              <div class="stack-md">
                                <div class="section-header">
                                  <h3>Remisiones y Recepción Física</h3>
                                  ${canManageRem
                                    ? html`
                                        <button
                                          type="button"
                                          class="btn btn-primary btn-sm"
                                          @click=${() => openRemisionModal(selected)}
                                        >
                                          Nueva Remisión
                                        </button>
                                      `
                                    : ''}
                                </div>
                                ${selectedRems.length === 0
                                  ? html`<p class="muted">Sin remisiones registradas.</p>`
                                  : selectedRems.map(
                                      (rem) => html`
                                        <article class="card-subtle stack-sm">
                                          <strong class="mono">
                                            ${rem.numeroRemision} · OC ${rem.numeroOrden}
                                          </strong>
                                          <p class="muted">Fecha entrega: ${rem.fechaEntrega}</p>
                                          <div class="table-wrap">
                                            <table class="data-table">
                                              <thead>
                                                <tr>
                                                  <th>Descripción</th>
                                                  <th>Serial</th>
                                                  <th>Estado Físico</th>
                                                  <th>En Inventario</th>
                                                </tr>
                                              </thead>
                                              <tbody>
                                                ${rem.items.map(
                                                  (it) => html`
                                                    <tr>
                                                      <td>${it.descripcion}</td>
                                                      <td class="mono">${it.serial}</td>
                                                      <td>${it.estadoFisico}</td>
                                                      <td>
                                                        <span
                                                          class="badge ${it.registradoInventario
                                                            ? 'badge-success'
                                                            : 'badge-warning'}"
                                                        >
                                                          ${it.registradoInventario
                                                            ? 'Registrado'
                                                            : 'Pendiente en Bandeja'}
                                                        </span>
                                                      </td>
                                                    </tr>
                                                  `
                                                )}
                                              </tbody>
                                            </table>
                                          </div>
                                        </article>
                                      `
                                    )}
                              </div>
                            `}
                    </section>
                  `
                : html`<div class="card">Selecciona una solicitud para ver su detalle.</div>`}
            </div>
          `}
    </section>
  `;
}
