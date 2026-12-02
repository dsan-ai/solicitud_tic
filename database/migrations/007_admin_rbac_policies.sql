-- 007_admin_rbac_policies.sql
-- Habilita edición de roles y permisos (RBAC) en Supabase para el rol Administrador TIC

ALTER TABLE public.roles
  ADD COLUMN IF NOT EXISTS activo BOOLEAN NOT NULL DEFAULT TRUE;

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
    LEFT JOIN public.role_permissions rp
      ON rp.role_id = up.role_id AND rp.permission_id = p_perm
    WHERE up.id = auth.uid()
      AND up.activo = TRUE
      AND (up.role_id = 'admin' OR (r.activo = TRUE AND rp.permission_id IS NOT NULL))
  );
$$;

DROP POLICY IF EXISTS "roles_admin_write" ON public.roles;
CREATE POLICY "roles_admin_write" ON public.roles FOR ALL
  USING (public.has_permission('admin:params'))
  WITH CHECK (public.has_permission('admin:params'));

DROP POLICY IF EXISTS "role_permissions_admin_write" ON public.role_permissions;
CREATE POLICY "role_permissions_admin_write" ON public.role_permissions FOR ALL
  USING (public.has_permission('admin:params'))
  WITH CHECK (public.has_permission('admin:params'));
