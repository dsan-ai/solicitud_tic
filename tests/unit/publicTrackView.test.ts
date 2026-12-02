import { render } from 'lit-html';
import { describe, expect, it } from 'vitest';
import type { PublicTrackDTO } from '../../src/domain/entities/types';
import { createLocalContainer, type StorageLike } from '../../src/infrastructure/adapters/local/localStore';
import {
  createPublicPortalState,
  renderPublicTrackView,
} from '../../src/presentation/features/public-portal/publicPortalView';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe('publicPortalView 9-stage timeline', () => {
  it('muestra únicamente las 9 etapas simplificadas y oculta los 16 sub-estados técnicos', () => {
    const container = createLocalContainer('test_view', createMemoryStorage(), createMemoryStorage());
    const state = createPublicPortalState();
    const dto: PublicTrackDTO = {
      codigo: 'SOL-DEMO999',
      tipo: 'producto',
      estado: 'en_curso',
      etapaPublica: 4,
      etapaPublicaLabel: 'En proceso de firmas y aprobación',
      motivoCancelacion: null,
      createdAt: '2026-11-23',
      solicitantePrimerNombre: 'Laura',
      area: 'Operaciones',
      items: [
        {
          descripcion: 'Computador Portátil',
          cantidad: 1,
          motivo: 'Cargo nuevo',
        },
      ],
    };
    state.trackResult = dto;

    const host = document.createElement('div');
    render(renderPublicTrackView({ state, container, onUpdate: () => {} }), host);

    const items = Array.from(host.querySelectorAll('ol.track-timeline > li'));
    expect(items).toHaveLength(9);

    const titles = items.map((el) => el.querySelector('.track-stage-title')?.textContent?.trim());
    expect(titles).toEqual([
      '1. Solicitud recibida',
      '2. Solicitud de cotización',
      '3. Orden de compra',
      '4. En proceso de firmas y aprobación',
      '5. Solicitud aprobada por la gerencia',
      '6. Aprobación al proveedor',
      '7. Recepción de equipos',
      '8. Configuración',
      '9. Entrega de equipos',
    ]);

    expect(items[0]?.classList.contains('is-done')).toBe(true);
    expect(items[2]?.classList.contains('is-done')).toBe(true);
    expect(items[3]?.classList.contains('is-active')).toBe(true);
    expect(items[3]?.getAttribute('aria-current')).toBe('step');
    expect(items[4]?.classList.contains('is-pending')).toBe(true);

    const fullText = host.textContent ?? '';
    expect(fullText).toContain('Etapa 4 de 9: En proceso de firmas y aprobación');

    const hiddenTechnicalLabels = [
      'Requisición de compra',
      'Firma Coordinador TIC',
      'Firma Dirección TIC',
      'Firma Gerencia',
      'Soporte de pago',
      'Revisión de estado',
      'Documentación de entrega',
      'Recolección de firmas',
      'Subida a carpeta',
    ];
    for (const label of hiddenTechnicalLabels) {
      expect(fullText).not.toContain(label);
    }
  });
});
