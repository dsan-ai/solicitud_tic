import { afterEach, describe, expect, it } from 'vitest';
import { AuthorizationError, requirePermission } from '../../src/application/guards/authGuard';
import {
  canAccessAdminModule,
  canAccessAdminTab,
  canManageAdminTab,
  getAccessibleAdminTabs,
  getEffectivePermissions,
  hasPermission,
  normalizeRolePermissions,
  normalizeUserOverrides,
  resetRuntimeRoles,
  type AuthUserLike,
} from '../../src/domain/permissions/roles';

describe('RBAC permissions', () => {
  afterEach(() => {
    resetRuntimeRoles();
  });

  it('deniega todo a sesiones nulas o inactivas', () => {
    expect(hasPermission(null, 'panel:view')).toBe(false);
    expect(hasPermission({ role: 'admin', active: false }, 'panel:view')).toBe(false);
    expect(() => requirePermission(null, 'solicitudes:view')).toThrow(AuthorizationError);
  });

  it('restringe correctamente al rol consulta (solo lectura)', () => {
    const user = { role: 'consulta' as const, active: true };
    expect(hasPermission(user, 'solicitudes:view')).toBe(true);
    expect(hasPermission(user, 'inventario:view')).toBe(true);
    expect(hasPermission(user, 'auditoria:view')).toBe(true);
    expect(hasPermission(user, 'solicitudes:advance')).toBe(false);
    expect(hasPermission(user, 'oc:manage')).toBe(false);
    expect(hasPermission(user, 'inventario:create')).toBe(false);
    expect(hasPermission(user, 'admin:empresas:view')).toBe(false);
    expect(hasPermission(user, 'admin:roles:manage')).toBe(false);
    expect(canAccessAdminTab(user, 'auditoria')).toBe(true);
    expect(canAccessAdminTab(user, 'roles')).toBe(false);
    expect(getAccessibleAdminTabs(user)).toEqual(['auditoria']);
  });

  it('restringe al rol compras sobre inventario crítico y parametrización por defecto', () => {
    const user = { role: 'compras' as const, active: true };
    expect(hasPermission(user, 'oc:manage')).toBe(true);
    expect(hasPermission(user, 'remisiones:manage')).toBe(true);
    expect(hasPermission(user, 'inventario:edit_critical')).toBe(false);
    expect(hasPermission(user, 'admin:proveedores:view')).toBe(false);
    expect(hasPermission(user, 'admin:proveedores:manage')).toBe(false);
    expect(canAccessAdminModule(user)).toBe(false);
  });

  it('permite a soporte_tic dar de alta activos y mantenimiento, pero no editar OCs ni dar de baja', () => {
    const user = { role: 'soporte_tic' as const, active: true };
    expect(hasPermission(user, 'inventario:create')).toBe(true);
    expect(hasPermission(user, 'mantenimiento:manage')).toBe(true);
    expect(hasPermission(user, 'oc:manage')).toBe(false);
    expect(hasPermission(user, 'inventario:edit_critical')).toBe(false);
    expect(hasPermission(user, 'inventario:baja')).toBe(false);
    expect(canAccessAdminModule(user)).toBe(false);
  });

  it('otorga control total al rol admin sin dejarse restringir por overrides', () => {
    const user: AuthUserLike = {
      role: 'admin',
      active: true,
      permissionOverrides: { grant: [], revoke: ['admin:roles:manage', 'auditoria:view'] },
    };
    expect(hasPermission(user, 'admin:empresas:manage')).toBe(true);
    expect(hasPermission(user, 'admin:proveedores:manage')).toBe(true);
    expect(hasPermission(user, 'admin:roles:manage')).toBe(true);
    expect(hasPermission(user, 'admin:users:manage')).toBe(true);
    expect(hasPermission(user, 'inventario:baja')).toBe(true);
    expect(hasPermission(user, 'aprobaciones:decide')).toBe(true);
    expect(getAccessibleAdminTabs(user)).toEqual([
      'empresas',
      'equipos',
      'proveedores',
      'roles',
      'usuarios',
      'auditoria',
    ]);
  });

  it('evalúa excepciones individuales por usuario (conceder/revocar) y consistencia Ver/Editar', () => {
    const userWithGrant: AuthUserLike = {
      role: 'compras',
      active: true,
      permissionOverrides: {
        grant: ['admin:proveedores:manage'],
        revoke: [],
      },
    };
    expect(hasPermission(userWithGrant, 'admin:proveedores:manage')).toBe(true);
    expect(hasPermission(userWithGrant, 'admin:proveedores:view')).toBe(true);
    expect(canAccessAdminTab(userWithGrant, 'proveedores')).toBe(true);
    expect(canManageAdminTab(userWithGrant, 'proveedores')).toBe(true);
    expect(canAccessAdminTab(userWithGrant, 'roles')).toBe(false);
    expect(getAccessibleAdminTabs(userWithGrant)).toEqual(['proveedores']);

    const auditorRevoked: AuthUserLike = {
      role: 'consulta',
      active: true,
      permissionOverrides: {
        grant: [],
        revoke: ['auditoria:view'],
      },
    };
    expect(hasPermission(auditorRevoked, 'auditoria:view')).toBe(false);
    expect(canAccessAdminModule(auditorRevoked)).toBe(false);
    expect(getEffectivePermissions(auditorRevoked)).not.toContain('auditoria:view');
  });

  it('normaliza permisos de rol y overrides manteniendo invariantes Ver <-> Editar y sin redundancias', () => {
    expect(normalizeRolePermissions(['admin:equipos:manage'])).toEqual([
      'admin:equipos:manage',
      'admin:equipos:view',
    ]);

    const normalized = normalizeUserOverrides('consulta', {
      grant: ['auditoria:view', 'admin:equipos:manage'],
      revoke: ['auditoria:view', 'admin:roles:manage'],
    });
    expect(normalized.grant).toEqual(['admin:equipos:manage', 'admin:equipos:view']);
    expect(normalized.revoke).toEqual(['auditoria:view']);
    expect(normalizeUserOverrides('admin', { grant: ['panel:view'], revoke: ['oc:view'] })).toEqual({
      grant: [],
      revoke: [],
    });
  });
});
