import type { AssetLifecycleState, OrdenCompra, Solicitud } from '../entities/types';

export interface ProcessStep {
  readonly id: number;
  readonly label: string;
}

export interface PublicTrackStage {
  readonly id: number;
  readonly label: string;
  readonly internalSteps: readonly number[];
}

export const SOLICITUD_STEPS: readonly ProcessStep[] = [
  { id: 1, label: 'Solicitud recibida' },
  { id: 2, label: 'Solicitud de cotización' },
  { id: 3, label: 'Orden de compra' },
  { id: 4, label: 'Requisición de compra' },
  { id: 5, label: 'Firma Coordinador TIC' },
  { id: 6, label: 'Firma Dirección TIC' },
  { id: 7, label: 'Firma Gerencia' },
  { id: 8, label: 'Aprobación al proveedor' },
  { id: 9, label: 'Soporte de pago' },
  { id: 10, label: 'Recepción de equipos' },
  { id: 11, label: 'Revisión de estado' },
  { id: 12, label: 'Configuración' },
  { id: 13, label: 'Documentación de entrega' },
  { id: 14, label: 'Entrega de equipos' },
  { id: 15, label: 'Recolección de firmas' },
  { id: 16, label: 'Subida a carpeta' },
];

export const PUBLIC_TRACK_STAGES: readonly PublicTrackStage[] = [
  { id: 1, label: 'Solicitud recibida', internalSteps: [1] },
  { id: 2, label: 'Solicitud de cotización', internalSteps: [2] },
  { id: 3, label: 'Orden de compra', internalSteps: [3, 4] },
  { id: 4, label: 'En proceso de firmas y aprobación', internalSteps: [5, 6] },
  { id: 5, label: 'Solicitud aprobada por la gerencia', internalSteps: [7] },
  { id: 6, label: 'Aprobación al proveedor', internalSteps: [8, 9] },
  { id: 7, label: 'Recepción de equipos', internalSteps: [10, 11] },
  { id: 8, label: 'Configuración', internalSteps: [12, 13] },
  { id: 9, label: 'Entrega de equipos', internalSteps: [14, 15, 16] },
];

export function mapInternalStepToPublicStage(internalStep: number): PublicTrackStage {
  const clamped = Math.max(1, Math.min(SOLICITUD_STEPS.length, Math.trunc(internalStep || 1)));
  const found = PUBLIC_TRACK_STAGES.find((stage) => stage.internalSteps.includes(clamped));
  return found ?? PUBLIC_TRACK_STAGES[0]!;
}

export function calculatePublicTrackProgress(
  etapaPublica: number,
  estado: Solicitud['estado']
): number {
  if (estado === 'completada') {
    return 100;
  }
  const total = PUBLIC_TRACK_STAGES.length;
  const bounded = Math.max(1, Math.min(total, Math.trunc(etapaPublica || 1)));
  return Math.round((bounded / total) * 100);
}

export const OC_STEPS: readonly ProcessStep[] = [
  { id: 8, label: 'Orden de compra' },
  { id: 9, label: 'Requisición de compra' },
  { id: 10, label: 'Firma Coordinador TIC' },
  { id: 11, label: 'Firma Dirección TIC' },
  { id: 12, label: 'Firma Gerencia' },
  { id: 13, label: 'Aprobación al proveedor' },
  { id: 14, label: 'Soporte de pago' },
  { id: 15, label: 'Recepción de equipos' },
  { id: 16, label: 'Revisión de estado' },
  { id: 17, label: 'Configuración' },
  { id: 18, label: 'Documentación de entrega' },
  { id: 19, label: 'Entrega de equipos' },
  { id: 20, label: 'Recolección de firmas' },
  { id: 21, label: 'Subida a carpeta' },
];

export const OC_FIRST_STEP = 8;
export const OC_LAST_STEP = 21;
export const OC_APPROVAL_STEPS: ReadonlySet<number> = new Set([10, 11, 12]);

export function isOCCompleted(pasoOc: number): boolean {
  return pasoOc > OC_LAST_STEP;
}

export function getOCStepLabel(pasoOc: number): string {
  if (isOCCompleted(pasoOc)) {
    return 'Completada';
  }
  return OC_STEPS.find((s) => s.id === pasoOc)?.label ?? `Paso ${pasoOc}`;
}

export function calculateSolicitudProgress(
  sol: Pick<Solicitud, 'pasoActual' | 'estado'>,
  ordenesDeSolicitud: readonly Pick<OrdenCompra, 'pasoOc'>[]
): number {
  if (sol.estado === 'completada') {
    return 100;
  }
  const globalPct = (Math.min(sol.pasoActual, 7) / 7) * 50;
  if (ordenesDeSolicitud.length === 0) {
    return Math.round(globalPct);
  }
  const ocAverage =
    ordenesDeSolicitud.reduce((acc, oc) => {
      const done = Math.max(0, Math.min(oc.pasoOc - OC_FIRST_STEP, OC_STEPS.length));
      return acc + done / OC_STEPS.length;
    }, 0) / ordenesDeSolicitud.length;
  return Math.round(globalPct + ocAverage * 50);
}

export const ASSET_LIFECYCLE_META: Readonly<
  Record<
    AssetLifecycleState,
    { readonly label: string; readonly tone: 'info' | 'warning' | 'success' | 'danger' | 'neutral' }
  >
> = {
  en_bodega: { label: 'En bodega', tone: 'neutral' },
  en_alistamiento: { label: 'En alistamiento', tone: 'info' },
  asignado: { label: 'Asignado', tone: 'success' },
  en_prestamo: { label: 'En préstamo', tone: 'warning' },
  en_reparacion: { label: 'En reparación', tone: 'warning' },
  dado_de_baja: { label: 'Dado de baja', tone: 'danger' },
};

const ASSET_TRANSITIONS: Readonly<Record<AssetLifecycleState, readonly AssetLifecycleState[]>> = {
  en_bodega: ['en_alistamiento', 'asignado', 'en_prestamo', 'en_reparacion', 'dado_de_baja'],
  en_alistamiento: ['asignado', 'en_bodega', 'en_reparacion', 'dado_de_baja'],
  asignado: ['en_bodega', 'en_prestamo', 'en_reparacion', 'dado_de_baja'],
  en_prestamo: ['en_bodega', 'asignado', 'en_reparacion', 'dado_de_baja'],
  en_reparacion: ['en_bodega', 'asignado', 'dado_de_baja'],
  dado_de_baja: [],
};

export function canTransitionAssetState(
  from: AssetLifecycleState,
  to: AssetLifecycleState
): boolean {
  if (from === to) {
    return true;
  }
  return ASSET_TRANSITIONS[from].includes(to);
}

const ADICIONAL_KEYWORDS = [
  'mouse',
  'teclado',
  'diadema',
  'audifono',
  'base refrigerante',
  'maletin',
  'adaptador',
  'cable',
  'cargador',
  'memoria ram',
  'ssd',
  'toner',
  'cartucho',
];

const PRINCIPAL_KEYWORDS = [
  'portatil',
  'laptop',
  'escritorio',
  'desktop',
  'all in one',
  'servidor',
  'monitor',
  'impresora',
  'switch',
  'router',
  'ups',
  'celular',
  'tablet',
  'camara',
  'telefono ip',
];

export function clasificarTipoEquipo(nombre: string): 'principal' | 'adicional' {
  const normalized = nombre
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (ADICIONAL_KEYWORDS.some((kw) => normalized.includes(kw))) {
    return 'adicional';
  }
  if (PRINCIPAL_KEYWORDS.some((kw) => normalized.includes(kw))) {
    return 'principal';
  }
  return 'principal';
}
