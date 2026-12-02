-- 010_empresa_matriz_and_corporate_catalog.sql
-- Agrega codificación documental de Matriz por empresa y actualiza/inserta el catálogo corporativo oficial.

ALTER TABLE public.empresas
  ADD COLUMN IF NOT EXISTS formato_matriz JSONB NOT NULL DEFAULT '{"codigo":"","fecha":"","version":"","pagina":"1 DE 1"}'::jsonb;

INSERT INTO public.empresas (
  nombre,
  nit,
  prefijo_inventario,
  consecutivo_actual,
  garantia_defecto_meses,
  activo,
  color_primario,
  color_secundario,
  formato_matriz,
  formato_oc,
  formato_requisicion
) VALUES
  (
    'ASESORIA E INGENIERIA SERVICIOS Y SUMINISTROS SAS - AIS',
    '900341495-1',
    'AIS',
    0,
    12,
    TRUE,
    '#1d4ed8',
    '#0f172a',
    '{"codigo":"TIC-SH-FO-008","fecha":"2025-09-02","version":"00","pagina":"1 DE 1"}'::jsonb,
    '{"codigo":"TIC-RE-FO-002","fecha":"2025-09-02","version":"1","pagina":"1 DE 1"}'::jsonb,
    '{"codigo":"TIC-RE-FO-001","fecha":"2025-09-02","version":"1","pagina":"1 DE 1"}'::jsonb
  ),
  (
    'CONSTRUCTORA M&S S.A.S',
    '900361854-6',
    'MYS',
    0,
    12,
    TRUE,
    '#b45309',
    '#1c1917',
    '{"codigo":"GTI-FO-016","fecha":"2025-08-08","version":"2","pagina":"1 DE 1"}'::jsonb,
    '{"codigo":"GTI-FO-018","fecha":"2025-08-08","version":"2","pagina":"1 DE 1"}'::jsonb,
    '{"codigo":"GTI-FO-013","fecha":"2025-07-02","version":"2","pagina":"1 DE 1"}'::jsonb
  ),
  (
    'IT MANAGEMENT ZOMAC SAS',
    '901255826-1',
    'ITM',
    0,
    12,
    TRUE,
    '#0369a1',
    '#0c4a6e',
    '{"codigo":"GTI-FO-014","fecha":"2025-07-18","version":"6","pagina":"1 DE 1"}'::jsonb,
    '{"codigo":"GTI-FO-023","fecha":"2025-07-18","version":"2","pagina":"1 DE 1"}'::jsonb,
    '{"codigo":"GC-FO-001","fecha":"2023-11-14","version":"3","pagina":"1 DE 1"}'::jsonb
  ),
  (
    'PROFUTURO, BIENESTAR Y PROGRESO SAS',
    '901186136-1',
    'PBP',
    0,
    12,
    TRUE,
    '#047857',
    '#064e3b',
    '{"codigo":"","fecha":"","version":"","pagina":"1 DE 1"}'::jsonb,
    '{"codigo":"GTI-FO-016","fecha":"2025-10-10","version":"1","pagina":"1 DE 1"}'::jsonb,
    '{"codigo":"GTI-FO-017","fecha":"2025-10-10","version":"1","pagina":"1 DE 1"}'::jsonb
  ),
  (
    'MOMENTUM SI S.A.S.',
    '901986606-2',
    'MSI',
    0,
    12,
    TRUE,
    '#4f46e5',
    '#1e1b4b',
    '{"codigo":"GTI-FO-011","fecha":"2026-04-16","version":"2","pagina":"1 DE 1"}'::jsonb,
    '{"codigo":"GTI-FO-012","fecha":"2026-04-16","version":"2","pagina":"1 DE 1"}'::jsonb,
    '{"codigo":"GTI-FO-014","fecha":"2026-04-16","version":"2","pagina":"1 DE 1"}'::jsonb
  )
ON CONFLICT (nit) DO UPDATE SET
  nombre = EXCLUDED.nombre,
  formato_matriz = EXCLUDED.formato_matriz,
  formato_oc = EXCLUDED.formato_oc,
  formato_requisicion = EXCLUDED.formato_requisicion;

INSERT INTO public.sedes (empresa_id, nombre, ciudad, activo)
SELECT e.id, 'Sede Principal', 'Principal', TRUE
FROM public.empresas e
WHERE e.nit IN (
  '900341495-1',
  '900361854-6',
  '901255826-1',
  '901186136-1',
  '901986606-2'
)
ON CONFLICT (empresa_id, nombre) DO NOTHING;
