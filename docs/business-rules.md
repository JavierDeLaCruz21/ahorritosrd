# Reglas de negocio — AhorritosRD

Este documento describe el comportamiento financiero de la app tal como lo implementa
`packages/shared` (motor puro) y lo orquesta `apps/api`. Es la referencia para
entender por qué un número aparece en pantalla.

## 1. Los tres sobres

Cada peso del ingreso base se reparte según la regla del perfil (por defecto
**50 % Necesidades · 30 % Deudas · 20 % Ahorro y deudas**). El reparto se calcula
con `allocateIncome(basisCents, rule)` y **la suma de los tres sobres es siempre
igual al ingreso base** (el residuo de centavos se asigna de forma determinista).

| Sobre               | Qué entra                                                                                      |
| ------------------- | ---------------------------------------------------------------------------------------------- |
| **Necesidades**     | Vivienda, servicios, supermercado, transporte, salud, seguros, cuotas mínimas de deudas.       |
| **Deudas**          | Pago de deudas y gastos personales: tarjetas, préstamos, cuotas, delivery, salidas, streaming… |
| **Ahorro y deudas** | Aportes a metas de ahorro, fondo de emergencia, pagos extra a deudas.                          |

Los gastos fijos solo pueden pertenecer a categorías de **Necesidades** o **Deudas**.
Un gasto con categoría de Ahorro se registra como aporte a una meta o como gasto
normal de una categoría del sobre de Ahorro.

## 2. Ingreso base del mes

`basisCents` es el ingreso sobre el que se calculan los sobres de un mes:

- **Mes en curso:** `max(ingreso neto mensual del perfil, ingresos registrados en el mes)`.
  Si todavía no has recibido nada, se presupuesta con tu ingreso esperado; si
  recibes más (bonos, freelance), los sobres crecen con lo recibido.
- **Mes pasado:** lo realmente recibido si hubo ingresos; si no, el ingreso del perfil.
- **Mes futuro:** el ingreso neto mensual del perfil.

`incomeType` (`FIXED` / `VARIABLE`) es contexto para la UI y el onboarding; la
fórmula de la base es la misma para ambos.

## 3. Gastos fijos y reservas

- Un gasto fijo activo (alquiler, luz, streaming…) tiene un monto y un día de
  vencimiento (1–31; en meses más cortos se usa el último día).
- **Reserva (`committedCents`):** mientras un gasto fijo activo no tenga un
  movimiento vinculado en el mes, su monto se reserva dentro de su sobre. No es
  dinero gastado todavía, pero reduce tu disponible y cuenta para el % usado.
- **Pagar un fijo:** se crea un gasto normal con `fixedExpenseId`. La API fuerza la
  categoría del fijo, exige que esté activo y permite **un solo pago por fijo y
  mes** (`409 FIXED_ALREADY_PAID`; mover el movimiento a otro mes donde ya hay pago
  también da 409). Al pagarlo, la reserva desaparece y el monto pasa a "gastado".
- **Deshacer pago:** se elimina el movimiento vinculado; el fijo vuelve a quedar
  reservado.
- Si se elimina un gasto fijo, sus movimientos históricos se conservan con
  `fixedExpenseId = null` (dejan de descontar reservas y siguen contando como gasto).
- Los fijos inactivos no reservan ni se pueden pagar.

## 4. Cálculo de cada sobre

Para cada sobre (`NEEDS`, `WANTS`, `SAVINGS`):

```
gastado       = gastos del mes con bucket del sobre
                (+ aportes a metas del mes si el sobre es SAVINGS)
reservado     = fijos activos del sobre sin pago vinculado este mes
usado         = gastado + reservado
disponible    = asignado - usado        (negativo = excedido)
% usado       = usado / asignado * 100   (0 % si asignado = 0)
```

El **bucket de un gasto** es una instantánea (`Transaction.bucket`) tomada al
crearlo a partir de su categoría, y se reescribe si se cambia la categoría del
movimiento. Cambiar el sobre de una categoría después **no** reclasifica el pasado.
Los ingresos no tienen bucket.

### Proyección al cierre

Para Needs y Wants (en el mes en curso):

```
proyección = gastado + reservado + (gasto variable / días transcurridos) * días restantes
```

donde "gasto variable" excluye los pagos de fijos (esos ya se cuentan completos).
Los aportes a metas y los fijos no se extrapolan.

### Estados (`BucketStatusLevel`)

| Sobre                    | `OVER`                             | `WATCH`                                                                                                  | `ON_TRACK`                                                             |
| ------------------------ | ---------------------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| **Necesidades / Deudas** | `usado > asignado` (cualquier mes) | Solo en el mes en curso: `% usado ≥ 80` **o** proyección > asignado                                      | Resto. En meses cerrados, terminar dentro del sobre es haber cumplido. |
| **Ahorro**               | Nunca                              | Faltó para la meta: mes pasado con ahorro < asignado, o mes en curso yendo por detrás del ritmo esperado | Meta cubierta o al día, o sin ingresos recibidos aún, o asignado = 0   |

Ritmo esperado de ahorro en el mes en curso:

```
esperado = asignado * min(1, ingresos recibidos / ingreso base)
ON_TRACK si (gastado en ahorro) >= esperado * 0.8
```

Es decir: si apenas has recibido la primera quincena, se espera proporcionalmente
menos ahorro; se marca `WATCH` cuando vas por debajo del 80 % de ese ritmo.

### Gasto diario seguro (`safeDailyCents`)

- Needs y Wants, mes en curso: `max(0, disponible) / (días restantes del mes + 1)`
  (incluye hoy).
- `null` en Ahorro. `0` en meses que no son el actual.
- La tarjeta "Puedes gastar hoy" del tablero suma el gasto diario seguro de Needs y
  Wants (`safeDailyCents` de cada uno, que ya es 0 si el sobre está excedido). No
  incluye los fijos pendientes, porque ya están reservados dentro del sobre.

### Totales y salud financiera

```
ahorrado del mes   = gastado del sobre Ahorro (incluye aportes a metas)
tasa de ahorro     = ahorrado / ingreso base * 100
disponible total   = asignado total - gastado total - reservado total
```

| Salud      | Condición                                                            |
| ---------- | -------------------------------------------------------------------- |
| `CRITICAL` | `disponible total < 0` (los gastos del mes superan el ingreso base). |
| `AT_RISK`  | Algún sobre de gasto está `WATCH` u `OVER`, o Ahorro está `WATCH`.   |
| `GOOD`     | Todo lo demás.                                                       |

## 5. Alertas y sugerencias

| Código                        | Severidad | Cuándo                                                                                                        |
| ----------------------------- | --------- | ------------------------------------------------------------------------------------------------------------- |
| `OVERSPENT`                   | danger    | Disponible total < 0.                                                                                         |
| `NEEDS_OVER` / `WANTS_OVER`   | danger    | Sobres de gasto en `OVER`.                                                                                    |
| `NEEDS_WATCH` / `WANTS_WATCH` | warning   | Sobres de gasto en `WATCH` (solo mes en curso).                                                               |
| `SAVINGS_MET`                 | success   | Ahorro asignado > 0 y ahorrado + reservado ≥ asignado.                                                        |
| `SAVINGS_BEHIND`              | warning   | Ahorro en `WATCH` y por debajo de la meta.                                                                    |
| `SAVINGS_PENDING`             | info      | Mes en curso, ahorro asignado > 0, aún sin completar, no está en `WATCH`, y ya entró algún ingreso en el mes. |

| Sugerencia                                  | Cuándo                                                                                |
| ------------------------------------------- | ------------------------------------------------------------------------------------- |
| `NEEDS_COVER` / `WANTS_COVER`               | El sobre se pasó: recortar el exceso en lo que queda del mes.                         |
| `NEEDS_FROM_SAVINGS` / `WANTS_FROM_SAVINGS` | Si se cubriera el exceso desde el ahorro, muestra la nueva tasa de ahorro resultante. |
| `SAVINGS_TOPUP`                             | Ahorro en `WATCH` con monto pendiente: cuánto apartar del próximo ingreso.            |

## 6. Ciclo de cobro (quincena)

- `frequency = MONTHLY`: un ciclo que abarca todo el mes.
- `frequency = SEMIMONTHLY`: dos ciclos, `[1 .. firstPayDay]` y
  `[firstPayDay + 1 .. último día del mes]`. `firstPayDay` está entre 1 y 28.
- En el mes en curso, `status.cycle` indica el segmento que contiene la fecha de
  hoy, `index` (0-based), `count` (1 o 2) y `daysLeft` (incluyendo hoy). En otros
  meses `count = 1` y `daysLeft = 0`.
- El cálculo oficial es mensual. La lectura por quincena es una referencia: mitad
  del sobre (`floor(asignado / 2)`) y mitad del ingreso (`round(ingreso base / 2)`).

## 7. Diagnóstico de viabilidad de la regla

`feasibilityCheck({ netMonthlyCents, fixedNeedsCents, rule })`:

1. Calcula el reparto con la regla propuesta.
2. Si `fixedNeedsCents <= needsCents`, la regla es **viable** y devuelve el excedente
   para necesidades variables (`needsSurplusCents`).
3. Si los fijos superan el ingreso neto, no hay regla posible:
   `fixedNeedsExceedIncomeCents > 0` y mensaje para subir ingresos o bajar fijos.
4. Si los fijos caben en el ingreso pero no en Needs, construye una **regla sugerida**:
   - Necesidades sube hasta el porcentaje mínimo que cubre los fijos.
   - El recorte sale primero de Deudas.
   - El ahorro se mantiene en al menos el 20 % (`savingsPreserved`) siempre que
     alcance; si no alcanza, se recorta también el ahorro y se reporta.
   - `adjustedRule` y `adjustedAllocation` usan puntos básicos enteros y suman 100 %.

Reglas de UI/onboarding:

- La regla por defecto es siempre 50/30/20 (`STRICT`).
- Solo se guarda como `ADJUSTED` si difiere de 50/30/20. Volver a 50/30/20 la marca
  `STRICT` de nuevo.
- Si se guarda una regla no viable, la UI lo advierte antes y después (no lo bloquea
  el servidor).

## 8. Metas de ahorro

- `savedCents` = suma de todos los aportes de la meta (incluido el aporte inicial del
  ahorro previo); `remainingCents = max(0, target - saved)`;
  `pct = round2(saved / target * 100)` (puede superar 100 si se ahorró de más).
- `contributedThisMonthCents` = aportes de la meta dentro del mes consultado (en
  `GET /budget/status`, el mes evaluado; en el resto de endpoints, el mes actual),
  **excluyendo** los aportes marcados `isInitial = true` (ahorro previo declarado en
  el onboarding).
- Al crear una meta con aporte inicial o al aportar, si lo ahorrado alcanza o supera
  la meta, la meta pasa a `COMPLETED` automáticamente.
- `PATCH /goals/:id` mantiene coherente el estado con lo ahorrado vs. la meta, salvo
  que se envíe `status` explícitamente (`ACTIVE` / `ARCHIVED`).
- Los aportes del mes (no iniciales) suman al sobre de **Ahorro** igual que un gasto
  del sobre. El aporte inicial del onboarding suma a la meta y a su progreso, pero
  **no** al ahorro del mes ni a los reportes mensuales.
- `suggestedMonthlyCents` solo aplica a metas `ACTIVE`: si no hay fecha límite es
  `null`; si ya está completa, `0`; si hay fecha, reparte lo que falta entre los
  meses restantes (mínimo 1) y redondea hacia arriba a pesos completos.
- `GET /goals` sin `status` devuelve las metas no archivadas (`ACTIVE` + `COMPLETED`).
  Las archivadas se consultan con `?status=ARCHIVED` y no cuentan para el ahorro
  mostrado en el tablero.
- Una meta archivada no acepta aportes (`409 GOAL_ARCHIVED`).
- Eliminar un aporte revierte el ahorro y recalcula el estado de la meta.

## 9. Reportes mensuales

`GET /reports/monthly?months=6&endMonth=YYYY-MM` devuelve, para cada mes del rango:

- Ingreso recibido, ingreso base, resumen de cada sobre (asignado, gastado,
  reservado, % usado, estado), ahorro del mes, tasa de ahorro y salud.
- Todos los meses se evalúan con la **regla y los gastos fijos activos actuales**,
  usando el motor 50/30/20. Los meses pasados se evalúan "al cierre" (sin
  proyección) y los futuros "al inicio".

El simulador **"¿Y si…?"** de la web es local (no toca la API):

```
ahorro mensual base      = asignado a Ahorro
ahorro mensual escenario = asignado a Ahorro + recorteNeeds + recorteWants
proyección a N meses     = ahorroActualEnMetas + ahorroMensual * N
```

Es una proyección simple, sin rendimientos ni inflación, para comparar escenarios
de recorte dentro de tu regla actual.

## 10. Otras reglas de integridad

- **Categorías:** nombre único por usuario y tipo sin distinguir mayúsculas
  (`409 CATEGORY_EXISTS`). No se puede eliminar una categoría con movimientos o
  gastos fijos asociados (`409 CATEGORY_IN_USE`), sean o no predeterminadas. Las de
  ingreso no tienen sobre.
- **Movimientos:** monto positivo en centavos; fecha `YYYY-MM-DD` válida; categoría
  del usuario y del tipo correcto (`INVALID_CATEGORY`). En `PATCH` solo se pueden
  cambiar `amountCents`, `date`, `categoryId` y `note`; el tipo y el `fixedExpenseId`
  no se modifican (se ignoran si se envían). Cambiar de categoría reescribe el
  bucket del gasto.
- **Onboarding:** `POST /onboarding/complete` crea/actualiza el perfil, los gastos
  fijos elegidos (categorías de gasto del usuario) y la primera meta.
  - `hasPriorSavings = true`: exige `goal` y `goal.initialContributionCents > 0`;
    el monto no puede superar `goal.targetCents`. La meta se crea en la misma
    transacción con un `GoalContribution` `isInitial = true` y la fecha del día en
    Santo Domingo (nota «Ahorro previo al registrarte»); si el aporte cubre la meta,
    queda `COMPLETED`. Si falta la meta o el monto, o el monto supera la meta, la
    petición responde `400 VALIDATION_ERROR` y no se guarda nada (ni perfil ni meta
    ni aporte).
  - `hasPriorSavings = false` (por defecto): la meta es opcional y no se acepta
    `initialContributionCents`. Cambiar la respuesta a «No tengo ahorro previo»
    permite completar el onboarding sin meta y sin dejar dinero «en el aire».
  - El mismo contrato aplica a cuentas creadas con correo y con Google.
- **Aislamiento:** cada recurso pertenece a un usuario; acceder a un recurso ajeno
  responde 404.
