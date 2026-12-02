import { html, render, type TemplateResult } from 'lit-html';
import type { UserSession } from '../../domain/entities/types';
import {
  canAccessAdminModule,
  getDefaultHomeRoute,
  hasPermission,
  type PermissionId,
} from '../../domain/permissions/roles';
import type { AppContainer } from '../../domain/ports/repositories';
import { renderPrivateShell, renderPublicShell } from '../components/shell';
import { applyTheme, getTheme } from '../components/theme';
import { createAdminState, renderAdminView } from '../features/admin/adminView';
import {
  createAprobacionesState,
  renderAprobacionesView,
} from '../features/aprobaciones/aprobacionesView';
import { createLoginState, renderLoginView } from '../features/auth/loginView';
import { createComprasState, renderComprasView } from '../features/compras/comprasView';
import { createInventarioState, renderInventarioView } from '../features/inventario/inventarioView';
import {
  createMantenimientoState,
  renderMantenimientoView,
} from '../features/inventario/mantenimientoView';
import {
  createPublicPortalState,
  renderPublicTrackView,
  renderPublicWizardView,
} from '../features/public-portal/publicPortalView';

export function startAppRouter(container: AppContainer, mountNode: HTMLElement): void {
  applyTheme(getTheme());

  let session: UserSession | null = null;
  let sidebarOpen = false;
  let initialized = false;

  const publicState = createPublicPortalState();
  const loginState = createLoginState();
  const comprasState = createComprasState();
  const inventarioState = createInventarioState();
  const mantenimientoState = createMantenimientoState();
  const aprobacionesState = createAprobacionesState();
  const adminState = createAdminState();

  function currentRoute(): string {
    const hash = window.location.hash || '#/';
    return hash.split('?')[0] || '#/';
  }

  function navigate(route: string): void {
    if (window.location.hash !== route) {
      window.location.hash = route;
    } else {
      draw();
    }
  }

  function renderForbidden(required: PermissionId | string): TemplateResult {
    return html`
      <section class="card stack-md" aria-labelledby="forbidden-title">
        <h1 id="forbidden-title">Acceso denegado (403)</h1>
        <p class="muted">
          Tu usuario (<strong>${session?.role ?? 'invitado'}</strong>) no cuenta con el permiso
          necesario (<span class="mono">${required}</span>) para acceder a este módulo.
        </p>
        <div>
          <a href=${session ? getDefaultHomeRoute(session.role) : '#/'} class="btn btn-primary">
            Volver a mi inicio autorizado
          </a>
        </div>
      </section>
    `;
  }

  function draw(): void {
    if (!initialized) return;
    const route = currentRoute();

    const privateRoutes: Record<
      string,
      { perm: PermissionId; renderContent: (s: UserSession) => TemplateResult }
    > = {
      '#/compras': {
        perm: 'solicitudes:view',
        renderContent: (s) =>
          renderComprasView({ state: comprasState, container, session: s, onUpdate: draw }),
      },
      '#/inventario': {
        perm: 'inventario:view',
        renderContent: (s) =>
          renderInventarioView({ state: inventarioState, container, session: s, onUpdate: draw }),
      },
      '#/inventario/mantenimiento': {
        perm: 'inventario:view',
        renderContent: (s) =>
          renderMantenimientoView({
            state: mantenimientoState,
            container,
            session: s,
            onUpdate: draw,
          }),
      },
      '#/aprobaciones': {
        perm: 'aprobaciones:decide',
        renderContent: (s) =>
          renderAprobacionesView({
            state: aprobacionesState,
            container,
            session: s,
            onUpdate: draw,
          }),
      },
      '#/admin': {
        perm: 'panel:view',
        renderContent: (s) => {
          if (!canAccessAdminModule(s)) {
            return renderForbidden('admin:* / auditoria:view');
          }
          return renderAdminView({
            state: adminState,
            container,
            session: s,
            onUpdate: draw,
            onSessionRefresh: async () => {
              session = await container.auth.getSession();
              draw();
            },
          });
        },
      },
    };

    const privateTarget = privateRoutes[route];
    if (privateTarget) {
      if (!session) {
        navigate('#/login');
        return;
      }
      const content = hasPermission(session, privateTarget.perm)
        ? privateTarget.renderContent(session)
        : renderForbidden(privateTarget.perm);

      render(
        renderPrivateShell({
          currentRoute: route,
          session,
          sidebarOpen,
          onToggleSidebar: (open) => {
            sidebarOpen = open;
            draw();
          },
          onSignOut: async () => {
            await container.auth.signOut();
            session = null;
            sidebarOpen = false;
            navigate('#/login');
          },
          onThemeChanged: draw,
          content,
        }),
        mountNode
      );
      return;
    }

    if (route === '#/login') {
      if (session) {
        navigate(getDefaultHomeRoute(session.role));
        return;
      }
      render(
        renderPublicShell({
          currentRoute: route,
          session,
          onNavigate: navigate,
          onThemeChanged: draw,
          content: renderLoginView({
            state: loginState,
            container,
            onUpdate: draw,
            onAuthenticated: async (dest) => {
              const [nextSession] = await Promise.all([
                container.auth.getSession(),
                container.catalogs.listRoles().catch(() => []),
              ]);
              session = nextSession;
              navigate(dest);
            },
          }),
        }),
        mountNode
      );
      return;
    }

    if (route === '#/consultar') {
      render(
        renderPublicShell({
          currentRoute: route,
          session,
          onNavigate: navigate,
          onThemeChanged: draw,
          content: renderPublicTrackView({ state: publicState, container, onUpdate: draw }),
        }),
        mountNode
      );
      return;
    }

    render(
      renderPublicShell({
        currentRoute: '#/',
        session,
        onNavigate: navigate,
        onThemeChanged: draw,
        content: renderPublicWizardView({ state: publicState, container, onUpdate: draw }),
      }),
      mountNode
    );
  }

  window.addEventListener('hashchange', () => draw());

  void Promise.all([
    container.auth.getSession(),
    container.catalogs.listRoles().catch(() => []),
  ]).then(([s]) => {
    session = s;
    initialized = true;
    draw();
  });
}
