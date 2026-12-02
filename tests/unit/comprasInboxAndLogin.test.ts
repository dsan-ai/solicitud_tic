import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { html, render } from 'lit-html';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  APP_BASE_VERSION,
  APP_BUILD_DATE,
  APP_BUILD_HASH,
  APP_VERSION,
} from '../../src/config/version';
import type { Solicitud, UserSession } from '../../src/domain/entities/types';
import type { AppContainer } from '../../src/domain/ports/repositories';
import {
  createLocalContainer,
  type StorageLike,
} from '../../src/infrastructure/adapters/local/localStore';
import { renderPrivateShell } from '../../src/presentation/components/shell';
import { createLoginState, renderLoginView } from '../../src/presentation/features/auth/loginView';
import {
  createComprasState,
  getDefaultYearForEstado,
  groupSolicitudesByMonth,
  renderComprasView,
  type ComprasViewState,
} from '../../src/presentation/features/compras/comprasView';
import { computePlatformVersion } from '../../scripts/platformVersion';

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

function setSelectValue(el: HTMLSelectElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function makeSolicitudFixture(opts: {
  id: string;
  codigo: string;
  estado: Solicitud['estado'];
  createdAt: string;
  solicitanteNombre: string;
}): Solicitud {
  return {
    id: opts.id,
    codigo: opts.codigo,
    tipo: 'producto',
    pasoActual: opts.estado === 'completada' ? 16 : 3,
    estado: opts.estado,
    motivoCancelacion: opts.estado === 'cancelada' ? 'Prueba cancelación' : null,
    canceladaAt: opts.estado === 'cancelada' ? opts.createdAt : null,
    fechaLimite: null,
    centroCosto: '',
    solicitante: {
      nombre: opts.solicitanteNombre,
      cargo: 'Analista',
      cedula: '1020304050',
      telefono: '3001112233',
      correo: 'persona@ejemplo.com',
      empresa: 'Empresa Demo S.A.S.',
      area: 'Operaciones',
      sede: 'Sede Norte',
    },
    items: [
      {
        id: `${opts.id}_item`,
        descripcion: 'Computador Portátil',
        cantidad: 1,
        motivo: 'Cargo nuevo',
        motivoDetalle: '',
        observaciones: '',
        receptores: [],
      },
    ],
    historial: [],
    createdAt: opts.createdAt,
  };
}

describe('Login view copy & Compras inbox year/month filters and accordion', () => {
  let host: HTMLDivElement;
  let container: AppContainer;
  let comprasSession: UserSession;

  beforeEach(async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    container = createLocalContainer(
      'test_compras_inbox',
      createMemoryStorage(),
      createMemoryStorage()
    );
    comprasSession = await container.auth.signIn(
      'compras.demo@ejemplo.local',
      'DemoCompras#2026'
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    host.remove();
  });

  it('muestra el título actualizado en la página de acceso de personal TIC', () => {
    const loginState = createLoginState();
    loginState.demoLoaded = true;
    const redraw = () => {
      render(
        renderLoginView({
          state: loginState,
          container,
          onUpdate: redraw,
          onAuthenticated: async () => {},
        }),
        host
      );
    };
    redraw();

    expect(host.querySelector('#login-heading')?.textContent?.trim()).toBe(
      'Acceso para personal TIC y usuarios autorizados'
    );
  });

  it('calcula correctamente el año por defecto según estado y agrupa solicitudes cronológicamente', () => {
    const refDate = new Date('2026-11-28T10:00:00Z');
    expect(getDefaultYearForEstado('all', refDate)).toBe('');
    expect(getDefaultYearForEstado('en_curso', refDate)).toBe('');
    expect(getDefaultYearForEstado('completada', refDate)).toBe('2026');
    expect(getDefaultYearForEstado('cancelada', refDate)).toBe('2026');

    const groups = groupSolicitudesByMonth([
      makeSolicitudFixture({
        id: 's1',
        codigo: 'SOL-01',
        estado: 'en_curso',
        createdAt: '2025-12-10',
        solicitanteNombre: 'Ana Pérez',
      }),
      makeSolicitudFixture({
        id: 's2',
        codigo: 'SOL-02',
        estado: 'en_curso',
        createdAt: '2026-11-05',
        solicitanteNombre: 'Carlos Ruiz',
      }),
      makeSolicitudFixture({
        id: 's3',
        codigo: 'SOL-03',
        estado: 'completada',
        createdAt: '2026-11-20',
        solicitanteNombre: 'Laura Gómez',
      }),
    ]);

    expect(groups.map((g) => `${g.label} (${g.items.length})`)).toEqual([
      'Noviembre 2026 (2)',
      'Diciembre 2025 (1)',
    ]);
    expect(groups[0]!.items.map((i) => i.codigo)).toEqual(['SOL-03', 'SOL-02']);
  });

  it('filtra por Año y Mes en la bandeja, aplica año en curso en Completadas/Canceladas y colapsa meses en acordeón', () => {
    const currentYear = String(new Date().getFullYear());
    const prevYear = String(new Date().getFullYear() - 1);

    const state: ComprasViewState = createComprasState();
    state.loaded = true;
    state.solicitudes = [
      makeSolicitudFixture({
        id: 's_now_nov_1',
        codigo: 'SOL-NOW-NOV1',
        estado: 'en_curso',
        createdAt: `${currentYear}-11-18`,
        solicitanteNombre: 'Elena Torres',
      }),
      makeSolicitudFixture({
        id: 's_now_nov_2',
        codigo: 'SOL-NOW-NOV2',
        estado: 'completada',
        createdAt: `${currentYear}-11-03`,
        solicitanteNombre: 'Mateo Silva',
      }),
      makeSolicitudFixture({
        id: 's_now_oct_1',
        codigo: 'SOL-NOW-OCT1',
        estado: 'cancelada',
        createdAt: `${currentYear}-10-12`,
        solicitanteNombre: 'Lucía Vargas',
      }),
      makeSolicitudFixture({
        id: 's_old_dic_1',
        codigo: 'SOL-OLD-DIC1',
        estado: 'en_curso',
        createdAt: `${prevYear}-12-09`,
        solicitanteNombre: 'Pedro León',
      }),
      makeSolicitudFixture({
        id: 's_old_may_2',
        codigo: 'SOL-OLD-MAY2',
        estado: 'completada',
        createdAt: `${prevYear}-05-14`,
        solicitanteNombre: 'Sofia Mora',
      }),
      makeSolicitudFixture({
        id: 's_old_mar_3',
        codigo: 'SOL-OLD-MAR3',
        estado: 'cancelada',
        createdAt: `${prevYear}-03-21`,
        solicitanteNombre: 'Diego Rojas',
      }),
    ];
    state.selectedSolicitudId = 's_now_nov_1';

    const redraw = () => {
      render(
        renderComprasView({ state, container, session: comprasSession, onUpdate: redraw }),
        host
      );
    };
    redraw();

    const estadoSelect = host.querySelector<HTMLSelectElement>('#compras-filter')!;
    const yearSelect = host.querySelector<HTMLSelectElement>('#compras-filter-year')!;
    const monthSelect = host.querySelector<HTMLSelectElement>('#compras-filter-month')!;

    expect(Array.from(yearSelect.options).map((o) => o.value)).toEqual([
      '',
      currentYear,
      prevYear,
    ]);
    expect(Array.from(monthSelect.options)).toHaveLength(13);

    // Acordeón inicial con grupos colapsables en orden descendente
    const listSection = host.querySelector('section[aria-label="Listado de solicitudes"]')!;
    const novToggle = listSection.querySelector<HTMLButtonElement>(
      `[data-testid="month-accordion-toggle-${currentYear}-11"]`
    )!;
    expect(novToggle.textContent).toContain(`Noviembre ${currentYear} (2)`);
    expect(novToggle.getAttribute('aria-expanded')).toBe('true');

    // Al hacer clic en el encabezado de Noviembre se colapsa solo ese grupo
    novToggle.click();
    expect(novToggle.getAttribute('aria-expanded')).toBe('false');
    expect(
      listSection.querySelector(`[data-testid="month-accordion-panel-${currentYear}-11"]`)
    ).toBeNull();
    expect(
      listSection
        .querySelector(`[data-testid="month-accordion-toggle-${currentYear}-10"]`)
        ?.getAttribute('aria-expanded')
    ).toBe('true');

    // Volver a expandir Noviembre
    novToggle.click();
    expect(novToggle.getAttribute('aria-expanded')).toBe('true');
    expect(
      listSection.querySelector(`[data-testid="month-accordion-panel-${currentYear}-11"]`)
    ).not.toBeNull();

    // Cambiar estado a Completadas: selecciona año en curso por defecto y oculta años anteriores
    setSelectValue(estadoSelect, 'completada');
    expect(state.filterYear).toBe(currentYear);
    expect(yearSelect.value).toBe(currentYear);
    expect(listSection.textContent).toContain('SOL-NOW-NOV2');
    expect(listSection.textContent).not.toContain('SOL-OLD-MAY2');

    // Cambiar Año manualmente a "Todos" permite ver completadas de años anteriores
    setSelectValue(yearSelect, '');
    expect(yearSelect.value).toBe('');
    expect(listSection.textContent).toContain('SOL-NOW-NOV2');
    expect(listSection.textContent).toContain('SOL-OLD-MAY2');

    // Cambiar estado a Canceladas: vuelve a seleccionar año en curso incluso tras interacción manual
    setSelectValue(estadoSelect, 'cancelada');
    expect(state.filterYear).toBe(currentYear);
    expect(yearSelect.value).toBe(currentYear);
    expect(listSection.textContent).toContain('SOL-NOW-OCT1');
    expect(listSection.textContent).not.toContain('SOL-OLD-MAR3');

    // Cambiar estado a En curso: selecciona "Todos" para mostrar activas de años anteriores
    setSelectValue(estadoSelect, 'en_curso');
    expect(state.filterYear).toBe('');
    expect(yearSelect.value).toBe('');
    expect(listSection.textContent).toContain('SOL-NOW-NOV1');
    expect(listSection.textContent).toContain('SOL-OLD-DIC1');

    // Filtrar por Mes = Noviembre con Todos los estados
    setSelectValue(estadoSelect, '');
    setSelectValue(monthSelect, '11');
    expect(listSection.textContent).toContain('SOL-NOW-NOV1');
    expect(listSection.textContent).toContain('SOL-NOW-NOV2');
    expect(listSection.textContent).not.toContain('SOL-NOW-OCT1');
    expect(listSection.textContent).not.toContain('SOL-OLD-DIC1');
  });

  it('suprime "Sin centro de costos", renderiza stepper interactivo de 16 etapas y agrega pestaña Requisición', () => {
    const state: ComprasViewState = createComprasState();
    state.loaded = true;
    const solConDetalle: Solicitud = {
      id: 'sol_det_1',
      codigo: 'SOL-DET001',
      tipo: 'producto',
      pasoActual: 3,
      estado: 'en_curso',
      motivoCancelacion: null,
      canceladaAt: null,
      fechaLimite: null,
      centroCosto: '',
      solicitante: {
        nombre: 'Laura Gómez',
        cargo: 'Coordinadora',
        cedula: '1020304050',
        telefono: '3001112233',
        correo: 'laura@ejemplo.com',
        empresa: 'Empresa Demo S.A.S.',
        area: 'Operaciones',
        sede: 'Sede Norte',
      },
      items: [
        {
          id: 'it_1',
          descripcion: 'Computador Portátil',
          cantidad: 2,
          motivo: 'Cargo nuevo',
          motivoDetalle: '',
          observaciones: 'RAM 16GB',
          receptores: [
            {
              unidadIndex: 0,
              mismoSolicitante: false,
              nombre: 'Carlos Pérez',
              cargo: 'Analista',
              cedula: '',
              telefono: '',
              correo: '',
              empresa: 'Empresa Demo S.A.S.',
              area: 'Contabilidad',
              sede: 'Sede Norte',
            },
          ],
        },
        {
          id: 'it_2',
          descripcion: 'Monitor 24 Pulgadas',
          cantidad: 1,
          motivo: 'Otros',
          motivoDetalle: 'Estación doble pantalla',
          observaciones: '',
          receptores: [
            {
              unidadIndex: 0,
              mismoSolicitante: true,
              nombre: 'Laura Gómez',
              cargo: 'Coordinadora',
              cedula: '1020304050',
              telefono: '3001112233',
              correo: 'laura@ejemplo.com',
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
          nota: 'Radicación inicial',
          actorNombre: 'Laura Gómez',
          fechaISO: '2026-11-10',
        },
        {
          paso: 3,
          etiqueta: 'Orden de compra',
          nota: 'OC en preparación',
          actorNombre: 'Julián Castaño',
          fechaISO: '2026-11-12',
        },
      ],
      createdAt: '2026-11-10',
    };
    const solAlterna = makeSolicitudFixture({
      id: 'sol_det_2',
      codigo: 'SOL-DET002',
      estado: 'en_curso',
      createdAt: '2026-11-11',
      solicitanteNombre: 'Elena Torres',
    });
    state.solicitudes = [solConDetalle, solAlterna];
    state.selectedSolicitudId = solConDetalle.id;

    const redraw = () => {
      render(
        renderComprasView({ state, container, session: comprasSession, onUpdate: redraw }),
        host
      );
    };
    redraw();

    const detailSection = host.querySelector('section[aria-label="Detalle de solicitud"]')!;
    expect(detailSection.textContent).not.toContain('Sin centro de costos');
    expect(detailSection.textContent).toContain('Vista solicitante: Etapa 3/9');

    // Panel de flujo interno (16 etapas) inicia contraído por defecto
    const toggleBtn = detailSection.querySelector<HTMLButtonElement>(
      '[data-testid="compras-16-stepper-toggle"]'
    )!;
    const collapseBody = detailSection.querySelector<HTMLElement>(
      '[data-testid="compras-16-stepper-body"]'
    )!;
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
    expect(toggleBtn.textContent).toContain('Flujo interno de compra (16 etapas)');
    expect(toggleBtn.textContent).toContain('19%');
    expect(toggleBtn.textContent).toContain('Ver etapas');
    expect(collapseBody.getAttribute('aria-hidden')).toBe('true');
    expect(collapseBody.hasAttribute('inert')).toBe(true);
    expect(collapseBody.classList.contains('is-open')).toBe(false);

    // Clic en el encabezado despliega el acordeón mostrando las 16 etapas y el inspector
    toggleBtn.click();
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
    expect(toggleBtn.textContent).toContain('Ocultar etapas');
    expect(collapseBody.getAttribute('aria-hidden')).toBe('false');
    expect(collapseBody.hasAttribute('inert')).toBe(false);
    expect(collapseBody.classList.contains('is-open')).toBe(true);

    // Línea de tiempo visual e interactiva de 16 etapas
    const stepper = detailSection.querySelector('[data-testid="compras-16-stepper"]')!;
    const stepBtns = stepper.querySelectorAll('button.internal-step-btn');
    expect(stepBtns).toHaveLength(16);
    expect(
      stepper.querySelector('[data-testid="internal-step-1"]')?.classList.contains('is-done')
    ).toBe(true);
    expect(
      stepper.querySelector('[data-testid="internal-step-3"]')?.classList.contains('is-active')
    ).toBe(true);
    expect(
      stepper.querySelector('[data-testid="internal-step-7"]')?.classList.contains('is-pending')
    ).toBe(true);

    // Clic en la etapa 7 actualiza el panel inspector
    stepper.querySelector<HTMLButtonElement>('[data-testid="internal-step-7"]')!.click();
    const inspector = detailSection.querySelector('[data-testid="internal-step-inspector"]')!;
    expect(inspector.textContent).toContain('Paso 7/16: Firma Gerencia');
    expect(inspector.textContent).toContain('Pendiente');
    expect(inspector.textContent).toContain('Solicitud aprobada por la gerencia');

    // Segundo clic vuelve a contraer el panel
    toggleBtn.click();
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
    expect(collapseBody.classList.contains('is-open')).toBe(false);
    expect(collapseBody.hasAttribute('inert')).toBe(true);

    // Si está desplegado y se cambia a otra solicitud, vuelve a iniciar contraído
    toggleBtn.click();
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
    const sol2Card = Array.from(
      host.querySelectorAll<HTMLButtonElement>('section[aria-label="Listado de solicitudes"] button.list-item-btn')
    ).find((b) => b.textContent?.includes('SOL-DET002'))!;
    sol2Card.click();
    expect(state.internalFlowExpanded).toBe(false);
    expect(
      host
        .querySelector('[data-testid="compras-16-stepper-toggle"]')
        ?.getAttribute('aria-expanded')
    ).toBe('false');

    // Volver a SOL-DET001 para validar pestañas y tabla de Requisición
    const sol1Card = Array.from(
      host.querySelectorAll<HTMLButtonElement>('section[aria-label="Listado de solicitudes"] button.list-item-btn')
    ).find((b) => b.textContent?.includes('SOL-DET001'))!;
    sol1Card.click();

    // Orden exacto de pestañas internas
    const tabLabels = Array.from(
      detailSection.querySelectorAll('[role="tablist"] button[role="tab"]')
    ).map((btn) => btn.textContent?.replace(/\s+/g, ' ').trim());
    expect(tabLabels).toEqual([
      'Gestión',
      'Órdenes de Compra (0)',
      'Requisición',
      'Remisiones (0)',
    ]);

    // Al abrir Requisición muestra encabezado corporativo personalizado, descarga PDF y las 7 columnas exactas
    state.empresas = [
      {
        id: 'emp_custom_req',
        nombre: 'Empresa Demo S.A.S.',
        nit: '900000001-1',
        sedes: ['Sede Norte'],
        prefijoInventario: 'EDM',
        consecutivoActual: 102,
        garantiaDefectoMeses: 24,
        activo: true,
        branding: {
          logoDataUrl: '',
          colorPrimario: '#0f766e',
          colorSecundario: '#134e4a',
        },
        formatoOrdenCompra: {
          codigo: 'EDM-OC-01',
          fecha: '2026-03-01',
          version: '02',
          pagina: '1 de 1',
        },
        formatoRequisicion: {
          codigo: 'EDM-REQ-07',
          fecha: '2026-03-05',
          version: '04',
          pagina: '1 de 2',
        },
      },
    ];

    const reqTab = Array.from(
      detailSection.querySelectorAll<HTMLButtonElement>('[role="tablist"] button[role="tab"]')
    ).find((b) => b.textContent?.trim() === 'Requisición')!;
    reqTab.click();

    const reqFormatHeader = detailSection.querySelector<HTMLElement>(
      '[data-testid="requisicion-format-header"]'
    )!;
    expect(reqFormatHeader).not.toBeNull();
    expect(reqFormatHeader.textContent).toContain('REQUISICIÓN DE COMPRA TIC');
    expect(reqFormatHeader.textContent).toContain('EDM-REQ-07');
    expect(reqFormatHeader.textContent).toContain('2026-03-05');
    expect(reqFormatHeader.textContent).toContain('04');
    expect(reqFormatHeader.textContent).toContain('1 de 2');
    expect(reqFormatHeader.getAttribute('style')).toContain('--brand-primary: #0f766e');
    expect(
      detailSection.querySelector('[data-testid="btn-download-requisicion-pdf"]')
    ).not.toBeNull();

    const reqTable = detailSection.querySelector('[data-testid="compras-requisicion-table"]')!;
    const headers = Array.from(reqTable.querySelectorAll('thead th')).map((th) =>
      th.textContent?.trim()
    );
    expect(headers).toEqual([
      '# ítem',
      'Cantidad',
      'Elemento',
      'Para quién va',
      'Cargo',
      'Motivo',
      'Observaciones',
    ]);

    const row1Cells = Array.from(reqTable.querySelectorAll('tbody tr:nth-child(1) td')).map((td) =>
      td.textContent?.trim()
    );
    expect(row1Cells).toEqual([
      '1',
      '2',
      'Computador Portátil',
      'Carlos Pérez',
      'Analista',
      'Cargo nuevo',
      'Contabilidad',
    ]);

    const row2Cells = Array.from(reqTable.querySelectorAll('tbody tr:nth-child(2) td')).map((td) =>
      td.textContent?.trim()
    );
    expect(row2Cells).toEqual([
      '2',
      '1',
      'Monitor 24 Pulgadas',
      'Laura Gómez',
      'Coordinadora',
      'Otros: Estación doble pantalla',
      'Operaciones',
    ]);
  });

  it('muestra la versión dinámica en el menú lateral y cambia automáticamente al modificar código o versión', () => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    render(
      renderPrivateShell({
        currentRoute: '#/compras',
        session: comprasSession,
        sidebarOpen: false,
        onToggleSidebar: () => {},
        onSignOut: async () => {},
        onThemeChanged: () => {},
        content: html`<p>Contenido</p>`,
      }),
      host
    );

    const sidebar = host.querySelector('#private-sidebar')!;
    const versionBadge = sidebar.querySelector('[data-testid="app-version-badge"]')!;
    expect(versionBadge).not.toBeNull();
    expect(versionBadge.textContent).toContain(APP_VERSION);
    expect(APP_VERSION).toMatch(/^v\d+\.\d+\.\d+\+[0-9a-f]{6}$/);
    expect(APP_BUILD_HASH).toMatch(/^[0-9a-f]{6}$/);
    expect(APP_BUILD_DATE).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(versionBadge.getAttribute('title')).toContain(APP_BASE_VERSION);
    expect(sidebar.lastElementChild).toBe(versionBadge);

    /* eslint-disable security/detect-non-literal-fs-filename */
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stic-dyn-ver-'));
    try {
      const srcDir = path.join(tmpRoot, 'src');
      fs.mkdirSync(srcDir, { recursive: true });
      fs.writeFileSync(path.join(tmpRoot, 'package.json'), JSON.stringify({ version: '1.1.0' }));
      fs.writeFileSync(path.join(tmpRoot, 'index.html'), '<html></html>');
      fs.writeFileSync(path.join(srcDir, 'main.ts'), 'export const a = 1;');

      const v1 = computePlatformVersion(tmpRoot);
      expect(v1.fullVersion).toMatch(/^v1\.1\.0\+[0-9a-f]{6}$/);

      // Al cambiar cualquier archivo fuente cambia el identificador dinámico de versión
      fs.writeFileSync(path.join(srcDir, 'main.ts'), 'export const a = 2;');
      const v2 = computePlatformVersion(tmpRoot);
      expect(v2.buildHash).not.toBe(v1.buildHash);
      expect(v2.fullVersion).not.toBe(v1.fullVersion);

      // Al subir package.json version refleja la nueva versión base + nuevo hash
      fs.writeFileSync(path.join(tmpRoot, 'package.json'), JSON.stringify({ version: '1.2.0' }));
      const v3 = computePlatformVersion(tmpRoot);
      expect(v3.fullVersion.startsWith('v1.2.0+')).toBe(true);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
    /* eslint-enable security/detect-non-literal-fs-filename */
  });
});
