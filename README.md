# SolicitudTIC — Compras e Inventario TIC

Plataforma web modular en **HTML5 semántico + TypeScript estricto + CSS modular** para la gestión integral del ciclo *Procure-to-Pay* (solicitudes, órdenes de compra, aprobaciones, pagos, remisiones) e Inventario de Activos TIC (*ITAM*: ciclo de vida, centros de costos, garantías, depreciación lineal, mantenimientos y actas PDF/Excel).

## Demo en vivo (GitHub Pages)

- **URL pública:** https://dsan-ai.github.io/solicitud_tic/

La versión publicada en GitHub Pages se compila en modo local (`VITE_DATA_ADAPTER=local`): todos los datos de demostración se inicializan y persisten de forma aislada en el `localStorage` del navegador de cada persona que prueba la plataforma.

## Guía rápida para probadores

### 1. Portal público (`#/` y `#/consultar`)

- **Radicar solicitud (`#/`):** asistente de 4 pasos para solicitudes de producto/equipo o servicio TIC con generación automática de código y PIN de consulta.
- **Consultar estado (`#/consultar`):** seguimiento público sin exposición de datos sensibles usando código y PIN:
  - `SOL-DEMO001` — PIN: `4821`
  - `SOL-DEMO002` — PIN: `7394`

### 2. Acceso interno (`#/login`)

En `#/login` la plataforma muestra directamente la tabla de cuentas demo con el botón **Usar cuenta** para probar cada rol RBAC:

| Rol | Correo | Clave Demo |
| --- | --- | --- |
| `admin` | `admin.demo@ejemplo.local` | `DemoAdmin#2026` |
| `compras` | `compras.demo@ejemplo.local` | `DemoCompras#2026` |
| `soporte_tic` | `soporte.demo@ejemplo.local` | `DemoSoporte#2026` |
| `aprobador` | `aprobador.demo@ejemplo.local` | `DemoAproba#2026` |
| `consulta` | `consulta.demo@ejemplo.local` | `DemoConsulta#2026` |

## Arquitectura y separación de responsabilidades

El proyecto sigue **Arquitectura Hexagonal (Puertos y Adaptadores)** para desacoplar la lógica de negocio del motor de persistencia:

- `src/domain/`: Entidades, matriz de permisos RBAC (`roles.ts`), reglas de ciclo de vida (pasos `1..16` de solicitudes, pasos `8..21` de OC y estados ITAM) y cálculos financieros (IVA `0 %` y `19 %`, depreciación lineal y garantías).
- `src/application/`: Validación de entradas con **Zod**, utilidades criptográficas (`crypto.getRandomValues` / `SHA-256`) y guardias de autorización RBAC.
- `src/infrastructure/`:
  - `adapters/local/localStore.ts`: Adaptador local con datos sintéticos ficticios para pruebas inmediatas sin servidor externo.
  - `adapters/supabase/supabaseContainer.ts`: Adaptador PostgreSQL + Supabase Auth (JWT) + Row Level Security (RLS) + RPC pública sin fuga de PII.
  - `documents/`: Exportación a **Excel (`exceljs`)** y **PDF (`pdf-lib`)** cargados bajo demanda (*lazy-loading*).
- `src/presentation/`: Vistas en HTML5 semántico + `lit-html` (escape automático anti-XSS), diálogos `<dialog>` nativos, diseño responsivo *mobile-first* y accesibilidad **WCAG 2.1 AA**.
- `database/migrations/`: Migraciones SQL estándar PostgreSQL, políticas RLS y función RPC `track_solicitud_public`.

## Ejecución local rápida (sin base de datos externa)

```bash
npm install
npm run dev
```

Al iniciar en modo local (`VITE_DATA_ADAPTER=local`), la aplicación carga datos sintéticos de demostración (empresas ficticias, una solicitud de ejemplo `SOL-DEMO001` con PIN `4821` y cuentas demo para los 5 roles en `#/login`).

## Comandos de calidad y pruebas

```bash
npm run typecheck   # Compilación estricta TypeScript (strict: true)
npm run lint        # ESLint + plugin de seguridad (prohíbe innerHTML / eval)
npm run test        # Suite de pruebas unitarias e integración con Vitest
npm run build       # Compilación de producción en dist/
```

## Migración a Supabase / PostgreSQL

1. Crea un proyecto gratuito en Supabase (o levanta entorno local con `supabase start`).
2. Ejecuta en orden los archivos SQL de `database/migrations/001_*.sql` a `010_*.sql`.
3. Crea los usuarios del personal TIC en **Supabase Auth** y asigna su `role_id` en `public.user_profiles`.
4. Copia `.env.example` a `.env` y configura:
   ```env
   VITE_DATA_ADAPTER=supabase
   VITE_SUPABASE_URL=https://TU-PROYECTO.supabase.co
   VITE_SUPABASE_ANON_KEY=tu-clave-anon-publica
   ```
5. Ejecuta `npm run build` o `npm run dev`.

## Publicación segura en GitHub

1. **Nunca** subas archivos `.env`, llaves privadas (`.pem`, `.key`), `SUPABASE_SERVICE_ROLE_KEY`, exportaciones reales (`.xlsx`, `.pdf`), dumps de BD ni prototipos heredados con credenciales.
2. Verifica `.gitignore` antes del primer `git add`.
3. Crea un repositorio en GitHub (preferiblemente **Privado** si despliegas con Cloudflare Pages/Vercel, o **Público** si usas GitHub Pages gratuito sin datos reales).
4. En GitHub **Settings → Code security**, activa *Secret scanning*, *Push protection* y *Dependabot*.
5. En **Settings → Secrets and variables → Actions**, registra `VITE_SUPABASE_ANON_KEY` (Secret) y `VITE_SUPABASE_URL` / `VITE_DATA_ADAPTER` (Variables).
6. Haz push a `main`: el workflow `.github/workflows/ci.yml` validará tipos, linting, pruebas y build antes del despliegue.
