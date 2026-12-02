import { html, type TemplateResult } from 'lit-html';
import { live } from 'lit-html/directives/live.js';
import {
  empresaSaveSchema,
  equipoCatalogoSaveSchema,
  proveedorSaveSchema,
  roleSaveSchema,
  userAccessSaveSchema,
} from '../../../application/schemas/validation';
import {
  resolveEmpresaDesign,
  type AuditEntry,
  type Empresa,
  type EquipoCatalogo,
  type ManagedUser,
  type Proveedor,
  type UserSession,
} from '../../../domain/entities/types';
import {
  ADMIN_TAB_ORDER,
  ADMIN_TAB_PERMISSIONS,
  ALL_PERMISSION_IDS,
  canAccessAdminTab,
  canManageAdminTab,
  getAccessibleAdminTabs,
  getAllRoleDefinitions,
  getRoleDefinition,
  hasPermission,
  IMPLIED_MANAGE_BY_VIEW,
  IMPLIED_VIEW_BY_MANAGE,
  normalizeUserOverrides,
  PERMISSIONS_CATALOG,
  ROLE_IDS,
  type AdminTabId,
  type PermissionId,
  type RoleDefinition,
  type RoleId,
} from '../../../domain/permissions/roles';
import type { AppContainer } from '../../../domain/ports/repositories';
import { renderInputField, renderSelectField } from '../../components/fields';
import { renderCorporateFormatHeaderCard } from '../../components/formatHeader';
import { closeModal, openConfirmModal, openModal, updateModal } from '../../components/modal';
import { showToast } from '../../components/toast';

export interface AdminViewState {
  loaded: boolean;
  tab: AdminTabId;
  empresas: readonly Empresa[];
  equipos: readonly EquipoCatalogo[];
  proveedores: readonly Proveedor[];
  roles: readonly RoleDefinition[];
  users: readonly ManagedUser[];
  auditoria: readonly AuditEntry[];
  newEquipoNombre: string;
  newEquipoCat: EquipoCatalogo['categoria'];
  newProvNombre: string;
  newProvNit: string;
  newProvCorreo: string;
  newProvTelefono: string;
  newProvDireccion: string;
  formError: string;
}

const ADMIN_TAB_LABELS: Readonly<Record<AdminTabId, string>> = {
  empresas: 'Empresas y Consecutivos',
  equipos: 'Catálogo Equipos',
  proveedores: 'Proveedores',
  roles: 'Roles y Permisos (RBAC)',
  usuarios: 'Usuarios y Accesos',
  auditoria: 'Auditoría',
};

const ADMIN_BADGE_LABELS: Readonly<Record<AdminTabId, string>> = {
  empresas: 'Empresas',
  equipos: 'Equipos',
  proveedores: 'Proveedores',
  roles: 'Roles',
  usuarios: 'Usuarios',
  auditoria: 'Auditoría',
};

export function createAdminState(): AdminViewState {
  return {
    loaded: false,
    tab: 'empresas',
    empresas: [],
    equipos: [],
    proveedores: [],
    roles: [],
    users: [],
    auditoria: [],
    newEquipoNombre: '',
    newEquipoCat: 'principal',
    newProvNombre: '',
    newProvNit: '',
    newProvCorreo: '',
    newProvTelefono: '',
    newProvDireccion: '',
    formError: '',
  };
}

export function renderAdminView(options: {
  readonly state: AdminViewState;
  readonly container: AppContainer;
  readonly session: UserSession;
  readonly onUpdate: () => void;
  readonly onSessionRefresh?: () => Promise<void>;
}): TemplateResult {
  const { state, container, session, onUpdate, onSessionRefresh } = options;

  async function reload(): Promise<void> {
    const canLoadEmpresas = canAccessAdminTab(session, 'empresas');
    const canLoadEquipos = canAccessAdminTab(session, 'equipos');
    const canLoadProveedores = canAccessAdminTab(session, 'proveedores');
    const canLoadRoles =
      canAccessAdminTab(session, 'roles') || canAccessAdminTab(session, 'usuarios');
    const canLoadUsers = canAccessAdminTab(session, 'usuarios');
    const canLoadAudit = canAccessAdminTab(session, 'auditoria');

    const [empresas, equipos, proveedores, roles, users, auditoria] = await Promise.all([
      canLoadEmpresas ? container.catalogs.listEmpresas() : Promise.resolve([]),
      canLoadEquipos ? container.catalogs.listEquiposCatalogo() : Promise.resolve([]),
      canLoadProveedores ? container.catalogs.listProveedores() : Promise.resolve([]),
      canLoadRoles ? container.catalogs.listRoles() : Promise.resolve([]),
      canLoadUsers ? container.catalogs.listUsers(session) : Promise.resolve([]),
      canLoadAudit ? container.audit.listAll() : Promise.resolve([]),
    ]);
    state.empresas = empresas;
    state.equipos = equipos;
    state.proveedores = proveedores;
    state.roles = roles;
    state.users = users;
    state.auditoria = auditoria;
    onUpdate();
  }

  if (!state.loaded) {
    state.loaded = true;
    void reload();
  }

  const accessibleTabs = getAccessibleAdminTabs(session);
  if (accessibleTabs.length === 0) {
    return html`
      <section class="card stack-md" aria-labelledby="admin-forbidden-heading">
        <h1 id="admin-forbidden-heading">Parametrización y Auditoría</h1>
        <div class="alert alert-danger" role="alert">
          No cuentas con permisos habilitados para acceder a ninguna subopción de este módulo.
        </div>
      </section>
    `;
  }

  const activeTab: AdminTabId = accessibleTabs.includes(state.tab)
    ? state.tab
    : accessibleTabs[0]!;
  state.tab = activeTab;

  const canManageEmpresas = canManageAdminTab(session, 'empresas');
  const canManageEquipos = canManageAdminTab(session, 'equipos');
  const canManageProveedores = canManageAdminTab(session, 'proveedores');
  const canManageRoles = canManageAdminTab(session, 'roles');
  const canManageUsers = canManageAdminTab(session, 'usuarios');
  const rolesList = state.roles.length > 0 ? state.roles : getAllRoleDefinitions();

  function openEmpresaModal(existing?: Empresa): void {
    if (!canManageEmpresas) return;
    const isEdit = Boolean(existing);
    const title = isEdit ? 'Editar empresa y consecutivos' : 'Nueva empresa';
    const initialDesign = resolveEmpresaDesign(existing);
    const draft = {
      nombre: existing?.nombre ?? '',
      nit: existing?.nit ?? '',
      prefijoInventario: existing?.prefijoInventario ?? '',
      consecutivoActual: existing?.consecutivoActual ?? 0,
      garantiaDefectoMeses: existing?.garantiaDefectoMeses ?? 12,
      sedesText: existing ? existing.sedes.join(', ') : '',
      activo: existing?.activo ?? true,
      branding: {
        logoDataUrl: initialDesign.branding.logoDataUrl,
        colorPrimario: initialDesign.branding.colorPrimario,
        colorSecundario: initialDesign.branding.colorSecundario,
      },
      formatoMatriz: {
        codigo: initialDesign.formatoMatriz.codigo,
        fecha: initialDesign.formatoMatriz.fecha,
        version: initialDesign.formatoMatriz.version,
        pagina: initialDesign.formatoMatriz.pagina,
      },
      formatoOrdenCompra: {
        codigo: initialDesign.formatoOrdenCompra.codigo,
        fecha: initialDesign.formatoOrdenCompra.fecha,
        version: initialDesign.formatoOrdenCompra.version,
        pagina: initialDesign.formatoOrdenCompra.pagina,
      },
      formatoRequisicion: {
        codigo: initialDesign.formatoRequisicion.codigo,
        fecha: initialDesign.formatoRequisicion.fecha,
        version: initialDesign.formatoRequisicion.version,
        pagina: initialDesign.formatoRequisicion.pagina,
      },
    };
    let modalError = '';
    let saving = false;

    function handleLogoFileChange(ev: Event): void {
      const inputEl = ev.currentTarget as HTMLInputElement;
      const file = inputEl.files?.[0];
      if (!file) return;
      const allowedTypes = new Set(['image/png', 'image/jpeg', 'image/jpg']);
      if (!allowedTypes.has(file.type.toLowerCase())) {
        modalError = 'El logo debe estar en formato PNG o JPG.';
        refreshModal();
        return;
      }
      if (file.size > 500 * 1024) {
        modalError = 'El archivo del logo supera el tamaño máximo permitido de 500 KB.';
        refreshModal();
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          draft.branding.logoDataUrl = reader.result;
          modalError = '';
          refreshModal();
        }
      };
      reader.onerror = () => {
        modalError = 'No fue posible leer el archivo del logo.';
        refreshModal();
      };
      reader.readAsDataURL(file);
    }

    function renderColorField(opts: {
      readonly idPrefix: 'primario' | 'secundario';
      readonly label: string;
      readonly getValue: () => string;
      readonly setValue: (hex: string) => void;
    }): TemplateResult {
      const val = opts.getValue();
      const safeSwatch = /^#[0-9A-Fa-f]{6}$/.test(val.trim()) ? val.trim().toLowerCase() : '#1d4ed8';
      return html`
        <div class="field">
          <label class="field-label" for=${`modal-emp-color-${opts.idPrefix}-hex`}>
            ${opts.label}
          </label>
          <div class="color-picker-row">
            <input
              type="color"
              id=${`modal-emp-color-${opts.idPrefix}`}
              class="color-swatch-input"
              aria-label=${`Selector ${opts.label.toLowerCase()}`}
              .value=${live(safeSwatch)}
              @input=${(e: Event) => {
                opts.setValue((e.currentTarget as HTMLInputElement).value.toLowerCase());
                refreshModal();
              }}
            />
            <input
              type="text"
              id=${`modal-emp-color-${opts.idPrefix}-hex`}
              class="input mono"
              maxlength="7"
              placeholder="#1d4ed8"
              .value=${live(val)}
              @input=${(e: Event) => {
                const next = (e.currentTarget as HTMLInputElement).value.trim();
                opts.setValue(next);
                if (/^#[0-9A-Fa-f]{6}$/.test(next)) {
                  refreshModal();
                }
              }}
            />
          </div>
        </div>
      `;
    }

    function renderFormatoBlock(opts: {
      readonly legend: string;
      readonly prefix: 'mat' | 'oc' | 'req';
      readonly testId: string;
      readonly target: { codigo: string; fecha: string; version: string; pagina: string };
    }): TemplateResult {
      const { legend, prefix, testId, target } = opts;
      const codePlaceholder =
        prefix === 'mat'
          ? 'Ej: GTI-FO-014'
          : prefix === 'oc'
            ? 'Ej: GTI-FO-023'
            : 'Ej: GTI-FO-024';
      return html`
        <fieldset class="fieldset-clean stack-sm" data-testid=${testId}>
          <legend>${legend}</legend>
          <div class="grid-2">
            ${renderInputField({
              id: `modal-emp-${prefix}-codigo`,
              label: 'Código',
              placeholder: codePlaceholder,
              value: target.codigo,
              onInput: (v) => {
                target.codigo = v;
              },
            })}
            ${renderInputField({
              id: `modal-emp-${prefix}-fecha`,
              label: 'Fecha',
              type: 'date',
              value: target.fecha,
              onInput: (v) => {
                target.fecha = v;
              },
            })}
            ${renderInputField({
              id: `modal-emp-${prefix}-version`,
              label: 'Versión',
              placeholder: 'Ej: 01',
              value: target.version,
              onInput: (v) => {
                target.version = v;
              },
            })}
            ${renderInputField({
              id: `modal-emp-${prefix}-pagina`,
              label: 'Página',
              placeholder: 'Ej: 1 DE 1',
              value: target.pagina,
              onInput: (v) => {
                target.pagina = v;
              },
            })}
          </div>
        </fieldset>
      `;
    }

    const renderBody = (): TemplateResult => html`
      <form
        id="admin-empresa-form"
        class="stack-md"
        novalidate
        @submit=${(e: Event) => {
          e.preventDefault();
          void handleSave();
        }}
      >
        ${modalError ? html`<div class="alert alert-danger" role="alert">${modalError}</div>` : ''}
        <div class="grid-2">
          ${renderInputField({
            id: 'modal-emp-nombre',
            label: 'Nombre o razón social',
            required: true,
            value: draft.nombre,
            onInput: (v) => {
              draft.nombre = v;
            },
          })}
          ${renderInputField({
            id: 'modal-emp-nit',
            label: 'NIT',
            required: true,
            value: draft.nit,
            onInput: (v) => {
              draft.nit = v;
            },
          })}
          ${renderInputField({
            id: 'modal-emp-prefijo',
            label: 'Prefijo inventario',
            required: true,
            placeholder: 'Ej: EDM',
            value: draft.prefijoInventario,
            onInput: (v) => {
              draft.prefijoInventario = v.toUpperCase();
            },
          })}
          ${renderInputField({
            id: 'modal-emp-consecutivo',
            label: 'Consecutivo actual',
            type: 'number',
            inputmode: 'numeric',
            required: true,
            min: 0,
            value: draft.consecutivoActual,
            onInput: (v) => {
              draft.consecutivoActual = Number(v);
            },
          })}
          ${renderInputField({
            id: 'modal-emp-garantia',
            label: 'Garantía base (meses)',
            type: 'number',
            inputmode: 'numeric',
            required: true,
            min: 0,
            max: 120,
            value: draft.garantiaDefectoMeses,
            onInput: (v) => {
              draft.garantiaDefectoMeses = Number(v);
            },
          })}
          <div class="span-full">
            ${renderInputField({
              id: 'modal-emp-sedes',
              label: 'Sedes (separadas por coma)',
              required: true,
              placeholder: 'Ej: Sede Norte, Sede Centro',
              value: draft.sedesText,
              onInput: (v) => {
                draft.sedesText = v;
              },
            })}
          </div>
          <div class="span-full">
            <label class="checkbox-field" for="modal-emp-activo">
              <input
                type="checkbox"
                id="modal-emp-activo"
                .checked=${draft.activo}
                @change=${(e: Event) => {
                  draft.activo = (e.currentTarget as HTMLInputElement).checked;
                }}
              />
              <span>Empresa activa en el portal y catálogos</span>
            </label>
          </div>
        </div>

        <fieldset class="fieldset-clean stack-sm" data-testid="empresa-branding-block">
          <legend>Identidad visual y colores corporativos</legend>
          <div class="grid-2">
            <div class="span-full field">
              <label class="field-label" for="modal-emp-logo">
                Logo de la empresa (PNG o JPG, máx. 500 KB)
              </label>
              <input
                type="file"
                id="modal-emp-logo"
                class="input"
                accept="image/png,image/jpeg"
                @change=${handleLogoFileChange}
              />
              ${draft.branding.logoDataUrl
                ? html`
                    <div class="empresa-logo-preview-wrap">
                      <img
                        src=${draft.branding.logoDataUrl}
                        alt="Vista previa del logo corporativo"
                        class="empresa-logo-preview"
                        data-testid="empresa-logo-preview-img"
                      />
                      <button
                        type="button"
                        class="btn btn-secondary btn-sm"
                        data-testid="modal-emp-logo-clear"
                        @click=${() => {
                          draft.branding.logoDataUrl = '';
                          refreshModal();
                        }}
                      >
                        Quitar logo
                      </button>
                    </div>
                  `
                : html`<span class="field-hint">Sin logo cargado; los formatos usarán el prefijo corporativo.</span>`}
            </div>
            ${renderColorField({
              idPrefix: 'primario',
              label: 'Color corporativo primario',
              getValue: () => draft.branding.colorPrimario,
              setValue: (hex) => {
                draft.branding.colorPrimario = hex;
              },
            })}
            ${renderColorField({
              idPrefix: 'secundario',
              label: 'Color corporativo secundario',
              getValue: () => draft.branding.colorSecundario,
              setValue: (hex) => {
                draft.branding.colorSecundario = hex;
              },
            })}
          </div>
          ${renderCorporateFormatHeaderCard({
            title: 'VISTA PREVIA FORMATO CORPORATIVO',
            empresaNombre: draft.nombre || 'Nombre de la empresa',
            ...(draft.nit ? { nit: draft.nit } : {}),
            ...(draft.prefijoInventario ? { prefijo: draft.prefijoInventario } : {}),
            branding: draft.branding,
            formato: draft.formatoOrdenCompra,
            testId: 'empresa-branding-preview',
          })}
        </fieldset>

        ${renderFormatoBlock({
          legend: 'Codificación de Matriz',
          prefix: 'mat',
          testId: 'empresa-format-matriz-block',
          target: draft.formatoMatriz,
        })}

        ${renderFormatoBlock({
          legend: 'Codificación de Orden de Compra',
          prefix: 'oc',
          testId: 'empresa-format-oc-block',
          target: draft.formatoOrdenCompra,
        })}

        ${renderFormatoBlock({
          legend: 'Codificación de Requisición',
          prefix: 'req',
          testId: 'empresa-format-req-block',
          target: draft.formatoRequisicion,
        })}
      </form>
    `;

    const renderFooter = (): TemplateResult => html`
      <button type="button" class="btn btn-secondary" @click=${() => closeModal()}>Cancelar</button>
      <button
        type="button"
        class="btn btn-primary"
        data-testid="modal-save-btn"
        ?disabled=${saving}
        @click=${() => void handleSave()}
      >
        ${saving ? 'Guardando...' : isEdit ? 'Guardar cambios' : 'Crear empresa'}
      </button>
    `;

    const refreshModal = (): void => updateModal(title, renderBody(), renderFooter());

    async function handleSave(): Promise<void> {
      const sedes = draft.sedesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const parsed = empresaSaveSchema.safeParse({
        ...(existing ? { id: existing.id } : {}),
        nombre: draft.nombre,
        nit: draft.nit,
        prefijoInventario: draft.prefijoInventario,
        consecutivoActual: Number.isFinite(draft.consecutivoActual) ? draft.consecutivoActual : -1,
        garantiaDefectoMeses: Number.isFinite(draft.garantiaDefectoMeses)
          ? draft.garantiaDefectoMeses
          : -1,
        sedes,
        activo: draft.activo,
        branding: draft.branding,
        formatoMatriz: draft.formatoMatriz,
        formatoOrdenCompra: draft.formatoOrdenCompra,
        formatoRequisicion: draft.formatoRequisicion,
      });
      if (!parsed.success) {
        modalError = parsed.error.issues[0]?.message ?? 'Revisa los datos de la empresa.';
        refreshModal();
        return;
      }

      saving = true;
      modalError = '';
      refreshModal();
      try {
        await container.catalogs.saveEmpresa(parsed.data, session);
        closeModal();
        showToast(isEdit ? 'Empresa actualizada correctamente' : 'Empresa creada', 'ok');
        await reload();
      } catch (err) {
        modalError = err instanceof Error ? err.message : 'No fue posible guardar la empresa.';
        saving = false;
        refreshModal();
      }
    }

    openModal(title, renderBody(), renderFooter());
  }

  function openEquipoModal(existing: EquipoCatalogo): void {
    if (!canManageEquipos) return;
    const title = 'Editar ítem del catálogo de equipos';
    const draft = {
      nombre: existing.nombre,
      categoria: existing.categoria,
      activo: existing.activo,
    };
    let modalError = '';
    let saving = false;

    const renderBody = (): TemplateResult => html`
      <form
        id="admin-equipo-form"
        class="stack-md"
        novalidate
        @submit=${(e: Event) => {
          e.preventDefault();
          void handleSave();
        }}
      >
        ${modalError ? html`<div class="alert alert-danger" role="alert">${modalError}</div>` : ''}
        <div class="grid-2">
          ${renderInputField({
            id: 'modal-eq-nombre',
            label: 'Nombre del equipo o servicio',
            required: true,
            value: draft.nombre,
            onInput: (v) => {
              draft.nombre = v;
            },
          })}
          ${renderSelectField({
            id: 'modal-eq-categoria',
            label: 'Categoría',
            required: true,
            value: draft.categoria,
            options: [
              { value: 'principal', label: 'Equipo Principal' },
              { value: 'adicional', label: 'Periférico / Adicional' },
              { value: 'servicio', label: 'Servicio' },
            ],
            onChange: (v) => {
              draft.categoria = v as EquipoCatalogo['categoria'];
            },
          })}
          <div class="span-full">
            <label class="checkbox-field" for="modal-eq-activo">
              <input
                type="checkbox"
                id="modal-eq-activo"
                .checked=${draft.activo}
                @change=${(e: Event) => {
                  draft.activo = (e.currentTarget as HTMLInputElement).checked;
                }}
              />
              <span>Disponible en el catálogo de solicitudes</span>
            </label>
          </div>
        </div>
      </form>
    `;

    const renderFooter = (): TemplateResult => html`
      <button type="button" class="btn btn-secondary" @click=${() => closeModal()}>Cancelar</button>
      <button
        type="button"
        class="btn btn-primary"
        data-testid="modal-save-btn"
        ?disabled=${saving}
        @click=${() => void handleSave()}
      >
        ${saving ? 'Guardando...' : 'Guardar cambios'}
      </button>
    `;

    const refreshModal = (): void => updateModal(title, renderBody(), renderFooter());

    async function handleSave(): Promise<void> {
      const parsed = equipoCatalogoSaveSchema.safeParse({
        id: existing.id,
        nombre: draft.nombre,
        categoria: draft.categoria,
        activo: draft.activo,
      });
      if (!parsed.success) {
        modalError = parsed.error.issues[0]?.message ?? 'Revisa los datos del equipo.';
        refreshModal();
        return;
      }

      saving = true;
      modalError = '';
      refreshModal();
      try {
        await container.catalogs.saveEquipoCatalogo(parsed.data, session);
        closeModal();
        showToast('Equipo actualizado correctamente', 'ok');
        await reload();
      } catch (err) {
        modalError = err instanceof Error ? err.message : 'No fue posible actualizar el equipo.';
        saving = false;
        refreshModal();
      }
    }

    openModal(title, renderBody(), renderFooter());
  }

  function openProveedorModal(existing: Proveedor): void {
    if (!canManageProveedores) return;
    const title = 'Editar proveedor';
    const draft = {
      razonSocial: existing.razonSocial,
      nit: existing.nit,
      correo: existing.correo,
      telefono: existing.telefono,
      direccion: existing.direccion,
      activo: existing.activo,
    };
    let modalError = '';
    let saving = false;

    const renderBody = (): TemplateResult => html`
      <form
        id="admin-proveedor-form"
        class="stack-md"
        novalidate
        @submit=${(e: Event) => {
          e.preventDefault();
          void handleSave();
        }}
      >
        ${modalError ? html`<div class="alert alert-danger" role="alert">${modalError}</div>` : ''}
        <div class="grid-2">
          ${renderInputField({
            id: 'modal-prov-razon',
            label: 'Razón social',
            required: true,
            value: draft.razonSocial,
            onInput: (v) => {
              draft.razonSocial = v;
            },
          })}
          ${renderInputField({
            id: 'modal-prov-nit',
            label: 'NIT',
            required: true,
            value: draft.nit,
            onInput: (v) => {
              draft.nit = v;
            },
          })}
          ${renderInputField({
            id: 'modal-prov-correo',
            label: 'Correo electrónico',
            type: 'email',
            placeholder: 'ventas@proveedor.example',
            value: draft.correo,
            onInput: (v) => {
              draft.correo = v;
            },
          })}
          ${renderInputField({
            id: 'modal-prov-telefono',
            label: 'Teléfono',
            type: 'tel',
            value: draft.telefono,
            onInput: (v) => {
              draft.telefono = v;
            },
          })}
          <div class="span-full">
            ${renderInputField({
              id: 'modal-prov-direccion',
              label: 'Dirección',
              value: draft.direccion,
              onInput: (v) => {
                draft.direccion = v;
              },
            })}
          </div>
          <div class="span-full">
            <label class="checkbox-field" for="modal-prov-activo">
              <input
                type="checkbox"
                id="modal-prov-activo"
                .checked=${draft.activo}
                @change=${(e: Event) => {
                  draft.activo = (e.currentTarget as HTMLInputElement).checked;
                }}
              />
              <span>Proveedor activo</span>
            </label>
          </div>
        </div>
      </form>
    `;

    const renderFooter = (): TemplateResult => html`
      <button type="button" class="btn btn-secondary" @click=${() => closeModal()}>Cancelar</button>
      <button
        type="button"
        class="btn btn-primary"
        data-testid="modal-save-btn"
        ?disabled=${saving}
        @click=${() => void handleSave()}
      >
        ${saving ? 'Guardando...' : 'Guardar cambios'}
      </button>
    `;

    const refreshModal = (): void => updateModal(title, renderBody(), renderFooter());

    async function handleSave(): Promise<void> {
      const parsed = proveedorSaveSchema.safeParse({
        id: existing.id,
        razonSocial: draft.razonSocial,
        nit: draft.nit,
        correo: draft.correo,
        telefono: draft.telefono,
        direccion: draft.direccion,
        activo: draft.activo,
      });
      if (!parsed.success) {
        modalError = parsed.error.issues[0]?.message ?? 'Revisa los datos del proveedor.';
        refreshModal();
        return;
      }

      saving = true;
      modalError = '';
      refreshModal();
      try {
        await container.catalogs.saveProveedor(parsed.data, session);
        closeModal();
        showToast('Proveedor actualizado correctamente', 'ok');
        await reload();
      } catch (err) {
        modalError =
          err instanceof Error ? err.message : 'No fue posible actualizar el proveedor.';
        saving = false;
        refreshModal();
      }
    }

    openModal(title, renderBody(), renderFooter());
  }

  function openRoleModal(existing: RoleDefinition): void {
    if (!canManageRoles) return;
    const isAdmin = existing.id === 'admin';
    const roleLockedForActor = isAdmin && session.role !== 'admin';
    const title = `Editar rol y permisos: ${existing.label}`;
    const draft = {
      label: existing.label,
      description: existing.description,
      active: isAdmin ? true : existing.active,
      permissions: new Set<PermissionId>(isAdmin ? ALL_PERMISSION_IDS : existing.permissions),
    };
    let modalError = '';
    let saving = false;

    const groups = [...new Set(PERMISSIONS_CATALOG.map((p) => p.group))];

    const renderBody = (): TemplateResult => html`
      <form
        id="admin-role-form"
        class="stack-md"
        novalidate
        @submit=${(e: Event) => {
          e.preventDefault();
          void handleSave();
        }}
      >
        ${modalError ? html`<div class="alert alert-danger" role="alert">${modalError}</div>` : ''}
        ${isAdmin
          ? html`
              <div class="alert alert-info">
                El rol <strong>Administrador TIC</strong> conserva todos los permisos críticos y el
                estado activo para evitar bloqueos de administración.
              </div>
            `
          : ''}
        <div class="grid-2">
          ${renderInputField({
            id: 'modal-role-label',
            label: 'Nombre visible del rol',
            required: true,
            value: draft.label,
            readonly: roleLockedForActor,
            onInput: (v) => {
              draft.label = v;
            },
          })}
          ${renderInputField({
            id: 'modal-role-desc',
            label: 'Descripción',
            required: true,
            value: draft.description,
            readonly: roleLockedForActor,
            onInput: (v) => {
              draft.description = v;
            },
          })}
          <div class="span-full">
            <label class="checkbox-field" for="modal-role-activo">
              <input
                type="checkbox"
                id="modal-role-activo"
                .checked=${live(isAdmin ? true : draft.active)}
                ?disabled=${isAdmin || roleLockedForActor}
                @change=${(e: Event) => {
                  draft.active = (e.currentTarget as HTMLInputElement).checked;
                }}
              />
              <span>Rol activo en el sistema</span>
            </label>
          </div>
        </div>

        ${groups.map((groupName) => {
          const groupPerms = PERMISSIONS_CATALOG.filter((p) => p.group === groupName);
          return html`
            <fieldset class="fieldset-clean stack-sm">
              <legend>${groupName}</legend>
              <div class="permissions-grid">
                ${groupPerms.map((perm) => {
                  const actorLacksPerm =
                    session.role !== 'admin' && !hasPermission(session, perm.id);
                  return html`
                    <label class="checkbox-field" for=${`modal-role-perm-${perm.id}`}>
                      <input
                        type="checkbox"
                        id=${`modal-role-perm-${perm.id}`}
                        data-perm=${perm.id}
                        .checked=${live(isAdmin || draft.permissions.has(perm.id))}
                        ?disabled=${isAdmin || actorLacksPerm}
                        @change=${(e: Event) => {
                          const checked = (e.currentTarget as HTMLInputElement).checked;
                          if (checked) {
                            draft.permissions.add(perm.id);
                            const pairedView = IMPLIED_VIEW_BY_MANAGE[perm.id];
                            if (pairedView) {
                              draft.permissions.add(pairedView);
                            }
                          } else {
                            draft.permissions.delete(perm.id);
                            const pairedManage = IMPLIED_MANAGE_BY_VIEW[perm.id];
                            if (pairedManage) {
                              draft.permissions.delete(pairedManage);
                            }
                          }
                          refreshModal();
                        }}
                      />
                      <span>
                        ${perm.label}
                        ${perm.critical
                          ? html`<span class="badge badge-danger">Crítico</span>`
                          : ''}
                        <span class="muted mono">(${perm.id})</span>
                      </span>
                    </label>
                  `;
                })}
              </div>
            </fieldset>
          `;
        })}
      </form>
    `;

    const renderFooter = (): TemplateResult => html`
      <button type="button" class="btn btn-secondary" @click=${() => closeModal()}>Cancelar</button>
      <button
        type="button"
        class="btn btn-primary"
        data-testid="modal-save-btn"
        ?disabled=${saving || roleLockedForActor}
        @click=${() => void handleSave()}
      >
        ${saving ? 'Guardando...' : 'Guardar cambios'}
      </button>
    `;

    const refreshModal = (): void => updateModal(title, renderBody(), renderFooter());

    async function handleSave(): Promise<void> {
      const parsed = roleSaveSchema.safeParse({
        id: existing.id,
        label: draft.label,
        description: draft.description,
        active: isAdmin ? true : draft.active,
        permissions: isAdmin ? [...ALL_PERMISSION_IDS] : [...draft.permissions],
      });
      if (!parsed.success) {
        modalError = parsed.error.issues[0]?.message ?? 'Revisa los datos del rol.';
        refreshModal();
        return;
      }

      saving = true;
      modalError = '';
      refreshModal();
      try {
        await container.catalogs.saveRole(parsed.data, session);
        closeModal();
        showToast('Rol y permisos RBAC actualizados', 'ok');
        await onSessionRefresh?.();
        await reload();
      } catch (err) {
        modalError = err instanceof Error ? err.message : 'No fue posible actualizar el rol.';
        saving = false;
        refreshModal();
      }
    }

    openModal(title, renderBody(), renderFooter());
  }

  function openUserPermissionsModal(target: ManagedUser): void {
    if (!canManageUsers) return;
    const actorIsAdmin = session.role === 'admin';
    const isSelf = target.id === session.id;
    const targetBlockedForActor = target.role === 'admin' && !actorIsAdmin;
    const roleLocked = isSelf || targetBlockedForActor;
    const activeLocked = isSelf || targetBlockedForActor;
    const title = `Permisos individuales: ${target.nombre}`;

    const initialOverrides = normalizeUserOverrides(target.role, target.permissionOverrides);
    const draft = {
      role: target.role as RoleId,
      active: target.active,
      grant: new Set<PermissionId>(initialOverrides.grant),
      revoke: new Set<PermissionId>(initialOverrides.revoke),
    };
    let modalError = '';
    let saving = false;

    const adminSuboptions: ReadonlyArray<{
      readonly tab: AdminTabId;
      readonly label: string;
      readonly viewPerm: PermissionId;
      readonly managePerm?: PermissionId;
    }> = [
      {
        tab: 'empresas',
        label: 'Empresas y Consecutivos',
        viewPerm: 'admin:empresas:view',
        managePerm: 'admin:empresas:manage',
      },
      {
        tab: 'equipos',
        label: 'Catálogo de Equipos',
        viewPerm: 'admin:equipos:view',
        managePerm: 'admin:equipos:manage',
      },
      {
        tab: 'proveedores',
        label: 'Proveedores',
        viewPerm: 'admin:proveedores:view',
        managePerm: 'admin:proveedores:manage',
      },
      {
        tab: 'roles',
        label: 'Roles y Permisos (RBAC)',
        viewPerm: 'admin:roles:view',
        managePerm: 'admin:roles:manage',
      },
      {
        tab: 'usuarios',
        label: 'Usuarios y Accesos',
        viewPerm: 'admin:users:view',
        managePerm: 'admin:users:manage',
      },
      {
        tab: 'auditoria',
        label: 'Auditoría',
        viewPerm: 'auditoria:view',
      },
    ];

    const extraPerms = PERMISSIONS_CATALOG.filter(
      (p) => p.group !== 'Parametrización y Auditoría'
    );

    function getDraftOverrideMode(permId: PermissionId): 'inherit' | 'grant' | 'revoke' {
      if (draft.grant.has(permId)) return 'grant';
      if (draft.revoke.has(permId)) return 'revoke';
      return 'inherit';
    }

    function hasEffectiveDraftPerm(permId: PermissionId): boolean {
      return hasPermission(
        {
          role: draft.role,
          active: true,
          permissionOverrides: {
            grant: [...draft.grant],
            revoke: [...draft.revoke],
          },
        },
        permId
      );
    }

    function setDraftPermMode(
      permId: PermissionId,
      mode: 'inherit' | 'grant' | 'revoke'
    ): void {
      const rolePerms = new Set<PermissionId>(getRoleDefinition(draft.role).permissions);
      draft.grant.delete(permId);
      draft.revoke.delete(permId);
      if (mode === 'grant') {
        draft.grant.add(permId);
      } else if (mode === 'revoke') {
        draft.revoke.add(permId);
      } else {
        const pairedManage = IMPLIED_MANAGE_BY_VIEW[permId];
        if (pairedManage && !rolePerms.has(permId)) {
          draft.grant.delete(pairedManage);
        }
      }
      const normalized = normalizeUserOverrides(draft.role, {
        grant: [...draft.grant],
        revoke: [...draft.revoke],
      });
      draft.grant = new Set(normalized.grant);
      draft.revoke = new Set(normalized.revoke);
      refreshModal();
    }

    function renderPermModeSelect(
      permId: PermissionId,
      disabled: boolean
    ): TemplateResult {
      const mode = getDraftOverrideMode(permId);
      const roleHas = getRoleDefinition(draft.role).permissions.includes(permId);
      const canGrant = hasPermission(session, permId);
      return html`
        <select
          class="select user-perm-select"
          data-user-perm=${permId}
          aria-label=${`Permiso ${permId}`}
          ?disabled=${disabled}
          @change=${(e: Event) => {
            const val = (e.currentTarget as HTMLSelectElement).value as
              | 'inherit'
              | 'grant'
              | 'revoke';
            setDraftPermMode(permId, val);
          }}
        >
          <option
            value="inherit"
            ?selected=${mode === 'inherit'}
            .selected=${live(mode === 'inherit')}
          >
            ${roleHas ? 'Heredado (Sí)' : 'Heredado (No)'}
          </option>
          <option
            value="grant"
            ?selected=${mode === 'grant'}
            .selected=${live(mode === 'grant')}
            ?disabled=${!canGrant && mode !== 'grant'}
          >
            Conceder (+)
          </option>
          <option
            value="revoke"
            ?selected=${mode === 'revoke'}
            .selected=${live(mode === 'revoke')}
          >
            Revocar (−)
          </option>
        </select>
      `;
    }

    const renderBody = (): TemplateResult => {
      const overridesLocked = draft.role === 'admin' || targetBlockedForActor;
      return html`
        <form
          id="admin-user-access-form"
          class="stack-md"
          novalidate
          @submit=${(e: Event) => {
            e.preventDefault();
            void handleSave();
          }}
        >
          ${modalError ? html`<div class="alert alert-danger" role="alert">${modalError}</div>` : ''}
          <div class="card card-subtle stack-sm">
            <div>
              <strong>${target.nombre}</strong> · <span class="mono">${target.correo}</span>
            </div>
            <div class="muted">${target.cargo}</div>
          </div>

          <div class="grid-2">
            <div class="field">
              <label class="field-label" for="modal-user-role">Rol base</label>
              <select
                class="select"
                id="modal-user-role"
                ?disabled=${roleLocked}
                @change=${(e: Event) => {
                  const nextRole = (e.currentTarget as HTMLSelectElement).value as RoleId;
                  draft.role = nextRole;
                  const normalized = normalizeUserOverrides(nextRole, {
                    grant: [...draft.grant],
                    revoke: [...draft.revoke],
                  });
                  draft.grant = new Set(normalized.grant);
                  draft.revoke = new Set(normalized.revoke);
                  refreshModal();
                }}
              >
                ${ROLE_IDS.map((roleId) => {
                  const roleDef =
                    rolesList.find((r) => r.id === roleId) ?? getRoleDefinition(roleId);
                  return html`
                    <option
                      value=${roleId}
                      ?selected=${draft.role === roleId}
                      .selected=${live(draft.role === roleId)}
                      ?disabled=${roleId === 'admin' && !actorIsAdmin}
                    >
                      ${roleDef.label}
                    </option>
                  `;
                })}
              </select>
            </div>

            <div class="field">
              <span class="field-label">Estado de la cuenta</span>
              <label class="checkbox-field" for="modal-user-activo">
                <input
                  type="checkbox"
                  id="modal-user-activo"
                  .checked=${live(draft.active)}
                  ?disabled=${activeLocked}
                  @change=${(e: Event) => {
                    draft.active = (e.currentTarget as HTMLInputElement).checked;
                    refreshModal();
                  }}
                />
                <span>Usuario activo</span>
              </label>
            </div>
          </div>

          ${draft.role === 'admin'
            ? html`
                <div class="alert alert-info">
                  El rol <strong>Administrador TIC</strong> posee acceso completo a todas las
                  subopciones y no requiere excepciones individuales.
                </div>
              `
            : ''}

          <div class="stack-sm">
            <h3>Acceso granular a Parametrización y Auditoría</h3>
            <p class="muted">
              Combina los permisos del rol base con excepciones individuales (+ Conceder / − Revocar).
            </p>
            <div class="table-wrap">
              <table class="data-table user-perms-table">
                <thead>
                  <tr>
                    <th>Subopción</th>
                    <th>Ver (Lectura)</th>
                    <th>Crear / Editar</th>
                    <th>Acceso efectivo</th>
                  </tr>
                </thead>
                <tbody>
                  ${adminSuboptions.map((sub) => {
                    const effView = hasEffectiveDraftPerm(sub.viewPerm);
                    const effManage = sub.managePerm
                      ? hasEffectiveDraftPerm(sub.managePerm)
                      : false;
                    const isCritical = Boolean(ADMIN_TAB_PERMISSIONS[sub.tab].critical);
                    return html`
                      <tr>
                        <td>
                          <strong>${sub.label}</strong>
                          ${isCritical
                            ? html` <span class="badge badge-danger">Crítico</span>`
                            : ''}
                        </td>
                        <td>${renderPermModeSelect(sub.viewPerm, overridesLocked)}</td>
                        <td>
                          ${sub.managePerm
                            ? renderPermModeSelect(sub.managePerm, overridesLocked)
                            : html`<span class="muted">Solo consulta</span>`}
                        </td>
                        <td>
                          ${!draft.active
                            ? html`<span class="badge badge-neutral">Usuario inactivo</span>`
                            : effManage
                              ? html`<span class="badge badge-success">Ver y editar</span>`
                              : effView
                                ? html`<span class="badge badge-info">Solo lectura</span>`
                                : html`<span class="badge badge-neutral">Sin acceso</span>`}
                        </td>
                      </tr>
                    `;
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <details class="user-extra-perms">
            <summary>Otros permisos operativos (Compras, Inventario TIC, Aprobaciones)</summary>
            <div class="permissions-grid">
              ${extraPerms.map(
                (perm) => html`
                  <div class="stack-sm">
                    <div>
                      <strong>${perm.label}</strong>
                      <div class="muted mono">${perm.id}</div>
                    </div>
                    ${renderPermModeSelect(perm.id, overridesLocked)}
                  </div>
                `
              )}
            </div>
          </details>
        </form>
      `;
    };

    const renderFooter = (): TemplateResult => html`
      <button type="button" class="btn btn-secondary" @click=${() => closeModal()}>Cancelar</button>
      <button
        type="button"
        class="btn btn-primary"
        data-testid="modal-save-btn"
        ?disabled=${saving || targetBlockedForActor}
        @click=${() => void handleSave()}
      >
        ${saving ? 'Guardando...' : 'Guardar permisos'}
      </button>
    `;

    const refreshModal = (): void => updateModal(title, renderBody(), renderFooter());

    async function handleSave(): Promise<void> {
      const normalized = normalizeUserOverrides(draft.role, {
        grant: [...draft.grant],
        revoke: [...draft.revoke],
      });
      const parsed = userAccessSaveSchema.safeParse({
        userId: target.id,
        role: draft.role,
        active: draft.active,
        permissionOverrides: normalized,
      });
      if (!parsed.success) {
        modalError = parsed.error.issues[0]?.message ?? 'Revisa la configuración del usuario.';
        refreshModal();
        return;
      }

      saving = true;
      modalError = '';
      refreshModal();
      try {
        await container.catalogs.saveUserAccess(parsed.data, session);
        closeModal();
        showToast('Permisos y acceso del usuario actualizados', 'ok');
        await onSessionRefresh?.();
        await reload();
      } catch (err) {
        modalError =
          err instanceof Error ? err.message : 'No fue posible actualizar los permisos.';
        saving = false;
        refreshModal();
      }
    }

    openModal(title, renderBody(), renderFooter());
  }

  return html`
    <section class="stack-md" aria-labelledby="admin-heading">
      <div class="section-header">
        <div>
          <h1 id="admin-heading">Parametrización, Roles y Auditoría</h1>
          <p class="muted">
            Administración central de catálogos corporativos, matriz de permisos RBAC y bitácora
            inmutable.
          </p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" @click=${reload}>Actualizar</button>
      </div>

      <div class="tablist" role="tablist" aria-label="Secciones de administración">
        ${accessibleTabs.map((id) => {
          const label =
            id === 'auditoria'
              ? `${ADMIN_TAB_LABELS[id]} (${state.auditoria.length})`
              : ADMIN_TAB_LABELS[id];
          return html`
            <button
              type="button"
              role="tab"
              class="tab-btn"
              data-testid=${`admin-tab-${id}`}
              aria-selected=${activeTab === id ? 'true' : 'false'}
              @click=${() => {
                state.tab = id;
                state.formError = '';
                onUpdate();
              }}
            >
              ${label}
            </button>
          `;
        })}
      </div>

      ${state.formError
        ? html`<div class="alert alert-danger" role="alert">${state.formError}</div>`
        : ''}

      ${activeTab === 'empresas'
        ? html`
            <div class="stack-md">
              ${!canManageEmpresas
                ? html`
                    <div class="alert alert-info">
                      Modo solo lectura: cuentas con permiso de consulta sobre Empresas y Consecutivos.
                    </div>
                  `
                : html`
                    <div class="row-actions">
                      <button
                        type="button"
                        class="btn btn-primary btn-sm"
                        data-testid="btn-new-empresa"
                        @click=${() => openEmpresaModal()}
                      >
                        + Nueva empresa
                      </button>
                    </div>
                  `}
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Empresa</th>
                      <th>NIT</th>
                      <th>Prefijo / Consecutivo</th>
                      <th>Garantía Base</th>
                      <th>Sedes</th>
                      <th>Estado</th>
                      ${canManageEmpresas ? html`<th>Acciones</th>` : ''}
                    </tr>
                  </thead>
                  <tbody>
                    ${state.empresas.map((e) => {
                      const design = resolveEmpresaDesign(e);
                      return html`
                        <tr>
                          <td>
                            <div class="empresa-brand-cell">
                              ${design.branding.logoDataUrl
                                ? html`<img
                                    src=${design.branding.logoDataUrl}
                                    alt=${`Logo ${e.nombre}`}
                                    class="empresa-logo-thumb"
                                  />`
                                : ''}
                              <div>
                                <strong>${e.nombre}</strong>
                                <div class="muted">
                                  <span class="empresa-color-dots" aria-hidden="true">
                                    <span
                                      class="empresa-color-dot"
                                      style=${`background:${design.branding.colorPrimario}`}
                                    ></span>
                                    <span
                                      class="empresa-color-dot"
                                      style=${`background:${design.branding.colorSecundario}`}
                                    ></span>
                                  </span>
                                  <span class="mono">
                                    Matriz: ${design.formatoMatriz.codigo || '—'} · OC:
                                    ${design.formatoOrdenCompra.codigo || '—'} · Req:
                                    ${design.formatoRequisicion.codigo || '—'}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </td>
                          <td class="mono">${e.nit}</td>
                          <td class="mono">${e.prefijoInventario}-000-${e.consecutivoActual}</td>
                          <td>${e.garantiaDefectoMeses} meses</td>
                          <td>${e.sedes.join(', ')}</td>
                          <td>
                            <span class="badge ${e.activo ? 'badge-success' : 'badge-neutral'}">
                              ${e.activo ? 'Activo' : 'Inactivo'}
                            </span>
                          </td>
                          ${canManageEmpresas
                            ? html`
                                <td>
                                  <div class="row-actions">
                                    <button
                                      type="button"
                                      class="btn btn-secondary btn-sm"
                                      data-testid=${`btn-edit-empresa-${e.id}`}
                                      @click=${() => openEmpresaModal(e)}
                                    >
                                      Editar
                                    </button>
                                    <button
                                      type="button"
                                      class="btn btn-danger btn-sm"
                                      data-testid=${`btn-delete-empresa-${e.id}`}
                                      @click=${() =>
                                        openConfirmModal({
                                          title: 'Eliminar empresa',
                                          danger: true,
                                          confirmLabel: 'Sí, eliminar',
                                          message: `¿Confirmas eliminar permanentemente la empresa "${e.nombre}" (NIT: ${e.nit})? Esta acción no se puede deshacer.`,
                                          onConfirm: async () => {
                                            state.formError = '';
                                            try {
                                              await container.catalogs.deleteEmpresa(e.id, session);
                                              showToast('Empresa eliminada correctamente', 'ok');
                                              await reload();
                                            } catch (err) {
                                              state.formError =
                                                err instanceof Error
                                                  ? err.message
                                                  : 'No fue posible eliminar la empresa.';
                                              onUpdate();
                                            }
                                          },
                                        })}
                                    >
                                      Eliminar
                                    </button>
                                  </div>
                                </td>
                              `
                            : ''}
                        </tr>
                      `;
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          `
        : activeTab === 'equipos'
          ? html`
              <div class="stack-md">
                ${!canManageEquipos
                  ? html`
                      <div class="alert alert-info">
                        Modo solo lectura: cuentas con permiso de consulta sobre el Catálogo de Equipos.
                      </div>
                    `
                  : html`
                      <form
                        class="card grid-3"
                        novalidate
                        @submit=${async (ev: Event) => {
                          ev.preventDefault();
                          state.formError = '';
                          const parsed = equipoCatalogoSaveSchema.safeParse({
                            nombre: state.newEquipoNombre,
                            categoria: state.newEquipoCat,
                            activo: true,
                          });
                          if (!parsed.success) {
                            state.formError =
                              parsed.error.issues[0]?.message ?? 'Datos inválidos para el equipo.';
                            onUpdate();
                            return;
                          }
                          try {
                            await container.catalogs.saveEquipoCatalogo(parsed.data, session);
                            state.newEquipoNombre = '';
                            showToast('Equipo agregado al catálogo', 'ok');
                            await reload();
                          } catch (err) {
                            state.formError =
                              err instanceof Error ? err.message : 'Error al agregar equipo.';
                            onUpdate();
                          }
                        }}
                      >
                        ${renderInputField({
                          id: 'cat-eq-nom',
                          label: 'Nuevo equipo o servicio',
                          required: true,
                          value: state.newEquipoNombre,
                          onInput: (v) => {
                            state.newEquipoNombre = v;
                          },
                        })}
                        ${renderSelectField({
                          id: 'cat-eq-cat',
                          label: 'Categoría',
                          value: state.newEquipoCat,
                          options: [
                            { value: 'principal', label: 'Equipo Principal' },
                            { value: 'adicional', label: 'Periférico / Adicional' },
                            { value: 'servicio', label: 'Servicio' },
                          ],
                          onChange: (v) => {
                            state.newEquipoCat = v as EquipoCatalogo['categoria'];
                          },
                        })}
                        <div class="field">
                          <span class="field-label">Acción</span>
                          <button type="submit" class="btn btn-primary">Agregar al catálogo</button>
                        </div>
                      </form>
                    `}
                <div class="table-wrap">
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th>Nombre</th>
                        <th>Categoría</th>
                        <th>Estado</th>
                        ${canManageEquipos ? html`<th>Acciones</th>` : ''}
                      </tr>
                    </thead>
                    <tbody>
                      ${state.equipos.map(
                        (eq) => html`
                          <tr>
                            <td>${eq.nombre}</td>
                            <td><span class="badge badge-info">${eq.categoria}</span></td>
                            <td>
                              <span class="badge ${eq.activo ? 'badge-success' : 'badge-neutral'}">
                                ${eq.activo ? 'Activo' : 'Inactivo'}
                              </span>
                            </td>
                            ${canManageEquipos
                              ? html`
                                  <td>
                                    <button
                                      type="button"
                                      class="btn btn-secondary btn-sm"
                                      data-testid=${`btn-edit-equipo-${eq.id}`}
                                      @click=${() => openEquipoModal(eq)}
                                    >
                                      Editar
                                    </button>
                                  </td>
                                `
                              : ''}
                          </tr>
                        `
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            `
          : activeTab === 'proveedores'
            ? html`
                <div class="stack-md">
                  ${!canManageProveedores
                    ? html`
                        <div class="alert alert-info">
                          Modo solo lectura: cuentas con permiso de consulta sobre Proveedores.
                        </div>
                      `
                    : html`
                        <form
                          class="card grid-3"
                          novalidate
                          @submit=${async (ev: Event) => {
                            ev.preventDefault();
                            state.formError = '';
                            const parsed = proveedorSaveSchema.safeParse({
                              razonSocial: state.newProvNombre,
                              nit: state.newProvNit,
                              direccion: state.newProvDireccion,
                              telefono: state.newProvTelefono,
                              correo: state.newProvCorreo,
                              activo: true,
                            });
                            if (!parsed.success) {
                              state.formError =
                                parsed.error.issues[0]?.message ??
                                'Revisa los datos del proveedor.';
                              onUpdate();
                              return;
                            }
                            try {
                              await container.catalogs.saveProveedor(parsed.data, session);
                              state.newProvNombre = '';
                              state.newProvNit = '';
                              state.newProvCorreo = '';
                              state.newProvTelefono = '';
                              state.newProvDireccion = '';
                              showToast('Proveedor creado', 'ok');
                              await reload();
                            } catch (err) {
                              state.formError =
                                err instanceof Error ? err.message : 'Error al guardar proveedor.';
                              onUpdate();
                            }
                          }}
                        >
                          ${renderInputField({
                            id: 'prov-nom',
                            label: 'Razón social',
                            required: true,
                            value: state.newProvNombre,
                            onInput: (v) => {
                              state.newProvNombre = v;
                            },
                          })}
                          ${renderInputField({
                            id: 'prov-nit',
                            label: 'NIT',
                            required: true,
                            value: state.newProvNit,
                            onInput: (v) => {
                              state.newProvNit = v;
                            },
                          })}
                          ${renderInputField({
                            id: 'prov-correo',
                            label: 'Correo',
                            type: 'email',
                            placeholder: 'ventas@proveedor.example',
                            value: state.newProvCorreo,
                            onInput: (v) => {
                              state.newProvCorreo = v;
                            },
                          })}
                          ${renderInputField({
                            id: 'prov-tel',
                            label: 'Teléfono',
                            type: 'tel',
                            value: state.newProvTelefono,
                            onInput: (v) => {
                              state.newProvTelefono = v;
                            },
                          })}
                          ${renderInputField({
                            id: 'prov-dir',
                            label: 'Dirección',
                            value: state.newProvDireccion,
                            onInput: (v) => {
                              state.newProvDireccion = v;
                            },
                          })}
                          <div class="field">
                            <span class="field-label">Acción</span>
                            <button type="submit" class="btn btn-primary">Guardar proveedor</button>
                          </div>
                        </form>
                      `}
                  <div class="table-wrap">
                    <table class="data-table">
                      <thead>
                        <tr>
                          <th>Razón Social</th>
                          <th>NIT</th>
                          <th>Correo</th>
                          <th>Teléfono</th>
                          <th>Estado</th>
                          ${canManageProveedores ? html`<th>Acciones</th>` : ''}
                        </tr>
                      </thead>
                      <tbody>
                        ${state.proveedores.map(
                          (p) => html`
                            <tr>
                              <td><strong>${p.razonSocial}</strong></td>
                              <td class="mono">${p.nit}</td>
                              <td>${p.correo || '—'}</td>
                              <td>${p.telefono || '—'}</td>
                              <td>
                                <span class="badge ${p.activo ? 'badge-success' : 'badge-neutral'}">
                                  ${p.activo ? 'Activo' : 'Inactivo'}
                                </span>
                              </td>
                              ${canManageProveedores
                                ? html`
                                    <td>
                                      <button
                                        type="button"
                                        class="btn btn-secondary btn-sm"
                                        data-testid=${`btn-edit-proveedor-${p.id}`}
                                        @click=${() => openProveedorModal(p)}
                                      >
                                        Editar
                                      </button>
                                    </td>
                                  `
                                : ''}
                            </tr>
                          `
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              `
            : activeTab === 'roles'
              ? html`
                  <div class="stack-md">
                    ${!canManageRoles
                      ? html`
                          <div class="alert alert-info">
                            Modo solo lectura: puedes consultar la matriz de roles RBAC, pero no
                            modificar sus permisos.
                          </div>
                        `
                      : ''}
                    <div class="table-wrap">
                      <table class="data-table">
                        <thead>
                          <tr>
                            <th>Rol</th>
                            <th>Descripción</th>
                            <th>Permisos activos</th>
                            <th>Estado</th>
                            ${canManageRoles ? html`<th>Acciones</th>` : ''}
                          </tr>
                        </thead>
                        <tbody>
                          ${rolesList.map(
                            (role) => html`
                              <tr>
                                <td>
                                  <strong>${role.label}</strong>
                                  <div class="muted mono">${role.id}</div>
                                </td>
                                <td>${role.description}</td>
                                <td class="mono">${role.permissions.length}</td>
                                <td>
                                  <span
                                    class="badge ${role.active ? 'badge-success' : 'badge-neutral'}"
                                  >
                                    ${role.active ? 'Activo' : 'Inactivo'}
                                  </span>
                                </td>
                                ${canManageRoles
                                  ? html`
                                      <td>
                                        <button
                                          type="button"
                                          class="btn btn-secondary btn-sm"
                                          data-testid=${`btn-edit-role-${role.id}`}
                                          ?disabled=${role.id === 'admin' && session.role !== 'admin'}
                                          @click=${() => openRoleModal(role)}
                                        >
                                          Editar
                                        </button>
                                      </td>
                                    `
                                  : ''}
                              </tr>
                            `
                          )}
                        </tbody>
                      </table>
                    </div>

                    <div class="table-wrap">
                      <table class="data-table">
                        <thead>
                          <tr>
                            <th>Permiso</th>
                            ${rolesList.map((role) => html`<th>${role.label}</th>`)}
                          </tr>
                        </thead>
                        <tbody>
                          ${PERMISSIONS_CATALOG.map(
                            (perm) => html`
                              <tr>
                                <td>
                                  <strong>${perm.label}</strong>
                                  ${perm.critical
                                    ? html` <span class="badge badge-danger">Crítico</span>`
                                    : ''}
                                  <div class="muted mono">${perm.id}</div>
                                </td>
                                ${rolesList.map((role) => {
                                  const allowed =
                                    role.active && role.permissions.includes(perm.id);
                                  return html`
                                    <td>
                                      <span
                                        class="badge ${allowed ? 'badge-success' : 'badge-neutral'}"
                                      >
                                        ${allowed ? 'Permitido' : 'Denegado'}
                                      </span>
                                    </td>
                                  `;
                                })}
                              </tr>
                            `
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                `
              : activeTab === 'usuarios'
                ? html`
                    <div class="stack-md">
                      ${!canManageUsers
                        ? html`
                            <div class="alert alert-info">
                              Modo solo lectura: cuentas con permiso para visualizar los accesos de
                              los usuarios sin modificarlos.
                            </div>
                          `
                        : html`
                            <div class="alert alert-info">
                              Asigna un rol base por usuario y agrega excepciones individuales
                              (<strong>Conceder</strong> o <strong>Revocar</strong>) para controlar
                              exactamente a qué subopciones de Parametrización accede cada persona.
                            </div>
                          `}
                      <div class="table-wrap">
                        <table class="data-table">
                          <thead>
                            <tr>
                              <th>Usuario</th>
                              <th>Rol base</th>
                              <th>Subopciones de Parametrización</th>
                              <th>Excepciones</th>
                              <th>Estado</th>
                              ${canManageUsers ? html`<th>Acciones</th>` : ''}
                            </tr>
                          </thead>
                          <tbody>
                            ${state.users.map((u) => {
                              const roleDef =
                                rolesList.find((r) => r.id === u.role) ?? getRoleDefinition(u.role);
                              const accessibleUserTabs = ADMIN_TAB_ORDER.filter((tab) =>
                                canAccessAdminTab(u, tab)
                              );
                              const grantsCount = u.permissionOverrides.grant.length;
                              const revokesCount = u.permissionOverrides.revoke.length;
                              const lockedForActor = u.role === 'admin' && session.role !== 'admin';
                              return html`
                                <tr>
                                  <td>
                                    <strong>${u.nombre}</strong>
                                    <div class="muted mono">${u.correo}</div>
                                    <div class="muted">${u.cargo}</div>
                                  </td>
                                  <td>
                                    <strong>${roleDef.label}</strong>
                                    <div class="muted mono">${u.role}</div>
                                  </td>
                                  <td>
                                    <div class="user-perms-badges">
                                      ${accessibleUserTabs.length === 0
                                        ? html`<span class="badge badge-neutral">Sin acceso</span>`
                                        : accessibleUserTabs.map((tab) => {
                                            const canEditTab = canManageAdminTab(u, tab);
                                            const isCrit = Boolean(
                                              ADMIN_TAB_PERMISSIONS[tab].critical && canEditTab
                                            );
                                            const cls = isCrit
                                              ? 'badge-danger'
                                              : canEditTab
                                                ? 'badge-success'
                                                : 'badge-info';
                                            return html`
                                              <span class=${`badge ${cls}`}>
                                                ${ADMIN_BADGE_LABELS[tab]}
                                                ${canEditTab ? '(Editar)' : '(Ver)'}
                                              </span>
                                            `;
                                          })}
                                    </div>
                                  </td>
                                  <td>
                                    ${grantsCount === 0 && revokesCount === 0
                                      ? html`<span class="muted">Según rol base</span>`
                                      : html`
                                          <div class="user-perms-badges">
                                            ${grantsCount > 0
                                              ? html`<span class="badge badge-success">
                                                  +${grantsCount} concedido(s)
                                                </span>`
                                              : ''}
                                            ${revokesCount > 0
                                              ? html`<span class="badge badge-warning">
                                                  −${revokesCount} revocado(s)
                                                </span>`
                                              : ''}
                                          </div>
                                        `}
                                  </td>
                                  <td>
                                    <span
                                      class="badge ${u.active ? 'badge-success' : 'badge-neutral'}"
                                    >
                                      ${u.active ? 'Activo' : 'Inactivo'}
                                    </span>
                                  </td>
                                  ${canManageUsers
                                    ? html`
                                        <td>
                                          <button
                                            type="button"
                                            class="btn btn-secondary btn-sm"
                                            data-testid=${`btn-edit-user-${u.id}`}
                                            ?disabled=${lockedForActor}
                                            title=${lockedForActor
                                              ? 'Solo editable por Administrador TIC'
                                              : 'Configurar rol y excepciones por subopción'}
                                            @click=${() => openUserPermissionsModal(u)}
                                          >
                                            Permisos y acceso
                                          </button>
                                        </td>
                                      `
                                    : ''}
                                </tr>
                              `;
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  `
                : html`
                    <div class="table-wrap">
                      <table class="data-table">
                        <thead>
                          <tr>
                            <th>Fecha / Hora</th>
                            <th>Actor</th>
                            <th>Rol</th>
                            <th>Acción</th>
                            <th>Entidad</th>
                            <th>Detalle</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${state.auditoria.map(
                            (a) => html`
                              <tr>
                                <td class="mono">${a.createdAt.slice(0, 19).replace('T', ' ')}</td>
                                <td>${a.actorNombre}</td>
                                <td><span class="badge badge-neutral">${a.actorRol}</span></td>
                                <td class="mono">${a.accion}</td>
                                <td class="mono">${a.entidad} (${a.entidadId})</td>
                                <td>${a.detalle}</td>
                              </tr>
                            `
                          )}
                        </tbody>
                      </table>
                    </div>
                  `}
    </section>
  `;
}
