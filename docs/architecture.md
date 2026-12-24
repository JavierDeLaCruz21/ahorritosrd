# Arquitectura de AhorritosRD

## Visión general

```
┌──────────────────────────── Navegador (PWA) ────────────────────────────┐
│  apps/web  ·  React 19 + Vite 7 + Tailwind 4 + React Query + Router     │
│  ┌───────────────┐   ┌─────────────────────┐   ┌─────────────────────┐  │
│  │ Pantallas     │──▶│ lib/queries.ts      │──▶│ lib/api.ts (fetch)  │  │
│  │ (páginas)     │   │ (caché + mutaciones)│   │ cookies httpOnly    │  │
│  └──────┬────────┘   └─────────────────────┘   └──────────┬──────────┘  │
│         │ usa el motor para vistas previas               │ /api/v1/*   │
└─────────┼─────────────────────────────────────────────────┼─────────────┘
          │                                                 │ mismo origen
          ▼                                                 ▼
┌─────────────────────┐                        ┌──────────────────────────┐
│ packages/shared     │◀───── importado ───────│ apps/api · Fastify 5     │
│ motor 50/30/20 puro │                        │ rutas → servicios → lib  │
│ Zod schemas + DTOs  │─────── contratos ─────▶│ Prisma 6                 │
└─────────────────────┘                        └────────────┬─────────────┘
                                                            │ SQL
                                                            ▼
                                                 ┌──────────────────────┐
                                                 │ PostgreSQL           │
                                                 │ (Neon en producción) │
                                                 └──────────────────────┘
```

- **Desarrollo:** Vite (puerto 5173) hace proxy de `/api` a la API (puerto 3000).
- **Producción:** Vercel sirve la web y reescribe `/api/*` hacia Render. La cookie
  de sesión es _first-party_ del dominio de la web, sin problemas de terceros.

## Estructura del repositorio

```
.
├── apps/
│   ├── api/                    Fastify 5 + Prisma 6 + PostgreSQL
│   │   ├── prisma/             schema.prisma, migraciones, seed.ts
│   │   ├── scripts/            local-db.ts (PostgreSQL embebido en :5433)
│   │   ├── src/
│   │   │   ├── app.ts          plugins, hooks de sesión/CSRF, errores, rutas
│   │   │   ├── env.ts          configuración validada desde el entorno
│   │   │   ├── errors.ts       AppError + códigos de error
│   │   │   ├── routes/         auth, profile, categories, fixed-expenses,
│   │   │   │                   transactions, budget, goals, reports
│   │   │   ├── services/       budget.ts (carga y orquesta el motor)
│   │   │   └── lib/            auth (hash, cookies), google (OAuth), mappers, http
│   │   ├── tests/              integración con PostgreSQL embebido (:55433)
│   │   └── Dockerfile
│   └── web/                    React 19 + Vite 7 + Tailwind 4 (PWA)
│       ├── public/             iconos PWA, favicon, robots.txt
│       ├── src/
│       │   ├── pages/          Login, Onboarding, Dashboard, Transactions,
│       │   │                   Budget, Savings, Reports, Settings, NotFound
│       │   ├── components/     AppLayout, ui, charts, sheets, Toast
│       │   ├── lib/            api, queries, format, status, icons, theme
│       │   └── index.css       tokens de diseño, tema oscuro, componentes
│       └── vite.config.ts      PWA (Workbox), proxy /api
├── packages/
│   └── shared/                 motor 50/30/20 + Zod + DTOs + utilidades
│       ├── src/                money, dates, schedule, rule, engine, simulate,
│       │                       goals, defaults, schemas, types
│       └── tests/              8 archivos / 142 pruebas
├── docs/                       ADRs, reglas de negocio, arquitectura, roadmap,
│                               capturas de pantalla
├── .github/workflows/ci.yml
├── docker-compose.yml          PostgreSQL opcional para desarrollo
├── render.yaml                 blueprint de Render para la API
├── vercel.json                 build de la web + rewrite /api/* → Render
└── pnpm-workspace.yaml
```

## Capa compartida (`packages/shared`)

| Módulo        | Contenido                                                                                                                |
| ------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `money.ts`    | Centavos enteros, `formatDop`, `parseAmountToCents`, `allocateByBps`, `round2`, `MAX_AMOUNT_CENTS`.                      |
| `dates.ts`    | `ISODate` (`YYYY-MM-DD`), claves `YYYY-MM`, `todayInSantoDomingo`, `monthRange`, `addMonthsToMonthKey`, `lastMonthKeys`. |
| `schedule.ts` | Frecuencia de pago y segmentos de quincena (`segmentsForMonth`, `segmentIndexForDate`).                                  |
| `rule.ts`     | Regla en puntos básicos: validación, reparto (`allocateIncome`), `feasibilityCheck`, formateo.                           |
| `engine.ts`   | `computeBudgetStatus(input)` — sobres, reservas, proyección, estados, alertas, sugerencias y salud.                      |
| `simulate.ts` | `simulateWhatIf` para el simulador "¿Y si…?".                                                                            |
| `goals.ts`    | Progreso de metas y aporte mensual sugerido.                                                                             |
| `defaults.ts` | Categorías predeterminadas, sugerencias de fijos del onboarding, iconos.                                                 |
| `schemas.ts`  | Esquemas Zod de todos los request/response + tipos inferidos (`schemas.test.ts`).                                        |
| `types.ts`    | DTOs de sesión, perfil, presupuesto, reportes, metas.                                                                    |

El motor es **puro**: no accede a red, reloj ni base de datos. La API lo alimenta con
datos de Prisma; la web lo usa para previsualizar el reparto en Ajustes/Onboarding y
para el simulador de Reportes.

## API (`apps/api`)

### Arranque y plugins (`src/app.ts`)

Orden deliberado: `cookie` → `helmet` → `cors` → `rate-limit` → hooks `onRequest`
(CSRF por `Origin` y carga de sesión deslizante) → `notFoundHandler` y
`errorHandler` → rutas. El manejador de errores se registra **antes** de las rutas
para que los plugins encapsulados lo hereden.

- Autenticación por plugin: cada archivo de rutas agrega
  `app.addHook('preHandler', app.requireAuth)`; `requireAuth` solo comprueba que el
  hook de sesión haya poblado `request.auth`.
- Los decoradores (`config`, `prisma`, `requireAuth`, `request.auth`) están tipados
  en `src/fastify.d.ts`.
- Errores: `AppError` (status + código + mensaje), `ZodError` → 400
  `VALIDATION_ERROR`, errores conocidos de Prisma (`P2002` → 409, `P2025` → 404,
  `P2003` → 409), errores 4xx de Fastify y `INTERNAL_ERROR` genérico para el resto.
  Formato único: `{ "error": { "code": "...", "message": "..." } }`.

### Endpoints (prefijo `/api/v1`)

| Método y ruta                                                                       | Descripción                                                                                     |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `GET /health` (también `/api/v1/health`)                                            | Health check para Render.                                                                       |
| `POST /auth/register` · `POST /auth/login` · `POST /auth/logout`                    | Sesión (201/200/204). Login rota cookie. Rate limit 20/min.                                     |
| `GET /auth/me`                                                                      | `SessionResponse` o 401.                                                                        |
| `POST /auth/change-password`                                                        | Revoca todas las sesiones y emite una nueva. `400 PASSWORD_NOT_SET` en cuentas solo-Google.     |
| `GET /auth/providers`                                                               | `{ google: boolean }` según credenciales y si la URI de retorno es aceptada por Google.         |
| `GET /auth/google` · `GET /auth/google/callback`                                    | OAuth 2.0 Authorization Code + PKCE; `state` en cookie httpOnly; emite sesión normal.           |
| `GET /profile` · `PATCH /profile`                                                   | Perfil (ingreso, frecuencia, regla). `PATCH` devuelve `SessionResponse`.                        |
| `POST /onboarding/complete`                                                         | Crea/actualiza perfil, fijos iniciales, primera meta y aporte inicial del ahorro previo.        |
| `GET/POST /categories` · `PATCH/DELETE /categories/:id`                             | Categorías; `?month=` añade `spentThisMonthCents`; DELETE 409 `CATEGORY_IN_USE`.                |
| `GET/POST /fixed-expenses` · `PATCH/DELETE /fixed-expenses/:id`                     | Fijos; `?month=` añade `paidThisMonth`, `paidTransactionId`, `paidDate`.                        |
| `GET/POST /transactions` · `GET/PATCH/DELETE /transactions/:id`                     | Listado paginado (`month`, `from`, `to`, `type`, `bucket`, `categoryId`, `q`, `page`, `limit`). |
| `POST /transactions` con `fixedExpenseId`                                           | Paga un gasto fijo (un solo pago por mes y fijo).                                               |
| `GET /budget/status?month=`                                                         | `{ status, goals, byCategory, fixedExpenses }`.                                                 |
| `GET/POST /goals` · `GET/PATCH/DELETE /goals/:id`                                   | Metas (`status` opcional; por defecto no archivadas).                                           |
| `POST /goals/:id/contributions` · `DELETE /goals/:id/contributions/:contributionId` | Aportes (el POST devuelve la meta actualizada).                                                 |
| `GET /reports/monthly?months=6&endMonth=`                                           | Historial de 1 a 24 meses.                                                                      |

### Verificación en dos pasos (`routes/two-factor.ts`)

| Método y ruta                              | Descripción                                                                                               |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| `GET /auth/2fa/status`                     | `{ enabled, enabledAt, recoveryCodesRemaining }` de la sesión actual.                                     |
| `POST /auth/2fa/setup`                     | Re-autentica (`currentPassword` o ventana de Google) y genera un secreto TOTP pendiente con `otpauthUri`. |
| `POST /auth/2fa/enable`                    | Confirma el primer código TOTP, activa 2FA y devuelve 10 códigos de recuperación (una sola vez).          |
| `POST /auth/2fa/disable`                   | Re-autentica, borra secreto, códigos y desafíos.                                                          |
| `POST /auth/2fa/recovery-codes/regenerate` | Re-autentica y reemplaza el lote de códigos de recuperación.                                              |
| `POST /auth/2fa/verify`                    | Completa el login con cookie `ahorritosrd_2fa` usando un código TOTP; rota la sesión.                     |
| `POST /auth/2fa/verify-recovery`           | Igual, usando un código de recuperación de un solo uso.                                                   |
| `POST /auth/2fa/cancel`                    | Descarta el desafío de login y limpia la cookie.                                                          |

Con 2FA activo, `POST /auth/login` responde `{ twoFactorRequired: true, challengeTtlSeconds: 300 }`
sin emitir sesión y `GET /auth/google/callback` redirige a `/login?twoFactor=1` sin
emitir sesión (conserva `returnTo` en el desafío). Los errores propios son
`TWO_FACTOR_CHALLENGE_EXPIRED`, `TWO_FACTOR_CHALLENGE_INVALID`,
`TWO_FACTOR_TOO_MANY_ATTEMPTS` (429), `INVALID_TWO_FACTOR_CODE`,
`INVALID_RECOVERY_CODE`, `REAUTH_REQUIRED` (403), `INVALID_CURRENT_PASSWORD` (400),
`TWO_FACTOR_ALREADY_ENABLED` (409) y `TWO_FACTOR_SETUP_REQUIRED` (409).
`TOTP_ENCRYPTION_KEY` es obligatoria para arrancar. Detalle en
[ADR 0008](adr/0008-verificacion-dos-pasos-totp.md).

### Persistencia (Prisma)

`User` → `Session`, `Profile` (1‑1), `Category`, `FixedExpense`, `Transaction`,
`Goal` → `GoalContribution`. Convenciones:

- Dinero en `Int` (centavos), fechas de negocio en `DATE`, enums de PostgreSQL para
  sobre, tipo de categoría/movimiento, frecuencia, modo de regla y estado de meta.
- `User.googleId` es único y nullable; `User.passwordHash` es nullable para cuentas
  creadas solo con Google. `UserDTO` expone `hasPassword` y `googleLinked`.
- `Transaction.bucket` es la instantánea del sobre; `Transaction.fixedExpenseId`
  enlaza el pago de un fijo (`onDelete: SetNull`).
- `GoalContribution.isInitial` (por defecto `false`) marca el ahorro previo declarado
  en el onboarding: suma a `savedCents` de la meta, pero se excluye de
  `contributedThisMonthCents`, del sobre de Ahorro y de los reportes mensuales.
- `Category` única por `(userId, type, name)`; `FixedExpense.category` y
  `Transaction.category` con `onDelete: Restrict` (la API valida antes y devuelve
  `CATEGORY_IN_USE`).
- `User.twoFactorEnabledAt`, `User.twoFactorSecretCiphertext` (AES-256-GCM,
  `v1.iv.tag.ct` en base64url) y `User.twoFactorLastUsedStep`; `Session.reauthenticatedAt`
  (ventana de 5 min para acciones sensibles); `TwoFactorChallenge` (hash SHA-256 del
  token, `attempts`/`maxAttempts`, `expiresAt` y `returnTo`); `RecoveryCode` (hash
  Argon2id y `usedAt`). Ambos modelos nuevos se borran en cascada con el usuario.
- Todas las consultas de negocio filtran por `userId`.

## Web (`apps/web`)

- **Enrutado** (`src/App.tsx`): `/login` (público; redirige si hay sesión),
  `/onboarding` (solo sesión sin completar), y bajo `RequireAuth` + `AppLayout`:
  `/`, `/movimientos`, `/presupuesto`, `/ahorro`, `/reportes`, `/ajustes` (con
  `?tab=perfil|regla|categorias|apariencia|seguridad|opinion`; `opinion` solo existe
  cuando la encuesta de satisfacción está visible). `*` → 404.
  Las pantallas internas se cargan con `React.lazy` + `Suspense`.
- **Estado del servidor:** React Query (`lib/queries.ts`) con `staleTime` de 30 s,
  reintentos solo para errores de red/5xx y claves `qk.*`. Las mutaciones invalidan
  las consultas afectadas (presupuesto, metas, transacciones, categorías…).
- **Sesión:** `useSession()` consulta `GET /auth/me`; un 401 significa "sin sesión"
  y los guards redirigen conservando `location.state.from` para volver tras login.
- **2FA en la web:** `LoginPage` muestra un paso de verificación (código TOTP o
  código de recuperación) cuando `/auth/login` responde `twoFactorRequired` o cuando
  Google redirige a `/login?twoFactor=1`; `useTwoFactorVerify` completa la sesión y
  respeta `returnTo`. En Ajustes › Seguridad, `components/TwoFactorSettings.tsx`
  dibuja el QR en el cliente con `qrcode` a partir de `otpauthUri`, muestra la clave
  manual, permite copiar/descargar los códigos de recuperación y pide
  re-autenticación con contraseña (modal) o con Google (`mode=reauth`, vuelta con
  `?reauth=1`).
- **Ahorro previo en el onboarding:** `pages/OnboardingPage.tsx` pregunta si la
  persona ya tiene ahorro previo (paso final). Con «Sí» pide monto y datos de una
  meta obligatoria, valida que el monto no supere la meta y envía
  `hasPriorSavings: true` con `goal.initialContributionCents`; el botón secundario
  «Cambiar a “No tengo ahorro previo” / Configurar después» cambia la respuesta a
  «No» y permite continuar sin meta. Con «No» la primera meta es opcional.
- **Diseño:** tokens CSS en `src/index.css` (canvas, surface, ink, muted, line,
  colores por sobre), tema oscuro con la clase `.dark` en `<html>` (sin destello
  gracias a un script inline en `index.html`) y utilidades de componente (`.card`,
  `.btn`, `.field`, `.chip`, `.tabular`…). `cn()` usa `tailwind-merge`.
- **Layout** (`components/AppLayout.tsx`): sidebar en escritorio (`lg+`), barra
  superior y navegación inferior en móvil, botón flotante "Nuevo movimiento",
  aviso de conexión perdida (`online`/`offline`), scroll al inicio al cambiar de
  ruta y host del `TransactionSheet` para el alta rápida desde cualquier pantalla.
- **Gráficas:** propias con CSS/SVG (`components/charts.tsx`): anillo de sobres,
  columnas mensuales y línea de tasa de ahorro. Sin librería de gráficas.
- **PWA:** `vite-plugin-pwa` con `generateSW` + Workbox (precache del shell, fuente
  Manrope y assets; fallback de navegación a `index.html` excepto `/api/*`). El
  registro lo hace `lib/appUpdate.ts` (`injectRegister: false`) para controlar el
  aviso de actualización interno: consulta `/version.json` sin caché y, si hay una
  versión nueva, muestra `components/AppUpdateDialog.tsx` con el cambio de versión, las
  mejoras y el botón «Actualizar». El build publica `/version.json` con la versión
  de `apps/web/package.json` y `LATEST_RELEASE`; Vercel lo sirve con
  `Cache-Control: no-store`. Hasta la 1.1 el service worker usa `skipWaiting` para
  rescatar instalaciones 1.0; desde la 1.2 espera el mensaje `SKIP_WAITING` que
  envía el botón. Las respuestas de la API **no se cachean** para no persistir
  datos financieros en el navegador. Con la app instalada y sin red se muestra el
  shell y el aviso de offline; las acciones requieren conexión.
- **Instalación de la PWA:** `lib/pwa.ts` captura `beforeinstallprompt` y expone el
  estado con `useSyncExternalStore`; `components/InstallPrompt.tsx` muestra una
  pregunta propia (una vez cada 7 días en móvil/tablet, sin interrumpir si se está
  escribiendo) y lanza el instalador nativo en Android/Chrome. En iOS/iPadOS y
  navegadores integrados muestra una guía paso a paso; en Android dentro de apps como
  WhatsApp o Instagram ofrece «Abrir en Chrome» mediante una URL `intent://`
  (`buildChromeIntentUrl`) y «Copiar enlace» como alternativa si la app bloquea el
  salto. Desde Ajustes › Apariencia y desde el login también se puede reabrir. El
  manifest incluye capturas y accesos directos, y el service worker no precarga las
  capturas del instalador.
- **Encuesta de satisfacción:** reglas puras en `packages/shared/src/survey.ts`
  (constantes `SURVEY_RULES`, elegibilidad y estado local). `lib/survey.ts` persiste
  el estado por usuario en `localStorage` (`ahorritosrd-feedback-v1:<userId>`:
  días de visita, último día, cooldown y «Ya respondí»), expone `useFeedbackSurvey()`
  con `useSyncExternalStore` y consulta `/goals` y `/transactions?limit=1` solo
  cuando ya se cumple la parte local, para confirmar al menos un movimiento o meta.
  `components/AppLayout.tsx` registra una visita por día calendario de Santo Domingo.
  `components/FeedbackSurvey.tsx` pinta el aviso descartable del tablero (con
  cooldown de 14 días al cerrar y ocultamiento permanente al marcar «Ya respondí») y
  `SettingsPage` añade la pestaña «Opinión» solo si está visible. La URL se lee de
  `VITE_FEEDBACK_SURVEY_URL` o de `SURVEY_LINK` en `lib/brand.ts`; debe ser `https`
  y, si está vacía, no se muestra nada.
- **Novedades de versión:** `lib/release-info.ts` define `LATEST_RELEASE` (versión,
  resumen y mejoras visibles; en la 1.2 conserva las mejoras presentadas en la 1.1:
  2FA, ahorro previo y encuesta) y las utilidades puras de versión/validación;
  `lib/releases.ts` añade `CURRENT_APP_VERSION` (inyectada por Vite) y la clave
  `ahorritosrd-release-seen` en `localStorage` (guarda una firma de versión y contenido,
  de modo que una corrección del anuncio vuelve a mostrarse una vez).
  `components/ReleaseShowcase.tsx` es
  el contenido visual compartido (portada con marca de agua, salto de versión
  opcional y lista de mejoras; la encuesta solo se lista si hay URL configurada) y
  `components/ReleaseNotes.tsx` el cartel del login. `components/BrandFooter.tsx`
  muestra el botón «v1.2 · Novedades» en login, onboarding, app y 404, y por defecto
  (`autoShowRelease`) abre el cartel una vez por versión y dispositivo. Al cerrarlo
  se guarda la versión vista; al publicar una versión nueva se actualizan las versiones
  del monorepo, `apps/web/package.json` y `LATEST_RELEASE`. El aviso de actualización
  de la PWA es interno y no se anuncia como novedad. `components/InstallPrompt.tsx` no
  abre su diálogo automático si ya hay otro diálogo visible; `AppUpdateDialog` espera a
  que no haya otro diálogo para presentar el aviso de actualización.
- **Accesibilidad y móvil:** áreas táctiles de ~44 px, `aria-label` en botones de
  icono, diálogos con `role="dialog"`, foco visible, `prefers-reduced-motion`
  respetado desde CSS, `viewport-fit=cover` y utilidad `.safe-bottom`.
- **Marca de desarrollador:** `components/BrandFooter.tsx` muestra al final de login,
  onboarding, layout principal y 404 el crédito «Desarrollado por JavxDev · © JavxDev.
  Todos los derechos reservados.». Los enlaces de WhatsApp (`wa.me/18295592331`) e
  Instagram (`@javxdev21`) están activos en `lib/brand.ts` (`SOCIAL_LINKS`) y se
  muestran como botones circulares con `target="_blank"` y
  `rel="noopener noreferrer"`.

## Seguridad (resumen)

Ver [ADR 0004](adr/0004-sesiones-opacas-httponly.md),
[ADR 0007](adr/0007-google-oauth-authorization-code.md) y
[ADR 0008](adr/0008-verificacion-dos-pasos-totp.md). Puntos clave: cookie
httpOnly `SameSite=Lax` + `Secure` en producción, token opaco con hash SHA-256 en
base de datos, rotación en login, sesión deslizante de 30 días, Argon2id, revocación
total al cambiar contraseña, Google OAuth 2.0 Authorization Code + PKCE con `state`
y correo verificado, 2FA TOTP con secreto cifrado AES-256-GCM, ventana ±30 s,
anti-replay, desafío de 5 min / 5 intentos y códigos de recuperación Argon2id de un
solo uso, re-autenticación para acciones sensibles, verificación de `Origin` en
mutaciones, CORS con allowlist, helmet, rate limit global y estricto en auth, cuerpo
máximo de 100 KB, y respuestas de error sin detalles internos.

## Entornos y despliegue

| Entorno    | Base de datos                                                                         | API                                                                                  | Web                                                                                                 |
| ---------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| Local      | PostgreSQL embebido (`pnpm db:local`, puerto 5433) o `docker compose up -d db` (5432) | `pnpm --filter @ahorritosrd/api dev` (3000)                                          | `pnpm --filter @ahorritosrd/web dev` (5173)                                                         |
| Pruebas    | PostgreSQL embebido propio (puerto 55433, base recreada por corrida)                  | `app.inject()` (sin puerto)                                                          | —                                                                                                   |
| Producción | Neon PostgreSQL (`aws-us-east-2`): `ep-wispy-band-bo4i1r88`                           | Render (Docker, `apps/api/Dockerfile`) · `https://ahorritosrd-api-7scz.onrender.com` | Vercel (raíz del repo, `vercel.json`, rewrite `/api/*` → Render) · `https://ahorritosrd.vercel.app` |

El contenedor de la API ejecuta `prisma migrate deploy` al arrancar y luego
`node dist/index.js`. Variables de la API: `DATABASE_URL`, `APP_ORIGIN`,
`NODE_ENV=production`, `COOKIE_SECURE=true`, `SESSION_TTL_DAYS`, `LOG_LEVEL`,
`PORT` (lo inyecta Render), `TOTP_ENCRYPTION_KEY` (obligatoria), y, para Google OAuth,
`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` y `GOOGLE_REDIRECT_URI` (opcional). La web
no necesita variables obligatorias: la URL de la API vive en el rewrite de
`vercel.json` (raíz del repo). La única variable opcional de la web es
`VITE_FEEDBACK_SURVEY_URL` (URL `https` pública de Google Forms para la encuesta de
satisfacción; si falta o está vacía, la encuesta no se muestra).

## Pruebas

- **`packages/shared`** (Vitest, 153 pruebas): reglas, reparto, viabilidad, motor
  (mes en curso/pasado/futuro, reservas, ahorro, alertas, sugerencias, salud),
  simulador, metas, quincenas, dinero, fechas y esquemas Zod (incluido el contrato
  del ahorro previo del onboarding), además de las reglas de elegibilidad y estado
  local de la encuesta de satisfacción.
- **`apps/api`** (Vitest + `app.inject()`, 106 pruebas): 2FA TOTP (vectores RFC 6238,
  cifrado AES-256-GCM, ventana ±30 s, replay, límite de intentos, recuperación de un
  solo uso, re-autenticación con contraseña y con Google), auth y sesiones, Google
  OAuth (con `fetch` simulado: creación, vinculación, state, errores, conflicto y open
  redirect), perfil, onboarding (ahorro previo como aporte inicial, meta obligatoria,
  validaciones y flujo sin meta), categorías, gastos fijos, movimientos (incluye pagos
  de fijos, validaciones y aislamiento entre usuarios), presupuesto, metas y reportes.
  `globalSetup` levanta PostgreSQL embebido, recrea `ahorritosrd_test` y aplica las
  migraciones reales; las pruebas no necesitan Docker.
- **Web:** `tsc --noEmit` + `vite build` (incluye generación del service worker).
- **Lint:** ESLint 9 flat config (TypeScript + reglas clásicas de React Hooks).

## Decisiones relacionadas

- [ADR 0001 — Monorepo y motor compartido](adr/0001-monorepo-y-motor-compartido.md)
- [ADR 0002 — Dinero en centavos enteros](adr/0002-dinero-en-centavos-enteros.md)
- [ADR 0003 — Regla 50/30/20 y diagnóstico](adr/0003-regla-50-30-20-y-diagnostico.md)
- [ADR 0004 — Sesiones opacas httpOnly](adr/0004-sesiones-opacas-httponly.md)
- [ADR 0005 — Mes calendario y quincenas](adr/0005-mes-calendario-y-quincenas.md)
- [ADR 0006 — Gastos compartidos fuera de la v1](adr/0006-gastos-compartidos-fuera-de-v1.md)
- [ADR 0007 — Google OAuth Authorization Code + PKCE](adr/0007-google-oauth-authorization-code.md)
- [ADR 0008 — Verificación en dos pasos (TOTP) con desafío temporal](adr/0008-verificacion-dos-pasos-totp.md)
- [Reglas de negocio](business-rules.md)
