import { z } from 'zod';

const LETTERS_AND_SPACES_REGEX = /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ\s]+$/;

export function sanitizeOnlyLettersAndSpaces(value: string): string {
  return value.replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ\s]/g, '');
}

export function sanitizeOnlyDigits(value: string): string {
  return value.replace(/\D/g, '');
}

export function countWords(value: string): number {
  return value.trim().split(/\s+/).filter(Boolean).length;
}

export const personaContactoSchema = z.object({
  nombre: z
    .string()
    .trim()
    .min(1, 'Ingresa el nombre completo.')
    .max(120, 'El nombre completo es demasiado largo.')
    .regex(
      LETTERS_AND_SPACES_REGEX,
      'El nombre completo solo debe contener letras y espacios.'
    )
    .refine((val) => {
      const words = countWords(val);
      return words >= 2 && words <= 6;
    }, 'El nombre completo debe contener entre 2 y 6 palabras (ej. nombre y apellido).'),
  cargo: z.string().trim().min(2, 'Ingresa el cargo.').max(100),
  cedula: z
    .string()
    .trim()
    .regex(/^\d{5,12}$/, 'La cédula debe contener solo números (entre 5 y 12 dígitos).'),
  telefono: z
    .string()
    .trim()
    .regex(/^\d{7,15}$/, 'El teléfono debe contener únicamente números (entre 7 y 15 dígitos).'),
  correo: z
    .string()
    .trim()
    .email('Ingresa un correo electrónico válido (ej. usuario@dominio.com).')
    .max(160),
  empresa: z.string().trim().min(1, 'Selecciona una empresa.'),
  area: z.string().trim().min(2, 'Ingresa el área solicitante.').max(100),
  sede: z.string().trim().max(100),
});

export const receptorUnidadSchema = z
  .object({
    unidadIndex: z.number().int().min(0),
    mismoSolicitante: z.boolean(),
    otraArea: z.boolean().optional(),
    nombre: z.string().trim().max(120),
    cargo: z.string().trim().max(100),
    cedula: z.string().trim().max(15),
    telefono: z.string().trim().max(18),
    correo: z.string().trim().max(160),
    empresa: z.string().trim().max(120),
    area: z.string().trim().max(100),
    sede: z.string().trim().max(100),
  })
  .superRefine((val, ctx) => {
    if (!val.mismoSolicitante) {
      if (val.nombre.length < 3) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['nombre'],
          message: 'Ingresa el nombre completo del receptor.',
        });
      }
      if (!val.cargo) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['cargo'],
          message: 'Ingresa el cargo del receptor.',
        });
      }
      if (val.otraArea !== false && !val.area) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['area'],
          message: 'Ingresa el área del receptor.',
        });
      }
    }
  });

export const solicitudItemSchema = z
  .object({
    descripcion: z.string().trim().min(2, 'Selecciona o describe el equipo o servicio.').max(200),
    cantidad: z
      .number()
      .int()
      .min(1, 'Cantidad mínima 1.')
      .max(100, 'Cantidad máxima 100 por línea.'),
    motivo: z.enum(['Cargo nuevo', 'Reemplazo por daño', 'Otros'], {
      errorMap: () => ({ message: 'Selecciona el motivo de la compra.' }),
    }),
    motivoDetalle: z.string().trim().max(300),
    observaciones: z.string().trim().max(500),
    receptores: z.array(receptorUnidadSchema).min(1),
  })
  .superRefine((val, ctx) => {
    if (val.motivo === 'Otros' && val.motivoDetalle.trim().length < 5) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['motivoDetalle'],
        message: 'Cuando el motivo es "Otros", debes describirlo (mínimo 5 caracteres).',
      });
    }
  });

export const solicitudCreateSchema = z.object({
  tipo: z.enum(['producto', 'servicio']),
  centroCosto: z.string().trim().max(80),
  solicitante: personaContactoSchema,
  items: z.array(solicitudItemSchema).min(1, 'Debes agregar al menos un ítem.'),
});

export const publicTrackSchema = z.object({
  codigo: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^SOL-[A-Z0-9]{4,12}$/, 'El código debe tener formato SOL-XXXXXXX.'),
  pin: z
    .string()
    .trim()
    .regex(/^\d{4}$/, 'El PIN debe tener exactamente 4 dígitos numéricos.'),
});

export const cancelSolicitudSchema = z.object({
  motivo: z
    .string()
    .trim()
    .min(10, 'El motivo de cancelación debe tener al menos 10 caracteres.')
    .max(500),
});

export const loginSchema = z.object({
  correo: z.string().trim().email('Ingresa un correo corporativo válido.'),
  password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres.'),
});

export const ocItemSchema = z.object({
  id: z.string().min(1),
  solicitudItemId: z.string().nullable(),
  descripcion: z.string().trim().min(2, 'Descripción requerida.').max(250),
  cantidad: z.number().positive('La cantidad debe ser mayor a 0.'),
  valorUnitario: z.number().min(0, 'El valor unitario no puede ser negativo.'),
  ivaRate: z.number().min(0, 'IVA mínimo 0 %.').max(100, 'IVA máximo 100 %.'),
});

export const ocSchema = z.object({
  solicitudId: z.string().min(1),
  solicitudCodigo: z.string().min(1),
  numeroOrden: z.string().trim().min(3, 'Número de OC obligatorio.').max(40),
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (YYYY-MM-DD).'),
  proveedor: z.string().trim().min(2, 'Proveedor obligatorio.').max(150),
  proveedorNit: z.string().trim().min(5, 'NIT obligatorio.').max(30),
  formaPago: z.string().trim().min(2, 'Selecciona una forma de pago.').max(60),
  cotizacionRef: z.string().trim().max(60),
  descuento: z.number().min(0, 'El descuento no puede ser negativo.'),
  observaciones: z.string().trim().max(1000),
  elaboradoPor: z.string().trim().max(120),
  revisoPor: z.string().trim().max(120),
  voboPor: z.string().trim().max(120),
  items: z.array(ocItemSchema).min(1, 'La orden debe contener al menos un ítem.'),
});

export const remisionItemSchema = z.object({
  id: z.string().min(1),
  ocItemId: z.string().nullable(),
  descripcion: z.string().trim().min(2).max(250),
  serial: z.string().trim().min(2, 'Serial obligatorio por unidad recibida.').max(80),
  estadoFisico: z.enum(['bueno', 'danado', 'incompleto']),
  recibido: z.boolean(),
  registradoInventario: z.boolean(),
});

export const remisionSchema = z
  .object({
    solicitudId: z.string().min(1),
    solicitudCodigo: z.string().min(1),
    ocId: z.string().min(1, 'Selecciona una orden de compra.'),
    numeroOrden: z.string().min(1),
    numeroRemision: z.string().trim().min(2, 'Número de remisión obligatorio.').max(50),
    fechaEntrega: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha de entrega inválida.'),
    observaciones: z.string().trim().max(500),
    items: z.array(remisionItemSchema).min(1, 'Debe haber al menos un ítem en la remisión.'),
  })
  .superRefine((val, ctx) => {
    const seen = new Set<string>();
    val.items.forEach((it, idx) => {
      const norm = it.serial.trim().toLowerCase();
      if (seen.has(norm)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['items', idx, 'serial'],
          message: `El serial "${it.serial}" está duplicado dentro de la remisión.`,
        });
      }
      seen.add(norm);
    });
  });

function isValidMacOrNA(raw: string): boolean {
  const val = raw.trim();
  if (val === '' || val === 'NO APLICA') return true;
  const parts = val.includes(':') ? val.split(':') : val.split('-');
  if (parts.length !== 6) return false;
  return parts.every((seg) => /^[0-9A-Fa-f]{2}$/.test(seg));
}

export const activoCreateSchema = z.object({
  codigoInventario: z.string().trim().min(3, 'Consecutivo de inventario obligatorio.').max(40),
  placaActivoFijo: z.string().trim().max(40),
  serial: z.string().trim().min(3, 'El serial del activo es obligatorio.').max(80),
  tipoRegistro: z.enum(['principal', 'adicional']),
  activoPadreId: z.string().nullable(),
  tipoEquipo: z.string().trim().min(2, 'Tipo de equipo obligatorio.').max(120),
  marcaModelo: z.string().trim().min(2, 'Marca y modelo obligatorios.').max(140),
  estadoCicloVida: z.enum([
    'en_bodega',
    'en_alistamiento',
    'asignado',
    'en_prestamo',
    'en_reparacion',
    'dado_de_baja',
  ]),
  condicionFisica: z.enum(['nuevo', 'usado', 'reacondicionado']),
  empresa: z.string().trim().min(2, 'Empresa obligatoria.'),
  sede: z.string().trim().min(2, 'Sede obligatoria.'),
  centroCosto: z.string().trim().min(2, 'Centro de costos obligatorio para trazabilidad contable.'),
  solicitudId: z.string().nullable(),
  ocId: z.string().nullable(),
  remisionItemId: z.string().nullable(),
  numeroFactura: z.string().trim().max(60),
  fechaAdquisicion: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha de adquisición inválida.'),
  costoAdquisicion: z.number().min(0, 'El costo no puede ser negativo.'),
  valorResidual: z.number().min(0, 'El valor residual no puede ser negativo.'),
  vidaUtilMeses: z.number().int().min(1, 'Vida útil mínima 1 mes.').max(240),
  garantiaMeses: z.number().int().min(0, 'Garantía mínima 0 meses.').max(120),
  responsableNombre: z.string().trim().min(2, 'Nombre del responsable obligatorio.').max(120),
  responsableCedula: z.string().trim().min(5, 'Documento de identidad obligatorio.').max(20),
  responsableCargo: z.string().trim().min(2, 'Cargo del responsable obligatorio.').max(100),
  responsableArea: z.string().trim().min(2, 'Área obligatoria.').max(100),
  procesador: z.string().trim().max(120),
  ram: z.string().trim().max(60),
  disco: z.string().trim().max(60),
  hostname: z.string().trim().max(60),
  macWifi: z.string().trim().refine(isValidMacOrNA, 'Formato MAC WiFi inválido (AA:BB:CC:DD:EE:FF).'),
  macEth: z.string().trim().refine(isValidMacOrNA, 'Formato MAC Ethernet inválido (AA:BB:CC:DD:EE:FF).'),
  ipWifi: z.string().trim().max(45),
  ipEth: z.string().trim().max(45),
  sistemaOperativo: z.string().trim().max(80),
  softwareInstalado: z.array(z.string()),
  licenciaTipo: z.string().trim().max(80),
  observaciones: z.string().trim().max(1000),
});

export const mantenimientoCreateSchema = z.object({
  activoId: z.string().min(1),
  tipo: z.enum(['preventivo', 'correctivo']),
  prioridad: z.enum(['alta', 'media', 'baja']),
  fechaInicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida.'),
  proximoPreventivo: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  descripcion: z.string().trim().min(5, 'Describe el trabajo o falla (mínimo 5 caracteres).').max(800),
  costo: z.number().min(0),
});

export const mantenimientoCloseSchema = z.object({
  fechaCierre: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha de cierre inválida.'),
  solucion: z.string().trim().min(5, 'Describe la solución aplicada.').max(800),
  costo: z.number().min(0, 'Costo inválido.'),
});

export function isValidLogoDataUrl(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed === '') return true;
  if (trimmed.length > 750_000) return false;
  const prefixes = ['data:image/png;base64,', 'data:image/jpeg;base64,', 'data:image/jpg;base64,'];
  const prefix = prefixes.find((p) => trimmed.startsWith(p));
  if (!prefix) return false;
  const payload = trimmed.slice(prefix.length).trim();
  return payload.length > 0 && /^[A-Za-z0-9+/=\s]+$/.test(payload);
}

export const formatoControlCalidadSchema = z.object({
  codigo: z.string().trim().max(40, 'Código máximo 40 caracteres.'),
  fecha: z
    .string()
    .trim()
    .refine(
      (v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v),
      'La fecha del formato debe tener formato YYYY-MM-DD.'
    ),
  version: z.string().trim().max(20, 'Versión máximo 20 caracteres.'),
  pagina: z.string().trim().max(30, 'Página máximo 30 caracteres.'),
});

export const empresaBrandingSchema = z.object({
  logoDataUrl: z
    .string()
    .trim()
    .refine(
      isValidLogoDataUrl,
      'El logo debe ser una imagen PNG o JPG válida (máximo 500 KB).'
    ),
  colorPrimario: z
    .string()
    .trim()
    .regex(/^#[0-9A-Fa-f]{6}$/, 'Selecciona un color primario hexadecimal válido (#RRGGBB).'),
  colorSecundario: z
    .string()
    .trim()
    .regex(/^#[0-9A-Fa-f]{6}$/, 'Selecciona un color secundario hexadecimal válido (#RRGGBB).'),
});

export const empresaSaveSchema = z.object({
  id: z.string().min(1).optional(),
  nombre: z.string().trim().min(2, 'Ingresa el nombre de la empresa (mínimo 2 caracteres).').max(140),
  nit: z.string().trim().min(5, 'Ingresa el NIT de la empresa (mínimo 5 caracteres).').max(30),
  prefijoInventario: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,8}$/, 'El prefijo debe tener entre 2 y 8 caracteres alfanuméricos.'),
  consecutivoActual: z
    .number()
    .int('El consecutivo debe ser entero.')
    .min(0, 'El consecutivo no puede ser negativo.'),
  garantiaDefectoMeses: z
    .number()
    .int('La garantía debe ser entera.')
    .min(0, 'La garantía mínima es 0 meses.')
    .max(120, 'La garantía máxima es 120 meses.'),
  sedes: z
    .array(z.string().trim().min(2, 'Cada sede debe tener al menos 2 caracteres.').max(80))
    .min(1, 'Agrega al menos una sede.'),
  activo: z.boolean(),
  branding: empresaBrandingSchema.optional(),
  formatoMatriz: formatoControlCalidadSchema.optional(),
  formatoOrdenCompra: formatoControlCalidadSchema.optional(),
  formatoRequisicion: formatoControlCalidadSchema.optional(),
});

export const equipoCatalogoSaveSchema = z.object({
  id: z.string().min(1).optional(),
  nombre: z
    .string()
    .trim()
    .min(2, 'Ingresa el nombre del equipo o servicio (mínimo 2 caracteres).')
    .max(150),
  categoria: z.enum(['principal', 'adicional', 'servicio']),
  activo: z.boolean(),
});

export const proveedorSaveSchema = z.object({
  id: z.string().min(1).optional(),
  razonSocial: z
    .string()
    .trim()
    .min(2, 'Ingresa la razón social (mínimo 2 caracteres).')
    .max(160),
  nit: z.string().trim().min(5, 'Ingresa el NIT del proveedor (mínimo 5 caracteres).').max(30),
  direccion: z.string().trim().max(200),
  telefono: z.string().trim().max(30),
  correo: z
    .string()
    .trim()
    .max(160)
    .refine(
      (v) => v === '' || z.string().email().safeParse(v).success,
      'Ingresa un correo electrónico válido.'
    ),
  activo: z.boolean(),
});

export const permissionIdSchema = z.enum([
  'panel:view',
  'solicitudes:view',
  'solicitudes:advance',
  'solicitudes:cancel',
  'oc:view',
  'oc:manage',
  'remisiones:manage',
  'inventario:view',
  'inventario:create',
  'inventario:edit_critical',
  'inventario:baja',
  'mantenimiento:manage',
  'aprobaciones:decide',
  'admin:empresas:view',
  'admin:empresas:manage',
  'admin:equipos:view',
  'admin:equipos:manage',
  'admin:proveedores:view',
  'admin:proveedores:manage',
  'admin:roles:view',
  'admin:roles:manage',
  'admin:users:view',
  'admin:users:manage',
  'auditoria:view',
]);

export const roleSaveSchema = z.object({
  id: z.enum(['admin', 'compras', 'soporte_tic', 'aprobador', 'consulta']),
  label: z.string().trim().min(3, 'El nombre del rol debe tener al menos 3 caracteres.').max(80),
  description: z
    .string()
    .trim()
    .min(5, 'La descripción debe tener al menos 5 caracteres.')
    .max(240),
  active: z.boolean(),
  permissions: z.array(permissionIdSchema),
});

export const userPermissionOverridesSchema = z.object({
  grant: z.array(permissionIdSchema),
  revoke: z.array(permissionIdSchema),
});

export const userAccessSaveSchema = z.object({
  userId: z.string().min(1, 'Usuario inválido.'),
  role: z.enum(['admin', 'compras', 'soporte_tic', 'aprobador', 'consulta']),
  active: z.boolean(),
  permissionOverrides: userPermissionOverridesSchema,
});
