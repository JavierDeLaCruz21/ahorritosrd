import {
  EMPTY_SURVEY_STATE,
  SURVEY_STORAGE_PREFIX,
  dismissSurvey,
  evaluateSurveyEligibility,
  markSurveyAnswered,
  recordSurveyVisit,
  surveyRegistrationDate,
  type GoalDTO,
  type SurveyState,
  type TransactionListResponse,
} from '@ahorritosrd/shared';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { apiFetch } from './api';
import { FEEDBACK_SURVEY_URL } from './brand';
import { todayISO } from './format';
import { useSession } from './queries';

/**
 * Estado local de la encuesta de satisfacción, aislado por usuario en este
 * dispositivo. No guarda datos financieros ni se envía al servidor: solo cuenta
 * días distintos de visita y si se cerró o respondió el aviso.
 */
const listeners = new Set<() => void>();

function storageKey(userId: string): string {
  return `${SURVEY_STORAGE_PREFIX}:${userId}`;
}

function readRaw(userId: string | null): string | null {
  if (!userId) return null;
  try {
    return localStorage.getItem(storageKey(userId));
  } catch {
    return null;
  }
}

function parseSurveyState(raw: string | null): SurveyState {
  if (!raw) return EMPTY_SURVEY_STATE;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return EMPTY_SURVEY_STATE;
    const value = parsed as Partial<Record<keyof SurveyState, unknown>>;
    return {
      visitDays:
        typeof value.visitDays === 'number' &&
        Number.isInteger(value.visitDays) &&
        value.visitDays >= 0
          ? value.visitDays
          : 0,
      lastVisitDate: typeof value.lastVisitDate === 'string' ? value.lastVisitDate : null,
      dismissedAtMs:
        typeof value.dismissedAtMs === 'number' && Number.isFinite(value.dismissedAtMs)
          ? value.dismissedAtMs
          : null,
      answeredAtMs:
        typeof value.answeredAtMs === 'number' && Number.isFinite(value.answeredAtMs)
          ? value.answeredAtMs
          : null,
    };
  } catch {
    return EMPTY_SURVEY_STATE;
  }
}

function writeSurveyState(userId: string, state: SurveyState): void {
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify(state));
  } catch {
    // Sin almacenamiento disponible: la encuesta queda oculta y la app sigue normal.
  }
  for (const listener of listeners) listener();
}

function subscribeSurvey(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith(`${SURVEY_STORAGE_PREFIX}:`)) listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

/** Registra el uso de hoy (una vez por día calendario en Santo Domingo). */
export function recordSurveyVisitForUser(userId: string, today: string): void {
  const current = parseSurveyState(readRaw(userId));
  const next = recordSurveyVisit(current, today);
  if (next !== current) writeSurveyState(userId, next);
}

export interface FeedbackSurvey {
  visible: boolean;
  url: string;
  dismiss: () => void;
  markAnswered: () => void;
}

export function useFeedbackSurvey(): FeedbackSurvey {
  const session = useSession();
  const user = session.data?.user;
  const userId = user?.id ?? null;

  const raw = useSyncExternalStore(
    subscribeSurvey,
    () => readRaw(userId),
    () => null,
  );
  const state = useMemo(() => parseSurveyState(raw), [raw]);

  const today = todayISO();
  const registrationDate = user ? surveyRegistrationDate(user.createdAt) : null;
  const nowMs = Date.now();
  const baseInput =
    userId && registrationDate
      ? {
          surveyUrl: FEEDBACK_SURVEY_URL,
          registrationDate,
          today,
          state,
          nowMs,
        }
      : null;

  // Primero se valida todo lo local (URL, antigüedad, visitas, cooldown/respuesta);
  // solo entonces se consulta la API para confirmar que hay actividad real.
  const localGatePassed = baseInput
    ? evaluateSurveyEligibility({ ...baseInput, hasActivity: true }).visible
    : false;

  const activityQuery = useQuery({
    queryKey: ['feedback-survey-activity', userId],
    queryFn: async () => {
      const [goals, transactions] = await Promise.all([
        apiFetch<GoalDTO[]>('/goals'),
        apiFetch<TransactionListResponse>('/transactions?limit=1'),
      ]);
      return goals.length > 0 || transactions.total > 0;
    },
    enabled: localGatePassed,
    staleTime: 5 * 60_000,
    retry: false,
  });

  const decision = baseInput
    ? evaluateSurveyEligibility({
        ...baseInput,
        hasActivity: activityQuery.data === true,
      })
    : null;

  const dismiss = useCallback(() => {
    if (!userId) return;
    writeSurveyState(userId, dismissSurvey(parseSurveyState(readRaw(userId)), Date.now()));
  }, [userId]);

  const markAnswered = useCallback(() => {
    if (!userId) return;
    writeSurveyState(userId, markSurveyAnswered(parseSurveyState(readRaw(userId)), Date.now()));
  }, [userId]);

  return {
    visible: decision?.visible === true,
    url: FEEDBACK_SURVEY_URL,
    dismiss,
    markAnswered,
  };
}
