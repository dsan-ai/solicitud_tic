import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Empresa } from '../../src/domain/entities/types';
import { createLocalContainer, type StorageLike } from '../../src/infrastructure/adapters/local/localStore';
import { exportInventarioExcel, exportSolicitudesExcel } from '../../src/infrastructure/documents/excelExporter';
import {
  generateActaEntregaPdf,
  generateOrdenCompraPdf,
  generateRequisicionPdf,
} from '../../src/infrastructure/documents/pdfGenerator';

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

describe('lazy document exporters (ExcelJS & pdf-lib)', () => {
  const createdBlobs: Blob[] = [];
  const capturedPdfBytes: Uint8Array[] = [];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    createdBlobs.length = 0;
    capturedPdfBytes.length = 0;

    const BaseBlob = globalThis.Blob;
    class CapturingBlob extends BaseBlob {
      constructor(parts?: BlobPart[], options?: BlobPropertyBag) {
        super(parts, options);
        const first = parts?.[0];
        if (options?.type === 'application/pdf' && first instanceof Uint8Array) {
          capturedPdfBytes.push(new Uint8Array(first));
        }
      }
    }
    vi.stubGlobal('Blob', CapturingBlob);

    vi.stubGlobal('URL', {
      createObjectURL: (blob: Blob) => {
        createdBlobs.push(blob);
        return 'blob:test-url';
      },
      revokeObjectURL: vi.fn(),
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('genera archivos Excel válidos de Compras e Inventario', async () => {
    const container = createLocalContainer('test_docs_xlsx', createMemoryStorage(), createMemoryStorage());
    const [solicitudes, ordenes, activos] = await Promise.all([
      container.solicitudes.listAll(),
      container.ordenes.listAll(),
      container.activos.listAll(),
    ]);

    await exportSolicitudesExcel(solicitudes, ordenes);
    await exportInventarioExcel(activos);

    expect(createdBlobs).toHaveLength(2);
    expect(createdBlobs[0]!.size).toBeGreaterThan(1000);
    expect(createdBlobs[1]!.size).toBeGreaterThan(1000);
  }, 20000);

  it('genera documentos PDF válidos de OC, Requisición y Acta de Entrega con diseño por empresa', async () => {
    const container = createLocalContainer('test_docs_pdf', createMemoryStorage(), createMemoryStorage());
    const [solicitudes, ordenes, activos, empresas] = await Promise.all([
      container.solicitudes.listAll(),
      container.ordenes.listAll(),
      container.activos.listAll(),
      container.catalogs.listEmpresas(),
    ]);

    const brandedEmpresa: Empresa = {
      ...empresas[0]!,
      branding: {
        logoDataUrl:
          'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7+X9sAAAAASUVORK5CYII=',
        colorPrimario: '#0f766e',
        colorSecundario: '#134e4a',
      },
      formatoOrdenCompra: {
        codigo: 'EDM-OC-09',
        fecha: '2026-06-01',
        version: '05',
        pagina: '1 de 1',
      },
      formatoRequisicion: {
        codigo: 'EDM-REQ-04',
        fecha: '2026-06-02',
        version: '03',
        pagina: '1 de 1',
      },
    };

    await generateOrdenCompraPdf(ordenes[0]!, solicitudes[0], brandedEmpresa);
    await generateRequisicionPdf(solicitudes[0]!, brandedEmpresa);
    await generateActaEntregaPdf(activos[0]!);

    expect(createdBlobs).toHaveLength(3);
    expect(capturedPdfBytes).toHaveLength(3);
    for (const [idx, blob] of createdBlobs.entries()) {
      expect(blob.size).toBeGreaterThan(500);
      const loadedPdf = await PDFDocument.load(capturedPdfBytes[idx]!);
      expect(loadedPdf.getPageCount()).toBe(1);
    }
  }, 20000);
});
