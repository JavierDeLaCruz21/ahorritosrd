# ADR 0003 — Regla 50/30/20 estricta por defecto, flexible solo con diagnóstico

- **Estado:** Aceptado
- **Fecha:** 2026-12

## Contexto

La propuesta de AhorritosRD es la regla **50 % Necesidades · 30 % Deudas · 20 % Ahorro
y deudas**. Pero en República Dominicana muchos jóvenes que viven solos destinan
más de la mitad de su sueldo a alquiler, transporte y servicios. Si la app permite
cambiar los porcentajes libremente desde el primer segundo, la regla se vuelve
decorativa ("yo pongo 90 % deudas y listo"). Si la app se niega a aceptar la
realidad, la persona abandona.

## Decisión

1. **Valor por defecto: regla estricta 50/30/20** (`DEFAULT_RULE`, `ruleMode: 'STRICT'`).
   El onboarding y la API parten de ahí.
2. **La regla solo se ajusta con un diagnóstico de viabilidad**
   (`feasibilityCheck()` en `packages/shared/src/rule.ts`), que compara los gastos
   fijos activos de categorías de Necesidades contra el sobre de Necesidades:
   - Si los fijos caben en el 50 %, la regla es **viable** y se recomienda mantenerla.
   - Si los fijos superan el 50 % pero no el ingreso, se propone una **regla sugerida**
     (`adjustedRule` + `adjustedAllocation`): se sube Necesidades justo hasta cubrir
     los fijos y el recorte sale **primero de Deudas**.
   - El ahorro se **protege en ≥ 20 %** siempre que sea matemáticamente posible
     (`savingsPreserved`). Solo si los gastos fijos son tan altos que ni recortando
     todo Deudas se llega al 20 %, el ahorro baja y la UI lo advierte de forma
     explícita.
   - Si los fijos superan el ingreso neto (`fixedNeedsExceedIncomeCents > 0`), no es
     un problema de porcentajes: hay que aumentar el ingreso o reducir fijos.
3. **La API acepta cualquier regla válida** (puntos básicos enteros ≥ 0, suma 10000,
   validada con Zod). No bloquea guardar una regla "no viable" a nivel de servidor:
   el diagnóstico es una guía de producto, no una regla de integridad. Si se
   guarda una regla distinta a 50/30/20, `ruleMode` pasa a `'ADJUSTED'`; si vuelve
   a 50/30/20, vuelve a `'STRICT'`.
4. La UI muestra el diagnóstico **en vivo** tanto en el onboarding como en
   Ajustes → Regla 50/30/20, con botón "Aplicar regla sugerida" y "Restablecer
   50/30/20".

## Alternativas consideradas

- **Regla fija sin excepciones.** Ignora la realidad de los alquileres en Santo
  Domingo y empuja a la persona a mentir en sus datos o a abandonar.
- **Porcentajes totalmente libres.** Convierte la app en otra hoja de cálculo sin
  criterio financiero.
- **Validar la viabilidad solo en el servidor.** Peor UX (errores después de
  enviar) y el onboarding necesita mostrar el diagnóstico antes de crear la cuenta
  o justo después.

## Consecuencias

- El motor de viabilidad es puro y está cubierto por pruebas unitarias
  (`packages/shared/tests`), incluidos casos límite (fijos = ingreso, fijos > 50 %
  con y sin margen en Deudas).
- El onboarding no valida la viabilidad en `POST /onboarding/complete`: confía en
  que la UI ya la mostró. La regla guardada siempre cumple el contrato de suma 100 %.
- El reporte histórico evalúa todos los meses con la regla y los gastos fijos
  activos **actuales**, así que cambiar la regla en Ajustes recalcula también los
  sobres de meses anteriores. Lo que no se reescribe es la clasificación de cada
  movimiento: cada transacción guarda un snapshot de su sobre (`bucket`) al
  crearse o al cambiar de categoría. Ver `docs/business-rules.md`.
