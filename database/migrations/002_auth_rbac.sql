-- 002_auth_rbac.sql
-- Modelo RBAC vinculado a auth.users (sin almacenar contraseñas en tablas de negocio)

CREATE TABLE IF NOT EXISTS public.roles (
  id TEXT PRIMARY KEY CHECK (id IN ('admin', 'compras', 'soporte_tic', 'aprobador', 'consulta')),
  nombre TEXT NOT NULL,
  descripcion TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS public.permissions (
  id TEXT PRIMARY KEY,
  grupo TEXT NOT NULL,
  descripcion TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.role_permissions (
  role_id TEXT NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  permission_id TEXT NOT NULL REFERENCES public.permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS public.user_profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  nombre TEXT NOT NULL,
  correo TEXT NOT NULL UNIQUE,
  cargo TEXT NOT NULL DEFAULT '',
  role_id TEXT NOT NULL REFERENCES public.roles(id) DEFAULT 'consulta',
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role_id
  FROM public.user_profiles
  WHERE id = auth.uid() AND activo = TRUE
  LIMIT 1;
$$;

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
    JOIN public.role_permissions rp ON rp.role_id = up.role_id
    WHERE up.id = auth.uid()
      AND up.activo = TRUE
      AND (up.role_id = 'admin' OR rp.permission_id = p_perm)
  );
$$;
