import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  assertCanDelegatePermissions,
  AuthorizationError,
  requireAnyPermission,
  requirePermission,
} from '../../../application/guards/authGuard';
import {
  generateSecurePin,
  generateSolicitudCode,
  sha256Hex,
} from '../../../application/services/security';
import {
  resolveEmpresaDesign,
  type ActivoTIC,
  type ApprovalAction,
  type ApprovalTask,
  type AssetLifecycleState,
  type AuditEntry,
  type BandejaPendienteItem,
  type CentroCosto,
  type Empresa,
  type EquipoCatalogo,
  type FormatoControlCalidad,
  type ManagedUser,
  type MantenimientoRegistro,
  type OCPago,
  type OrdenCompra,
  type Proveedor,
  type PublicTrackDTO,
  type Remision,
  type Solicitud,
  type SolicitudCreatedResult,
  type SolicitudCreateInput,
  type UserSession,
} from '../../../domain/entities/types';
import type { AppContainer } from '../../../domain/ports/repositories';
import {
  ALL_PERMISSION_IDS,
  getAllRoleDefinitions,
  getRoleDefinition,
  isPermissionId,
  normalizeRolePermissions,
  normalizeUserOverrides,
  ROLE_IDS,
  ROLES_CATALOG,
  syncRuntimeRoles,
  type PermissionId,
  type RoleDefinition,
  type RoleId,
  type UserPermissionOverrides,
} from '../../../domain/permissions/roles';
import {
  canTransitionAssetState,
  getOCStepLabel,
  OC_FIRST_STEP,
  OC_LAST_STEP,
  SOLICITUD_STEPS,
} from '../../../domain/rules/lifecycle';

interface SupabaseConfig {
  readonly url: string;
  readonly anonKey: string;
}

interface RpcTrackResponse {
  readonly ok: boolean;
  readonly error?: string;
  readonly data?: PublicTrackDTO;
}

interface ProfileRow {
  readonly id: string;
  readonly nombre: string;
  readonly correo: string;
  readonly cargo: string;
  readonly role_id: RoleId;
  readonly activo: boolean;
}

interface UserPermissionRow {
  readonly user_id: string;
  readonly permission_id: string;
  readonly effect: 'grant' | 'revoke';
}

function buildOverridesFromRows(
  role: RoleId,
  rows: readonly UserPermissionRow[]
): UserPermissionOverrides {
  const grant: PermissionId[] = [];
  const revoke: PermissionId[] = [];
  for (const row of rows) {
    const pid = String(row.permission_id);
    if (!isPermissionId(pid)) continue;
    if (row.effect === 'grant') {
      grant.push(pid);
    } else if (row.effect === 'revoke') {
      revoke.push(pid);
    }
  }
  return normalizeUserOverrides(role, { grant, revoke });
}

export function createSupabaseContainer(config: SupabaseConfig): AppContainer {
  const client: SupabaseClient = createClient(config.url, config.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });

  async function fetchProfile(userId: string): Promise<UserSession | null> {
    const [{ data, error }, { data: upRows, error: upErr }] = await Promise.all([
      client
        .from('user_profiles')
        .select('id, nombre, correo, cargo, role_id, activo')
        .eq('id', userId)
        .single<ProfileRow>(),
      client
        .from('user_permissions')
        .select('user_id, permission_id, effect')
        .eq('user_id', userId),
    ]);
    if (error || !data || !data.activo) {
      return null;
    }
    const permissionOverrides =
      !upErr && Array.isArray(upRows)
        ? buildOverridesFromRows(data.role_id, upRows as UserPermissionRow[])
        : { grant: [], revoke: [] };
    return {
      id: data.id,
      nombre: data.nombre,
      correo: data.correo,
      cargo: data.cargo,
      role: data.role_id,
      active: data.activo,
      permissionOverrides,
    };
  }

  async function recordAdminAudit(
    actor: UserSession,
    accion: string,
    entidad: string,
    entidadId: string,
    detalle: string
  ): Promise<void> {
    await client.from('auditoria').insert({
      actor_id: actor.id,
      actor_nombre: actor.nombre,
      actor_rol: actor.role,
      accion,
      entidad,
      entidad_id: entidadId,
      detalle: { mensaje: detalle },
    });
  }

  return {
    mode: 'supabase',

    auth: {
      async getSession(): Promise<UserSession | null> {
        const { data } = await client.auth.getSession();
        const userId = data.session?.user?.id;
        if (!userId) return null;
        return fetchProfile(userId);
      },

      async signIn(correo: string, password: string): Promise<UserSession> {
        const { data, error } = await client.auth.signInWithPassword({
          email: correo.trim(),
          password,
        });
        if (error || !data.user) {
          throw new Error(error?.message ?? 'Credenciales inválidas.');
        }
        const profile = await fetchProfile(data.user.id);
        if (!profile) {
          await client.auth.signOut();
          throw new Error('Tu cuenta no tiene perfil activo en SolicitudTIC.');
        }
        return profile;
      },

      async signOut(): Promise<void> {
        await client.auth.signOut();
      },
    },

    catalogs: {
      async listEmpresas(): Promise<readonly Empresa[]> {
        const { data: empresas, error } = await client
          .from('empresas')
          .select(
            'id, nombre, nit, prefijo_inventario, consecutivo_actual, garantia_defecto_meses, activo, logo_data_url, color_primario, color_secundario, formato_matriz, formato_oc, formato_requisicion'
          )
          .order('nombre');
        if (error) throw new Error(error.message);

        const { data: sedes } = await client.from('sedes').select('empresa_id, nombre').eq('activo', true);
        const sedesByEmp = new Map<string, string[]>();
        for (const s of sedes ?? []) {
          const list = sedesByEmp.get(String(s.empresa_id)) ?? [];
          list.push(String(s.nombre));
          sedesByEmp.set(String(s.empresa_id), list);
        }

        const parseFormato = (raw: unknown): FormatoControlCalidad | undefined => {
          if (!raw || typeof raw !== 'object') return undefined;
          const obj = raw as Record<string, unknown>;
          return {
            codigo: typeof obj.codigo === 'string' ? obj.codigo : '',
            fecha: typeof obj.fecha === 'string' ? obj.fecha : '',
            version: typeof obj.version === 'string' ? obj.version : '',
            pagina: typeof obj.pagina === 'string' ? obj.pagina : '',
          };
        };

        return (empresas ?? []).map((e) => {
          const formatoMatrizParsed = parseFormato(e.formato_matriz);
          const formatoOcParsed = parseFormato(e.formato_oc);
          const formatoReqParsed = parseFormato(e.formato_requisicion);
          const design = resolveEmpresaDesign({
            branding: {
              logoDataUrl: typeof e.logo_data_url === 'string' ? e.logo_data_url : '',
              colorPrimario: typeof e.color_primario === 'string' ? e.color_primario : '',
              colorSecundario: typeof e.color_secundario === 'string' ? e.color_secundario : '',
            },
            ...(formatoMatrizParsed ? { formatoMatriz: formatoMatrizParsed } : {}),
            ...(formatoOcParsed ? { formatoOrdenCompra: formatoOcParsed } : {}),
            ...(formatoReqParsed ? { formatoRequisicion: formatoReqParsed } : {}),
          });
          return {
            id: String(e.id),
            nombre: String(e.nombre),
            nit: String(e.nit),
            sedes: sedesByEmp.get(String(e.id)) ?? [],
            prefijoInventario: String(e.prefijo_inventario),
            consecutivoActual: Number(e.consecutivo_actual),
            garantiaDefectoMeses: Number(e.garantia_defecto_meses),
            activo: Boolean(e.activo),
            branding: design.branding,
            formatoMatriz: design.formatoMatriz,
            formatoOrdenCompra: design.formatoOrdenCompra,
            formatoRequisicion: design.formatoRequisicion,
          };
        });
      },

      async saveEmpresa(empresa, actor: UserSession): Promise<Empresa> {
        requirePermission(actor, 'admin:empresas:manage');
        const sedesClean = [...new Set(empresa.sedes.map((s) => s.trim()).filter(Boolean))];
        const designInput: Pick<
          Empresa,
          'branding' | 'formatoMatriz' | 'formatoOrdenCompra' | 'formatoRequisicion'
        > = {
          ...(empresa.branding ? { branding: empresa.branding } : {}),
          ...(empresa.formatoMatriz ? { formatoMatriz: empresa.formatoMatriz } : {}),
          ...(empresa.formatoOrdenCompra ? { formatoOrdenCompra: empresa.formatoOrdenCompra } : {}),
          ...(empresa.formatoRequisicion ? { formatoRequisicion: empresa.formatoRequisicion } : {}),
        };
        const design = resolveEmpresaDesign(designInput);
        const payload = {
          nombre: empresa.nombre.trim(),
          nit: empresa.nit.trim(),
          prefijo_inventario: empresa.prefijoInventario.trim().toUpperCase(),
          consecutivo_actual: empresa.consecutivoActual,
          garantia_defecto_meses: empresa.garantiaDefectoMeses,
          activo: empresa.activo,
          logo_data_url: design.branding.logoDataUrl,
          color_primario: design.branding.colorPrimario,
          color_secundario: design.branding.colorSecundario,
          formato_matriz: design.formatoMatriz,
          formato_oc: design.formatoOrdenCompra,
          formato_requisicion: design.formatoRequisicion,
        };
        const isEdit = Boolean(empresa.id);
        const { data, error } = empresa.id
          ? await client.from('empresas').update(payload).eq('id', empresa.id).select().single()
          : await client.from('empresas').insert(payload).select().single();
        if (error || !data) throw new Error(error?.message ?? 'Error guardando empresa.');

        const empId = String(data.id);
        const { data: existingSedes } = await client
          .from('sedes')
          .select('id, nombre, ciudad')
          .eq('empresa_id', empId);
        const desiredLower = new Set(sedesClean.map((s) => s.toLowerCase()));
        for (const s of existingSedes ?? []) {
          if (!desiredLower.has(String(s.nombre).toLowerCase())) {
            await client.from('sedes').update({ activo: false }).eq('id', s.id);
          }
        }
        if (sedesClean.length > 0) {
          await client.from('sedes').upsert(
            sedesClean.map((nombre) => ({
              empresa_id: empId,
              nombre,
              ciudad:
                (existingSedes ?? []).find(
                  (es) => String(es.nombre).toLowerCase() === nombre.toLowerCase()
                )?.ciudad ?? 'Principal',
              activo: true,
            })),
            { onConflict: 'empresa_id,nombre' }
          );
        }

        const saved: Empresa = {
          id: empId,
          nombre: String(data.nombre),
          nit: String(data.nit),
          sedes: sedesClean,
          prefijoInventario: String(data.prefijo_inventario),
          consecutivoActual: Number(data.consecutivo_actual),
          garantiaDefectoMeses: Number(data.garantia_defecto_meses),
          activo: Boolean(data.activo),
          branding: design.branding,
          formatoMatriz: design.formatoMatriz,
          formatoOrdenCompra: design.formatoOrdenCompra,
          formatoRequisicion: design.formatoRequisicion,
        };
        await recordAdminAudit(
          actor,
          isEdit ? 'editar' : 'crear',
          'empresa',
          saved.id,
          `Empresa "${saved.nombre}" ${isEdit ? 'editada' : 'creada'} (NIT: ${saved.nit}, prefijo ${saved.prefijoInventario}-000-${saved.consecutivoActual}, Matriz: ${design.formatoMatriz.codigo || '—'} v${design.formatoMatriz.version || '—'}, OC: ${design.formatoOrdenCompra.codigo || '—'} v${design.formatoOrdenCompra.version || '—'}, Req: ${design.formatoRequisicion.codigo || '—'} v${design.formatoRequisicion.version || '—'}, colores: ${design.branding.colorPrimario}/${design.branding.colorSecundario}, estado: ${saved.activo ? 'Activo' : 'Inactivo'}).`
        );
        return saved;
      },

      async deleteEmpresa(id: string, actor: UserSession): Promise<void> {
        requirePermission(actor, 'admin:empresas:manage');
        const { data: existing, error: fetchErr } = await client
          .from('empresas')
          .select('id, nombre, nit')
          .eq('id', id)
          .single();
        if (fetchErr || !existing) {
          throw new Error('Empresa no encontrada.');
        }

        const { error: delErr } = await client.from('empresas').delete().eq('id', id);
        if (delErr) {
          if (delErr.code === '23503') {
            throw new Error(
              'No es posible eliminar la empresa porque tiene solicitudes o activos asociados. Puedes inactivarla desde Editar.'
            );
          }
          throw new Error(delErr.message);
        }

        await recordAdminAudit(
          actor,
          'eliminar',
          'empresa',
          String(existing.id),
          `Empresa "${String(existing.nombre)}" eliminada (NIT: ${String(existing.nit)}).`
        );
      },

      async listCentrosCosto(): Promise<readonly CentroCosto[]> {
        const { data, error } = await client
          .from('centros_costo')
          .select('id, empresa_id, codigo, nombre')
          .eq('activo', true)
          .order('codigo');
        if (error) throw new Error(error.message);
        return (data ?? []).map((c) => ({
          id: String(c.id),
          empresaId: String(c.empresa_id),
          codigo: String(c.codigo),
          nombre: String(c.nombre),
        }));
      },

      async listProveedores(): Promise<readonly Proveedor[]> {
        const { data, error } = await client
          .from('proveedores')
          .select('id, razon_social, nit, direccion, telefono, correo, activo')
          .order('razon_social');
        if (error) throw new Error(error.message);
        return (data ?? []).map((p) => ({
          id: String(p.id),
          razonSocial: String(p.razon_social),
          nit: String(p.nit),
          direccion: String(p.direccion),
          telefono: String(p.telefono),
          correo: String(p.correo),
          activo: Boolean(p.activo),
        }));
      },

      async saveProveedor(proveedor, actor: UserSession): Promise<Proveedor> {
        requirePermission(actor, 'admin:proveedores:manage');
        const payload = {
          razon_social: proveedor.razonSocial.trim(),
          nit: proveedor.nit.trim(),
          direccion: proveedor.direccion.trim(),
          telefono: proveedor.telefono.trim(),
          correo: proveedor.correo.trim(),
          activo: proveedor.activo,
        };
        const isEdit = Boolean(proveedor.id);
        const { data, error } = proveedor.id
          ? await client.from('proveedores').update(payload).eq('id', proveedor.id).select().single()
          : await client.from('proveedores').insert(payload).select().single();
        if (error || !data) throw new Error(error?.message ?? 'Error guardando proveedor.');
        const saved: Proveedor = {
          id: String(data.id),
          razonSocial: String(data.razon_social),
          nit: String(data.nit),
          direccion: String(data.direccion),
          telefono: String(data.telefono),
          correo: String(data.correo),
          activo: Boolean(data.activo),
        };
        await recordAdminAudit(
          actor,
          isEdit ? 'editar' : 'crear',
          'proveedor',
          saved.id,
          `Proveedor "${saved.razonSocial}" ${isEdit ? 'editado' : 'creado'} (NIT: ${saved.nit}, estado: ${saved.activo ? 'Activo' : 'Inactivo'}).`
        );
        return saved;
      },

      async listEquiposCatalogo(): Promise<readonly EquipoCatalogo[]> {
        const { data, error } = await client
          .from('catalogo_equipos')
          .select('id, nombre, categoria, activo')
          .order('nombre');
        if (error) throw new Error(error.message);
        return (data ?? []).map((e) => ({
          id: String(e.id),
          nombre: String(e.nombre),
          categoria: e.categoria as EquipoCatalogo['categoria'],
          activo: Boolean(e.activo),
        }));
      },

      async saveEquipoCatalogo(equipo, actor: UserSession): Promise<EquipoCatalogo> {
        requirePermission(actor, 'admin:equipos:manage');
        const payload = {
          nombre: equipo.nombre.trim(),
          categoria: equipo.categoria,
          activo: equipo.activo,
        };
        const isEdit = Boolean(equipo.id);
        const { data, error } = equipo.id
          ? await client
              .from('catalogo_equipos')
              .update(payload)
              .eq('id', equipo.id)
              .select()
              .single()
          : await client.from('catalogo_equipos').insert(payload).select().single();
        if (error || !data) throw new Error(error?.message ?? 'Error guardando equipo.');
        const saved: EquipoCatalogo = {
          id: String(data.id),
          nombre: String(data.nombre),
          categoria: data.categoria as EquipoCatalogo['categoria'],
          activo: Boolean(data.activo),
        };
        await recordAdminAudit(
          actor,
          isEdit ? 'editar' : 'crear',
          'catalogo_equipo',
          saved.id,
          `Catálogo de equipos: "${saved.nombre}" ${isEdit ? 'editado' : 'creado'} (categoría: ${saved.categoria}, estado: ${saved.activo ? 'Activo' : 'Inactivo'}).`
        );
        return saved;
      },

      async listRoles(): Promise<readonly RoleDefinition[]> {
        const [{ data: roleRows, error: roleErr }, { data: rpRows, error: rpErr }] =
          await Promise.all([
            client.from('roles').select('*'),
            client.from('role_permissions').select('role_id, permission_id'),
          ]);

        if (roleErr || rpErr || !roleRows || roleRows.length === 0) {
          return getAllRoleDefinitions();
        }

        const permsByRole = new Map<RoleId, PermissionId[]>();
        for (const row of rpRows ?? []) {
          const rid = String(row.role_id) as RoleId;
          const pidRaw = String(row.permission_id);
          if (!isPermissionId(pidRaw)) continue;
          const list = permsByRole.get(rid) ?? [];
          list.push(pidRaw);
          permsByRole.set(rid, list);
        }

        const rowById = new Map<RoleId, Record<string, unknown>>();
        for (const row of roleRows) {
          rowById.set(String(row.id) as RoleId, row as Record<string, unknown>);
        }

        const roles: RoleDefinition[] = ROLE_IDS.map((id) => {
          const fallback = ROLES_CATALOG[id];
          const row = rowById.get(id);
          return {
            id,
            label: row?.nombre ? String(row.nombre) : fallback.label,
            description: row?.descripcion !== undefined ? String(row.descripcion) : fallback.description,
            active: id === 'admin' ? true : row?.activo !== undefined ? Boolean(row.activo) : true,
            permissions:
              id === 'admin'
                ? [...ALL_PERMISSION_IDS]
                : permsByRole.has(id)
                  ? normalizeRolePermissions(permsByRole.get(id) ?? [])
                  : normalizeRolePermissions(fallback.permissions),
          };
        });
        syncRuntimeRoles(roles);
        return roles;
      },

      async saveRole(role, actor: UserSession): Promise<RoleDefinition> {
        requirePermission(actor, 'admin:roles:manage');
        if (role.id === 'admin' && actor.role !== 'admin') {
          throw new AuthorizationError(
            'Solo el Administrador TIC puede modificar el rol Administrador TIC.'
          );
        }

        const safeActive = role.id === 'admin' ? true : role.active;
        const safePermissions =
          role.id === 'admin'
            ? [...ALL_PERMISSION_IDS]
            : normalizeRolePermissions(role.permissions);

        if (role.id !== 'admin') {
          const { data: prevRpRows } = await client
            .from('role_permissions')
            .select('permission_id')
            .eq('role_id', role.id);
          const prevPerms = new Set<PermissionId>(
            Array.isArray(prevRpRows) && prevRpRows.length > 0
              ? prevRpRows
                  .map((r) => String(r.permission_id))
                  .filter((p): p is PermissionId => isPermissionId(p))
              : getRoleDefinition(role.id).permissions
          );
          const added = safePermissions.filter((p) => !prevPerms.has(p));
          assertCanDelegatePermissions(actor, added);
        }

        const { error: roleErr } = await client
          .from('roles')
          .update({
            nombre: role.label.trim(),
            descripcion: role.description.trim(),
            activo: safeActive,
          })
          .eq('id', role.id);
        if (roleErr) throw new Error(roleErr.message);

        if (role.id !== 'admin') {
          const { error: delErr } = await client
            .from('role_permissions')
            .delete()
            .eq('role_id', role.id);
          if (delErr) throw new Error(delErr.message);

          if (safePermissions.length > 0) {
            const { error: insErr } = await client.from('role_permissions').insert(
              safePermissions.map((permission_id) => ({
                role_id: role.id,
                permission_id,
              }))
            );
            if (insErr) throw new Error(insErr.message);
          }
        }

        const updated: RoleDefinition = {
          id: role.id,
          label: role.label.trim(),
          description: role.description.trim(),
          active: safeActive,
          permissions: safePermissions,
        };
        const merged = getAllRoleDefinitions().map((r) => (r.id === updated.id ? updated : r));
        syncRuntimeRoles(merged);

        await recordAdminAudit(
          actor,
          'editar',
          'rol_rbac',
          updated.id,
          `Rol RBAC "${updated.label}" (${updated.id}) actualizado (${updated.permissions.length} permisos, estado: ${updated.active ? 'Activo' : 'Inactivo'}).`
        );
        return updated;
      },

      async listUsers(actor: UserSession): Promise<readonly ManagedUser[]> {
        requireAnyPermission(actor, ['admin:users:view', 'admin:users:manage']);
        const [{ data: profiles, error: profErr }, { data: permRows, error: permErr }] =
          await Promise.all([
            client
              .from('user_profiles')
              .select('id, nombre, correo, cargo, role_id, activo')
              .order('nombre'),
            client.from('user_permissions').select('user_id, permission_id, effect'),
          ]);
        if (profErr) throw new Error(profErr.message);

        const rowsByUser = new Map<string, UserPermissionRow[]>();
        if (!permErr) {
          for (const row of (permRows ?? []) as UserPermissionRow[]) {
            const uid = String(row.user_id);
            const list = rowsByUser.get(uid) ?? [];
            list.push(row);
            rowsByUser.set(uid, list);
          }
        }

        return (profiles ?? []).map((p) => {
          const roleId = p.role_id as RoleId;
          return {
            id: String(p.id),
            nombre: String(p.nombre),
            correo: String(p.correo),
            cargo: String(p.cargo),
            role: roleId,
            active: Boolean(p.activo),
            permissionOverrides: buildOverridesFromRows(
              roleId,
              rowsByUser.get(String(p.id)) ?? []
            ),
          };
        });
      },

      async saveUserAccess(input, actor: UserSession): Promise<ManagedUser> {
        requirePermission(actor, 'admin:users:manage');

        const [{ data: target, error: targetErr }, { data: existingPermRows }] = await Promise.all([
          client
            .from('user_profiles')
            .select('id, nombre, correo, cargo, role_id, activo')
            .eq('id', input.userId)
            .single<ProfileRow>(),
          client
            .from('user_permissions')
            .select('user_id, permission_id, effect')
            .eq('user_id', input.userId),
        ]);
        if (targetErr || !target) {
          throw new Error('Usuario no encontrado.');
        }

        if ((target.role_id === 'admin' || input.role === 'admin') && actor.role !== 'admin') {
          throw new AuthorizationError(
            'Solo el Administrador TIC puede gestionar cuentas con rol Administrador TIC.'
          );
        }

        if (
          target.id === actor.id &&
          (!input.active || (target.role_id === 'admin' && input.role !== 'admin'))
        ) {
          throw new Error(
            'No puedes desactivar tu propia cuenta ni cambiar tu rol de Administrador TIC.'
          );
        }

        if (target.role_id === 'admin' && (!input.active || input.role !== 'admin')) {
          const { count } = await client
            .from('user_profiles')
            .select('id', { count: 'exact', head: true })
            .eq('role_id', 'admin')
            .eq('activo', true)
            .neq('id', target.id);
          if (!count || count === 0) {
            throw new Error('Debe existir al menos un Administrador TIC activo en el sistema.');
          }
        }

        const prevOverrides = buildOverridesFromRows(
          target.role_id,
          (existingPermRows ?? []) as UserPermissionRow[]
        );
        const nextOverrides = normalizeUserOverrides(input.role, input.permissionOverrides);

        if (actor.role !== 'admin') {
          if (input.role !== target.role_id) {
            assertCanDelegatePermissions(actor, getRoleDefinition(input.role).permissions);
          }
          const addedGrants = nextOverrides.grant.filter((p) => !prevOverrides.grant.includes(p));
          assertCanDelegatePermissions(actor, addedGrants);
        }

        const { error: updErr } = await client
          .from('user_profiles')
          .update({
            role_id: input.role,
            activo: input.active,
            updated_at: new Date().toISOString(),
          })
          .eq('id', target.id);
        if (updErr) throw new Error(updErr.message);

        const { error: delErr } = await client
          .from('user_permissions')
          .delete()
          .eq('user_id', target.id);
        if (delErr) throw new Error(delErr.message);

        if (input.role !== 'admin') {
          const rowsToInsert = [
            ...nextOverrides.grant.map((permission_id) => ({
              user_id: target.id,
              permission_id,
              effect: 'grant' as const,
              granted_by: actor.id,
            })),
            ...nextOverrides.revoke.map((permission_id) => ({
              user_id: target.id,
              permission_id,
              effect: 'revoke' as const,
              granted_by: actor.id,
            })),
          ];
          if (rowsToInsert.length > 0) {
            const { error: insErr } = await client.from('user_permissions').insert(rowsToInsert);
            if (insErr) throw new Error(insErr.message);
          }
        }

        const updated: ManagedUser = {
          id: target.id,
          nombre: target.nombre,
          correo: target.correo,
          cargo: target.cargo,
          role: input.role,
          active: input.active,
          permissionOverrides: nextOverrides,
        };

        const changes: string[] = [
          `usuario: ${updated.correo}`,
          `rol: ${updated.role}`,
          `estado: ${updated.active ? 'Activo' : 'Inactivo'}`,
        ];
        if (nextOverrides.grant.length > 0) {
          changes.push(`concedidos: ${nextOverrides.grant.join(', ')}`);
        }
        if (nextOverrides.revoke.length > 0) {
          changes.push(`revocados: ${nextOverrides.revoke.join(', ')}`);
        }

        await recordAdminAudit(
          actor,
          'editar',
          'usuario_permisos',
          updated.id,
          `Acceso de "${updated.nombre}" actualizado (${changes.join(' · ')}).`
        );
        return updated;
      },
    },

    solicitudes: {
      async createPublic(input: SolicitudCreateInput): Promise<SolicitudCreatedResult> {
        const codigo = generateSolicitudCode();
        const pinPlano = generateSecurePin();
        const pinHash = await sha256Hex(`${codigo}:${pinPlano}`);

        const { data: empData, error: empErr } = await client
          .from('empresas')
          .select('id')
          .eq('nombre', input.solicitante.empresa)
          .single();
        if (empErr || !empData) {
          throw new Error('Empresa seleccionada no válida.');
        }

        const { data: solRow, error: solErr } = await client
          .from('solicitudes')
          .insert({
            codigo,
            pin_hash: pinHash,
            tipo: input.tipo,
            empresa_id: empData.id,
            solicitante_nombre: input.solicitante.nombre,
            solicitante_cargo: input.solicitante.cargo,
            solicitante_cedula: input.solicitante.cedula,
            solicitante_telefono: input.solicitante.telefono,
            solicitante_correo: input.solicitante.correo,
            solicitante_area: input.solicitante.area,
          })
          .select('id, created_at')
          .single();

        if (solErr || !solRow) {
          throw new Error(solErr?.message ?? 'No fue posible registrar la solicitud.');
        }

        const itemsPayload = input.items.map((it, idx) => ({
          solicitud_id: solRow.id,
          linea: idx + 1,
          descripcion: it.descripcion,
          cantidad: it.cantidad,
          motivo: it.motivo,
          motivo_detalle: it.motivoDetalle,
          observaciones: it.observaciones,
          receptores: it.receptores,
        }));
        const { error: itemErr } = await client.from('solicitud_items').insert(itemsPayload);
        if (itemErr) throw new Error(itemErr.message);

        const createdDate = String(solRow.created_at).slice(0, 10);
        const solicitud: Solicitud = {
          id: String(solRow.id),
          codigo,
          tipo: input.tipo,
          pasoActual: 1,
          estado: 'en_curso',
          motivoCancelacion: null,
          canceladaAt: null,
          fechaLimite: null,
          centroCosto: input.centroCosto,
          solicitante: input.solicitante,
          items: input.items.map((it, i) => ({ ...it, id: `${solRow.id}_${i}` })),
          historial: [
            {
              paso: 1,
              etiqueta: 'Solicitud recibida',
              nota: 'Radicada en Portal Público',
              actorNombre: input.solicitante.nombre,
              fechaISO: createdDate,
            },
          ],
          createdAt: createdDate,
        };
        return { solicitud, pinPlano };
      },

      async trackPublic(codigo: string, pin: string): Promise<PublicTrackDTO> {
        const { data, error } = await client.rpc('track_solicitud_public', {
          p_codigo: codigo.trim().toUpperCase(),
          p_pin: pin.trim(),
        });
        if (error) throw new Error(error.message);
        const res = data as RpcTrackResponse;
        if (!res.ok || !res.data) {
          throw new Error(res.error ?? 'Solicitud no encontrada o PIN inválido.');
        }
        return res.data;
      },

      async cancelPublic(): Promise<void> {
        throw new Error(
          'La cancelación pública en Supabase requiere la función RPC cancel_solicitud_public desplegada en SQL.'
        );
      },

      async listAll(): Promise<readonly Solicitud[]> {
        const { data, error } = await client
          .from('solicitudes')
          .select('*, empresas(nombre), sedes(nombre), solicitud_items(*), solicitud_historial(*)')
          .order('created_at', { ascending: false });
        if (error) throw new Error(error.message);
        return (data ?? []).map((row) => ({
          id: String(row.id),
          codigo: String(row.codigo),
          tipo: row.tipo as Solicitud['tipo'],
          pasoActual: Number(row.paso_actual),
          estado: row.estado as Solicitud['estado'],
          motivoCancelacion: row.motivo_cancelacion ? String(row.motivo_cancelacion) : null,
          canceladaAt: row.cancelada_at ? String(row.cancelada_at) : null,
          fechaLimite: row.fecha_limite ? String(row.fecha_limite) : null,
          centroCosto: '',
          solicitante: {
            nombre: String(row.solicitante_nombre),
            cargo: String(row.solicitante_cargo),
            cedula: String(row.solicitante_cedula),
            telefono: String(row.solicitante_telefono),
            correo: String(row.solicitante_correo),
            empresa: String((row.empresas as { nombre?: string } | null)?.nombre ?? ''),
            area: String(row.solicitante_area),
            sede: String((row.sedes as { nombre?: string } | null)?.nombre ?? ''),
          },
          items: Array.isArray(row.solicitud_items) ? row.solicitud_items : [],
          historial: Array.isArray(row.solicitud_historial) ? row.solicitud_historial : [],
          createdAt: String(row.created_at).slice(0, 10),
        }));
      },

      async advanceStep(id: string, nota: string, actor: UserSession): Promise<Solicitud> {
        requirePermission(actor, 'solicitudes:advance');
        const all = await this.listAll();
        const current = all.find((s) => s.id === id);
        if (!current) throw new Error('Solicitud no encontrada.');
        const nextStep = Math.min(SOLICITUD_STEPS.length, current.pasoActual + 1);
        const estado = nextStep >= SOLICITUD_STEPS.length ? 'completada' : 'en_curso';
        const { error } = await client
          .from('solicitudes')
          .update({ paso_actual: nextStep, estado })
          .eq('id', id);
        if (error) throw new Error(error.message);
        const label = SOLICITUD_STEPS.find((s) => s.id === nextStep)?.label ?? `Paso ${nextStep}`;
        await client.from('solicitud_historial').insert({
          solicitud_id: id,
          paso: nextStep,
          etiqueta: label,
          nota: nota.trim(),
          actor_id: actor.id,
          actor_nombre: actor.nombre,
        });
        return { ...current, pasoActual: nextStep, estado };
      },

      async stepBack(id: string, nota: string, actor: UserSession): Promise<Solicitud> {
        requirePermission(actor, 'solicitudes:advance');
        const all = await this.listAll();
        const current = all.find((s) => s.id === id);
        if (!current || current.pasoActual <= 1) throw new Error('No se puede retroceder.');
        const prevStep = current.pasoActual - 1;
        const { error } = await client
          .from('solicitudes')
          .update({ paso_actual: prevStep, estado: 'en_curso' })
          .eq('id', id);
        if (error) throw new Error(error.message);
        await client.from('solicitud_historial').insert({
          solicitud_id: id,
          paso: prevStep,
          etiqueta: `Retroceso a paso ${prevStep}`,
          nota: nota.trim(),
          actor_id: actor.id,
          actor_nombre: actor.nombre,
        });
        return { ...current, pasoActual: prevStep, estado: 'en_curso' };
      },

      async cancelAdmin(id: string, motivo: string, actor: UserSession): Promise<Solicitud> {
        requirePermission(actor, 'solicitudes:cancel');
        const all = await this.listAll();
        const current = all.find((s) => s.id === id);
        if (!current) throw new Error('Solicitud no encontrada.');
        const now = new Date().toISOString();
        const { error } = await client
          .from('solicitudes')
          .update({ estado: 'cancelada', motivo_cancelacion: motivo.trim(), cancelada_at: now })
          .eq('id', id);
        if (error) throw new Error(error.message);
        return { ...current, estado: 'cancelada', motivoCancelacion: motivo.trim(), canceladaAt: now };
      },
    },

    ordenes: {
      async listAll(): Promise<readonly OrdenCompra[]> {
        const { data, error } = await client
          .from('ordenes_compra')
          .select('*, solicitudes(codigo), oc_items(*), oc_pagos(*)')
          .order('created_at', { ascending: false });
        if (error) throw new Error(error.message);
        return (data ?? []).map((row) => ({
          id: String(row.id),
          solicitudId: String(row.solicitud_id),
          solicitudCodigo: String((row.solicitudes as { codigo?: string } | null)?.codigo ?? ''),
          numeroOrden: String(row.numero_orden),
          fecha: String(row.fecha),
          proveedor: String(row.proveedor_nombre),
          proveedorNit: String(row.proveedor_nit),
          formaPago: String(row.forma_pago),
          cotizacionRef: String(row.cotizacion_ref),
          descuento: Number(row.descuento),
          observaciones: String(row.observaciones),
          pasoOc: Number(row.paso_oc),
          pagadoCompleto: Boolean(row.pagado_completo),
          elaboradoPor: String(row.elaborado_por),
          revisoPor: String(row.reviso_por),
          voboPor: String(row.vobo_por),
          items: Array.isArray(row.oc_items)
            ? row.oc_items.map((it: Record<string, unknown>) => ({
                id: String(it.id),
                solicitudItemId: it.solicitud_item_id ? String(it.solicitud_item_id) : null,
                descripcion: String(it.descripcion),
                cantidad: Number(it.cantidad),
                valorUnitario: Number(it.valor_unitario),
                ivaRate: Number(it.iva_rate),
              }))
            : [],
          pagos: Array.isArray(row.oc_pagos)
            ? row.oc_pagos.map((p: Record<string, unknown>) => ({
                id: String(p.id),
                monto: Number(p.monto),
                fecha: String(p.fecha),
                referencia: String(p.referencia),
              }))
            : [],
          historial: [],
          createdAt: String(row.created_at).slice(0, 10),
        }));
      },

      async listBySolicitud(solicitudId: string): Promise<readonly OrdenCompra[]> {
        const all = await this.listAll();
        return all.filter((o) => o.solicitudId === solicitudId);
      },

      async save(input, actor: UserSession): Promise<OrdenCompra> {
        requirePermission(actor, 'oc:manage');
        const payload = {
          solicitud_id: input.solicitudId,
          numero_orden: input.numeroOrden,
          fecha: input.fecha,
          proveedor_nombre: input.proveedor,
          proveedor_nit: input.proveedorNit,
          forma_pago: input.formaPago,
          cotizacion_ref: input.cotizacionRef,
          descuento: input.descuento,
          observaciones: input.observaciones,
          paso_oc: OC_FIRST_STEP,
          pagado_completo: input.pagadoCompleto,
          elaborado_por: input.elaboradoPor,
          reviso_por: input.revisoPor,
          vobo_por: input.voboPor,
          created_by: actor.id,
        };
        const { data, error } = input.id
          ? await client.from('ordenes_compra').update(payload).eq('id', input.id).select().single()
          : await client.from('ordenes_compra').insert(payload).select().single();
        if (error || !data) throw new Error(error?.message ?? 'Error guardando OC.');

        const ocId = String(data.id);
        await client.from('oc_items').delete().eq('oc_id', ocId);
        const { error: itemErr } = await client.from('oc_items').insert(
          input.items.map((it) => ({
            oc_id: ocId,
            solicitud_item_id: it.solicitudItemId,
            descripcion: it.descripcion,
            cantidad: it.cantidad,
            valor_unitario: it.valorUnitario,
            iva_rate: it.ivaRate,
          }))
        );
        if (itemErr) throw new Error(itemErr.message);

        return {
          ...input,
          id: ocId,
          pasoOc: Number(data.paso_oc),
          pagos: [],
          historial: [],
          createdAt: String(data.created_at).slice(0, 10),
        };
      },

      async advanceStep(ocId: string, nota: string, actor: UserSession): Promise<OrdenCompra> {
        requirePermission(actor, 'oc:manage');
        const all = await this.listAll();
        const oc = all.find((o) => o.id === ocId);
        if (!oc || oc.pasoOc > OC_LAST_STEP) throw new Error('OC no encontrada o completada.');
        const nextStep = oc.pasoOc + 1;
        const { error } = await client
          .from('ordenes_compra')
          .update({ paso_oc: nextStep })
          .eq('id', ocId);
        if (error) throw new Error(error.message);
        return {
          ...oc,
          pasoOc: nextStep,
          historial: [
            ...oc.historial,
            {
              paso: nextStep,
              etiqueta: getOCStepLabel(nextStep),
              nota,
              usuario: actor.nombre,
              fechaISO: new Date().toISOString().slice(0, 10),
            },
          ],
        };
      },

      async stepBack(ocId: string, actor: UserSession): Promise<OrdenCompra> {
        requirePermission(actor, 'oc:manage');
        const all = await this.listAll();
        const oc = all.find((o) => o.id === ocId);
        if (!oc || oc.pasoOc <= OC_FIRST_STEP) throw new Error('No es posible retroceder.');
        const prevStep = oc.pasoOc - 1;
        const { error } = await client
          .from('ordenes_compra')
          .update({ paso_oc: prevStep })
          .eq('id', ocId);
        if (error) throw new Error(error.message);
        return { ...oc, pasoOc: prevStep };
      },

      async addPayment(ocId: string, pago: Omit<OCPago, 'id'>, actor: UserSession): Promise<OrdenCompra> {
        requirePermission(actor, 'oc:manage');
        const { error } = await client.from('oc_pagos').insert({
          oc_id: ocId,
          monto: pago.monto,
          fecha: pago.fecha,
          referencia: pago.referencia,
          created_by: actor.id,
        });
        if (error) throw new Error(error.message);
        const all = await this.listAll();
        const oc = all.find((o) => o.id === ocId);
        if (!oc) throw new Error('OC no encontrada.');
        return oc;
      },

      async togglePagadoCompleto(ocId: string, pagado: boolean, actor: UserSession): Promise<OrdenCompra> {
        requirePermission(actor, 'oc:manage');
        const { error } = await client
          .from('ordenes_compra')
          .update({ pagado_completo: pagado })
          .eq('id', ocId);
        if (error) throw new Error(error.message);
        const all = await this.listAll();
        const oc = all.find((o) => o.id === ocId);
        if (!oc) throw new Error('OC no encontrada.');
        return oc;
      },
    },

    remisiones: {
      async listAll(): Promise<readonly Remision[]> {
        const { data, error } = await client
          .from('remisiones')
          .select('*, solicitudes(codigo), ordenes_compra(numero_orden), remision_items(*)')
          .order('created_at', { ascending: false });
        if (error) throw new Error(error.message);
        return (data ?? []).map((r) => ({
          id: String(r.id),
          solicitudId: String(r.solicitud_id),
          solicitudCodigo: String((r.solicitudes as { codigo?: string } | null)?.codigo ?? ''),
          ocId: String(r.oc_id),
          numeroOrden: String((r.ordenes_compra as { numero_orden?: string } | null)?.numero_orden ?? ''),
          numeroRemision: String(r.numero_remision),
          fechaEntrega: String(r.fecha_entrega),
          observaciones: String(r.observaciones),
          items: Array.isArray(r.remision_items)
            ? r.remision_items.map((it: Record<string, unknown>) => ({
                id: String(it.id),
                ocItemId: it.oc_item_id ? String(it.oc_item_id) : null,
                descripcion: String(it.descripcion),
                serial: String(it.serial),
                estadoFisico: it.estado_fisico as Remision['items'][number]['estadoFisico'],
                recibido: Boolean(it.recibido),
                registradoInventario: Boolean(it.registrado_inventario),
              }))
            : [],
          createdAt: String(r.created_at).slice(0, 10),
        }));
      },

      async listBySolicitud(solicitudId: string): Promise<readonly Remision[]> {
        const all = await this.listAll();
        return all.filter((r) => r.solicitudId === solicitudId);
      },

      async create(input, actor: UserSession): Promise<Remision> {
        requirePermission(actor, 'remisiones:manage');
        const { data, error } = await client
          .from('remisiones')
          .insert({
            solicitud_id: input.solicitudId,
            oc_id: input.ocId,
            numero_remision: input.numeroRemision,
            fecha_entrega: input.fechaEntrega,
            observaciones: input.observaciones,
            created_by: actor.id,
          })
          .select()
          .single();
        if (error || !data) throw new Error(error?.message ?? 'Error registrando remisión.');
        const remId = String(data.id);
        const { error: itemErr } = await client.from('remision_items').insert(
          input.items.map((it) => ({
            remision_id: remId,
            oc_item_id: it.ocItemId,
            descripcion: it.descripcion,
            serial: it.serial,
            estado_fisico: it.estadoFisico,
            recibido: it.recibido,
            registrado_inventario: false,
          }))
        );
        if (itemErr) throw new Error(itemErr.message);
        return { ...input, id: remId, createdAt: String(data.created_at).slice(0, 10) };
      },

      async getBandejaPendientes(): Promise<readonly BandejaPendienteItem[]> {
        const rems = await this.listAll();
        const out: BandejaPendienteItem[] = [];
        for (const rem of rems) {
          for (const it of rem.items) {
            if (!it.recibido || it.registradoInventario) continue;
            out.push({
              remisionId: rem.id,
              remisionItemId: it.id,
              numeroRemision: rem.numeroRemision,
              fechaEntrega: rem.fechaEntrega,
              solicitudId: rem.solicitudId,
              solicitudCodigo: rem.solicitudCodigo,
              ocId: rem.ocId,
              numeroOrden: rem.numeroOrden,
              empresa: '',
              sede: '',
              centroCosto: '',
              descripcion: it.descripcion,
              serial: it.serial,
              destinatarioNombre: 'Ver solicitud',
              diasEnBodega: 0,
            });
          }
        }
        return out;
      },
    },

    activos: {
      async listAll(): Promise<readonly ActivoTIC[]> {
        const { data, error } = await client
          .from('activos')
          .select('*, empresas(nombre), sedes(nombre), centros_costo(codigo, nombre)')
          .order('created_at', { ascending: false });
        if (error) throw new Error(error.message);
        return (data ?? []).map((a) => {
          const hw = (a.hardware_specs ?? {}) as Record<string, string>;
          const red = (a.red_specs ?? {}) as Record<string, string>;
          const sw = (a.software_specs ?? {}) as {
            sistemaOperativo?: string;
            softwareInstalado?: string[];
            licenciaTipo?: string;
          };
          const cc = a.centros_costo as { codigo?: string; nombre?: string } | null;
          return {
            id: String(a.id),
            codigoInventario: String(a.codigo_inventario),
            placaActivoFijo: a.placa_activo_fijo ? String(a.placa_activo_fijo) : '',
            serial: String(a.serial),
            tipoRegistro: a.tipo_registro as ActivoTIC['tipoRegistro'],
            activoPadreId: a.activo_padre_id ? String(a.activo_padre_id) : null,
            tipoEquipo: String(a.tipo_equipo),
            marcaModelo: String(a.marca_modelo),
            estadoCicloVida: a.estado_ciclo_vida as AssetLifecycleState,
            condicionFisica: a.condicion_fisica as ActivoTIC['condicionFisica'],
            empresa: String((a.empresas as { nombre?: string } | null)?.nombre ?? ''),
            sede: String((a.sedes as { nombre?: string } | null)?.nombre ?? ''),
            centroCosto: cc ? `${cc.codigo ?? ''} ${cc.nombre ?? ''}`.trim() : '',
            solicitudId: a.solicitud_id ? String(a.solicitud_id) : null,
            ocId: a.oc_id ? String(a.oc_id) : null,
            remisionItemId: a.remision_item_id ? String(a.remision_item_id) : null,
            numeroFactura: String(a.numero_factura),
            fechaAdquisicion: String(a.fecha_adquisicion),
            costoAdquisicion: Number(a.costo_adquisicion),
            valorResidual: Number(a.valor_residual),
            vidaUtilMeses: Number(a.vida_util_meses),
            garantiaMeses: Number(a.garantia_meses),
            responsableNombre: String(a.responsable_nombre),
            responsableCedula: String(a.responsable_cedula),
            responsableCargo: String(a.responsable_cargo),
            responsableArea: String(a.responsable_area),
            procesador: hw.procesador ?? '',
            ram: hw.ram ?? '',
            disco: hw.disco ?? '',
            hostname: red.hostname ?? '',
            macWifi: red.macWifi ?? '',
            macEth: red.macEth ?? '',
            ipWifi: red.ipWifi ?? '',
            ipEth: red.ipEth ?? '',
            sistemaOperativo: sw.sistemaOperativo ?? '',
            softwareInstalado: sw.softwareInstalado ?? [],
            licenciaTipo: sw.licenciaTipo ?? '',
            observaciones: String(a.observaciones),
            historialAsignaciones: [],
            createdAt: String(a.created_at).slice(0, 10),
          };
        });
      },

      async register(input, actor: UserSession): Promise<ActivoTIC> {
        requirePermission(actor, 'inventario:create');
        const { data: empRow } = await client
          .from('empresas')
          .select('id')
          .eq('nombre', input.empresa)
          .single();
        if (!empRow) throw new Error('Empresa no encontrada.');

        const { data, error } = await client
          .from('activos')
          .insert({
            codigo_inventario: input.codigoInventario,
            placa_activo_fijo: input.placaActivoFijo || null,
            serial: input.serial,
            tipo_registro: input.tipoRegistro,
            activo_padre_id: input.activoPadreId,
            tipo_equipo: input.tipoEquipo,
            marca_modelo: input.marcaModelo,
            estado_ciclo_vida: input.estadoCicloVida,
            condicion_fisica: input.condicionFisica,
            empresa_id: empRow.id,
            solicitud_id: input.solicitudId,
            oc_id: input.ocId,
            remision_item_id: input.remisionItemId,
            numero_factura: input.numeroFactura,
            fecha_adquisicion: input.fechaAdquisicion,
            costo_adquisicion: input.costoAdquisicion,
            valor_residual: input.valorResidual,
            vida_util_meses: input.vidaUtilMeses,
            garantia_meses: input.garantiaMeses,
            responsable_nombre: input.responsableNombre,
            responsable_cedula: input.responsableCedula,
            responsable_cargo: input.responsableCargo,
            responsable_area: input.responsableArea,
            hardware_specs: { procesador: input.procesador, ram: input.ram, disco: input.disco },
            red_specs: {
              hostname: input.hostname,
              macWifi: input.macWifi,
              macEth: input.macEth,
              ipWifi: input.ipWifi,
              ipEth: input.ipEth,
            },
            software_specs: {
              sistemaOperativo: input.sistemaOperativo,
              softwareInstalado: input.softwareInstalado,
              licenciaTipo: input.licenciaTipo,
            },
            observaciones: input.observaciones,
            created_by: actor.id,
          })
          .select()
          .single();

        if (error || !data) throw new Error(error?.message ?? 'Error registrando activo.');
        if (input.remisionItemId) {
          await client
            .from('remision_items')
            .update({ registrado_inventario: true })
            .eq('id', input.remisionItemId);
        }
        return {
          ...input,
          id: String(data.id),
          historialAsignaciones: [],
          createdAt: String(data.created_at).slice(0, 10),
        };
      },

      async updateCritical(activoId, patch, actor: UserSession): Promise<ActivoTIC> {
        requirePermission(actor, 'inventario:edit_critical');
        const { error } = await client
          .from('activos')
          .update({
            placa_activo_fijo: patch.placaActivoFijo,
            estado_ciclo_vida: patch.estadoCicloVida,
            responsable_nombre: patch.responsableNombre,
            responsable_cedula: patch.responsableCedula,
            responsable_cargo: patch.responsableCargo,
            responsable_area: patch.responsableArea,
            observaciones: patch.observaciones,
          })
          .eq('id', activoId);
        if (error) throw new Error(error.message);
        const all = await this.listAll();
        const found = all.find((a) => a.id === activoId);
        if (!found) throw new Error('Activo no encontrado.');
        return found;
      },

      async changeLifecycleState(
        activoId: string,
        nextState: AssetLifecycleState,
        motivo: string,
        actor: UserSession
      ): Promise<ActivoTIC> {
        requirePermission(
          actor,
          nextState === 'dado_de_baja' ? 'inventario:baja' : 'inventario:edit_critical'
        );
        const all = await this.listAll();
        const current = all.find((a) => a.id === activoId);
        if (!current) throw new Error('Activo no encontrado.');
        if (!canTransitionAssetState(current.estadoCicloVida, nextState)) {
          throw new Error('Transición de estado no permitida.');
        }
        return this.updateCritical(
          activoId,
          { estadoCicloVida: nextState, observaciones: `${current.observaciones} [${nextState}] ${motivo}` },
          actor
        );
      },

      async listMantenimientos(): Promise<readonly MantenimientoRegistro[]> {
        const { data, error } = await client
          .from('mantenimientos')
          .select('*')
          .order('fecha_inicio', { ascending: false });
        if (error) throw new Error(error.message);
        return (data ?? []).map((m) => ({
          id: String(m.id),
          activoId: String(m.activo_id),
          tipo: m.tipo as MantenimientoRegistro['tipo'],
          estado: m.estado as MantenimientoRegistro['estado'],
          prioridad: m.prioridad as MantenimientoRegistro['prioridad'],
          fechaInicio: String(m.fecha_inicio),
          fechaCierre: m.fecha_cierre ? String(m.fecha_cierre) : null,
          proximoPreventivo: m.proximo_preventivo ? String(m.proximo_preventivo) : null,
          descripcion: String(m.descripcion),
          solucion: String(m.solucion),
          costo: Number(m.costo),
          tecnicoNombre: String(m.tecnico_nombre),
        }));
      },

      async addMantenimiento(input, actor: UserSession): Promise<MantenimientoRegistro> {
        requirePermission(actor, 'mantenimiento:manage');
        const { data, error } = await client
          .from('mantenimientos')
          .insert({
            activo_id: input.activoId,
            tipo: input.tipo,
            estado: input.estado,
            prioridad: input.prioridad,
            fecha_inicio: input.fechaInicio,
            fecha_cierre: input.fechaCierre,
            proximo_preventivo: input.proximoPreventivo,
            descripcion: input.descripcion,
            solucion: input.solucion,
            costo: input.costo,
            tecnico_nombre: input.tecnicoNombre,
            created_by: actor.id,
          })
          .select()
          .single();
        if (error || !data) throw new Error(error?.message ?? 'Error registrando mantenimiento.');
        return { ...input, id: String(data.id) };
      },

      async closeMantenimiento(
        mantenimientoId: string,
        solucion: string,
        costo: number,
        fechaCierre: string,
        actor: UserSession
      ): Promise<MantenimientoRegistro> {
        requirePermission(actor, 'mantenimiento:manage');
        const { data, error } = await client
          .from('mantenimientos')
          .update({ estado: 'cerrada', solucion, costo, fecha_cierre: fechaCierre })
          .eq('id', mantenimientoId)
          .select()
          .single();
        if (error || !data) throw new Error(error?.message ?? 'Error cerrando mantenimiento.');
        return {
          id: String(data.id),
          activoId: String(data.activo_id),
          tipo: data.tipo as MantenimientoRegistro['tipo'],
          estado: 'cerrada',
          prioridad: data.prioridad as MantenimientoRegistro['prioridad'],
          fechaInicio: String(data.fecha_inicio),
          fechaCierre,
          proximoPreventivo: data.proximo_preventivo ? String(data.proximo_preventivo) : null,
          descripcion: String(data.descripcion),
          solucion,
          costo,
          tecnicoNombre: String(data.tecnico_nombre),
        };
      },
    },

    approvals: {
      async listAll(): Promise<readonly ApprovalTask[]> {
        const { data, error } = await client
          .from('approval_tokens')
          .select('*, ordenes_compra(numero_orden, proveedor_nombre, solicitudes(codigo, empresas(nombre)))')
          .order('created_at', { ascending: false });
        if (error) throw new Error(error.message);
        return (data ?? []).map((t) => {
          const oc = t.ordenes_compra as {
            numero_orden?: string;
            proveedor_nombre?: string;
            solicitudes?: { codigo?: string; empresas?: { nombre?: string } };
          } | null;
          return {
            id: String(t.id),
            ocId: String(t.oc_id),
            numeroOrden: oc?.numero_orden ?? '',
            solicitudCodigo: oc?.solicitudes?.codigo ?? '',
            empresa: oc?.solicitudes?.empresas?.nombre ?? '',
            proveedor: oc?.proveedor_nombre ?? '',
            totalOC: 0,
            pasoObjetivo: Number(t.paso_objetivo) as 10 | 11 | 12,
            pasoEtiqueta: getOCStepLabel(Number(t.paso_objetivo)),
            aprobadorCorreo: String(t.aprobador_correo),
            estado: t.estado as ApprovalTask['estado'],
            comentario: String(t.comentario),
            expiresAt: String(t.expires_at),
            decidedAt: t.used_at ? String(t.used_at) : null,
            createdAt: String(t.created_at),
          };
        });
      },

      async decide(
        taskId: string,
        action: ApprovalAction,
        comentario: string,
        actor: UserSession
      ): Promise<ApprovalTask> {
        requirePermission(actor, 'aprobaciones:decide');
        const { error } = await client
          .from('approval_tokens')
          .update({
            estado: action,
            comentario: comentario.trim(),
            used_at: new Date().toISOString(),
            decided_by: actor.id,
          })
          .eq('id', taskId)
          .is('used_at', null);
        if (error) throw new Error(error.message);
        const all = await this.listAll();
        const found = all.find((t) => t.id === taskId);
        if (!found) throw new Error('Aprobación no encontrada.');
        return found;
      },
    },

    audit: {
      async listAll(): Promise<readonly AuditEntry[]> {
        const { data, error } = await client
          .from('auditoria')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(200);
        if (error) throw new Error(error.message);
        return (data ?? []).map((a) => ({
          id: String(a.id),
          actorNombre: String(a.actor_nombre),
          actorRol: String(a.actor_rol),
          accion: String(a.accion),
          entidad: String(a.entidad),
          entidadId: String(a.entidad_id),
          detalle: JSON.stringify(a.detalle ?? {}),
          createdAt: String(a.created_at),
        }));
      },

      async log(entry): Promise<void> {
        await client.from('auditoria').insert({
          actor_nombre: entry.actorNombre,
          actor_rol: entry.actorRol,
          accion: entry.accion,
          entidad: entry.entidad,
          entidad_id: entry.entidadId,
          detalle: { mensaje: entry.detalle },
        });
      },
    },
  };
}
