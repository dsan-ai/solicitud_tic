-- 003_procurement.sql
-- Flujo de Solicitudes, Órdenes de Compra (pasos 8-21), Pagos, Remisiones y Aprobaciones

CREATE TABLE IF NOT EXISTS public.solicitudes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo TEXT NOT NULL UNIQUE,
  pin_hash TEXT NOT NULL,
  pin_attempts INTEGER NOT NULL DEFAULT 0 CHECK (pin_attempts >= 0),
  pin_locked_until TIMESTAMPTZ NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('producto', 'servicio')),
  paso_actual INTEGER NOT NULL DEFAULT 1 CHECK (paso_actual BETWEEN 1 AND 16),
  estado TEXT NOT NULL DEFAULT 'en_curso' CHECK (estado IN ('en_curso', 'completada', 'cancelada')),
  motivo_cancelacion TEXT NULL,
  cancelada_at TIMESTAMPTZ NULL,
  fecha_limite DATE NULL,
  empresa_id UUID NOT NULL REFERENCES public.empresas(id),
  sede_id UUID NULL REFERENCES public.sedes(id),
  centro_costo_id UUID NULL REFERENCES public.centros_costo(id),
  solicitante_nombre TEXT NOT NULL,
  solicitante_cargo TEXT NOT NULL,
  solicitante_cedula TEXT NOT NULL,
  solicitante_telefono TEXT NOT NULL,
  solicitante_correo TEXT NOT NULL,
  solicitante_area TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.solicitud_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  solicitud_id UUID NOT NULL REFERENCES public.solicitudes(id) ON DELETE CASCADE,
  linea INTEGER NOT NULL CHECK (linea > 0),
  descripcion TEXT NOT NULL,
  cantidad INTEGER NOT NULL CHECK (cantidad BETWEEN 1 AND 100),
  motivo TEXT NOT NULL,
  motivo_detalle TEXT NOT NULL DEFAULT '',
  observaciones TEXT NOT NULL DEFAULT '',
  receptores JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS public.solicitud_historial (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  solicitud_id UUID NOT NULL REFERENCES public.solicitudes(id) ON DELETE CASCADE,
  paso INTEGER NOT NULL,
  etiqueta TEXT NOT NULL,
  nota TEXT NOT NULL DEFAULT '',
  actor_id UUID NULL REFERENCES public.user_profiles(id),
  actor_nombre TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ordenes_compra (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  solicitud_id UUID NOT NULL REFERENCES public.solicitudes(id) ON DELETE CASCADE,
  numero_orden TEXT NOT NULL UNIQUE,
  fecha DATE NOT NULL,
  proveedor_id UUID NULL REFERENCES public.proveedores(id),
  proveedor_nombre TEXT NOT NULL,
  proveedor_nit TEXT NOT NULL,
  forma_pago TEXT NOT NULL,
  cotizacion_ref TEXT NOT NULL DEFAULT '',
  descuento NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (descuento >= 0),
  observaciones TEXT NOT NULL DEFAULT '',
  paso_oc INTEGER NOT NULL DEFAULT 8 CHECK (paso_oc BETWEEN 8 AND 22),
  pagado_completo BOOLEAN NOT NULL DEFAULT FALSE,
  elaborado_por TEXT NOT NULL DEFAULT '',
  reviso_por TEXT NOT NULL DEFAULT '',
  vobo_por TEXT NOT NULL DEFAULT '',
  created_by UUID NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.oc_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  oc_id UUID NOT NULL REFERENCES public.ordenes_compra(id) ON DELETE CASCADE,
  solicitud_item_id UUID NULL REFERENCES public.solicitud_items(id),
  descripcion TEXT NOT NULL,
  cantidad NUMERIC(10, 2) NOT NULL CHECK (cantidad > 0),
  valor_unitario NUMERIC(14, 2) NOT NULL CHECK (valor_unitario >= 0),
  iva_rate NUMERIC(5, 2) NOT NULL DEFAULT 19 CHECK (iva_rate >= 0 AND iva_rate <= 100)
);

CREATE TABLE IF NOT EXISTS public.oc_pagos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  oc_id UUID NOT NULL REFERENCES public.ordenes_compra(id) ON DELETE CASCADE,
  monto NUMERIC(14, 2) NOT NULL CHECK (monto > 0),
  fecha DATE NOT NULL,
  referencia TEXT NOT NULL DEFAULT '',
  created_by UUID NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.remisiones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  solicitud_id UUID NOT NULL REFERENCES public.solicitudes(id) ON DELETE CASCADE,
  oc_id UUID NOT NULL REFERENCES public.ordenes_compra(id) ON DELETE CASCADE,
  numero_remision TEXT NOT NULL,
  fecha_entrega DATE NOT NULL,
  observaciones TEXT NOT NULL DEFAULT '',
  created_by UUID NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (oc_id, numero_remision)
);

CREATE TABLE IF NOT EXISTS public.remision_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  remision_id UUID NOT NULL REFERENCES public.remisiones(id) ON DELETE CASCADE,
  oc_item_id UUID NULL REFERENCES public.oc_items(id),
  descripcion TEXT NOT NULL,
  serial TEXT NOT NULL,
  estado_fisico TEXT NOT NULL CHECK (estado_fisico IN ('bueno', 'danado', 'incompleto')),
  recibido BOOLEAN NOT NULL DEFAULT TRUE,
  registrado_inventario BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS public.approval_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  oc_id UUID NOT NULL REFERENCES public.ordenes_compra(id) ON DELETE CASCADE,
  paso_objetivo INTEGER NOT NULL CHECK (paso_objetivo IN (10, 11, 12)),
  token_hash TEXT NOT NULL UNIQUE,
  aprobador_correo TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'aprobado', 'rechazado', 'observado', 'expirado')),
  comentario TEXT NOT NULL DEFAULT '',
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ NULL,
  decided_by UUID NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
