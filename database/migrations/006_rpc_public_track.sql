-- 006_rpc_public_track.sql
-- Consulta segura por código + PIN hasheado sin exposición de PII
-- Mapea los 16 estados operativos internos hacia las 9 etapas públicas visibles al solicitante

CREATE OR REPLACE FUNCTION public.map_step_to_public_stage(p_step INTEGER)
RETURNS TABLE(etapa_id INTEGER, etapa_label TEXT)
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT
    CASE
      WHEN COALESCE(p_step, 1) <= 1 THEN 1
      WHEN p_step = 2 THEN 2
      WHEN p_step IN (3, 4) THEN 3
      WHEN p_step IN (5, 6) THEN 4
      WHEN p_step = 7 THEN 5
      WHEN p_step IN (8, 9) THEN 6
      WHEN p_step IN (10, 11) THEN 7
      WHEN p_step IN (12, 13) THEN 8
      ELSE 9
    END AS etapa_id,
    CASE
      WHEN COALESCE(p_step, 1) <= 1 THEN 'Solicitud recibida'
      WHEN p_step = 2 THEN 'Solicitud de cotización'
      WHEN p_step IN (3, 4) THEN 'Orden de compra'
      WHEN p_step IN (5, 6) THEN 'En proceso de firmas y aprobación'
      WHEN p_step = 7 THEN 'Solicitud aprobada por la gerencia'
      WHEN p_step IN (8, 9) THEN 'Aprobación al proveedor'
      WHEN p_step IN (10, 11) THEN 'Recepción de equipos'
      WHEN p_step IN (12, 13) THEN 'Configuración'
      ELSE 'Entrega de equipos'
    END AS etapa_label;
$$;

CREATE OR REPLACE FUNCTION public.track_solicitud_public(p_codigo TEXT, p_pin TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sol public.solicitudes%ROWTYPE;
  v_items JSONB;
  v_etapa_id INTEGER;
  v_etapa_label TEXT;
BEGIN
  SELECT * INTO v_sol
  FROM public.solicitudes
  WHERE codigo = upper(trim(p_codigo))
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Solicitud no encontrada o PIN inválido');
  END IF;

  IF v_sol.pin_locked_until IS NOT NULL AND v_sol.pin_locked_until > now() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Demasiados intentos fallidos. Intenta en 15 minutos.');
  END IF;

  IF v_sol.pin_hash <> crypt(trim(p_pin), v_sol.pin_hash) THEN
    UPDATE public.solicitudes
    SET pin_attempts = pin_attempts + 1,
        pin_locked_until = CASE WHEN pin_attempts + 1 >= 5 THEN now() + interval '15 minutes' ELSE NULL END
    WHERE id = v_sol.id;
    RETURN jsonb_build_object('ok', false, 'error', 'Solicitud no encontrada o PIN inválido');
  END IF;

  UPDATE public.solicitudes
  SET pin_attempts = 0, pin_locked_until = NULL
  WHERE id = v_sol.id;

  SELECT m.etapa_id, m.etapa_label
  INTO v_etapa_id, v_etapa_label
  FROM public.map_step_to_public_stage(v_sol.paso_actual) m;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'descripcion', si.descripcion,
    'cantidad', si.cantidad,
    'motivo', si.motivo
  ) ORDER BY si.linea), '[]'::jsonb)
  INTO v_items
  FROM public.solicitud_items si
  WHERE si.solicitud_id = v_sol.id;

  -- Proyección pública SIN PII y con etapas simplificadas (1..9), ocultando estados técnicos internos
  RETURN jsonb_build_object(
    'ok', true,
    'data', jsonb_build_object(
      'codigo', v_sol.codigo,
      'tipo', v_sol.tipo,
      'estado', v_sol.estado,
      'etapaPublica', v_etapa_id,
      'etapaPublicaLabel', v_etapa_label,
      'motivoCancelacion', v_sol.motivo_cancelacion,
      'createdAt', v_sol.created_at,
      'solicitantePrimerNombre', split_part(v_sol.solicitante_nombre, ' ', 1),
      'area', v_sol.solicitante_area,
      'items', v_items
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.track_solicitud_public(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.track_solicitud_public(TEXT, TEXT) TO anon, authenticated;
