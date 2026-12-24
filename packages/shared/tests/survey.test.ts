import { describe, expect, it } from 'vitest';
import {
  EMPTY_SURVEY_STATE,
  SURVEY_RULES,
  dismissSurvey,
  evaluateSurveyEligibility,
  markSurveyAnswered,
  recordSurveyVisit,
  surveyRegistrationDate,
  type SurveyEligibilityInput,
} from '../src/survey';

const URL = 'https://docs.google.com/forms/d/e/ejemplo/viewform';

function eligibleInput(overrides: Partial<SurveyEligibilityInput> = {}): SurveyEligibilityInput {
  return {
    surveyUrl: URL,
    registrationDate: '2026-12-01',
    today: '2026-12-10',
    state: { visitDays: 3, lastVisitDate: '2026-12-10', dismissedAtMs: null, answeredAtMs: null },
    hasActivity: true,
    nowMs: Date.parse('2026-12-10T12:00:00-04:00'),
    ...overrides,
  };
}

describe('encuesta de satisfacción: estado local', () => {
  it('cuenta una visita por día calendario sin mutar el estado original', () => {
    const first = recordSurveyVisit(EMPTY_SURVEY_STATE, '2026-12-10');
    expect(first).toEqual({ ...EMPTY_SURVEY_STATE, visitDays: 1, lastVisitDate: '2026-12-10' });
    expect(EMPTY_SURVEY_STATE.visitDays).toBe(0);

    const sameDay = recordSurveyVisit(first, '2026-12-10');
    expect(sameDay).toBe(first);

    const nextDay = recordSurveyVisit(first, '2026-12-11');
    expect(nextDay.visitDays).toBe(2);
    expect(nextDay.lastVisitDate).toBe('2026-12-11');
  });

  it('cerrar el aviso y marcar «Ya respondí» conservan las visitas', () => {
    const state = { ...EMPTY_SURVEY_STATE, visitDays: 3, lastVisitDate: '2026-12-10' };
    const dismissed = dismissSurvey(state, 1_000);
    expect(dismissed).toEqual({ ...state, dismissedAtMs: 1_000 });
    expect(state.dismissedAtMs).toBeNull();

    const answered = markSurveyAnswered(dismissed, 2_000);
    expect(answered).toEqual({ ...state, dismissedAtMs: 1_000, answeredAtMs: 2_000 });
    expect(dismissed.answeredAtMs).toBeNull();
  });
});

describe('encuesta de satisfacción: elegibilidad', () => {
  it('queda oculta sin URL configurada o con una URL que no sea https', () => {
    expect(evaluateSurveyEligibility(eligibleInput({ surveyUrl: '' }))).toEqual({
      visible: false,
      reason: 'not-configured',
    });
    expect(evaluateSurveyEligibility(eligibleInput({ surveyUrl: '   ' })).reason).toBe(
      'not-configured',
    );
    expect(
      evaluateSurveyEligibility(eligibleInput({ surveyUrl: 'http://docs.google.com/forms/x' }))
        .reason,
    ).toBe('not-configured');
    expect(
      evaluateSurveyEligibility(eligibleInput({ surveyUrl: 'javascript:alert(1)' })).reason,
    ).toBe('not-configured');
  });

  it('muestra la encuesta cuando se cumplen todos los umbrales', () => {
    expect(evaluateSurveyEligibility(eligibleInput())).toEqual({
      visible: true,
      reason: 'visible',
    });
  });

  it('exige la antigüedad mínima desde el registro', () => {
    const before = evaluateSurveyEligibility(
      eligibleInput({
        registrationDate: '2026-12-08',
        today: '2026-12-10',
        state: { ...eligibleInput().state },
      }),
    );
    expect(before).toEqual({ visible: false, reason: 'new-account' });

    const exact = evaluateSurveyEligibility(
      eligibleInput({
        registrationDate: '2026-12-07',
        today: '2026-12-10',
        state: { ...eligibleInput().state },
      }),
    );
    expect(exact.visible).toBe(true);
    expect(SURVEY_RULES.minDaysSinceRegistration).toBe(3);
  });

  it('exige varias visitas en días distintos', () => {
    const state = { ...eligibleInput().state, visitDays: SURVEY_RULES.minVisitDays - 1 };
    expect(evaluateSurveyEligibility(eligibleInput({ state }))).toEqual({
      visible: false,
      reason: 'few-visits',
    });
  });

  it('exige al menos un movimiento o meta registrados', () => {
    expect(evaluateSurveyEligibility(eligibleInput({ hasActivity: false }))).toEqual({
      visible: false,
      reason: 'no-activity',
    });
  });

  it('si marca «Ya respondí» queda oculta aunque pase el cooldown', () => {
    const input = eligibleInput();
    const answered = markSurveyAnswered(input.state, input.nowMs);
    expect(
      evaluateSurveyEligibility({
        ...input,
        state: answered,
        nowMs: input.nowMs + 365 * 86_400_000,
      }),
    ).toEqual({ visible: false, reason: 'answered' });
  });

  it('tras cerrarla respeta el cooldown de 14 días y luego vuelve a mostrarse', () => {
    const input = eligibleInput();
    const dismissed = dismissSurvey(input.state, input.nowMs);
    const cooldownMs = SURVEY_RULES.cooldownDaysAfterDismiss * 86_400_000;

    expect(
      evaluateSurveyEligibility({ ...input, state: dismissed, nowMs: input.nowMs + 1_000 }),
    ).toEqual({ visible: false, reason: 'cooldown' });
    expect(
      evaluateSurveyEligibility({
        ...input,
        state: dismissed,
        nowMs: input.nowMs + cooldownMs - 1,
      }),
    ).toEqual({ visible: false, reason: 'cooldown' });
    expect(
      evaluateSurveyEligibility({
        ...input,
        state: dismissed,
        nowMs: input.nowMs + cooldownMs,
      }),
    ).toEqual({ visible: true, reason: 'visible' });
  });

  it('convierte createdAt a la fecha calendario de Santo Domingo', () => {
    // 02:30 UTC del 24 de diciembre todavía es 23 de diciembre en RD (UTC-4).
    expect(surveyRegistrationDate('2026-12-24T02:30:00.000Z')).toBe('2026-12-23');
    expect(surveyRegistrationDate('2026-12-24T04:00:00.000Z')).toBe('2026-12-24');
    expect(surveyRegistrationDate('no-es-fecha')).toBeNull();
  });
});
