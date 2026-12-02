import { html, type TemplateResult } from 'lit-html';
import {
  APP_BASE_VERSION,
  APP_BUILD_DATE,
  APP_BUILD_HASH,
  APP_VERSION,
} from '../../config/version';
import type { UserSession } from '../../domain/entities/types';
import {
  canAccessAdminModule,
  getRoleDefinition,
  hasPermission,
} from '../../domain/permissions/roles';
import { getTheme, toggleTheme } from './theme';

export function renderPublicShell(options: {
  readonly currentRoute: string;
  readonly session: UserSession | null;
  readonly onNavigate: (route: string) => void;
  readonly onThemeChanged: () => void;
  readonly content: TemplateResult;
}): TemplateResult {
  const { currentRoute, session, onNavigate, onThemeChanged, content } = options;
  const theme = getTheme();

  return html`
    <div class="public-shell">
      <header class="top-header">
        <a
          href="#/"
          class="brand"
          @click=${(e: Event) => {
            e.preventDefault();
            onNavigate('#/');
          }}
        >
          <span class="brand-mark" aria-hidden="true">ST</span>
          <span>
            <span class="brand-title">SolicitudTIC</span>
            <span class="brand-sub">Portal de Compras e Inventario TIC</span>
          </span>
        </a>
        <nav class="header-actions" aria-label="Navegación pública">
          <a
            href="#/"
            class="btn btn-sm ${currentRoute === '#/' ? 'btn-primary' : 'btn-ghost'}"
            aria-current=${currentRoute === '#/' ? 'page' : 'false'}
          >
            Nueva Solicitud
          </a>
          <a
            href="#/consultar"
            class="btn btn-sm ${currentRoute === '#/consultar' ? 'btn-primary' : 'btn-ghost'}"
            aria-current=${currentRoute === '#/consultar' ? 'page' : 'false'}
          >
            Consultar Estado
          </a>
          <a
            href=${session ? '#/compras' : '#/login'}
            class="btn btn-sm btn-secondary"
          >
            ${session ? 'Ir al Panel TIC' : 'Acceso Personal TIC'}
          </a>
          <button
            type="button"
            class="btn btn-sm btn-ghost"
            aria-label=${theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
            @click=${() => {
              toggleTheme();
              onThemeChanged();
            }}
          >
            ${theme === 'dark' ? 'Tema Claro' : 'Tema Oscuro'}
          </button>
        </nav>
      </header>
      <main id="main-content" class="public-main" tabindex="-1">${content}</main>
    </div>
  `;
}

export function renderPrivateShell(options: {
  readonly currentRoute: string;
  readonly session: UserSession;
  readonly sidebarOpen: boolean;
  readonly onToggleSidebar: (open: boolean) => void;
  readonly onSignOut: () => Promise<void>;
  readonly onThemeChanged: () => void;
  readonly content: TemplateResult;
}): TemplateResult {
  const {
    currentRoute,
    session,
    sidebarOpen,
    onToggleSidebar,
    onSignOut,
    onThemeChanged,
    content,
  } = options;

  const theme = getTheme();
  const roleLabel = getRoleDefinition(session.role).label;

  const navItems: Array<{ href: string; label: string; visible: boolean }> = [
    { href: '#/compras', label: 'Compras y Solicitudes', visible: hasPermission(session, 'solicitudes:view') },
    { href: '#/inventario', label: 'Inventario TIC', visible: hasPermission(session, 'inventario:view') },
    {
      href: '#/inventario/mantenimiento',
      label: 'Mantenimiento',
      visible: hasPermission(session, 'inventario:view'),
    },
    {
      href: '#/aprobaciones',
      label: 'Aprobaciones',
      visible: hasPermission(session, 'aprobaciones:decide'),
    },
    {
      href: '#/admin',
      label: 'Parametrización y Auditoría',
      visible: canAccessAdminModule(session),
    },
  ];

  return html`
    <div class="app-shell">
      <header class="top-header app-shell-header">
        <div class="header-actions">
          <button
            type="button"
            class="btn btn-sm btn-secondary mobile-menu-btn"
            aria-label="Abrir menú de navegación"
            aria-expanded=${sidebarOpen ? 'true' : 'false'}
            aria-controls="private-sidebar"
            @click=${() => onToggleSidebar(!sidebarOpen)}
          >
            Menú
          </button>
          <a href="#/compras" class="brand">
            <span class="brand-mark" aria-hidden="true">ST</span>
            <span>
              <span class="brand-title">SolicitudTIC</span>
              <span class="brand-sub">${session.nombre} · ${roleLabel}</span>
            </span>
          </a>
        </div>
        <div class="header-actions">
          <a href="#/" class="btn btn-sm btn-ghost">Portal Público</a>
          <button
            type="button"
            class="btn btn-sm btn-ghost"
            aria-label=${theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
            @click=${() => {
              toggleTheme();
              onThemeChanged();
            }}
          >
            ${theme === 'dark' ? 'Tema Claro' : 'Tema Oscuro'}
          </button>
          <button
            type="button"
            class="btn btn-sm btn-danger"
            @click=${async () => onSignOut()}
          >
            Cerrar sesión
          </button>
        </div>
      </header>

      <div
        class="sidebar-backdrop ${sidebarOpen ? 'is-open' : ''}"
        @click=${() => onToggleSidebar(false)}
      ></div>

      <aside id="private-sidebar" class="sidebar ${sidebarOpen ? 'is-open' : ''}">
        <nav class="sidebar-nav" aria-label="Módulos del sistema">
          ${navItems
            .filter((item) => item.visible)
            .map(
              (item) => html`
                <a
                  href=${item.href}
                  class="nav-link"
                  aria-current=${currentRoute === item.href ? 'page' : 'false'}
                  @click=${() => onToggleSidebar(false)}
                >
                  ${item.label}
                </a>
              `
            )}
        </nav>
        <div
          class="sidebar-footer"
          data-testid="app-version-badge"
          aria-label="Versión de la plataforma"
          title=${`Versión ${APP_BASE_VERSION} · Compilación ${APP_BUILD_HASH} (${APP_BUILD_DATE})`}
        >
          <span>Versión</span>
          <span class="badge badge-neutral mono">${APP_VERSION}</span>
        </div>
      </aside>

      <main id="main-content" class="main-content" tabindex="-1">${content}</main>
    </div>
  `;
}
