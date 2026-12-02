import { html, type TemplateResult } from 'lit-html';
import { loginSchema } from '../../../application/schemas/validation';
import type { AppContainer } from '../../../domain/ports/repositories';
import { getDefaultHomeRoute } from '../../../domain/permissions/roles';
import { renderInputField } from '../../components/fields';
import { showToast } from '../../components/toast';

export interface LoginViewState {
  correo: string;
  password: string;
  loading: boolean;
  errorMsg: string;
  fieldErrors: Record<string, string>;
  demoUsers: ReadonlyArray<{ correo: string; role: string; passwordHint: string }>;
  demoLoaded: boolean;
}

export function createLoginState(): LoginViewState {
  return {
    correo: '',
    password: '',
    loading: false,
    errorMsg: '',
    fieldErrors: {},
    demoUsers: [],
    demoLoaded: false,
  };
}

export function renderLoginView(options: {
  readonly state: LoginViewState;
  readonly container: AppContainer;
  readonly onUpdate: () => void;
  readonly onAuthenticated: (redirectRoute: string) => Promise<void>;
}): TemplateResult {
  const { state, container, onUpdate, onAuthenticated } = options;

  if (container.mode === 'local' && !state.demoLoaded && container.auth.listDemoUsers) {
    state.demoLoaded = true;
    void container.auth.listDemoUsers().then((list) => {
      state.demoUsers = list;
      onUpdate();
    });
  }

  async function handleSubmit(e: Event): Promise<void> {
    e.preventDefault();
    state.errorMsg = '';
    state.fieldErrors = {};

    const parsed = loginSchema.safeParse({
      correo: state.correo,
      password: state.password,
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        state.fieldErrors[key] = issue.message;
      }
      onUpdate();
      return;
    }

    state.loading = true;
    onUpdate();
    try {
      const session = await container.auth.signIn(parsed.data.correo, parsed.data.password);
      state.password = '';
      showToast(`Bienvenido, ${session.nombre}`, 'ok');
      await onAuthenticated(getDefaultHomeRoute(session.role));
    } catch (err) {
      state.errorMsg = err instanceof Error ? err.message : 'Error de autenticación.';
      state.loading = false;
      onUpdate();
    }
  }

  return html`
    <section aria-labelledby="login-heading" class="stack-md">
      <div class="card">
        <h1 id="login-heading">Acceso para personal TIC y usuarios autorizados</h1>
        <p class="muted">
          Inicia sesión con tu cuenta corporativa. Todos los módulos privados verifican sesión y
          permisos por rol.
        </p>

        ${state.errorMsg
          ? html`<div class="alert alert-danger" role="alert">${state.errorMsg}</div>`
          : ''}

        <form class="stack-md" novalidate @submit=${handleSubmit}>
          ${renderInputField({
            id: 'login-correo',
            label: 'Correo corporativo',
            type: 'email',
            required: true,
            autocomplete: 'username',
            value: state.correo,
            placeholder: 'usuario@empresa.example',
            error: state.fieldErrors.correo,
            onInput: (val) => {
              state.correo = val;
            },
          })}

          ${renderInputField({
            id: 'login-password',
            label: 'Contraseña',
            type: 'password',
            required: true,
            autocomplete: 'current-password',
            value: state.password,
            placeholder: 'Mínimo 8 caracteres',
            error: state.fieldErrors.password,
            onInput: (val) => {
              state.password = val;
            },
          })}

          <div class="row-actions">
            <button type="submit" class="btn btn-primary" ?disabled=${state.loading}>
              ${state.loading ? 'Verificando...' : 'Ingresar al sistema'}
            </button>
            <a href="#/" class="btn btn-secondary">Volver al Portal Público</a>
          </div>
        </form>
      </div>

      ${container.mode === 'local' && state.demoUsers.length > 0
        ? html`
            <section class="card-subtle stack-sm" aria-labelledby="demo-accounts-title">
              <h2 id="demo-accounts-title">Cuentas de demostración (solo modo local)</h2>
              <p class="muted">
                Estas credenciales sintéticas solo existen en el adaptador local para probar cada rol
                RBAC. No existen en producción ni en Supabase.
              </p>
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Rol</th>
                      <th>Correo</th>
                      <th>Clave Demo</th>
                      <th>Acción</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${state.demoUsers.map(
                      (u) => html`
                        <tr>
                          <td><span class="badge badge-info">${u.role}</span></td>
                          <td class="mono">${u.correo}</td>
                          <td class="mono">${u.passwordHint}</td>
                          <td>
                            <button
                              type="button"
                              class="btn btn-sm btn-secondary"
                              @click=${() => {
                                state.correo = u.correo;
                                state.password = u.passwordHint;
                                state.fieldErrors = {};
                                state.errorMsg = '';
                                onUpdate();
                              }}
                            >
                              Usar cuenta
                            </button>
                          </td>
                        </tr>
                      `
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          `
        : ''}
    </section>
  `;
}
