import { describe, expect, it } from 'vitest';
import {
  calculateLinearDepreciation,
  calculateOCTotals,
  calculatePaymentSummary,
  calculateWarrantyStatus,
  parseIvaRate,
} from '../../src/domain/rules/pricing';

describe('pricing rules', () => {
  it('respeta explícitamente IVA 0 % para bienes exentos', () => {
    expect(parseIvaRate(0)).toBe(0);
    expect(parseIvaRate('0')).toBe(0);
    expect(parseIvaRate(19)).toBe(0.19);
    expect(parseIvaRate('')).toBe(0.19);
    expect(parseIvaRate(null)).toBe(0.19);
    expect(parseIvaRate(undefined)).toBe(0.19);
  });

  it('calcula totales de OC combinando ítems con IVA 0 % e IVA 19 % y descuento', () => {
    const res = calculateOCTotals(
      [
        { cantidad: 2, valorUnitario: 3_000_000, ivaRate: 0 },
        { cantidad: 2, valorUnitario: 100_000, ivaRate: 19 },
      ],
      50_000
    );
    expect(res.subtotal).toBe(6_200_000);
    expect(res.totalIva).toBe(38_000);
    expect(res.descuento).toBe(50_000);
    expect(res.total).toBe(6_188_000);
  });

  it('calcula saldo pendiente y estado de pagos correctamente', () => {
    const partial = calculatePaymentSummary(1_000_000, [{ monto: 400_000 }], false);
    expect(partial.estado).toBe('parcial');
    expect(partial.saldoPendiente).toBe(600_000);
    expect(partial.porcentajePagado).toBe(40);

    const paid = calculatePaymentSummary(1_000_000, [{ monto: 400_000 }], true);
    expect(paid.estado).toBe('pagado');
    expect(paid.saldoPendiente).toBe(0);
    expect(paid.porcentajePagado).toBe(100);
  });

  it('calcula depreciación lineal sin bajar del valor residual', () => {
    const dep = calculateLinearDepreciation(
      3_600_000,
      360_000,
      36,
      '2025-01-01',
      new Date('2026-01-01T12:00:00')
    );
    expect(dep.mesesTranscurridos).toBe(12);
    expect(dep.depreciacionMensual).toBe(90_000);
    expect(dep.depreciacionAcumulada).toBe(1_080_000);
    expect(dep.valorEnLibros).toBe(2_520_000);
    expect(dep.totalmenteDepreciado).toBe(false);

    const full = calculateLinearDepreciation(
      3_600_000,
      360_000,
      36,
      '2020-01-01',
      new Date('2026-01-01T12:00:00')
    );
    expect(full.valorEnLibros).toBe(360_000);
    expect(full.totalmenteDepreciado).toBe(true);
  });

  it('calcula estado de garantía (vigente, por vencer y vencida)', () => {
    const corte = new Date('2026-06-01T12:00:00');
    expect(calculateWarrantyStatus('2025-06-01', 24, corte).status).toBe('vigente');
    expect(calculateWarrantyStatus('2025-07-01', 12, corte).status).toBe('por_vencer');
    expect(calculateWarrantyStatus('2024-01-01', 12, corte).status).toBe('vencida');
    expect(calculateWarrantyStatus('2025-01-01', 0, corte).status).toBe('sin_garantia');
  });
});
