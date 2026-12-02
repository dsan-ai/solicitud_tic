import type { ActivoTIC, OrdenCompra, Solicitud } from '../../domain/entities/types';
import { ASSET_LIFECYCLE_META } from '../../domain/rules/lifecycle';
import {
  calculateLinearDepreciation,
  calculateOCTotals,
  calculateWarrantyStatus,
} from '../../domain/rules/pricing';

function triggerDownload(blob: Blob, filename: string): void {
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

async function createWorkbook() {
  const mod = (await import('exceljs')) as unknown as {
    Workbook?: new () => import('exceljs').Workbook;
    default?: { Workbook?: new () => import('exceljs').Workbook };
  };
  const WorkbookCtor = mod.Workbook ?? mod.default?.Workbook;
  if (!WorkbookCtor) {
    throw new Error('No se pudo inicializar el constructor Workbook de ExcelJS.');
  }
  return new WorkbookCtor();
}

export async function exportSolicitudesExcel(
  solicitudes: readonly Solicitud[],
  ordenes: readonly OrdenCompra[]
): Promise<void> {
  const wb = await createWorkbook();
  const ws = wb.addWorksheet('Consolidado Compras TIC');

  ws.columns = [
    { header: 'Código', key: 'codigo', width: 16 },
    { header: 'Fecha', key: 'fecha', width: 14 },
    { header: 'Empresa', key: 'empresa', width: 24 },
    { header: 'Centro de Costos', key: 'cc', width: 26 },
    { header: 'Solicitante', key: 'solicitante', width: 22 },
    { header: 'Estado', key: 'estado', width: 14 },
    { header: 'Paso', key: 'paso', width: 10 },
    { header: 'Ítems', key: 'items', width: 34 },
    { header: 'OCs Asociadas', key: 'ocs', width: 22 },
    { header: 'Total OCs (COP)', key: 'total', width: 18 },
  ];

  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true };

  for (const sol of solicitudes) {
    const solOcs = ordenes.filter((o) => o.solicitudId === sol.id);
    const totalOcs = solOcs.reduce(
      (acc, oc) => acc + calculateOCTotals(oc.items, oc.descuento).total,
      0
    );
    ws.addRow({
      codigo: sol.codigo,
      fecha: sol.createdAt,
      empresa: sol.solicitante.empresa,
      cc: sol.centroCosto || '—',
      solicitante: sol.solicitante.nombre,
      estado: sol.estado,
      paso: `${sol.pasoActual}/16`,
      items: sol.items.map((i) => `${i.cantidad}x ${i.descripcion}`).join(', '),
      ocs: solOcs.map((o) => o.numeroOrden).join(', ') || 'Sin OC',
      total: totalOcs,
    });
  }

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerDownload(blob, `Reporte_Compras_TIC_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export async function exportInventarioExcel(activos: readonly ActivoTIC[]): Promise<void> {
  const wb = await createWorkbook();
  const ws = wb.addWorksheet('Inventario TIC');

  ws.columns = [
    { header: 'Código Inv.', key: 'codigo', width: 16 },
    { header: 'Placa AF', key: 'placa', width: 16 },
    { header: 'Serial', key: 'serial', width: 20 },
    { header: 'Tipo Equipo', key: 'tipo', width: 22 },
    { header: 'Marca / Modelo', key: 'marca', width: 24 },
    { header: 'Estado ITAM', key: 'estado', width: 18 },
    { header: 'Empresa', key: 'empresa', width: 22 },
    { header: 'Sede', key: 'sede', width: 18 },
    { header: 'Centro de Costos', key: 'cc', width: 24 },
    { header: 'Responsable', key: 'responsable', width: 22 },
    { header: 'Garantía', key: 'garantia', width: 18 },
    { header: 'Valor Compra', key: 'costo', width: 16 },
    { header: 'Valor en Libros', key: 'libros', width: 16 },
  ];

  ws.getRow(1).font = { bold: true };

  for (const a of activos) {
    const war = calculateWarrantyStatus(a.fechaAdquisicion, a.garantiaMeses);
    const dep = calculateLinearDepreciation(
      a.costoAdquisicion,
      a.valorResidual,
      a.vidaUtilMeses,
      a.fechaAdquisicion
    );
    ws.addRow({
      codigo: a.codigoInventario,
      placa: a.placaActivoFijo || '—',
      serial: a.serial,
      tipo: a.tipoEquipo,
      marca: a.marcaModelo,
      estado: ASSET_LIFECYCLE_META[a.estadoCicloVida].label,
      empresa: a.empresa,
      sede: a.sede,
      cc: a.centroCosto,
      responsable: a.responsableNombre,
      garantia: war.fechaVencimiento ? `${war.status} (${war.fechaVencimiento})` : 'Sin garantía',
      costo: a.costoAdquisicion,
      libros: dep.valorEnLibros,
    });
  }

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerDownload(blob, `Inventario_TIC_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
