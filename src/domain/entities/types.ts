import type { RoleId, UserPermissionOverrides } from '../permissions/roles';

export interface UserSession {
  readonly id: string;
  readonly nombre: string;
  readonly correo: string;
  readonly cargo: string;
  readonly role: RoleId;
  readonly active: boolean;
  readonly permissionOverrides?: UserPermissionOverrides;
}

export interface ManagedUser {
  readonly id: string;
  readonly nombre: string;
  readonly correo: string;
  readonly cargo: string;
  readonly role: RoleId;
  readonly active: boolean;
  readonly permissionOverrides: UserPermissionOverrides;
}

export interface UserAccessUpdateInput {
  readonly userId: string;
  readonly role: RoleId;
  readonly active: boolean;
  readonly permissionOverrides: UserPermissionOverrides;
}

export interface FormatoControlCalidad {
  readonly codigo: string;
  readonly fecha: string;
  readonly version: string;
  readonly pagina: string;
}

export interface EmpresaBranding {
  readonly logoDataUrl: string;
  readonly colorPrimario: string;
  readonly colorSecundario: string;
}

export const DEFAULT_EMPRESA_BRANDING: EmpresaBranding = {
  logoDataUrl: '',
  colorPrimario: '#1d4ed8',
  colorSecundario: '#0f172a',
};

export const DEFAULT_FORMATO_MATRIZ: FormatoControlCalidad = {
  codigo: '',
  fecha: '',
  version: '',
  pagina: '1 DE 1',
};

export const DEFAULT_FORMATO_OC: FormatoControlCalidad = {
  codigo: 'GTI-FO-023',
  fecha: '2026-01-15',
  version: '01',
  pagina: '1 DE 1',
};

export const DEFAULT_FORMATO_REQUISICION: FormatoControlCalidad = {
  codigo: 'GTI-FO-024',
  fecha: '2026-01-15',
  version: '01',
  pagina: '1 DE 1',
};

export interface Empresa {
  readonly id: string;
  readonly nombre: string;
  readonly nit: string;
  readonly sedes: readonly string[];
  readonly prefijoInventario: string;
  readonly consecutivoActual: number;
  readonly garantiaDefectoMeses: number;
  readonly activo: boolean;
  readonly branding?: EmpresaBranding;
  readonly formatoMatriz?: FormatoControlCalidad;
  readonly formatoOrdenCompra?: FormatoControlCalidad;
  readonly formatoRequisicion?: FormatoControlCalidad;
}

export function resolveEmpresaDesign(
  empresa?: Pick<
    Empresa,
    'branding' | 'formatoMatriz' | 'formatoOrdenCompra' | 'formatoRequisicion'
  >
): {
  readonly branding: EmpresaBranding;
  readonly formatoMatriz: FormatoControlCalidad;
  readonly formatoOrdenCompra: FormatoControlCalidad;
  readonly formatoRequisicion: FormatoControlCalidad;
} {
  const b = empresa?.branding;

  const normalizeHex = (raw: string | undefined, fallback: string): string => {
    const clean = (raw ?? '').trim();
    return /^#[0-9A-Fa-f]{6}$/.test(clean) ? clean.toLowerCase() : fallback;
  };

  const resolveFormato = (
    provided: FormatoControlCalidad | undefined,
    fallback: FormatoControlCalidad
  ): FormatoControlCalidad => {
    if (!provided) {
      return { ...fallback };
    }
    return {
      codigo: provided.codigo.trim(),
      fecha: provided.fecha.trim(),
      version: provided.version.trim(),
      pagina: provided.pagina.trim(),
    };
  };

  return {
    branding: {
      logoDataUrl: (b?.logoDataUrl ?? '').trim(),
      colorPrimario: normalizeHex(b?.colorPrimario, DEFAULT_EMPRESA_BRANDING.colorPrimario),
      colorSecundario: normalizeHex(b?.colorSecundario, DEFAULT_EMPRESA_BRANDING.colorSecundario),
    },
    formatoMatriz: resolveFormato(empresa?.formatoMatriz, DEFAULT_FORMATO_MATRIZ),
    formatoOrdenCompra: resolveFormato(empresa?.formatoOrdenCompra, DEFAULT_FORMATO_OC),
    formatoRequisicion: resolveFormato(empresa?.formatoRequisicion, DEFAULT_FORMATO_REQUISICION),
  };
}

export interface CentroCosto {
  readonly id: string;
  readonly empresaId: string;
  readonly codigo: string;
  readonly nombre: string;
}

export interface Proveedor {
  readonly id: string;
  readonly razonSocial: string;
  readonly nit: string;
  readonly direccion: string;
  readonly telefono: string;
  readonly correo: string;
  readonly activo: boolean;
}

export type EquipoCategoria = 'principal' | 'adicional' | 'servicio';

export interface EquipoCatalogo {
  readonly id: string;
  readonly nombre: string;
  readonly categoria: EquipoCategoria;
  readonly activo: boolean;
}

export type SolicitudTipo = 'producto' | 'servicio';
export type SolicitudEstado = 'en_curso' | 'completada' | 'cancelada';
export type MotivoCompra = 'Cargo nuevo' | 'Reemplazo por daño' | 'Otros';

export interface PersonaContacto {
  readonly nombre: string;
  readonly cargo: string;
  readonly cedula: string;
  readonly telefono: string;
  readonly correo: string;
  readonly empresa: string;
  readonly area: string;
  readonly sede: string;
}

export interface ReceptorUnidad {
  readonly unidadIndex: number;
  readonly mismoSolicitante: boolean;
  readonly nombre: string;
  readonly cargo: string;
  readonly cedula: string;
  readonly telefono: string;
  readonly correo: string;
  readonly empresa: string;
  readonly area: string;
  readonly sede: string;
}

export interface SolicitudItem {
  readonly id: string;
  readonly descripcion: string;
  readonly cantidad: number;
  readonly motivo: MotivoCompra;
  readonly motivoDetalle: string;
  readonly observaciones: string;
  readonly receptores: readonly ReceptorUnidad[];
}

export interface SolicitudHistorialEntry {
  readonly paso: number;
  readonly etiqueta: string;
  readonly nota: string;
  readonly actorNombre: string;
  readonly fechaISO: string;
}

export interface Solicitud {
  readonly id: string;
  readonly codigo: string;
  readonly tipo: SolicitudTipo;
  readonly pasoActual: number;
  readonly estado: SolicitudEstado;
  readonly motivoCancelacion: string | null;
  readonly canceladaAt: string | null;
  readonly fechaLimite: string | null;
  readonly centroCosto: string;
  readonly solicitante: PersonaContacto;
  readonly items: readonly SolicitudItem[];
  readonly historial: readonly SolicitudHistorialEntry[];
  readonly createdAt: string;
}

export interface SolicitudCreateInput {
  readonly tipo: SolicitudTipo;
  readonly centroCosto: string;
  readonly solicitante: PersonaContacto;
  readonly items: readonly Omit<SolicitudItem, 'id'>[];
}

export interface SolicitudCreatedResult {
  readonly solicitud: Solicitud;
  readonly pinPlano: string;
}

/** Proyección pública de consulta sin PII (sin cédula, teléfono, correo ni pinHash) */
export interface PublicTrackDTO {
  readonly codigo: string;
  readonly tipo: SolicitudTipo;
  readonly estado: SolicitudEstado;
  readonly etapaPublica: number;
  readonly etapaPublicaLabel: string;
  readonly motivoCancelacion: string | null;
  readonly createdAt: string;
  readonly solicitantePrimerNombre: string;
  readonly area: string;
  readonly items: ReadonlyArray<{
    readonly descripcion: string;
    readonly cantidad: number;
    readonly motivo: MotivoCompra;
  }>;
}

export interface OCItem {
  readonly id: string;
  readonly solicitudItemId: string | null;
  readonly descripcion: string;
  readonly cantidad: number;
  readonly valorUnitario: number;
  readonly ivaRate: number;
}

export interface OCPago {
  readonly id: string;
  readonly monto: number;
  readonly fecha: string;
  readonly referencia: string;
}

export interface OCStepHistoryEntry {
  readonly paso: number;
  readonly etiqueta: string;
  readonly nota: string;
  readonly usuario: string;
  readonly fechaISO: string;
}

export interface OrdenCompra {
  readonly id: string;
  readonly solicitudId: string;
  readonly solicitudCodigo: string;
  readonly numeroOrden: string;
  readonly fecha: string;
  readonly proveedor: string;
  readonly proveedorNit: string;
  readonly formaPago: string;
  readonly cotizacionRef: string;
  readonly descuento: number;
  readonly observaciones: string;
  readonly pasoOc: number;
  readonly pagadoCompleto: boolean;
  readonly elaboradoPor: string;
  readonly revisoPor: string;
  readonly voboPor: string;
  readonly items: readonly OCItem[];
  readonly pagos: readonly OCPago[];
  readonly historial: readonly OCStepHistoryEntry[];
  readonly createdAt: string;
}

export type EstadoFisicoRecepcion = 'bueno' | 'danado' | 'incompleto';

export interface RemisionItem {
  readonly id: string;
  readonly ocItemId: string | null;
  readonly descripcion: string;
  readonly serial: string;
  readonly estadoFisico: EstadoFisicoRecepcion;
  readonly recibido: boolean;
  readonly registradoInventario: boolean;
}

export interface Remision {
  readonly id: string;
  readonly solicitudId: string;
  readonly solicitudCodigo: string;
  readonly ocId: string;
  readonly numeroOrden: string;
  readonly numeroRemision: string;
  readonly fechaEntrega: string;
  readonly observaciones: string;
  readonly items: readonly RemisionItem[];
  readonly createdAt: string;
}

export type AssetLifecycleState =
  | 'en_bodega'
  | 'en_alistamiento'
  | 'asignado'
  | 'en_prestamo'
  | 'en_reparacion'
  | 'dado_de_baja';

export type AssetCondition = 'nuevo' | 'usado' | 'reacondicionado';

export interface AsignacionHistorial {
  readonly usuarioNombre: string;
  readonly usuarioCedula: string;
  readonly usuarioCargo: string;
  readonly usuarioArea: string;
  readonly fechaInicio: string;
  readonly fechaFin: string | null;
  readonly actaEstado: 'sin_acta' | 'generada' | 'firmada';
}

export interface ActivoTIC {
  readonly id: string;
  readonly codigoInventario: string;
  readonly placaActivoFijo: string;
  readonly serial: string;
  readonly tipoRegistro: 'principal' | 'adicional';
  readonly activoPadreId: string | null;
  readonly tipoEquipo: string;
  readonly marcaModelo: string;
  readonly estadoCicloVida: AssetLifecycleState;
  readonly condicionFisica: AssetCondition;
  readonly empresa: string;
  readonly sede: string;
  readonly centroCosto: string;
  readonly solicitudId: string | null;
  readonly ocId: string | null;
  readonly remisionItemId: string | null;
  readonly numeroFactura: string;
  readonly fechaAdquisicion: string;
  readonly costoAdquisicion: number;
  readonly valorResidual: number;
  readonly vidaUtilMeses: number;
  readonly garantiaMeses: number;
  readonly responsableNombre: string;
  readonly responsableCedula: string;
  readonly responsableCargo: string;
  readonly responsableArea: string;
  readonly procesador: string;
  readonly ram: string;
  readonly disco: string;
  readonly hostname: string;
  readonly macWifi: string;
  readonly macEth: string;
  readonly ipWifi: string;
  readonly ipEth: string;
  readonly sistemaOperativo: string;
  readonly softwareInstalado: readonly string[];
  readonly licenciaTipo: string;
  readonly observaciones: string;
  readonly historialAsignaciones: readonly AsignacionHistorial[];
  readonly createdAt: string;
}

export interface MantenimientoRegistro {
  readonly id: string;
  readonly activoId: string;
  readonly tipo: 'preventivo' | 'correctivo';
  readonly estado: 'abierta' | 'cerrada';
  readonly prioridad: 'alta' | 'media' | 'baja';
  readonly fechaInicio: string;
  readonly fechaCierre: string | null;
  readonly proximoPreventivo: string | null;
  readonly descripcion: string;
  readonly solucion: string;
  readonly costo: number;
  readonly tecnicoNombre: string;
}

export type ApprovalAction = 'aprobado' | 'rechazado' | 'observado';

export interface ApprovalTask {
  readonly id: string;
  readonly ocId: string;
  readonly numeroOrden: string;
  readonly solicitudCodigo: string;
  readonly empresa: string;
  readonly proveedor: string;
  readonly totalOC: number;
  readonly pasoObjetivo: 10 | 11 | 12;
  readonly pasoEtiqueta: string;
  readonly aprobadorCorreo: string;
  readonly estado: 'pendiente' | ApprovalAction | 'expirado';
  readonly comentario: string;
  readonly expiresAt: string;
  readonly decidedAt: string | null;
  readonly createdAt: string;
}

export interface AuditEntry {
  readonly id: string;
  readonly actorNombre: string;
  readonly actorRol: string;
  readonly accion: string;
  readonly entidad: string;
  readonly entidadId: string;
  readonly detalle: string;
  readonly createdAt: string;
}

export interface BandejaPendienteItem {
  readonly remisionId: string;
  readonly remisionItemId: string;
  readonly numeroRemision: string;
  readonly fechaEntrega: string;
  readonly solicitudId: string;
  readonly solicitudCodigo: string;
  readonly ocId: string;
  readonly numeroOrden: string;
  readonly empresa: string;
  readonly sede: string;
  readonly centroCosto: string;
  readonly descripcion: string;
  readonly serial: string;
  readonly destinatarioNombre: string;
  readonly diasEnBodega: number;
}
