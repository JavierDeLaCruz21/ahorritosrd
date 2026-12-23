# ADR 0007 — Google OAuth 2.0 Authorization Code + PKCE sobre sesiones opacas

- **Estado:** Aceptado
- **Fecha:** 2026-12-22
- **Relacionado:** [ADR 0004](0004-sesiones-opacas-httponly.md)

## Contexto

Queremos que las personas puedan crear su cuenta e iniciar sesión con Google sin
renunciar a las sesiones opacas en cookies `httpOnly` que ya protegen la app. La web
es una PWA first-party: en desarrollo Vite hace proxy de `/api` y en producción
Vercel reescribe `/api/*` hacia Render, así que el flujo debe vivir en el mismo
origen público de la web para que las cookies sigan siendo first-party.

## Decisión

1. **Flujo Authorization Code + PKCE (S256) en el backend**, con los scopes
   `openid email profile`. El navegador solo ve redirecciones y la cookie de estado;
   el `client_secret`, el `code_verifier` y el `access_token` de Google nunca llegan
   al JavaScript de la web.
2. **Protección del flujo:**
   - `GET /api/v1/auth/google` genera `state` (32 bytes) y `code_verifier` (48 bytes),
     calcula `code_challenge` y guarda `{ state, codeVerifier, origin, returnTo }`
     en la cookie `ahorritosrd_google_state` (`HttpOnly`, `SameSite=Lax`,
     `Path=/api/v1/auth/google`, 10 minutos).
   - `returnTo` solo acepta rutas internas relativas (`/algo`), nunca URLs absolutas,
     `//`, barra invertida, `/api` ni `/login` (evita redirecciones abiertas).
   - `origin` debe pertenecer a `APP_ORIGIN`; se usa para volver a la web correcta
     (localhost, LAN o producción) y construir el `redirect_uri`.
   - El callback valida `state` contra la cookie con comparación de tiempo constante,
     canjea `code` + `code_verifier` en el endpoint de token de Google y consulta
     `userinfo` con el `access_token`. Exige `email_verified === true`.
3. **Modelo de datos:** `User.googleId` único y nullable; `User.passwordHash` pasa a
   ser nullable. Una cuenta creada con Google no tiene contraseña local y su nombre
   sale del perfil de Google (o del correo si falta).
4. **Vinculación de cuentas:** si el correo verificado de Google coincide con una
   cuenta local existente, se vincula automáticamente (`googleId`) y se conserva la
   contraseña local. Si la cuenta ya está vinculada a otro `googleId`, el flujo
   termina con `google_conflict` sin modificar nada. Si la cuenta ya existe por
   `googleId`, se reutiliza aunque Google no envíe nombre.
5. **Sesión:** tras autenticar, se revoca la sesión previa de esa cookie y se emite
   una sesión opaca normal con `Set-Cookie` (`ahorritosrd_session`), igual que en el
   login con contraseña. El callback redirige a `origin + returnTo`.
6. **Cuentas solo-Google:** `POST /auth/login` con contraseña falla con
   `INVALID_CREDENTIALS` (verifica contra el hash dummy para no filtrar tiempos) y
   `POST /auth/change-password` responde `400 PASSWORD_NOT_SET`. La UI de Ajustes
   muestra «Entras con Google» en lugar del formulario de contraseña.
7. **Disponibilidad y errores:** `GET /api/v1/auth/providers` devuelve
   `{ google: boolean }` según haya credenciales y la URI de retorno sea aceptada
   por Google (HTTPS o `localhost`/`127.0.0.1`). Si no está disponible, el botón
   queda deshabilitado con un aviso. Los fallos vuelven a
   `/login?authError=<código>` (`google_cancelled`, `google_state`,
   `google_email_unverified`, `google_conflict`, `google_unavailable`,
   `google_failed`) y la web los traduce a mensajes en español.
8. **Configuración:** `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` (juntas; si solo
   llega una, la API falla al arrancar) y `GOOGLE_REDIRECT_URI` opcional. Por
   defecto se usa `${origen-web}/api/v1/auth/google/callback`.

## Alternativas consideradas

- **Google Identity Services (botón + `id_token` en el navegador).** También es
  válido, pero exige cargar un script de Google en la PWA, ajustar la CSP y validar
  JWTs. Preferimos el redirect Authorization Code + PKCE en el backend, que reutiliza
  las cookies httpOnly existentes y no expone tokens a la web.
- **Supabase Auth / Auth0 / Clerk.** Añaden un proveedor externo y dependencia para
  un caso que Google resuelve con OAuth estándar.
- **JWT de Google como sesión de la app.** Perdería revocación real y la rotación de
  sesión; mantenemos las sesiones opacas hasheadas en base de datos.

## Consecuencias

- Hay que registrar en Google Cloud Console la URI exacta
  `https://<dominio-web>/api/v1/auth/google/callback` (o
  `http://localhost:5173/api/v1/auth/google/callback` en local) como URI de
  redirección autorizada.
- Google solo permite HTTPS o `localhost`/`127.0.0.1` como redirección: el botón de
  Google no está disponible si abres la app por una IP LAN en HTTP. Para probar
  Google en el móvil en local hace falta un túnel HTTPS o abrir la web en el PC con
  `localhost`; en producción (Vercel HTTPS) funciona con normalidad.
- La API mantiene la misma cookie de sesión, rate limit en `/auth/*`, verificación de
  `Origin` en mutaciones y limpieza del `state` tras cada callback.
- Las pruebas de integración simulan Google sustituyendo `fetch` (token + userinfo)
  y cubren creación, vinculación, reutilización de cuenta, rotación de sesión, state
  inválido, cancelación, correo no verificado, fallos de Google, conflicto y
  redirecciones abiertas.
