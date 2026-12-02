import type { OCItem, OCPago } from '../entities/types';

/**
 * Convierte tasa de IVA respetando explícitamente el 0 % (bienes exentos).
 * Solo usa 19 % como valor por defecto cuando no viene definido.
 */
export function parseIvaRate(rawIva: number | string | null | undefined): number {
  if (rawIva === null || rawIva === undefined || rawIva === '') {
    return 0.19;
  }
  const parsed = typeof rawIva === 'number' ? rawIva : Number(rawIva);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
    return 0.19;
  }
  return parsed / 100;
}

export interface OCTotals {
  readonly subtotal: number;
  readonly totalIva: number;
  readonly descuento: number;
  readonly total: number;
}

export function calculateOCTotals(
  items: readonly Pick<OCItem, 'cantidad' | 'valorUnitario' | 'ivaRate'>[],
  rawDescuento: number
): OCTotals {
  let subtotal = 0;
  let totalIva = 0;

  for (const item of items) {
    const qty = Number.isFinite(item.cantidad) && item.cantidad > 0 ? item.cantidad : 0;
    const vu = Number.isFinite(item.valorUnitario) && item.valorUnitario >= 0 ? item.valorUnitario : 0;
    const lineBase = qty * vu;
    subtotal += lineBase;
    totalIva += lineBase * parseIvaRate(item.ivaRate);
  }

  const descuento = Number.isFinite(rawDescuento) && rawDescuento > 0 ? rawDescuento : 0;
  const total = Math.max(0, subtotal + totalIva - descuento);

  return {
    subtotal: Math.round(subtotal * 100) / 100,
    totalIva: Math.round(totalIva * 100) / 100,
    descuento: Math.round(descuento * 100) / 100,
    total: Math.round(total * 100) / 100,
  };
}

export interface PaymentSummary {
  readonly totalPagado: number;
  readonly saldoPendiente: number;
  readonly porcentajePagado: number;
  readonly estado: 'pagado' | 'parcial' | 'sin_pagos';
}

export function calculatePaymentSummary(
  totalOC: number,
  pagos: readonly Pick<OCPago, 'monto'>[],
  pagadoCompleto: boolean
): PaymentSummary {
  const totalPagado = pagos.reduce((acc, p) => acc + (p.monto > 0 ? p.monto : 0), 0);
  const saldoPendiente = pagadoCompleto ? 0 : Math.max(0, totalOC - totalPagado);
  const porcentajePagado = pagadoCompleto
    ? 100
    : totalOC > 0
      ? Math.min(100, Math.round((totalPagado / totalOC) * 100))
      : 0;

  const estado: PaymentSummary['estado'] =
    pagadoCompleto || porcentajePagado >= 100
      ? 'pagado'
      : totalPagado > 0
        ? 'parcial'
        : 'sin_pagos';

  return { totalPagado, saldoPendiente, porcentajePagado, estado };
}

export function formatCOP(amount: number): string {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Number.isFinite(amount) ? amount : 0);
}

export interface DepreciationInfo {
  readonly mesesTranscurridos: number;
  readonly depreciacionMensual: number;
  readonly depreciacionAcumulada: number;
  readonly valorEnLibros: number;
  readonly totalmenteDepreciado: boolean;
}

export function calculateLinearDepreciation(
  costoAdquisicion: number,
  valorResidual: number,
  vidaUtilMeses: number,
  fechaAdquisicion: string,
  fechaCorte: Date = new Date()
): DepreciationInfo {
  const costo = Math.max(0, costoAdquisicion);
  const residual = Math.min(costo, Math.max(0, valorResidual));
  const vida = Math.max(1, vidaUtilMeses);
  const baseDepreciable = costo - residual;
  const depreciacionMensual = baseDepreciable / vida;

  const start = new Date(`${fechaAdquisicion}T00:00:00`);
  let meses = 0;
  if (!Number.isNaN(start.getTime()) && fechaCorte >= start) {
    meses =
      (fechaCorte.getFullYear() - start.getFullYear()) * 12 +
      (fechaCorte.getMonth() - start.getMonth());
    if (fechaCorte.getDate() < start.getDate()) {
      meses = Math.max(0, meses - 1);
    }
  }

  const mesesAplicados = Math.min(vida, Math.max(0, meses));
  const depreciacionAcumulada = Math.round(depreciacionMensual * mesesAplicados);
  const valorEnLibros = Math.max(residual, Math.round(costo - depreciacionAcumulada));

  return {
    mesesTranscurridos: mesesAplicados,
    depreciacionMensual: Math.round(depreciacionMensual),
    depreciacionAcumulada,
    valorEnLibros,
    totalmenteDepreciado: meses >= vida,
  };
}

export type WarrantyStatus = 'vigente' | 'por_vencer' | 'vencida' | 'sin_garantia';

export interface WarrantyInfo {
  readonly status: WarrantyStatus;
  readonly fechaVencimiento: string | null;
  readonly diasRestantes: number | null;
}

export function calculateWarrantyStatus(
  fechaAdquisicion: string,
  garantiaMeses: number,
  fechaCorte: Date = new Date()
): WarrantyInfo {
  if (!fechaAdquisicion || garantiaMeses <= 0) {
    return { status: 'sin_garantia', fechaVencimiento: null, diasRestantes: null };
  }
  const inicio = new Date(`${fechaAdquisicion}T12:00:00`);
  if (Number.isNaN(inicio.getTime())) {
    return { status: 'sin_garantia', fechaVencimiento: null, diasRestantes: null };
  }
  const vencimiento = new Date(inicio.getTime());
  vencimiento.setMonth(vencimiento.getMonth() + garantiaMeses);
  const hoy = new Date(fechaCorte.getFullYear(), fechaCorte.getMonth(), fechaCorte.getDate(), 12);
  const diasRestantes = Math.round((vencimiento.getTime() - hoy.getTime()) / 86_400_000);
  const fechaVencimiento = vencimiento.toISOString().slice(0, 10);

  const status: WarrantyStatus =
    diasRestantes < 0 ? 'vencida' : diasRestantes <= 45 ? 'por_vencer' : 'vigente';

  return { status, fechaVencimiento, diasRestantes };
}
