import type { UserSession } from '../../domain/entities/types';
import { hasPermission, type PermissionId } from '../../domain/permissions/roles';

export class AuthorizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthorizationError';
  }
}

export function requireAuth(session: UserSession | null): UserSession {
  if (!session || !session.active) {
    throw new AuthorizationError('Debes iniciar sesión para ejecutar esta operación.');
  }
  return session;
}

export function requirePermission(
  session: UserSession | null,
  permission: PermissionId
): UserSession {
  const user = requireAuth(session);
  if (!hasPermission(user, permission)) {
    throw new AuthorizationError(`Permiso requerido: ${permission}`);
  }
  return user;
}

export function requireAnyPermission(
  session: UserSession | null,
  permissions: readonly PermissionId[]
): UserSession {
  const user = requireAuth(session);
  if (!permissions.some((p) => hasPermission(user, p))) {
    throw new AuthorizationError(`Se requiere al menos uno de: ${permissions.join(', ')}`);
  }
  return user;
}

export function assertCanDelegatePermissions(
  actor: UserSession,
  permissions: readonly PermissionId[]
): void {
  if (actor.role === 'admin') {
    return;
  }
  for (const permission of permissions) {
    if (!hasPermission(actor, permission)) {
      throw new AuthorizationError(
        `No puedes asignar o delegar el permiso "${permission}" porque no lo posees.`
      );
    }
  }
}
