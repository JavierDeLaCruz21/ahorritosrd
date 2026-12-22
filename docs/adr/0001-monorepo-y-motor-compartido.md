# ADR 0001 — Monorepo pnpm con un motor 50/30/20 compartido

- **Estado:** Aceptado
- **Fecha:** 2026-12

## Contexto

AhorritosRD tiene tres piezas con reglas de negocio en común: la API (Node + Fastify),
la web (React) y las pruebas. La regla 50/30/20, el cálculo de la quincena, el
formato de dinero en RD$ y los contratos de entrada/salida deben coincidir
exactamente entre el servidor y la interfaz. Si se duplican, es cuestión de tiempo
para que la UI muestre un número y la API guarde otro.

Además es un proyecto de portafolio: interesa que la arquitectura sea legible y
que el conocimiento financiero quede aislado y muy testeado.

## Decisión

Un monorepo con **pnpm workspaces** y tres paquetes:

| Paquete           | Responsabilidad                                                                                                        |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `packages/shared` | Motor 50/30/20 puro + utilidades de dinero, fechas y quincenas + esquemas Zod (DTOs). Se compila con `tsup` a `dist/`. |
| `apps/api`        | Fastify 5 + Prisma 6 + PostgreSQL. Autenticación, persistencia, orquestación y respuestas DTO.                         |
| `apps/web`        | React 19 + Vite 7 + Tailwind CSS 4 + PWA. Consume la API y reutiliza el motor para vistas previas y simulaciones.      |

Reglas de dependencia:

- `shared` no depende de nadie del monorepo (solo de `zod`). No conoce Fastify,
  Prisma, React ni el DOM.
- `api` y `web` dependen de `shared` mediante `workspace:*`.
- El motor (`engine.ts`, `rule.ts`, `simulate.ts`, `feasibilityCheck`) es **puro y
  determinista**: recibe datos ya consultados y devuelve un resultado; no lee reloj
  ni base de datos (la fecha "hoy" se inyecta con `todayInSantoDomingo()`).

## Alternativas consideradas

1. **Repositorios separados.** Más fricción para mantener contratos; obliga a
   publicar `shared` en un registro privado o a copiar código.
2. **Lógica solo en el backend y UI "tonta".** La web necesita previsualizar el
   reparto mientras se escribe el ingreso, diagnosticar si la regla es viable en
   el onboarding/ajustes y simular escenarios ("¿Y si…?") sin ida y vuelta al
   servidor. Reimplementarlo en TypeScript duplicaría las reglas.
3. **Monorepo con Nx/Turborepo.** Innecesario para tres paquetes; pnpm scripts
   bastan y mantienen el proyecto fácil de entender.

## Consecuencias

- **Positivas:** una sola fuente de verdad para las reglas; las 142 pruebas del
  motor protegen a la API y a la web a la vez; los tipos de request/response se
  comparten vía Zod + `z.infer`.
- **Negativas:** hay que compilar `shared` antes de typechequear/probar API o web
  (`pnpm --filter @ahorritosrd/shared build`; el script raíz `pnpm test`/`pnpm typecheck`
  ya lo hace). En Docker y CI se ejecuta ese paso explícitamente.
- La API expone DTOs explícitos y no devuelve modelos de Prisma directamente, para
  que un cambio de esquema no filtre campos internos (hash de contraseña, tokens).
