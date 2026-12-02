-- 008_granular_admin_permissions.sql
-- Descompone el permiso monolítico admin:params en permisos granulares (ver/gestionar) por subopción
-- y agrega excepciones individuales por usuario (user_permissions) con políticas RLS estrictas.

CREATE TABLE IF NOT EXISTS public.user_permissions (
  user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  permission_id TEXT NOT NULL REFERENCES public.permissions(id) ON DELETE CASCADE,
  effect TEXT NOT NULL CHECK (effect IN ('grant', 'revoke')),
  granted_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, permission_id)
);

CREATE INDEX IF NOT EXISTS idx_user_permissions_user_id
  ON public.user_permissions (user_id);

ALTER TABLE public.user_permissions ENABLE ROW LEVEL SECURITY;

INSERT INTO public.permissions (id, grupo, descripcion) VALUES
  ('admin:empresas:view', 'Parametrización y Auditoría', 'Ver empresas y consecutivos'),
  ('admin:empresas:manage', 'Parametrización y Auditoría', 'Crear y editar empresas y consecutivos'),
  ('admin:equipos:view', 'Parametrización y Auditoría', 'Ver catálogo de equipos'),
  ('admin:equipos:manage', 'Parametrización y Auditoría', 'Crear y editar catálogo de equipos'),
  ('admin:proveedores:view', 'Parametrización y Auditoría', 'Ver proveedores'),
  ('admin:proveedores:manage', 'Parametrización y Auditoría', 'Crear y editar proveedores'),
  ('admin:roles:view', 'Parametrización y Auditoría', 'Ver roles y permisos (RBAC)'),
  ('admin:roles:manage', 'Parametrización y Auditoría', 'Editar roles y permisos (RBAC)'),
  ('admin:users:view', 'Parametrización y Auditoría', 'Ver usuarios y permisos individuales'),
  ('admin:users:manage', 'Parametrización y Auditoría', 'Gestionar accesos y permisos por usuario')
ON CONFLICT (id) DO UPDATE SET
  grupo = EXCLUDED.grupo,
  descripcion = EXCLUDED.descripcion;

UPDATE public.permissions
SET grupo = 'Parametrización y Auditoría'
WHERE id = 'auditoria:view';

-- Elimina el permiso monolítico anterior para evitar privilegios implícitos residuales
DELETE FROM public.role_permissions WHERE permission_id = 'admin:params';
DELETE FROM public.permissions WHERE id = 'admin:params';

CREATE OR REPLACE FUNCTION public.has_permission(p_perm TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_profiles up
    JOIN public.roles r ON r.id = up.role_id
    WHERE up.id = auth.uid()
      AND up.activo = TRUE
      AND (
        up.role_id = 'admin'
        OR (
          r.activo = TRUE
          AND NOT EXISTS (
            SELECT 1
            FROM public.user_permissions urev
            WHERE urev.user_id = up.id
              AND urev.effect = 'revoke'
              AND (
                urev.permission_id = p_perm
                OR (
                  p_perm LIKE 'admin:%:manage'
                  AND urev.permission_id = replace(p_perm, ':manage', ':view')
                )
              )
          )
          AND (
            EXISTS (
              SELECT 1
              FROM public.user_permissions ugr
              WHERE ugr.user_id = up.id
                AND ugr.effect = 'grant'
                AND (
                  ugr.permission_id = p_perm
                  OR (
                    p_perm LIKE 'admin:%:view'
                    AND ugr.permission_id = replace(p_perm, ':view', ':manage')
                  )
                )
            )
            OR EXISTS (
              SELECT 1
              FROM public.role_permissions rp
              WHERE rp.role_id = up.role_id
                AND rp.permission_id = p_perm
            )
          )
        )
      )
  );
$$;

-- Políticas granulares para Empresas, Sedes y Centros de Costos
DROP POLICY IF EXISTS "empresas_admin_select" ON public.empresas;
CREATE POLICY "empresas_admin_select" ON public.empresas FOR SELECT
  USING (public.has_permission('admin:empresas:view') OR public.has_permission('admin:empresas:manage'));

DROP POLICY IF EXISTS "catalogos_admin_write_empresas" ON public.empresas;
CREATE POLICY "catalogos_admin_write_empresas" ON public.empresas FOR ALL
  USING (public.has_permission('admin:empresas:manage'))
  WITH CHECK (public.has_permission('admin:empresas:manage'));

DROP POLICY IF EXISTS "sedes_admin_select" ON public.sedes;
CREATE POLICY "sedes_admin_select" ON public.sedes FOR SELECT
  USING (public.has_permission('admin:empresas:view') OR public.has_permission('admin:empresas:manage'));

DROP POLICY IF EXISTS "catalogos_admin_write_sedes" ON public.sedes;
CREATE POLICY "catalogos_admin_write_sedes" ON public.sedes FOR ALL
  USING (public.has_permission('admin:empresas:manage'))
  WITH CHECK (public.has_permission('admin:empresas:manage'));

DROP POLICY IF EXISTS "cc_admin_select" ON public.centros_costo;
CREATE POLICY "cc_admin_select" ON public.centros_costo FOR SELECT
  USING (public.has_permission('admin:empresas:view') OR public.has_permission('admin:empresas:manage'));

DROP POLICY IF EXISTS "catalogos_admin_write_cc" ON public.centros_costo;
CREATE POLICY "catalogos_admin_write_cc" ON public.centros_costo FOR ALL
  USING (public.has_permission('admin:empresas:manage'))
  WITH CHECK (public.has_permission('admin:empresas:manage'));

-- Políticas granulares para Catálogo de Equipos
DROP POLICY IF EXISTS "catalogo_admin_select" ON public.catalogo_equipos;
CREATE POLICY "catalogo_admin_select" ON public.catalogo_equipos FOR SELECT
  USING (public.has_permission('admin:equipos:view') OR public.has_permission('admin:equipos:manage'));

DROP POLICY IF EXISTS "catalogos_admin_write_equipos" ON public.catalogo_equipos;
CREATE POLICY "catalogos_admin_write_equipos" ON public.catalogo_equipos FOR ALL
  USING (public.has_permission('admin:equipos:manage'))
  WITH CHECK (public.has_permission('admin:equipos:manage'));

-- Políticas granulares para Proveedores
DROP POLICY IF EXISTS "proveedores_auth_read" ON public.proveedores;
CREATE POLICY "proveedores_auth_read" ON public.proveedores FOR SELECT
  USING (
    public.has_permission('oc:view')
    OR public.has_permission('admin:proveedores:view')
    OR public.has_permission('admin:proveedores:manage')
  );

DROP POLICY IF EXISTS "proveedores_admin_write" ON public.proveedores;
CREATE POLICY "proveedores_admin_write" ON public.proveedores FOR ALL
  USING (public.has_permission('admin:proveedores:manage'))
  WITH CHECK (public.has_permission('admin:proveedores:manage'));

-- Políticas granulares para Roles y Permisos (con control anti-escalación)
DROP POLICY IF EXISTS "roles_admin_write" ON public.roles;
CREATE POLICY "roles_admin_write" ON public.roles FOR ALL
  USING (
    public.has_permission('admin:roles:manage')
    AND (id <> 'admin' OR public.current_user_role() = 'admin')
  )
  WITH CHECK (
    public.has_permission('admin:roles:manage')
    AND (id <> 'admin' OR public.current_user_role() = 'admin')
  );

DROP POLICY IF EXISTS "role_permissions_admin_write" ON public.role_permissions;
CREATE POLICY "role_permissions_admin_write" ON public.role_permissions FOR ALL
  USING (
    public.has_permission('admin:roles:manage')
    AND role_id <> 'admin'
  )
  WITH CHECK (
    public.has_permission('admin:roles:manage')
    AND role_id <> 'admin'
    AND (public.current_user_role() = 'admin' OR public.has_permission(permission_id))
  );

-- Políticas granulares para Perfiles de Usuario y Excepciones Individuales (anti-escalación)
DROP POLICY IF EXISTS "user_profiles_self_or_admin" ON public.user_profiles;
CREATE POLICY "user_profiles_self_or_admin" ON public.user_profiles FOR SELECT
  USING (
    id = auth.uid()
    OR public.has_permission('admin:users:view')
    OR public.has_permission('admin:users:manage')
  );

DROP POLICY IF EXISTS "user_profiles_admin_write" ON public.user_profiles;
DROP POLICY IF EXISTS "user_profiles_admin_insert" ON public.user_profiles;
CREATE POLICY "user_profiles_admin_insert" ON public.user_profiles FOR INSERT
  WITH CHECK (
    public.has_permission('admin:users:manage')
    AND (
      public.current_user_role() = 'admin'
      OR (
        role_id <> 'admin'
        AND NOT EXISTS (
          SELECT 1
          FROM public.role_permissions rp
          WHERE rp.role_id = user_profiles.role_id
            AND NOT public.has_permission(rp.permission_id)
        )
      )
    )
  );

DROP POLICY IF EXISTS "user_profiles_admin_update" ON public.user_profiles;
CREATE POLICY "user_profiles_admin_update" ON public.user_profiles FOR UPDATE
  USING (
    public.has_permission('admin:users:manage')
    AND (public.current_user_role() = 'admin' OR role_id <> 'admin')
  )
  WITH CHECK (
    public.has_permission('admin:users:manage')
    AND (
      public.current_user_role() = 'admin'
      OR (
        role_id <> 'admin'
        AND NOT EXISTS (
          SELECT 1
          FROM public.role_permissions rp
          WHERE rp.role_id = user_profiles.role_id
            AND NOT public.has_permission(rp.permission_id)
        )
      )
    )
  );

DROP POLICY IF EXISTS "user_profiles_admin_delete" ON public.user_profiles;
CREATE POLICY "user_profiles_admin_delete" ON public.user_profiles FOR DELETE
  USING (
    public.has_permission('admin:users:manage')
    AND public.current_user_role() = 'admin'
  );

DROP POLICY IF EXISTS "user_permissions_select" ON public.user_permissions;
CREATE POLICY "user_permissions_select" ON public.user_permissions FOR SELECT
  USING (
    user_id = auth.uid()
    OR public.has_permission('admin:users:view')
    OR public.has_permission('admin:users:manage')
  );

DROP POLICY IF EXISTS "user_permissions_insert" ON public.user_permissions;
CREATE POLICY "user_permissions_insert" ON public.user_permissions FOR INSERT
  WITH CHECK (
    public.has_permission('admin:users:manage')
    AND EXISTS (
      SELECT 1
      FROM public.user_profiles target
      WHERE target.id = user_id
        AND target.role_id <> 'admin'
        AND (
          public.current_user_role() = 'admin'
          OR effect = 'revoke'
          OR public.has_permission(permission_id)
        )
    )
  );

DROP POLICY IF EXISTS "user_permissions_update" ON public.user_permissions;
CREATE POLICY "user_permissions_update" ON public.user_permissions FOR UPDATE
  USING (
    public.has_permission('admin:users:manage')
    AND EXISTS (
      SELECT 1
      FROM public.user_profiles target
      WHERE target.id = user_id
        AND target.role_id <> 'admin'
    )
  )
  WITH CHECK (
    public.has_permission('admin:users:manage')
    AND EXISTS (
      SELECT 1
      FROM public.user_profiles target
      WHERE target.id = user_id
        AND target.role_id <> 'admin'
        AND (
          public.current_user_role() = 'admin'
          OR effect = 'revoke'
          OR public.has_permission(permission_id)
        )
    )
  );

DROP POLICY IF EXISTS "user_permissions_delete" ON public.user_permissions;
CREATE POLICY "user_permissions_delete" ON public.user_permissions FOR DELETE
  USING (
    public.has_permission('admin:users:manage')
    AND EXISTS (
      SELECT 1
      FROM public.user_profiles target
      WHERE target.id = user_id
        AND target.role_id <> 'admin'
    )
  );
