-- 009_empresa_branding_and_formats.sql
-- Agrega identidad visual corporativa (logo y colores) y control de calidad de formatos
-- (Orden de Compra y Requisición: código, fecha, versión y página) por empresa.

ALTER TABLE public.empresas
  ADD COLUMN IF NOT EXISTS logo_data_url TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS color_primario TEXT NOT NULL DEFAULT '#1d4ed8',
  ADD COLUMN IF NOT EXISTS color_secundario TEXT NOT NULL DEFAULT '#0f172a',
  ADD COLUMN IF NOT EXISTS formato_oc JSONB NOT NULL DEFAULT '{"codigo":"GTI-FO-023","fecha":"2026-01-15","version":"01","pagina":"1 de 1"}'::jsonb,
  ADD COLUMN IF NOT EXISTS formato_requisicion JSONB NOT NULL DEFAULT '{"codigo":"GTI-FO-024","fecha":"2026-01-15","version":"01","pagina":"1 de 1"}'::jsonb;
