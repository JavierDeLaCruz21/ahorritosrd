# ADR 0006 — Gastos compartidos fuera de la v1

- **Estado:** Aceptado
- **Fecha:** 2026-12

## Contexto

El plan original incluía dividir gastos con compañeros de piso o pareja. Es una
necesidad real del público objetivo, pero introduce un dominio nuevo: invitaciones,
roles, reglas de división (partes iguales, porcentajes, montos exactos), liquidaciones
("quién le debe a quién"), notificaciones y reconciliación de pagos parciales.
Eso multiplica el tamaño de la base de datos, de la API y de la UI, y distrae de
las prioridades de portafolio: regla 50/30/20 sólida, UX pulida, app desplegada y
arquitectura limpia.

## Decisión

- **La v1 no incluye gastos compartidos.** El alcance queda en finanzas personales:
  ingresos, gastos, gastos fijos, metas de ahorro, presupuesto 50/30/20, reportes y
  simulador.
- El modelo de datos no añade tablas de grupos ni "households". Cada usuario es
  dueño de sus propios datos (`userId` en todas las tablas de negocio).
- Se deja preparado el camino en el roadmap (v2) sin prometer fechas en la UI.

## Alternativas consideradas

- **Incluirlo en v1 con modelo simplificado.** Aun así exige UI de grupos, estados
  de deudas y pruebas; retrasaría el despliegue y la madurez del núcleo.
- **"Splitwise dentro de AhorritosRD".** Cambia el foco del producto y compite con
  apps especializadas; AhorritosRD aporta más valor explicando cómo un gasto compartido
  encaja en tus sobres.

## Consecuencias

- Todas las consultas de negocio filtran por `userId` y las pruebas de integración
  verifican aislamiento entre usuarios (un usuario no puede leer ni modificar
  recursos de otro: 404).
- En v2, un gasto compartido se modelará como: transacción personal (tu parte) +
  registro de "me deben" con liquidaciones; el sobre de la transacción personal se
  mantiene igual. Cuando exista, el motor 50/30/20 no debería cambiar.
