import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const CHROME =
  process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUT = resolve(HERE, 'tarjetas');
const PAGE = pathToFileURL(resolve(HERE, 'tarjetas.html')).href;
const PORT = Number(process.env.CHROME_PORT ?? 9542);
const WIDTH = 1080;
const HEIGHT = 1350;

const CARDS = [
  ['1', '01-objetivo-cada-quincena'],
  ['2', '02-regla-50-30-20'],
  ['3', '03-tu-mes-en-tres-sobres'],
  ['4', '04-ahorro-y-metas'],
  ['5', '05-novedades-v1.1-seguridad'],
  ['6', '06-novedades-v1.2-actualizaciones'],
];

await mkdir(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${resolve(tmpdir(), `ahorritosrd-social-chrome-${Date.now()}`)}`,
    `--window-size=${WIDTH},${HEIGHT}`,
    '--force-device-scale-factor=1',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--allow-file-access-from-files',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

let ws;
try {
  let target;
  for (let i = 0; i < 100; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      target = list.find((t) => t.type === 'page');
      if (target) break;
    } catch {
      // esperando
    }
    await sleep(200);
  }
  if (!target) throw new Error('Chrome no respondió en el puerto de depuración');

  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve: r, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error)));
      else r(msg.result);
    }
  });
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const id = nextId++;
      pending.set(id, { resolve: res, reject: rej });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: WIDTH,
    height: HEIGHT,
    deviceScaleFactor: 1,
    mobile: false,
    screenWidth: WIDTH,
    screenHeight: HEIGHT,
  });

  for (const [num, name] of CARDS) {
    await send('Page.navigate', { url: `${PAGE}?card=${num}` });
    for (let i = 0; i < 100; i += 1) {
      const ready = await evaluate(
        `document.readyState === 'complete' && document.querySelector('.card.active') !== null`,
      ).catch(() => false);
      if (ready) break;
      await sleep(100);
    }
    await evaluate(`(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map((img) => img.decode().catch(() => {})));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return true;
    })()`);
    await sleep(250);
    const { data } = await send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT, scale: 1 },
    });
    const path = resolve(OUT, `${name}.png`);
    await writeFile(path, Buffer.from(data, 'base64'));
    console.log(`✓ ${name}.png`);
  }
} finally {
  try {
    ws?.close();
  } catch {
    // ignorar
  }
  chrome.kill();
}
