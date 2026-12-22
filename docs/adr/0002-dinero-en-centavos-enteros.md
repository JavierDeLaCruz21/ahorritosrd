# ADR 0002 — Dinero en centavos enteros y fechas de negocio como `YYYY-MM-DD`

- **Estado:** Aceptado
- **Fecha:** 2026-12

## Contexto

Un gestor de gastos no puede permitirse `0.1 + 0.2 !== 0.3`. Los errores de
redondeo se acumulan en saldos, porcentajes y aportes a metas. Además, "el mes en
curso" depende de la zona horaria de la persona: en República Dominicana es
`America/Santo_Domingo` (UTC−4, sin horario de verano), no UTC.

## Decisión

### Dinero

- Todo el dinero viaja y se guarda como **centavos enteros** (`Int` en PostgreSQL,
  `number` entero en TypeScript). `RD$ 1,234.56` → `123456`.
- Límite por movimiento: `MAX_AMOUNT_CENTS = 999_999_999` (RD$ 9,999,999.99), que
  cabe cómodamente en un `INT` de 4 bytes.
- El parseo de texto escrito por la persona (`"1,234.56"`, `"1234,56"`, `"RD$ 1,234"`)
  se centraliza en `parseAmountToCents()` y el formateo en `formatDop()` con
  `Intl.NumberFormat('es-DO', { currency: 'DOP' })`.
- Los porcentajes de la regla se guardan en **puntos básicos enteros** (`Bps`, 50 %
  = `5000`) y deben sumar exactamente `10000`. Así no hay `49.999999 %`.
- Repartos y divisiones usan redondeo explícito que garantiza que la suma de las
  partes sea igual al total (el residuo se asigna de forma determinista).

### Fechas

- Las fechas de negocio (día de un movimiento, vencimiento de un gasto fijo,
  fecha límite de una meta) son cadenas `YYYY-MM-DD` (`ISODate`), no timestamps.
  Un gasto del 15 de diciembre pertenece a diciembre sin importar a qué hora se
  registró.
- En PostgreSQL se guardan como `DATE` (traducidas con `isoDateToUtcDate()` a
  medianoche UTC) y se leen de vuelta con `dateToISODate()`.
- Los meses presupuestales son claves `YYYY-MM`.
- "Hoy" se calcula siempre con `todayInSantoDomingo()`, que usa
  `Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santo_Domingo' })`.

## Alternativas consideradas

- **`Decimal` de Prisma/PostgreSQL.** Correcto en precisión, pero obliga a convertir
  a `Decimal`/`string` en cada capa y complica la aritmética en el frontend. Los
  centavos enteros son más simples y suficientemente exactos para RD$.
- **Guardar timestamps en UTC para los días de negocio.** Genera errores de "día
  equivocado" cerca de medianoche para personas en UTC−4.
- **Calcular "hoy" en el cliente y enviarlo.** Un cliente con reloj o zona horaria
  mal configurados corrompería el mes en curso; el servidor es la autoridad.

## Consecuencias

- Las pruebas del motor y de la API usan fechas inyectadas, por lo que son
  deterministas aunque se ejecuten en otro huso horario.
- La UI nunca opera con dólares flotantes: mantiene el texto tal cual se escribe
  (`MoneyInput`) y convierte a centavos con `parseAmountToCents()` al enviar.
- Regla práctica para contribuir: si una función recibe dinero, recibe un entero de
  centavos; si devuelve dinero, devuelve un entero de centavos.
