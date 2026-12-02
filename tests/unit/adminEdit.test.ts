import { render } from 'lit-html';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthorizationError } from '../../src/application/guards/authGuard';
import type { UserSession } from '../../src/domain/entities/types';
import { hasPermission, resetRuntimeRoles } from '../../src/domain/permissions/roles';
import type { AppContainer } from '../../src/domain/ports/repositories';
import {
  createLocalContainer,
  type StorageLike,
} from '../../src/infrastructure/adapters/local/localStore';
import { closeModal } from '../../src/presentation/components/modal';
import {
  createAdminState,
  renderAdminView,
  type AdminViewState,
} from '../../src/presentation/features/admin/adminView';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function setInputValue(el: HTMLInputElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function setSelectValue(el: HTMLSelectElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function setCheckboxValue(el: HTMLInputElement, checked: boolean): void {
  el.checked = checked;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('Admin TIC edit permissions, RBAC updates and audit logging', () => {
  let host: HTMLDivElement;
  let container: AppContainer;
  let state: AdminViewState;
  let adminSession: UserSession;
  let consultaSession: UserSession;
  let activeSession: UserSession;
  let redraw: () => void;

  beforeEach(async () => {
    resetRuntimeRoles();
    host = document.createElement('div');
    document.body.appendChild(host);

    container = createLocalContainer(
      'test_admin_edit',
      createMemoryStorage(),
      createMemoryStorage()
    );
    adminSession = await container.auth.signIn('admin.demo@ejemplo.local', 'DemoAdmin#2026');
    consultaSession = await container.auth.signIn(
      'consulta.demo@ejemplo.local',
      'DemoConsulta#2026'
    );
    activeSession = adminSession;

    state = createAdminState();
    state.empresas = await container.catalogs.listEmpresas();
    state.equipos = await container.catalogs.listEquiposCatalogo();
    state.proveedores = await container.catalogs.listProveedores();
    state.roles = await container.catalogs.listRoles();
    state.users = await container.catalogs.listUsers(adminSession);
    state.auditoria = await container.audit.listAll();
    state.loaded = true;

    redraw = () => {
      render(
        renderAdminView({ state, container, session: activeSession, onUpdate: redraw }),
        host
      );
    };
    redraw();
  });

  afterEach(() => {
    closeModal();
    resetRuntimeRoles();
    vi.restoreAllMocks();
    host.remove();
  });

  it('permite al Administrador TIC editar y crear empresas con registro en Auditoría', async () => {
    const editBtn = host.querySelector<HTMLButtonElement>('[data-testid="btn-edit-empresa-emp_demo_1"]');
    expect(editBtn).not.toBeNull();
    editBtn!.click();

    const dialog = document.querySelector('dialog.modal-dialog');
    expect(dialog).not.toBeNull();

    setInputValue(dialog!.querySelector<HTMLInputElement>('#modal-emp-nombre')!, 'Empresa Demo Editada S.A.S.');
    setInputValue(dialog!.querySelector<HTMLInputElement>('#modal-emp-consecutivo')!, '250');
    setInputValue(dialog!.querySelector<HTMLInputElement>('#modal-emp-sedes')!, 'Sede Norte, Sede Occidente');
    setCheckboxValue(dialog!.querySelector<HTMLInputElement>('#modal-emp-activo')!, false);

    dialog!.querySelector<HTMLButtonElement>('[data-testid="modal-save-btn"]')!.click();
    await vi.waitFor(() => {
      expect(document.querySelector('dialog.modal-dialog')).toBeNull();
      expect(host.textContent).toContain('Empresa Demo Editada S.A.S.');
    });

    const empresas = await container.catalogs.listEmpresas();
    const updated = empresas.find((e) => e.id === 'emp_demo_1')!;
    expect(updated.nombre).toBe('Empresa Demo Editada S.A.S.');
    expect(updated.consecutivoActual).toBe(250);
    expect(updated.sedes).toEqual(['Sede Norte', 'Sede Occidente']);
    expect(updated.activo).toBe(false);

    const audit = await container.audit.listAll();
    expect(
      audit.some(
        (a) =>
          a.accion === 'editar' &&
          a.entidad === 'empresa' &&
          a.entidadId === 'emp_demo_1' &&
          a.actorNombre === adminSession.nombre
      )
    ).toBe(true);

    // También permite crear una nueva empresa
    host.querySelector<HTMLButtonElement>('[data-testid="btn-new-empresa"]')!.click();
    const createDialog = document.querySelector('dialog.modal-dialog')!;
    setInputValue(createDialog.querySelector<HTMLInputElement>('#modal-emp-nombre')!, 'Nueva Filial TIC');
    setInputValue(createDialog.querySelector<HTMLInputElement>('#modal-emp-nit')!, '900999888-1');
    setInputValue(createDialog.querySelector<HTMLInputElement>('#modal-emp-prefijo')!, 'NFT');
    setInputValue(createDialog.querySelector<HTMLInputElement>('#modal-emp-consecutivo')!, '10');
    setInputValue(createDialog.querySelector<HTMLInputElement>('#modal-emp-garantia')!, '36');
    setInputValue(createDialog.querySelector<HTMLInputElement>('#modal-emp-sedes')!, 'Sede Principal');

    createDialog.querySelector<HTMLButtonElement>('[data-testid="modal-save-btn"]')!.click();
    await vi.waitFor(() => {
      expect(document.querySelector('dialog.modal-dialog')).toBeNull();
      expect(host.textContent).toContain('Nueva Filial TIC');
    });

    const auditAfterCreate = await container.audit.listAll();
    expect(auditAfterCreate.some((a) => a.accion === 'crear' && a.entidad === 'empresa')).toBe(true);
  });

  it('permite al Administrador TIC editar ítems existentes del Catálogo de Equipos y audita el cambio', async () => {
    state.tab = 'equipos';
    redraw();

    const editBtn = host.querySelector<HTMLButtonElement>('[data-testid="btn-edit-equipo-eq_1"]');
    expect(editBtn).not.toBeNull();
    editBtn!.click();

    const dialog = document.querySelector('dialog.modal-dialog')!;
    setInputValue(
      dialog.querySelector<HTMLInputElement>('#modal-eq-nombre')!,
      'Workstation Portátil Pro'
    );
    setSelectValue(dialog.querySelector<HTMLSelectElement>('#modal-eq-categoria')!, 'servicio');
    setCheckboxValue(dialog.querySelector<HTMLInputElement>('#modal-eq-activo')!, false);

    dialog.querySelector<HTMLButtonElement>('[data-testid="modal-save-btn"]')!.click();
    await vi.waitFor(() => {
      expect(document.querySelector('dialog.modal-dialog')).toBeNull();
      expect(host.textContent).toContain('Workstation Portátil Pro');
    });

    const equipos = await container.catalogs.listEquiposCatalogo();
    const updated = equipos.find((eq) => eq.id === 'eq_1')!;
    expect(updated.nombre).toBe('Workstation Portátil Pro');
    expect(updated.categoria).toBe('servicio');
    expect(updated.activo).toBe(false);

    const audit = await container.audit.listAll();
    expect(
      audit.some(
        (a) =>
          a.accion === 'editar' &&
          a.entidad === 'catalogo_equipo' &&
          a.entidadId === 'eq_1' &&
          a.actorRol === 'admin'
      )
    ).toBe(true);
  });

  it('permite al Administrador TIC editar Proveedores existentes y registrar la modificación en Auditoría', async () => {
    state.tab = 'proveedores';
    redraw();

    const editBtn = host.querySelector<HTMLButtonElement>('[data-testid="btn-edit-proveedor-prov_1"]');
    expect(editBtn).not.toBeNull();
    editBtn!.click();

    const dialog = document.querySelector('dialog.modal-dialog')!;
    setInputValue(
      dialog.querySelector<HTMLInputElement>('#modal-prov-razon')!,
      'Tecnología Demo Renovada S.A.'
    );
    setInputValue(
      dialog.querySelector<HTMLInputElement>('#modal-prov-correo')!,
      'compras@renovada.example'
    );
    setInputValue(dialog.querySelector<HTMLInputElement>('#modal-prov-telefono')!, '6019998877');
    setCheckboxValue(dialog.querySelector<HTMLInputElement>('#modal-prov-activo')!, false);

    dialog.querySelector<HTMLButtonElement>('[data-testid="modal-save-btn"]')!.click();
    await vi.waitFor(() => {
      expect(document.querySelector('dialog.modal-dialog')).toBeNull();
      expect(host.textContent).toContain('Tecnología Demo Renovada S.A.');
    });

    const proveedores = await container.catalogs.listProveedores();
    const updated = proveedores.find((p) => p.id === 'prov_1')!;
    expect(updated.razonSocial).toBe('Tecnología Demo Renovada S.A.');
    expect(updated.correo).toBe('compras@renovada.example');
    expect(updated.telefono).toBe('6019998877');
    expect(updated.activo).toBe(false);

    const audit = await container.audit.listAll();
    expect(
      audit.some(
        (a) =>
          a.accion === 'editar' &&
          a.entidad === 'proveedor' &&
          a.entidadId === 'prov_1' &&
          a.actorNombre === adminSession.nombre
      )
    ).toBe(true);
  });

  it('permite al Administrador TIC editar Roles y Permisos (RBAC), sincroniza permisos y protege al rol admin', async () => {
    state.tab = 'roles';
    redraw();

    const editComprasBtn = host.querySelector<HTMLButtonElement>('[data-testid="btn-edit-role-compras"]');
    expect(editComprasBtn).not.toBeNull();
    editComprasBtn!.click();

    const dialog = document.querySelector('dialog.modal-dialog')!;
    setInputValue(dialog.querySelector<HTMLInputElement>('#modal-role-label')!, 'Gestor de Compras Sr.');
    setCheckboxValue(
      dialog.querySelector<HTMLInputElement>('[data-perm="auditoria:view"]')!,
      true
    );
    setCheckboxValue(
      dialog.querySelector<HTMLInputElement>('[data-perm="solicitudes:cancel"]')!,
      false
    );

    dialog.querySelector<HTMLButtonElement>('[data-testid="modal-save-btn"]')!.click();
    await vi.waitFor(() => {
      expect(document.querySelector('dialog.modal-dialog')).toBeNull();
      expect(host.textContent).toContain('Gestor de Compras Sr.');
    });

    // Sincronización en tiempo real en hasPermission y persistencia
    expect(hasPermission({ role: 'compras', active: true }, 'auditoria:view')).toBe(true);
    expect(hasPermission({ role: 'compras', active: true }, 'solicitudes:cancel')).toBe(false);

    const audit = await container.audit.listAll();
    expect(
      audit.some(
        (a) =>
          a.accion === 'editar' &&
          a.entidad === 'rol_rbac' &&
          a.entidadId === 'compras' &&
          a.detalle.includes('auditoria:view')
      )
    ).toBe(true);

    // El rol Administrador TIC puede editar etiqueta/descripción pero mantiene protección total de permisos
    host.querySelector<HTMLButtonElement>('[data-testid="btn-edit-role-admin"]')!.click();
    const adminDialog = document.querySelector('dialog.modal-dialog')!;
    expect(
      adminDialog.querySelector<HTMLInputElement>('#modal-role-activo')?.disabled
    ).toBe(true);
    expect(
      adminDialog.querySelector<HTMLInputElement>('[data-perm="admin:roles:manage"]')?.disabled
    ).toBe(true);
    expect(
      adminDialog.querySelector<HTMLInputElement>('[data-perm="admin:users:manage"]')?.disabled
    ).toBe(true);

    setInputValue(
      adminDialog.querySelector<HTMLInputElement>('#modal-role-desc')!,
      'Supervisión global TIC y control RBAC completo.'
    );
    adminDialog.querySelector<HTMLButtonElement>('[data-testid="modal-save-btn"]')!.click();
    await vi.waitFor(() => {
      expect(document.querySelector('dialog.modal-dialog')).toBeNull();
      expect(host.textContent).toContain('Supervisión global TIC y control RBAC completo.');
    });
    expect(hasPermission({ role: 'admin', active: true }, 'admin:roles:manage')).toBe(true);
    expect(hasPermission({ role: 'admin', active: true }, 'admin:users:manage')).toBe(true);
  });

  it('oculta pestañas y acciones de edición sin permiso granular y bloquea mutaciones en repositorio', async () => {
    activeSession = consultaSession;
    state.tab = 'roles';
    redraw();

    // Auditor / Consulta únicamente accede a la pestaña Auditoría
    expect(host.querySelector('[data-testid="admin-tab-auditoria"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="admin-tab-empresas"]')).toBeNull();
    expect(host.querySelector('[data-testid="admin-tab-equipos"]')).toBeNull();
    expect(host.querySelector('[data-testid="admin-tab-proveedores"]')).toBeNull();
    expect(host.querySelector('[data-testid="admin-tab-roles"]')).toBeNull();
    expect(host.querySelector('[data-testid="admin-tab-usuarios"]')).toBeNull();
    expect(state.tab).toBe('auditoria');
    expect(host.querySelector('[data-testid^="btn-edit-"]')).toBeNull();
    expect(host.querySelector('[data-testid="btn-new-empresa"]')).toBeNull();

    await expect(
      container.catalogs.saveEmpresa(
        {
          id: 'emp_demo_1',
          nombre: 'Intento No Autorizado',
          nit: '900000001-1',
          sedes: ['Sede Norte'],
          prefijoInventario: 'EDM',
          consecutivoActual: 102,
          garantiaDefectoMeses: 24,
          activo: true,
        },
        consultaSession
      )
    ).rejects.toThrow(AuthorizationError);

    await expect(
      container.catalogs.saveEquipoCatalogo(
        { id: 'eq_1', nombre: 'Intento', categoria: 'principal', activo: true },
        consultaSession
      )
    ).rejects.toThrow(AuthorizationError);

    await expect(
      container.catalogs.saveProveedor(
        {
          id: 'prov_1',
          razonSocial: 'Intento',
          nit: '800111222-3',
          direccion: '',
          telefono: '',
          correo: '',
          activo: true,
        },
        consultaSession
      )
    ).rejects.toThrow(AuthorizationError);

    await expect(
      container.catalogs.saveRole(
        {
          id: 'compras',
          label: 'Hackeado',
          description: 'No permitido',
          active: true,
          permissions: ['admin:roles:manage'],
        },
        consultaSession
      )
    ).rejects.toThrow(AuthorizationError);

    await expect(container.catalogs.listUsers(consultaSession)).rejects.toThrow(AuthorizationError);

    await expect(
      container.catalogs.saveUserAccess(
        {
          userId: 'usr_soporte_demo',
          role: 'admin',
          active: true,
          permissionOverrides: { grant: [], revoke: [] },
        },
        consultaSession
      )
    ).rejects.toThrow(AuthorizationError);

    expect(host.querySelector('[data-testid^="btn-delete-empresa-"]')).toBeNull();
    await expect(container.catalogs.deleteEmpresa('emp_demo_1', consultaSession)).rejects.toThrow(
      AuthorizationError
    );
  });

  it('permite configurar logo, colores corporativos y bloques Matriz, OC y Requisición por empresa', async () => {
    const samplePngDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7+X9sAAAAASUVORK5CYII=';

    host.querySelector<HTMLButtonElement>('[data-testid="btn-edit-empresa-emp_demo_1"]')!.click();
    const dialog = document.querySelector('dialog.modal-dialog')!;

    expect(dialog.querySelector('[data-testid="empresa-branding-block"]')).not.toBeNull();
    expect(dialog.querySelector('[data-testid="empresa-format-matriz-block"]')).not.toBeNull();
    expect(dialog.querySelector('[data-testid="empresa-format-oc-block"]')).not.toBeNull();
    expect(dialog.querySelector('[data-testid="empresa-format-req-block"]')).not.toBeNull();

    const logoInput = dialog.querySelector<HTMLInputElement>('#modal-emp-logo')!;
    const logoBytes = Uint8Array.from(atob(samplePngDataUrl.split(',')[1]!), (c) => c.charCodeAt(0));
    const logoFile = new File([logoBytes], 'logo-empresa.png', { type: 'image/png' });
    Object.defineProperty(logoInput, 'files', { value: [logoFile], configurable: true });
    logoInput.dispatchEvent(new Event('change', { bubbles: true }));

    await vi.waitFor(() => {
      expect(dialog.querySelector('[data-testid="empresa-logo-preview-img"]')).not.toBeNull();
    });

    setInputValue(dialog.querySelector<HTMLInputElement>('#modal-emp-color-primario-hex')!, '#0284c7');
    setInputValue(dialog.querySelector<HTMLInputElement>('#modal-emp-color-secundario-hex')!, '#1e1b4b');

    setInputValue(dialog.querySelector<HTMLInputElement>('#modal-emp-mat-codigo')!, 'EDM-FO-MAT-05');
    setInputValue(dialog.querySelector<HTMLInputElement>('#modal-emp-mat-fecha')!, '2026-04-01');
    setInputValue(dialog.querySelector<HTMLInputElement>('#modal-emp-mat-version')!, '02');
    setInputValue(dialog.querySelector<HTMLInputElement>('#modal-emp-mat-pagina')!, '1 DE 1');

    setInputValue(dialog.querySelector<HTMLInputElement>('#modal-emp-oc-codigo')!, 'EDM-FO-OC-09');
    setInputValue(dialog.querySelector<HTMLInputElement>('#modal-emp-oc-fecha')!, '2026-04-10');
    setInputValue(dialog.querySelector<HTMLInputElement>('#modal-emp-oc-version')!, '04');
    setInputValue(dialog.querySelector<HTMLInputElement>('#modal-emp-oc-pagina')!, '1 de 2');

    setInputValue(dialog.querySelector<HTMLInputElement>('#modal-emp-req-codigo')!, 'EDM-FO-REQ-12');
    setInputValue(dialog.querySelector<HTMLInputElement>('#modal-emp-req-fecha')!, '2026-05-20');
    setInputValue(dialog.querySelector<HTMLInputElement>('#modal-emp-req-version')!, '03');
    setInputValue(dialog.querySelector<HTMLInputElement>('#modal-emp-req-pagina')!, '1 de 1');

    dialog.querySelector<HTMLButtonElement>('[data-testid="modal-save-btn"]')!.click();
    await vi.waitFor(() => {
      expect(document.querySelector('dialog.modal-dialog')).toBeNull();
    });

    const empresas = await container.catalogs.listEmpresas();
    const updated = empresas.find((e) => e.id === 'emp_demo_1')!;
    expect(updated.branding?.logoDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(updated.branding?.colorPrimario).toBe('#0284c7');
    expect(updated.branding?.colorSecundario).toBe('#1e1b4b');
    expect(updated.formatoMatriz).toEqual({
      codigo: 'EDM-FO-MAT-05',
      fecha: '2026-04-01',
      version: '02',
      pagina: '1 DE 1',
    });
    expect(updated.formatoOrdenCompra).toEqual({
      codigo: 'EDM-FO-OC-09',
      fecha: '2026-04-10',
      version: '04',
      pagina: '1 de 2',
    });
    expect(updated.formatoRequisicion).toEqual({
      codigo: 'EDM-FO-REQ-12',
      fecha: '2026-05-20',
      version: '03',
      pagina: '1 de 1',
    });
    expect(host.textContent).toContain('EDM-FO-MAT-05');
    expect(host.textContent).toContain('EDM-FO-OC-09');
    expect(host.textContent).toContain('EDM-FO-REQ-12');
  });

  it('precarga exactamente las 5 empresas corporativas con sus 3 codificaciones y migra bases previas sin duplicar', async () => {
    const empresas = await container.catalogs.listEmpresas();

    const byNit = new Map(empresas.map((e) => [e.nit, e]));
    expect(byNit.get('900341495-1')?.nombre).toBe(
      'ASESORIA E INGENIERIA SERVICIOS Y SUMINISTROS SAS - AIS'
    );
    expect(byNit.get('900341495-1')?.formatoMatriz).toEqual({
      codigo: 'TIC-SH-FO-008',
      fecha: '2025-09-02',
      version: '00',
      pagina: '1 DE 1',
    });
    expect(byNit.get('900341495-1')?.formatoOrdenCompra).toEqual({
      codigo: 'TIC-RE-FO-002',
      fecha: '2025-09-02',
      version: '1',
      pagina: '1 DE 1',
    });
    expect(byNit.get('900341495-1')?.formatoRequisicion).toEqual({
      codigo: 'TIC-RE-FO-001',
      fecha: '2025-09-02',
      version: '1',
      pagina: '1 DE 1',
    });

    expect(byNit.get('900361854-6')?.nombre).toBe('CONSTRUCTORA M&S S.A.S');
    expect(byNit.get('900361854-6')?.formatoMatriz).toEqual({
      codigo: 'GTI-FO-016',
      fecha: '2025-08-08',
      version: '2',
      pagina: '1 DE 1',
    });
    expect(byNit.get('900361854-6')?.formatoOrdenCompra).toEqual({
      codigo: 'GTI-FO-018',
      fecha: '2025-08-08',
      version: '2',
      pagina: '1 DE 1',
    });
    expect(byNit.get('900361854-6')?.formatoRequisicion).toEqual({
      codigo: 'GTI-FO-013',
      fecha: '2025-07-02',
      version: '2',
      pagina: '1 DE 1',
    });

    expect(byNit.get('901255826-1')?.nombre).toBe('IT MANAGEMENT ZOMAC SAS');
    expect(byNit.get('901255826-1')?.formatoMatriz).toEqual({
      codigo: 'GTI-FO-014',
      fecha: '2025-07-18',
      version: '6',
      pagina: '1 DE 1',
    });
    expect(byNit.get('901255826-1')?.formatoOrdenCompra).toEqual({
      codigo: 'GTI-FO-023',
      fecha: '2025-07-18',
      version: '2',
      pagina: '1 DE 1',
    });
    expect(byNit.get('901255826-1')?.formatoRequisicion).toEqual({
      codigo: 'GC-FO-001',
      fecha: '2023-11-14',
      version: '3',
      pagina: '1 DE 1',
    });

    const profuturo = byNit.get('901186136-1')!;
    expect(profuturo.nombre).toBe('PROFUTURO, BIENESTAR Y PROGRESO SAS');
    expect(profuturo.formatoMatriz).toEqual({
      codigo: '',
      fecha: '',
      version: '',
      pagina: '1 DE 1',
    });
    expect(profuturo.formatoOrdenCompra).toEqual({
      codigo: 'GTI-FO-016',
      fecha: '2025-10-10',
      version: '1',
      pagina: '1 DE 1',
    });
    expect(profuturo.formatoRequisicion).toEqual({
      codigo: 'GTI-FO-017',
      fecha: '2025-10-10',
      version: '1',
      pagina: '1 DE 1',
    });

    expect(byNit.get('901986606-2')?.nombre).toBe('MOMENTUM SI S.A.S.');
    expect(byNit.get('901986606-2')?.formatoMatriz).toEqual({
      codigo: 'GTI-FO-011',
      fecha: '2026-04-16',
      version: '2',
      pagina: '1 DE 1',
    });
    expect(byNit.get('901986606-2')?.formatoOrdenCompra).toEqual({
      codigo: 'GTI-FO-012',
      fecha: '2026-04-16',
      version: '2',
      pagina: '1 DE 1',
    });
    expect(byNit.get('901986606-2')?.formatoRequisicion).toEqual({
      codigo: 'GTI-FO-014',
      fecha: '2026-04-16',
      version: '2',
      pagina: '1 DE 1',
    });

    // Debe permitir editar y guardar Profuturo con Matriz en blanco sin error de validación
    host.querySelector<HTMLButtonElement>(`[data-testid="btn-edit-empresa-${profuturo.id}"]`)!.click();
    const profDialog = document.querySelector('dialog.modal-dialog')!;
    profDialog.querySelector<HTMLButtonElement>('[data-testid="modal-save-btn"]')!.click();
    await vi.waitFor(() => {
      expect(document.querySelector('dialog.modal-dialog')).toBeNull();
    });
    const profuturoAfter = (await container.catalogs.listEmpresas()).find(
      (e) => e.nit === '901186136-1'
    )!;
    expect(profuturoAfter.formatoMatriz).toEqual({
      codigo: '',
      fecha: '',
      version: '',
      pagina: '1 DE 1',
    });

    // Prueba de migración sobre almacenamiento previo con una de las empresas ya creada y consecutivo personalizado
    const migStore = createMemoryStorage();
    const migSess = createMemoryStorage();
    const preDb = createLocalContainer('mig_corp_emp', migStore, migSess);
    await preDb.catalogs.listEmpresas();
    const rawDb = JSON.parse(migStore.getItem('mig_corp_emp_db')!) as {
      corporateFormatsSeedVersion?: number;
      empresas: Array<{ id: string; nombre: string; nit: string; consecutivoActual: number }>;
    };
    delete rawDb.corporateFormatsSeedVersion;
    rawDb.empresas = [
      {
        id: 'emp_custom_ms',
        nombre: 'Constructora M&S Antigua',
        nit: '900361854-6',
        consecutivoActual: 777,
        sedes: ['Sede Medellín'],
        prefijoInventario: 'CMS',
        garantiaDefectoMeses: 24,
        activo: true,
      } as unknown as { id: string; nombre: string; nit: string; consecutivoActual: number },
    ];
    migStore.setItem('mig_corp_emp_db', JSON.stringify(rawDb));

    const migrated = createLocalContainer('mig_corp_emp', migStore, migSess);
    const migEmpresas = await migrated.catalogs.listEmpresas();
    expect(migEmpresas.filter((e) => e.nit === '900361854-6')).toHaveLength(1);
    const updatedMs = migEmpresas.find((e) => e.nit === '900361854-6')!;
    expect(updatedMs.id).toBe('emp_custom_ms');
    expect(updatedMs.consecutivoActual).toBe(777);
    expect(updatedMs.nombre).toBe('CONSTRUCTORA M&S S.A.S');
    expect(updatedMs.formatoMatriz?.codigo).toBe('GTI-FO-016');
    expect(updatedMs.formatoOrdenCompra?.codigo).toBe('GTI-FO-018');
    expect(updatedMs.formatoRequisicion?.codigo).toBe('GTI-FO-013');
    expect(migEmpresas.some((e) => e.nit === '901986606-2')).toBe(true);

    // Si el administrador elimina una empresa migrada, no debe reaparecer en recargas posteriores
    const migAdmin = await migrated.auth.signIn('admin.demo@ejemplo.local', 'DemoAdmin#2026');
    await migrated.catalogs.deleteEmpresa('emp_momentum', migAdmin);
    const reloaded = createLocalContainer('mig_corp_emp', migStore, migSess);
    expect((await reloaded.catalogs.listEmpresas()).some((e) => e.nit === '901986606-2')).toBe(
      false
    );
  });

  it('muestra alerta de confirmación al eliminar una empresa y borra el registro con auditoría', async () => {
    const deleteBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="btn-delete-empresa-emp_demo_2"]'
    );
    expect(deleteBtn).not.toBeNull();
    deleteBtn!.click();

    const confirmDialog1 = document.querySelector('dialog.modal-dialog');
    expect(confirmDialog1).not.toBeNull();
    expect(confirmDialog1!.textContent).toContain('Logística Prueba S.A.');

    // Al cancelar no debe eliminar
    confirmDialog1!.querySelector<HTMLButtonElement>('[data-testid="modal-cancel-btn"]')!.click();
    expect(document.querySelector('dialog.modal-dialog')).toBeNull();
    expect((await container.catalogs.listEmpresas()).some((e) => e.id === 'emp_demo_2')).toBe(true);

    // Al confirmar debe borrar la empresa y registrar en Auditoría
    host.querySelector<HTMLButtonElement>('[data-testid="btn-delete-empresa-emp_demo_2"]')!.click();
    const confirmDialog2 = document.querySelector('dialog.modal-dialog')!;
    confirmDialog2.querySelector<HTMLButtonElement>('[data-testid="modal-confirm-btn"]')!.click();

    await vi.waitFor(() => {
      expect(host.querySelector('[data-testid="btn-delete-empresa-emp_demo_2"]')).toBeNull();
    });

    const empresas = await container.catalogs.listEmpresas();
    expect(empresas.some((e) => e.id === 'emp_demo_2')).toBe(false);

    const audit = await container.audit.listAll();
    expect(
      audit.some(
        (a) =>
          a.accion === 'eliminar' &&
          a.entidad === 'empresa' &&
          a.entidadId === 'emp_demo_2' &&
          a.actorNombre === adminSession.nombre
      )
    ).toBe(true);
  });
});
