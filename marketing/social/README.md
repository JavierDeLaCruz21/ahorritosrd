# Tarjetas para redes sociales · AhorritosRD

Carpeta con las 6 tarjetas promocionales de AhorritosRD en formato **1080 × 1350 px (4:5)**, pensadas para Instagram y WhatsApp.

## Archivos

- `tarjetas/01-objetivo-cada-quincena.png` — objetivo del proyecto y frase motivadora.
- `tarjetas/02-regla-50-30-20.png` — la regla 50/30/20 en RD$.
- `tarjetas/03-tu-mes-en-tres-sobres.png` — tablero, presupuesto vivo y ciclo quincenal.
- `tarjetas/04-ahorro-y-metas.png` — ahorro, metas y ahorro previo.
- `tarjetas/05-novedades-v1.1-seguridad.png` — 2FA, ahorro previo y encuesta.
- `tarjetas/06-novedades-v1.2-actualizaciones.png` — mejoras visibles de la v1.1 (2FA, ahorro previo y encuesta), PWA instalable, tema claro/oscuro y QR.
- `textos-publicacion.md` — pies de publicación y textos para estados de WhatsApp.
- `tarjetas.html` — diseño editable de las tarjetas (HTML/CSS con Manrope y capturas reales de la app).
- `render.mjs` — script que renderiza las 6 imágenes con Chrome headless.
- `assets/` — fuente Manrope y código QR generado para `https://ahorritosrd.vercel.app`.

## Volver a generar las imágenes

Requisitos: Node 22+, Chrome instalado y dependencias ya instaladas en el monorepo.

```powershell
node marketing\social\render.mjs
```

Si Chrome no está en la ruta por defecto, indica `CHROME_PATH`. Para cambiar textos o colores edita `tarjetas.html` y vuelve a ejecutar el script.
