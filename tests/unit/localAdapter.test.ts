import { beforeEach, describe, expect, it } from 'vitest';
import { AuthorizationError } from '../../src/application/guards/authGuard';
import {
  createLocalContainer,
  type StorageLike,
} from '../../src/infrastructure/adapters/local/localStore';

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

describe('localStore container integration', () => {
  let persistent: StorageLike;
  let sessionMem: StorageLike;

  beforeEach(() => {
    persistent = createMemoryStorage();
    sessionMem = createMemoryStorage();
  });

  it('autentica con contraseña hasheada y bloquea credenciales inválidas', async () => {
    const container = createLocalContainer('test_auth', persistent, sessionMem);
    await expect(container.auth.signIn('admin.demo@ejemplo.local', 'clave-incorrecta')).rejects.toThrow();

    const session = await container.auth.signIn('admin.demo@ejemplo.local', 'DemoAdmin#2026');
    expect(session.role).toBe('admin');
    expect('passwordHash' in session).toBe(false);
  });

  it('devuelve proyección pública SIN PII y bloquea tras 5 intentos fallidos de PIN', async () => {
    const container = createLocalContainer('test_track', persistent, sessionMem);
    const created = await container.solicitudes.createPublic({
      tipo: 'producto',
      centroCosto: 'CC-100',
      solicitante: {
        nombre: 'Elena Torres',
        cargo: 'Diseñadora',
        cedula: '9988776655',
        telefono: '3112223344',
        correo: 'elena@demo.example',
        empresa: 'Empresa Demo S.A.S.',
        area: 'Producto',
        sede: 'Sede Norte',
      },
      items: [
        {
          descripcion: 'Computador Portátil',
          cantidad: 1,
          motivo: 'Cargo nuevo',
          motivoDetalle: '',
          observaciones: '',
          receptores: [
            {
              unidadIndex: 0,
              mismoSolicitante: true,
              nombre: 'Elena Torres',
              cargo: 'Diseñadora',
              cedula: '9988776655',
              telefono: '3112223344',
              correo: 'elena@demo.example',
              empresa: 'Empresa Demo S.A.S.',
              area: 'Producto',
              sede: 'Sede Norte',
            },
          ],
        },
      ],
    });

    const dto = await container.solicitudes.trackPublic(
      created.solicitud.codigo,
      created.pinPlano
    );
    expect(dto.codigo).toBe(created.solicitud.codigo);
    expect(dto.solicitantePrimerNombre).toBe('Elena');
    expect(dto.etapaPublica).toBe(1);
    expect(dto.etapaPublicaLabel).toBe('Solicitud recibida');
    // Verificación estricta de ausencia de PII y de estados técnicos internos
    const dtoRecord = dto as unknown as Record<string, unknown>;
    expect(dtoRecord.cedula).toBeUndefined();
    expect(dtoRecord.telefono).toBeUndefined();
    expect(dtoRecord.correo).toBeUndefined();
    expect(dtoRecord.pinHash).toBeUndefined();
    expect(dtoRecord.pasoActual).toBeUndefined();

    // Avanzar los 16 estados internos desde el rol compras y comprobar transición secuencial 1..9
    const compras = await container.auth.signIn('compras.demo@ejemplo.local', 'DemoCompras#2026');
    const seenStages: number[] = [dto.etapaPublica];
    for (let i = 1; i < 16; i++) {
      await container.solicitudes.advanceStep(created.solicitud.id, `Paso ${i + 1}`, compras);
      const nextDto = await container.solicitudes.trackPublic(
        created.solicitud.codigo,
        created.pinPlano
      );
      if (seenStages[seenStages.length - 1] !== nextDto.etapaPublica) {
        seenStages.push(nextDto.etapaPublica);
      }
    }
    expect(seenStages).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);

    for (let i = 0; i < 5; i++) {
      await expect(
        container.solicitudes.trackPublic(created.solicitud.codigo, '0000')
      ).rejects.toThrow();
    }
    await expect(
      container.solicitudes.trackPublic(created.solicitud.codigo, created.pinPlano)
    ).rejects.toThrow(/15 minutos/i);
  });

  it('permite avanzar una OC más allá del paso 16 hasta completar el paso 21', async () => {
    const container = createLocalContainer('test_oc_steps', persistent, sessionMem);
    const compras = await container.auth.signIn('compras.demo@ejemplo.local', 'DemoCompras#2026');
    const [oc] = await container.ordenes.listAll();
    expect(oc).toBeDefined();

    let current = oc!;
    while (current.pasoOc <= 21) {
      current = await container.ordenes.advanceStep(current.id, 'Avance test', compras);
    }
    expect(current.pasoOc).toBe(22);
  });

  it('aplica RBAC en operaciones de escritura y valida serial único al registrar activo', async () => {
    const container = createLocalContainer('test_rbac_inv', persistent, sessionMem);
    const consulta = await container.auth.signIn('consulta.demo@ejemplo.local', 'DemoConsulta#2026');
    const [sol] = await container.solicitudes.listAll();

    await expect(
      container.solicitudes.advanceStep(sol!.id, 'Intento no autorizado', consulta)
    ).rejects.toThrow(AuthorizationError);

    const soporte = await container.auth.signIn('soporte.demo@ejemplo.local', 'DemoSoporte#2026');
    const bandeja = await container.remisiones.getBandejaPendientes();
    expect(bandeja.length).toBeGreaterThan(0);

    const pending = bandeja[0]!;
    const registered = await container.activos.register(
      {
        codigoInventario: 'EDM-000-500',
        placaActivoFijo: 'AF-500',
        serial: pending.serial,
        tipoRegistro: 'principal',
        activoPadreId: null,
        tipoEquipo: pending.descripcion,
        marcaModelo: 'MarcaDemo 14',
        estadoCicloVida: 'asignado',
        condicionFisica: 'nuevo',
        empresa: pending.empresa,
        sede: pending.sede,
        centroCosto: pending.centroCosto,
        solicitudId: pending.solicitudId,
        ocId: pending.ocId,
        remisionItemId: pending.remisionItemId,
        numeroFactura: 'FE-500',
        fechaAdquisicion: pending.fechaEntrega,
        costoAdquisicion: 3_800_000,
        valorResidual: 380_000,
        vidaUtilMeses: 36,
        garantiaMeses: 24,
        responsableNombre: pending.destinatarioNombre,
        responsableCedula: '1020304050',
        responsableCargo: 'Coordinadora',
        responsableArea: 'Operaciones',
        procesador: 'Core i5',
        ram: '16 GB',
        disco: '512 GB',
        hostname: 'EDM-NB-500',
        macWifi: 'AA:BB:CC:DD:EE:01',
        macEth: 'NO APLICA',
        ipWifi: 'DHCP',
        ipEth: 'NO APLICA',
        sistemaOperativo: 'Windows 11 Pro',
        softwareInstalado: ['Antivirus EDR'],
        licenciaTipo: 'OEM',
        observaciones: 'Alta desde bandeja',
      },
      soporte
    );
    expect(registered.codigoInventario).toBe('EDM-000-500');

    const bandejaDespues = await container.remisiones.getBandejaPendientes();
    expect(bandejaDespues.some((b) => b.remisionItemId === pending.remisionItemId)).toBe(false);

    // Soporte no puede editar campos críticos después del alta
    await expect(
      container.activos.updateCritical(registered.id, { responsableNombre: 'Otro' }, soporte)
    ).rejects.toThrow(AuthorizationError);
  });
});
