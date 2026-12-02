import type {
  ActivoTIC,
  ApprovalAction,
  ApprovalTask,
  AssetLifecycleState,
  AuditEntry,
  BandejaPendienteItem,
  CentroCosto,
  Empresa,
  EquipoCatalogo,
  FormatoControlCalidad,
  ManagedUser,
  MantenimientoRegistro,
  OCPago,
  OrdenCompra,
  Proveedor,
  PublicTrackDTO,
  Remision,
  Solicitud,
  SolicitudCreatedResult,
  SolicitudCreateInput,
  UserAccessUpdateInput,
  UserSession,
  EmpresaBranding,
} from '../entities/types';
import type { RoleDefinition } from '../permissions/roles';

export interface AuthPort {
  getSession(): Promise<UserSession | null>;
  signIn(correo: string, password: string): Promise<UserSession>;
  signOut(): Promise<void>;
  listDemoUsers?(): Promise<ReadonlyArray<{ correo: string; role: string; passwordHint: string }>>;
}

export interface CatalogRepository {
  listEmpresas(): Promise<readonly Empresa[]>;
  saveEmpresa(
    empresa: Omit<
      Empresa,
      'id' | 'branding' | 'formatoMatriz' | 'formatoOrdenCompra' | 'formatoRequisicion'
    > & {
      id?: string | undefined;
      branding?: EmpresaBranding | undefined;
      formatoMatriz?: FormatoControlCalidad | undefined;
      formatoOrdenCompra?: FormatoControlCalidad | undefined;
      formatoRequisicion?: FormatoControlCalidad | undefined;
    },
    actor: UserSession
  ): Promise<Empresa>;
  deleteEmpresa(id: string, actor: UserSession): Promise<void>;
  listCentrosCosto(): Promise<readonly CentroCosto[]>;
  listProveedores(): Promise<readonly Proveedor[]>;
  saveProveedor(
    proveedor: Omit<Proveedor, 'id'> & { id?: string | undefined },
    actor: UserSession
  ): Promise<Proveedor>;
  listEquiposCatalogo(): Promise<readonly EquipoCatalogo[]>;
  saveEquipoCatalogo(
    equipo: Omit<EquipoCatalogo, 'id'> & { id?: string | undefined },
    actor: UserSession
  ): Promise<EquipoCatalogo>;
  listRoles(): Promise<readonly RoleDefinition[]>;
  saveRole(role: RoleDefinition, actor: UserSession): Promise<RoleDefinition>;
  listUsers(actor: UserSession): Promise<readonly ManagedUser[]>;
  saveUserAccess(input: UserAccessUpdateInput, actor: UserSession): Promise<ManagedUser>;
}

export interface SolicitudRepository {
  createPublic(input: SolicitudCreateInput): Promise<SolicitudCreatedResult>;
  trackPublic(codigo: string, pin: string): Promise<PublicTrackDTO>;
  cancelPublic(codigo: string, pin: string, motivo: string): Promise<void>;
  listAll(): Promise<readonly Solicitud[]>;
  advanceStep(id: string, nota: string, actor: UserSession): Promise<Solicitud>;
  stepBack(id: string, nota: string, actor: UserSession): Promise<Solicitud>;
  cancelAdmin(id: string, motivo: string, actor: UserSession): Promise<Solicitud>;
}

export interface OrdenCompraRepository {
  listAll(): Promise<readonly OrdenCompra[]>;
  listBySolicitud(solicitudId: string): Promise<readonly OrdenCompra[]>;
  save(
    oc: Omit<OrdenCompra, 'id' | 'createdAt' | 'pagos' | 'historial' | 'pasoOc'> & {
      id?: string;
    },
    actor: UserSession
  ): Promise<OrdenCompra>;
  advanceStep(ocId: string, nota: string, actor: UserSession): Promise<OrdenCompra>;
  stepBack(ocId: string, actor: UserSession): Promise<OrdenCompra>;
  addPayment(ocId: string, pago: Omit<OCPago, 'id'>, actor: UserSession): Promise<OrdenCompra>;
  togglePagadoCompleto(ocId: string, pagado: boolean, actor: UserSession): Promise<OrdenCompra>;
}

export interface RemisionRepository {
  listAll(): Promise<readonly Remision[]>;
  listBySolicitud(solicitudId: string): Promise<readonly Remision[]>;
  create(
    remision: Omit<Remision, 'id' | 'createdAt'>,
    actor: UserSession
  ): Promise<Remision>;
  getBandejaPendientes(): Promise<readonly BandejaPendienteItem[]>;
}

export interface ActivoRepository {
  listAll(): Promise<readonly ActivoTIC[]>;
  register(
    input: Omit<ActivoTIC, 'id' | 'createdAt' | 'historialAsignaciones'>,
    actor: UserSession
  ): Promise<ActivoTIC>;
  updateCritical(
    activoId: string,
    patch: Partial<
      Pick<
        ActivoTIC,
        | 'placaActivoFijo'
        | 'centroCosto'
        | 'estadoCicloVida'
        | 'responsableNombre'
        | 'responsableCedula'
        | 'responsableCargo'
        | 'responsableArea'
        | 'sede'
        | 'observaciones'
      >
    >,
    actor: UserSession
  ): Promise<ActivoTIC>;
  changeLifecycleState(
    activoId: string,
    nextState: AssetLifecycleState,
    motivo: string,
    actor: UserSession
  ): Promise<ActivoTIC>;
  listMantenimientos(): Promise<readonly MantenimientoRegistro[]>;
  addMantenimiento(
    registro: Omit<MantenimientoRegistro, 'id'>,
    actor: UserSession
  ): Promise<MantenimientoRegistro>;
  closeMantenimiento(
    mantenimientoId: string,
    solucion: string,
    costo: number,
    fechaCierre: string,
    actor: UserSession
  ): Promise<MantenimientoRegistro>;
}

export interface ApprovalRepository {
  listAll(): Promise<readonly ApprovalTask[]>;
  decide(
    taskId: string,
    action: ApprovalAction,
    comentario: string,
    actor: UserSession
  ): Promise<ApprovalTask>;
}

export interface AuditRepository {
  listAll(): Promise<readonly AuditEntry[]>;
  log(entry: Omit<AuditEntry, 'id' | 'createdAt'>): Promise<void>;
}

export interface AppContainer {
  readonly mode: 'local' | 'supabase';
  readonly auth: AuthPort;
  readonly catalogs: CatalogRepository;
  readonly solicitudes: SolicitudRepository;
  readonly ordenes: OrdenCompraRepository;
  readonly remisiones: RemisionRepository;
  readonly activos: ActivoRepository;
  readonly approvals: ApprovalRepository;
  readonly audit: AuditRepository;
}
