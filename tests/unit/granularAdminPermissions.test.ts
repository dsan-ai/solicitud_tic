import { html, render } from 'lit-html';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthorizationError } from '../../src/application/guards/authGuard';
import type { UserSession } from '../../src/domain/entities/types';
import {
  ALL_PERMISSION_IDS,
  canAccessAdminModule,
  hasPermission,
  resetRuntimeRoles,
} from '../../src/domain/permissions/roles';
import type { AppContainer } from '../../src/domain/ports/repositories';
import {
  createLocalContainer,
  type StorageLike,
} from '../../src/infrastructure/adapters/local/localStore';
import { closeModal } from '../../src/presentation/components/modal';
import { renderPrivateShell } from '../../src/presentation/components/shell';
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

function setCheckboxValue(el: HTMLInputElement, checked: boolean): void {
  el.checked = checked;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function setSelectValue(el: HTMLSelectElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('Permisos granulares en Parametrización y Auditoría (Rol + Usuario + Ver/Editar)', () => {
  let host: HTMLDivElement;
  let persistent: StorageLike;
  let sessionMem: StorageLike;
  let container: AppContainer;
  let state: AdminViewState;
  let adminSession: UserSession;
  let activeSession: UserSession;
  let redraw: () => void;

  beforeEach(async () => {
    resetRuntimeRoles();
    vi.stubGlobal('localStorage', createMemoryStorage());

    host = document.createElement('div');
    document.body.appendChild(host);

    persistent = createMemoryStorage();
    sessionMem = createMemoryStorage();
    container = createLocalContainer('test_granular_admin', persistent, sessionMem);
    adminSession = await container.auth.signIn('admin.demo@ejemplo.local', 'DemoAdmin#2026');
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
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    host.remove();
  });

  it('separa Ver vs Crear/Editar por rol en Proveedores y oculta las demás subopciones', async () => {
    state.tab = 'roles';
    redraw();

    // 1) Otorgar únicamente lectura de Proveedores (admin:proveedores:view) al rol compras
    host.querySelector<HTMLButtonElement>('[data-testid="btn-edit-role-compras"]')!.click();
    const roleDialog = document.querySelector('dialog.modal-dialog')!;
    setCheckboxValue(
      roleDialog.querySelector<HTMLInputElement>('[data-perm="admin:proveedores:view"]')!,
      true
    );
    roleDialog.querySelector<HTMLButtonElement>('[data-testid="modal-save-btn"]')!.click();
    await vi.waitFor(() => {
      expect(document.querySelector('dialog.modal-dialog')).toBeNull();
    });

    const comprasReadOnly = await container.auth.signIn(
      'compras.demo@ejemplo.local',
      'DemoCompras#2026'
    );
    activeSession = comprasReadOnly;
    state.tab = 'roles';
    redraw();

    // Solo debe ver la pestaña Proveedores en modo solo lectura
    expect(host.querySelector('[data-testid="admin-tab-proveedores"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="admin-tab-empresas"]')).toBeNull();
    expect(host.querySelector('[data-testid="admin-tab-equipos"]')).toBeNull();
    expect(host.querySelector('[data-testid="admin-tab-roles"]')).toBeNull();
    expect(host.querySelector('[data-testid="admin-tab-usuarios"]')).toBeNull();
    expect(host.querySelector('[data-testid="admin-tab-auditoria"]')).toBeNull();
    expect(host.textContent).toContain('Modo solo lectura');
    expect(host.querySelector('[data-testid^="btn-edit-proveedor-"]')).toBeNull();
    expect(host.querySelector('#prov-nom')).toBeNull();

    await expect(
      container.catalogs.saveProveedor(
        {
          id: 'prov_1',
          razonSocial: 'Edición Bloqueada',
          nit: '800111222-3',
          direccion: '',
          telefono: '',
          correo: '',
          activo: true,
        },
        comprasReadOnly
      )
    ).rejects.toThrow(AuthorizationError);

    // 2) Habilitar ahora admin:proveedores:manage (implica admin:proveedores:view automáticamente)
    activeSession = adminSession;
    state.tab = 'roles';
    redraw();
    host.querySelector<HTMLButtonElement>('[data-testid="btn-edit-role-compras"]')!.click();
    const editDialog2 = document.querySelector('dialog.modal-dialog')!;
    const viewCheck = editDialog2.querySelector<HTMLInputElement>(
      '[data-perm="admin:proveedores:view"]'
    )!;
    const manageCheck = editDialog2.querySelector<HTMLInputElement>(
      '[data-perm="admin:proveedores:manage"]'
    )!;
    setCheckboxValue(viewCheck, false);
    expect(viewCheck.checked).toBe(false);
    setCheckboxValue(manageCheck, true);
    expect(viewCheck.checked).toBe(true);

    editDialog2.querySelector<HTMLButtonElement>('[data-testid="modal-save-btn"]')!.click();
    await vi.waitFor(() => {
      expect(document.querySelector('dialog.modal-dialog')).toBeNull();
    });

    const comprasWriter = await container.auth.signIn(
      'compras.demo@ejemplo.local',
      'DemoCompras#2026'
    );
    activeSession = comprasWriter;
    redraw();

    expect(host.querySelector('[data-testid="btn-edit-proveedor-prov_1"]')).not.toBeNull();
    const updatedProv = await container.catalogs.saveProveedor(
      {
        id: 'prov_1',
        razonSocial: 'Proveedor Permitido S.A.S.',
        nit: '800111222-3',
        direccion: 'Calle 100',
        telefono: '6010001122',
        correo: 'ventas@tecnologiademo.example',
        activo: true,
      },
      comprasWriter
    );
    expect(updatedProv.razonSocial).toBe('Proveedor Permitido S.A.S.');

    // Sigue bloqueado en las demás subopciones críticas o no asignadas
    await expect(
      container.catalogs.saveEmpresa(
        {
          id: 'emp_demo_1',
          nombre: 'Bloqueada',
          nit: '900000001-1',
          sedes: ['Sede Norte'],
          prefijoInventario: 'EDM',
          consecutivoActual: 102,
          garantiaDefectoMeses: 24,
          activo: true,
        },
        comprasWriter
      )
    ).rejects.toThrow(AuthorizationError);
    await expect(
      container.catalogs.saveEquipoCatalogo(
        { id: 'eq_1', nombre: 'Bloqueado', categoria: 'principal', activo: true },
        comprasWriter
      )
    ).rejects.toThrow(AuthorizationError);
    await expect(
      container.catalogs.saveRole(
        {
          id: 'compras',
          label: 'Auto-escalado',
          description: 'Intento',
          active: true,
          permissions: ['admin:roles:manage'],
        },
        comprasWriter
      )
    ).rejects.toThrow(AuthorizationError);
    await expect(container.catalogs.listUsers(comprasWriter)).rejects.toThrow(AuthorizationError);
  });

  it('asigna permisos individuales por usuario desde Usuarios y Accesos sin afectar a otros usuarios del mismo rol', async () => {
    state.tab = 'usuarios';
    redraw();

    const editUserBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="btn-edit-user-usr_soporte_demo"]'
    );
    expect(editUserBtn).not.toBeNull();
    editUserBtn!.click();

    const dialog = document.querySelector('dialog.modal-dialog')!;
    const manageSelect = dialog.querySelector<HTMLSelectElement>(
      '[data-user-perm="admin:equipos:manage"]'
    )!;
    const viewSelect = dialog.querySelector<HTMLSelectElement>(
      '[data-user-perm="admin:equipos:view"]'
    )!;
    setSelectValue(manageSelect, 'grant');

    // Al conceder Crear/Editar también queda habilitado Ver automáticamente
    expect(viewSelect.value).toBe('grant');
    expect(dialog.textContent).toContain('Ver y editar');

    dialog.querySelector<HTMLButtonElement>('[data-testid="modal-save-btn"]')!.click();
    await vi.waitFor(() => {
      expect(document.querySelector('dialog.modal-dialog')).toBeNull();
    });

    const soporteGranted = await container.auth.signIn(
      'soporte.demo@ejemplo.local',
      'DemoSoporte#2026'
    );
    activeSession = soporteGranted;
    state.tab = 'roles';
    redraw();

    // Este usuario específico ve ÚNICAMENTE Catálogo Equipos y puede editarlo
    expect(host.querySelector('[data-testid="admin-tab-equipos"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="admin-tab-empresas"]')).toBeNull();
    expect(host.querySelector('[data-testid="admin-tab-proveedores"]')).toBeNull();
    expect(host.querySelector('[data-testid="admin-tab-roles"]')).toBeNull();
    expect(host.querySelector('[data-testid="admin-tab-usuarios"]')).toBeNull();
    expect(host.querySelector('[data-testid="btn-edit-equipo-eq_1"]')).not.toBeNull();

    const savedEquipo = await container.catalogs.saveEquipoCatalogo(
      { id: 'eq_1', nombre: 'Portátil Corporativo Plus', categoria: 'principal', activo: true },
      soporteGranted
    );
    expect(savedEquipo.nombre).toBe('Portátil Corporativo Plus');

    await expect(
      container.catalogs.saveProveedor(
        {
          id: 'prov_1',
          razonSocial: 'No autorizado',
          nit: '800111222-3',
          direccion: '',
          telefono: '',
          correo: '',
          activo: true,
        },
        soporteGranted
      )
    ).rejects.toThrow(AuthorizationError);

    // Otro usuario del mismo rol soporte_tic (sin excepción individual) NO recibe acceso
    const anotherSoporteUser: UserSession = {
      id: 'usr_soporte_2',
      nombre: 'Otro Soporte',
      correo: 'otro.soporte@ejemplo.local',
      cargo: 'Técnico',
      role: 'soporte_tic',
      active: true,
    };
    expect(hasPermission(anotherSoporteUser, 'admin:equipos:view')).toBe(false);
    expect(hasPermission(anotherSoporteUser, 'admin:equipos:manage')).toBe(false);
    expect(canAccessAdminModule(anotherSoporteUser)).toBe(false);

    const audit = await container.audit.listAll();
    expect(
      audit.some(
        (a) =>
          a.accion === 'editar' &&
          a.entidad === 'usuario_permisos' &&
          a.entidadId === 'usr_soporte_demo' &&
          a.detalle.includes('admin:equipos:manage')
      )
    ).toBe(true);
  });

  it('permite revocar una subopción puntual a un usuario y oculta el módulo en el menú lateral', async () => {
    await container.catalogs.saveUserAccess(
      {
        userId: 'usr_consulta_demo',
        role: 'consulta',
        active: true,
        permissionOverrides: {
          grant: [],
          revoke: ['auditoria:view'],
        },
      },
      adminSession
    );

    const consultaUpdated = await container.auth.signIn(
      'consulta.demo@ejemplo.local',
      'DemoConsulta#2026'
    );
    expect(canAccessAdminModule(consultaUpdated)).toBe(false);

    const shellHost = document.createElement('div');
    document.body.appendChild(shellHost);
    render(
      renderPrivateShell({
        currentRoute: '#/compras',
        session: consultaUpdated,
        sidebarOpen: false,
        onToggleSidebar: () => {},
        onSignOut: async () => {},
        onThemeChanged: () => {},
        content: htmlDummy(),
      }),
      shellHost
    );

    expect(shellHost.querySelector('a[href="#/compras"]')).not.toBeNull();
    expect(shellHost.querySelector('a[href="#/admin"]')).toBeNull();
    shellHost.remove();
  });

  it('impide escalación de privilegios al delegar administración de usuarios y protege al admin activo', async () => {
    await container.catalogs.saveUserAccess(
      {
        userId: 'usr_compras_demo',
        role: 'compras',
        active: true,
        permissionOverrides: {
          grant: ['admin:users:manage', 'admin:proveedores:view'],
          revoke: [],
        },
      },
      adminSession
    );

    const delegatedManager = await container.auth.signIn(
      'compras.demo@ejemplo.local',
      'DemoCompras#2026'
    );

    // No puede editar la cuenta del Administrador TIC ni promover usuarios a admin
    await expect(
      container.catalogs.saveUserAccess(
        {
          userId: 'usr_admin_demo',
          role: 'consulta',
          active: true,
          permissionOverrides: { grant: [], revoke: [] },
        },
        delegatedManager
      )
    ).rejects.toThrow(AuthorizationError);

    await expect(
      container.catalogs.saveUserAccess(
        {
          userId: 'usr_soporte_demo',
          role: 'admin',
          active: true,
          permissionOverrides: { grant: [], revoke: [] },
        },
        delegatedManager
      )
    ).rejects.toThrow(AuthorizationError);

    // No puede conceder un permiso crítico que él mismo no posee (admin:roles:manage)
    await expect(
      container.catalogs.saveUserAccess(
        {
          userId: 'usr_soporte_demo',
          role: 'soporte_tic',
          active: true,
          permissionOverrides: { grant: ['admin:roles:manage'], revoke: [] },
        },
        delegatedManager
      )
    ).rejects.toThrow(AuthorizationError);

    // Sí puede delegar un permiso que sí posee (admin:proveedores:view)
    const updatedTarget = await container.catalogs.saveUserAccess(
      {
        userId: 'usr_soporte_demo',
        role: 'soporte_tic',
        active: true,
        permissionOverrides: { grant: ['admin:proveedores:view'], revoke: [] },
      },
      delegatedManager
    );
    expect(updatedTarget.permissionOverrides.grant).toContain('admin:proveedores:view');

    // El Administrador TIC no puede auto-desactivarse ni degradarse si es el último admin activo
    await expect(
      container.catalogs.saveUserAccess(
        {
          userId: 'usr_admin_demo',
          role: 'admin',
          active: false,
          permissionOverrides: { grant: [], revoke: [] },
        },
        adminSession
      )
    ).rejects.toThrow(/No puedes desactivar tu propia cuenta/i);
  });

  it('migra de forma segura datos previos con admin:params sin escalar privilegios a roles no administradores', async () => {
    const legacyPersistent = createMemoryStorage();
    const legacySession = createMemoryStorage();
    const bootstrap = createLocalContainer('mig_test', legacyPersistent, legacySession);
    await bootstrap.catalogs.listRoles();

    const rawDb = JSON.parse(legacyPersistent.getItem('mig_test_db')!) as {
      roles: Array<{ id: string; permissions: string[] }>;
      users: Array<Record<string, unknown>>;
    };
    rawDb.roles = rawDb.roles.map((r) => {
      if (r.id === 'compras') {
        return { ...r, permissions: [...r.permissions, 'admin:params'] };
      }
      if (r.id === 'admin') {
        return { ...r, permissions: ['admin:params'] };
      }
      return r;
    });
    rawDb.users = rawDb.users.map((u) => {
      const copy = { ...u };
      delete copy.permissionOverrides;
      return copy;
    });
    legacyPersistent.setItem('mig_test_db', JSON.stringify(rawDb));

    resetRuntimeRoles();
    const migratedContainer = createLocalContainer('mig_test', legacyPersistent, legacySession);
    const roles = await migratedContainer.catalogs.listRoles();
    const comprasRole = roles.find((r) => r.id === 'compras')!;
    const adminRole = roles.find((r) => r.id === 'admin')!;

    expect(comprasRole.permissions as readonly string[]).not.toContain('admin:params');
    expect(comprasRole.permissions).not.toContain('admin:roles:manage');
    expect(comprasRole.permissions).not.toContain('admin:empresas:manage');
    expect(adminRole.permissions).toHaveLength(ALL_PERMISSION_IDS.length);

    const comprasAfterMig = await migratedContainer.auth.signIn(
      'compras.demo@ejemplo.local',
      'DemoCompras#2026'
    );
    expect(comprasAfterMig.permissionOverrides).toEqual({ grant: [], revoke: [] });
    expect(canAccessAdminModule(comprasAfterMig)).toBe(false);
  });
});

function htmlDummy() {
  return html`<p>Contenido</p>`;
}
