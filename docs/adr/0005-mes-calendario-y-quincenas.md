# ADR 0005 — Periodo mensual calendario con lectura quincenal

- **Estado:** Aceptado
- **Fecha:** 2026-12

## Contexto

La regla 50/30/20 es mensual, pero en República Dominicana una gran parte de los
salarios se paga quincenalmente (típicamente el día 15 y el último día del mes).
La pregunta cotidiana de la persona no es solo "¿cuánto tengo para el mes?", sino
"¿cuánto puedo gastar en esta quincena?". A la vez, cambiar de periodo de
presupuesto según la fecha de pago complica reportes, gastos fijos y comparaciones.

## Decisión

- El **periodo presupuestal es siempre el mes calendario** (`YYYY-MM`). Los gastos
  fijos vencen un día del mes, los reportes son mensuales y los sobres se calculan
  por mes.
- El perfil guarda `frequency: 'MONTHLY' | 'SEMIMONTHLY'` y `firstPayDay` (1–28).
- `schedule.ts` divide el mes en **segmentos de cobro** (`CycleSegment`):
  - `MONTHLY`: un segmento `[1 .. último día]`.
  - `SEMIMONTHLY`: `[1 .. firstPayDay]` y `[firstPayDay + 1 .. último día]`. Si
    `firstPayDay` es mayor o igual al último día del mes, hay un solo segmento.
- La lectura por quincena es **la mitad del mes**: en la UI, el ingreso estimado
  por quincena es `round(ingreso base / 2)` y la referencia de cada sobre es
  `floor(sobre mensual / 2)`. Es una guía para el día a día; el cálculo oficial
  (estado, alertas, reportes) siempre es mensual. La UI muestra la "quincena en
  curso" (la que contiene la fecha de hoy), los días restantes del segmento y el
  porcentaje del segmento ya transcurrido.
- El día de pago se usa como **lectura** del presupuesto (contexto y tarjeta "Tu
  ciclo de cobro"), no como límite de cálculo: los sobres, gastos y reportes siguen
  siendo mensuales.

## Alternativas consideradas

- **Presupuesto por quincena (periodo móvil de 15 días).** Duplica la complejidad
  de gastos fijos, reportes y metas; además muchos gastos (alquiler, servicios)
  son mensuales.
- **Periodo que empieza el día de pago (ciclo móvil).** Confunde a quien cobra el
  15 y el 30 porque "su mes" no coincide con el calendario y los reportes dejan de
  ser comparables mes a mes.
- **Ignorar la frecuencia de pago.** Se pierde el contexto local que hace cercana
  la app ("hasta el 31 quedan 11 días" ya es información accionable).

## Consecuencias

- El motor recibe `frequency` y `firstPayDay` en el perfil y devuelve
  `status.cycle = { start, end, index, count, daysLeft }`.
- Los gastos fijos no se dividen entre quincenas: se reservan completos en su
  sobre desde el inicio del mes (ver `docs/business-rules.md`). La UI explica que
  cada quincena recibe la mitad del sobre, pero los fijos se cubren con el mes.
- Las pruebas de `schedule.ts` cubren meses de 28/29/30/31 días y `firstPayDay`
  en los bordes (1 y 28).
