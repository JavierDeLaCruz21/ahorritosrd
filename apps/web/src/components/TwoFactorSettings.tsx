import type { TwoFactorRecoveryCodesResponse, TwoFactorSetupResponse } from '@ahorritosrd/shared';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Info,
  KeyRound,
  QrCode,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Smartphone,
} from 'lucide-react';
import * as QRCode from 'qrcode';
import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useToast } from './Toast';
import { Button, Callout, Modal, Skeleton } from './ui';
import { errorMessage, isApiError } from '../lib/api';
import {
  useTwoFactorDisable,
  useTwoFactorEnable,
  useTwoFactorSetup,
  useTwoFactorStatus,
  useRegenerateRecoveryCodes,
} from '../lib/queries';

type PasswordAction = 'setup' | 'disable' | 'regenerate';

const PASSWORD_ACTIONS: Record<PasswordAction, { title: string; confirm: string }> = {
  setup: {
    title: 'Activa la verificación en dos pasos',
    confirm: 'Continuar',
  },
  disable: {
    title: 'Desactiva la verificación en dos pasos',
    confirm: 'Desactivar',
  },
  regenerate: {
    title: 'Regenera tus códigos de recuperación',
    confirm: 'Regenerar códigos',
  },
};

const REAUTH_ERRORS: Record<string, string> = {
  google_not_linked:
    'Tu cuenta entra con correo y contraseña, no con Google. Confirma con tu contraseña.',
  google_unavailable: 'La verificación con Google no está disponible en este momento.',
  reauth_session: 'La sesión cambió durante la verificación con Google. Inténtalo de nuevo.',
  google_mismatch: 'La cuenta de Google no coincide con la de esta sesión.',
};

function reauthErrorMessage(code: string | null): string {
  if (!code) return '';
  return REAUTH_ERRORS[code] ?? 'No pudimos verificar tu identidad con Google. Inténtalo de nuevo.';
}

function formatSecret(secret: string): string {
  return secret.replace(/(.{4})/g, '$1 ').trim();
}

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('es-DO', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(iso));
}

function buildCodesFile(codes: string[]): string {
  return [
    'AhorritosRD — Códigos de recuperación de verificación en dos pasos',
    '',
    'Guárdalos en un lugar seguro. Cada código sirve una sola vez y no volverán a mostrarse.',
    '',
    ...codes,
    '',
  ].join('\n');
}

export function TwoFactorSettings({
  hasPassword,
  googleLinked,
}: {
  hasPassword: boolean;
  googleLinked: boolean;
}) {
  const toast = useToast();
  const statusQuery = useTwoFactorStatus();
  const setupMutation = useTwoFactorSetup();
  const enableMutation = useTwoFactorEnable();
  const disableMutation = useTwoFactorDisable();
  const regenerateMutation = useRegenerateRecoveryCodes();
  const [searchParams, setSearchParams] = useSearchParams();

  const [setupData, setSetupData] = useState<TwoFactorSetupResponse | null>(null);
  const [setupCode, setSetupCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [reauthNotice, setReauthNotice] = useState<string | null>(null);
  const [needsGoogleReauth, setNeedsGoogleReauth] = useState(false);
  const [passwordAction, setPasswordAction] = useState<PasswordAction | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const status = statusQuery.data;
  const enabled = status?.enabled ?? false;
  const inSetup = setupData !== null;
  const showingCodes = recoveryCodes !== null && !inSetup;
  const passwordBusy =
    setupMutation.isPending || disableMutation.isPending || regenerateMutation.isPending;

  // Después de volver de la re-autenticación con Google, mostramos el aviso y
  // limpiamos los parámetros para que la URL quede en Ajustes › Seguridad.
  useEffect(() => {
    const reauth = searchParams.get('reauth');
    const error = searchParams.get('reauthError');
    if (!reauth && !error) return;
    if (reauth === '1') {
      setReauthNotice(
        'Identidad verificada con Google. Tienes 5 minutos para completar esta acción.',
      );
    }
    if (error) setActionError(reauthErrorMessage(error));
    const next = new URLSearchParams(searchParams);
    next.delete('reauth');
    next.delete('reauthError');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  // Código QR generado en el cliente a partir de la URI otpauth estándar.
  useEffect(() => {
    let cancelled = false;
    setQrError(null);
    if (!setupData) {
      setQrDataUrl(null);
      return;
    }
    setQrDataUrl(null);
    QRCode.toDataURL(setupData.otpauthUri, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 240,
      color: { dark: '#101828', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) {
          setQrDataUrl(null);
          setQrError(
            'No pudimos dibujar el código QR. Usa la clave manual para configurar tu app.',
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [setupData]);

  async function copyText(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      toast('Copiado al portapapeles.', { tone: 'success' });
      window.setTimeout(() => {
        setCopied((current) => (current === key ? null : current));
      }, 1800);
    } catch {
      toast('No pudimos copiar automáticamente. Selecciona el texto y cópialo.', {
        tone: 'error',
      });
    }
  }

  function downloadCodes(codes: string[]) {
    const blob = new Blob([buildCodesFile(codes)], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'ahorritosrd-codigos-recuperacion.txt';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast('Códigos descargados. Guárdalos en un lugar seguro.', { tone: 'success' });
  }

  function startGoogleReauth(returnTo: string) {
    setActionError(null);
    setNeedsGoogleReauth(false);
    window.location.assign(
      `/api/v1/auth/google?mode=reauth&returnTo=${encodeURIComponent(returnTo)}`,
    );
  }

  function openPasswordModal(action: PasswordAction) {
    setActionError(null);
    setNeedsGoogleReauth(false);
    setPasswordError(null);
    setCurrentPassword('');
    setPasswordAction(action);
  }

  function closePasswordModal() {
    if (passwordBusy) return;
    setPasswordAction(null);
    setCurrentPassword('');
    setPasswordError(null);
  }

  function openSetup(data: TwoFactorSetupResponse) {
    setSetupData(data);
    setSetupCode('');
    setRecoveryCodes(null);
    setReauthNotice(null);
    setActionError(null);
    setNeedsGoogleReauth(false);
  }

  function finishSetup() {
    setSetupData(null);
    setSetupCode('');
    setActionError(null);
  }

  async function handleSetup(event: FormEvent) {
    event.preventDefault();
    if (hasPassword) {
      openPasswordModal('setup');
      return;
    }
    setActionError(null);
    setNeedsGoogleReauth(false);
    try {
      openSetup(await setupMutation.mutateAsync({}));
    } catch (err) {
      if (isApiError(err, 'REAUTH_REQUIRED')) setNeedsGoogleReauth(true);
      setActionError(errorMessage(err));
    }
  }

  async function handleEnable(event: FormEvent) {
    event.preventDefault();
    setActionError(null);
    if (!/^\d{6}$/.test(setupCode.trim())) {
      setActionError('Escribe el código de 6 dígitos que muestra tu app de autenticación.');
      return;
    }
    try {
      const result = await enableMutation.mutateAsync({ code: setupCode.trim() });
      setRecoveryCodes(result.recoveryCodes);
      setSetupData(null);
      setSetupCode('');
      setReauthNotice(null);
      toast('Verificación en dos pasos activada.', { tone: 'success' });
    } catch (err) {
      setActionError(errorMessage(err));
    }
  }

  async function handleDisable() {
    setActionError(null);
    if (hasPassword) {
      openPasswordModal('disable');
      return;
    }
    setNeedsGoogleReauth(false);
    try {
      await disableMutation.mutateAsync({});
      setRecoveryCodes(null);
      setSetupData(null);
      setReauthNotice(null);
      toast('Verificación en dos pasos desactivada.', { tone: 'success' });
    } catch (err) {
      if (isApiError(err, 'REAUTH_REQUIRED')) setNeedsGoogleReauth(true);
      setActionError(errorMessage(err));
    }
  }

  async function handleRegenerate() {
    setActionError(null);
    if (hasPassword) {
      openPasswordModal('regenerate');
      return;
    }
    setNeedsGoogleReauth(false);
    try {
      const result = await regenerateMutation.mutateAsync({});
      setRecoveryCodes(result.recoveryCodes);
      setReauthNotice(null);
      toast('Códigos de recuperación regenerados.', { tone: 'success' });
    } catch (err) {
      if (isApiError(err, 'REAUTH_REQUIRED')) setNeedsGoogleReauth(true);
      setActionError(errorMessage(err));
    }
  }

  async function handlePasswordConfirm(event: FormEvent) {
    event.preventDefault();
    if (!passwordAction) return;
    const action = passwordAction;
    setPasswordError(null);
    try {
      if (action === 'setup') {
        const data = await setupMutation.mutateAsync({ currentPassword });
        setPasswordAction(null);
        setCurrentPassword('');
        openSetup(data);
      } else if (action === 'disable') {
        await disableMutation.mutateAsync({ currentPassword });
        setPasswordAction(null);
        setCurrentPassword('');
        setRecoveryCodes(null);
        setSetupData(null);
        setReauthNotice(null);
        toast('Verificación en dos pasos desactivada.', { tone: 'success' });
      } else {
        const result: TwoFactorRecoveryCodesResponse = await regenerateMutation.mutateAsync({
          currentPassword,
        });
        setPasswordAction(null);
        setCurrentPassword('');
        setRecoveryCodes(result.recoveryCodes);
        setReauthNotice(null);
        toast('Códigos de recuperación regenerados.', { tone: 'success' });
      }
    } catch (err) {
      setPasswordError(errorMessage(err));
    }
  }

  const modalMeta = passwordAction ? PASSWORD_ACTIONS[passwordAction] : null;

  return (
    <div className="card p-5 sm:p-6">
      <div className="flex items-start gap-3.5">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-needs-soft text-needs-ink">
          <ShieldCheck className="size-[18px]" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-extrabold text-ink">Verificación en dos pasos</h3>
            {status ? (
              <span
                className={
                  enabled
                    ? 'inline-flex shrink-0 items-center gap-1 rounded-full bg-savings-soft px-2.5 py-0.5 text-[11px] font-bold text-savings-ink'
                    : 'inline-flex shrink-0 items-center rounded-full bg-surface-2 px-2.5 py-0.5 text-[11px] font-bold text-ink-soft'
                }
              >
                {enabled ? (
                  <>
                    <Check className="size-3" aria-hidden="true" /> Activada
                  </>
                ) : (
                  'Desactivada'
                )}
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 text-xs leading-relaxed text-muted">
            Una capa extra de seguridad: además de tu contraseña o Google, pide un código temporal
            de una app de autenticación.
          </p>
        </div>
      </div>

      {reauthNotice ? (
        <Callout tone="success" className="mt-4">
          {reauthNotice}
        </Callout>
      ) : null}

      {actionError && !needsGoogleReauth ? (
        <Callout tone="danger" className="mt-4">
          {actionError}
        </Callout>
      ) : null}

      {needsGoogleReauth ? (
        <Callout tone="warning" className="mt-4">
          <p>{actionError ?? 'Necesitamos confirmar tu identidad con Google para continuar.'}</p>
          <Button
            variant="secondary"
            size="sm"
            icon={ExternalLink}
            className="mt-2.5"
            onClick={() => startGoogleReauth('/ajustes?tab=seguridad')}
          >
            Verificar con Google
          </Button>
        </Callout>
      ) : null}

      {statusQuery.isLoading ? (
        <div className="mt-5 space-y-3">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-11 w-56 max-w-full" />
        </div>
      ) : statusQuery.isError ? (
        <Callout tone="danger" className="mt-5">
          No pudimos cargar el estado de la verificación en dos pasos.{' '}
          <button
            type="button"
            className="font-bold underline underline-offset-2"
            onClick={() => void statusQuery.refetch()}
          >
            Reintentar
          </button>
        </Callout>
      ) : inSetup && setupData ? (
        <div className="mt-5">
          <ol className="space-y-1.5 text-sm leading-relaxed text-ink-soft">
            <li>
              <span className="font-bold text-ink">1.</span> Escanea este código QR con Google
              Authenticator, Microsoft Authenticator, Authy u otra app compatible.
            </li>
            <li>
              <span className="font-bold text-ink">2.</span> Escribe abajo el código de 6 dígitos
              que muestra la app para confirmar.
            </li>
          </ol>

          <div className="mt-4 flex flex-col items-center gap-4 sm:flex-row sm:items-start">
            <div className="w-fit shrink-0 rounded-2xl border border-line bg-white p-2.5 shadow-sm">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="Código QR para configurar la verificación en dos pasos de AhorritosRD"
                  className="block size-44 rounded-lg sm:size-[168px]"
                  width={240}
                  height={240}
                />
              ) : (
                <Skeleton className="size-44 rounded-lg sm:size-[168px]" />
              )}
            </div>

            <div className="w-full min-w-0 flex-1">
              {qrError ? (
                <Callout tone="warning" className="mb-3">
                  {qrError}
                </Callout>
              ) : null}
              <p className="text-xs font-bold tracking-wide text-muted uppercase">Clave manual</p>
              <div className="mt-1.5 flex items-start gap-2">
                <code className="min-w-0 flex-1 rounded-xl bg-surface-2 px-3 py-2 font-mono text-[13px] leading-relaxed font-bold break-all text-ink select-all">
                  {formatSecret(setupData.secret)}
                </code>
                <button
                  type="button"
                  onClick={() => void copyText(setupData.secret, 'secret')}
                  aria-label="Copiar clave manual"
                  className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-line text-ink-soft transition hover:border-line-strong hover:bg-surface-2 hover:text-ink"
                >
                  {copied === 'secret' ? (
                    <Check className="size-[18px]" aria-hidden="true" />
                  ) : (
                    <Copy className="size-[18px]" aria-hidden="true" />
                  )}
                </button>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-muted">
                Cuenta: <span className="font-semibold text-ink-soft">{setupData.accountName}</span>
                <br />
                TOTP · SHA1 · 6 dígitos · cambia cada 30 segundos.
              </p>
            </div>
          </div>

          <form
            onSubmit={(event) => void handleEnable(event)}
            className="mt-5 space-y-4"
            noValidate
          >
            <div className="sm:max-w-xs">
              <label className="label" htmlFor="twofactor-enable-code">
                Código de tu app
              </label>
              <input
                id="twofactor-enable-code"
                type="text"
                className="field text-center text-xl font-extrabold tracking-[0.45em]"
                value={setupCode}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="000000"
                onChange={(event) =>
                  setSetupCode(event.target.value.replace(/\D/g, '').slice(0, 6))
                }
                required
              />
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
              <Button variant="secondary" onClick={finishSetup} disabled={enableMutation.isPending}>
                Cancelar
              </Button>
              <Button
                type="submit"
                icon={QrCode}
                loading={enableMutation.isPending}
                disabled={setupCode.length !== 6}
              >
                Activar verificación en dos pasos
              </Button>
            </div>
          </form>
        </div>
      ) : showingCodes && recoveryCodes ? (
        <div className="mt-5">
          <Callout tone="warning">
            Guarda estos códigos en un lugar seguro. No volveremos a mostrarlos y cada uno sirve una
            sola vez si pierdes acceso a tu app.
          </Callout>

          <ul className="mt-4 grid grid-cols-2 gap-2" aria-label="Códigos de recuperación">
            {recoveryCodes.map((code) => (
              <li
                key={code}
                className="rounded-xl bg-surface-2 px-2 py-2 text-center font-mono text-[12.5px] font-bold tracking-wide text-ink select-all sm:text-sm"
              >
                {code}
              </li>
            ))}
          </ul>

          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              icon={copied === 'codes' ? Check : Copy}
              onClick={() => void copyText(recoveryCodes.join('\n'), 'codes')}
            >
              {copied === 'codes' ? 'Copiados' : 'Copiar todos'}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              icon={Download}
              onClick={() => downloadCodes(recoveryCodes)}
            >
              Descargar .txt
            </Button>
          </div>

          <div className="mt-5 flex justify-end border-t border-line pt-4">
            <Button
              icon={Check}
              onClick={() => {
                setRecoveryCodes(null);
                setActionError(null);
              }}
            >
              Ya guardé mis códigos
            </Button>
          </div>
        </div>
      ) : enabled ? (
        <div className="mt-5">
          <p className="text-sm leading-relaxed text-ink-soft">
            Te pediremos un código cada vez que inicies sesión con tu contraseña o con Google.
            {status?.enabledAt ? (
              <>
                {' '}
                Activada el{' '}
                <span className="font-semibold text-ink">{formatDate(status.enabledAt)}</span>.
              </>
            ) : null}
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 font-bold text-ink-soft">
              <KeyRound className="size-3.5" aria-hidden="true" />
              Códigos de recuperación disponibles: {status?.recoveryCodesRemaining ?? 0} de 10
            </span>
          </div>

          {(status?.recoveryCodesRemaining ?? 0) <= 3 ? (
            <Callout tone="warning" className="mt-3">
              Te quedan pocos códigos de recuperación. Regenera un lote nuevo para no quedarte sin
              acceso si pierdes tu dispositivo.
            </Callout>
          ) : null}

          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              icon={RefreshCw}
              loading={regenerateMutation.isPending && passwordAction === null}
              onClick={() => void handleRegenerate()}
            >
              Regenerar códigos de recuperación
            </Button>
            <Button
              variant="danger-soft"
              size="sm"
              icon={ShieldOff}
              loading={disableMutation.isPending && passwordAction === null}
              onClick={() => void handleDisable()}
            >
              Desactivar
            </Button>
          </div>

          {!hasPassword && googleLinked ? (
            <p className="mt-3 flex items-start gap-1.5 text-xs leading-relaxed text-muted">
              <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              Tu cuenta entra con Google: para cambios sensibles te pediremos confirmar tu identidad
              con Google.
            </p>
          ) : null}
        </div>
      ) : (
        <div className="mt-5">
          <p className="text-sm leading-relaxed text-ink-soft">
            Añade una capa extra de seguridad. Funciona con tu contraseña o con tu cuenta de Google
            y es compatible con Google Authenticator, Microsoft Authenticator, Authy y otras apps
            TOTP.
          </p>

          <ul className="mt-3 space-y-1.5 text-xs leading-relaxed text-muted">
            <li className="flex items-start gap-2">
              <Smartphone className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              Necesitas una app de autenticación en tu teléfono u otro dispositivo.
            </li>
            <li className="flex items-start gap-2">
              <KeyRound className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              Al activarla recibirás 10 códigos de recuperación de un solo uso. Guárdalos bien.
            </li>
          </ul>

          <div className="mt-4">
            <Button
              icon={QrCode}
              loading={setupMutation.isPending && passwordAction === null}
              onClick={(event) => void handleSetup(event)}
            >
              Activar verificación en dos pasos
            </Button>
          </div>

          {!hasPassword && googleLinked ? (
            <p className="mt-3 flex items-start gap-1.5 text-xs leading-relaxed text-muted">
              <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              Tu cuenta entra con Google: confirmaremos tu identidad con Google antes de activar.
            </p>
          ) : null}
        </div>
      )}

      <Modal
        open={passwordAction !== null}
        onClose={closePasswordModal}
        title={modalMeta?.title}
        description="Por tu seguridad, confirma tu contraseña actual para continuar."
        size="sm"
        closeOnBackdrop={!passwordBusy}
      >
        <form
          onSubmit={(event) => void handlePasswordConfirm(event)}
          className="space-y-4"
          noValidate
        >
          <div>
            <label className="label" htmlFor="twofactor-current-password">
              Contraseña actual
            </label>
            <input
              id="twofactor-current-password"
              type="password"
              className="field"
              value={currentPassword}
              autoComplete="current-password"
              autoFocus
              placeholder="Tu contraseña actual"
              onChange={(event) => setCurrentPassword(event.target.value)}
              required
            />
          </div>

          {passwordError ? <Callout tone="danger">{passwordError}</Callout> : null}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={closePasswordModal} disabled={passwordBusy}>
              Cancelar
            </Button>
            <Button
              type="submit"
              variant={passwordAction === 'disable' ? 'danger' : 'primary'}
              loading={passwordBusy}
              disabled={!currentPassword}
            >
              {modalMeta?.confirm ?? 'Continuar'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
