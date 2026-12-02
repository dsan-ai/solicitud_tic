import { html, type TemplateResult } from 'lit-html';
import {
  cancelSolicitudSchema,
  publicTrackSchema,
  sanitizeOnlyDigits,
  sanitizeOnlyLettersAndSpaces,
  solicitudCreateSchema,
} from '../../../application/schemas/validation';
import type {
  CentroCosto,
  Empresa,
  EquipoCatalogo,
  MotivoCompra,
  PublicTrackDTO,
  ReceptorUnidad,
  SolicitudCreatedResult,
  SolicitudCreateInput,
  SolicitudTipo,
} from '../../../domain/entities/types';
import type { AppContainer } from '../../../domain/ports/repositories';
import {
  calculatePublicTrackProgress,
  PUBLIC_TRACK_STAGES,
} from '../../../domain/rules/lifecycle';
import { renderInputField, renderSelectField, renderTextareaField } from '../../components/fields';
import { closeModal, openModal, updateModal } from '../../components/modal';
import { showToast } from '../../components/toast';

interface DraftReceptor extends ReceptorUnidad {
  otraArea: boolean;
}

interface DraftItem {
  descripcion: string;
  otroNombre: string;
  cantidad: number;
  motivo: MotivoCompra | '';
  motivoDetalle: string;
  observaciones: string;
  receptores: DraftReceptor[];
}

export interface PublicPortalState {
  loadedCatalogs: boolean;
  empresas: readonly Empresa[];
  centrosCosto: readonly CentroCosto[];
  equipos: readonly EquipoCatalogo[];
  step: 1 | 2 | 3 | 4;
  tipo: SolicitudTipo;
  centroCosto: string;
  solicitante: {
    nombre: string;
    cargo: string;
    cedula: string;
    telefono: string;
    correo: string;
    empresa: string;
    area: string;
    sede: string;
  };
  items: DraftItem[];
  errors: string[];
  fieldErrors: Record<string, string>;
  validationAttempted: boolean;
  submitting: boolean;
  createdResult: SolicitudCreatedResult | null;
  // Estado de consulta
  trackCodigo: string;
  trackPin: string;
  trackResult: PublicTrackDTO | null;
  trackError: string;
  trackLoading: boolean;
}

function createEmptyReceptor(index: number): DraftReceptor {
  return {
    unidadIndex: index,
    mismoSolicitante: true,
    otraArea: false,
    nombre: '',
    cargo: '',
    cedula: '',
    telefono: '',
    correo: '',
    empresa: '',
    area: '',
    sede: '',
  };
}

function createEmptyItem(): DraftItem {
  return {
    descripcion: '',
    otroNombre: '',
    cantidad: 1,
    motivo: '',
    motivoDetalle: '',
    observaciones: '',
    receptores: [createEmptyReceptor(0)],
  };
}

export function createPublicPortalState(): PublicPortalState {
  return {
    loadedCatalogs: false,
    empresas: [],
    centrosCosto: [],
    equipos: [],
    step: 1,
    tipo: 'producto',
    centroCosto: '',
    solicitante: {
      nombre: '',
      cargo: '',
      cedula: '',
      telefono: '',
      correo: '',
      empresa: '',
      area: '',
      sede: '',
    },
    items: [createEmptyItem()],
    errors: [],
    fieldErrors: {},
    validationAttempted: false,
    submitting: false,
    createdResult: null,
    trackCodigo: '',
    trackPin: '',
    trackResult: null,
    trackError: '',
    trackLoading: false,
  };
}

function syncReceptoresCount(item: DraftItem, cantidad: number): void {
  const safeQty = Math.max(1, Math.min(100, cantidad));
  item.cantidad = safeQty;
  const next: DraftReceptor[] = [];
  for (let i = 0; i < safeQty; i++) {
    next.push(item.receptores[i] ?? createEmptyReceptor(i));
  }
  item.receptores = next;
}

function resolveItemDescripcion(it: DraftItem): string {
  if (it.descripcion === '__OTRO__') {
    return it.otroNombre.trim();
  }
  return it.descripcion.trim();
}

export function renderPublicWizardView(options: {
  readonly state: PublicPortalState;
  readonly container: AppContainer;
  readonly onUpdate: () => void;
}): TemplateResult {
  const { state, container, onUpdate } = options;

  if (!state.loadedCatalogs) {
    state.loadedCatalogs = true;
    void Promise.all([
      container.catalogs.listEmpresas(),
      container.catalogs.listCentrosCosto(),
      container.catalogs.listEquiposCatalogo(),
    ]).then(([empresas, ccs, equipos]) => {
      state.empresas = empresas.filter((e) => e.activo);
      state.centrosCosto = ccs;
      state.equipos = equipos.filter((eq) => eq.activo);
      onUpdate();
    });
  }

  if (state.createdResult) {
    const res = state.createdResult;
    return html`
      <section class="card stack-md" aria-labelledby="sol-created-heading">
        <h1 id="sol-created-heading">Solicitud registrada exitosamente</h1>
        <p class="muted">
          Guarda tu código de seguimiento y tu PIN de acceso único. Por seguridad, este PIN no se
          mostrará nuevamente.
        </p>
        <div class="grid-2">
          <div class="card-subtle">
            <span class="field-label">Código de solicitud</span>
            <p class="kpi-value mono">${res.solicitud.codigo}</p>
          </div>
          <div class="alert alert-warning">
            <span class="field-label">PIN de consulta (4 dígitos)</span>
            <p class="kpi-value mono">${res.pinPlano}</p>
          </div>
        </div>
        <div class="row-actions">
          <a
            href="#/consultar"
            class="btn btn-primary"
            @click=${() => {
              state.trackCodigo = res.solicitud.codigo;
              state.trackPin = res.pinPlano;
            }}
          >
            Ir a Consultar Estado
          </a>
          <button
            type="button"
            class="btn btn-secondary"
            @click=${() => {
              state.createdResult = null;
              state.step = 1;
              state.items = [createEmptyItem()];
              state.errors = [];
              state.fieldErrors = {};
              state.validationAttempted = false;
              onUpdate();
            }}
          >
            Hacer otra solicitud
          </button>
        </div>
      </section>
    `;
  }

  const empresaSelected = state.empresas.find((e) => e.nombre === state.solicitante.empresa);
  const sedesDisponibles = empresaSelected?.sedes ?? [];
  const catalogByTipo = state.equipos.filter((eq) =>
    state.tipo === 'servicio' ? eq.categoria === 'servicio' : eq.categoria !== 'servicio'
  );

  interface StepValidationResult {
    readonly errors: string[];
    readonly fieldErrors: Record<string, string>;
    readonly firstErrorFieldId: string | null;
  }

  function mapIssuePathToFieldId(path: readonly (string | number)[]): string | null {
    const [root, second, third, fourth, fifth] = path;
    if (root === 'solicitante' && typeof second === 'string') {
      const map: Record<string, string> = {
        nombre: 'sol-nombre',
        cargo: 'sol-cargo',
        cedula: 'sol-cedula',
        telefono: 'sol-telefono',
        correo: 'sol-correo',
        empresa: 'sol-empresa',
        sede: 'sol-sede',
        area: 'sol-area',
      };
      return map[second] ?? null;
    }

    if (root === 'items' && typeof second === 'number') {
      const item = state.items[second];
      if (third === 'descripcion') {
        if (state.tipo === 'servicio') return `item-serv-${second}`;
        if (item?.descripcion === '__OTRO__') return `item-otro-${second}`;
        return `item-desc-${second}`;
      }
      if (third === 'cantidad') return `item-qty-${second}`;
      if (third === 'motivo') return `item-motivo-${second}`;
      if (third === 'motivoDetalle') return `item-motivo-det-${second}`;
      if (third === 'receptores' && typeof fourth === 'number' && typeof fifth === 'string') {
        const recMap: Record<string, string> = {
          nombre: 'rec-nom',
          cargo: 'rec-car',
          area: 'rec-area',
        };
        const prefix = recMap[fifth];
        return prefix ? `${prefix}-${second}-${fourth}` : null;
      }
    }
    return null;
  }

  function buildValidationPayload() {
    return {
      tipo: state.tipo,
      centroCosto: '',
      solicitante: state.solicitante,
      items: state.items.map((it) => ({
        descripcion: resolveItemDescripcion(it),
        cantidad: it.cantidad,
        motivo: it.motivo,
        motivoDetalle: it.motivoDetalle,
        observaciones: it.observaciones,
        receptores: it.receptores.map((rec) => ({
          unidadIndex: rec.unidadIndex,
          mismoSolicitante: rec.mismoSolicitante,
          otraArea: rec.otraArea,
          nombre: rec.nombre,
          cargo: rec.cargo,
          cedula: '',
          telefono: rec.telefono,
          correo: '',
          empresa: state.solicitante.empresa,
          area: rec.mismoSolicitante
            ? state.solicitante.area
            : rec.otraArea
              ? rec.area
              : state.solicitante.area,
          sede: rec.sede || state.solicitante.sede,
        })),
      })),
    };
  }

  function validateCurrentStep(): StepValidationResult {
    const errs: string[] = [];
    const fieldErrors: Record<string, string> = {};
    let firstErrorFieldId: string | null = null;

    const addFieldError = (fieldId: string | null, message: string): void => {
      errs.push(message);
      if (fieldId && !fieldErrors[fieldId]) {
        fieldErrors[fieldId] = message;
        if (!firstErrorFieldId) {
          firstErrorFieldId = fieldId;
        }
      }
    };

    if (state.step === 2) {
      if (state.items.length === 0) {
        errs.push('Agrega al menos un equipo o servicio.');
      }
      state.items.forEach((it, idx) => {
        if (resolveItemDescripcion(it).length < 2) {
          const descFieldId =
            state.tipo === 'servicio'
              ? `item-serv-${idx}`
              : it.descripcion === '__OTRO__'
                ? `item-otro-${idx}`
                : `item-desc-${idx}`;
          addFieldError(
            descFieldId,
            `Ítem #${idx + 1}: especifica el ${state.tipo === 'servicio' ? 'servicio' : 'equipo'}.`
          );
        }
        if (!Number.isInteger(it.cantidad) || it.cantidad < 1 || it.cantidad > 100) {
          addFieldError(
            `item-qty-${idx}`,
            `Ítem #${idx + 1}: la cantidad debe estar entre 1 y 100.`
          );
        }
      });
    }

    if (state.step === 3) {
      const parsed = solicitudCreateSchema.safeParse(buildValidationPayload());
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          const fieldId = mapIssuePathToFieldId(issue.path);
          addFieldError(fieldId, issue.message);
        }
      }
    }

    return {
      errors: [...new Set(errs)],
      fieldErrors,
      firstErrorFieldId,
    };
  }

  function hasValidationChanged(
    nextErrors: readonly string[],
    nextFieldErrors: Readonly<Record<string, string>>
  ): boolean {
    if (nextErrors.length !== state.errors.length) return true;
    for (let i = 0; i < nextErrors.length; i++) {
      if (nextErrors[i] !== state.errors[i]) return true;
    }
    const prevKeys = Object.keys(state.fieldErrors);
    const nextKeys = Object.keys(nextFieldErrors);
    if (prevKeys.length !== nextKeys.length) return true;
    return prevKeys.some((k) => state.fieldErrors[k] !== nextFieldErrors[k]);
  }

  function syncValidationErrors(): boolean {
    if (!state.validationAttempted && Object.keys(state.fieldErrors).length === 0) {
      return false;
    }
    const next = validateCurrentStep();
    const changed = hasValidationChanged(next.errors, next.fieldErrors);
    if (changed) {
      state.errors = next.errors;
      state.fieldErrors = next.fieldErrors;
    }
    return changed;
  }

  function revalidateFieldOnChange(fieldId: string): void {
    if (!state.validationAttempted && !state.fieldErrors[fieldId]) {
      return;
    }
    if (syncValidationErrors()) {
      onUpdate();
    }
  }

  function focusFirstInvalidField(firstFieldId: string | null): void {
    const firstInvalidInDom = document.querySelector<HTMLElement>('.card [aria-invalid="true"]');
    const target =
      firstInvalidInDom ??
      (firstFieldId ? document.getElementById(firstFieldId) : null) ??
      document.getElementById('wizard-error-summary');
    if (!target) return;

    if (typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    if (typeof target.focus === 'function') {
      try {
        target.focus({ preventScroll: true });
      } catch {
        target.focus();
      }
    }
  }

  function clearStepValidation(): void {
    state.errors = [];
    state.fieldErrors = {};
    state.validationAttempted = false;
  }

  function renderActionValidationAlert(): TemplateResult | string {
    if (state.errors.length === 0) return '';
    const count = Object.keys(state.fieldErrors).length || state.errors.length;
    return html`
      <div
        class="alert alert-danger form-action-alert"
        role="alert"
        data-testid="wizard-action-alert"
      >
        No es posible continuar: hay ${count} campo(s) obligatorio(s) incompleto(s) o con formato
        inválido. Por favor, revisa los campos marcados en rojo.
      </div>
    `;
  }

  async function submitSolicitud(): Promise<void> {
    const parsed = solicitudCreateSchema.safeParse(buildValidationPayload());
    if (!parsed.success) {
      state.errors = parsed.error.issues.map((i) => i.message);
      onUpdate();
      return;
    }

    const solicitudInput: SolicitudCreateInput = {
      tipo: parsed.data.tipo,
      centroCosto: '',
      solicitante: parsed.data.solicitante,
      items: parsed.data.items.map((it) => ({
        descripcion: it.descripcion,
        cantidad: it.cantidad,
        motivo: it.motivo,
        motivoDetalle: it.motivoDetalle,
        observaciones: it.observaciones,
        receptores: it.receptores.map((rec) => ({
          unidadIndex: rec.unidadIndex,
          mismoSolicitante: rec.mismoSolicitante,
          nombre: rec.nombre,
          cargo: rec.cargo,
          cedula: '',
          telefono: rec.telefono,
          correo: '',
          empresa: parsed.data.solicitante.empresa,
          area: rec.mismoSolicitante
            ? parsed.data.solicitante.area
            : rec.otraArea
              ? rec.area
              : parsed.data.solicitante.area,
          sede: rec.sede || parsed.data.solicitante.sede,
        })),
      })),
    };

    state.submitting = true;
    state.errors = [];
    onUpdate();
    try {
      state.createdResult = await container.solicitudes.createPublic(solicitudInput);
      showToast(`Solicitud ${state.createdResult.solicitud.codigo} radicada`, 'ok');
    } catch (err) {
      state.errors = [err instanceof Error ? err.message : 'Error al radicar solicitud.'];
    } finally {
      state.submitting = false;
      onUpdate();
    }
  }

  function openConfirmSummaryModal(): void {
    const modalTitle = 'Resumen previo al envío de la solicitud';

    const renderConfirmBody = (): TemplateResult => html`
      <div class="stack-md">
        <div class="card-subtle stack-sm" data-testid="summary-modal-solicitante">
          <strong>Datos del solicitante</strong>
          <div class="grid-2">
            <div>
              <span class="field-label">Nombre completo</span>
              <p>${state.solicitante.nombre}</p>
            </div>
            <div>
              <span class="field-label">Cargo</span>
              <p>${state.solicitante.cargo}</p>
            </div>
            <div>
              <span class="field-label">Cédula / Documento</span>
              <p class="mono">${state.solicitante.cedula}</p>
            </div>
            <div>
              <span class="field-label">Teléfono</span>
              <p class="mono">${state.solicitante.telefono}</p>
            </div>
            <div class="span-full">
              <span class="field-label">Correo electrónico corporativo</span>
              <p>${state.solicitante.correo}</p>
            </div>
            <div>
              <span class="field-label">Empresa</span>
              <p>${state.solicitante.empresa}</p>
            </div>
            <div>
              <span class="field-label">Área a la que pertenece</span>
              <p>${state.solicitante.area}</p>
            </div>
            ${state.solicitante.sede
              ? html`
                  <div class="span-full">
                    <span class="field-label">Sede</span>
                    <p>${state.solicitante.sede}</p>
                  </div>
                `
              : ''}
          </div>
        </div>

        <div class="stack-sm">
          <strong>Detalle de los elementos solicitados</strong>
          <div class="table-wrap" data-testid="summary-modal-table">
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
                ${state.items.map((it, idx) => {
                  const paraQuienList = [
                    ...new Set(
                      it.receptores.map((rec) =>
                        rec.mismoSolicitante ? state.solicitante.nombre : rec.nombre
                      )
                    ),
                  ];
                  const cargosList = [
                    ...new Set(
                      it.receptores.map((rec) =>
                        rec.mismoSolicitante ? state.solicitante.cargo : rec.cargo
                      )
                    ),
                  ];
                  const areasList = [
                    ...new Set(
                      it.receptores
                        .map((rec) =>
                          rec.mismoSolicitante
                            ? state.solicitante.area
                            : rec.otraArea
                              ? rec.area
                              : state.solicitante.area
                        )
                        .filter(Boolean)
                    ),
                  ];
                  const motivoTexto =
                    it.motivo === 'Otros' ? `Otros: ${it.motivoDetalle}` : it.motivo;
                  return html`
                    <tr>
                      <td class="mono">${idx + 1}</td>
                      <td class="mono">${it.cantidad}</td>
                      <td><strong>${resolveItemDescripcion(it)}</strong></td>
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
      </div>
    `;

    const renderConfirmFooter = (): TemplateResult => html`
      <button
        type="button"
        class="btn btn-secondary"
        data-testid="modal-edit-solicitud-btn"
        ?disabled=${state.submitting}
        @click=${() => {
          closeModal();
          state.step = 3;
          onUpdate();
        }}
      >
        Editar
      </button>
      <button
        type="button"
        class="btn btn-success"
        data-testid="modal-confirm-submit-btn"
        ?disabled=${state.submitting}
        @click=${async () => {
          state.submitting = true;
          updateModal(modalTitle, renderConfirmBody(), renderConfirmFooter());
          try {
            await submitSolicitud();
          } finally {
            closeModal();
          }
        }}
      >
        ${state.submitting ? 'Enviando...' : 'Confirmar y enviar solicitud'}
      </button>
    `;

    openModal(modalTitle, renderConfirmBody(), renderConfirmFooter());
  }

  const stepsMeta = [
    { id: 1, label: '1. Tipo' },
    { id: 2, label: state.tipo === 'producto' ? '2. Equipos' : '2. Servicios' },
    { id: 3, label: '3. Solicitante y Destino' },
    { id: 4, label: '4. Revisar y Enviar' },
  ] as const;

  return html`
    <section class="stack-md" aria-labelledby="wizard-title">
      <header>
        <h1 id="wizard-title">Solicitud de compra de bienes y servicios TIC</h1>
        <p class="muted">
          Completa los cuatro pasos para radicar tu requerimiento de compra al departamento de
          tecnología.
        </p>
      </header>

      <nav class="stepper" aria-label="Progreso del formulario">
        ${stepsMeta.map(
          (s) => html`
            <span
              class="step-pill ${state.step === s.id ? 'is-active' : state.step > s.id ? 'is-done' : ''}"
              aria-current=${state.step === s.id ? 'step' : 'false'}
            >
              ${s.label}
            </span>
          `
        )}
      </nav>

      ${state.errors.length > 0
        ? html`
            <div id="wizard-error-summary" class="alert alert-danger" role="alert" tabindex="-1">
              <strong>Revisa los siguientes campos:</strong>
              <ul>
                ${state.errors.map((err) => html`<li>${err}</li>`)}
              </ul>
            </div>
          `
        : ''}

      <div class="card">
        ${state.step === 1
          ? html`
              <fieldset class="fieldset-clean stack-md">
                <legend>¿Qué necesitas?</legend>
                <p class="muted">Selecciona el tipo de solicitud para continuar</p>
                <div class="grid-2">
                  <button
                    type="button"
                    class="list-item-btn"
                    aria-current=${state.tipo === 'producto' ? 'true' : 'false'}
                    @click=${() => {
                      state.tipo = 'producto';
                      state.items = [createEmptyItem()];
                      clearStepValidation();
                      onUpdate();
                    }}
                  >
                    <strong>Producto / Equipo</strong>
                    <span class="muted">Computadores, celulares, periféricos, hardware.</span>
                  </button>
                  <button
                    type="button"
                    class="list-item-btn"
                    aria-current=${state.tipo === 'servicio' ? 'true' : 'false'}
                    @click=${() => {
                      state.tipo = 'servicio';
                      state.items = [createEmptyItem()];
                      clearStepValidation();
                      onUpdate();
                    }}
                  >
                    <strong>Servicio TIC</strong>
                    <span class="muted">Instalación, licenciamiento, mantenimiento o materiales.</span>
                  </button>
                </div>
                <div class="row-actions">
                  <button
                    type="button"
                    class="btn btn-primary"
                    @click=${() => {
                      clearStepValidation();
                      state.step = 2;
                      onUpdate();
                    }}
                  >
                    Continuar a ${state.tipo === 'producto' ? 'Equipos' : 'Servicios'}
                  </button>
                </div>
              </fieldset>
            `
          : state.step === 2
            ? html`
                <div class="stack-md">
                  <div class="section-header">
                    <div>
                      <h2>
                        Paso 2:
                        ${state.tipo === 'producto'
                          ? '¿Qué equipos necesitas?'
                          : '¿Qué servicios necesitas?'}
                      </h2>
                      <p class="muted">
                        ${state.tipo === 'producto'
                          ? 'Agrega todos los equipos de esta solicitud'
                          : 'Agrega todos los servicios de esta solicitud'}
                      </p>
                    </div>
                    <span class="badge badge-info" data-testid="items-count-badge">
                      ${state.items.length} ítem(s)
                    </span>
                  </div>

                  ${state.items.map(
                    (it, idx) => html`
                      <fieldset class="fieldset-clean stack-sm">
                        <legend>Ítem #${idx + 1}</legend>
                        <div class="grid-2">
                          ${state.tipo === 'producto'
                            ? renderSelectField({
                                id: `item-desc-${idx}`,
                                label: 'Tipo de equipo',
                                required: true,
                                value: it.descripcion,
                                error: state.fieldErrors[`item-desc-${idx}`],
                                options: [
                                  ...catalogByTipo.map((eq) => ({
                                    value: eq.nombre,
                                    label: eq.nombre,
                                  })),
                                  { value: '__OTRO__', label: 'Otro (especificar)' },
                                ],
                                onChange: (val) => {
                                  it.descripcion = val;
                                  syncValidationErrors();
                                  onUpdate();
                                },
                              })
                            : renderInputField({
                                id: `item-serv-${idx}`,
                                label: 'Descripción del servicio',
                                required: true,
                                value: it.descripcion,
                                error: state.fieldErrors[`item-serv-${idx}`],
                                placeholder: 'Ej: Renovación de licencias o soporte en sede',
                                onInput: (val) => {
                                  it.descripcion = val;
                                  revalidateFieldOnChange(`item-serv-${idx}`);
                                },
                              })}
                          ${renderInputField({
                            id: `item-qty-${idx}`,
                            label: 'Cantidad (1-100)',
                            type: 'number',
                            inputmode: 'numeric',
                            required: true,
                            min: 1,
                            max: 100,
                            value: it.cantidad,
                            error: state.fieldErrors[`item-qty-${idx}`],
                            onInput: (val) => {
                              syncReceptoresCount(it, Number(val) || 1);
                              syncValidationErrors();
                              onUpdate();
                            },
                          })}
                          ${it.descripcion === '__OTRO__'
                            ? html`<div class="span-full">
                                ${renderInputField({
                                  id: `item-otro-${idx}`,
                                  label: 'Especifica el equipo',
                                  required: true,
                                  value: it.otroNombre,
                                  error: state.fieldErrors[`item-otro-${idx}`],
                                  placeholder: 'Nombre técnico del equipo solicitado',
                                  onInput: (val) => {
                                    it.otroNombre = val;
                                    revalidateFieldOnChange(`item-otro-${idx}`);
                                  },
                                })}
                              </div>`
                            : ''}
                        </div>
                        ${state.items.length > 1
                          ? html`<div>
                              <button
                                type="button"
                                class="btn btn-danger btn-sm"
                                @click=${() => {
                                  state.items = state.items.filter((_, i) => i !== idx);
                                  syncValidationErrors();
                                  onUpdate();
                                }}
                              >
                                Eliminar ítem
                              </button>
                            </div>`
                          : ''}
                      </fieldset>
                    `
                  )}

                  <div class="row-actions">
                    <button
                      type="button"
                      class="btn btn-secondary btn-sm"
                      data-testid="btn-add-item"
                      @click=${() => {
                        state.items = [...state.items, createEmptyItem()];
                        syncValidationErrors();
                        onUpdate();
                      }}
                    >
                      Agregar ítem
                    </button>
                  </div>

                  ${renderActionValidationAlert()}

                  <div class="row-actions">
                    <button
                      type="button"
                      class="btn btn-secondary"
                      @click=${() => {
                        clearStepValidation();
                        state.step = 1;
                        onUpdate();
                      }}
                    >
                      Atrás
                    </button>
                    <button
                      type="button"
                      class="btn btn-primary"
                      @click=${() => {
                        state.validationAttempted = true;
                        const result = validateCurrentStep();
                        state.errors = result.errors;
                        state.fieldErrors = result.fieldErrors;
                        if (result.errors.length === 0) {
                          clearStepValidation();
                          state.step = 3;
                          onUpdate();
                          return;
                        }
                        onUpdate();
                        focusFirstInvalidField(result.firstErrorFieldId);
                      }}
                    >
                      Continuar a Solicitante y Destino
                    </button>
                  </div>
                </div>
              `
            : state.step === 3
              ? html`
                  <form
                    class="stack-md"
                    novalidate
                    @submit=${(e: Event) => {
                      e.preventDefault();
                      state.validationAttempted = true;
                      const result = validateCurrentStep();
                      state.errors = result.errors;
                      state.fieldErrors = result.fieldErrors;
                      if (result.errors.length === 0) {
                        clearStepValidation();
                        state.step = 4;
                        onUpdate();
                        return;
                      }
                      onUpdate();
                      focusFirstInvalidField(result.firstErrorFieldId);
                    }}
                  >
                    <h2>Paso 3: Datos del solicitante, motivo y destinatarios</h2>

                    <fieldset class="fieldset-clean stack-sm">
                      <legend>Quien hace la solicitud</legend>
                      <div class="grid-2">
                        ${renderInputField({
                          id: 'sol-nombre',
                          label: 'Nombre completo',
                          required: true,
                          value: state.solicitante.nombre,
                          hint: 'Solo letras y espacios (entre 2 y 6 palabras).',
                          error: state.fieldErrors['sol-nombre'],
                          sanitize: sanitizeOnlyLettersAndSpaces,
                          onInput: (v) => {
                            state.solicitante.nombre = v;
                            revalidateFieldOnChange('sol-nombre');
                          },
                        })}
                        ${renderInputField({
                          id: 'sol-cargo',
                          label: 'Cargo',
                          required: true,
                          value: state.solicitante.cargo,
                          error: state.fieldErrors['sol-cargo'],
                          onInput: (v) => {
                            state.solicitante.cargo = v;
                            revalidateFieldOnChange('sol-cargo');
                          },
                        })}
                        ${renderInputField({
                          id: 'sol-cedula',
                          label: 'Cédula / Documento',
                          required: true,
                          inputmode: 'numeric',
                          maxlength: 12,
                          value: state.solicitante.cedula,
                          hint: 'Solo números (5 a 12 dígitos).',
                          error: state.fieldErrors['sol-cedula'],
                          sanitize: sanitizeOnlyDigits,
                          onInput: (v) => {
                            state.solicitante.cedula = v;
                            revalidateFieldOnChange('sol-cedula');
                          },
                        })}
                        ${renderInputField({
                          id: 'sol-telefono',
                          label: 'Teléfono',
                          type: 'tel',
                          required: true,
                          inputmode: 'numeric',
                          maxlength: 15,
                          value: state.solicitante.telefono,
                          hint: 'Solo números.',
                          error: state.fieldErrors['sol-telefono'],
                          sanitize: sanitizeOnlyDigits,
                          onInput: (v) => {
                            state.solicitante.telefono = v;
                            revalidateFieldOnChange('sol-telefono');
                          },
                        })}
                        <div class="span-full">
                          ${renderInputField({
                            id: 'sol-correo',
                            label: 'Correo electrónico corporativo',
                            type: 'email',
                            required: true,
                            placeholder: 'usuario@dominio.com',
                            value: state.solicitante.correo,
                            error: state.fieldErrors['sol-correo'],
                            onInput: (v) => {
                              state.solicitante.correo = v;
                              revalidateFieldOnChange('sol-correo');
                            },
                          })}
                        </div>
                        ${renderSelectField({
                          id: 'sol-empresa',
                          label: 'Empresa',
                          required: true,
                          value: state.solicitante.empresa,
                          error: state.fieldErrors['sol-empresa'],
                          options: state.empresas.map((e) => ({ value: e.nombre, label: e.nombre })),
                          onChange: (v) => {
                            state.solicitante.empresa = v;
                            state.solicitante.sede = '';
                            syncValidationErrors();
                            onUpdate();
                          },
                        })}
                        ${renderSelectField({
                          id: 'sol-sede',
                          label: 'Sede',
                          value: state.solicitante.sede,
                          error: state.fieldErrors['sol-sede'],
                          options: sedesDisponibles.map((s) => ({ value: s, label: s })),
                          placeholderOption: sedesDisponibles.length
                            ? '-- Seleccionar sede --'
                            : '-- Selecciona empresa primero --',
                          onChange: (v) => {
                            state.solicitante.sede = v;
                            revalidateFieldOnChange('sol-sede');
                          },
                        })}
                        <div class="span-full">
                          ${renderInputField({
                            id: 'sol-area',
                            label: 'Área a la que pertenece',
                            required: true,
                            value: state.solicitante.area,
                            error: state.fieldErrors['sol-area'],
                            onInput: (v) => {
                              state.solicitante.area = v;
                              const hasInheritedReceptor = state.items.some((item) =>
                                item.receptores.some((rec) => !rec.mismoSolicitante && !rec.otraArea)
                              );
                              if (hasInheritedReceptor) {
                                syncValidationErrors();
                                onUpdate();
                                return;
                              }
                              revalidateFieldOnChange('sol-area');
                            },
                          })}
                        </div>
                      </div>
                    </fieldset>

                    ${state.items.map(
                      (it, idx) => html`
                        <fieldset class="fieldset-clean stack-sm">
                          <legend>
                            Destino y motivo: ${resolveItemDescripcion(it) || `Ítem #${idx + 1}`} (x${it.cantidad})
                          </legend>

                          ${it.receptores.map(
                            (rec, uIdx) => html`
                              <div class="card-subtle stack-sm">
                                <div class="section-header">
                                  <strong>Unidad ${uIdx + 1}</strong>
                                  <div class="row-actions">
                                    <button
                                      type="button"
                                      class="btn btn-sm ${rec.mismoSolicitante ? 'btn-primary' : 'btn-secondary'}"
                                      @click=${() => {
                                        it.receptores[uIdx] = {
                                          ...rec,
                                          mismoSolicitante: true,
                                          otraArea: false,
                                          area: '',
                                        };
                                        syncValidationErrors();
                                        onUpdate();
                                      }}
                                    >
                                      Mismo solicitante
                                    </button>
                                    <button
                                      type="button"
                                      class="btn btn-sm ${!rec.mismoSolicitante ? 'btn-primary' : 'btn-secondary'}"
                                      @click=${() => {
                                        it.receptores[uIdx] = { ...rec, mismoSolicitante: false };
                                        syncValidationErrors();
                                        onUpdate();
                                      }}
                                    >
                                      Otra persona
                                    </button>
                                  </div>
                                </div>
                                ${!rec.mismoSolicitante
                                  ? html`
                                      <div class="grid-2">
                                        ${renderInputField({
                                          id: `rec-nom-${idx}-${uIdx}`,
                                          label: 'Nombre completo receptor',
                                          required: true,
                                          value: rec.nombre,
                                          error: state.fieldErrors[`rec-nom-${idx}-${uIdx}`],
                                          sanitize: sanitizeOnlyLettersAndSpaces,
                                          onInput: (v) => {
                                            it.receptores[uIdx] = { ...rec, nombre: v };
                                            revalidateFieldOnChange(`rec-nom-${idx}-${uIdx}`);
                                          },
                                        })}
                                        ${renderInputField({
                                          id: `rec-car-${idx}-${uIdx}`,
                                          label: 'Cargo',
                                          required: true,
                                          value: rec.cargo,
                                          error: state.fieldErrors[`rec-car-${idx}-${uIdx}`],
                                          onInput: (v) => {
                                            it.receptores[uIdx] = { ...rec, cargo: v };
                                            revalidateFieldOnChange(`rec-car-${idx}-${uIdx}`);
                                          },
                                        })}
                                        <div class="span-full stack-sm">
                                          ${!rec.otraArea
                                            ? html`
                                                <p
                                                  class="field-hint"
                                                  data-testid=${`rec-area-inherited-${idx}-${uIdx}`}
                                                >
                                                  ${state.solicitante.area.trim()
                                                    ? `Área asignada automáticamente: ${state.solicitante.area.trim()}`
                                                    : 'Se asignará automáticamente la misma área del solicitante.'}
                                                </p>
                                              `
                                            : ''}
                                          <label
                                            class="checkbox-field"
                                            for=${`rec-otra-area-${idx}-${uIdx}`}
                                          >
                                            <input
                                              type="checkbox"
                                              id=${`rec-otra-area-${idx}-${uIdx}`}
                                              name=${`rec-otra-area-${idx}-${uIdx}`}
                                              .checked=${rec.otraArea}
                                              @change=${(e: Event) => {
                                                const checked = (e.currentTarget as HTMLInputElement)
                                                  .checked;
                                                it.receptores[uIdx] = {
                                                  ...rec,
                                                  otraArea: checked,
                                                  area: checked ? rec.area : '',
                                                };
                                                syncValidationErrors();
                                                onUpdate();
                                              }}
                                            />
                                            <span>¿El receptor pertenece a otra área?</span>
                                          </label>
                                          ${rec.otraArea
                                            ? renderInputField({
                                                id: `rec-area-${idx}-${uIdx}`,
                                                label: 'Área del receptor',
                                                required: true,
                                                placeholder:
                                                  'Digita el área de destino del receptor',
                                                value: rec.area,
                                                error: state.fieldErrors[`rec-area-${idx}-${uIdx}`],
                                                onInput: (v) => {
                                                  it.receptores[uIdx] = { ...rec, area: v };
                                                  revalidateFieldOnChange(`rec-area-${idx}-${uIdx}`);
                                                },
                                              })
                                            : ''}
                                        </div>
                                      </div>
                                    `
                                  : ''}
                              </div>
                            `
                          )}

                          <div class="stack-sm">
                            ${renderSelectField({
                              id: `item-motivo-${idx}`,
                              label: 'Motivo de la compra',
                              required: true,
                              value: it.motivo,
                              placeholderOption: '-- Seleccionar motivo --',
                              error: state.fieldErrors[`item-motivo-${idx}`],
                              options: [
                                { value: 'Cargo nuevo', label: 'Cargo nuevo' },
                                { value: 'Reemplazo por daño', label: 'Reemplazo por daño' },
                                { value: 'Otros', label: 'Otros' },
                              ],
                              onChange: (v) => {
                                it.motivo = v as MotivoCompra | '';
                                syncValidationErrors();
                                onUpdate();
                              },
                            })}
                            ${it.motivo === 'Otros'
                              ? renderInputField({
                                  id: `item-motivo-det-${idx}`,
                                  label: 'Describe el motivo',
                                  required: true,
                                  value: it.motivoDetalle,
                                  error: state.fieldErrors[`item-motivo-det-${idx}`],
                                  onInput: (v) => {
                                    it.motivoDetalle = v;
                                    revalidateFieldOnChange(`item-motivo-det-${idx}`);
                                  },
                                })
                              : ''}
                            ${renderTextareaField({
                              id: `item-obs-${idx}`,
                              label: 'Observaciones',
                              rows: 2,
                              value: it.observaciones,
                              placeholder: 'Observaciones adicionales (opcional)',
                              onInput: (v) => {
                                it.observaciones = v;
                              },
                            })}
                          </div>
                        </fieldset>
                      `
                    )}

                    ${renderActionValidationAlert()}

                    <div class="row-actions">
                      <button
                        type="button"
                        class="btn btn-secondary"
                        @click=${() => {
                          clearStepValidation();
                          state.step = 2;
                          onUpdate();
                        }}
                      >
                        Atrás
                      </button>
                      <button type="submit" class="btn btn-primary">Revisar solicitud</button>
                    </div>
                  </form>
                `
              : html`
                  <div class="stack-md">
                    <h2>Paso 4: Revisión final</h2>
                    <div class="card-subtle stack-sm">
                      <strong>Solicitante</strong>
                      <p>
                        ${state.solicitante.nombre} · ${state.solicitante.cargo} ·
                        ${state.solicitante.empresa} (${state.solicitante.area})
                      </p>
                    </div>
                    <div class="card-subtle stack-sm">
                      <strong>Ítems solicitados</strong>
                      <ul>
                        ${state.items.map(
                          (it) => html`
                            <li>
                              ${it.cantidad}x ${resolveItemDescripcion(it)} — Motivo:
                              ${it.motivo === 'Otros' ? it.motivoDetalle : it.motivo} ·
                              Destino(s):
                              ${it.receptores
                                .map((rec) => {
                                  const areaEfectiva = rec.mismoSolicitante
                                    ? state.solicitante.area
                                    : rec.otraArea
                                      ? rec.area
                                      : state.solicitante.area;
                                  const persona = rec.mismoSolicitante
                                    ? state.solicitante.nombre
                                    : rec.nombre;
                                  return `${persona} (${areaEfectiva})`;
                                })
                                .join(', ')}
                            </li>
                          `
                        )}
                      </ul>
                    </div>
                    <div class="row-actions">
                      <button
                        type="button"
                        class="btn btn-secondary"
                        @click=${() => {
                          state.step = 3;
                          onUpdate();
                        }}
                      >
                        Editar datos
                      </button>
                      <button
                        type="button"
                        class="btn btn-success"
                        data-testid="btn-open-confirm-modal"
                        ?disabled=${state.submitting}
                        @click=${openConfirmSummaryModal}
                      >
                        ${state.submitting ? 'Enviando...' : 'Enviar solicitud'}
                      </button>
                    </div>
                  </div>
                `}
      </div>
    </section>
  `;
}

export function renderPublicTrackView(options: {
  readonly state: PublicPortalState;
  readonly container: AppContainer;
  readonly onUpdate: () => void;
}): TemplateResult {
  const { state, container, onUpdate } = options;

  async function handleTrack(e: Event): Promise<void> {
    e.preventDefault();
    state.trackError = '';
    const parsed = publicTrackSchema.safeParse({
      codigo: state.trackCodigo,
      pin: state.trackPin,
    });
    if (!parsed.success) {
      state.trackResult = null;
      state.trackError = parsed.error.issues[0]?.message ?? 'Datos inválidos.';
      onUpdate();
      return;
    }

    state.trackLoading = true;
    onUpdate();
    try {
      state.trackResult = await container.solicitudes.trackPublic(
        parsed.data.codigo,
        parsed.data.pin
      );
    } catch (err) {
      state.trackResult = null;
      state.trackError = err instanceof Error ? err.message : 'No fue posible consultar.';
    } finally {
      state.trackLoading = false;
      onUpdate();
    }
  }

  function openCancelDialog(codigo: string): void {
    let motivo = '';
    let errText = '';
    const renderBody = (): TemplateResult => html`
      <form
        class="stack-md"
        novalidate
        @submit=${async (ev: Event) => {
          ev.preventDefault();
          const parsed = cancelSolicitudSchema.safeParse({ motivo });
          if (!parsed.success) {
            errText = parsed.error.issues[0]?.message ?? 'Motivo inválido.';
            openModal('Cancelar solicitud', renderBody());
            return;
          }
          try {
            await container.solicitudes.cancelPublic(codigo, state.trackPin, parsed.data.motivo);
            closeModal();
            showToast('Solicitud cancelada correctamente', 'ok');
            state.trackResult = await container.solicitudes.trackPublic(codigo, state.trackPin);
            onUpdate();
          } catch (error) {
            showToast(error instanceof Error ? error.message : 'Error al cancelar.', 'err');
          }
        }}
      >
        <p>
          Esta acción cancelará la solicitud <strong class="mono">${codigo}</strong> y notificará al
          área de compras.
        </p>
        ${renderTextareaField({
          id: 'public-cancel-reason',
          label: 'Motivo de cancelación',
          required: true,
          value: motivo,
          error: errText || undefined,
          placeholder: 'Explica por qué ya no se requiere (mínimo 10 caracteres)',
          onInput: (val) => {
            motivo = val;
          },
        })}
        <div class="row-actions">
          <button type="button" class="btn btn-secondary" @click=${() => closeModal()}>Volver</button>
          <button type="submit" class="btn btn-danger">Confirmar cancelación</button>
        </div>
      </form>
    `;
    openModal('Cancelar solicitud', renderBody());
  }

  const res = state.trackResult;

  return html`
    <section class="stack-md" aria-labelledby="track-heading">
      <header>
        <h1 id="track-heading">Consultar Estado de Solicitud</h1>
        <p class="muted">
          Ingresa tu código y PIN de 4 dígitos. Por privacidad, la vista pública solo muestra el
          progreso del trámite y no expone datos personales sensibles.
        </p>
      </header>

      <form class="card stack-md" novalidate @submit=${handleTrack}>
        <div class="grid-2">
          ${renderInputField({
            id: 'track-codigo',
            label: 'Número de solicitud',
            required: true,
            value: state.trackCodigo,
            placeholder: 'SOL-DEMO001',
            onInput: (val) => {
              state.trackCodigo = val.toUpperCase();
            },
          })}
          ${renderInputField({
            id: 'track-pin',
            label: 'PIN (4 dígitos)',
            required: true,
            inputmode: 'numeric',
            maxlength: 4,
            value: state.trackPin,
            placeholder: '0000',
            onInput: (val) => {
              state.trackPin = val.replace(/\D/g, '').slice(0, 4);
            },
          })}
        </div>
        ${state.trackError
          ? html`<div class="alert alert-danger" role="alert">${state.trackError}</div>`
          : ''}
        <div>
          <button type="submit" class="btn btn-primary" ?disabled=${state.trackLoading}>
            ${state.trackLoading ? 'Consultando...' : 'Consultar avance'}
          </button>
        </div>
      </form>

      ${state.trackCodigo === '' && !res
        ? html`
            <p class="field-hint">
              Ejemplo local para pruebas: código <span class="mono">SOL-DEMO001</span> con PIN
              <span class="mono">4821</span>.
            </p>
          `
        : ''}

      ${res
        ? (() => {
            const progressPct = calculatePublicTrackProgress(res.etapaPublica, res.estado);
            return html`
            <article class="card stack-md" aria-label="Resultado de consulta">
              <div class="section-header">
                <div>
                  <h2 class="mono">${res.codigo}</h2>
                  <p class="muted">
                    Solicitante: ${res.solicitantePrimerNombre} · Área: ${res.area} · Radicada:
                    ${res.createdAt}
                  </p>
                </div>
                <span
                  class="badge ${res.estado === 'cancelada'
                    ? 'badge-danger'
                    : res.estado === 'completada'
                      ? 'badge-success'
                      : 'badge-info'}"
                >
                  ${res.estado === 'cancelada'
                    ? 'Cancelada'
                    : res.estado === 'completada'
                      ? 'Completada'
                      : `Etapa ${res.etapaPublica} de ${PUBLIC_TRACK_STAGES.length}: ${res.etapaPublicaLabel}`}
                </span>
              </div>

              ${res.estado === 'cancelada'
                ? html`<div class="alert alert-danger">
                    <strong>Motivo de cancelación:</strong> ${res.motivoCancelacion ?? 'No especificado'}
                  </div>`
                : ''}

              <div class="card-subtle">
                <strong>Ítems solicitados</strong>
                <ul>
                  ${res.items.map(
                    (it) => html`<li>${it.cantidad}x ${it.descripcion} (${it.motivo})</li>`
                  )}
                </ul>
              </div>

              <div class="stack-sm">
                <div class="track-progress-header">
                  <strong>Línea de tiempo del requerimiento</strong>
                  <span>${progressPct}%</span>
                </div>
                <div
                  class="progress-bar"
                  role="progressbar"
                  aria-label="Progreso de la solicitud"
                  aria-valuemin="0"
                  aria-valuemax="100"
                  aria-valuenow=${String(progressPct)}
                >
                  <div class="progress-fill" style="width:${progressPct}%"></div>
                </div>
                <ol class="track-timeline" aria-label="Etapas del proceso">
                  ${PUBLIC_TRACK_STAGES.map((st) => {
                    const done = res.estado === 'completada' || st.id < res.etapaPublica;
                    const active = st.id === res.etapaPublica && res.estado === 'en_curso';
                    const cancelledHere = st.id === res.etapaPublica && res.estado === 'cancelada';
                    const stageClass = done ? 'is-done' : active ? 'is-active' : 'is-pending';
                    const badgeClass = done
                      ? 'badge-success'
                      : active
                        ? 'badge-info'
                        : cancelledHere
                          ? 'badge-danger'
                          : 'badge-neutral';
                    const statusLabel = done
                      ? 'Completada'
                      : active
                        ? 'En curso'
                        : cancelledHere
                          ? 'Cancelada aquí'
                          : 'Pendiente';

                    return html`
                      <li
                        class="track-stage ${stageClass}"
                        aria-current=${active ? 'step' : 'false'}
                      >
                        <span class="track-marker" aria-hidden="true">${done ? '✓' : st.id}</span>
                        <div class="track-stage-body">
                          <span class="track-stage-title">${st.id}. ${st.label}</span>
                          <span class="badge ${badgeClass}">${statusLabel}</span>
                        </div>
                      </li>
                    `;
                  })}
                </ol>
              </div>

              ${res.estado === 'en_curso'
                ? html`<div>
                    <button
                      type="button"
                      class="btn btn-danger btn-sm"
                      @click=${() => openCancelDialog(res.codigo)}
                    >
                      Cancelar solicitud
                    </button>
                  </div>`
                : ''}
            </article>
          `;
          })()
        : ''}
    </section>
  `;
}
