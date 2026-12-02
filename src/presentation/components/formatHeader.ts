import { html, type TemplateResult } from 'lit-html';
import type { EmpresaBranding, FormatoControlCalidad } from '../../domain/entities/types';

export function renderCorporateFormatHeaderCard(options: {
  readonly title: string;
  readonly empresaNombre: string;
  readonly nit?: string;
  readonly prefijo?: string;
  readonly branding: EmpresaBranding;
  readonly formato: FormatoControlCalidad;
  readonly testId?: string;
}): TemplateResult {
  const { title, empresaNombre, nit, prefijo, branding, formato, testId } = options;
  const initials =
    prefijo?.trim() ||
    empresaNombre
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 3)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join('') ||
    'TIC';

  return html`
    <div
      class="format-preview-header"
      data-testid=${testId ?? 'corporate-format-header'}
      style=${`--brand-primary: ${branding.colorPrimario}; --brand-secondary: ${branding.colorSecundario};`}
    >
      <div class="format-preview-logo">
        ${branding.logoDataUrl
          ? html`<img src=${branding.logoDataUrl} alt=${`Logo de ${empresaNombre}`} />`
          : html`<span class="format-preview-monogram" aria-hidden="true">${initials}</span>`}
      </div>
      <div class="format-preview-identity">
        <div class="format-preview-banner">${title}</div>
        <div class="format-preview-company">
          <strong>${empresaNombre || 'Empresa sin nombre'}</strong>
          ${nit ? html`<span class="muted mono">NIT: ${nit}</span>` : ''}
        </div>
      </div>
      <dl class="format-preview-meta">
        <div>
          <dt>Código</dt>
          <dd class="mono">${formato.codigo || '—'}</dd>
        </div>
        <div>
          <dt>Fecha</dt>
          <dd class="mono">${formato.fecha || '—'}</dd>
        </div>
        <div>
          <dt>Versión</dt>
          <dd class="mono">${formato.version || '—'}</dd>
        </div>
        <div>
          <dt>Página</dt>
          <dd class="mono">${formato.pagina || '—'}</dd>
        </div>
      </dl>
    </div>
  `;
}
