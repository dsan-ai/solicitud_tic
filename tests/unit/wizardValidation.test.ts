import { render } from 'lit-html';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppContainer } from '../../src/domain/ports/repositories';
import {
  createLocalContainer,
  type StorageLike,
} from '../../src/infrastructure/adapters/local/localStore';
import { closeModal } from '../../src/presentation/components/modal';
import {
  createPublicPortalState,
  renderPublicWizardView,
  type PublicPortalState,
} from '../../src/presentation/features/public-portal/publicPortalView';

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

function setInputValue(el: HTMLInputElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function setSelectValue(el: HTMLSelectElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function setCheckboxValue(el: HTMLInputElement, checked: boolean): void {
  el.checked = checked;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('publicPortalView wizard inline validation, scroll & dynamic clear', () => {
  let host: HTMLDivElement;
  let container: AppContainer;
  let state: PublicPortalState;
  let redraw: () => void;

  beforeEach(async () => {
    host = document.createElement('div');
    document.body.appendChild(host);

    container = createLocalContainer(
      'test_wizard_val',
      createMemoryStorage(),
      createMemoryStorage()
    );
    state = createPublicPortalState();
    state.empresas = await container.catalogs.listEmpresas();
    state.centrosCosto = await container.catalogs.listCentrosCosto();
    state.equipos = await container.catalogs.listEquiposCatalogo();
    state.loadedCatalogs = true;

    redraw = () => {
      render(renderPublicWizardView({ state, container, onUpdate: redraw }), host);
    };
    redraw();
  });

  afterEach(() => {
    closeModal();
    vi.restoreAllMocks();
    host.remove();
  });

  it('muestra encabezados actualizados en inicio, Paso 1 y Paso 2 con contador dinámico y límite de 100 unidades', () => {
    const normalizedText = host.textContent?.replace(/\s+/g, ' ') ?? '';
    expect(host.querySelector('#wizard-title')?.textContent?.trim()).toBe(
      'Solicitud de compra de bienes y servicios TIC'
    );
    expect(normalizedText).toContain(
      'Completa los cuatro pasos para radicar tu requerimiento de compra al departamento de tecnología.'
    );
    expect(host.querySelector('legend')?.textContent?.trim()).toBe('¿Qué necesitas?');
    expect(normalizedText).toContain('Selecciona el tipo de solicitud para continuar');
    expect(normalizedText).toContain('Producto / Equipo');
    expect(normalizedText).toContain('Computadores, celulares, periféricos, hardware.');
    expect(normalizedText).toContain('Servicio TIC');
    expect(normalizedText).toContain('Instalación, licenciamiento, mantenimiento o materiales.');

    const continuarPaso2 = Array.from(host.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Continuar a Equipos')
    );
    continuarPaso2!.click();

    expect(state.step).toBe(2);
    expect(host.querySelector('h2')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Paso 2: ¿Qué equipos necesitas?'
    );
    expect(host.textContent?.replace(/\s+/g, ' ')).toContain(
      'Agrega todos los equipos de esta solicitud'
    );
    expect(host.querySelector('[data-testid="items-count-badge"]')?.textContent?.trim()).toBe(
      '1 ítem(s)'
    );

    const addBtn = host.querySelector<HTMLButtonElement>('[data-testid="btn-add-item"]')!;
    expect(addBtn).not.toBeNull();
    const fieldsets = host.querySelectorAll('fieldset');
    const lastFieldset = fieldsets[fieldsets.length - 1]!;
    expect(
      Boolean(lastFieldset.compareDocumentPosition(addBtn) & Node.DOCUMENT_POSITION_FOLLOWING)
    ).toBe(true);

    addBtn.click();
    expect(host.querySelector('[data-testid="items-count-badge"]')?.textContent?.trim()).toBe(
      '2 ítem(s)'
    );

    const eliminarBtn = Array.from(host.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Eliminar ítem')
    );
    eliminarBtn!.click();
    expect(host.querySelector('[data-testid="items-count-badge"]')?.textContent?.trim()).toBe(
      '1 ítem(s)'
    );

    const qtyInput = host.querySelector<HTMLInputElement>('#item-qty-0')!;
    expect(qtyInput.getAttribute('max')).toBe('100');
    setSelectValue(host.querySelector<HTMLSelectElement>('#item-desc-0')!, 'Computador Portátil');
    setInputValue(qtyInput, '100');
    expect(state.items[0]!.cantidad).toBe(100);

    // Cantidad fuera de rango (> 100) falla validación si se fuerza en estado
    state.items[0]!.cantidad = 101;
    const nextBtn = Array.from(host.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Continuar a Solicitante')
    );
    nextBtn!.click();
    expect(state.step).toBe(2);
    expect(host.querySelector('#item-qty-0')?.getAttribute('aria-invalid')).toBe('true');

    setInputValue(host.querySelector<HTMLInputElement>('#item-qty-0')!, '100');
    nextBtn!.click();
    expect(state.step).toBe(3);
  });

  it('valida inline en Paso 2, enfoca el primer campo inválido y limpia el error al corregir', () => {
    state.step = 2;
    redraw();

    const scrollSpy = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollSpy,
    });

    const nextBtn = Array.from(host.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Continuar a Solicitante')
    );
    expect(nextBtn).toBeDefined();
    nextBtn!.click();

    expect(state.step).toBe(2);
    expect(host.querySelector('[data-testid="wizard-action-alert"]')).not.toBeNull();
    const selEquipo = host.querySelector<HTMLSelectElement>('#item-desc-0');
    expect(selEquipo?.getAttribute('aria-invalid')).toBe('true');
    expect(host.querySelector('#item-desc-0-err')?.textContent).toBeTruthy();
    expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
    expect(document.activeElement).toBe(selEquipo);

    // Al seleccionar un equipo válido desaparece el error y permite avanzar
    setSelectValue(selEquipo!, 'Computador Portátil');
    expect(host.querySelector('#item-desc-0-err')).toBeNull();
    expect(host.querySelector('[data-testid="wizard-action-alert"]')).toBeNull();
    expect(selEquipo?.getAttribute('aria-invalid')).toBe('false');

    nextBtn!.click();
    expect(state.step).toBe(3);
  });

  it('al presionar "Revisar solicitud" con errores muestra alerta contextual, marca campos, hace scroll/focus y limpia dinámicamente', () => {
    state.step = 3;
    state.items[0]!.descripcion = 'Computador Portátil';
    redraw();

    const scrollSpy = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollSpy,
    });

    // Ingresar correo inválido antes de intentar enviar
    const correoInput = host.querySelector<HTMLInputElement>('#sol-correo')!;
    setInputValue(correoInput, 'correo-sin-arroba');

    const form = host.querySelector('form')!;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    // Permanece en Paso 3 y muestra alerta superior + alerta junto al botón "Revisar solicitud"
    expect(state.step).toBe(3);
    expect(host.querySelector('#wizard-error-summary')).not.toBeNull();
    const actionAlert = host.querySelector('[data-testid="wizard-action-alert"]');
    expect(actionAlert).not.toBeNull();
    expect(actionAlert?.textContent).toContain('No es posible continuar');

    // Campos obligatorios marcados en rojo (aria-invalid="true") y con mensaje específico debajo
    for (const id of [
      'sol-nombre',
      'sol-cargo',
      'sol-cedula',
      'sol-telefono',
      'sol-correo',
      'sol-empresa',
      'sol-area',
      'item-motivo-0',
    ]) {
      const fieldEl = host.querySelector(`#${id}`);
      const errEl = host.querySelector(`#${id}-err`);
      expect(fieldEl?.getAttribute('aria-invalid')).toBe('true');
      expect(errEl?.textContent?.trim().length).toBeGreaterThan(0);
    }

    // Scroll suave y foco en el primer campo inválido (#sol-nombre)
    const nombreInput = host.querySelector<HTMLInputElement>('#sol-nombre')!;
    expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
    expect(document.activeElement).toBe(nombreInput);

    // Corrección dinámica parcial: al completar nombre, solo desaparece el error de nombre
    setInputValue(nombreInput, 'Laura Gómez');
    expect(host.querySelector('#sol-nombre-err')).toBeNull();
    expect(nombreInput.getAttribute('aria-invalid')).toBe('false');
    expect(host.querySelector('#sol-cargo-err')).not.toBeNull();

    // Completar el resto de campos obligatorios y verificar limpieza total automática
    setInputValue(host.querySelector<HTMLInputElement>('#sol-cargo')!, 'Coordinadora');
    setInputValue(host.querySelector<HTMLInputElement>('#sol-cedula')!, '1020304050');
    setInputValue(host.querySelector<HTMLInputElement>('#sol-telefono')!, '3001112233');
    setInputValue(host.querySelector<HTMLInputElement>('#sol-correo')!, 'laura@empresa.example');
    setSelectValue(
      host.querySelector<HTMLSelectElement>('#sol-empresa')!,
      'Empresa Demo S.A.S.'
    );
    setInputValue(host.querySelector<HTMLInputElement>('#sol-area')!, 'Operaciones');
    setSelectValue(host.querySelector<HTMLSelectElement>('#item-motivo-0')!, 'Cargo nuevo');

    expect(host.querySelector('#wizard-error-summary')).toBeNull();
    expect(host.querySelector('[data-testid="wizard-action-alert"]')).toBeNull();
    expect(host.querySelectorAll('.field-error')).toHaveLength(0);

    // Ahora "Revisar solicitud" avanza sin bloqueos al Paso 4
    host.querySelector('form')!.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true })
    );
    expect(state.step).toBe(4);
  });

  it('omite Centro de Costos, bloquea caracteres en vivo y valida longitud de nombre/cédula/teléfono en Paso 3', () => {
    state.step = 3;
    state.items[0]!.descripcion = 'Computador Portátil';
    redraw();

    // Centro de Costos eliminado del formulario de Paso 3
    expect(host.querySelector('#sol-cc')).toBeNull();

    const nombreInput = host.querySelector<HTMLInputElement>('#sol-nombre')!;
    const cedulaInput = host.querySelector<HTMLInputElement>('#sol-cedula')!;
    const telInput = host.querySelector<HTMLInputElement>('#sol-telefono')!;

    // Bloqueo en vivo de caracteres inválidos en el DOM
    setInputValue(nombreInput, 'Juan123 @Pérez!');
    expect(nombreInput.value).toBe('Juan Pérez');
    expect(state.solicitante.nombre).toBe('Juan Pérez');

    setInputValue(cedulaInput, '10ab-20#30');
    expect(cedulaInput.value).toBe('102030');
    expect(state.solicitante.cedula).toBe('102030');

    setInputValue(telInput, '+57 (300) 111-2233');
    expect(telInput.value).toBe('573001112233');
    expect(state.solicitante.telefono).toBe('573001112233');

    // Validación de cantidad de palabras (1 palabra y 7 palabras fallan) y longitud de cédula (<5)
    setInputValue(nombreInput, 'Laura');
    setInputValue(cedulaInput, '1234');
    host.querySelector('form')!.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true })
    );

    expect(state.step).toBe(3);
    expect(host.querySelector('#sol-nombre')?.getAttribute('aria-invalid')).toBe('true');
    expect(host.querySelector('#sol-nombre-err')?.textContent).toContain('2 y 6 palabras');
    expect(host.querySelector('#sol-cedula')?.getAttribute('aria-invalid')).toBe('true');

    setInputValue(nombreInput, 'Uno Dos Tres Cuatro Cinco Seis Siete');
    expect(host.querySelector('#sol-nombre')?.getAttribute('aria-invalid')).toBe('true');
    expect(host.querySelector('#sol-nombre-err')?.textContent).toContain('2 y 6 palabras');

    // Al corregir a 4 palabras y cédula de 5 dígitos desaparece el error en vivo
    setInputValue(nombreInput, 'María José Peña López');
    setInputValue(cedulaInput, '12345');
    expect(host.querySelector('#sol-nombre-err')).toBeNull();
    expect(host.querySelector('#sol-cedula-err')).toBeNull();
  });

  it('actualiza etiquetas en Paso 3, suprime cédula del receptor, ubica Motivo/Observaciones debajo del área y abre modal de resumen en Paso 4', async () => {
    state.step = 3;
    state.items[0]!.descripcion = 'Computador Portátil';
    state.solicitante = {
      nombre: 'Laura Gómez',
      cargo: 'Coordinadora',
      cedula: '1020304050',
      telefono: '3001112233',
      correo: 'laura@empresa.example',
      empresa: 'Empresa Demo S.A.S.',
      area: 'Operaciones',
      sede: 'Sede Norte',
    };
    redraw();

    expect(host.textContent).toContain('Quien hace la solicitud');
    expect(host.querySelector('label[for="sol-correo"]')?.textContent).toContain(
      'Correo electrónico corporativo'
    );
    expect(host.querySelector('label[for="sol-area"]')?.textContent).toContain(
      'Área a la que pertenece'
    );

    const otraBtn = Array.from(host.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Otra persona')
    );
    otraBtn!.click();

    // Cédula, correo y empresa del receptor ya no existen; área manual tampoco hasta marcar la casilla
    expect(host.querySelector('#rec-ced-0-0')).toBeNull();
    expect(host.querySelector('#rec-cor-0-0')).toBeNull();
    expect(host.querySelector('#rec-emp-0-0')).toBeNull();
    expect(host.querySelector('#rec-area-0-0')).toBeNull();
    expect(host.querySelector('[data-testid="rec-area-inherited-0-0"]')?.textContent).toContain(
      'Operaciones'
    );

    // Motivo de la compra y Observaciones están ubicados debajo del bloque Área del receptor
    const areaCheckEl = host.querySelector('#rec-otra-area-0-0')!;
    const motivoSelect = host.querySelector<HTMLSelectElement>('#item-motivo-0')!;
    const obsTextarea = host.querySelector<HTMLTextAreaElement>('#item-obs-0')!;
    expect(
      Boolean(areaCheckEl.compareDocumentPosition(motivoSelect) & Node.DOCUMENT_POSITION_FOLLOWING)
    ).toBe(true);
    expect(
      Boolean(motivoSelect.compareDocumentPosition(obsTextarea) & Node.DOCUMENT_POSITION_FOLLOWING)
    ).toBe(true);

    host.querySelector('form')!.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true })
    );

    expect(state.step).toBe(3);
    expect(host.querySelector('#rec-nom-0-0')?.getAttribute('aria-invalid')).toBe('true');
    expect(host.querySelector('#rec-car-0-0')?.getAttribute('aria-invalid')).toBe('true');
    expect(host.querySelector('#item-motivo-0')?.getAttribute('aria-invalid')).toBe('true');

    // Al marcar "¿El receptor pertenece a otra área?" se habilita el campo de área obligatorio
    const otraAreaCheck = host.querySelector<HTMLInputElement>('#rec-otra-area-0-0')!;
    setCheckboxValue(otraAreaCheck, true);
    expect(host.querySelector('#rec-area-0-0')).not.toBeNull();
    expect(host.querySelector('#rec-area-0-0')?.getAttribute('aria-invalid')).toBe('true');

    // Al desmarcarlo vuelve a ocultarse y se limpia el error del área
    setCheckboxValue(otraAreaCheck, false);
    expect(host.querySelector('#rec-area-0-0')).toBeNull();
    expect(host.querySelector('#rec-area-0-0-err')).toBeNull();

    // Completar datos del receptor con área heredada, motivo y observaciones y avanzar al Paso 4
    setInputValue(host.querySelector<HTMLInputElement>('#rec-nom-0-0')!, 'Carlos Pérez');
    setInputValue(host.querySelector<HTMLInputElement>('#rec-car-0-0')!, 'Analista');
    setSelectValue(motivoSelect, 'Reemplazo por daño');
    obsTextarea.value = 'Con docking USB-C';
    obsTextarea.dispatchEvent(new Event('input', { bubbles: true }));

    host.querySelector('form')!.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true })
    );
    expect(state.step).toBe(4);

    // En Paso 4 el botón principal dice "Enviar solicitud" y abre el modal de resumen
    const openModalBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="btn-open-confirm-modal"]'
    )!;
    expect(openModalBtn.textContent?.trim()).toBe('Enviar solicitud');
    openModalBtn.click();

    const dialog = document.querySelector('dialog.modal-dialog');
    expect(dialog).not.toBeNull();
    expect(dialog!.querySelector('[data-testid="summary-modal-solicitante"]')?.textContent).toContain(
      'Laura Gómez'
    );
    const headers = Array.from(
      dialog!.querySelectorAll('[data-testid="summary-modal-table"] thead th')
    ).map((th) => th.textContent?.trim());
    expect(headers).toEqual([
      '# ítem',
      'Cantidad',
      'Elemento',
      'Para quién va',
      'Cargo',
      'Motivo',
      'Observaciones',
    ]);
    const rowCells = Array.from(
      dialog!.querySelectorAll('[data-testid="summary-modal-table"] tbody tr:first-child td')
    ).map((td) => td.textContent?.trim());
    expect(rowCells).toEqual([
      '1',
      '1',
      'Computador Portátil',
      'Carlos Pérez',
      'Analista',
      'Reemplazo por daño',
      'Operaciones',
    ]);

    // Botón Editar dentro del modal cierra el modal y regresa al Paso 3
    dialog!.querySelector<HTMLButtonElement>('[data-testid="modal-edit-solicitud-btn"]')!.click();
    expect(document.querySelector('dialog.modal-dialog')).toBeNull();
    expect(state.step).toBe(3);

    // Avanzar nuevamente a Paso 4, abrir modal y confirmar envío definitivo
    host.querySelector('form')!.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true })
    );
    expect(state.step).toBe(4);

    host.querySelector<HTMLButtonElement>('[data-testid="btn-open-confirm-modal"]')!.click();
    const confirmModal = document.querySelector('dialog.modal-dialog')!;
    const confirmBtn = confirmModal.querySelector<HTMLButtonElement>(
      '[data-testid="modal-confirm-submit-btn"]'
    )!;
    expect(confirmBtn.textContent?.trim()).toBe('Confirmar y enviar solicitud');
    confirmBtn.click();

    await vi.waitFor(() => {
      expect(state.createdResult).not.toBeNull();
      expect(document.querySelector('dialog.modal-dialog')).toBeNull();
    });

    const createdReceptor = state.createdResult!.solicitud.items[0]!.receptores[0]!;
    expect(state.createdResult!.solicitud.centroCosto).toBe('');
    expect(state.createdResult!.solicitud.items[0]!.observaciones).toBe('Con docking USB-C');
    expect(createdReceptor.cedula).toBe('');
    expect(createdReceptor.correo).toBe('');
    expect(createdReceptor.empresa).toBe('Empresa Demo S.A.S.');
    expect(createdReceptor.area).toBe('Operaciones');
  });

  it('permite ingresar área manual cuando el receptor pertenece a otra área y limpia errores al volver a "Mismo solicitante"', () => {
    state.step = 3;
    state.items[0]!.descripcion = 'Computador Portátil';
    state.solicitante = {
      nombre: 'Laura Gómez',
      cargo: 'Coordinadora',
      cedula: '1020304050',
      telefono: '3001112233',
      correo: 'laura@empresa.example',
      empresa: 'Empresa Demo S.A.S.',
      area: 'Operaciones',
      sede: 'Sede Norte',
    };
    redraw();

    const otraBtn = Array.from(host.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Otra persona')
    );
    otraBtn!.click();

    const otraAreaCheck = host.querySelector<HTMLInputElement>('#rec-otra-area-0-0')!;
    setCheckboxValue(otraAreaCheck, true);

    setInputValue(host.querySelector<HTMLInputElement>('#rec-nom-0-0')!, 'Carlos Pérez');
    setInputValue(host.querySelector<HTMLInputElement>('#rec-car-0-0')!, 'Analista');
    setSelectValue(host.querySelector<HTMLSelectElement>('#item-motivo-0')!, 'Cargo nuevo');

    host.querySelector('form')!.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true })
    );
    expect(state.step).toBe(3);
    expect(host.querySelector('#rec-area-0-0')?.getAttribute('aria-invalid')).toBe('true');

    setInputValue(host.querySelector<HTMLInputElement>('#rec-area-0-0')!, 'Contabilidad');
    expect(host.querySelector('#rec-area-0-0-err')).toBeNull();

    // También probar retorno a "Mismo solicitante"
    const mismoBtn = Array.from(host.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Mismo solicitante')
    );
    mismoBtn!.click();

    expect(host.querySelector('[data-testid="wizard-action-alert"]')).toBeNull();
    host.querySelector('form')!.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true })
    );
    expect(state.step).toBe(4);
  });
});
