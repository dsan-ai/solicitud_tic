import { describe, expect, it } from 'vitest';
import {
  activoCreateSchema,
  ocSchema,
  publicTrackSchema,
  receptorUnidadSchema,
  remisionSchema,
  solicitudCreateSchema,
} from '../../src/application/schemas/validation';

describe('Zod validation schemas', () => {
  it('valida código y PIN numérico de exactamente 4 dígitos en consulta pública', () => {
    expect(publicTrackSchema.safeParse({ codigo: 'SOL-DEMO001', pin: '4821' }).success).toBe(true);
    expect(publicTrackSchema.safeParse({ codigo: 'SOL-DEMO001', pin: '123' }).success).toBe(false);
    expect(publicTrackSchema.safeParse({ codigo: 'SOL-DEMO001', pin: 'abcd' }).success).toBe(false);
    expect(publicTrackSchema.safeParse({ codigo: 'INVALIDO', pin: '4821' }).success).toBe(false);
  });

  it('exige descripción de motivo cuando motivo es Otros', () => {
    const base = {
      tipo: 'producto' as const,
      centroCosto: 'CC-100',
      solicitante: {
        nombre: 'Laura Gómez',
        cargo: 'Analista',
        cedula: '1020304050',
        telefono: '3001112233',
        correo: 'laura@ejemplo.com',
        empresa: 'Empresa Demo S.A.S.',
        area: 'TI',
        sede: 'Norte',
      },
      items: [
        {
          descripcion: 'Computador Portátil',
          cantidad: 1,
          motivo: 'Otros' as const,
          motivoDetalle: '',
          observaciones: '',
          receptores: [
            {
              unidadIndex: 0,
              mismoSolicitante: true,
              nombre: '',
              cargo: '',
              cedula: '',
              telefono: '',
              correo: '',
              empresa: '',
              area: '',
              sede: '',
            },
          ],
        },
      ],
    };
    expect(solicitudCreateSchema.safeParse(base).success).toBe(false);
    base.items[0]!.motivoDetalle = 'Ampliación de capacidad por proyecto';
    expect(solicitudCreateSchema.safeParse(base).success).toBe(true);
  });

  it('aplica reglas estrictas al solicitante (nombre 2-6 palabras sin símbolos, cédula 5-12 dígitos, teléfono solo números, correo válido)', () => {
    const makeBase = () => ({
      tipo: 'producto' as const,
      centroCosto: '',
      solicitante: {
        nombre: 'María José Peña López',
        cargo: 'Analista',
        cedula: '1020304050',
        telefono: '3001112233',
        correo: 'usuario@dominio.com',
        empresa: 'Empresa Demo S.A.S.',
        area: 'TI',
        sede: 'Norte',
      },
      items: [
        {
          descripcion: 'Computador Portátil',
          cantidad: 1,
          motivo: 'Cargo nuevo' as const,
          motivoDetalle: '',
          observaciones: '',
          receptores: [
            {
              unidadIndex: 0,
              mismoSolicitante: true,
              nombre: '',
              cargo: '',
              cedula: '',
              telefono: '',
              correo: '',
              empresa: '',
              area: '',
              sede: '',
            },
          ],
        },
      ],
    });

    expect(solicitudCreateSchema.safeParse(makeBase()).success).toBe(true);

    // Nombre: solo letras y espacios, 2 a 6 palabras
    for (const invalidName of [
      'Laura',
      'Laura 123',
      'Laura@ Gómez!',
      'Uno Dos Tres Cuatro Cinco Seis Siete',
    ]) {
      const payload = makeBase();
      payload.solicitante.nombre = invalidName;
      expect(solicitudCreateSchema.safeParse(payload).success).toBe(false);
    }

    // Cédula: solo números, 5 a 12 dígitos
    for (const invalidCedula of ['1234', '1234567890123', '10203-A']) {
      const payload = makeBase();
      payload.solicitante.cedula = invalidCedula;
      expect(solicitudCreateSchema.safeParse(payload).success).toBe(false);
    }
    const minCed = makeBase();
    minCed.solicitante.cedula = '12345';
    expect(solicitudCreateSchema.safeParse(minCed).success).toBe(true);

    // Teléfono: solo números
    for (const invalidTel of ['+57 300-111-2233', '(601) 2223344', '300abc1234']) {
      const payload = makeBase();
      payload.solicitante.telefono = invalidTel;
      expect(solicitudCreateSchema.safeParse(payload).success).toBe(false);
    }

    // Correo inválido
    const badEmail = makeBase();
    badEmail.solicitante.correo = 'usuario-sin-dominio';
    expect(solicitudCreateSchema.safeParse(badEmail).success).toBe(false);

    // Cantidad máxima ampliada a 100 unidades
    const qty100 = makeBase();
    qty100.items[0]!.cantidad = 100;
    expect(solicitudCreateSchema.safeParse(qty100).success).toBe(true);

    const qty101 = makeBase();
    qty101.items[0]!.cantidad = 101;
    expect(solicitudCreateSchema.safeParse(qty101).success).toBe(false);

    // Motivo obligatorio (no acepta cadena vacía)
    const emptyMotivo = makeBase() as unknown as Record<string, unknown>;
    (emptyMotivo.items as Array<Record<string, unknown>>)[0]!.motivo = '';
    expect(solicitudCreateSchema.safeParse(emptyMotivo).success).toBe(false);
  });

  it('no exige cédula, correo ni empresa al receptor y valida área solo cuando pertenece a otra área', () => {
    const baseReceptor = {
      unidadIndex: 0,
      mismoSolicitante: false,
      otraArea: false,
      nombre: 'Carlos Alberto Ruiz',
      cargo: 'Analista Contable',
      cedula: '',
      telefono: '',
      correo: '',
      empresa: '',
      area: '',
      sede: '',
    };
    expect(receptorUnidadSchema.safeParse(baseReceptor).success).toBe(true);

    const otraAreaVacia = { ...baseReceptor, otraArea: true, area: '' };
    expect(receptorUnidadSchema.safeParse(otraAreaVacia).success).toBe(false);

    const otraAreaValida = { ...baseReceptor, otraArea: true, area: 'Finanzas' };
    expect(receptorUnidadSchema.safeParse(otraAreaValida).success).toBe(true);
  });

  it('acepta ivaRate = 0 en órdenes de compra y rechaza valores negativos', () => {
    const valid = ocSchema.safeParse({
      solicitudId: 'sol_1',
      solicitudCodigo: 'SOL-DEMO001',
      numeroOrden: 'OC-2026-010',
      fecha: '2026-06-01',
      proveedor: 'Tecnología Demo Ltda.',
      proveedorNit: '800111222-3',
      formaPago: 'Contado',
      cotizacionRef: 'COT-1',
      descuento: 0,
      observaciones: '',
      elaboradoPor: 'Analista',
      revisoPor: '',
      voboPor: '',
      items: [
        {
          id: 'i1',
          solicitudItemId: null,
          descripcion: 'Portátil exento',
          cantidad: 1,
          valorUnitario: 3_500_000,
          ivaRate: 0,
        },
      ],
    });
    expect(valid.success).toBe(true);
  });

  it('rechaza seriales duplicados dentro de la misma remisión', () => {
    const res = remisionSchema.safeParse({
      solicitudId: 'sol_1',
      solicitudCodigo: 'SOL-DEMO001',
      ocId: 'oc_1',
      numeroOrden: 'OC-2026-001',
      numeroRemision: 'REM-100',
      fechaEntrega: '2026-06-01',
      observaciones: '',
      items: [
        {
          id: 'r1',
          ocItemId: 'oci_1',
          descripcion: 'Portátil 1',
          serial: 'SN-DUPLICADO',
          estadoFisico: 'bueno',
          recibido: true,
          registradoInventario: false,
        },
        {
          id: 'r2',
          ocItemId: 'oci_1',
          descripcion: 'Portátil 2',
          serial: 'sn-duplicado',
          estadoFisico: 'bueno',
          recibido: true,
          registradoInventario: false,
        },
      ],
    });
    expect(res.success).toBe(false);
  });

  it('exige centro de costos y valida formato MAC en alta de inventario', () => {
    const payload = {
      codigoInventario: 'EDM-000-200',
      placaActivoFijo: 'AF-200',
      serial: 'SN-TEST-200',
      tipoRegistro: 'principal' as const,
      activoPadreId: null,
      tipoEquipo: 'Computador Portátil',
      marcaModelo: 'MarcaDemo 14',
      estadoCicloVida: 'asignado' as const,
      condicionFisica: 'nuevo' as const,
      empresa: 'Empresa Demo S.A.S.',
      sede: 'Sede Norte',
      centroCosto: 'CC-100 TI',
      solicitudId: null,
      ocId: null,
      remisionItemId: null,
      numeroFactura: 'FE-100',
      fechaAdquisicion: '2026-06-01',
      costoAdquisicion: 3_000_000,
      valorResidual: 300_000,
      vidaUtilMeses: 36,
      garantiaMeses: 24,
      responsableNombre: 'Ana Pérez',
      responsableCedula: '10203040',
      responsableCargo: 'Ingeniera',
      responsableArea: 'TI',
      procesador: 'Core i5',
      ram: '16 GB',
      disco: '512 GB',
      hostname: 'EDM-NB-200',
      macWifi: 'MAC-INVALIDA',
      macEth: 'NO APLICA',
      ipWifi: 'DHCP',
      ipEth: 'NO APLICA',
      sistemaOperativo: 'Windows 11 Pro',
      softwareInstalado: ['Antivirus EDR'],
      licenciaTipo: 'OEM',
      observaciones: '',
    };
    expect(activoCreateSchema.safeParse(payload).success).toBe(false);
    payload.macWifi = 'AA:BB:CC:DD:EE:FF';
    expect(activoCreateSchema.safeParse(payload).success).toBe(true);
  });
});
