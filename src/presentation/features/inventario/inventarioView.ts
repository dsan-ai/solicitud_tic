import { html, type TemplateResult } from 'lit-html';
import { activoCreateSchema } from '../../../application/schemas/validation';
import type {
  ActivoTIC,
  AssetLifecycleState,
  BandejaPendienteItem,
  CentroCosto,
  Empresa,
  UserSession,
} from '../../../domain/entities/types';
import { hasPermission } from '../../../domain/permissions/roles';
import type { AppContainer } from '../../../domain/ports/repositories';
import { ASSET_LIFECYCLE_META, clasificarTipoEquipo } from '../../../domain/rules/lifecycle';
import {
  calculateLinearDepreciation,
  calculateWarrantyStatus,
  formatCOP,
} from '../../../domain/rules/pricing';
import { renderInputField, renderSelectField, renderTextareaField } from '../../components/fields';
import { closeModal, openModal } from '../../components/modal';
import { showToast } from '../../components/toast';

export interface InventarioViewState {
  loaded: boolean;
  activos: readonly ActivoTIC[];
  bandeja: readonly BandejaPendienteItem[];
  empresas: readonly Empresa[];
  centrosCosto: readonly CentroCosto[];
  filterEmpresa: string;
  filterEstado: string;
  search: string;
}

export function createInventarioState(): InventarioViewState {
  return {
    loaded: false,
    activos: [],
    bandeja: [],
    empresas: [],
    centrosCosto: [],
    filterEmpresa: '',
    filterEstado: '',
    search: '',
  };
}

export function renderInventarioView(options: {
  readonly state: InventarioViewState;
  readonly container: AppContainer;
  readonly session: UserSession;
  readonly onUpdate: () => void;
}): TemplateResult {
  const { state, container, session, onUpdate } = options;

  async function reload(): Promise<void> {
    const [activos, bandeja, empresas, ccs] = await Promise.all([
      container.activos.listAll(),
      container.remisiones.getBandejaPendientes(),
      container.catalogs.listEmpresas(),
      container.catalogs.listCentrosCosto(),
    ]);
    state.activos = activos;
    state.bandeja = bandeja;
    state.empresas = empresas;
    state.centrosCosto = ccs;
    onUpdate();
  }

  if (!state.loaded) {
    state.loaded = true;
    void reload();
  }

  const canCreate = hasPermission(session, 'inventario:create');
  const canEditCritical = hasPermission(session, 'inventario:edit_critical');
  const canBaja = hasPermission(session, 'inventario:baja');

  function nextConsecutivoFor(empresaNombre: string): string {
    const emp = state.empresas.find((e) => e.nombre === empresaNombre);
    const prefix = emp?.prefijoInventario ?? 'ACT';
    const nextNum = (emp?.consecutivoActual ?? state.activos.length) + 1;
    return `${prefix}-000-${nextNum}`;
  }

  function openRegisterModal(fromBandeja?: BandejaPendienteItem): void {
    const empresaDef = fromBandeja?.empresa || (state.empresas[0]?.nombre ?? '');
    const draft = {
      codigoInventario: nextConsecutivoFor(empresaDef),
      placaActivoFijo: '',
      serial: fromBandeja?.serial ?? '',
      tipoRegistro: clasificarTipoEquipo(fromBandeja?.descripcion ?? 'Computador Portátil'),
      activoPadreId: null as string | null,
      tipoEquipo: fromBandeja?.descripcion ?? '',
      marcaModelo: '',
      estadoCicloVida: (fromBandeja ? 'asignado' : 'en_bodega') as AssetLifecycleState,
      condicionFisica: 'nuevo' as ActivoTIC['condicionFisica'],
      empresa: empresaDef,
      sede: fromBandeja?.sede ?? (state.empresas[0]?.sedes[0] ?? ''),
      centroCosto:
        fromBandeja?.centroCosto ??
        (state.centrosCosto[0] ? `${state.centrosCosto[0].codigo} ${state.centrosCosto[0].nombre}` : ''),
      numeroFactura: '',
      fechaAdquisicion: fromBandeja?.fechaEntrega ?? new Date().toISOString().slice(0, 10),
      costoAdquisicion: 0,
      valorResidual: 0,
      vidaUtilMeses: 36,
      garantiaMeses: 24,
      responsableNombre: fromBandeja?.destinatarioNombre ?? 'Bodega TIC',
      responsableCedula: '00000000',
      responsableCargo: 'Colaborador',
      responsableArea: 'Operaciones',
      procesador: 'NO APLICA',
      ram: 'NO APLICA',
      disco: 'NO APLICA',
      hostname: '',
      macWifi: 'NO APLICA',
      macEth: 'NO APLICA',
      ipWifi: 'DHCP',
      ipEth: 'NO APLICA',
      sistemaOperativo: 'Windows 11 Pro',
      softwareTexto: 'Suite Ofimática, Navegador Corporativo, Antivirus EDR',
      licenciaTipo: 'Corporativa',
      observaciones: 'Registro inicial en plataforma ITAM.',
    };
    let formError = '';

    const renderForm = (): void => {
      const empObj = state.empresas.find((e) => e.nombre === draft.empresa);
      const sedes = empObj?.sedes ?? [];
      openModal(
        fromBandeja
          ? `Registrar en Inventario desde Remisión ${fromBandeja.numeroRemision}`
          : 'Registrar Activo TIC en Inventario',
        html`
          <form
            class="stack-md"
            novalidate
            @submit=${async (ev: Event) => {
              ev.preventDefault();
              const softwareInstalado = draft.softwareTexto
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean);
              const parsed = activoCreateSchema.safeParse({
                ...draft,
                solicitudId: fromBandeja?.solicitudId ?? null,
                ocId: fromBandeja?.ocId ?? null,
                remisionItemId: fromBandeja?.remisionItemId ?? null,
                softwareInstalado,
              });
              if (!parsed.success) {
                formError = parsed.error.issues[0]?.message ?? 'Datos del activo inválidos.';
                renderForm();
                return;
              }
              try {
                await container.activos.register(parsed.data, session);
                closeModal();
                showToast('Activo registrado en inventario', 'ok');
                await reload();
              } catch (err) {
                formError = err instanceof Error ? err.message : 'Error registrando activo.';
                renderForm();
              }
            }}
          >
            ${formError ? html`<div class="alert alert-danger">${formError}</div>` : ''}

            <fieldset class="fieldset-clean stack-sm">
              <legend>Identificación y Datos Contables</legend>
              <div class="grid-3">
                ${renderInputField({
                  id: 'act-cod',
                  label: 'Consecutivo TIC',
                  required: true,
                  value: draft.codigoInventario,
                  onInput: (v) => {
                    draft.codigoInventario = v;
                  },
                })}
                ${renderInputField({
                  id: 'act-af',
                  label: 'Placa Activo Fijo',
                  value: draft.placaActivoFijo,
                  placeholder: 'AF-2026-001',
                  onInput: (v) => {
                    draft.placaActivoFijo = v;
                  },
                })}
                ${renderInputField({
                  id: 'act-ser',
                  label: 'Serial único',
                  required: true,
                  value: draft.serial,
                  readonly: Boolean(fromBandeja?.serial),
                  onInput: (v) => {
                    draft.serial = v;
                  },
                })}
                ${renderInputField({
                  id: 'act-tipo',
                  label: 'Tipo de equipo',
                  required: true,
                  value: draft.tipoEquipo,
                  onInput: (v) => {
                    draft.tipoEquipo = v;
                  },
                })}
                ${renderInputField({
                  id: 'act-marca',
                  label: 'Marca / Modelo',
                  required: true,
                  value: draft.marcaModelo,
                  onInput: (v) => {
                    draft.marcaModelo = v;
                  },
                })}
                ${renderSelectField({
                  id: 'act-estado',
                  label: 'Estado Ciclo de Vida',
                  required: true,
                  value: draft.estadoCicloVida,
                  options: (Object.keys(ASSET_LIFECYCLE_META) as AssetLifecycleState[])
                    .filter((k) => k !== 'dado_de_baja')
                    .map((k) => ({ value: k, label: ASSET_LIFECYCLE_META[k].label })),
                  onChange: (v) => {
                    draft.estadoCicloVida = v as AssetLifecycleState;
                  },
                })}
                ${renderSelectField({
                  id: 'act-emp',
                  label: 'Empresa',
                  required: true,
                  value: draft.empresa,
                  options: state.empresas.map((e) => ({ value: e.nombre, label: e.nombre })),
                  onChange: (v) => {
                    draft.empresa = v;
                    draft.codigoInventario = nextConsecutivoFor(v);
                    draft.sede = state.empresas.find((e) => e.nombre === v)?.sedes[0] ?? '';
                    renderForm();
                  },
                })}
                ${renderSelectField({
                  id: 'act-sede',
                  label: 'Sede',
                  required: true,
                  value: draft.sede,
                  options: sedes.map((s) => ({ value: s, label: s })),
                  onChange: (v) => {
                    draft.sede = v;
                  },
                })}
                ${renderInputField({
                  id: 'act-cc',
                  label: 'Centro de Costos',
                  required: true,
                  value: draft.centroCosto,
                  onInput: (v) => {
                    draft.centroCosto = v;
                  },
                })}
                ${renderInputField({
                  id: 'act-fac',
                  label: 'N° Factura',
                  value: draft.numeroFactura,
                  onInput: (v) => {
                    draft.numeroFactura = v;
                  },
                })}
                ${renderInputField({
                  id: 'act-fadq',
                  label: 'Fecha adquisición',
                  type: 'date',
                  required: true,
                  value: draft.fechaAdquisicion,
                  onInput: (v) => {
                    draft.fechaAdquisicion = v;
                  },
                })}
                ${renderInputField({
                  id: 'act-gar',
                  label: 'Garantía (meses)',
                  type: 'number',
                  min: 0,
                  value: draft.garantiaMeses,
                  onInput: (v) => {
                    draft.garantiaMeses = Number(v) || 0;
                  },
                })}
                ${renderInputField({
                  id: 'act-costo',
                  label: 'Costo Adquisición (COP)',
                  type: 'number',
                  min: 0,
                  value: draft.costoAdquisicion,
                  onInput: (v) => {
                    draft.costoAdquisicion = Number(v) || 0;
                  },
                })}
                ${renderInputField({
                  id: 'act-res',
                  label: 'Valor Residual (COP)',
                  type: 'number',
                  min: 0,
                  value: draft.valorResidual,
                  onInput: (v) => {
                    draft.valorResidual = Number(v) || 0;
                  },
                })}
                ${renderInputField({
                  id: 'act-vida',
                  label: 'Vida Útil (meses)',
                  type: 'number',
                  min: 1,
                  value: draft.vidaUtilMeses,
                  onInput: (v) => {
                    draft.vidaUtilMeses = Number(v) || 36;
                  },
                })}
              </div>
            </fieldset>

            <fieldset class="fieldset-clean stack-sm">
              <legend>Responsable y Especificaciones Técnicas</legend>
              <div class="grid-2">
                ${renderInputField({
                  id: 'act-rnom',
                  label: 'Responsable / Custodio',
                  required: true,
                  value: draft.responsableNombre,
                  onInput: (v) => {
                    draft.responsableNombre = v;
                  },
                })}
                ${renderInputField({
                  id: 'act-rced',
                  label: 'Documento responsable',
                  required: true,
                  value: draft.responsableCedula,
                  onInput: (v) => {
                    draft.responsableCedula = v;
                  },
                })}
                ${renderInputField({
                  id: 'act-rcar',
                  label: 'Cargo',
                  required: true,
                  value: draft.responsableCargo,
                  onInput: (v) => {
                    draft.responsableCargo = v;
                  },
                })}
                ${renderInputField({
                  id: 'act-rarea',
                  label: 'Área',
                  required: true,
                  value: draft.responsableArea,
                  onInput: (v) => {
                    draft.responsableArea = v;
                  },
                })}
                ${renderInputField({
                  id: 'act-proc',
                  label: 'Procesador',
                  value: draft.procesador,
                  onInput: (v) => {
                    draft.procesador = v;
                  },
                })}
                ${renderInputField({
                  id: 'act-ram',
                  label: 'RAM',
                  value: draft.ram,
                  onInput: (v) => {
                    draft.ram = v;
                  },
                })}
                ${renderInputField({
                  id: 'act-disco',
                  label: 'Almacenamiento',
                  value: draft.disco,
                  onInput: (v) => {
                    draft.disco = v;
                  },
                })}
                ${renderInputField({
                  id: 'act-host',
                  label: 'Hostname',
                  value: draft.hostname,
                  onInput: (v) => {
                    draft.hostname = v;
                  },
                })}
                ${renderInputField({
                  id: 'act-so',
                  label: 'Sistema Operativo',
                  value: draft.sistemaOperativo,
                  onInput: (v) => {
                    draft.sistemaOperativo = v;
                  },
                })}
                ${renderInputField({
                  id: 'act-lic',
                  label: 'Tipo de Licencia (SAM)',
                  value: draft.licenciaTipo,
                  onInput: (v) => {
                    draft.licenciaTipo = v;
                  },
                })}
              </div>
              ${renderTextareaField({
                id: 'act-obs',
                label: 'Observaciones',
                value: draft.observaciones,
                onInput: (v) => {
                  draft.observaciones = v;
                },
              })}
            </fieldset>

            <div class="row-actions">
              <button type="button" class="btn btn-secondary" @click=${() => closeModal()}>
                Cancelar
              </button>
              <button type="submit" class="btn btn-primary">Guardar en Inventario</button>
            </div>
          </form>
        `
      );
    };
    renderForm();
  }

  function openEditStateModal(activo: ActivoTIC): void {
    let nextState: AssetLifecycleState = activo.estadoCicloVida;
    let responsableNombre = activo.responsableNombre;
    let responsableCedula = activo.responsableCedula;
    let responsableCargo = activo.responsableCargo;
    let responsableArea = activo.responsableArea;
    let placaActivoFijo = activo.placaActivoFijo;
    let motivo = '';
    let formError = '';

    const renderEdit = (): void => {
      const stateOpts = (Object.keys(ASSET_LIFECYCLE_META) as AssetLifecycleState[]).filter(
        (st) => st !== 'dado_de_baja' || canBaja
      );
      openModal(
        `Gestionar Activo ${activo.codigoInventario}`,
        html`
          <form
            class="stack-md"
            novalidate
            @submit=${async (ev: Event) => {
              ev.preventDefault();
              try {
                if (nextState !== activo.estadoCicloVida) {
                  await container.activos.changeLifecycleState(activo.id, nextState, motivo, session);
                }
                if (canEditCritical) {
                  await container.activos.updateCritical(
                    activo.id,
                    {
                      placaActivoFijo,
                      responsableNombre,
                      responsableCedula,
                      responsableCargo,
                      responsableArea,
                    },
                    session
                  );
                }
                closeModal();
                showToast('Activo actualizado', 'ok');
                await reload();
              } catch (err) {
                formError = err instanceof Error ? err.message : 'Error actualizando activo.';
                renderEdit();
              }
            }}
          >
            ${formError ? html`<div class="alert alert-danger">${formError}</div>` : ''}
            <div class="grid-2">
              ${renderSelectField({
                id: 'edit-act-estado',
                label: 'Estado del Ciclo de Vida',
                required: true,
                value: nextState,
                options: stateOpts.map((k) => ({ value: k, label: ASSET_LIFECYCLE_META[k].label })),
                onChange: (v) => {
                  nextState = v as AssetLifecycleState;
                },
              })}
              ${renderInputField({
                id: 'edit-act-af',
                label: 'Placa Activo Fijo',
                value: placaActivoFijo,
                readonly: !canEditCritical,
                onInput: (v) => {
                  placaActivoFijo = v;
                },
              })}
              ${renderInputField({
                id: 'edit-act-rnom',
                label: 'Responsable actual',
                value: responsableNombre,
                readonly: !canEditCritical,
                onInput: (v) => {
                  responsableNombre = v;
                },
              })}
              ${renderInputField({
                id: 'edit-act-rced',
                label: 'Documento',
                value: responsableCedula,
                readonly: !canEditCritical,
                onInput: (v) => {
                  responsableCedula = v;
                },
              })}
              ${renderInputField({
                id: 'edit-act-rcar',
                label: 'Cargo',
                value: responsableCargo,
                readonly: !canEditCritical,
                onInput: (v) => {
                  responsableCargo = v;
                },
              })}
              ${renderInputField({
                id: 'edit-act-rarea',
                label: 'Área',
                value: responsableArea,
                readonly: !canEditCritical,
                onInput: (v) => {
                  responsableArea = v;
                },
              })}
            </div>
            ${renderInputField({
              id: 'edit-act-mot',
              label: 'Motivo de cambio de estado / reasignación',
              value: motivo,
              onInput: (v) => {
                motivo = v;
              },
            })}
            <div class="row-actions">
              <button type="button" class="btn btn-secondary" @click=${() => closeModal()}>
                Cancelar
              </button>
              <button type="submit" class="btn btn-primary">Guardar cambios</button>
            </div>
          </form>
        `
      );
    };
    renderEdit();
  }

  const q = state.search.trim().toLowerCase();
  const filteredActivos = state.activos.filter((a) => {
    if (state.filterEmpresa && a.empresa !== state.filterEmpresa) return false;
    if (state.filterEstado && a.estadoCicloVida !== state.filterEstado) return false;
    if (!q) return true;
    return (
      a.codigoInventario.toLowerCase().includes(q) ||
      a.serial.toLowerCase().includes(q) ||
      a.tipoEquipo.toLowerCase().includes(q) ||
      a.responsableNombre.toLowerCase().includes(q) ||
      a.placaActivoFijo.toLowerCase().includes(q)
    );
  });

  return html`
    <section class="stack-md" aria-labelledby="inv-title">
      <div class="section-header">
        <div>
          <h1 id="inv-title">Inventario TIC y Gestión de Activos (ITAM)</h1>
          <p class="muted">
            Control completo de ciclo de vida, garantías, depreciación lineal, centros de costos y
            actas.
          </p>
        </div>
        <div class="row-actions">
          ${canCreate
            ? html`
                <button
                  type="button"
                  class="btn btn-primary btn-sm"
                  @click=${() => openRegisterModal()}
                >
                  Registrar activo manual
                </button>
              `
            : ''}
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            @click=${async () => {
              const { exportInventarioExcel } = await import(
                '../../../infrastructure/documents/excelExporter'
              );
              await exportInventarioExcel(filteredActivos);
              showToast('Inventario exportado a Excel', 'ok');
            }}
          >
            Exportar Excel
          </button>
        </div>
      </div>

      <div class="grid-kpi">
        <div class="kpi-card">
          <p class="kpi-value">${state.activos.length}</p>
          <p class="kpi-label">Activos Registrados</p>
        </div>
        <div class="kpi-card">
          <p class="kpi-value">${state.bandeja.length}</p>
          <p class="kpi-label">Bandeja Pendiente</p>
          <p class="kpi-sub">Recibidos en remisión</p>
        </div>
        <div class="kpi-card">
          <p class="kpi-value">
            ${state.activos.filter((a) => a.estadoCicloVida === 'asignado').length}
          </p>
          <p class="kpi-label">Asignados en Operación</p>
        </div>
        <div class="kpi-card">
          <p class="kpi-value">
            ${state.activos.filter((a) => {
              const w = calculateWarrantyStatus(a.fechaAdquisicion, a.garantiaMeses);
              return w.status === 'por_vencer' || w.status === 'vencida';
            }).length}
          </p>
          <p class="kpi-label">Garantías Vencidas / Próximas</p>
        </div>
      </div>

      ${state.bandeja.length > 0
        ? html`
            <section class="card stack-sm" aria-labelledby="bandeja-title">
              <div class="section-header">
                <h2 id="bandeja-title">Bandeja de Entrada — Equipos por Dar de Alta (${state.bandeja.length})</h2>
              </div>
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Solicitud</th>
                      <th>Remisión</th>
                      <th>Equipo</th>
                      <th>Serial</th>
                      <th>Destinatario</th>
                      <th>Días en Bodega</th>
                      <th>Acción</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${state.bandeja.map(
                      (row) => html`
                        <tr>
                          <td class="mono">${row.solicitudCodigo}</td>
                          <td class="mono">${row.numeroRemision}</td>
                          <td>${row.descripcion}</td>
                          <td class="mono">${row.serial}</td>
                          <td>${row.destinatarioNombre}</td>
                          <td>${row.diasEnBodega} d</td>
                          <td>
                            ${canCreate
                              ? html`
                                  <button
                                    type="button"
                                    class="btn btn-primary btn-sm"
                                    @click=${() => openRegisterModal(row)}
                                  >
                                    Registrar a Inventario
                                  </button>
                                `
                              : html`<span class="muted">Solo lectura</span>`}
                          </td>
                        </tr>
                      `
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          `
        : ''}

      <section class="card stack-md" aria-labelledby="inv-table-title">
        <div class="section-header">
          <h2 id="inv-table-title">Inventario General (${filteredActivos.length})</h2>
        </div>

        <div class="grid-3">
          ${renderInputField({
            id: 'inv-search',
            label: 'Buscar consecutivo, serial, placa o responsable',
            value: state.search,
            placeholder: 'Ej: EDM-000-101 o SN-EDM',
            onInput: (v) => {
              state.search = v;
              onUpdate();
            },
          })}
          ${renderSelectField({
            id: 'inv-emp',
            label: 'Empresa',
            value: state.filterEmpresa,
            placeholderOption: 'Todas las empresas',
            options: state.empresas.map((e) => ({ value: e.nombre, label: e.nombre })),
            onChange: (v) => {
              state.filterEmpresa = v;
              onUpdate();
            },
          })}
          ${renderSelectField({
            id: 'inv-estado',
            label: 'Estado Ciclo de Vida',
            value: state.filterEstado,
            placeholderOption: 'Todos los estados',
            options: (Object.keys(ASSET_LIFECYCLE_META) as AssetLifecycleState[]).map((k) => ({
              value: k,
              label: ASSET_LIFECYCLE_META[k].label,
            })),
            onChange: (v) => {
              state.filterEstado = v;
              onUpdate();
            },
          })}
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Código / Placa</th>
                <th>Serial</th>
                <th>Equipo / Marca</th>
                <th>Estado ITAM</th>
                <th>Empresa / Centro Costo</th>
                <th>Responsable</th>
                <th>Garantía</th>
                <th>Valor en Libros</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              ${filteredActivos.map((a) => {
                const meta = ASSET_LIFECYCLE_META[a.estadoCicloVida];
                const war = calculateWarrantyStatus(a.fechaAdquisicion, a.garantiaMeses);
                const dep = calculateLinearDepreciation(
                  a.costoAdquisicion,
                  a.valorResidual,
                  a.vidaUtilMeses,
                  a.fechaAdquisicion
                );
                return html`
                  <tr>
                    <td>
                      <strong class="mono">${a.codigoInventario}</strong>
                      <div class="muted mono">${a.placaActivoFijo || 'Sin placa AF'}</div>
                    </td>
                    <td class="mono">${a.serial}</td>
                    <td>
                      <strong>${a.tipoEquipo}</strong>
                      <div class="muted">${a.marcaModelo}</div>
                    </td>
                    <td><span class="badge badge-${meta.tone}">${meta.label}</span></td>
                    <td>
                      ${a.empresa}
                      <div class="muted">${a.centroCosto}</div>
                    </td>
                    <td>
                      ${a.responsableNombre}
                      <div class="muted">${a.responsableArea}</div>
                    </td>
                    <td>
                      <span
                        class="badge ${war.status === 'vigente'
                          ? 'badge-success'
                          : war.status === 'por_vencer'
                            ? 'badge-warning'
                            : war.status === 'vencida'
                              ? 'badge-danger'
                              : 'badge-neutral'}"
                      >
                        ${war.fechaVencimiento ?? 'Sin garantía'}
                      </span>
                    </td>
                    <td>${formatCOP(dep.valorEnLibros)}</td>
                    <td>
                      <div class="row-actions">
                        <button
                          type="button"
                          class="btn btn-secondary btn-sm"
                          @click=${async () => {
                            const { generateActaEntregaPdf } = await import(
                              '../../../infrastructure/documents/pdfGenerator'
                            );
                            await generateActaEntregaPdf(a);
                            showToast('Acta de entrega descargada', 'ok');
                          }}
                        >
                          Acta PDF
                        </button>
                        ${canEditCritical || canBaja
                          ? html`
                              <button
                                type="button"
                                class="btn btn-primary btn-sm"
                                @click=${() => openEditStateModal(a)}
                              >
                                Gestionar
                              </button>
                            `
                          : ''}
                      </div>
                    </td>
                  </tr>
                `;
              })}
            </tbody>
          </table>
        </div>
      </section>
    </section>
  `;
}
