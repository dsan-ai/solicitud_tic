-- 004_itam_inventory.sql
-- Gestión ITAM: Activos, Garantías, Depreciación, Asignaciones, Mantenimiento y Auditoría

CREATE TABLE IF NOT EXISTS public.activos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo_inventario TEXT NOT NULL UNIQUE,
  placa_activo_fijo TEXT NULL UNIQUE,
  serial TEXT NOT NULL UNIQUE,
  tipo_registro TEXT NOT NULL CHECK (tipo_registro IN ('principal', 'adicional')),
  activo_padre_id UUID NULL REFERENCES public.activos(id) ON DELETE SET NULL,
  tipo_equipo TEXT NOT NULL,
  marca_modelo TEXT NOT NULL,
  estado_ciclo_vida TEXT NOT NULL DEFAULT 'en_bodega'
    CHECK (estado_ciclo_vida IN ('en_bodega', 'en_alistamiento', 'asignado', 'en_prestamo', 'en_reparacion', 'dado_de_baja')),
  condicion_fisica TEXT NOT NULL DEFAULT 'nuevo' CHECK (condicion_fisica IN ('nuevo', 'usado', 'reacondicionado')),
  empresa_id UUID NOT NULL REFERENCES public.empresas(id),
  sede_id UUID NULL REFERENCES public.sedes(id),
  centro_costo_id UUID NULL REFERENCES public.centros_costo(id),
  solicitud_id UUID NULL REFERENCES public.solicitudes(id) ON DELETE SET NULL,
  oc_id UUID NULL REFERENCES public.ordenes_compra(id) ON DELETE SET NULL,
  remision_item_id UUID NULL REFERENCES public.remision_items(id) ON DELETE SET NULL,
  numero_factura TEXT NOT NULL DEFAULT '',
  fecha_adquisicion DATE NOT NULL,
  costo_adquisicion NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (costo_adquisicion >= 0),
  valor_residual NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (valor_residual >= 0),
  vida_util_meses INTEGER NOT NULL DEFAULT 36 CHECK (vida_util_meses > 0),
  garantia_meses INTEGER NOT NULL DEFAULT 12 CHECK (garantia_meses >= 0),
  responsable_nombre TEXT NOT NULL DEFAULT '',
  responsable_cedula TEXT NOT NULL DEFAULT '',
  responsable_cargo TEXT NOT NULL DEFAULT '',
  responsable_area TEXT NOT NULL DEFAULT '',
  hardware_specs JSONB NOT NULL DEFAULT '{}'::jsonb,
  red_specs JSONB NOT NULL DEFAULT '{}'::jsonb,
  software_specs JSONB NOT NULL DEFAULT '{}'::jsonb,
  observaciones TEXT NOT NULL DEFAULT '',
  created_by UUID NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.activo_asignaciones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  activo_id UUID NOT NULL REFERENCES public.activos(id) ON DELETE CASCADE,
  usuario_nombre TEXT NOT NULL,
  usuario_cedula TEXT NOT NULL,
  usuario_cargo TEXT NOT NULL,
  usuario_area TEXT NOT NULL,
  fecha_inicio DATE NOT NULL,
  fecha_fin DATE NULL,
  acta_estado TEXT NOT NULL DEFAULT 'sin_acta' CHECK (acta_estado IN ('sin_acta', 'generada', 'firmada')),
  storage_path TEXT NULL,
  created_by UUID NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.mantenimientos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  activo_id UUID NOT NULL REFERENCES public.activos(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL CHECK (tipo IN ('preventivo', 'correctivo')),
  estado TEXT NOT NULL CHECK (estado IN ('abierta', 'cerrada')),
  prioridad TEXT NOT NULL DEFAULT 'media' CHECK (prioridad IN ('alta', 'media', 'baja')),
  fecha_inicio DATE NOT NULL,
  fecha_cierre DATE NULL,
  proximo_preventivo DATE NULL,
  descripcion TEXT NOT NULL,
  solucion TEXT NOT NULL DEFAULT '',
  costo NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (costo >= 0),
  tecnico_nombre TEXT NOT NULL DEFAULT '',
  created_by UUID NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.actas_documentos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entidad TEXT NOT NULL CHECK (entidad IN ('solicitud', 'oc', 'activo', 'baja')),
  entidad_id UUID NOT NULL,
  tipo_acta TEXT NOT NULL CHECK (tipo_acta IN ('AR', 'AE', 'AT', 'AB', 'RM', 'OC', 'SOPORTE')),
  nombre_archivo TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  storage_bucket TEXT NOT NULL DEFAULT 'tic-documentos',
  storage_path TEXT NOT NULL UNIQUE,
  uploaded_by UUID NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.auditoria (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID NULL REFERENCES public.user_profiles(id),
  actor_nombre TEXT NOT NULL,
  actor_rol TEXT NOT NULL,
  accion TEXT NOT NULL,
  entidad TEXT NOT NULL,
  entidad_id TEXT NOT NULL,
  detalle JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.prevent_audit_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'La tabla de auditoria es inmutable (append-only)';
END;
$$;

DROP TRIGGER IF EXISTS trg_auditoria_no_update ON public.auditoria;
CREATE TRIGGER trg_auditoria_no_update
  BEFORE UPDATE OR DELETE ON public.auditoria
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_mutation();
