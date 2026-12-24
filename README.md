# AhorritosRD

**Tu sueldo en tres sobres.** Una PWA de finanzas personales que aplica la regla
**50/30/20** al día a día de jóvenes que viven solos en República Dominicana:
pesos dominicanos (RD$), salario quincenal y gastos fijos que no siempre caben en
el 50 % de Necesidades.

> React 19 · Vite 7 · Tailwind CSS 4 · Fastify 5 · Prisma 6 · PostgreSQL · TypeScript · PWA

<p>
  <img src="docs/screenshots/inicio.png" width="270" alt="Tablero: tu mes en tres sobres, disponible del mes, puedes gastar hoy y alertas" />
  <img src="docs/screenshots/presupuesto.png" width="270" alt="Presupuesto: regla de reparto, ciclo de cobro quincenal y sobres" />
  <img src="docs/screenshots/ahorro.png" width="270" alt="Ahorro: sobre de ahorro del mes y metas" />
</p>
<p>
  <img src="docs/screenshots/reportes.png" width="270" alt="Reportes: KPIs, gasto por sobre y tasa de ahorro" />
  <img src="docs/screenshots/movimientos.png" width="270" alt="Movimientos: lista agrupada por día con filtros y búsqueda" />
  <img src="docs/screenshots/ajustes-regla.png" width="270" alt="Ajustes: regla 50/30/20 editable con diagnóstico de viabilidad" />
</p>

## Pruébala

- **En vivo:** <https://ahorritosrd.vercel.app>
- **API:** <https://ahorritosrd-api-7scz.onrender.com>
- **Código:** <https://github.com/JavierDeLaCruz21/ahorritosrd>

No hay cuenta demo compartida: cada persona crea su propia cuenta desde
**Regístrate gratis** y empieza con sus datos reales (el onboarding pide ingreso,
ciclo de pago, gastos fijos, si ya tienes ahorro previo y tu primera meta). El
registro solo necesita nombre, correo y una contraseña de al menos 8 caracteres.

Para desarrollo local, `pnpm db:seed` sigue creando una cuenta de ejemplo
(`demo@ahorritosrd.app` / `demo1234`) con 6 meses de movimientos realistas, 5 gastos
fijos de necesidad, 2 metas de ahorro y categorías propias; ese seed no se ejecuta en
producción.

## El problema

Las apps de gastos suelen decirte **en qué** gastaste, no **cuánto deberías** gastar
en cada cosa. Y las reglas genéricas ignoran dos realidades dominicanas:

1. Buena parte de los salarios se cobran **quincenalmente** (día 15 y último día).
2. En Santo Domingo, alquiler + servicios + transporte fácilmente superan la mitad
   del sueldo de alguien que vive solo.

AhorritosRD convierte tu ingreso neto mensual en **tres sobres** —Necesidades, Deudas
y Ahorro y deudas— y te dice, con tus números reales, cuánto llevas en cada uno,
cuánto puedes gastar hoy y qué hacer si tu regla no cabe.

## La regla 50/30/20 de AhorritosRD

| Sobre               | % por defecto | Qué entra                                                                                      |
| ------------------- | ------------- | ---------------------------------------------------------------------------------------------- |
| **Necesidades**     | 50 %          | Vivienda, servicios, supermercado, transporte, salud, seguros, cuotas mínimas de deudas.       |
| **Deudas**          | 30 %          | Pago de deudas y gastos personales: tarjetas, préstamos, cuotas, delivery, salidas, streaming… |
| **Ahorro y deudas** | 20 %          | Aportes a metas de ahorro, fondo de emergencia y pagos extra a deudas.                         |

Lo que hace propia a la lógica financiera:

- **Ingreso base adaptable.** En el mes en curso se presupuesta con
  `max(ingreso esperado del perfil, ingresos ya registrados)`: si aún no cobras, se
  usan tus sobres esperados; si entra un bono o freelance, los sobres crecen.
- **Gastos fijos reservados.** Un fijo activo sin pagar ya está **apartado** dentro
  de su sobre (`committedCents`): no es dinero gastado, pero reduce tu disponible y
  cuenta para el % usado. Pagarlo crea un movimiento vinculado; se permite un solo
  pago por fijo y mes.
- **El ahorro nunca se marca en rojo.** Si aportaste menos de lo previsto, queda
  «En observación» (`WATCH`), con una alerta y una sugerencia de cuánto apartar. En
  el mes en curso se compara contra el ritmo esperado según lo cobrado
  (`asignado × min(1, recibido / base) × 0.8`), no contra el 100 % del mes.
- **Semáforo con proyección.** Necesidades y Deudas pasan a «Ojo» (`WATCH`) en el
  mes en curso al 80 % usado o si la proyección al cierre supera el sobre. En meses
  cerrados, terminar dentro del sobre es haber cumplido. Salud general:
  `GOOD` / `AT_RISK` / `CRITICAL`.
- **Diagnóstico de viabilidad (`feasibilityCheck`).** Si tus fijos de necesidad no
  caben en el 50 %, AhorritosRD calcula una **regla sugerida**: sube Necesidades justo
  lo necesario, recorta **primero Deudas** y **protege el ahorro en ≥ 20 %** siempre
  que sea posible. Si los fijos superan tu ingreso, lo dice de frente. La regla solo
  se guarda como `ADJUSTED` si difiere de 50/30/20; el botón «Restablecer 50/30/20»
  la devuelve a `STRICT`.
- **Lectura quincenal.** El cálculo oficial es mensual, pero la interfaz muestra la
  quincena en curso, los días que quedan del ciclo de cobro y la referencia de cada
  sobre por quincena (mitad del sobre).
- **«Puedes gastar hoy».** Reparte lo disponible de Necesidades y Deudas entre los
  días que quedan del mes, descontando ya los fijos reservados.
- **Simulador «¿Y si…?».** Proyecta cuánto ahorrarías recortando Necesidades y/o
  Deudas a 6, 12 o 24 meses. Se calcula en el navegador con el mismo motor.

Las reglas completas, con fórmulas y códigos de alerta, están en
[`docs/business-rules.md`](docs/business-rules.md).

## Funcionalidades

- **Acceso con correo o Google:** registro e inicio de sesión con contraseña
  (Argon2id) y «Continuar con Google» (OAuth 2.0 Authorization Code + PKCE). Cada
  cuenta ve solo sus propios datos. Las cuentas de Google pueden vincularse a una
  cuenta local con el mismo correo verificado.
- **Verificación en dos pasos (TOTP):** opcional por cuenta y compatible con Google
  Authenticator, Microsoft Authenticator, Authy y otras apps estándar. Al activarla
  recibes 10 códigos de recuperación de un solo uso; cada código TOTP sirve una vez,
  vale 30 s con ±30 s de tolerancia y el secreto se guarda cifrado con AES-256-GCM.
  Funciona con cuentas de correo y de Google, y las acciones sensibles (activar,
  desactivar, regenerar) piden re-autenticación.
- **Onboarding en 5 pasos:** ingreso y ciclo de pago → gastos fijos frecuentes →
  diagnóstico de viabilidad en vivo → plan en tres sobres → ahorro previo y primera
  meta. Si declaras ahorro previo, pides el monto y una meta obligatoria donde se
  registra como aporte inicial (no cuenta como ahorro del mes); puedes cambiarlo a
  «No tengo ahorro previo» y continuar sin meta. Aplica igual con correo o Google.
- **Tablero:** saludo contextual, anillo de los tres sobres, «Puedes gastar hoy»,
  alertas y sugerencias accionables, avance de metas, fijos por pagar y últimos
  movimientos.
- **Movimientos:** alta rápida desde cualquier pantalla (gasto, ingreso o aporte),
  lista infinita agrupada por día, navegación por mes, filtros por tipo y sobre,
  búsqueda con debounce, edición y eliminación. Pagar un gasto fijo desde el
  movimiento lo deja vinculado al fijo.
- **Presupuesto:** regla vigente, ingreso base y recibido, ciclo de cobro, tarjetas
  por sobre con gasto, reservado, disponible y gasto diario seguro, desglose por
  categoría y gestión de gastos fijos (pagar, deshacer pago, editar, pausar).
- **Ahorro:** metas con monto, fecha límite opcional e icono; aportes con historial
  (incluido el aporte inicial del ahorro previo, marcado como tal y sin contar para
  el ahorro del mes), eliminación de aportes, sugerencia de aporte mensual para
  llegar a tiempo, fondo de emergencia sugerido (3 meses de tus gastos fijos de
  necesidad) y archivado.
- **Reportes:** rangos de 6 y 12 meses, KPIs del periodo, gasto vs. meta por sobre,
  tasa de ahorro mes a mes, detalle mensual por sobre y categoría, y simulador
  «¿Y si…?».
- **Ajustes con pestañas enlazables (`?tab=`):** perfil, regla 50/30/20 con
  diagnóstico en vivo, categorías (predeterminadas y propias por sobre), apariencia
  (claro/oscuro), seguridad (cambio de contraseña, verificación en dos pasos, acceso
  con Google, cuenta y cierre de sesión) y, cuando la encuesta está activa, «Opinión».
- **Encuesta de satisfacción (opcional):** se muestra como aviso descartable en el
  tablero y como pestaña «Opinión» en Ajustes solo si hay una URL `https` de Google
  Forms configurada (`VITE_FEEDBACK_SURVEY_URL` al compilar o `SURVEY_LINK` en
  `apps/web/src/lib/brand.ts`), la cuenta tiene al menos 3 días desde el registro,
  visitas en 3 días distintos (hora de Santo Domingo) y algún movimiento o meta.
  «Ahora no» aplica un cooldown de 14 días y «Ya respondí» la oculta de forma
  permanente en ese dispositivo; el estado se guarda solo en `localStorage` por
  usuario. Preguntas recomendadas para el formulario: satisfacción general,
  facilidad de uso, probabilidad de recomendar y qué le gustaría mejorar, sin pedir
  datos financieros sensibles.
- **PWA instalable con pregunta de instalación:** manifest con iconos, capturas y
  accesos directos, service worker con precache del shell y aviso de actualización.
  En Android/Chrome la app pregunta si quieres instalarla y lanza el instalador nativo;
  en iPhone/iPad explica los pasos «Compartir → Añadir a pantalla de inicio»; en
  navegadores integrados (WhatsApp, Instagram, Facebook...) explica que el icono va al
  menú de apps del teléfono o tablet: en Android ofrece **Abrir en Chrome** (o copiar el
  enlace) para instalar allí, y en iOS invita a abrirlo en Safari. La pregunta se muestra
  sola una vez cada 7 días y también se puede abrir desde el login y desde Ajustes ›
  Apariencia. Las respuestas de la API **no** se
  cachean; sin conexión se muestra el shell y un aviso, y las acciones requieren red.
- **Aviso de actualización de la PWA:** al publicar una versión nueva, las pestañas
  abiertas y las apps instaladas detectan `/version.json` (generado por el build con
  la versión de `apps/web/package.json` y las novedades de `LATEST_RELEASE`, servido
  sin caché) al arrancar, al volver a primer plano, al recuperar conexión y cada 5
  minutos. `lib/appUpdate.ts` registra el service worker y `components/AppUpdateDialog.tsx`
  muestra el salto de versión (por ejemplo `v1.2 → v1.3`), las funciones nuevas y el
  botón **Actualizar**, que activa el worker pendiente y recarga la app. «Más tarde»
  deja un aviso compacto con el mismo botón. Desde la 1.2 el service worker espera esa
  confirmación; hasta la 1.1 usaba `skipWaiting` para que las instalaciones 1.0, sin
  aviso, pudieran actualizarse al abrir la app. Al publicar una versión hay que
  actualizar las versiones del monorepo, `apps/web/package.json` y `LATEST_RELEASE`.
- **Novedades de versión (v1.2 actual):** al abrir la app o la web (login, onboarding,
  tablero y 404) por primera vez después de una versión nueva se muestra un cartel
  visual con la marca de agua del número de versión, el resumen y las mejoras
  principales. En la 1.2 se anuncian las mejoras visibles que ya presentó la 1.1
  (verificación en dos pasos, ahorro previo y encuesta); el aviso interno de
  actualización de la PWA no se anuncia en el cartel. Se recuerda la edición de
  novedades vista en `localStorage` (`ahorritosrd-release-seen`, con la versión y una
  firma del contenido) para mostrarlo una sola vez por versión y dispositivo, y también
  una vez si se corrige el anuncio de una versión ya publicada; puede reabrirse con el
  botón «v1.2 · Novedades» del pie de página en login, onboarding, app y 404. Las
  novedades se definen en `apps/web/src/lib/release-info.ts` y el contenido visual compartido con el aviso de
  actualización está en `components/ReleaseShowcase.tsx`.
- **Diseño:** mobile-first y responsive (navegación inferior en móvil, barra lateral
  en escritorio), modo oscuro sin destello, tipografía Manrope, foco visible,
  `prefers-reduced-motion` respetado y gráficas propias en CSS/SVG.
- **Marca de desarrollador:** pie de página con la marca de agua «Desarrollado por
  JavxDev · © JavxDev. Todos los derechos reservados.» en login, onboarding, la app y
  la pantalla 404. Los botones circulares de WhatsApp (`wa.me/18295592331`) e
  Instagram (`@javxdev21`) abren el perfil en una pestaña nueva.

## Stack y arquitectura

| Capa                         | Tecnología                                                                      | Por qué                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Motor financiero y contratos | TypeScript puro + Zod (`packages/shared`)                                       | Una sola fuente de verdad para API, web y pruebas; 153 pruebas unitarias.      |
| API                          | Node 22 + Fastify 5 + Prisma 6 (`apps/api`)                                     | Rápido, tipado y explícito; validación Zod, DTOs y manejo de errores uniforme. |
| Base de datos                | PostgreSQL (Neon en producción)                                                 | Dinero en centavos enteros (`Int`), fechas de negocio `DATE`, enums.           |
| Web                          | React 19 + Vite 7 + Tailwind CSS 4 + TanStack Query + React Router (`apps/web`) | PWA ligera, caché de servidor clara y carga diferida por ruta.                 |
| Pruebas                      | Vitest + `app.inject()` + PostgreSQL embebido                                   | Sin Docker ni base externa para correr la suite completa.                      |
| Despliegue                   | Render (API en Docker) + Vercel (web) + Neon                                    | Cookies first-party vía rewrite `/api/*`.                                      |

```
┌──────────────────────── Navegador (PWA) ────────────────────────┐
│  apps/web · React 19 + Vite + Tailwind + React Query + Router   │
│   pantallas ──▶ lib/queries.ts ──▶ lib/api.ts (fetch, cookies)  │
└───────────────┬─────────────────────────────────┬───────────────┘
                │ importa el motor               │ /api/v1/*  (mismo origen)
                ▼                                 ▼
     ┌─────────────────────┐          ┌──────────────────────────┐
     │ packages/shared     │◀────────▶│ apps/api · Fastify 5     │
     │ motor 50/30/20 puro │ contratos│ rutas → servicios → lib  │
     │ Zod + DTOs + utils  │          │ Prisma 6                 │
     └─────────────────────┘          └────────────┬─────────────┘
                                                   │ SQL
                                                   ▼
                                        ┌──────────────────────┐
                                        │ PostgreSQL           │
                                        └──────────────────────┘
```

- En desarrollo, Vite hace proxy de `/api` a la API (`http://localhost:3000`).
- En producción, Vercel sirve la web y reescribe `/api/*` hacia Render, así la
  cookie de sesión es _first-party_ del dominio de la web.

```
apps/
  api/      Fastify 5 + Prisma 6 + PostgreSQL (rutas, servicios, lib, tests, Dockerfile)
  web/      React 19 + Vite 7 + Tailwind 4 (pages, components, lib, PWA)
packages/
  shared/   money, dates, schedule, rule (feasibilityCheck), engine, simulate, goals,
            defaults, schemas Zod y DTOs
docs/       arquitectura, reglas de negocio, roadmap, ADRs y capturas
```

Más detalle en [`docs/architecture.md`](docs/architecture.md).

## Seguridad

- **Sesiones opacas:** cookie `httpOnly` + `SameSite=Lax` (+ `Secure` en
  producción) con token aleatorio; en la base de datos solo se guarda su hash
  SHA-256. Sesión deslizante de 30 días, rotación del token en login y revocación
  total al cambiar la contraseña.
- **Contraseñas con Argon2id** (`@node-rs/argon2`); en login con correo inexistente
  se verifica un hash dummy para no filtrar qué cuentas existen.
- **Google OAuth 2.0:** Authorization Code + PKCE (S256) en el backend, `state` en
  cookie httpOnly, canje del código y consulta de `userinfo` del lado servidor,
  correo verificado obligatorio y vinculación por correo. Google solo sustituye la
  verificación de identidad: la sesión sigue siendo opaca y revocable.
- **Verificación en dos pasos (TOTP):** secreto de 160 bits cifrado con AES-256-GCM
  (`TOTP_ENCRYPTION_KEY`), comprobación en tiempo constante con ventana ±30 s y
  protección contra replay; códigos de recuperación hasheados con Argon2id y de un
  solo uso; desafío de login de 5 min en cookie `httpOnly` con máximo 5 intentos;
  re-autenticación (contraseña actual o Google OAuth) para activar, desactivar o
  regenerar códigos.
- **CSRF:** las peticiones mutantes con cabecera `Origin` deben venir de un origen
  permitido (`APP_ORIGIN`); CORS con `credentials` y la misma allowlist.
- **Rate limiting:** 300 req/min global y 20 req/min en `/auth/*`; helmet; cuerpo
  máximo de 100 KB; respuestas de error sin detalles internos.
- **Validación y aislamiento:** todos los cuerpos y queries pasan por Zod; cada
  consulta de negocio filtra por `userId` (un recurso ajeno responde 404).

Ver [ADR 0004](docs/adr/0004-sesiones-opacas-httponly.md),
[ADR 0007](docs/adr/0007-google-oauth-authorization-code.md) y
[ADR 0008](docs/adr/0008-verificacion-dos-pasos-totp.md).

## Cómo ejecutarlo en local

**Requisitos:** Node.js 22 o superior y pnpm 12 (`corepack enable`). No necesitas
Docker ni instalar PostgreSQL: el proyecto levanta un **PostgreSQL embebido** en el
puerto 5433 con sus datos en `.data/pg` (ignorado por git).

```powershell
pnpm install
# Crea la configuración local a partir del ejemplo:
Copy-Item apps/api/.env.example apps/api/.env   # macOS/Linux: cp apps/api/.env.example apps/api/.env
pnpm db:generate
pnpm dev
```

`pnpm dev` compila `@ahorritosrd/shared` y levanta a la vez el PostgreSQL embebido
(`:5433`), el motor en modo watch, la API (`:3000`) y la web (`:5173`). Espera a ver
`[db] PostgreSQL listo` y, **la primera vez**, en otra terminal:

```powershell
pnpm db:deploy
```

Luego abre <http://localhost:5173> y crea tu cuenta con **Regístrate gratis** (o
inicia sesión si ya tienes una). Si quieres datos de ejemplo locales, ejecuta
opcionalmente `pnpm db:seed` y entra con `demo@ahorritosrd.app` / `demo1234`; esa
cuenta solo existe en tu base local. Para detener todo, `Ctrl+C` en ambas terminales.

Para habilitar **Continuar con Google** en local, crea un ID de cliente OAuth 2.0
(tipo «Aplicación web») en Google Cloud Console, autoriza la URI
`http://localhost:5173/api/v1/auth/google/callback` y define `GOOGLE_CLIENT_ID` y
`GOOGLE_CLIENT_SECRET` (opcionalmente `GOOGLE_REDIRECT_URI`) en `apps/api/.env`.
Sin credenciales el botón se muestra deshabilitado con un aviso. Google solo admite
HTTPS o `localhost`/`127.0.0.1` como redirección: abriendo la app por una IP LAN en
HTTP el botón también aparece deshabilitado; para probar Google en el móvil usa un
túnel HTTPS o el despliegue en Vercel.

<details>
<summary>Alternativa: PostgreSQL propio con Docker</summary>

```powershell
docker compose up -d db
# apps/api/.env → DATABASE_URL="postgresql://postgres:password@localhost:5432/ahorritosrd?schema=public"
pnpm db:deploy
pnpm db:seed
pnpm dev   # (puedes omitir db:local si ya tienes el PostgreSQL de Docker)
```

</details>

### Variables de entorno (API)

Todas viven en `apps/api/.env` (ver `apps/api/.env.example`). La web no necesita
variables obligatorias: en desarrollo usa el proxy de Vite y en producción el rewrite de
`vercel.json`. La encuesta de satisfacción es opcional y la única variable de la web:
`VITE_FEEDBACK_SURVEY_URL` (ver [Encuesta de satisfacción](#encuesta-de-satisfacción-web-opcional)).

| Variable               | Por defecto                             | Descripción                                                                     |
| ---------------------- | --------------------------------------- | ------------------------------------------------------------------------------- |
| `DATABASE_URL`         | — (obligatoria)                         | Cadena de conexión PostgreSQL.                                                  |
| `PORT`                 | `3000`                                  | Puerto HTTP de la API.                                                          |
| `HOST`                 | `0.0.0.0`                               | Interfaz de escucha.                                                            |
| `NODE_ENV`             | `development`                           | `development` \| `test` \| `production`.                                        |
| `APP_ORIGIN`           | `http://localhost:5173`                 | Orígenes permitidos para CORS y verificación de `Origin` (separados por coma).  |
| `GOOGLE_CLIENT_ID`     | vacío                                   | Cliente OAuth 2.0 de Google (opcional; junto con el secreto habilita el botón). |
| `GOOGLE_CLIENT_SECRET` | vacío                                   | Secreto del cliente OAuth 2.0 de Google (opcional).                             |
| `GOOGLE_REDIRECT_URI`  | `${origen}/api/v1/auth/google/callback` | URI de redirección autorizada en Google Cloud (opcional).                       |
| `COOKIE_SECURE`        | `true` en producción                    | Fuerza cookies solo por HTTPS.                                                  |
| `COOKIE_DOMAIN`        | vacío                                   | Dominio opcional de la cookie.                                                  |
| `SESSION_TTL_DAYS`     | `30`                                    | Duración de la sesión deslizante en días.                                       |
| `LOG_LEVEL`            | `info` (`silent` en test)               | Nivel de logs de Pino.                                                          |
| `RATE_LIMIT_DISABLED`  | `false`                                 | Solo para pruebas: desactiva el rate limit.                                     |

Para la verificación en dos pasos, `TOTP_ENCRYPTION_KEY` es **obligatoria**: una clave
de 32 bytes en base64 (44 caracteres) o 64 caracteres hexadecimales que cifra los
secretos TOTP con AES-256-GCM. Genérala con
`node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` y no la
cambies sin volver a activar el 2FA de las cuentas existentes. Si falta o es inválida,
la API no arranca.

### Encuesta de satisfacción (web, opcional)

La encuesta está desactivada mientras no haya URL. Para activarla:

1. Crea el formulario público en Google Forms con preguntas de satisfacción general,
   facilidad de uso, probabilidad de recomendar (0–10) y qué le gustaría mejorar;
   evita pedir nombres de bancos, montos, contraseñas o cualquier dato financiero.
2. Copia el enlace público `https://docs.google.com/forms/...` en la variable de
   compilación `VITE_FEEDBACK_SURVEY_URL` (en Vercel: Project Settings → Environment
   Variables) o, como alternativa, en `SURVEY_LINK` de
   `apps/web/src/lib/brand.ts`. Solo se aceptan enlaces `https`.
3. Vuelve a desplegar la web. Si un enlace no es `https` o está vacío, no se muestra
   ni el aviso del tablero ni la pestaña «Opinión».

Condiciones para mostrarla: cuenta con **≥ 3 días** desde el registro, visitas en
**≥ 3 días distintos** (zona horaria de Santo Domingo) y **≥ 1 movimiento o meta**.
La actividad se consulta al servidor solo cuando ya se cumplen las condiciones
locales. «Ahora no» en el tablero inicia un cooldown de **14 días**; «Ya respondí»
(desde el tablero o Ajustes › Opinión) la oculta de forma permanente en ese
dispositivo. El estado local es por usuario (`ahorritosrd-feedback-v1:<userId>` en
`localStorage`) y no se envía al servidor.

### Scripts de la raíz

| Script                              | Qué hace                                                           |
| ----------------------------------- | ------------------------------------------------------------------ |
| `pnpm dev`                          | Compila `shared` y levanta DB embebida + shared watch + API + web. |
| `pnpm dev:api`                      | Solo DB embebida + API (útil si la web corre aparte).              |
| `pnpm db:local`                     | PostgreSQL embebido en `:5433` (datos en `.data/pg`).              |
| `pnpm db:generate`                  | Genera el cliente Prisma.                                          |
| `pnpm db:deploy`                    | Aplica las migraciones pendientes.                                 |
| `pnpm db:migrate`                   | Crea una migración nueva en desarrollo.                            |
| `pnpm db:seed`                      | (Re)crea la cuenta de ejemplo local con 6 meses de datos.          |
| `pnpm test`                         | Compila `shared` y corre todas las pruebas (shared + API).         |
| `pnpm test:unit`                    | Solo las pruebas del motor 50/30/20.                               |
| `pnpm typecheck`                    | `tsc --noEmit` en todo el monorepo.                                |
| `pnpm lint`                         | ESLint 9 (flat config) en todo el monorepo.                        |
| `pnpm build`                        | Build de producción de los tres paquetes.                          |
| `pnpm format` / `pnpm format:check` | Prettier.                                                          |

## Pruebas y calidad

```powershell
pnpm test         # 153 pruebas del motor (shared) + 106 de integración (API)
pnpm typecheck
pnpm lint
pnpm build
```

- **`packages/shared`** (153 pruebas): dinero en centavos, fechas y zonas horarias,
  quincenas, regla y reparto, `feasibilityCheck`, motor 50/30/20 (mes en curso,
  pasado y futuro; reservas de fijos; ahorro; alertas; sugerencias; salud),
  simulador, metas y esquemas Zod.
- **`apps/api`** (106 pruebas de integración con `app.inject()`): 2FA TOTP (vectores
  RFC 6238, cifrado AES-256-GCM, ventana ±30 s, replay, límite de intentos,
  recuperación de un solo uso, re-autenticación con contraseña y con Google), auth,
  sesiones,
  Google OAuth (con `fetch` simulado), CSRF, perfil y onboarding (incluido el ahorro
  previo como aporte inicial y su validación), categorías, gastos
  fijos, movimientos (incluido el pago de fijos y el aislamiento entre usuarios),
  presupuesto, metas, aportes y reportes.
  El `globalSetup` de Vitest levanta su propio PostgreSQL embebido en `:55433`,
  recrea `ahorritosrd_test` y aplica las migraciones reales; no requiere Docker.
- **Web:** `tsc --noEmit` + `vite build` (incluye la generación del service worker).
- **CI:** [`.github/workflows/ci.yml`](.github/workflows/ci.yml) corre instalación
  congelada, generación de Prisma, build de shared, pruebas, lint, build de la web y
  typecheck en cada push y pull request a `main`.

Flujo verificado en navegador: registro → onboarding completo de 5 pasos (con ahorro
previo o cambiando a «No tengo ahorro previo» sin meta) → tablero;
alta, edición y borrado de movimientos; creación y borrado de categorías; regla con
diagnóstico y regla sugerida; cambio de tema; cierre de sesión.

## API REST (resumen)

Prefijo `/api/v1`. Errores uniformes: `{ "error": { "code": "...", "message": "..." } }`.
La lista completa con parámetros está en
[`docs/architecture.md#endpoints-prefijo-apiv1`](docs/architecture.md#endpoints-prefijo-apiv1).

| Recurso             | Endpoints                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Salud               | `GET /health` (también fuera de `/api/v1`)                                                                                                                                                                                                                                                                                                                                                                              |
| Auth                | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/change-password`, `GET /auth/providers`, `GET /auth/google`, `GET /auth/google/callback`, `GET /auth/2fa/status`, `POST /auth/2fa/setup`, `POST /auth/2fa/enable`, `POST /auth/2fa/disable`, `POST /auth/2fa/recovery-codes/regenerate`, `POST /auth/2fa/cancel`, `POST /auth/2fa/verify`, `POST /auth/2fa/verify-recovery` |
| Perfil y onboarding | `GET/PATCH /profile`, `POST /onboarding/complete`                                                                                                                                                                                                                                                                                                                                                                       |
| Categorías          | `GET/POST /categories`, `PATCH/DELETE /categories/:id`                                                                                                                                                                                                                                                                                                                                                                  |
| Gastos fijos        | `GET/POST /fixed-expenses`, `PATCH/DELETE /fixed-expenses/:id`                                                                                                                                                                                                                                                                                                                                                          |
| Movimientos         | `GET/POST /transactions`, `GET/PATCH/DELETE /transactions/:id`                                                                                                                                                                                                                                                                                                                                                          |
| Presupuesto         | `GET /budget/status?month=YYYY-MM`                                                                                                                                                                                                                                                                                                                                                                                      |
| Metas               | `GET/POST /goals`, `GET/PATCH/DELETE /goals/:id`, `POST /goals/:id/contributions`, `DELETE /goals/:id/contributions/:contributionId`                                                                                                                                                                                                                                                                                    |
| Reportes            | `GET /reports/monthly?months=6&endMonth=YYYY-MM`                                                                                                                                                                                                                                                                                                                                                                        |

## Despliegue

La topología recomendada es **Neon** (PostgreSQL) + **Render** (API en Docker) +
**Vercel** (web). La configuración ya está en el repositorio.

**Instancia publicada:**

- **Web (PWA):** <https://ahorritosrd.vercel.app>
- **API:** <https://ahorritosrd-api-7scz.onrender.com> (salud en `/api/v1/health`)
- **Base de datos:** Neon PostgreSQL en `aws-us-east-2` (Ohio), con las migraciones
  aplicadas
- **Repositorio:** <https://github.com/JavierDeLaCruz21/ahorritosrd>

Cada persona crea su propia cuenta desde **Regístrate gratis** o con **Continuar con
Google** (las credenciales de Google OAuth ya están configuradas en Render); no hay
cuenta demo en producción. Al entrar desde el teléfono, la web pregunta si quieres
instalar AhorritosRD como app: en Android lanza el instalador del navegador y en
iPhone/iPad muestra los pasos «Compartir → Añadir a pantalla de inicio». También está
disponible en Ajustes › Apariencia.

1. **Neon:** crea un proyecto y copia su cadena de conexión directa (añade
   `?sslmode=require` si no viene incluida).
2. **Render:** _New → Blueprint_ y selecciona el repositorio. Render detecta
   [`render.yaml`](render.yaml) y construye `apps/api/Dockerfile` (contexto: raíz del
   repo). Define:
   - `DATABASE_URL`: la cadena de Neon.
   - `APP_ORIGIN`: la URL pública de la web en Vercel (p. ej.
     `https://ahorritosrd.vercel.app`; si usas dominio propio, separa los orígenes con
     coma). Puedes ajustarla después de crear el proyecto en Vercel.
   - El contenedor ejecuta `prisma migrate deploy` al arrancar y expone
     `GET /api/v1/health` como health check.
3. **Vercel:** importa el repositorio **sin cambiar el Root Directory** (raíz del
   repo). [`vercel.json`](vercel.json) instala con pnpm, compila `shared` + `web`,
   publica `apps/web/dist` y reescribe `/api/*` hacia
   `https://ahorritosrd-api-7scz.onrender.com/api/*` (si tu servicio de Render tiene
   otro dominio, actualiza esa línea y vuelve a desplegar). Gracias al rewrite, la
   cookie
   de sesión es first-party y `Secure` funciona sin configurar CORS adicional.
4. **Cierra el círculo:** copia la URL que te dio Vercel en `APP_ORIGIN` de Render
   (la API la usa para CORS y para validar `Origin` en peticiones mutantes).
5. **Google OAuth (opcional):** en Google Cloud Console crea un ID de cliente OAuth
   2.0 tipo «Aplicación web» y autoriza la URI
   `https://<tu-dominio-web>/api/v1/auth/google/callback`. En Render define
   `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` y, si la web y la API no comparten
   dominio, `GOOGLE_REDIRECT_URI` con esa misma URL. Sin estas variables la app
   funciona con correo/contraseña y el botón de Google aparece deshabilitado.

Notas:

- El plan gratuito de Render duerme el servicio tras un rato de inactividad; la
  primera petición puede tardar ~50 s (la web muestra su estado de carga/error con
  botón de reintento).
- Para construir la imagen localmente: `docker build -f apps/api/Dockerfile -t ahorritosrd-api .`
- La API no necesita la URL de la web en tiempo de build; todo se configura por
  variables de entorno.

## Documentación

- [Arquitectura](docs/architecture.md) — capas, endpoints, persistencia, web y PWA.
- [Reglas de negocio](docs/business-rules.md) — sobres, reservas, proyección,
  alertas, viabilidad, metas, reportes y simulador.
- [Roadmap de 10 semanas](docs/roadmap.md) — qué se construyó cada semana y backlog v2.
- ADRs:
  - [0001 — Monorepo pnpm con motor 50/30/20 compartido](docs/adr/0001-monorepo-y-motor-compartido.md)
  - [0002 — Dinero en centavos enteros y fechas `YYYY-MM-DD`](docs/adr/0002-dinero-en-centavos-enteros.md)
  - [0003 — Regla 50/30/20 estricta por defecto, flexible con diagnóstico](docs/adr/0003-regla-50-30-20-y-diagnostico.md)
  - [0004 — Sesiones opacas en cookies httpOnly](docs/adr/0004-sesiones-opacas-httponly.md)
  - [0005 — Periodo mensual calendario con lectura quincenal](docs/adr/0005-mes-calendario-y-quincenas.md)
  - [0006 — Gastos compartidos fuera de la v1](docs/adr/0006-gastos-compartidos-fuera-de-v1.md)
  - [0007 — Google OAuth 2.0 Authorization Code + PKCE sobre sesiones opacas](docs/adr/0007-google-oauth-authorization-code.md)
  - [0008 — Verificación en dos pasos (TOTP) con desafío temporal](docs/adr/0008-verificacion-dos-pasos-totp.md)

## Alcance y siguientes pasos

La v1 cubre finanzas **personales**: registro, onboarding, presupuesto 50/30/20,
gastos fijos, movimientos, metas de ahorro, reportes y simulador. Los **gastos
compartidos** (compañeros de piso, pareja) quedaron fuera a propósito para priorizar
la lógica financiera y la experiencia; están planificados para la v2 junto con
recordatorios de gastos fijos, presupuestos por categoría, escritura offline y
pruebas E2E. Ver [`docs/roadmap.md`](docs/roadmap.md).
