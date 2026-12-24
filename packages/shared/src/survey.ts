import { diffDays, todayInSantoDomingo, type ISODate } from './dates';

/**
 * Reglas de la encuesta de satisfacción (Google Forms).
 *
 * La idea es pedir feedback solo a personas que ya han usado la app lo suficiente:
 * cuenta con al menos 3 días, visitas en al menos 3 días distintos y al menos un
 * movimiento o meta registrados. Si la persona cierra el aviso, se respeta un
 * cooldown de 14 días; si marca «Ya respondí», no se vuelve a mostrar.
 * El botón también queda oculto mientras no haya URL https configurada.
 */
export const SURVEY_STORAGE_PREFIX = 'ahorritosrd-feedback-v1';

export const SURVEY_RULES = {
  minDaysSinceRegistration: 3,
  minVisitDays: 3,
  cooldownDaysAfterDismiss: 14,
} as const;

export interface SurveyState {
  /** Días distintos (zona horaria de Santo Domingo) en que se abrió la app. */
  visitDays: number;
  lastVisitDate: ISODate | null;
  /** Marca de tiempo (ms) en que se cerró el aviso con «Ahora no». */
  dismissedAtMs: number | null;
  /** Marca de tiempo (ms) en que la persona indicó «Ya respondí». */
  answeredAtMs: number | null;
}

export const EMPTY_SURVEY_STATE: SurveyState = {
  visitDays: 0,
  lastVisitDate: null,
  dismissedAtMs: null,
  answeredAtMs: null,
};

/** Suma una visita si es el primer uso del día; no muta el estado original. */
export function recordSurveyVisit(state: SurveyState, today: ISODate): SurveyState {
  if (state.lastVisitDate === today) return state;
  return { ...state, visitDays: state.visitDays + 1, lastVisitDate: today };
}

/** Cierra el aviso temporalmente (cooldown). */
export function dismissSurvey(state: SurveyState, nowMs: number): SurveyState {
  return { ...state, dismissedAtMs: nowMs };
}

/** Marca la encuesta como respondida (oculta de forma permanente en el dispositivo). */
export function markSurveyAnswered(state: SurveyState, nowMs: number): SurveyState {
  return { ...state, answeredAtMs: nowMs };
}

export type SurveyGateReason =
  | 'visible'
  | 'not-configured'
  | 'answered'
  | 'cooldown'
  | 'new-account'
  | 'few-visits'
  | 'no-activity';

export interface SurveyEligibilityInput {
  surveyUrl: string;
  registrationDate: ISODate;
  today: ISODate;
  state: SurveyState;
  hasActivity: boolean;
  nowMs: number;
}

export interface SurveyEligibility {
  visible: boolean;
  reason: SurveyGateReason;
}

/**
 * Decide si la encuesta debe mostrarse y por qué. Solo acepta URLs https para
 * evitar enlaces vacíos o esquemas no seguros (p. ej. `javascript:`).
 */
export function evaluateSurveyEligibility(input: SurveyEligibilityInput): SurveyEligibility {
  const { surveyUrl, registrationDate, today, state, hasActivity, nowMs } = input;

  if (!/^https:\/\//i.test(surveyUrl.trim())) {
    return { visible: false, reason: 'not-configured' };
  }
  if (state.answeredAtMs !== null) {
    return { visible: false, reason: 'answered' };
  }
  if (state.dismissedAtMs !== null) {
    const cooldownMs = SURVEY_RULES.cooldownDaysAfterDismiss * 86_400_000;
    if (nowMs - state.dismissedAtMs < cooldownMs) {
      return { visible: false, reason: 'cooldown' };
    }
  }
  if (diffDays(registrationDate, today) < SURVEY_RULES.minDaysSinceRegistration) {
    return { visible: false, reason: 'new-account' };
  }
  if (state.visitDays < SURVEY_RULES.minVisitDays) {
    return { visible: false, reason: 'few-visits' };
  }
  if (!hasActivity) {
    return { visible: false, reason: 'no-activity' };
  }
  return { visible: true, reason: 'visible' };
}

/** Fecha calendario en Santo Domingo de un timestamp ISO (p. ej. `User.createdAt`). */
export function surveyRegistrationDate(createdAtIso: string): ISODate | null {
  const date = new Date(createdAtIso);
  if (Number.isNaN(date.getTime())) return null;
  return todayInSantoDomingo(date);
}
