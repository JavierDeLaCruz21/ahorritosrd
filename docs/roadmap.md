# Roadmap — AhorritosRD (plan relajado de 10 semanas)

Objetivo: llevar a AhorritosRD de idea a **v1 desplegable y pulida** en 10 semanas a
ritmo relajado, priorizando (1) lógica financiera correcta, (2) UX/UI pulida,
(3) arquitectura limpia y (4) app funcionando desplegada. El alcance de la v1 se
cerró sin gastos compartidos (ver [ADR 0006](adr/0006-gastos-compartidos-fuera-de-v1.md)).

## Semanas

### Semana 1 — Producto y base del monorepo ✅

- Investigación del contexto: pesos dominicanos (DOP), salario quincenal típico
  (15 y último día), deducciones de nómina (AFP, SFS, ISR), alquileres en Santo
  Domingo y por qué el 50/30/20 estricto no siempre cabe.
- Definición de la regla 50/30/20 de AhorritosRD, alcance v1, fuera de alcance (v2) y
  flujos principales (onboarding, registro rápido, presupuesto, ahorro, reportes).
- Monorepo pnpm (`shared`, `api`, `web`), TypeScript estricto, Prettier, ESLint,
  scripts raíz y decisiones base (centavos enteros, fechas `YYYY-MM-DD`).

### Semana 2 — Motor 50/30/20 con pruebas primero ✅

- `money`, `dates`, `schedule`, `rule` y `engine` en `packages/shared`.
- Interpretación de la regla: ingreso base, reservas de fijos, ahorro como uso del
  sobre, proyección, estados, alertas, sugerencias y salud financiera.
- `feasibilityCheck` (regla sugerida: subir necesidades, recortar deudas primero,
  proteger ahorro ≥ 20 %) y `simulateWhatIf`.
- Suite unitaria del paquete (8 archivos, 142 pruebas).

### Semana 3 — API: cimientos, datos y sesiones ✅

- Fastify 5 + Prisma 6 + PostgreSQL; esquema y primera migración.
- PostgreSQL embebido para desarrollo (`pnpm db:local`) y para pruebas.
- Sesiones opacas en cookie httpOnly (hash SHA-256, sliding 30 días, rotación en
  login, revocación), Argon2id, verificación de `Origin`, CORS, helmet, rate limit.
- Endpoints de auth, perfil y onboarding; manejo de errores uniforme.

### Semana 4 — API de negocio ✅

- Categorías (predeterminadas + propias, unicidad, protección de borrado).
- Gastos fijos y su pago mediante movimientos vinculados (un pago por mes).
- Movimientos: CRUD, filtros, búsqueda, paginación, snapshot de sobre.
- Presupuesto (`/budget/status`), metas y aportes, reportes mensuales.
- Pruebas de integración de toda la API (90 pruebas, incluidas las de Google OAuth) y seed con 6 meses de ejemplo.

### Semana 5 — Sistema de diseño y shell de la PWA ✅

- Tokens de color claro/oscuro, tipografía Manrope, utilidades de componente y
  animaciones; modo oscuro sin destello.
- Componentes base (botones, campos, modales, diálogos de confirmación, toasts,
  segmented, barras de progreso, skeletons, estados vacíos/error).
- `AppLayout` responsive (sidebar escritorio; barra superior + navegación inferior +
  FAB en móvil), aviso de offline, alta rápida de movimientos.
- Configuración PWA: manifest (iconos, capturas y accesos directos), Workbox,
  precache selectivo sin cachear API y pregunta de instalación con guía según
  plataforma (instalador nativo en Android, «Añadir a pantalla de inicio» en iOS).

### Semana 6 — Entrada y onboarding ✅

- Login / registro con panel de marca, sesión persistente, retorno a la ruta original
  y acceso con Google opcional.
- Onboarding en 5 pasos: ingreso y ciclo de pago → gastos fijos frecuentes →
  diagnóstico de viabilidad en vivo (con regla sugerida) → plan en tres sobres →
  primera meta de ahorro.
- Creación inicial consistente vía `POST /onboarding/complete`.

### Semana 7 — Tablero, movimientos y presupuesto ✅

- Tablero: saludo contextual, anillo de sobres, "Puedes gastar hoy", alertas y
  sugerencias, metas, últimos movimientos y fijos por pagar.
- Movimientos: navegación por mes, filtros por tipo y sobre, búsqueda con debounce,
  lista infinita agrupada por día, edición y eliminación.
- Presupuesto: regla e ingreso, ciclo/quincena, tarjetas por sobre, desglose por
  categoría, gestión de fijos (pagar, deshacer, editar, activar/pausar).

### Semana 8 — Ahorro, reportes y simulador ✅

- Metas: crear/editar/archivar, aportes, historial desplegable, eliminar aportes,
  sugerencia de aporte mensual y fondo de emergencia sugerido.
- Reportes: rangos de 6 y 12 meses, KPIs, gráficas propias (CSS/SVG) de gasto por
  sobre y tasa de ahorro, detalle mensual por sobre y categoría.
- Simulador "¿Y si…?": recortes en necesidades/deudas, horizonte 6/12/24 meses,
  comparación base vs. escenario.

### Semana 9 — Ajustes y pulido ✅

- Ajustes con pestañas enlazables (`?tab=`): perfil, regla 50/30/20 con
  diagnóstico en vivo, categorías (gastos por sobre e ingresos), apariencia y
  seguridad (cambio de contraseña, datos de cuenta, cerrar sesión).
- Pulido: estados vacíos con llamada a la acción, errores con reintento, skeletons,
  toasts, foco visible, `prefers-reduced-motion`, textos claros en es-DO, revisión
  de desbordes horizontales en móvil.
- Pruebas manuales del flujo completo en navegador (registro → onboarding →
  operaciones → ajustes → cierre de sesión).

### Semana 10 — Calidad, despliegue y documentación ✅

- CI en GitHub Actions: instalación congelada, build de shared, pruebas de shared y
  API, lint, build/typecheck de la web.
- Contenedor de la API (`apps/api/Dockerfile`) con migraciones al arrancar y
  blueprint de Render (`render.yaml`); rewrite para Vercel (`vercel.json`).
- Documentación: README en español, ADRs, reglas de negocio, arquitectura y este
  roadmap.
- Revisión final: `pnpm install`, builds, pruebas, lint y commit inicial.

> **Despliegue real:** publicado en Neon + Render + Vercel:
>
> - Web (PWA): <https://ahorritosrd.vercel.app>
> - API: <https://ahorritosrd-api-7scz.onrender.com>
> - Repositorio: <https://github.com/JavierDeLaCruz21/ahorritosrd>
>
> El rewrite de `vercel.json` ya apunta al servicio de Render, la CI de GitHub
> Actions corre en cada push a `main` y Google OAuth está activo con las credenciales
> configuradas en Render. La PWA ofrece instalación guiada en Android, iOS/iPadOS y
> navegadores integrados.

## v1.1 — Cuentas seguras y ahorro previo

- Verificación en dos pasos (TOTP) opcional por cuenta: compatible con apps de
  autenticación, códigos de recuperación de un solo uso, desafío temporal de login y
  re-autenticación para acciones sensibles (ver
  [ADR 0008](adr/0008-verificacion-dos-pasos-totp.md)).
- Ahorro previo en el registro (correo y Google): el onboarding pregunta si ya tenías
  ahorro; con «Sí» pide el monto y una meta obligatoria, y lo guarda como aporte
  inicial (`GoalContribution.isInitial`) que suma a la meta pero no al ahorro del mes.
  Incluye la salida «Cambiar a “No tengo ahorro previo” / Configurar después» para
  continuar sin meta.
- Encuesta de satisfacción de Google Forms: visible en el tablero y en Ajustes ›
  Opinión cuando la cuenta tiene ≥ 3 días, visitas en ≥ 3 días distintos y algún
  movimiento o meta. «Ahora no» inicia un cooldown de 14 días y «Ya respondí» la
  oculta en el dispositivo; el estado vive en `localStorage` por usuario. Queda
  oculta hasta pegar la URL pública `https` en `VITE_FEEDBACK_SURVEY_URL` (o en
  `apps/web/src/lib/brand.ts`) y redesplegar la web. Preguntas recomendadas:
  satisfacción general, facilidad de uso, probabilidad de recomendar y qué mejorar,
  sin pedir datos financieros sensibles.
- Cartel de novedades de versión (1.0 → 1.1): marca de agua con el número de
  versión y mejoras principales; se abre automáticamente una vez por versión y
  dispositivo al entrar a la app y puede reabrirse desde el pie de página
  («v1.1 · Novedades» en login, onboarding, app y 404). Estado en `localStorage`
  (`ahorritosrd-release-seen`), versiones del monorepo en `1.1.0` y novedades
  centralizadas en `apps/web/src/lib/release-info.ts`.

## v1.2 — Actualizaciones a tu ritmo

- Aviso de actualización de la PWA: al publicar una versión nueva, las pestañas
  abiertas y las apps instaladas detectan `/version.json` sin caché (al arrancar, al
  volver a primer plano, al recuperar conexión y cada 5 minutos) y muestran un modal
  con el salto de versión, las mejoras y el botón «Actualizar». «Más tarde» deja un
  aviso compacto con el mismo botón.
- El service worker pasa a modo de espera desde la 1.2: solo se activa cuando la
  persona pulsa «Actualizar» (`SKIP_WAITING`) y luego se recarga la app, evitando
  recargas inesperadas. La 1.1 mantiene `skipWaiting` para rescatar instalaciones 1.0.
- El build publica `/version.json` con la versión de `apps/web/package.json` y
  `LATEST_RELEASE`; Vercel lo sirve con `Cache-Control: no-store`. El cartel de
  novedades del login y el botón del pie («v1.2 · Novedades») comparten el componente
  visual `ReleaseShowcase` con el aviso de actualización.
- Versiones del monorepo en `1.2.0`; novedades y comparador de versiones en
  `apps/web/src/lib/release-info.ts`, estado local en `apps/web/src/lib/releases.ts` y
  detección/actualización en `apps/web/src/lib/appUpdate.ts`. El cartel de novedades
  de la 1.2 anuncia las mejoras visibles que presentó la 1.1 (2FA, ahorro previo y
  encuesta); el aviso de actualización es interno y no se promociona como novedad. El
  estado visto guarda una firma del contenido para que quienes ya habían visto el
  anuncio anterior de la 1.2 reciban una vez el corregido.

## Después de la v1 (backlog priorizado)

| Prioridad | Idea                                    | Notas                                                                                                                    |
| --------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Alta      | **Gastos compartidos (v2)**             | Grupos, división por partes/porcentajes, "me deben / debo", liquidaciones. Tu parte entra al sobre como un gasto normal. |
| Alta      | **Recordatorios de gastos fijos**       | Notificaciones push (Web Push) unos días antes del vencimiento, con botón para pagar.                                    |
| Media     | **Presupuestos por categoría**          | Límites opcionales dentro de cada sobre (p. ej. tope mensual de delivery) con alertas propias.                           |
| Media     | **Modo offline de escritura**           | Cola local (IndexedDB) de movimientos creados sin conexión y sincronización con resolución de conflictos.                |
| Media     | **Pruebas E2E**                         | Playwright: registro, onboarding, alta de gasto, pago de fijo, aporte a meta y reportes.                                 |
| Media     | **Importar estados de cuenta**          | CSV/OFX de bancos dominicanos y tarjetas para categorizar gastos masivamente.                                            |
| Baja      | **Metas con fecha y Rhythms de ahorro** | Aportes automáticos sugeridos por quincena, "redondeo" de gastos al ahorro.                                              |
| Baja      | **Biometría / Passkeys**                | WebAuthn como alternativa a la contraseña.                                                                               |
| Baja      | **Internacionalización**                | Inglés y otros mercados (DOP → moneda configurable).                                                                     |
| Baja      | **Tema del sistema automático**         | Opción "seguir al sistema" además de claro/oscuro.                                                                       |
