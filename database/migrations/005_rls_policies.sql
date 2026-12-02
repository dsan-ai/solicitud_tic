-- 005_rls_policies.sql
-- Seguridad por filas (Row Level Security) obligatoria en todas las tablas

ALTER TABLE public.empresas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sedes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.centros_costo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proveedores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalogo_equipos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.solicitudes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.solicitud_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.solicitud_historial ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ordenes_compra ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.oc_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.oc_pagos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.remisiones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.remision_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approval_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activo_asignaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mantenimientos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.actas_documentos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auditoria ENABLE ROW LEVEL SECURITY;

-- Catálogos públicos de solo lectura para formulario de solicitud
CREATE POLICY "empresas_read_all" ON public.empresas FOR SELECT USING (activo = TRUE);
CREATE POLICY "sedes_read_all" ON public.sedes FOR SELECT USING (activo = TRUE);
CREATE POLICY "cc_read_all" ON public.centros_costo FOR SELECT USING (activo = TRUE);
CREATE POLICY "catalogo_read_all" ON public.catalogo_equipos FOR SELECT USING (activo = TRUE);

CREATE POLICY "catalogos_admin_write_empresas" ON public.empresas FOR ALL
  USING (public.has_permission('admin:params')) WITH CHECK (public.has_permission('admin:params'));
CREATE POLICY "catalogos_admin_write_sedes" ON public.sedes FOR ALL
  USING (public.has_permission('admin:params')) WITH CHECK (public.has_permission('admin:params'));
CREATE POLICY "catalogos_admin_write_cc" ON public.centros_costo FOR ALL
  USING (public.has_permission('admin:params')) WITH CHECK (public.has_permission('admin:params'));
CREATE POLICY "catalogos_admin_write_equipos" ON public.catalogo_equipos FOR ALL
  USING (public.has_permission('admin:params')) WITH CHECK (public.has_permission('admin:params'));

CREATE POLICY "proveedores_auth_read" ON public.proveedores FOR SELECT
  USING (public.has_permission('oc:view') OR public.has_permission('admin:params'));
CREATE POLICY "proveedores_admin_write" ON public.proveedores FOR ALL
  USING (public.has_permission('admin:params')) WITH CHECK (public.has_permission('admin:params'));

-- Perfiles y RBAC (cero acceso anónimo)
CREATE POLICY "user_profiles_self_or_admin" ON public.user_profiles FOR SELECT
  USING (id = auth.uid() OR public.has_permission('admin:params'));
CREATE POLICY "user_profiles_admin_write" ON public.user_profiles FOR ALL
  USING (public.has_permission('admin:params')) WITH CHECK (public.has_permission('admin:params'));
CREATE POLICY "roles_auth_read" ON public.roles FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "permissions_auth_read" ON public.permissions FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "role_permissions_auth_read" ON public.role_permissions FOR SELECT USING (auth.uid() IS NOT NULL);

-- Solicitudes: inserción pública controlada (o vía RPC), lectura solo personal autenticado autorizado
CREATE POLICY "solicitudes_public_insert" ON public.solicitudes FOR INSERT
  WITH CHECK (paso_actual = 1 AND estado = 'en_curso');
CREATE POLICY "solicitudes_staff_select" ON public.solicitudes FOR SELECT
  USING (public.has_permission('solicitudes:view'));
CREATE POLICY "solicitudes_staff_update" ON public.solicitudes FOR UPDATE
  USING (public.has_permission('solicitudes:advance') OR public.has_permission('solicitudes:cancel'));

CREATE POLICY "solicitud_items_insert" ON public.solicitud_items FOR INSERT WITH CHECK (TRUE);
CREATE POLICY "solicitud_items_staff_select" ON public.solicitud_items FOR SELECT
  USING (public.has_permission('solicitudes:view'));
CREATE POLICY "solicitud_hist_staff" ON public.solicitud_historial FOR ALL
  USING (public.has_permission('solicitudes:view')) WITH CHECK (public.has_permission('solicitudes:advance'));

-- Órdenes de compra, pagos y remisiones
CREATE POLICY "oc_staff_select" ON public.ordenes_compra FOR SELECT
  USING (public.has_permission('oc:view') OR public.has_permission('aprobaciones:decide'));
CREATE POLICY "oc_staff_write" ON public.ordenes_compra FOR ALL
  USING (public.has_permission('oc:manage')) WITH CHECK (public.has_permission('oc:manage'));
CREATE POLICY "oc_items_select" ON public.oc_items FOR SELECT
  USING (public.has_permission('oc:view') OR public.has_permission('aprobaciones:decide'));
CREATE POLICY "oc_items_write" ON public.oc_items FOR ALL
  USING (public.has_permission('oc:manage')) WITH CHECK (public.has_permission('oc:manage'));
CREATE POLICY "oc_pagos_select" ON public.oc_pagos FOR SELECT USING (public.has_permission('oc:view'));
CREATE POLICY "oc_pagos_write" ON public.oc_pagos FOR ALL
  USING (public.has_permission('oc:manage')) WITH CHECK (public.has_permission('oc:manage'));
CREATE POLICY "remisiones_select" ON public.remisiones FOR SELECT
  USING (public.has_permission('oc:view') OR public.has_permission('inventario:view'));
CREATE POLICY "remisiones_write" ON public.remisiones FOR ALL
  USING (public.has_permission('remisiones:manage')) WITH CHECK (public.has_permission('remisiones:manage'));
CREATE POLICY "remision_items_select" ON public.remision_items FOR SELECT
  USING (public.has_permission('oc:view') OR public.has_permission('inventario:view'));
CREATE POLICY "remision_items_write" ON public.remision_items FOR ALL
  USING (public.has_permission('remisiones:manage') OR public.has_permission('inventario:create'));

-- Tokens de aprobación: solo lectura/decisión para aprobadores y compras
CREATE POLICY "approval_tokens_select" ON public.approval_tokens FOR SELECT
  USING (public.has_permission('aprobaciones:decide') OR public.has_permission('oc:manage'));
CREATE POLICY "approval_tokens_manage" ON public.approval_tokens FOR INSERT
  WITH CHECK (public.has_permission('oc:manage'));
CREATE POLICY "approval_tokens_decide" ON public.approval_tokens FOR UPDATE
  USING (public.has_permission('aprobaciones:decide'));

-- Inventario ITAM
CREATE POLICY "activos_select" ON public.activos FOR SELECT USING (public.has_permission('inventario:view'));
CREATE POLICY "activos_insert" ON public.activos FOR INSERT WITH CHECK (public.has_permission('inventario:create'));
CREATE POLICY "activos_update" ON public.activos FOR UPDATE
  USING (public.has_permission('inventario:edit_critical') OR public.has_permission('mantenimiento:manage'));
CREATE POLICY "activos_asignaciones_select" ON public.activo_asignaciones FOR SELECT
  USING (public.has_permission('inventario:view'));
CREATE POLICY "activos_asignaciones_write" ON public.activo_asignaciones FOR INSERT
  WITH CHECK (public.has_permission('inventario:create') OR public.has_permission('inventario:edit_critical'));
CREATE POLICY "mantenimientos_select" ON public.mantenimientos FOR SELECT
  USING (public.has_permission('inventario:view'));
CREATE POLICY "mantenimientos_write" ON public.mantenimientos FOR ALL
  USING (public.has_permission('mantenimiento:manage')) WITH CHECK (public.has_permission('mantenimiento:manage'));
CREATE POLICY "actas_select" ON public.actas_documentos FOR SELECT
  USING (public.has_permission('inventario:view') OR public.has_permission('oc:view'));
CREATE POLICY "actas_insert" ON public.actas_documentos FOR INSERT
  WITH CHECK (public.has_permission('inventario:create') OR public.has_permission('oc:manage'));

-- Auditoría (solo inserción autenticada y lectura autorizada; nunca UPDATE/DELETE)
CREATE POLICY "auditoria_select" ON public.auditoria FOR SELECT USING (public.has_permission('auditoria:view'));
CREATE POLICY "auditoria_insert" ON public.auditoria FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);
