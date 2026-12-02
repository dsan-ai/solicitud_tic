import {
  resolveEmpresaDesign,
  type ActivoTIC,
  type Empresa,
  type FormatoControlCalidad,
  type OrdenCompra,
  type Solicitud,
} from '../../domain/entities/types';
import { calculateOCTotals, formatCOP, parseIvaRate } from '../../domain/rules/pricing';

function triggerPdfDownload(bytes: Uint8Array, filename: string): void {
  const safeBytes = new Uint8Array(bytes);
  const blob = new Blob([safeBytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename.replace(/[^a-zA-Z0-9_.-]/g, '_');
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => {
    if (typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url);
    }
  }, 1000);
}

function sanitizePdfText(raw: string): string {
  return raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/→/g, '->')
    .replace(/•/g, '-')
    .replace(/[^\x20-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u20AC]/g, ' ');
}

function hexToPdfRgbTuple(
  hex: string,
  fallback: readonly [number, number, number]
): readonly [number, number, number] {
  const clean = hex.trim();
  if (!/^#[0-9A-Fa-f]{6}$/.test(clean)) return fallback;
  const r = Number.parseInt(clean.slice(1, 3), 16) / 255;
  const g = Number.parseInt(clean.slice(3, 5), 16) / 255;
  const b = Number.parseInt(clean.slice(5, 7), 16) / 255;
  return [r, g, b];
}

function decodeLogoImage(
  dataUrl: string
): { readonly kind: 'png' | 'jpg'; readonly bytes: Uint8Array } | null {
  const trimmed = dataUrl.trim();
  if (!trimmed) return null;
  let kind: 'png' | 'jpg' | null = null;
  let prefixLength = 0;
  if (trimmed.startsWith('data:image/png;base64,')) {
    kind = 'png';
    prefixLength = 'data:image/png;base64,'.length;
  } else if (trimmed.startsWith('data:image/jpeg;base64,')) {
    kind = 'jpg';
    prefixLength = 'data:image/jpeg;base64,'.length;
  } else if (trimmed.startsWith('data:image/jpg;base64,')) {
    kind = 'jpg';
    prefixLength = 'data:image/jpg;base64,'.length;
  }
  if (!kind) return null;

  try {
    const base64 = trimmed.slice(prefixLength).replace(/\s+/g, '');
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return { kind, bytes };
  } catch {
    return null;
  }
}

async function drawCorporateFormatHeader(
  pdf: import('pdf-lib').PDFDocument,
  page: import('pdf-lib').PDFPage,
  fonts: {
    readonly regular: import('pdf-lib').PDFFont;
    readonly bold: import('pdf-lib').PDFFont;
  },
  rgbFn: typeof import('pdf-lib').rgb,
  options: {
    readonly title: string;
    readonly empresa?: Empresa | undefined;
    readonly fallbackEmpresaNombre?: string | undefined;
    readonly formato: FormatoControlCalidad;
  }
): Promise<{
  readonly nextY: number;
  readonly primaryColor: ReturnType<typeof import('pdf-lib').rgb>;
  readonly secondaryColor: ReturnType<typeof import('pdf-lib').rgb>;
}> {
  const design = resolveEmpresaDesign(options.empresa);
  const [pr, pg, pb] = hexToPdfRgbTuple(design.branding.colorPrimario, [0.11, 0.31, 0.85]);
  const [sr, sg, sb] = hexToPdfRgbTuple(design.branding.colorSecundario, [0.06, 0.09, 0.16]);
  const primaryColor = rgbFn(pr, pg, pb);
  const secondaryColor = rgbFn(sr, sg, sb);
  const darkText = rgbFn(0.1, 0.12, 0.16);
  const lightSurface = rgbFn(0.97, 0.98, 0.99);
  const whiteColor = rgbFn(1, 1, 1);

  const left = 40;
  const bottom = 736;
  const boxHeight = 68;
  const logoW = 112;
  const midW = 248;
  const metaW = 155;

  // Columna 1: Logo o monograma corporativo
  page.drawRectangle({
    x: left,
    y: bottom,
    width: logoW,
    height: boxHeight,
    color: lightSurface,
    borderColor: secondaryColor,
    borderWidth: 1,
  });

  let drewLogo = false;
  const decoded = decodeLogoImage(design.branding.logoDataUrl);
  if (decoded) {
    try {
      const img =
        decoded.kind === 'png' ? await pdf.embedPng(decoded.bytes) : await pdf.embedJpg(decoded.bytes);
      const maxW = logoW - 14;
      const maxH = boxHeight - 12;
      const scale = Math.min(maxW / Math.max(img.width, 1), maxH / Math.max(img.height, 1), 1);
      const drawW = img.width * scale;
      const drawH = img.height * scale;
      page.drawImage(img, {
        x: left + (logoW - drawW) / 2,
        y: bottom + (boxHeight - drawH) / 2,
        width: drawW,
        height: drawH,
      });
      drewLogo = true;
    } catch {
      drewLogo = false;
    }
  }

  const companyName = sanitizePdfText(
    options.empresa?.nombre || options.fallbackEmpresaNombre || 'SolicitudTIC'
  );
  if (!drewLogo) {
    const monogram = sanitizePdfText(
      options.empresa?.prefijoInventario ||
        companyName
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 3)
          .map((w) => w[0]?.toUpperCase() ?? '')
          .join('') ||
        'TIC'
    ).slice(0, 6);
    page.drawRectangle({
      x: left + 18,
      y: bottom + 18,
      width: logoW - 36,
      height: 32,
      color: primaryColor,
    });
    page.drawText(monogram, {
      x: left + 26,
      y: bottom + 30,
      size: 12,
      font: fonts.bold,
      color: whiteColor,
    });
  }

  // Columna 2: Título en color primario y razón social / NIT en color secundario
  const midX = left + logoW;
  const titleBarH = 30;
  page.drawRectangle({
    x: midX,
    y: bottom + boxHeight - titleBarH,
    width: midW,
    height: titleBarH,
    color: primaryColor,
    borderColor: secondaryColor,
    borderWidth: 1,
  });
  page.drawText(sanitizePdfText(options.title).slice(0, 34), {
    x: midX + 10,
    y: bottom + boxHeight - 20,
    size: 10.5,
    font: fonts.bold,
    color: whiteColor,
  });

  page.drawRectangle({
    x: midX,
    y: bottom,
    width: midW,
    height: boxHeight - titleBarH,
    color: whiteColor,
    borderColor: secondaryColor,
    borderWidth: 1,
  });
  page.drawText(companyName.slice(0, 38), {
    x: midX + 10,
    y: bottom + 22,
    size: 9.5,
    font: fonts.bold,
    color: secondaryColor,
  });
  const nitLabel = options.empresa?.nit ? `NIT: ${sanitizePdfText(options.empresa.nit)}` : '';
  if (nitLabel) {
    page.drawText(nitLabel.slice(0, 40), {
      x: midX + 10,
      y: bottom + 9,
      size: 8,
      font: fonts.regular,
      color: darkText,
    });
  }

  // Columna 3: Bloque de control de calidad (Código, Fecha, Versión, Página)
  const metaX = midX + midW;
  const metaRows: ReadonlyArray<readonly [string, string]> = [
    ['Código:', options.formato.codigo || '—'],
    ['Fecha:', options.formato.fecha || '—'],
    ['Versión:', options.formato.version || '—'],
    ['Página:', options.formato.pagina || '1 de 1'],
  ];
  const rowH = boxHeight / metaRows.length;
  metaRows.forEach(([label, value], idx) => {
    const rowY = bottom + boxHeight - (idx + 1) * rowH;
    page.drawRectangle({
      x: metaX,
      y: rowY,
      width: metaW,
      height: rowH,
      color: idx % 2 === 0 ? lightSurface : whiteColor,
      borderColor: secondaryColor,
      borderWidth: 0.75,
    });
    page.drawText(sanitizePdfText(label), {
      x: metaX + 6,
      y: rowY + 5.5,
      size: 7.5,
      font: fonts.bold,
      color: secondaryColor,
    });
    page.drawText(sanitizePdfText(value).slice(0, 22), {
      x: metaX + 54,
      y: rowY + 5.5,
      size: 7.5,
      font: fonts.regular,
      color: darkText,
    });
  });

  return { nextY: bottom - 20, primaryColor, secondaryColor };
}

export async function generateOrdenCompraPdf(
  oc: OrdenCompra,
  solicitud: Solicitud | undefined,
  empresa?: Empresa
): Promise<void> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const design = resolveEmpresaDesign(empresa);

  const header = await drawCorporateFormatHeader(
    pdf,
    page,
    { regular: font, bold: fontBold },
    rgb,
    {
      title: 'ORDEN DE COMPRA TIC',
      empresa,
      fallbackEmpresaNombre: solicitud?.solicitante.empresa,
      formato: design.formatoOrdenCompra,
    }
  );

  let y = header.nextY;
  const defaultColor = rgb(0.1, 0.12, 0.16);
  const drawLine = (text: string, size = 10, bold = false, x = 44, customColor = defaultColor) => {
    page.drawText(sanitizePdfText(text), {
      x,
      y,
      size,
      font: bold ? fontBold : font,
      color: customColor,
    });
    y -= size + 7;
  };

  drawLine(`Orden N°: ${oc.numeroOrden}   |   Fecha: ${oc.fecha}`, 10.5, true, 44, header.secondaryColor);
  drawLine(`Solicitud: ${oc.solicitudCodigo}   |   Empresa: ${solicitud?.solicitante.empresa ?? empresa?.nombre ?? '—'}`, 10);
  drawLine(`Proveedor: ${oc.proveedor}   |   NIT: ${oc.proveedorNit}`, 10);
  drawLine(`Forma de pago: ${oc.formaPago}   |   Cotización: ${oc.cotizacionRef || '—'}`, 10);
  y -= 8;
  drawLine('DETALLE DE ÍTEMS', 11, true, 44, header.primaryColor);

  for (const [idx, item] of oc.items.entries()) {
    const rate = parseIvaRate(item.ivaRate);
    const sub = item.cantidad * item.valorUnitario;
    const totalLine = sub * (1 + rate);
    drawLine(
      `${idx + 1}. ${item.descripcion.slice(0, 48)} | Cant: ${item.cantidad} | Unit: ${formatCOP(item.valorUnitario)} | IVA: ${Math.round(rate * 100)}% | Total: ${formatCOP(totalLine)}`,
      9
    );
    if (y < 140) break;
  }

  y -= 10;
  const totals = calculateOCTotals(oc.items, oc.descuento);
  drawLine(`Subtotal: ${formatCOP(totals.subtotal)}`, 10, true);
  drawLine(`Total IVA: ${formatCOP(totals.totalIva)}`, 10);
  drawLine(`Descuento: ${formatCOP(totals.descuento)}`, 10);
  drawLine(`TOTAL A PAGAR: ${formatCOP(totals.total)}`, 12, true, 44, header.primaryColor);
  y -= 10;
  drawLine(`Observaciones: ${oc.observaciones || 'Ninguna'}`, 9);
  y -= 18;
  drawLine(`Elaboró: ${oc.elaboradoPor || '—'}   |   Revisó: ${oc.revisoPor || '—'}   |   VoBo: ${oc.voboPor || '—'}`, 9);

  const bytes = await pdf.save();
  triggerPdfDownload(bytes, `OC_${oc.numeroOrden}.pdf`);
}

export async function generateRequisicionPdf(
  solicitud: Solicitud,
  empresa?: Empresa
): Promise<void> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const design = resolveEmpresaDesign(empresa);

  const header = await drawCorporateFormatHeader(
    pdf,
    page,
    { regular: font, bold: fontBold },
    rgb,
    {
      title: 'REQUISICIÓN DE COMPRA TIC',
      empresa,
      fallbackEmpresaNombre: solicitud.solicitante.empresa,
      formato: design.formatoRequisicion,
    }
  );

  let y = header.nextY;
  const defaultColor = rgb(0.1, 0.12, 0.16);
  const drawLine = (text: string, size = 9.5, bold = false, x = 44, customColor = defaultColor) => {
    page.drawText(sanitizePdfText(text), {
      x,
      y,
      size,
      font: bold ? fontBold : font,
      color: customColor,
    });
    y -= size + 7;
  };

  drawLine(
    `Solicitud: ${solicitud.codigo}   |   Fecha: ${solicitud.createdAt}   |   Tipo: ${solicitud.tipo.toUpperCase()}`,
    10.5,
    true,
    44,
    header.secondaryColor
  );
  drawLine(
    `Solicitante: ${solicitud.solicitante.nombre}   |   Cargo: ${solicitud.solicitante.cargo}`,
    9.5
  );
  drawLine(
    `Área: ${solicitud.solicitante.area}   |   Sede: ${solicitud.solicitante.sede || '—'}   |   Correo: ${solicitud.solicitante.correo}`,
    9.5
  );
  y -= 8;
  drawLine('DETALLE DE LA REQUISICIÓN', 11, true, 44, header.primaryColor);

  for (const [idx, item] of solicitud.items.entries()) {
    const recs = item.receptores;
    const paraQuien =
      recs.length === 0
        ? [solicitud.solicitante.nombre]
        : [
            ...new Set(
              recs.map((r) =>
                r.mismoSolicitante || !r.nombre.trim() ? solicitud.solicitante.nombre : r.nombre
              )
            ),
          ];
    const cargos =
      recs.length === 0
        ? [solicitud.solicitante.cargo]
        : [
            ...new Set(
              recs.map((r) =>
                r.mismoSolicitante || !r.cargo.trim() ? solicitud.solicitante.cargo : r.cargo
              )
            ),
          ];
    const rawAreas =
      recs.length === 0
        ? [solicitud.solicitante.area]
        : [
            ...new Set(
              recs
                .map((r) =>
                  r.mismoSolicitante || !r.area.trim() ? solicitud.solicitante.area : r.area
                )
                .map((a) => a.trim())
                .filter(Boolean)
            ),
          ];
    const areas = rawAreas.length > 0 ? rawAreas : [solicitud.solicitante.area];
    const motivoText =
      item.motivo === 'Otros' && item.motivoDetalle.trim()
        ? `Otros: ${item.motivoDetalle.trim()}`
        : item.motivo;

    drawLine(
      `#${idx + 1} | Cant: ${item.cantidad} | ${item.descripcion.slice(0, 42)}`,
      9.5,
      true,
      44,
      header.secondaryColor
    );
    drawLine(
      `   Para quién va: ${paraQuien.join(', ').slice(0, 38)} | Cargo: ${cargos.join(', ').slice(0, 26)}`,
      8.5
    );
    drawLine(
      `   Motivo: ${motivoText.slice(0, 38)} | Observaciones (Área): ${areas.join(', ').slice(0, 28)}`,
      8.5
    );
    y -= 2;
    if (y < 90) break;
  }

  const bytes = await pdf.save();
  triggerPdfDownload(bytes, `Requisicion_${solicitud.codigo}.pdf`);
}

export async function generateActaEntregaPdf(activo: ActivoTIC): Promise<void> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const font = await pdf.embedFont(StandardFonts.Helvetica);

  let y = 795;
  const draw = (text: string, size = 10, bold = false) => {
    page.drawText(text, {
      x: 44,
      y,
      size,
      font: bold ? fontBold : font,
      color: rgb(0.1, 0.12, 0.16),
    });
    y -= size + 7;
  };

  draw('ACTA DE ENTREGA DE ACTIVO TIC', 14, true);
  draw(`Consecutivo: ${activo.codigoInventario}   |   Placa AF: ${activo.placaActivoFijo || 'N/A'}`, 10, true);
  draw(`Empresa: ${activo.empresa}   |   Sede: ${activo.sede}`, 10);
  draw(`Centro de Costos: ${activo.centroCosto}`, 10);
  y -= 8;
  draw('1. RESPONSABLE DEL ACTIVO', 11, true);
  draw(`Nombre: ${activo.responsableNombre}   |   Documento: ${activo.responsableCedula}`, 10);
  draw(`Cargo: ${activo.responsableCargo}   |   Área: ${activo.responsableArea}`, 10);
  y -= 8;
  draw('2. CARACTERÍSTICAS DEL EQUIPO', 11, true);
  draw(`Equipo: ${activo.tipoEquipo}   |   Marca/Modelo: ${activo.marcaModelo}`, 10);
  draw(`Serial: ${activo.serial}   |   Condición: ${activo.condicionFisica.toUpperCase()}`, 10);
  draw(`Procesador: ${activo.procesador || 'N/A'} | RAM: ${activo.ram || 'N/A'} | Disco: ${activo.disco || 'N/A'}`, 9);
  draw(`Red: Hostname ${activo.hostname || 'N/A'} | MAC WiFi ${activo.macWifi || 'N/A'} | MAC Eth ${activo.macEth || 'N/A'}`, 9);
  draw(`SO: ${activo.sistemaOperativo || 'N/A'} | Licencia: ${activo.licenciaTipo || 'N/A'}`, 9);
  draw(`Software: ${activo.softwareInstalado.join(', ') || 'Estándar corporativo'}`, 9);
  y -= 8;
  draw('3. OBSERVACIONES Y CUSTODIA', 11, true);
  draw(activo.observaciones || 'Equipo entregado en óptimas condiciones de operación.', 9);
  y -= 36;
  draw('______________________________                    ______________________________', 10);
  draw('Firma Entrega (Área TIC)                          Firma Recibe (Responsable)', 10);

  const bytes = await pdf.save();
  triggerPdfDownload(bytes, `Acta_Entrega_${activo.codigoInventario}.pdf`);
}
