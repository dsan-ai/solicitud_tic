import {
  assertCanDelegatePermissions,
  AuthorizationError,
  requireAnyPermission,
  requirePermission,
} from '../../../application/guards/authGuard';
import {
  generateId,
  generateSecurePin,
  generateSecureToken,
  generateSolicitudCode,
  sha256Hex,
} from '../../../application/services/security';
import {
  resolveEmpresaDesign,
  type ActivoTIC,
  type ApprovalAction,
  type ApprovalTask,
  type AssetLifecycleState,
  type AuditEntry,
  type BandejaPendienteItem,
  type CentroCosto,
  type Empresa,
  type EquipoCatalogo,
  type ManagedUser,
  type MantenimientoRegistro,
  type OCPago,
  type OrdenCompra,
  type Proveedor,
  type PublicTrackDTO,
  type Remision,
  type Solicitud,
  type SolicitudCreatedResult,
  type SolicitudCreateInput,
  type UserSession,
} from '../../../domain/entities/types';
import type { AppContainer } from '../../../domain/ports/repositories';
import {
  ALL_PERMISSION_IDS,
  EMPTY_PERMISSION_OVERRIDES,
  getRoleDefinition,
  isPermissionId,
  normalizeRolePermissions,
  normalizeUserOverrides,
  ROLES_CATALOG,
  syncRuntimeRoles,
  type RoleDefinition,
  type RoleId,
  type UserPermissionOverrides,
} from '../../../domain/permissions/roles';
import {
  canTransitionAssetState,
  getOCStepLabel,
  mapInternalStepToPublicStage,
  OC_APPROVAL_STEPS,
  OC_FIRST_STEP,
  OC_LAST_STEP,
  SOLICITUD_STEPS,
} from '../../../domain/rules/lifecycle';
import { calculateOCTotals } from '../../../domain/rules/pricing';

interface StoredUser {
  readonly id: string;
  readonly nombre: string;
  readonly correo: string;
  readonly cargo: string;
  readonly role: RoleId;
  readonly active: boolean;
  readonly permissionOverrides?: UserPermissionOverrides;
  readonly salt: string;
  readonly passwordHash: string;
}

interface StoredSolicitud extends Solicitud {
  readonly pinHash: string;
  readonly pinAttempts: number;
  readonly pinLockedUntil: string | null;
}

interface StoredApprovalTask extends ApprovalTask {
  readonly tokenHash: string;
}

interface LocalDatabase {
  seeded: boolean;
  corporateFormatsSeedVersion?: number;
  empresas: Empresa[];
  centrosCosto: CentroCosto[];
  proveedores: Proveedor[];
  equiposCatalogo: EquipoCatalogo[];
  roles?: RoleDefinition[];
  users: StoredUser[];
  solicitudes: StoredSolicitud[];
  ordenes: OrdenCompra[];
  remisiones: Remision[];
  activos: ActivoTIC[];
  mantenimientos: MantenimientoRegistro[];
  approvals: StoredApprovalTask[];
  auditoria: AuditEntry[];
}

const CORPORATE_EMPRESAS_SEED: readonly Empresa[] = [
  {
    id: 'emp_ais',
    nombre: 'ASESORIA E INGENIERIA SERVICIOS Y SUMINISTROS SAS - AIS',
    nit: '900341495-1',
    sedes: ['Sede Principal'],
    prefijoInventario: 'AIS',
    consecutivoActual: 0,
    garantiaDefectoMeses: 12,
    activo: true,
    branding: {
      logoDataUrl: '',
      colorPrimario: '#1d4ed8',
      colorSecundario: '#0f172a',
    },
    formatoMatriz: {
      codigo: 'TIC-SH-FO-008',
      fecha: '2025-09-02',
      version: '00',
      pagina: '1 DE 1',
    },
    formatoOrdenCompra: {
      codigo: 'TIC-RE-FO-002',
      fecha: '2025-09-02',
      version: '1',
      pagina: '1 DE 1',
    },
    formatoRequisicion: {
      codigo: 'TIC-RE-FO-001',
      fecha: '2025-09-02',
      version: '1',
      pagina: '1 DE 1',
    },
  },
  {
    id: 'emp_ms',
    nombre: 'CONSTRUCTORA M&S S.A.S',
    nit: '900361854-6',
    sedes: ['Sede Principal'],
    prefijoInventario: 'MYS',
    consecutivoActual: 0,
    garantiaDefectoMeses: 12,
    activo: true,
    branding: {
      logoDataUrl: '',
      colorPrimario: '#b45309',
      colorSecundario: '#1c1917',
    },
    formatoMatriz: {
      codigo: 'GTI-FO-016',
      fecha: '2025-08-08',
      version: '2',
      pagina: '1 DE 1',
    },
    formatoOrdenCompra: {
      codigo: 'GTI-FO-018',
      fecha: '2025-08-08',
      version: '2',
      pagina: '1 DE 1',
    },
    formatoRequisicion: {
      codigo: 'GTI-FO-013',
      fecha: '2025-07-02',
      version: '2',
      pagina: '1 DE 1',
    },
  },
  {
    id: 'emp_itm',
    nombre: 'IT MANAGEMENT ZOMAC SAS',
    nit: '901255826-1',
    sedes: ['Sede Principal'],
    prefijoInventario: 'ITM',
    consecutivoActual: 0,
    garantiaDefectoMeses: 12,
    activo: true,
    branding: {
      logoDataUrl: '',
      colorPrimario: '#0369a1',
      colorSecundario: '#0c4a6e',
    },
    formatoMatriz: {
      codigo: 'GTI-FO-014',
      fecha: '2025-07-18',
      version: '6',
      pagina: '1 DE 1',
    },
    formatoOrdenCompra: {
      codigo: 'GTI-FO-023',
      fecha: '2025-07-18',
      version: '2',
      pagina: '1 DE 1',
    },
    formatoRequisicion: {
      codigo: 'GC-FO-001',
      fecha: '2023-11-14',
      version: '3',
      pagina: '1 DE 1',
    },
  },
  {
    id: 'emp_profuturo',
    nombre: 'PROFUTURO, BIENESTAR Y PROGRESO SAS',
    nit: '901186136-1',
    sedes: ['Sede Principal'],
    prefijoInventario: 'PBP',
    consecutivoActual: 0,
    garantiaDefectoMeses: 12,
    activo: true,
    branding: {
      logoDataUrl: '',
      colorPrimario: '#047857',
      colorSecundario: '#064e3b',
    },
    formatoMatriz: {
      codigo: '',
      fecha: '',
      version: '',
      pagina: '1 DE 1',
    },
    formatoOrdenCompra: {
      codigo: 'GTI-FO-016',
      fecha: '2025-10-10',
      version: '1',
      pagina: '1 DE 1',
    },
    formatoRequisicion: {
      codigo: 'GTI-FO-017',
      fecha: '2025-10-10',
      version: '1',
      pagina: '1 DE 1',
    },
  },
  {
    id: 'emp_momentum',
    nombre: 'MOMENTUM SI S.A.S.',
    nit: '901986606-2',
    sedes: ['Sede Principal'],
    prefijoInventario: 'MSI',
    consecutivoActual: 0,
    garantiaDefectoMeses: 12,
    activo: true,
    branding: {
      logoDataUrl: '',
      colorPrimario: '#4f46e5',
      colorSecundario: '#1e1b4b',
    },
    formatoMatriz: {
      codigo: 'GTI-FO-011',
      fecha: '2026-04-16',
      version: '2',
      pagina: '1 DE 1',
    },
    formatoOrdenCompra: {
      codigo: 'GTI-FO-012',
      fecha: '2026-04-16',
      version: '2',
      pagina: '1 DE 1',
    },
    formatoRequisicion: {
      codigo: 'GTI-FO-014',
      fecha: '2026-04-16',
      version: '2',
      pagina: '1 DE 1',
    },
  },
];

const DEMO_USERS_SEED: ReadonlyArray<{
  id: string;
  nombre: string;
  correo: string;
  cargo: string;
  role: RoleId;
  demoSecret: string;
}> = [
  {
    id: 'usr_admin_demo',
    nombre: 'Andrea Morales (Demo)',
    correo: 'admin.demo@ejemplo.local',
    cargo: 'Líder de Infraestructura TIC',
    role: 'admin',
    demoSecret: 'DemoAdmin#2026',
  },
  {
    id: 'usr_compras_demo',
    nombre: 'Julián Castaño (Demo)',
    correo: 'compras.demo@ejemplo.local',
    cargo: 'Analista de Compras TIC',
    role: 'compras',
    demoSecret: 'DemoCompras#2026',
  },
  {
    id: 'usr_soporte_demo',
    nombre: 'Camila Herrera (Demo)',
    correo: 'soporte.demo@ejemplo.local',
    cargo: 'Especialista de Soporte e Inventario',
    role: 'soporte_tic',
    demoSecret: 'DemoSoporte#2026',
  },
  {
    id: 'usr_aprobador_demo',
    nombre: 'Ricardo Mendoza (Demo)',
    correo: 'aprobador.demo@ejemplo.local',
    cargo: 'Director de Tecnología',
    role: 'aprobador',
    demoSecret: 'DemoAproba#2026',
  },
  {
    id: 'usr_consulta_demo',
    nombre: 'Sofía Pardo (Demo)',
    correo: 'consulta.demo@ejemplo.local',
    cargo: 'Auditora Interna',
    role: 'consulta',
    demoSecret: 'DemoConsulta#2026',
  },
];

function daysAgoISO(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

function daysAheadISO(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

function getPasoAprobacionLabel(paso: 10 | 11 | 12): string {
  switch (paso) {
    case 10:
      return 'Firma Coordinador TIC';
    case 11:
      return 'Firma Dirección TIC';
    case 12:
      return 'Firma Gerencia';
  }
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function resolveDefaultStorage(kind: 'local' | 'session'): StorageLike {
  const candidate =
    typeof window !== 'undefined'
      ? kind === 'local'
        ? window.localStorage
        : window.sessionStorage
      : undefined;
  if (candidate && typeof candidate.getItem === 'function') {
    return candidate;
  }
  const memory = new Map<string, string>();
  return {
    getItem: (k) => memory.get(k) ?? null,
    setItem: (k, v) => {
      memory.set(k, v);
    },
    removeItem: (k) => {
      memory.delete(k);
    },
  };
}

export function createLocalContainer(
  storagePrefix = 'stic_v1',
  persistentStore?: StorageLike,
  sessionStore?: StorageLike
): AppContainer {
  const DB_KEY = `${storagePrefix}_db`;
  const SESSION_KEY = `${storagePrefix}_session`;
  const dbStorage = persistentStore ?? resolveDefaultStorage('local');
  const authStorage = sessionStore ?? resolveDefaultStorage('session');

  function readRawDb(): LocalDatabase | null {
    try {
      const raw = dbStorage.getItem(DB_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as LocalDatabase;
    } catch {
      return null;
    }
  }

  function writeDb(db: LocalDatabase): void {
    dbStorage.setItem(DB_KEY, JSON.stringify(db));
  }

  async function ensureDb(): Promise<LocalDatabase> {
    const existing = readRawDb();
    if (existing && existing.seeded) {
      let dirty = false;
      if (!existing.roles || existing.roles.length === 0) {
        existing.roles = Object.values(ROLES_CATALOG).map((r) => ({
          ...r,
          permissions: [...r.permissions],
        }));
        dirty = true;
      } else {
        existing.roles = existing.roles.map((r) => {
          const validPerms =
            r.id === 'admin'
              ? [...ALL_PERMISSION_IDS]
              : normalizeRolePermissions(r.permissions.filter((p) => isPermissionId(String(p))));
          const samePerms =
            validPerms.length === r.permissions.length &&
            validPerms.every((p, idx) => r.permissions[idx] === p);
          if (samePerms && (r.id !== 'admin' || r.active)) {
            return r;
          }
          dirty = true;
          return {
            ...r,
            active: r.id === 'admin' ? true : r.active,
            permissions: validPerms,
          };
        });
      }

      syncRuntimeRoles(existing.roles);

      existing.users = existing.users.map((u) => {
        const rawGrant = u.permissionOverrides?.grant ?? [];
        const rawRevoke = u.permissionOverrides?.revoke ?? [];
        const normalized = normalizeUserOverrides(u.role, {
          grant: rawGrant.filter((p) => isPermissionId(String(p))),
          revoke: rawRevoke.filter((p) => isPermissionId(String(p))),
        });
        const sameOverrides =
          u.permissionOverrides !== undefined &&
          normalized.grant.length === u.permissionOverrides.grant.length &&
          normalized.revoke.length === u.permissionOverrides.revoke.length &&
          normalized.grant.every((p, idx) => u.permissionOverrides?.grant[idx] === p) &&
          normalized.revoke.every((p, idx) => u.permissionOverrides?.revoke[idx] === p);
        if (sameOverrides) {
          return u;
        }
        dirty = true;
        return {
          ...u,
          permissionOverrides: normalized,
        };
      });

      if ((existing.corporateFormatsSeedVersion ?? 0) < 1) {
        const missingCorporate: Empresa[] = [];
        const nextEmpresas = [...existing.empresas];
        for (const corp of CORPORATE_EMPRESAS_SEED) {
          const corpNitNorm = corp.nit.trim().toLowerCase();
          const corpNameNorm = corp.nombre.trim().toLowerCase();
          const matchIdx = nextEmpresas.findIndex(
            (e) =>
              e.nit.trim().toLowerCase() === corpNitNorm ||
              e.nombre.trim().toLowerCase() === corpNameNorm
          );
          if (matchIdx >= 0) {
            const currentEmp = nextEmpresas[matchIdx]!;
            const mergedDesign = resolveEmpresaDesign({
              ...(currentEmp.branding ? { branding: currentEmp.branding } : {}),
              ...(corp.formatoMatriz ? { formatoMatriz: corp.formatoMatriz } : {}),
              ...(corp.formatoOrdenCompra ? { formatoOrdenCompra: corp.formatoOrdenCompra } : {}),
              ...(corp.formatoRequisicion ? { formatoRequisicion: corp.formatoRequisicion } : {}),
            });
            nextEmpresas[matchIdx] = {
              ...currentEmp,
              nombre: corp.nombre,
              nit: corp.nit,
              branding: mergedDesign.branding,
              formatoMatriz: mergedDesign.formatoMatriz,
              formatoOrdenCompra: mergedDesign.formatoOrdenCompra,
              formatoRequisicion: mergedDesign.formatoRequisicion,
            };
          } else {
            missingCorporate.push(corp);
          }
        }
        existing.empresas = [...missingCorporate, ...nextEmpresas];
        existing.corporateFormatsSeedVersion = 1;
        dirty = true;
      }

      existing.empresas = existing.empresas.map((e) => {
        if (
          e.branding &&
          e.formatoMatriz &&
          e.formatoOrdenCompra &&
          e.formatoRequisicion
        ) {
          return e;
        }
        dirty = true;
        const design = resolveEmpresaDesign(e);
        return {
          ...e,
          branding: design.branding,
          formatoMatriz: design.formatoMatriz,
          formatoOrdenCompra: design.formatoOrdenCompra,
          formatoRequisicion: design.formatoRequisicion,
        };
      });

      if (dirty) {
        writeDb(existing);
      }
      return existing;
    }

    const users: StoredUser[] = await Promise.all(
      DEMO_USERS_SEED.map(async (u) => {
        const salt = `salt_${u.id}`;
        const passwordHash = await sha256Hex(`${salt}:${u.demoSecret}`);
        return {
          id: u.id,
          nombre: u.nombre,
          correo: u.correo,
          cargo: u.cargo,
          role: u.role,
          active: true,
          permissionOverrides: EMPTY_PERMISSION_OVERRIDES,
          salt,
          passwordHash,
        };
      })
    );

    const pin1Hash = await sha256Hex('SOL-DEMO001:4821');
    const pin2Hash = await sha256Hex('SOL-DEMO002:7394');
    const tokenHash = await sha256Hex('demo-approval-token-oc-001');

    const db: LocalDatabase = {
      seeded: true,
      corporateFormatsSeedVersion: 1,
      empresas: [
        ...CORPORATE_EMPRESAS_SEED,
        {
          id: 'emp_demo_1',
          nombre: 'Empresa Demo S.A.S.',
          nit: '900000001-1',
          sedes: ['Sede Norte', 'Sede Centro'],
          prefijoInventario: 'EDM',
          consecutivoActual: 102,
          garantiaDefectoMeses: 24,
          activo: true,
          branding: {
            logoDataUrl: '',
            colorPrimario: '#1d4ed8',
            colorSecundario: '#0f172a',
          },
          formatoMatriz: {
            codigo: '',
            fecha: '',
            version: '',
            pagina: '1 DE 1',
          },
          formatoOrdenCompra: {
            codigo: 'GTI-FO-023',
            fecha: '2026-01-15',
            version: '01',
            pagina: '1 de 1',
          },
          formatoRequisicion: {
            codigo: 'GTI-FO-024',
            fecha: '2026-01-15',
            version: '01',
            pagina: '1 de 1',
          },
        },
        {
          id: 'emp_demo_2',
          nombre: 'Logística Prueba S.A.',
          nit: '900000002-2',
          sedes: ['Planta Principal', 'Bodega Sur'],
          prefijoInventario: 'LPR',
          consecutivoActual: 45,
          garantiaDefectoMeses: 12,
          activo: true,
          branding: {
            logoDataUrl: '',
            colorPrimario: '#0f766e',
            colorSecundario: '#134e4a',
          },
          formatoMatriz: {
            codigo: '',
            fecha: '',
            version: '',
            pagina: '1 DE 1',
          },
          formatoOrdenCompra: {
            codigo: 'LPR-OC-001',
            fecha: '2026-02-01',
            version: '02',
            pagina: '1 de 1',
          },
          formatoRequisicion: {
            codigo: 'LPR-REQ-001',
            fecha: '2026-02-01',
            version: '02',
            pagina: '1 de 1',
          },
        },
      ],
      centrosCosto: [
        { id: 'cc_100', empresaId: 'emp_demo_1', codigo: 'CC-100', nombre: 'Tecnología e Infraestructura' },
        { id: 'cc_200', empresaId: 'emp_demo_1', codigo: 'CC-200', nombre: 'Operaciones y Logística' },
        { id: 'cc_300', empresaId: 'emp_demo_2', codigo: 'CC-300', nombre: 'Administración General' },
      ],
      proveedores: [
        {
          id: 'prov_1',
          razonSocial: 'Tecnología Demo Ltda.',
          nit: '800111222-3',
          direccion: 'Calle Ficticia 10 # 20-30',
          telefono: '6010001122',
          correo: 'ventas@tecnologiademo.example',
          activo: true,
        },
        {
          id: 'prov_2',
          razonSocial: 'Redes y Periféricos Prueba S.A.S.',
          nit: '800333444-5',
          direccion: 'Carrera Ejemplo 45 # 12-08',
          telefono: '6040003344',
          correo: 'contacto@redesprueba.example',
          activo: true,
        },
      ],
      equiposCatalogo: [
        { id: 'eq_1', nombre: 'Computador Portátil', categoria: 'principal', activo: true },
        { id: 'eq_2', nombre: 'Computador de Escritorio', categoria: 'principal', activo: true },
        { id: 'eq_3', nombre: 'Monitor 24 Pulgadas', categoria: 'principal', activo: true },
        { id: 'eq_4', nombre: 'Switch de Red', categoria: 'principal', activo: true },
        { id: 'eq_5', nombre: 'Mouse Inalámbrico', categoria: 'adicional', activo: true },
        { id: 'eq_6', nombre: 'Teclado USB', categoria: 'adicional', activo: true },
        { id: 'eq_7', nombre: 'Soporte Técnico Especializado', categoria: 'servicio', activo: true },
      ],
      roles: Object.values(ROLES_CATALOG).map((r) => ({
        ...r,
        permissions: [...r.permissions],
      })),
      users,
      solicitudes: [
        {
          id: 'sol_demo_1',
          codigo: 'SOL-DEMO001',
          pinHash: pin1Hash,
          pinAttempts: 0,
          pinLockedUntil: null,
          tipo: 'producto',
          pasoActual: 8,
          estado: 'en_curso',
          motivoCancelacion: null,
          canceladaAt: null,
          fechaLimite: daysAheadISO(7).slice(0, 10),
          centroCosto: 'CC-100 Tecnología e Infraestructura',
          solicitante: {
            nombre: 'Laura Gómez',
            cargo: 'Coordinadora Operativa',
            cedula: '1020304050',
            telefono: '3001112233',
            correo: 'laura.gomez@demo.example',
            empresa: 'Empresa Demo S.A.S.',
            area: 'Operaciones',
            sede: 'Sede Norte',
          },
          items: [
            {
              id: 'sitem_1',
              descripcion: 'Computador Portátil',
              cantidad: 1,
              motivo: 'Cargo nuevo',
              motivoDetalle: '',
              observaciones: '16 GB RAM, SSD 512 GB',
              receptores: [
                {
                  unidadIndex: 0,
                  mismoSolicitante: true,
                  nombre: 'Laura Gómez',
                  cargo: 'Coordinadora Operativa',
                  cedula: '1020304050',
                  telefono: '3001112233',
                  correo: 'laura.gomez@demo.example',
                  empresa: 'Empresa Demo S.A.S.',
                  area: 'Operaciones',
                  sede: 'Sede Norte',
                },
              ],
            },
            {
              id: 'sitem_2',
              descripcion: 'Mouse Inalámbrico',
              cantidad: 1,
              motivo: 'Cargo nuevo',
              motivoDetalle: '',
              observaciones: 'Ergonómico',
              receptores: [
                {
                  unidadIndex: 0,
                  mismoSolicitante: true,
                  nombre: 'Laura Gómez',
                  cargo: 'Coordinadora Operativa',
                  cedula: '1020304050',
                  telefono: '3001112233',
                  correo: 'laura.gomez@demo.example',
                  empresa: 'Empresa Demo S.A.S.',
                  area: 'Operaciones',
                  sede: 'Sede Norte',
                },
              ],
            },
          ],
          historial: [
            {
              paso: 1,
              etiqueta: 'Solicitud recibida',
              nota: 'Registro inicial de solicitud',
              actorNombre: 'Portal Público',
              fechaISO: daysAgoISO(5),
            },
          ],
          createdAt: daysAgoISO(5),
        },
        {
          id: 'sol_demo_2',
          codigo: 'SOL-DEMO002',
          pinHash: pin2Hash,
          pinAttempts: 0,
          pinLockedUntil: null,
          tipo: 'producto',
          pasoActual: 3,
          estado: 'en_curso',
          motivoCancelacion: null,
          canceladaAt: null,
          fechaLimite: daysAheadISO(12).slice(0, 10),
          centroCosto: 'CC-300 Administración General',
          solicitante: {
            nombre: 'Carlos Ruiz',
            cargo: 'Analista Contable',
            cedula: '1030405060',
            telefono: '3014445566',
            correo: 'carlos.ruiz@demo.example',
            empresa: 'Logística Prueba S.A.',
            area: 'Contabilidad',
            sede: 'Planta Principal',
          },
          items: [
            {
              id: 'sitem_3',
              descripcion: 'Monitor 24 Pulgadas',
              cantidad: 1,
              motivo: 'Reemplazo por daño',
              motivoDetalle: '',
              observaciones: 'HDMI / DisplayPort',
              receptores: [
                {
                  unidadIndex: 0,
                  mismoSolicitante: true,
                  nombre: 'Carlos Ruiz',
                  cargo: 'Analista Contable',
                  cedula: '1030405060',
                  telefono: '3014445566',
                  correo: 'carlos.ruiz@demo.example',
                  empresa: 'Logística Prueba S.A.',
                  area: 'Contabilidad',
                  sede: 'Planta Principal',
                },
              ],
            },
          ],
          historial: [
            {
              paso: 1,
              etiqueta: 'Solicitud recibida',
              nota: 'Solicitud registrada',
              actorNombre: 'Portal Público',
              fechaISO: daysAgoISO(2),
            },
          ],
          createdAt: daysAgoISO(2),
        },
      ],
      ordenes: [
        {
          id: 'oc_demo_1',
          solicitudId: 'sol_demo_1',
          solicitudCodigo: 'SOL-DEMO001',
          numeroOrden: 'OC-2026-001',
          fecha: daysAgoISO(3),
          proveedor: 'Tecnología Demo Ltda.',
          proveedorNit: '800111222-3',
          formaPago: 'Crédito 30 días',
          cotizacionRef: 'COT-DEMO-88',
          descuento: 0,
          observaciones: 'Equipo exento de IVA 0 % + accesorio gravado al 19 %.',
          pasoOc: 10,
          pagadoCompleto: false,
          elaboradoPor: 'Julián Castaño (Demo)',
          revisoPor: 'Andrea Morales (Demo)',
          voboPor: 'Ricardo Mendoza (Demo)',
          items: [
            {
              id: 'oci_1',
              solicitudItemId: 'sitem_1',
              descripcion: 'Computador Portátil 14" Corporativo (Exento IVA)',
              cantidad: 1,
              valorUnitario: 3800000,
              ivaRate: 0,
            },
            {
              id: 'oci_2',
              solicitudItemId: 'sitem_2',
              descripcion: 'Mouse Inalámbrico Ergonómico',
              cantidad: 1,
              valorUnitario: 95000,
              ivaRate: 19,
            },
          ],
          pagos: [
            {
              id: 'pag_demo_1',
              monto: 1500000,
              fecha: daysAgoISO(2),
              referencia: 'ABONO-ANTICIPO-01',
            },
          ],
          historial: [
            {
              paso: 8,
              etiqueta: 'Orden de compra',
              nota: 'OC emitida',
              usuario: 'Julián Castaño (Demo)',
              fechaISO: daysAgoISO(3),
            },
          ],
          createdAt: daysAgoISO(3),
        },
      ],
      remisiones: [
        {
          id: 'rem_demo_1',
          solicitudId: 'sol_demo_1',
          solicitudCodigo: 'SOL-DEMO001',
          ocId: 'oc_demo_1',
          numeroOrden: 'OC-2026-001',
          numeroRemision: 'REM-9001',
          fechaEntrega: daysAgoISO(4),
          observaciones: 'Entrega verificada en recepción.',
          items: [
            {
              id: 'remi_1',
              ocItemId: 'oci_1',
              descripcion: 'Computador Portátil',
              serial: 'SN-DEMO-1001',
              estadoFisico: 'bueno',
              recibido: true,
              registradoInventario: false,
            },
          ],
          createdAt: daysAgoISO(4),
        },
      ],
      activos: [
        {
          id: 'act_demo_1',
          codigoInventario: 'EDM-000-101',
          placaActivoFijo: 'AF-2025-101',
          serial: 'SN-EDM-9901',
          tipoRegistro: 'principal',
          activoPadreId: null,
          tipoEquipo: 'Computador Portátil',
          marcaModelo: 'MarcaDemo ProBook 14',
          estadoCicloVida: 'asignado',
          condicionFisica: 'nuevo',
          empresa: 'Empresa Demo S.A.S.',
          sede: 'Sede Norte',
          centroCosto: 'CC-100 Tecnología e Infraestructura',
          solicitudId: null,
          ocId: null,
          remisionItemId: null,
          numeroFactura: 'FE-10045',
          fechaAdquisicion: daysAgoISO(400),
          costoAdquisicion: 4200000,
          valorResidual: 420000,
          vidaUtilMeses: 36,
          garantiaMeses: 24,
          responsableNombre: 'Mariana Díaz (Demo)',
          responsableCedula: '1055667788',
          responsableCargo: 'Analista Financiera',
          responsableArea: 'Finanzas',
          procesador: 'Core i5 Gen 13',
          ram: '16 GB DDR5',
          disco: '512 GB NVMe',
          hostname: 'EDM-NB-101',
          macWifi: 'AA:BB:CC:11:22:33',
          macEth: 'NO APLICA',
          ipWifi: 'DHCP',
          ipEth: 'NO APLICA',
          sistemaOperativo: 'Windows 11 Pro',
          softwareInstalado: ['Suite Ofimática', 'Navegador Corporativo', 'Antivirus EDR'],
          licenciaTipo: 'OEM + SaaS Corporativo',
          observaciones: 'Equipo en operación normal.',
          historialAsignaciones: [
            {
              usuarioNombre: 'Mariana Díaz (Demo)',
              usuarioCedula: '1055667788',
              usuarioCargo: 'Analista Financiera',
              usuarioArea: 'Finanzas',
              fechaInicio: daysAgoISO(395),
              fechaFin: null,
              actaEstado: 'firmada',
            },
          ],
          createdAt: daysAgoISO(400),
        },
        {
          id: 'act_demo_2',
          codigoInventario: 'EDM-000-102',
          placaActivoFijo: 'AF-2024-089',
          serial: 'SN-EDM-9902',
          tipoRegistro: 'principal',
          activoPadreId: null,
          tipoEquipo: 'Switch de Red',
          marcaModelo: 'NetDemo 24P PoE',
          estadoCicloVida: 'en_bodega',
          condicionFisica: 'usado',
          empresa: 'Empresa Demo S.A.S.',
          sede: 'Sede Centro',
          centroCosto: 'CC-100 Tecnología e Infraestructura',
          solicitudId: null,
          ocId: null,
          remisionItemId: null,
          numeroFactura: 'FE-09812',
          fechaAdquisicion: daysAgoISO(800),
          costoAdquisicion: 2600000,
          valorResidual: 260000,
          vidaUtilMeses: 60,
          garantiaMeses: 24,
          responsableNombre: 'Bodega TIC',
          responsableCedula: '900000001',
          responsableCargo: 'Custodia TIC',
          responsableArea: 'Infraestructura TIC',
          procesador: 'NO APLICA',
          ram: 'NO APLICA',
          disco: 'NO APLICA',
          hostname: 'SW-CENTRO-02',
          macWifi: 'NO APLICA',
          macEth: '00:1A:2B:3C:4D:5E',
          ipWifi: 'NO APLICA',
          ipEth: '10.10.2.15',
          sistemaOperativo: 'Firmware L2+',
          softwareInstalado: [],
          licenciaTipo: 'Perpetua Hardware',
          observaciones: 'Disponible para despliegue en sucursal.',
          historialAsignaciones: [],
          createdAt: daysAgoISO(800),
        },
      ],
      mantenimientos: [
        {
          id: 'mto_demo_1',
          activoId: 'act_demo_1',
          tipo: 'preventivo',
          estado: 'cerrada',
          prioridad: 'media',
          fechaInicio: daysAgoISO(210),
          fechaCierre: daysAgoISO(210),
          proximoPreventivo: daysAgoISO(30),
          descripcion: 'Limpieza interna, actualización de BIOS y verificación térmica.',
          solucion: 'Mantenimiento preventivo completado sin novedades.',
          costo: 0,
          tecnicoNombre: 'Camila Herrera (Demo)',
        },
        {
          id: 'mto_demo_2',
          activoId: 'act_demo_2',
          tipo: 'correctivo',
          estado: 'abierta',
          prioridad: 'alta',
          fechaInicio: daysAgoISO(3),
          fechaCierre: null,
          proximoPreventivo: null,
          descripcion: 'Puerto 14 no entrega PoE; requiere diagnóstico de fuente interna.',
          solucion: '',
          costo: 0,
          tecnicoNombre: 'Camila Herrera (Demo)',
        },
      ],
      approvals: [
        {
          id: 'apr_demo_1',
          ocId: 'oc_demo_1',
          numeroOrden: 'OC-2026-001',
          solicitudCodigo: 'SOL-DEMO001',
          empresa: 'Empresa Demo S.A.S.',
          proveedor: 'Tecnología Demo Ltda.',
          totalOC: 3913050,
          pasoObjetivo: 10,
          pasoEtiqueta: 'Firma Coordinador TIC',
          aprobadorCorreo: 'aprobador.demo@ejemplo.local',
          estado: 'pendiente',
          comentario: '',
          expiresAt: daysAheadISO(3),
          decidedAt: null,
          createdAt: daysAgoISO(1),
          tokenHash,
        },
      ],
      auditoria: [
        {
          id: 'aud_demo_1',
          actorNombre: 'Sistema',
          actorRol: 'admin',
          accion: 'seed',
          entidad: 'sistema',
          entidadId: 'init',
          detalle: 'Inicialización de entorno local con datos sintéticos de demostración.',
          createdAt: new Date().toISOString(),
        },
      ],
    };

    syncRuntimeRoles(db.roles ?? []);
    writeDb(db);
    return db;
  }

  function appendAudit(
    db: LocalDatabase,
    entry: Omit<AuditEntry, 'id' | 'createdAt'>
  ): void {
    db.auditoria.unshift({
      ...entry,
      id: generateId('aud'),
      createdAt: new Date().toISOString(),
    });
  }

  async function maybeCreateApprovalTask(
    db: LocalDatabase,
    oc: OrdenCompra,
    sol: Solicitud | undefined
  ): Promise<void> {
    if (!OC_APPROVAL_STEPS.has(oc.pasoOc)) return;
    const paso = oc.pasoOc as 10 | 11 | 12;
    const existsPending = db.approvals.some(
      (a) => a.ocId === oc.id && a.pasoObjetivo === paso && a.estado === 'pendiente'
    );
    if (existsPending) return;

    const totals = calculateOCTotals(oc.items, oc.descuento);
    const token = generateSecureToken();
    const tokenHash = await sha256Hex(token);
    db.approvals.unshift({
      id: generateId('apr'),
      ocId: oc.id,
      numeroOrden: oc.numeroOrden,
      solicitudCodigo: oc.solicitudCodigo,
      empresa: sol?.solicitante.empresa ?? 'Empresa Demo S.A.S.',
      proveedor: oc.proveedor,
      totalOC: totals.total,
      pasoObjetivo: paso,
      pasoEtiqueta: getPasoAprobacionLabel(paso),
      aprobadorCorreo: 'aprobador.demo@ejemplo.local',
      estado: 'pendiente',
      comentario: '',
      expiresAt: daysAheadISO(3),
      decidedAt: null,
      createdAt: new Date().toISOString(),
      tokenHash,
    });
  }

  function toUserSession(user: StoredUser): UserSession {
    return {
      id: user.id,
      nombre: user.nombre,
      correo: user.correo,
      cargo: user.cargo,
      role: user.role,
      active: user.active,
      permissionOverrides: normalizeUserOverrides(user.role, user.permissionOverrides),
    };
  }

  function toManagedUser(user: StoredUser): ManagedUser {
    return {
      id: user.id,
      nombre: user.nombre,
      correo: user.correo,
      cargo: user.cargo,
      role: user.role,
      active: user.active,
      permissionOverrides: normalizeUserOverrides(user.role, user.permissionOverrides),
    };
  }

  function syncActiveAuthSession(db: LocalDatabase): void {
    try {
      const raw = authStorage.getItem(SESSION_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as UserSession;
      const fresh = db.users.find((u) => u.id === parsed.id);
      if (!fresh || !fresh.active) {
        authStorage.removeItem(SESSION_KEY);
        return;
      }
      authStorage.setItem(SESSION_KEY, JSON.stringify(toUserSession(fresh)));
    } catch {
      authStorage.removeItem(SESSION_KEY);
    }
  }

  return {
    mode: 'local',

    auth: {
      async getSession(): Promise<UserSession | null> {
        const db = await ensureDb();
        try {
          const raw = authStorage.getItem(SESSION_KEY);
          if (!raw) return null;
          const parsed = JSON.parse(raw) as UserSession;
          const fresh = db.users.find((u) => u.id === parsed.id);
          if (!fresh || !fresh.active) {
            authStorage.removeItem(SESSION_KEY);
            return null;
          }
          const refreshed = toUserSession(fresh);
          authStorage.setItem(SESSION_KEY, JSON.stringify(refreshed));
          return refreshed;
        } catch {
          return null;
        }
      },

      async signIn(correo: string, password: string): Promise<UserSession> {
        const db = await ensureDb();
        const emailNorm = correo.trim().toLowerCase();
        const found = db.users.find((u) => u.correo.toLowerCase() === emailNorm && u.active);
        if (!found) {
          throw new Error('Credenciales inválidas o usuario inactivo.');
        }
        const computed = await sha256Hex(`${found.salt}:${password}`);
        if (computed !== found.passwordHash) {
          throw new Error('Credenciales inválidas o usuario inactivo.');
        }
        const session = toUserSession(found);
        authStorage.setItem(SESSION_KEY, JSON.stringify(session));
        appendAudit(db, {
          actorNombre: session.nombre,
          actorRol: session.role,
          accion: 'login',
          entidad: 'sesion',
          entidadId: session.id,
          detalle: 'Inicio de sesión exitoso en modo local.',
        });
        writeDb(db);
        return session;
      },

      async signOut(): Promise<void> {
        authStorage.removeItem(SESSION_KEY);
      },

      async listDemoUsers() {
        return DEMO_USERS_SEED.map((u) => ({
          correo: u.correo,
          role: u.role,
          passwordHint: u.demoSecret,
        }));
      },
    },

    catalogs: {
      async listEmpresas(): Promise<readonly Empresa[]> {
        const db = await ensureDb();
        return [...db.empresas];
      },

      async saveEmpresa(input, actor: UserSession): Promise<Empresa> {
        requirePermission(actor, 'admin:empresas:manage');
        const db = await ensureDb();
        const nomNorm = input.nombre.trim().toLowerCase();
        const nitNorm = input.nit.trim().toLowerCase();
        const dup = db.empresas.find(
          (e) =>
            e.id !== input.id &&
            (e.nombre.trim().toLowerCase() === nomNorm || e.nit.trim().toLowerCase() === nitNorm)
        );
        if (dup) {
          throw new Error('Ya existe una empresa registrada con ese nombre o NIT.');
        }

        const sedesClean = [...new Set(input.sedes.map((s) => s.trim()).filter(Boolean))];
        const existingIdx = input.id ? db.empresas.findIndex((e) => e.id === input.id) : -1;
        if (existingIdx >= 0) {
          const current = db.empresas[existingIdx];
          if (!current) throw new Error('Empresa no encontrada.');
          const brandingInput = input.branding ?? current.branding;
          const formatoMatrizInput = input.formatoMatriz ?? current.formatoMatriz;
          const formatoOcInput = input.formatoOrdenCompra ?? current.formatoOrdenCompra;
          const formatoReqInput = input.formatoRequisicion ?? current.formatoRequisicion;
          const design = resolveEmpresaDesign({
            ...(brandingInput ? { branding: brandingInput } : {}),
            ...(formatoMatrizInput ? { formatoMatriz: formatoMatrizInput } : {}),
            ...(formatoOcInput ? { formatoOrdenCompra: formatoOcInput } : {}),
            ...(formatoReqInput ? { formatoRequisicion: formatoReqInput } : {}),
          });
          const updated: Empresa = {
            id: current.id,
            nombre: input.nombre.trim(),
            nit: input.nit.trim(),
            sedes: sedesClean,
            prefijoInventario: input.prefijoInventario.trim().toUpperCase(),
            consecutivoActual: input.consecutivoActual,
            garantiaDefectoMeses: input.garantiaDefectoMeses,
            activo: input.activo,
            branding: design.branding,
            formatoMatriz: design.formatoMatriz,
            formatoOrdenCompra: design.formatoOrdenCompra,
            formatoRequisicion: design.formatoRequisicion,
          };
          db.empresas[existingIdx] = updated;
          appendAudit(db, {
            actorNombre: actor.nombre,
            actorRol: actor.role,
            accion: 'editar',
            entidad: 'empresa',
            entidadId: updated.id,
            detalle: `Empresa "${updated.nombre}" editada (NIT: ${updated.nit}, prefijo ${updated.prefijoInventario}-000-${updated.consecutivoActual}, garantía ${updated.garantiaDefectoMeses} meses, sedes: ${updated.sedes.join(', ')}, Matriz: ${design.formatoMatriz.codigo || '—'} v${design.formatoMatriz.version || '—'}, OC: ${design.formatoOrdenCompra.codigo || '—'} v${design.formatoOrdenCompra.version || '—'}, Req: ${design.formatoRequisicion.codigo || '—'} v${design.formatoRequisicion.version || '—'}, colores: ${design.branding.colorPrimario}/${design.branding.colorSecundario}, estado: ${updated.activo ? 'Activo' : 'Inactivo'}).`,
          });
          writeDb(db);
          return updated;
        }

        const createDesign = resolveEmpresaDesign({
          ...(input.branding ? { branding: input.branding } : {}),
          ...(input.formatoMatriz ? { formatoMatriz: input.formatoMatriz } : {}),
          ...(input.formatoOrdenCompra ? { formatoOrdenCompra: input.formatoOrdenCompra } : {}),
          ...(input.formatoRequisicion ? { formatoRequisicion: input.formatoRequisicion } : {}),
        });
        const created: Empresa = {
          id: generateId('emp'),
          nombre: input.nombre.trim(),
          nit: input.nit.trim(),
          sedes: sedesClean,
          prefijoInventario: input.prefijoInventario.trim().toUpperCase(),
          consecutivoActual: input.consecutivoActual,
          garantiaDefectoMeses: input.garantiaDefectoMeses,
          activo: input.activo,
          branding: createDesign.branding,
          formatoMatriz: createDesign.formatoMatriz,
          formatoOrdenCompra: createDesign.formatoOrdenCompra,
          formatoRequisicion: createDesign.formatoRequisicion,
        };
        db.empresas.push(created);
        appendAudit(db, {
          actorNombre: actor.nombre,
          actorRol: actor.role,
          accion: 'crear',
          entidad: 'empresa',
          entidadId: created.id,
          detalle: `Empresa "${created.nombre}" creada (NIT: ${created.nit}, prefijo ${created.prefijoInventario}-000-${created.consecutivoActual}, Matriz: ${createDesign.formatoMatriz.codigo || '—'} v${createDesign.formatoMatriz.version || '—'}, OC: ${createDesign.formatoOrdenCompra.codigo || '—'} v${createDesign.formatoOrdenCompra.version || '—'}, Req: ${createDesign.formatoRequisicion.codigo || '—'} v${createDesign.formatoRequisicion.version || '—'}).`,
        });
        writeDb(db);
        return created;
      },

      async deleteEmpresa(id: string, actor: UserSession): Promise<void> {
        requirePermission(actor, 'admin:empresas:manage');
        const db = await ensureDb();
        const idx = db.empresas.findIndex((e) => e.id === id);
        if (idx < 0) {
          throw new Error('Empresa no encontrada.');
        }
        const removed = db.empresas[idx];
        if (!removed) {
          throw new Error('Empresa no encontrada.');
        }

        db.empresas.splice(idx, 1);
        db.centrosCosto = db.centrosCosto.filter((c) => c.empresaId !== id);
        appendAudit(db, {
          actorNombre: actor.nombre,
          actorRol: actor.role,
          accion: 'eliminar',
          entidad: 'empresa',
          entidadId: removed.id,
          detalle: `Empresa "${removed.nombre}" eliminada (NIT: ${removed.nit}).`,
        });
        writeDb(db);
      },

      async listCentrosCosto(): Promise<readonly CentroCosto[]> {
        const db = await ensureDb();
        return [...db.centrosCosto];
      },

      async listProveedores(): Promise<readonly Proveedor[]> {
        const db = await ensureDb();
        return [...db.proveedores];
      },

      async saveProveedor(input, actor: UserSession): Promise<Proveedor> {
        requirePermission(actor, 'admin:proveedores:manage');
        const db = await ensureDb();
        const nitNorm = input.nit.trim().toLowerCase();
        const dup = db.proveedores.find(
          (p) => p.id !== input.id && p.nit.trim().toLowerCase() === nitNorm
        );
        if (dup) {
          throw new Error('Ya existe un proveedor registrado con ese NIT.');
        }

        const idx = input.id ? db.proveedores.findIndex((p) => p.id === input.id) : -1;
        if (idx >= 0) {
          const current = db.proveedores[idx];
          if (!current) throw new Error('Proveedor no encontrado.');
          const updated: Proveedor = {
            id: current.id,
            razonSocial: input.razonSocial.trim(),
            nit: input.nit.trim(),
            direccion: input.direccion.trim(),
            telefono: input.telefono.trim(),
            correo: input.correo.trim(),
            activo: input.activo,
          };
          db.proveedores[idx] = updated;
          appendAudit(db, {
            actorNombre: actor.nombre,
            actorRol: actor.role,
            accion: 'editar',
            entidad: 'proveedor',
            entidadId: updated.id,
            detalle: `Proveedor "${updated.razonSocial}" editado (NIT: ${updated.nit}, correo: ${updated.correo || 'N/A'}, estado: ${updated.activo ? 'Activo' : 'Inactivo'}).`,
          });
          writeDb(db);
          return updated;
        }

        const created: Proveedor = {
          id: generateId('prov'),
          razonSocial: input.razonSocial.trim(),
          nit: input.nit.trim(),
          direccion: input.direccion.trim(),
          telefono: input.telefono.trim(),
          correo: input.correo.trim(),
          activo: input.activo,
        };
        db.proveedores.push(created);
        appendAudit(db, {
          actorNombre: actor.nombre,
          actorRol: actor.role,
          accion: 'crear',
          entidad: 'proveedor',
          entidadId: created.id,
          detalle: `Proveedor "${created.razonSocial}" creado (NIT: ${created.nit}).`,
        });
        writeDb(db);
        return created;
      },

      async listEquiposCatalogo(): Promise<readonly EquipoCatalogo[]> {
        const db = await ensureDb();
        return [...db.equiposCatalogo];
      },

      async saveEquipoCatalogo(input, actor: UserSession): Promise<EquipoCatalogo> {
        requirePermission(actor, 'admin:equipos:manage');
        const db = await ensureDb();
        const nomNorm = input.nombre.trim().toLowerCase();
        const dup = db.equiposCatalogo.find(
          (e) => e.id !== input.id && e.nombre.trim().toLowerCase() === nomNorm
        );
        if (dup) {
          throw new Error('Ya existe un ítem en el catálogo con ese nombre.');
        }

        const idx = input.id ? db.equiposCatalogo.findIndex((e) => e.id === input.id) : -1;
        if (idx >= 0) {
          const current = db.equiposCatalogo[idx];
          if (!current) throw new Error('Equipo de catálogo no encontrado.');
          const updated: EquipoCatalogo = {
            id: current.id,
            nombre: input.nombre.trim(),
            categoria: input.categoria,
            activo: input.activo,
          };
          db.equiposCatalogo[idx] = updated;
          appendAudit(db, {
            actorNombre: actor.nombre,
            actorRol: actor.role,
            accion: 'editar',
            entidad: 'catalogo_equipo',
            entidadId: updated.id,
            detalle: `Catálogo de equipos: "${updated.nombre}" editado (categoría: ${updated.categoria}, estado: ${updated.activo ? 'Activo' : 'Inactivo'}).`,
          });
          writeDb(db);
          return updated;
        }

        const created: EquipoCatalogo = {
          id: generateId('eq'),
          nombre: input.nombre.trim(),
          categoria: input.categoria,
          activo: input.activo,
        };
        db.equiposCatalogo.push(created);
        appendAudit(db, {
          actorNombre: actor.nombre,
          actorRol: actor.role,
          accion: 'crear',
          entidad: 'catalogo_equipo',
          entidadId: created.id,
          detalle: `Catálogo de equipos: "${created.nombre}" creado (categoría: ${created.categoria}).`,
        });
        writeDb(db);
        return created;
      },

      async listRoles(): Promise<readonly RoleDefinition[]> {
        const db = await ensureDb();
        return (db.roles ?? []).map((r) => ({ ...r, permissions: [...r.permissions] }));
      },

      async saveRole(input, actor: UserSession): Promise<RoleDefinition> {
        requirePermission(actor, 'admin:roles:manage');
        if (input.id === 'admin' && actor.role !== 'admin') {
          throw new AuthorizationError(
            'Solo el Administrador TIC puede modificar el rol Administrador TIC.'
          );
        }

        const db = await ensureDb();
        const roles = db.roles ?? [];
        const idx = roles.findIndex((r) => r.id === input.id);
        if (idx < 0) {
          throw new Error('Rol no encontrado.');
        }
        const current = roles[idx];
        if (!current) throw new Error('Rol no encontrado.');

        const safePermissions =
          input.id === 'admin'
            ? [...ALL_PERMISSION_IDS]
            : normalizeRolePermissions(input.permissions);
        const added = safePermissions.filter((p) => !current.permissions.includes(p));
        assertCanDelegatePermissions(actor, added);

        const updated: RoleDefinition = {
          id: current.id,
          label: input.label.trim(),
          description: input.description.trim(),
          active: input.id === 'admin' ? true : input.active,
          permissions: safePermissions,
        };
        roles[idx] = updated;
        db.roles = roles;
        syncRuntimeRoles(roles);

        db.users = db.users.map((u) =>
          u.role === updated.id
            ? {
                ...u,
                permissionOverrides: normalizeUserOverrides(u.role, u.permissionOverrides),
              }
            : u
        );
        syncActiveAuthSession(db);

        const removed = current.permissions.filter((p) => !updated.permissions.includes(p));
        const changes: string[] = [
          `nombre: "${updated.label}"`,
          `permisos: ${updated.permissions.length}`,
          `estado: ${updated.active ? 'Activo' : 'Inactivo'}`,
        ];
        if (added.length > 0) changes.push(`agregados: ${added.join(', ')}`);
        if (removed.length > 0) changes.push(`retirados: ${removed.join(', ')}`);

        appendAudit(db, {
          actorNombre: actor.nombre,
          actorRol: actor.role,
          accion: 'editar',
          entidad: 'rol_rbac',
          entidadId: updated.id,
          detalle: `Rol RBAC "${updated.id}" modificado (${changes.join(' · ')}).`,
        });
        writeDb(db);
        return { ...updated, permissions: [...updated.permissions] };
      },

      async listUsers(actor: UserSession): Promise<readonly ManagedUser[]> {
        requireAnyPermission(actor, ['admin:users:view', 'admin:users:manage']);
        const db = await ensureDb();
        return db.users.map((u) => toManagedUser(u));
      },

      async saveUserAccess(input, actor: UserSession): Promise<ManagedUser> {
        requirePermission(actor, 'admin:users:manage');
        const db = await ensureDb();
        const idx = db.users.findIndex((u) => u.id === input.userId);
        if (idx < 0) {
          throw new Error('Usuario no encontrado.');
        }
        const target = db.users[idx];
        if (!target) {
          throw new Error('Usuario no encontrado.');
        }

        if ((target.role === 'admin' || input.role === 'admin') && actor.role !== 'admin') {
          throw new AuthorizationError(
            'Solo el Administrador TIC puede gestionar cuentas con rol Administrador TIC.'
          );
        }

        if (
          target.id === actor.id &&
          (!input.active || (target.role === 'admin' && input.role !== 'admin'))
        ) {
          throw new Error(
            'No puedes desactivar tu propia cuenta ni cambiar tu rol de Administrador TIC.'
          );
        }

        if (target.role === 'admin' && (!input.active || input.role !== 'admin')) {
          const otherActiveAdmins = db.users.filter(
            (u) => u.id !== target.id && u.role === 'admin' && u.active
          ).length;
          if (otherActiveAdmins === 0) {
            throw new Error('Debe existir al menos un Administrador TIC activo en el sistema.');
          }
        }

        const prevOverrides = normalizeUserOverrides(target.role, target.permissionOverrides);
        const nextOverrides = normalizeUserOverrides(input.role, input.permissionOverrides);

        if (actor.role !== 'admin') {
          if (input.role !== target.role) {
            assertCanDelegatePermissions(actor, getRoleDefinition(input.role).permissions);
          }
          const addedGrants = nextOverrides.grant.filter((p) => !prevOverrides.grant.includes(p));
          assertCanDelegatePermissions(actor, addedGrants);
        }

        const updated: StoredUser = {
          ...target,
          role: input.role,
          active: input.active,
          permissionOverrides: nextOverrides,
        };
        db.users[idx] = updated;
        syncActiveAuthSession(db);

        const changes: string[] = [
          `usuario: ${updated.correo}`,
          `rol: ${updated.role}`,
          `estado: ${updated.active ? 'Activo' : 'Inactivo'}`,
        ];
        if (nextOverrides.grant.length > 0) {
          changes.push(`concedidos: ${nextOverrides.grant.join(', ')}`);
        }
        if (nextOverrides.revoke.length > 0) {
          changes.push(`revocados: ${nextOverrides.revoke.join(', ')}`);
        }

        appendAudit(db, {
          actorNombre: actor.nombre,
          actorRol: actor.role,
          accion: 'editar',
          entidad: 'usuario_permisos',
          entidadId: updated.id,
          detalle: `Acceso de "${updated.nombre}" actualizado (${changes.join(' · ')}).`,
        });
        writeDb(db);
        return toManagedUser(updated);
      },
    },

    solicitudes: {
      async createPublic(input: SolicitudCreateInput): Promise<SolicitudCreatedResult> {
        const db = await ensureDb();
        const codigo = generateSolicitudCode();
        const pinPlano = generateSecurePin();
        const pinHash = await sha256Hex(`${codigo}:${pinPlano}`);
        const now = new Date().toISOString().slice(0, 10);

        const solicitud: StoredSolicitud = {
          id: generateId('sol'),
          codigo,
          pinHash,
          pinAttempts: 0,
          pinLockedUntil: null,
          tipo: input.tipo,
          pasoActual: 1,
          estado: 'en_curso',
          motivoCancelacion: null,
          canceladaAt: null,
          fechaLimite: null,
          centroCosto: input.centroCosto,
          solicitante: input.solicitante,
          items: input.items.map((it) => ({
            ...it,
            id: generateId('sitem'),
          })),
          historial: [
            {
              paso: 1,
              etiqueta: 'Solicitud recibida',
              nota: 'Radicada en el Portal Público',
              actorNombre: input.solicitante.nombre,
              fechaISO: now,
            },
          ],
          createdAt: now,
        };

        db.solicitudes.unshift(solicitud);
        appendAudit(db, {
          actorNombre: input.solicitante.nombre,
          actorRol: 'solicitante',
          accion: 'crear',
          entidad: 'solicitud',
          entidadId: solicitud.codigo,
          detalle: `Nueva solicitud (${input.items.length} ítem(s)).`,
        });
        writeDb(db);
        return { solicitud, pinPlano };
      },

      async trackPublic(codigo: string, pin: string): Promise<PublicTrackDTO> {
        const db = await ensureDb();
        const codeNorm = codigo.trim().toUpperCase();
        const idx = db.solicitudes.findIndex((s) => s.codigo === codeNorm);
        if (idx < 0) {
          throw new Error('Solicitud no encontrada o PIN inválido.');
        }

        const sol = db.solicitudes[idx];
        if (!sol) {
          throw new Error('Solicitud no encontrada o PIN inválido.');
        }

        if (sol.pinLockedUntil && new Date(sol.pinLockedUntil).getTime() > Date.now()) {
          throw new Error('Demasiados intentos fallidos. Intenta nuevamente en 15 minutos.');
        }

        const candidateHash = await sha256Hex(`${codeNorm}:${pin.trim()}`);
        if (candidateHash !== sol.pinHash) {
          const nextAttempts = sol.pinAttempts + 1;
          const lockedUntil =
            nextAttempts >= 5 ? new Date(Date.now() + 15 * 60_000).toISOString() : null;
          db.solicitudes[idx] = {
            ...sol,
            pinAttempts: nextAttempts,
            pinLockedUntil: lockedUntil,
          };
          writeDb(db);
          throw new Error('Solicitud no encontrada o PIN inválido.');
        }

        if (sol.pinAttempts > 0 || sol.pinLockedUntil) {
          db.solicitudes[idx] = { ...sol, pinAttempts: 0, pinLockedUntil: null };
          writeDb(db);
        }

        // Proyección reducida estricta SIN PII (sin cédula, teléfono, correo ni pinHash)
        // y mapeo de los 16 estados internos hacia las 9 etapas visibles para el solicitante
        const primerNombre = sol.solicitante.nombre.trim().split(/\s+/)[0] ?? 'Solicitante';
        const publicStage = mapInternalStepToPublicStage(sol.pasoActual);
        return {
          codigo: sol.codigo,
          tipo: sol.tipo,
          estado: sol.estado,
          etapaPublica: publicStage.id,
          etapaPublicaLabel: publicStage.label,
          motivoCancelacion: sol.motivoCancelacion,
          createdAt: sol.createdAt,
          solicitantePrimerNombre: primerNombre,
          area: sol.solicitante.area,
          items: sol.items.map((it) => ({
            descripcion: it.descripcion,
            cantidad: it.cantidad,
            motivo: it.motivo,
          })),
        };
      },

      async cancelPublic(codigo: string, pin: string, motivo: string): Promise<void> {
        const db = await ensureDb();
        const codeNorm = codigo.trim().toUpperCase();
        const idx = db.solicitudes.findIndex((s) => s.codigo === codeNorm);
        if (idx < 0) {
          throw new Error('Solicitud no encontrada o PIN inválido.');
        }
        const sol = db.solicitudes[idx];
        if (!sol) throw new Error('Solicitud no encontrada.');
        const candidateHash = await sha256Hex(`${codeNorm}:${pin.trim()}`);
        if (candidateHash !== sol.pinHash) {
          throw new Error('PIN inválido para cancelar esta solicitud.');
        }
        if (sol.estado !== 'en_curso') {
          throw new Error('Solo se pueden cancelar solicitudes activas.');
        }
        const now = new Date().toISOString().slice(0, 10);
        db.solicitudes[idx] = {
          ...sol,
          estado: 'cancelada',
          motivoCancelacion: motivo.trim(),
          canceladaAt: now,
          historial: [
            ...sol.historial,
            {
              paso: sol.pasoActual,
              etiqueta: 'Solicitud cancelada por solicitante',
              nota: motivo.trim(),
              actorNombre: sol.solicitante.nombre,
              fechaISO: now,
            },
          ],
        };
        writeDb(db);
      },

      async listAll(): Promise<readonly Solicitud[]> {
        const db = await ensureDb();
        return db.solicitudes.map(({ pinHash: _ph, pinAttempts: _pa, pinLockedUntil: _pl, ...rest }) => rest);
      },

      async advanceStep(id: string, nota: string, actor: UserSession): Promise<Solicitud> {
        requirePermission(actor, 'solicitudes:advance');
        const db = await ensureDb();
        const idx = db.solicitudes.findIndex((s) => s.id === id);
        if (idx < 0) throw new Error('Solicitud no encontrada.');
        const sol = db.solicitudes[idx];
        if (!sol) throw new Error('Solicitud no encontrada.');
        if (sol.estado !== 'en_curso') {
          throw new Error('La solicitud no está activa.');
        }
        const nextStep = Math.min(SOLICITUD_STEPS.length, sol.pasoActual + 1);
        const stepInfo = SOLICITUD_STEPS.find((s) => s.id === nextStep);
        const isDone = nextStep >= SOLICITUD_STEPS.length;
        const updated: StoredSolicitud = {
          ...sol,
          pasoActual: nextStep,
          estado: isDone ? 'completada' : 'en_curso',
          historial: [
            ...sol.historial,
            {
              paso: nextStep,
              etiqueta: stepInfo?.label ?? `Paso ${nextStep}`,
              nota: nota.trim() || 'Avance registrado',
              actorNombre: actor.nombre,
              fechaISO: new Date().toISOString().slice(0, 10),
            },
          ],
        };
        db.solicitudes[idx] = updated;
        appendAudit(db, {
          actorNombre: actor.nombre,
          actorRol: actor.role,
          accion: 'avanzar_paso',
          entidad: 'solicitud',
          entidadId: sol.codigo,
          detalle: `Avance a paso ${nextStep}: ${stepInfo?.label ?? ''}`,
        });
        writeDb(db);
        return updated;
      },

      async stepBack(id: string, nota: string, actor: UserSession): Promise<Solicitud> {
        requirePermission(actor, 'solicitudes:advance');
        const db = await ensureDb();
        const idx = db.solicitudes.findIndex((s) => s.id === id);
        if (idx < 0) throw new Error('Solicitud no encontrada.');
        const sol = db.solicitudes[idx];
        if (!sol) throw new Error('Solicitud no encontrada.');
        if (sol.estado === 'cancelada' || sol.pasoActual <= 1) {
          throw new Error('No es posible retroceder esta solicitud.');
        }
        const prevStep = sol.pasoActual - 1;
        const stepInfo = SOLICITUD_STEPS.find((s) => s.id === prevStep);
        const updated: StoredSolicitud = {
          ...sol,
          pasoActual: prevStep,
          estado: 'en_curso',
          historial: [
            ...sol.historial,
            {
              paso: prevStep,
              etiqueta: `Retroceso a: ${stepInfo?.label ?? `Paso ${prevStep}`}`,
              nota: nota.trim() || 'Retroceso manual',
              actorNombre: actor.nombre,
              fechaISO: new Date().toISOString().slice(0, 10),
            },
          ],
        };
        db.solicitudes[idx] = updated;
        writeDb(db);
        return updated;
      },

      async cancelAdmin(id: string, motivo: string, actor: UserSession): Promise<Solicitud> {
        requirePermission(actor, 'solicitudes:cancel');
        const db = await ensureDb();
        const idx = db.solicitudes.findIndex((s) => s.id === id);
        if (idx < 0) throw new Error('Solicitud no encontrada.');
        const sol = db.solicitudes[idx];
        if (!sol) throw new Error('Solicitud no encontrada.');
        const now = new Date().toISOString().slice(0, 10);
        const updated: StoredSolicitud = {
          ...sol,
          estado: 'cancelada',
          motivoCancelacion: motivo.trim(),
          canceladaAt: now,
          historial: [
            ...sol.historial,
            {
              paso: sol.pasoActual,
              etiqueta: 'Cancelada por administración',
              nota: motivo.trim(),
              actorNombre: actor.nombre,
              fechaISO: now,
            },
          ],
        };
        db.solicitudes[idx] = updated;
        appendAudit(db, {
          actorNombre: actor.nombre,
          actorRol: actor.role,
          accion: 'cancelar',
          entidad: 'solicitud',
          entidadId: sol.codigo,
          detalle: motivo.trim(),
        });
        writeDb(db);
        return updated;
      },
    },

    ordenes: {
      async listAll(): Promise<readonly OrdenCompra[]> {
        const db = await ensureDb();
        return [...db.ordenes];
      },

      async listBySolicitud(solicitudId: string): Promise<readonly OrdenCompra[]> {
        const db = await ensureDb();
        return db.ordenes.filter((o) => o.solicitudId === solicitudId);
      },

      async save(input, actor: UserSession): Promise<OrdenCompra> {
        requirePermission(actor, 'oc:manage');
        const db = await ensureDb();
        const dup = db.ordenes.find(
          (o) => o.numeroOrden.toLowerCase() === input.numeroOrden.trim().toLowerCase() && o.id !== input.id
        );
        if (dup) {
          throw new Error(`El número de orden "${input.numeroOrden}" ya existe.`);
        }

        const sol = db.solicitudes.find((s) => s.id === input.solicitudId);
        const idx = input.id ? db.ordenes.findIndex((o) => o.id === input.id) : -1;
        if (idx >= 0) {
          const current = db.ordenes[idx];
          if (!current) throw new Error('Orden no encontrada.');
          const updated: OrdenCompra = {
            ...current,
            ...input,
            id: current.id,
          };
          db.ordenes[idx] = updated;
          appendAudit(db, {
            actorNombre: actor.nombre,
            actorRol: actor.role,
            accion: 'editar',
            entidad: 'orden_compra',
            entidadId: updated.numeroOrden,
            detalle: `OC actualizada (${updated.items.length} ítems).`,
          });
          writeDb(db);
          return updated;
        }

        const created: OrdenCompra = {
          ...input,
          id: generateId('oc'),
          pasoOc: OC_FIRST_STEP,
          pagos: [],
          historial: [
            {
              paso: OC_FIRST_STEP,
              etiqueta: getOCStepLabel(OC_FIRST_STEP),
              nota: 'Orden de compra creada',
              usuario: actor.nombre,
              fechaISO: new Date().toISOString().slice(0, 10),
            },
          ],
          createdAt: new Date().toISOString().slice(0, 10),
        };
        db.ordenes.unshift(created);
        await maybeCreateApprovalTask(db, created, sol);
        appendAudit(db, {
          actorNombre: actor.nombre,
          actorRol: actor.role,
          accion: 'crear',
          entidad: 'orden_compra',
          entidadId: created.numeroOrden,
          detalle: `OC creada para ${created.solicitudCodigo}.`,
        });
        writeDb(db);
        return created;
      },

      async advanceStep(ocId: string, nota: string, actor: UserSession): Promise<OrdenCompra> {
        requirePermission(actor, 'oc:manage');
        const db = await ensureDb();
        const idx = db.ordenes.findIndex((o) => o.id === ocId);
        if (idx < 0) throw new Error('Orden de compra no encontrada.');
        const oc = db.ordenes[idx];
        if (!oc) throw new Error('Orden de compra no encontrada.');
        if (oc.pasoOc > OC_LAST_STEP) {
          throw new Error('La orden de compra ya completó todos los pasos.');
        }

        const nextStep = oc.pasoOc + 1;
        const label = getOCStepLabel(nextStep);
        const updated: OrdenCompra = {
          ...oc,
          pasoOc: nextStep,
          historial: [
            ...oc.historial,
            {
              paso: nextStep,
              etiqueta: label,
              nota: nota.trim() || 'Avance de etapa',
              usuario: actor.nombre,
              fechaISO: new Date().toISOString().slice(0, 10),
            },
          ],
        };
        db.ordenes[idx] = updated;

        const solIdx = db.solicitudes.findIndex((s) => s.id === oc.solicitudId);
        const sol = solIdx >= 0 ? db.solicitudes[solIdx] : undefined;
        await maybeCreateApprovalTask(db, updated, sol);

        if (sol && nextStep > OC_LAST_STEP) {
          const solOCs = db.ordenes.filter((o) => o.solicitudId === sol.id);
          if (solOCs.every((o) => o.pasoOc > OC_LAST_STEP)) {
            db.solicitudes[solIdx] = {
              ...sol,
              pasoActual: SOLICITUD_STEPS.length,
              estado: 'completada',
            };
          }
        }

        appendAudit(db, {
          actorNombre: actor.nombre,
          actorRol: actor.role,
          accion: 'avanzar_oc',
          entidad: 'orden_compra',
          entidadId: updated.numeroOrden,
          detalle: `OC pasó a etapa ${nextStep}: ${label}`,
        });
        writeDb(db);
        return updated;
      },

      async stepBack(ocId: string, actor: UserSession): Promise<OrdenCompra> {
        requirePermission(actor, 'oc:manage');
        const db = await ensureDb();
        const idx = db.ordenes.findIndex((o) => o.id === ocId);
        if (idx < 0) throw new Error('Orden de compra no encontrada.');
        const oc = db.ordenes[idx];
        if (!oc) throw new Error('Orden de compra no encontrada.');
        if (oc.pasoOc <= OC_FIRST_STEP) {
          throw new Error('La OC ya está en el paso inicial.');
        }
        const prevStep = oc.pasoOc - 1;
        const updated: OrdenCompra = {
          ...oc,
          pasoOc: prevStep,
          historial: [
            ...oc.historial,
            {
              paso: prevStep,
              etiqueta: `Retroceso a ${getOCStepLabel(prevStep)}`,
              nota: 'Retroceso manual',
              usuario: actor.nombre,
              fechaISO: new Date().toISOString().slice(0, 10),
            },
          ],
        };
        db.ordenes[idx] = updated;
        writeDb(db);
        return updated;
      },

      async addPayment(ocId: string, pago: Omit<OCPago, 'id'>, actor: UserSession): Promise<OrdenCompra> {
        requirePermission(actor, 'oc:manage');
        const db = await ensureDb();
        const idx = db.ordenes.findIndex((o) => o.id === ocId);
        if (idx < 0) throw new Error('Orden de compra no encontrada.');
        const oc = db.ordenes[idx];
        if (!oc) throw new Error('Orden de compra no encontrada.');
        const newPago: OCPago = { ...pago, id: generateId('pag') };
        const updated: OrdenCompra = { ...oc, pagos: [...oc.pagos, newPago] };
        db.ordenes[idx] = updated;
        appendAudit(db, {
          actorNombre: actor.nombre,
          actorRol: actor.role,
          accion: 'registrar_pago',
          entidad: 'orden_compra',
          entidadId: oc.numeroOrden,
          detalle: `Abono registrado por ${pago.monto}`,
        });
        writeDb(db);
        return updated;
      },

      async togglePagadoCompleto(
        ocId: string,
        pagado: boolean,
        actor: UserSession
      ): Promise<OrdenCompra> {
        requirePermission(actor, 'oc:manage');
        const db = await ensureDb();
        const idx = db.ordenes.findIndex((o) => o.id === ocId);
        if (idx < 0) throw new Error('Orden de compra no encontrada.');
        const oc = db.ordenes[idx];
        if (!oc) throw new Error('Orden de compra no encontrada.');
        const updated: OrdenCompra = { ...oc, pagadoCompleto: pagado };
        db.ordenes[idx] = updated;
        writeDb(db);
        return updated;
      },
    },

    remisiones: {
      async listAll(): Promise<readonly Remision[]> {
        const db = await ensureDb();
        return [...db.remisiones];
      },

      async listBySolicitud(solicitudId: string): Promise<readonly Remision[]> {
        const db = await ensureDb();
        return db.remisiones.filter((r) => r.solicitudId === solicitudId);
      },

      async create(input, actor: UserSession): Promise<Remision> {
        requirePermission(actor, 'remisiones:manage');
        const db = await ensureDb();
        const existingSerials = new Set(
          db.remisiones.flatMap((r) => r.items.map((it) => it.serial.trim().toLowerCase()))
        );
        for (const it of input.items) {
          if (existingSerials.has(it.serial.trim().toLowerCase())) {
            throw new Error(`El serial "${it.serial}" ya fue recibido en otra remisión.`);
          }
        }
        const created: Remision = {
          ...input,
          id: generateId('rem'),
          createdAt: new Date().toISOString().slice(0, 10),
        };
        db.remisiones.unshift(created);
        appendAudit(db, {
          actorNombre: actor.nombre,
          actorRol: actor.role,
          accion: 'crear',
          entidad: 'remision',
          entidadId: created.numeroRemision,
          detalle: `Remisión registrada para OC ${created.numeroOrden}.`,
        });
        writeDb(db);
        return created;
      },

      async getBandejaPendientes(): Promise<readonly BandejaPendienteItem[]> {
        const db = await ensureDb();
        const out: BandejaPendienteItem[] = [];
        const todayMs = Date.now();

        for (const rem of db.remisiones) {
          const sol = db.solicitudes.find((s) => s.id === rem.solicitudId);
          for (const item of rem.items) {
            if (!item.recibido || item.registradoInventario) continue;
            const fechaMs = new Date(`${rem.fechaEntrega}T12:00:00`).getTime();
            const diasEnBodega = Number.isNaN(fechaMs)
              ? 0
              : Math.max(0, Math.floor((todayMs - fechaMs) / 86_400_000));
            const firstRecipient = sol?.items[0]?.receptores[0];
            out.push({
              remisionId: rem.id,
              remisionItemId: item.id,
              numeroRemision: rem.numeroRemision,
              fechaEntrega: rem.fechaEntrega,
              solicitudId: rem.solicitudId,
              solicitudCodigo: rem.solicitudCodigo,
              ocId: rem.ocId,
              numeroOrden: rem.numeroOrden,
              empresa: sol?.solicitante.empresa ?? 'Empresa Demo S.A.S.',
              sede: sol?.solicitante.sede ?? 'Sede Principal',
              centroCosto: sol?.centroCosto ?? 'CC-100 Tecnología e Infraestructura',
              descripcion: item.descripcion,
              serial: item.serial,
              destinatarioNombre: firstRecipient?.nombre ?? sol?.solicitante.nombre ?? 'Por asignar',
              diasEnBodega,
            });
          }
        }
        return out;
      },
    },

    activos: {
      async listAll(): Promise<readonly ActivoTIC[]> {
        const db = await ensureDb();
        return [...db.activos];
      },

      async register(input, actor: UserSession): Promise<ActivoTIC> {
        requirePermission(actor, 'inventario:create');
        const db = await ensureDb();

        const codeNorm = input.codigoInventario.trim().toLowerCase();
        const serialNorm = input.serial.trim().toLowerCase();
        const placaNorm = input.placaActivoFijo.trim().toLowerCase();

        if (db.activos.some((a) => a.codigoInventario.trim().toLowerCase() === codeNorm)) {
          throw new Error(`El código de inventario "${input.codigoInventario}" ya está en uso.`);
        }
        if (db.activos.some((a) => a.serial.trim().toLowerCase() === serialNorm)) {
          throw new Error(`El serial "${input.serial}" ya está registrado en el inventario.`);
        }
        if (
          placaNorm &&
          db.activos.some((a) => a.placaActivoFijo.trim().toLowerCase() === placaNorm)
        ) {
          throw new Error(`La placa de activo fijo "${input.placaActivoFijo}" ya existe.`);
        }

        const created: ActivoTIC = {
          ...input,
          id: generateId('act'),
          historialAsignaciones:
            input.estadoCicloVida === 'asignado'
              ? [
                  {
                    usuarioNombre: input.responsableNombre,
                    usuarioCedula: input.responsableCedula,
                    usuarioCargo: input.responsableCargo,
                    usuarioArea: input.responsableArea,
                    fechaInicio: input.fechaAdquisicion,
                    fechaFin: null,
                    actaEstado: 'generada',
                  },
                ]
              : [],
          createdAt: new Date().toISOString().slice(0, 10),
        };

        db.activos.unshift(created);

        // Marcar el ítem de remisión como registrado en inventario
        if (input.remisionItemId) {
          db.remisiones = db.remisiones.map((rem) => ({
            ...rem,
            items: rem.items.map((it) =>
              it.id === input.remisionItemId ? { ...it, registradoInventario: true } : it
            ),
          }));
        }

        // Incrementar consecutivo en la empresa correspondiente
        const empIdx = db.empresas.findIndex((e) => e.nombre === input.empresa);
        if (empIdx >= 0) {
          const emp = db.empresas[empIdx];
          if (emp) {
            db.empresas[empIdx] = { ...emp, consecutivoActual: emp.consecutivoActual + 1 };
          }
        }

        appendAudit(db, {
          actorNombre: actor.nombre,
          actorRol: actor.role,
          accion: 'registrar_activo',
          entidad: 'activo',
          entidadId: created.codigoInventario,
          detalle: `${created.tipoEquipo} (${created.serial}) registrado en estado ${created.estadoCicloVida}.`,
        });
        writeDb(db);
        return created;
      },

      async updateCritical(activoId, patch, actor: UserSession): Promise<ActivoTIC> {
        requirePermission(actor, 'inventario:edit_critical');
        const db = await ensureDb();
        const idx = db.activos.findIndex((a) => a.id === activoId);
        if (idx < 0) throw new Error('Activo no encontrado.');
        const current = db.activos[idx];
        if (!current) throw new Error('Activo no encontrado.');

        let nextHistorial = [...current.historialAsignaciones];
        const changedOwner =
          patch.responsableNombre && patch.responsableNombre !== current.responsableNombre;
        if (changedOwner) {
          const today = new Date().toISOString().slice(0, 10);
          nextHistorial = nextHistorial.map((h) =>
            h.fechaFin === null ? { ...h, fechaFin: today } : h
          );
          nextHistorial.push({
            usuarioNombre: patch.responsableNombre ?? current.responsableNombre,
            usuarioCedula: patch.responsableCedula ?? current.responsableCedula,
            usuarioCargo: patch.responsableCargo ?? current.responsableCargo,
            usuarioArea: patch.responsableArea ?? current.responsableArea,
            fechaInicio: today,
            fechaFin: null,
            actaEstado: 'sin_acta',
          });
        }

        const updated: ActivoTIC = {
          ...current,
          ...patch,
          historialAsignaciones: nextHistorial,
        };
        db.activos[idx] = updated;
        appendAudit(db, {
          actorNombre: actor.nombre,
          actorRol: actor.role,
          accion: changedOwner ? 'reasignar_activo' : 'editar_activo',
          entidad: 'activo',
          entidadId: updated.codigoInventario,
          detalle: changedOwner
            ? `Reasignado a ${updated.responsableNombre}.`
            : 'Actualización de campos críticos del activo.',
        });
        writeDb(db);
        return updated;
      },

      async changeLifecycleState(
        activoId: string,
        nextState: AssetLifecycleState,
        motivo: string,
        actor: UserSession
      ): Promise<ActivoTIC> {
        if (nextState === 'dado_de_baja') {
          requirePermission(actor, 'inventario:baja');
        } else {
          requirePermission(actor, 'inventario:edit_critical');
        }
        const db = await ensureDb();
        const idx = db.activos.findIndex((a) => a.id === activoId);
        if (idx < 0) throw new Error('Activo no encontrado.');
        const current = db.activos[idx];
        if (!current) throw new Error('Activo no encontrado.');

        if (!canTransitionAssetState(current.estadoCicloVida, nextState)) {
          throw new Error(
            `Transición de estado inválida: ${current.estadoCicloVida} → ${nextState}.`
          );
        }

        const updated: ActivoTIC = {
          ...current,
          estadoCicloVida: nextState,
          observaciones: motivo
            ? `${current.observaciones ? `${current.observaciones} | ` : ''}[${nextState}] ${motivo}`
            : current.observaciones,
        };
        db.activos[idx] = updated;
        appendAudit(db, {
          actorNombre: actor.nombre,
          actorRol: actor.role,
          accion: nextState === 'dado_de_baja' ? 'baja_activo' : 'cambio_estado',
          entidad: 'activo',
          entidadId: updated.codigoInventario,
          detalle: `${current.estadoCicloVida} → ${nextState}: ${motivo || 'Sin motivo'}`,
        });
        writeDb(db);
        return updated;
      },

      async listMantenimientos(): Promise<readonly MantenimientoRegistro[]> {
        const db = await ensureDb();
        return [...db.mantenimientos];
      },

      async addMantenimiento(input, actor: UserSession): Promise<MantenimientoRegistro> {
        requirePermission(actor, 'mantenimiento:manage');
        const db = await ensureDb();
        const created: MantenimientoRegistro = { ...input, id: generateId('mto') };
        db.mantenimientos.unshift(created);
        appendAudit(db, {
          actorNombre: actor.nombre,
          actorRol: actor.role,
          accion: 'registrar_mantenimiento',
          entidad: 'mantenimiento',
          entidadId: input.activoId,
          detalle: `${input.tipo} (${input.estado}): ${input.descripcion}`,
        });
        writeDb(db);
        return created;
      },

      async closeMantenimiento(
        mantenimientoId: string,
        solucion: string,
        costo: number,
        fechaCierre: string,
        actor: UserSession
      ): Promise<MantenimientoRegistro> {
        requirePermission(actor, 'mantenimiento:manage');
        const db = await ensureDb();
        const idx = db.mantenimientos.findIndex((m) => m.id === mantenimientoId);
        if (idx < 0) throw new Error('Mantenimiento no encontrado.');
        const current = db.mantenimientos[idx];
        if (!current) throw new Error('Mantenimiento no encontrado.');
        const updated: MantenimientoRegistro = {
          ...current,
          estado: 'cerrada',
          solucion: solucion.trim(),
          costo,
          fechaCierre,
        };
        db.mantenimientos[idx] = updated;
        appendAudit(db, {
          actorNombre: actor.nombre,
          actorRol: actor.role,
          accion: 'cerrar_mantenimiento',
          entidad: 'mantenimiento',
          entidadId: current.activoId,
          detalle: `Reparación cerrada: ${solucion.trim()}`,
        });
        writeDb(db);
        return updated;
      },
    },

    approvals: {
      async listAll(): Promise<readonly ApprovalTask[]> {
        const db = await ensureDb();
        return db.approvals.map(({ tokenHash: _th, ...rest }) => rest);
      },

      async decide(
        taskId: string,
        action: ApprovalAction,
        comentario: string,
        actor: UserSession
      ): Promise<ApprovalTask> {
        requirePermission(actor, 'aprobaciones:decide');
        const db = await ensureDb();
        const idx = db.approvals.findIndex((t) => t.id === taskId);
        if (idx < 0) throw new Error('Solicitud de aprobación no encontrada.');
        const task = db.approvals[idx];
        if (!task) throw new Error('Solicitud de aprobación no encontrada.');
        if (task.estado !== 'pendiente') {
          throw new Error('Esta aprobación ya fue procesada previamente.');
        }

        const nowIso = new Date().toISOString();
        const updatedTask: StoredApprovalTask = {
          ...task,
          estado: action,
          comentario: comentario.trim(),
          decidedAt: nowIso,
        };
        db.approvals[idx] = updatedTask;

        const ocIdx = db.ordenes.findIndex((o) => o.id === task.ocId);
        if (ocIdx >= 0) {
          const oc = db.ordenes[ocIdx];
          if (oc) {
            const nextStep =
              action === 'aprobado'
                ? oc.pasoOc + 1
                : action === 'rechazado'
                  ? Math.max(OC_FIRST_STEP, oc.pasoOc - 1)
                  : oc.pasoOc;
            const updatedOc: OrdenCompra = {
              ...oc,
              pasoOc: nextStep,
              historial: [
                ...oc.historial,
                {
                  paso: nextStep,
                  etiqueta: `${task.pasoEtiqueta} — ${action.toUpperCase()}`,
                  nota: comentario.trim() || `Decisión registrada por ${actor.nombre}`,
                  usuario: actor.nombre,
                  fechaISO: nowIso.slice(0, 10),
                },
              ],
            };
            db.ordenes[ocIdx] = updatedOc;
            if (action === 'aprobado') {
              const sol = db.solicitudes.find((s) => s.id === oc.solicitudId);
              await maybeCreateApprovalTask(db, updatedOc, sol);
            }
          }
        }

        appendAudit(db, {
          actorNombre: actor.nombre,
          actorRol: actor.role,
          accion: `aprobacion_${action}`,
          entidad: 'orden_compra',
          entidadId: task.numeroOrden,
          detalle: `${task.pasoEtiqueta}: ${action}. ${comentario.trim()}`,
        });
        writeDb(db);
        return {
          id: updatedTask.id,
          ocId: updatedTask.ocId,
          numeroOrden: updatedTask.numeroOrden,
          solicitudCodigo: updatedTask.solicitudCodigo,
          empresa: updatedTask.empresa,
          proveedor: updatedTask.proveedor,
          totalOC: updatedTask.totalOC,
          pasoObjetivo: updatedTask.pasoObjetivo,
          pasoEtiqueta: updatedTask.pasoEtiqueta,
          aprobadorCorreo: updatedTask.aprobadorCorreo,
          estado: updatedTask.estado,
          comentario: updatedTask.comentario,
          expiresAt: updatedTask.expiresAt,
          decidedAt: updatedTask.decidedAt,
          createdAt: updatedTask.createdAt,
        };
      },
    },

    audit: {
      async listAll(): Promise<readonly AuditEntry[]> {
        const db = await ensureDb();
        return [...db.auditoria];
      },

      async log(entry): Promise<void> {
        const db = await ensureDb();
        appendAudit(db, entry);
        writeDb(db);
      },
    },
  };
}
