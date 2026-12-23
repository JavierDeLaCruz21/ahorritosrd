# ADR 0008 — Verificación en dos pasos (TOTP) con desafío temporal

- **Estado:** Aceptado
- **Fecha:** 2026-12-23
- **Relacionado:** [ADR 0004](0004-sesiones-opacas-httponly.md),
  [ADR 0007](0007-google-oauth-authorization-code.md)

## Contexto

Las cuentas de AhorritosRD se protegen con contraseña (Argon2id) o con Google OAuth
sobre sesiones opacas en cookies `httpOnly`. Queremos que cualquier persona pueda
añadir un segundo factor sin depender de un proveedor externo de autenticación y sin
romper ninguna de las dos formas de entrar: contraseña y solo-Google. La app se usa
en móvil, a menudo instalada como PWA, así que el estándar TOTP (compatible con
Google Authenticator, Microsoft Authenticator, Authy, 1Password, etc.) es la opción
más portable y comprobable.

## Decisión

1. **Estándar TOTP (RFC 6238) sobre HOTP (RFC 4226):** HMAC-SHA1, 6 dígitos,
   periodo de 30 s, ventana de tolerancia ±1 paso (±30 s) y comparación en tiempo
   constante. El identificador es `AhorritosRD:<correo>` y el código QR se genera
   en el navegador con la librería `qrcode` a partir de la URI `otpauth://`.
2. **Cifrado del secreto en reposo:** el secreto TOTP (160 bits en Base32) se
   guarda en `User.twoFactorSecretCiphertext` con AES-256-GCM y formato
   `v1.<iv>.<tag>.<ciphertext>` (base64url), usando `AAD = ahorritosrd:totp-secret:v1`.
   La clave de 32 bytes vive en la variable de entorno `TOTP_ENCRYPTION_KEY`
   (base64 o hex) y es obligatoria al arrancar (`assertConfig`). Cambiarla invalida
   los secretos ya guardados.
3. **Protección contra replay:** cada verificación exitosa guarda el paso TOTP usado
   en `User.twoFactorLastUsedStep` con un `updateMany` condicional
   (`twoFactorLastUsedStep < paso` o `null`) dentro de la misma transacción que crea
   la sesión. Un código ya usado se rechaza aunque siga dentro de la ventana.
4. **Códigos de recuperación:** al activar se generan 10 códigos de un solo uso con
   formato `XXXX-XXXX-XXXX` (alfabeto Base32 sin caracteres ambiguos). Solo se
   guardan como hash Argon2id en `RecoveryCode` (`usedAt` al consumirse). Regenerarlos
   reemplaza todo el lote anterior.
5. **Desafío de login temporal:** con 2FA activo, ni el login con contraseña ni el
   callback de Google emiten sesión de inmediato. Se crea un `TwoFactorChallenge`
   (hash SHA-256 del token aleatorio, vencimiento a 5 min, `maxAttempts = 5`,
   `returnTo` opcional) y se envía el token en la cookie `ahorritosrd_2fa`
   (`HttpOnly`, `SameSite=Lax`, `Secure` en producción, `Path=/api/v1/auth`).
   - `POST /auth/2fa/verify` y `POST /auth/2fa/verify-recovery` completan el login.
     Al 5.º fallo se borra el desafío, se limpia la cookie y responde
     `429 TWO_FACTOR_TOO_MANY_ATTEMPTS`.
   - El callback de Google con 2FA redirige a `/login?twoFactor=1` sin emitir sesión
     y conserva `returnTo` en el desafío; al verificarse, la UI vuelve a esa ruta.
   - `POST /auth/2fa/cancel` descarta el desafío (volver al login).
6. **Re-autenticación para acciones sensibles:** `Session.reauthenticatedAt`
   registra una ventana de 5 min. `setup`, `disable` y
   `recovery-codes/regenerate` exigen:
   - cuentas con contraseña: `currentPassword` válida en la propia petición (si falta
     o expiró la ventana → `403 REAUTH_REQUIRED`; si es incorrecta →
     `400 INVALID_CURRENT_PASSWORD`);
   - cuentas solo-Google: `GET /auth/google?mode=reauth&returnTo=...`, que valida
     que la identidad de Google coincida con la sesión activa y marca
     `reauthenticatedAt`; la web vuelve a Ajustes › Seguridad con `?reauth=1`.
     `setup` deja la sesión reautenticada para permitir `enable` dentro de la ventana
     (el primer código confirma que la app quedó bien configurada).
7. **Endpoints:** `GET /auth/2fa/status`, `POST /auth/2fa/setup`,
   `POST /auth/2fa/enable`, `POST /auth/2fa/disable`,
   `POST /auth/2fa/recovery-codes/regenerate`, `POST /auth/2fa/cancel`,
   `POST /auth/2fa/verify`, `POST /auth/2fa/verify-recovery`. `POST /auth/login`
   devuelve `SessionResponse | { twoFactorRequired: true, challengeTtlSeconds: 300 }`.
   Los eventos relevantes se registran en el log de auditoría (`2fa.*`,
   `auth.reauthenticated_google`).
8. **UI:** en Ajustes › Seguridad, `TwoFactorSettings` muestra estado, QR, clave
   manual, códigos de recuperación con copiar/descargar y acciones protegidas. En
   `/login`, `LoginPage` muestra el paso de verificación con código de 6 dígitos o
   código de recuperación y opción de cancelar. `useLogin` entiende la respuesta
   `twoFactorRequired` y `useTwoFactorVerify` completa la sesión.

## Alternativas consideradas

- **Push propietario (Microsoft Authenticator / Duo):** mejor UX en algunos casos,
  pero exige cuentas y servicios de terceros y deja fuera a quien no los use.
- **WebAuthn / passkeys como segundo factor:** muy seguro, pero más complejo de
  soportar en todos los navegadores y de probar; queda como mejora futura.
- **Códigos por correo o SMS:** dependen de un proveedor de correo/SMS y son más
  débiles frente a phishing e intercepción; además no hay servicio de correo en la
  infraestructura actual.
- **Guardar el secreto TOTP en claro:** inaceptable ante una fuga de base de datos;
  AES-256-GCM con clave fuera de la base permite descifrar solo con acceso al
  entorno.
- **Reutilizar la cookie de sesión para todo:** no protege acciones sensibles si la
  sesión fue robada; la ventana de re-autenticación obliga a una prueba adicional.

## Consecuencias

- `TOTP_ENCRYPTION_KEY` pasa a ser obligatoria en todos los entornos (incluido
  Render). Debe generarse una clave aleatoria de 32 bytes y conservarse; rotarla
  requiere desactivar y reactivar 2FA en cada cuenta afectada.
- El login con 2FA requiere dos peticiones y una cookie adicional; las pruebas de
  integración cubren el flujo con `app.inject()` y reloj simulado, incluidos los
  vectores RFC 6238 y el límite de intentos.
- Quien pierda el dispositivo puede entrar con un código de recuperación y luego
  regenerar códigos o desactivar 2FA con re-autenticación.
- Un atacante con la contraseña pero sin el segundo factor no obtiene sesión; el
  desafío se bloquea a los 5 intentos fallidos o a los 5 minutos.
- Las cuentas solo-Google usan Google como prueba de re-autenticación, por lo que
  necesitan conexión con Google para activar, desactivar o regenerar códigos.
