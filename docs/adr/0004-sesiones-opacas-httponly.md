# ADR 0004 — Autenticación con sesiones opacas en cookies httpOnly

- **Estado:** Aceptado
- **Fecha:** 2026-12

## Contexto

La app es una PWA first-party (web y API se sirven bajo el mismo origen: Vite hace
proxy de `/api` en desarrollo y Vercel reescribe `/api/*` en producción). Necesitamos
sesiones seguras por defecto, sin tokens JWT almacenados en `localStorage`
(expuestos a XSS y difíciles de revocar).

> Nota posterior: Google se añadió como proveedor OAuth 2.0 (Authorization Code +
> PKCE) sin cambiar el modelo de sesiones; el flujo se detalla en el
> [ADR 0007](0007-google-oauth-authorization-code.md).

## Decisión

1. **Cookie de sesión httpOnly** llamada `ahorritosrd_session` con `HttpOnly`,
   `SameSite=Lax`, `Path=/`, `Secure` en producción (`COOKIE_SECURE=true` por
   defecto con `NODE_ENV=production`) y `Max-Age` de 30 días.
2. **Token opaco aleatorio** (32 bytes en base64url). En la base de datos solo se
   guarda su **hash SHA-256** (`Session.tokenHash`, único). Si la base se filtra,
   las cookies activas no son utilizables.
3. **Sesión deslizante:** cada request autenticado actualiza `lastUsedAt` y extiende
   `expiresAt` 30 días, pero la escritura en la base se hace como máximo una vez por
   hora por sesión para no amplificar escrituras. Al llegar a `expiresAt`, la sesión
   se elimina y la cookie se limpia.
4. **Rotación de token en login:** si ya existía una sesión con esa cookie, se
   revoca y se emite una nueva (evita fijación de sesión). En registro también se
   emite una sesión nueva.
5. **Contraseñas con Argon2id** (`@node-rs/argon2`, parámetros por defecto de la
   librería). En login, si el correo no existe, se verifica igualmente contra un
   hash "dummy" para reducir la fuga de información por tiempo de respuesta.
6. **Cambio de contraseña:** valida la contraseña actual, exige una nueva de al
   menos 8 caracteres distinta a la actual, revoca **todas** las sesiones del
   usuario y emite una nueva para el dispositivo actual.
7. **CSRF:** todas las peticiones mutantes (`POST/PUT/PATCH/DELETE`) con cabecera
   `Origin` deben venir de un origen de la allowlist (`APP_ORIGIN`, separada por
   comas). Si no, `403 CSRF_ORIGIN`. CORS con `credentials: true` y la misma
   allowlist. Las peticiones sin `Origin` (curl, health checks) se permiten porque
   no llevan cookies de navegador.
8. **Rate limiting** con `@fastify/rate-limit`: 300 req/min global y 20 req/min en
   `/auth/*` (login, registro, cambio de contraseña). En pruebas se desactiva con
   `RATE_LIMIT_DISABLED=true`.
9. **Cabeceras** con `@fastify/helmet` (CSP desactivada en la API porque solo
   devuelve JSON; la CSP de la web la define el hosting estático).
10. **Formato de error uniforme:** `{ "error": { "code": "...", "message": "..." } }`.
    La UI traduce `code`/`message` y muestra toasts; nunca ve trazas internas.

## Alternativas consideradas

- **JWT en `localStorage`.** Fácil de implementar, pero vulnerable a XSS, sin
  revocación real y con tentación de guardar datos sensibles en el token.
- **Auth de terceros (Auth0, Clerk, Supabase Auth).** Añade dependencia externa y
  costo; para portafolio, implementar el flujo con sesiones opacas demuestra más
  criterio de seguridad.
- **Cookies de sesión con `SameSite=Strict`.** `Lax` permite navegar desde enlaces
  externos manteniendo la sesión y ya bloquea CSRF en peticiones cross-site; se
  compensa con la verificación de `Origin`.

## Consecuencias

- La web debe consumir la API por el **mismo origen** (proxy/rewrite) para que la
  cookie sea first-party y `Secure` funcione sin problemas de terceros.
- `trustProxy` se activa en producción para que `request.ip` y el rate limit vean
  la IP real detrás de Render/Vercel.
- Las pruebas de integración cubren registro, login, rotación, logout, revocación
  en cambio de contraseña, CSRF por origen inválido y rate limit.
