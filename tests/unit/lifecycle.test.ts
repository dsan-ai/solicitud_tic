import { describe, expect, it } from 'vitest';
import {
  calculatePublicTrackProgress,
  calculateSolicitudProgress,
  canTransitionAssetState,
  clasificarTipoEquipo,
  isOCCompleted,
  mapInternalStepToPublicStage,
  OC_LAST_STEP,
  OC_STEPS,
  PUBLIC_TRACK_STAGES,
  SOLICITUD_STEPS,
} from '../../src/domain/rules/lifecycle';

describe('lifecycle rules', () => {
  it('define 16 pasos globales y 14 pasos OC completos (8 a 21 sin truncar en 16)', () => {
    expect(SOLICITUD_STEPS).toHaveLength(16);
    expect(OC_STEPS).toHaveLength(14);
    expect(OC_LAST_STEP).toBe(21);
    expect(isOCCompleted(16)).toBe(false);
    expect(isOCCompleted(21)).toBe(false);
    expect(isOCCompleted(22)).toBe(true);
  });

  it('calcula el progreso combinado de solicitud + OCs hasta 100 %', () => {
    expect(calculateSolicitudProgress({ pasoActual: 7, estado: 'en_curso' }, [])).toBe(50);
    expect(
      calculateSolicitudProgress({ pasoActual: 7, estado: 'en_curso' }, [{ pasoOc: 22 }])
    ).toBe(100);
    expect(
      calculateSolicitudProgress({ pasoActual: 16, estado: 'completada' }, [{ pasoOc: 22 }])
    ).toBe(100);
  });

  it('valida transiciones permitidas en máquina de estados ITAM', () => {
    expect(canTransitionAssetState('en_bodega', 'asignado')).toBe(true);
    expect(canTransitionAssetState('asignado', 'en_reparacion')).toBe(true);
    expect(canTransitionAssetState('en_reparacion', 'dado_de_baja')).toBe(true);
    expect(canTransitionAssetState('dado_de_baja', 'asignado')).toBe(false);
  });

  it('clasifica correctamente equipos principales vs adicionales', () => {
    expect(clasificarTipoEquipo('Computador Portátil')).toBe('principal');
    expect(clasificarTipoEquipo('Switch de Red 24P')).toBe('principal');
    expect(clasificarTipoEquipo('Mouse Inalámbrico')).toBe('adicional');
    expect(clasificarTipoEquipo('Teclado USB')).toBe('adicional');
  });

  it('mapea los 16 estados internos hacia las 9 etapas públicas solicitadas de forma secuencial', () => {
    expect(PUBLIC_TRACK_STAGES.map((s) => s.label)).toEqual([
      'Solicitud recibida',
      'Solicitud de cotización',
      'Orden de compra',
      'En proceso de firmas y aprobación',
      'Solicitud aprobada por la gerencia',
      'Aprobación al proveedor',
      'Recepción de equipos',
      'Configuración',
      'Entrega de equipos',
    ]);

    const expectedByInternalStep: Record<number, { id: number; label: string }> = {
      1: { id: 1, label: 'Solicitud recibida' },
      2: { id: 2, label: 'Solicitud de cotización' },
      3: { id: 3, label: 'Orden de compra' },
      4: { id: 3, label: 'Orden de compra' },
      5: { id: 4, label: 'En proceso de firmas y aprobación' },
      6: { id: 4, label: 'En proceso de firmas y aprobación' },
      7: { id: 5, label: 'Solicitud aprobada por la gerencia' },
      8: { id: 6, label: 'Aprobación al proveedor' },
      9: { id: 6, label: 'Aprobación al proveedor' },
      10: { id: 7, label: 'Recepción de equipos' },
      11: { id: 7, label: 'Recepción de equipos' },
      12: { id: 8, label: 'Configuración' },
      13: { id: 8, label: 'Configuración' },
      14: { id: 9, label: 'Entrega de equipos' },
      15: { id: 9, label: 'Entrega de equipos' },
      16: { id: 9, label: 'Entrega de equipos' },
    };

    for (let step = 1; step <= 16; step++) {
      const mapped = mapInternalStepToPublicStage(step);
      expect({ id: mapped.id, label: mapped.label }).toEqual(expectedByInternalStep[step]);
    }

    expect(mapInternalStepToPublicStage(0).id).toBe(1);
    expect(mapInternalStepToPublicStage(20).id).toBe(9);
    expect(calculatePublicTrackProgress(1, 'en_curso')).toBe(11);
    expect(calculatePublicTrackProgress(9, 'en_curso')).toBe(100);
    expect(calculatePublicTrackProgress(5, 'completada')).toBe(100);
  });
});
