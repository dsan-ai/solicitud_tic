export type RoleId = 'admin' | 'compras' | 'soporte_tic' | 'aprobador' | 'consulta';

export type PermissionId =
  | 'panel:view'
  | 'solicitudes:view'
  | 'solicitudes:advance'
  | 'solicitudes:cancel'
  | 'oc:view'
  | 'oc:manage'
  | 'remisiones:manage'
  | 'inventario:view'
  | 'inventario:create'
  | 'inventario:edit_critical'
  | 'inventario:baja'
  | 'mantenimiento:manage'
  | 'aprobaciones:decide'
  | 'admin:empresas:view'
  | 'admin:empresas:manage'
  | 'admin:equipos:view'
  | 'admin:equipos:manage'
  | 'admin:proveedores:view'
  | 'admin:proveedores:manage'
  | 'admin:roles:view'
  | 'admin:roles:manage'
  | 'admin:users:view'
  | 'admin:users:manage'
  | 'auditoria:view';

export interface UserPermissionOverrides {
  readonly grant: readonly PermissionId[];
  readonly revoke: readonly PermissionId[];
}

export const EMPTY_PERMISSION_OVERRIDES: UserPermissionOverrides = {
  grant: [],
  revoke: [],
};

export type AdminTabId =
  | 'empresas'
  | 'equipos'
  | 'proveedores'
  | 'roles'
  | 'usuarios'
  | 'auditoria';

export const ADMIN_TAB_ORDER: readonly AdminTabId[] = [
  'empresas',
  'equipos',
  'proveedores',
  'roles',
  'usuarios',
  'auditoria',
];

export const ADMIN_TAB_PERMISSIONS: Readonly<
  Record<
    AdminTabId,
    {
      readonly view: PermissionId;
      readonly manage?: PermissionId;
      readonly critical?: boolean;
    }
  >
> = {
  empresas: { view: 'admin:empresas:view', manage: 'admin:empresas:manage' },
  equipos: { view: 'admin:equipos:view', manage: 'admin:equipos:manage' },
  proveedores: { view: 'admin:proveedores:view', manage: 'admin:proveedores:manage' },
  roles: { view: 'admin:roles:view', manage: 'admin:roles:manage', critical: true },
  usuarios: { view: 'admin:users:view', manage: 'admin:users:manage', critical: true },
  auditoria: { view: 'auditoria:view' },
};

export const CRITICAL_PERMISSIONS: ReadonlySet<PermissionId> = new Set([
  'admin:roles:manage',
  'admin:users:manage',
]);

export const IMPLIED_VIEW_BY_MANAGE: Readonly<Partial<Record<PermissionId, PermissionId>>> = {
  'admin:empresas:manage': 'admin:empresas:view',
  'admin:equipos:manage': 'admin:equipos:view',
  'admin:proveedores:manage': 'admin:proveedores:view',
  'admin:roles:manage': 'admin:roles:view',
  'admin:users:manage': 'admin:users:view',
};

export const IMPLIED_MANAGE_BY_VIEW: Readonly<Partial<Record<PermissionId, PermissionId>>> = {
  'admin:empresas:view': 'admin:empresas:manage',
  'admin:equipos:view': 'admin:equipos:manage',
  'admin:proveedores:view': 'admin:proveedores:manage',
  'admin:roles:view': 'admin:roles:manage',
  'admin:users:view': 'admin:users:manage',
};

export interface RoleDefinition {
  readonly id: RoleId;
  readonly label: string;
  readonly description: string;
  readonly active: boolean;
  readonly permissions: readonly PermissionId[];
}

export const PERMISSIONS_CATALOG: ReadonlyArray<{
  readonly id: PermissionId;
  readonly group: string;
  readonly label: string;
  readonly critical?: boolean;
}> = [
  { id: 'panel:view', group: 'General', label: 'Acceder al panel interno' },
  { id: 'solicitudes:view', group: 'Compras', label: 'Ver solicitudes de compra' },
  { id: 'solicitudes:advance', group: 'Compras', label: 'Avanzar o retroceder solicitudes' },
  { id: 'solicitudes:cancel', group: 'Compras', label: 'Cancelar solicitudes' },
  { id: 'oc:view', group: 'Compras', label: 'Ver órdenes de compra y pagos' },
  { id: 'oc:manage', group: 'Compras', label: 'Crear y editar órdenes de compra y pagos' },
  { id: 'remisiones:manage', group: 'Compras', label: 'Registrar y verificar remisiones' },
  { id: 'inventario:view', group: 'Inventario TIC', label: 'Consultar inventario y mantenimientos' },
  { id: 'inventario:create', group: 'Inventario TIC', label: 'Dar de alta activos y generar actas' },
  { id: 'inventario:edit_critical', group: 'Inventario TIC', label: 'Editar datos críticos y reasignar activos' },
  { id: 'inventario:baja', group: 'Inventario TIC', label: 'Dar de baja activos definitivamente' },
  { id: 'mantenimiento:manage', group: 'Inventario TIC', label: 'Registrar mantenimientos y fallas' },
  { id: 'aprobaciones:decide', group: 'Aprobaciones', label: 'Aprobar, observar o rechazar OCs' },
  { id: 'admin:empresas:view', group: 'Parametrización y Auditoría', label: 'Ver empresas y consecutivos' },
  { id: 'admin:empresas:manage', group: 'Parametrización y Auditoría', label: 'Crear y editar empresas y consecutivos' },
  { id: 'admin:equipos:view', group: 'Parametrización y Auditoría', label: 'Ver catálogo de equipos' },
  { id: 'admin:equipos:manage', group: 'Parametrización y Auditoría', label: 'Crear y editar catálogo de equipos' },
  { id: 'admin:proveedores:view', group: 'Parametrización y Auditoría', label: 'Ver proveedores' },
  { id: 'admin:proveedores:manage', group: 'Parametrización y Auditoría', label: 'Crear y editar proveedores' },
  { id: 'admin:roles:view', group: 'Parametrización y Auditoría', label: 'Ver roles y permisos (RBAC)' },
  { id: 'admin:roles:manage', group: 'Parametrización y Auditoría', label: 'Editar roles y permisos (RBAC)', critical: true },
  { id: 'admin:users:view', group: 'Parametrización y Auditoría', label: 'Ver usuarios y permisos individuales' },
  { id: 'admin:users:manage', group: 'Parametrización y Auditoría', label: 'Gestionar accesos y permisos por usuario', critical: true },
  { id: 'auditoria:view', group: 'Parametrización y Auditoría', label: 'Consultar bitácora de auditoría' },
];

export const ALL_PERMISSION_IDS: readonly PermissionId[] = PERMISSIONS_CATALOG.map((p) => p.id);
const ALL_PERMISSION_SET = new Set<string>(ALL_PERMISSION_IDS);

export function isPermissionId(value: string): value is PermissionId {
  return ALL_PERMISSION_SET.has(value);
}

export function normalizeRolePermissions(perms: readonly PermissionId[]): PermissionId[] {
  const out = new Set<PermissionId>();
  for (const p of perms) {
    if (!isPermissionId(p)) continue;
    out.add(p);
    const impliedView = IMPLIED_VIEW_BY_MANAGE[p];
    if (impliedView) {
      out.add(impliedView);
    }
  }
  return [...out];
}

export const ROLE_IDS: readonly RoleId[] = [
  'admin',
  'compras',
  'soporte_tic',
  'aprobador',
  'consulta',
];

export const ROLES_CATALOG: Readonly<Record<RoleId, RoleDefinition>> = {
  admin: {
    id: 'admin',
    label: 'Administrador TIC',
    description: 'Control total del sistema, parametrización, bajas y auditoría.',
    active: true,
    permissions: ALL_PERMISSION_IDS,
  },
  compras: {
    id: 'compras',
    label: 'Gestor de Compras',
    description: 'Gestiona solicitudes, órdenes de compra, pagos y remisiones.',
    active: true,
    permissions: [
      'panel:view',
      'solicitudes:view',
      'solicitudes:advance',
      'solicitudes:cancel',
      'oc:view',
      'oc:manage',
      'remisiones:manage',
    ],
  },
  soporte_tic: {
    id: 'soporte_tic',
    label: 'Soporte e Inventario TIC',
    description: 'Recepción física, alta en inventario, actas y mantenimiento.',
    active: true,
    permissions: [
      'panel:view',
      'solicitudes:view',
      'remisiones:manage',
      'inventario:view',
      'inventario:create',
      'mantenimiento:manage',
    ],
  },
  aprobador: {
    id: 'aprobador',
    label: 'Aprobador Ejecutivo',
    description: 'Revisa y decide firmas de órdenes de compra asignadas.',
    active: true,
    permissions: ['panel:view', 'solicitudes:view', 'oc:view', 'aprobaciones:decide'],
  },
  consulta: {
    id: 'consulta',
    label: 'Auditor / Solo Consulta',
    description: 'Acceso de solo lectura a tableros, inventarios y auditoría.',
    active: true,
    permissions: ['panel:view', 'solicitudes:view', 'oc:view', 'inventario:view', 'auditoria:view'],
  },
};

function cloneRole(role: RoleDefinition): RoleDefinition {
  const safePerms =
    role.id === 'admin' ? [...ALL_PERMISSION_IDS] : normalizeRolePermissions(role.permissions);
  return {
    id: role.id,
    label: role.label,
    description: role.description,
    active: role.id === 'admin' ? true : role.active,
    permissions: safePerms,
  };
}

let runtimeRoles: Record<RoleId, RoleDefinition> = {
  admin: cloneRole(ROLES_CATALOG.admin),
  compras: cloneRole(ROLES_CATALOG.compras),
  soporte_tic: cloneRole(ROLES_CATALOG.soporte_tic),
  aprobador: cloneRole(ROLES_CATALOG.aprobador),
  consulta: cloneRole(ROLES_CATALOG.consulta),
};

export function getRoleDefinition(roleId: RoleId): RoleDefinition {
  return runtimeRoles[roleId];
}

export function getAllRoleDefinitions(): readonly RoleDefinition[] {
  return ROLE_IDS.map((id) => runtimeRoles[id]);
}

export function syncRuntimeRoles(roles: readonly RoleDefinition[]): void {
  const next: Record<RoleId, RoleDefinition> = {
    admin: cloneRole(ROLES_CATALOG.admin),
    compras: cloneRole(ROLES_CATALOG.compras),
    soporte_tic: cloneRole(ROLES_CATALOG.soporte_tic),
    aprobador: cloneRole(ROLES_CATALOG.aprobador),
    consulta: cloneRole(ROLES_CATALOG.consulta),
  };
  for (const role of roles) {
    if (role.id in next) {
      next[role.id] = cloneRole(role);
    }
  }
  runtimeRoles = next;
}

export function resetRuntimeRoles(): void {
  syncRuntimeRoles([]);
}

export function normalizeUserOverrides(
  role: RoleId,
  overrides?: UserPermissionOverrides
): UserPermissionOverrides {
  if (role === 'admin' || !overrides) {
    return { grant: [], revoke: [] };
  }

  const grantSet = new Set<PermissionId>();
  const revokeSet = new Set<PermissionId>();

  for (const p of overrides.grant) {
    if (isPermissionId(p)) {
      grantSet.add(p);
    }
  }
  for (const p of overrides.revoke) {
    if (isPermissionId(p)) {
      revokeSet.add(p);
    }
  }

  for (const p of revokeSet) {
    grantSet.delete(p);
  }

  const rolePerms = new Set<PermissionId>(runtimeRoles[role].permissions);

  for (const p of [...grantSet]) {
    const pairedView = IMPLIED_VIEW_BY_MANAGE[p];
    if (!pairedView) continue;
    revokeSet.delete(pairedView);
    if (!rolePerms.has(pairedView)) {
      grantSet.add(pairedView);
    }
  }

  for (const p of [...revokeSet]) {
    const pairedManage = IMPLIED_MANAGE_BY_VIEW[p];
    if (!pairedManage) continue;
    grantSet.delete(pairedManage);
    if (rolePerms.has(pairedManage)) {
      revokeSet.add(pairedManage);
    }
  }

  for (const p of [...grantSet]) {
    if (rolePerms.has(p)) {
      grantSet.delete(p);
    }
  }
  for (const p of [...revokeSet]) {
    if (!rolePerms.has(p)) {
      revokeSet.delete(p);
    }
  }

  return {
    grant: [...grantSet],
    revoke: [...revokeSet],
  };
}

export interface AuthUserLike {
  readonly role: RoleId;
  readonly active?: boolean;
  readonly permissionOverrides?: UserPermissionOverrides;
}

export function hasPermission(user: AuthUserLike | null, permission: PermissionId): boolean {
  if (!user || user.active === false) {
    return false;
  }
  if (user.role === 'admin') {
    return true;
  }
  const roleDef = runtimeRoles[user.role];
  if (!roleDef.active) {
    return false;
  }
  const overrides = user.permissionOverrides;
  if (overrides) {
    if (overrides.revoke.includes(permission)) {
      return false;
    }
    const impliedView = IMPLIED_VIEW_BY_MANAGE[permission];
    if (impliedView && overrides.revoke.includes(impliedView)) {
      return false;
    }
    if (overrides.grant.includes(permission)) {
      return true;
    }
    const impliedManage = IMPLIED_MANAGE_BY_VIEW[permission];
    if (impliedManage && overrides.grant.includes(impliedManage)) {
      return true;
    }
  }
  return roleDef.permissions.includes(permission);
}

export function getEffectivePermissions(user: AuthUserLike | null): readonly PermissionId[] {
  if (!user || user.active === false) {
    return [];
  }
  return ALL_PERMISSION_IDS.filter((p) => hasPermission(user, p));
}

export function canAccessAdminTab(user: AuthUserLike | null, tab: AdminTabId): boolean {
  const cfg = ADMIN_TAB_PERMISSIONS[tab];
  return hasPermission(user, cfg.view) || (cfg.manage ? hasPermission(user, cfg.manage) : false);
}

export function canManageAdminTab(user: AuthUserLike | null, tab: AdminTabId): boolean {
  const cfg = ADMIN_TAB_PERMISSIONS[tab];
  return cfg.manage ? hasPermission(user, cfg.manage) : false;
}

export function getAccessibleAdminTabs(user: AuthUserLike | null): readonly AdminTabId[] {
  return ADMIN_TAB_ORDER.filter((tab) => canAccessAdminTab(user, tab));
}

export function canAccessAdminModule(user: AuthUserLike | null): boolean {
  return getAccessibleAdminTabs(user).length > 0;
}

export function getDefaultHomeRoute(role: RoleId): string {
  switch (role) {
    case 'soporte_tic':
      return '#/inventario';
    case 'aprobador':
      return '#/aprobaciones';
    case 'compras':
    case 'admin':
    case 'consulta':
      return '#/compras';
  }
}
