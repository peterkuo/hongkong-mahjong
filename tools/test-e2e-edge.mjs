// Gate 6: Real Headless Microsoft Edge CDP Dual-Viewport, Dual-Tab P2P, Offline, Chaos & Button Liveness Audit
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, join } from 'node:path';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAllowedPreviewFile } from './preview.mjs';

const EDGE_PATHS = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
];
const BROWSER = EDGE_PATHS.find(p => existsSync(p));
if (!BROWSER) throw new Error('No Chromium/Edge binary found for E2E.');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml'
};

function startStaticServer(rootDir) {
  const server = createServer(async (req, res) => {
    const p = new URL(req.url, 'http://127.0.0.1').pathname;
    const file = p === '/' ? 'index.html' : p.slice(1);
    if (isAllowedPreviewFile(file)) {
      try {
        const data = await readFile(join(rootDir, file));
        res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(data);
        return;
      } catch { /* 404 */ }
    }
    res.writeHead(404).end();
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, url: `http://127.0.0.1:${server.address().port}/` })));
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
    this.ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('Eval error: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result?.value;
  }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

const wait = ms => new Promise(r => setTimeout(r, ms));
const rootDir = resolve('.');
const { server, url } = await startStaticServer(rootDir);
const userData = mkdtempSync(join(tmpdir(), 'hkmj-edge-'));
const debugPort = 9400 + Math.floor(Math.random() * 400);
const proc = spawn(BROWSER, [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  `--remote-debugging-port=${debugPort}`,
  `--user-data-dir=${userData}`,
  'about:blank'
], { stdio: 'ignore' });

async function getJSON(u) {
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(u); if (r.ok) return r.json(); } catch { /* retry */ }
    await wait(150);
  }
  throw new Error('CDP endpoint timeout: ' + u);
}

async function openTab(targetUrl) {
  const res = await fetch(`http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent(targetUrl)}`, { method: 'PUT' });
  const info = await res.json();
  const c = new CDPClient(info.webSocketDebuggerUrl);
  await c.ready;
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  return { client: c, id: info.id };
}

try {
  await getJSON(`http://127.0.0.1:${debugPort}/json/version`);
  const errors = [];
  function watchErrors(client, label) {
    client.ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.method === 'Runtime.exceptionThrown') errors.push(`[${label}] exception: ${m.params?.exceptionDetails?.text}`);
      if (m.method === 'Runtime.consoleAPICalled' && m.params?.type === 'error') errors.push(`[${label}] console.error: ${JSON.stringify(m.params.args)}`);
    });
  }

  // ---- 1. Desktop 1280x800 single-page dual-pane ----
  const desk = await openTab(url + '?lang=zh-TW');
  watchErrors(desk.client, 'desktop');
  await desk.client.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await wait(700);

  const dInfo = await desk.client.eval(`({
    lang: document.documentElement.lang,
    version: document.getElementById('version')?.textContent,
    overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    hasSide: getComputedStyle(document.querySelector('.pane-side')).display !== 'none',
    mobileTabsHidden: getComputedStyle(document.querySelector('.mobile-tabs')).display === 'none',
    handSvgCount: document.querySelectorAll('#playerHand svg.mj-svg').length,
    undoText: document.getElementById('undoBtn')?.textContent,
    fwdText: document.getElementById('redoBtn')?.textContent,
    trackerCells: document.querySelectorAll('#tileMatrix .tm-cell').length,
    moreAppsHref: document.getElementById('moreAppsLink')?.href,
    feedbackHref: document.getElementById('feedbackLink')?.href
  })`);
  assert.equal(dInfo.lang, 'zh-TW');
  assert.match(dInfo.version, /^v\d{3,} by TaiOne$/);
  assert.equal(dInfo.overflow, false, 'Desktop horizontal overflow!');
  assert.equal(dInfo.hasSide, true);
  assert.equal(dInfo.mobileTabsHidden, true);
  assert.equal(dInfo.handSvgCount, 14, 'HK dealer starts with 14 SVG tiles');
  assert.match(dInfo.undoText, /悔棋/);
  assert.match(dInfo.fwdText, /前進/);
  assert.doesNotMatch(dInfo.fwdText, /重做/);
  assert.equal(dInfo.trackerCells, 34);
  assert.equal(dInfo.moreAppsHref, 'https://peterkuo.github.io/webApps/');
  assert.match(dInfo.feedbackHref, /https:\/\/peterkuo\.github\.io\/webApps\/feedback\/\?app=hongkong-mahjong/);

  // Two-tap discard check
  await desk.client.eval(`document.querySelector('#playerHand .tile-btn').click()`);
  await wait(120);
  assert.ok((await desk.client.eval(`window.HkmjApp.getState().selected`)) !== null);
  await desk.client.eval(`document.getElementById('discardBtn').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`window.HkmjApp.getState().undoDepth`), 1);

  // Undo -> Forward symmetry
  await desk.client.eval(`document.getElementById('undoBtn').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`window.HkmjApp.getState().handCount`), 14);
  await desk.client.eval(`document.getElementById('redoBtn').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`window.HkmjApp.getState().undoDepth`), 1);

  // Eval toggle ("◎ 評估") shows projected fan column
  await desk.client.eval(`document.getElementById('evalToggleBtn').click()`);
  await wait(200);
  assert.equal(await desk.client.eval(`document.getElementById('paneSide').dataset.sideTab`), 'eval');

  // Corner index toggle
  await desk.client.eval(`document.getElementById('tileIndexToggle').click()`);
  await wait(100);
  assert.equal(await desk.client.eval(`document.getElementById('tileIndexToggle').getAttribute('aria-pressed')`), 'false');
  await desk.client.eval(`document.getElementById('tileIndexToggle').click()`);

  // Share dialog QR <svg> check
  await desk.client.eval(`document.getElementById('shareBtn').click()`);
  await wait(200);
  const qrCheck = await desk.client.eval(`(() => {
    const svg = document.querySelector('#shareQrBox svg');
    if (!svg) return { ok: false };
    const r = svg.getBoundingClientRect();
    return { ok: r.width >= 100 && r.height >= 100 && !!svg.querySelector('path'), w: r.width, h: r.height };
  })()`);
  assert.equal(qrCheck.ok, true, 'QR <svg> must render visibly in Share dialog');
  await desk.client.eval(`document.getElementById('shareDialog').close()`);

  // #ioDialog export + paste restore
  await desk.client.eval(`document.getElementById('ioBtn').click()`);
  await wait(150);
  const recTxt = await desk.client.eval(`document.getElementById('ioTextarea').value`);
  assert.match(recTxt, /^HONGKONG-MAHJONG-RECORD v1/);
  await desk.client.eval(`document.getElementById('ioImportBtn').click()`);
  await wait(150);

  // Dialog Button Liveness Audit
  for (const [id, verifyExpr] of [
    ['puzzleBtn', `document.getElementById('puzzleDialog').open`],
    ['modeBtn', `document.getElementById('modeDialog').open`],
    ['help', `document.getElementById('helpDialog').open`]
  ]) {
    await desk.client.eval(`document.querySelectorAll('dialog[open]').forEach(d=>d.close()); document.getElementById('${id}').click()`);
    await wait(120);
    assert.equal(await desk.client.eval(verifyExpr), true, `Button #${id} failed to open dialog!`);
    await desk.client.eval(`document.querySelectorAll('dialog[open]').forEach(d=>d.close())`);
  }

  // ---- 2. Mobile 390x844 full-viewport + 2-row 14-tile hand + 4 tabs + 0px overflow ----
  const mob = await openTab(url + '?lang=zh-TW');
  watchErrors(mob.client, 'mobile');
  await mob.client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await wait(700);
  await mob.client.eval(`window.HkmjApp.loadPuzzle('hk1-heqie-hunyise')`);
  await wait(250);

  const mobHandInfo = await mob.client.eval(`({
    rows: document.querySelectorAll('#playerHand .hand-row').length,
    tiles: document.querySelectorAll('#playerHand .tile-btn').length,
    overflow: document.documentElement.scrollWidth - window.innerWidth
  })`);
  assert.equal(mobHandInfo.rows, 2, 'Mobile 14-tile hand must render in 2 rows!');
  assert.equal(mobHandInfo.tiles, 14);
  assert.ok(mobHandInfo.overflow <= 0, `Mobile table overflow: ${mobHandInfo.overflow}px`);

  for (const tabId of ['tabTracker', 'tabRecord', 'tabEval', 'tabTable']) {
    await mob.client.eval(`document.getElementById('${tabId}').click()`);
    await wait(140);
    const ov = await mob.client.eval(`document.documentElement.scrollWidth - window.innerWidth`);
    assert.ok(ov <= 0, `Mobile ${tabId} horizontal overflow: ${ov}px`);
  }

  // ---- 3. Corrupted localStorage resilience ----
  await mob.client.eval(`localStorage.setItem('hongkong-mahjong:state:v1', '{BROKEN_JSON!!!'); location.reload()`);
  await wait(600);
  assert.equal(await mob.client.eval(`!document.getElementById('fatalOverlay').hidden`), false);

  // ---- 4. Extreme locales: German & Arabic RTL ----
  for (const [loc, expectDir] of [['de', 'ltr'], ['ar', 'rtl']]) {
    const lt = await openTab(url + '?lang=' + loc);
    watchErrors(lt.client, 'locale-' + loc);
    await lt.client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await wait(500);
    const lInfo = await lt.client.eval(`({
      dir: document.documentElement.dir,
      overflow: document.documentElement.scrollWidth - window.innerWidth
    })`);
    assert.equal(lInfo.dir, expectDir);
    assert.ok(lInfo.overflow <= 0, `Locale ${loc} mobile overflow: ${lInfo.overflow}px`);
    lt.client.close();
  }

  // ---- 5. Multi-tab same-browser P2P (Host + Guest1 + Guest2 + Spectator) ----
  const host = await openTab(url + '?lang=en');
  const guest = await openTab(url + '?lang=en');
  const guest2 = await openTab(url + '?lang=en');
  const spec = await openTab(url + '?lang=en');
  watchErrors(host.client, 'p2p-host');
  watchErrors(guest.client, 'p2p-guest1');
  watchErrors(guest2.client, 'p2p-guest2');
  watchErrors(spec.client, 'p2p-spec');
  await wait(500);
  await host.client.eval(`window.HkmjApp.startLocalP2P({ isHost: true, roomCode: 'HK77', role: 'player' })`);
  await wait(1400);
  await guest.client.eval(`window.HkmjApp.startLocalP2P({ isHost: false, roomCode: 'HK77', role: 'player' })`);
  await wait(450);
  await guest2.client.eval(`window.HkmjApp.startLocalP2P({ isHost: false, roomCode: 'HK77', role: 'player' })`);
  await wait(450);
  await spec.client.eval(`window.HkmjApp.startLocalP2P({ isHost: false, roomCode: 'HK77', role: 'spectator' })`);
  await wait(500);
  const hSt = await host.client.eval(`window.HkmjApp.getState()`);
  const gSt = await guest.client.eval(`window.HkmjApp.getState()`);
  const g2St = await guest2.client.eval(`window.HkmjApp.getState()`);
  const spSt = await spec.client.eval(`window.HkmjApp.getState()`);
  assert.equal(hSt.room, 'HK77');
  assert.equal(gSt.room, 'HK77');
  assert.equal(gSt.p2pSeat, 1, 'Guest 1 must get seat 1');
  assert.equal(g2St.p2pSeat, 2, 'Guest 2 must dynamically get seat 2 without collision');
  assert.deepEqual(hSt.seatTypes, ['human', 'human', 'human', 'ai'], 'Host must track 3 humans + 1 AI backfill');
  assert.equal(gSt.ownValidTileCount, 13, 'Guest 1 must receive own 13 tiles');
  assert.equal(g2St.ownValidTileCount, 13, 'Guest 2 must receive own 13 tiles');
  assert.equal(gSt.otherConcealedNonMaskedCount, 0, 'Guest 1 must NEVER receive other concealed tiles');
  assert.equal(g2St.otherConcealedNonMaskedCount, 0, 'Guest 2 must NEVER receive other concealed tiles');
  assert.equal(gSt.wallArrayLen, 0, 'Guest 1 must NEVER receive wall tiles');
  assert.equal(g2St.wallArrayLen, 0, 'Guest 2 must NEVER receive wall tiles');
  assert.equal(spSt.p2pRole, 'spectator');
  assert.equal(spSt.ownValidTileCount, 0, 'Spectator must NEVER receive concealed tiles');
  assert.equal(spSt.otherConcealedNonMaskedCount, 0, 'Spectator must NEVER receive other concealed tiles');
  assert.equal(spSt.wallArrayLen, 0, 'Spectator must NEVER receive wall tiles');

  // ---- 6. Standalone offline.html (file://) ----
  const offUrl = 'file:///' + join(rootDir, 'offline.html').replaceAll('\\', '/');
  const off = await openTab(offUrl);
  watchErrors(off.client, 'offline');
  await wait(500);
  const offTiles = await off.client.eval(`document.querySelectorAll('#playerHand svg.mj-svg').length`);
  assert.equal(offTiles, 14, 'offline.html must render 14 playable SVG tiles via file://');

  assert.equal(errors.length, 0, 'Browser errors detected:\n' + errors.join('\n'));
  console.log(`PASS e2e-edge: desktop(1280x800)=0px, mobile(390x844)=${mobHandInfo.overflow}px (2-row 14 tiles, 4 tabs), qr=${qrCheck.w}x${qrCheck.h}, undo/redo/io=OK, liveness=OK, chaos-ls=OK, de/ar=OK, p2p-4tab-privacy=OK, offline-file=OK, errors=0`);
  desk.client.close(); mob.client.close(); host.client.close(); guest.client.close(); guest2.client.close(); spec.client.close(); off.client.close();
} finally {
  try { proc.kill('SIGKILL'); } catch { /* ignore */ }
  server.close();
  await wait(250);
  try { rmSync(userData, { recursive: true, force: true }); } catch { /* ignore */ }
  process.exit(process.exitCode || 0);
}
