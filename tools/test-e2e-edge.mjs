// Gate 6: Real Headless Chrome CDP Dual-Viewport, Dual-Tab P2P, Offline, Chaos & Button Liveness Audit
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, join } from 'node:path';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { isAllowedPreviewFile } from './preview.mjs';

const require = createRequire(import.meta.url);
const C = require('../hkmj-core.js');

const CHROME_PATHS = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
];
const BROWSER = CHROME_PATHS.find(p => existsSync(p));
if (!BROWSER) throw new Error('No Chromium/Chrome binary found for E2E.');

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

// Check the actual random start before loading a player-dealer record for discard and layout tests.
async function checkOpening(client) {
  if (process.env.MJ_SHOTS) {
    const { writeFile } = await import('node:fs/promises');
    const shot = await client.send('Page.captureScreenshot', {format:'png'});
    const width = await client.eval('innerWidth');
    await writeFile(join(process.env.MJ_SHOTS,'hongkong-'+width+'.png'), Buffer.from(shot.data,'base64'));
  }
  for (let i = 0; i < 80; i++) {
    await client.eval(`(() => {
      const btn = document.getElementById('throwButton');
      if (btn?.getClientRects().length) btn.click();
      if (!document.getElementById('fatalOverlay').hidden) throw Error(document.getElementById('fatalMsg')?.textContent || 'Startup error');
    })()`);
    if (await client.eval(`Boolean(window.HkmjApp?.getState().phase && document.querySelector('#playerHand .tile-btn'))`)) break;
    await wait(100);
  }
  const start = await client.eval(`(() => {
    const state = window.HkmjApp.getState();
    return { seat: state.dealerSeat, actual: state.handCount, count: document.querySelectorAll('#playerHand .tile-btn').length };
  })()`);
  assert.ok(Number.isInteger(start.seat) && start.seat >= 0 && start.seat < 4);
  if (start.actual != null) assert.equal(start.count, start.actual);
  assert.ok([13, 14].includes(start.count), "Invalid solo hand size");
  if (start.seat === 0) assert.equal(start.count, 14);
}

async function loadDealerRecord(client) {
  await checkOpening(client);
  const flowerCheck = await client.eval(`(() => {
    const core=HkmjCore, el=id=>document.getElementById(id);
    const wall=Array.from({length:144},(_,i)=>i);
    [0,1,2,3,16,17,18,61].forEach((idx,i)=>{
      const other=wall.indexOf(136+i);
      [wall[idx],wall[other]]=[wall[other],wall[idx]];
    });
    const hand=core.createNewHand({rules:{flowerWin:true},wall:wall.slice(-10).concat(wall.slice(0,-10)),dice:[1,1,3]});
    const restore=()=>{
      el('ioTextarea').value=core.exportRecordText(hand);
      el('ioImportBtn').click();
    };
    restore();
    const visible = ['flowerPassBtn','flowerWinBtn'].every(id=>{
      const b=el(id), r=b.getBoundingClientRect();
      return r.height>0 && document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===b;
    });
    el('flowerPassBtn').click();
    const continued=el('flowerWinBtn').hidden && !el('hintBtn').hidden;
    restore();
    el('flowerWinBtn').click();
    return { visible, continued, ended:!el('roundResult').hidden, fan:el('resultBreakdown').textContent };
  })()`);
  assert.ok(flowerCheck.visible && flowerCheck.continued && flowerCheck.ended,JSON.stringify(flowerCheck));
  assert.match(flowerCheck.fan,/\+3/);
  // Deliberately use a nonzero first dealer and a wall break away from East.
  const prevLang = await client.eval("document.getElementById('language').value");
  const setLang = lang => client.eval(`(() => { const sel=document.getElementById('language'); sel.value='${lang}'; sel.dispatchEvent(new Event('change')); })()`);
  await setLang('zh-TW');
  for (let i = 0; i < 2; i++) {
    const options = { roundWind: i ? 0 : 1, handNumber: 12, streak: 2 };
    const g = await client.eval(`(() => {
      const core = window.HkmjCore;
      const hand = core.createNewHand({seed:251, dealerSeat:0, initialDealerSeat:2, dice:[1,2,3], ...${JSON.stringify(options)}});
      const el = id => document.getElementById(id);
      el('ioTextarea').value = core.exportRecordText(hand);
      el('ioImportBtn').click();
      const guide = el('windGuide');
      guide.click();
      const terms = el('pointTerms').textContent;
      el('pointAccept').click();
      return { width:innerWidth, visible:!!guide.offsetWidth, overflow:guide.scrollWidth-guide.clientWidth,
        round:guide.textContent, markers:[...document.querySelectorAll('.seat-break:not([hidden])')].map(b=>[b.id,b.innerText]),
        dice:el('openingInfo').textContent, terms, discard:!!el('discardBtn') };
    })()`);
    assert.ok(g.visible && g.overflow <= 0, JSON.stringify(g));
    assert.deepEqual(g.markers,[['seat1Break','開門']]);
    assert.equal(g.discard,false);
    assert.equal(g.round, i ? '東風三' : '南風三');
    assert.ok(g.terms.includes(i ? '圈風＋門風 東 +2番' : '圈風 南 +1番 · 門風 東 +1番'),g.terms);
    assert.match(g.terms,/正花 · 春 梅/);
    if (process.env.MJ_SHOTS) {
      const { writeFile } = await import('node:fs/promises');
      const { data } = await client.send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(process.env.MJ_SHOTS, 'hongkong-guide-' + g.width + '-' + i + '.png'), Buffer.from(data,'base64'));
    }
  }
  await setLang(prevLang);
  // Import a live concealed kong, then check the same hand at final inspection.
  const kongCheck = await client.eval(`(() => {
    const core = window.HkmjCore, ai = window.HkmjAI;
    const el = id=>document.getElementById(id);
    const hand = core.createNewHand({ seed: 93, dealerSeat: 0 });
    const p = hand.players[1];
    const tile = 8;
    p.hand.splice(0,3);
    p.melds.push({kind:'ankan',tile,uids:[32,33,34,35],fromSeat:1});
    hand.log.push({type:'ankan',seat:1,tileType:tile});
    // Both an open kong and a promoted pong are stored as kind 'kong'.
    hand.players[2].melds.push({kind:'kong',tile:7,uids:[28,29,30,31],fromSeat:0,calledUid:31});
    hand.players[3].melds.push({kind:'kong',tile:6,uids:[24,25,26,27],fromSeat:1,calledUid:26});
    hand.log.push({type:'kong',seat:2,tileType:7},{type:'kakan',seat:3,tileType:6});
    const load = () => {
      el('ioTextarea').value = core.exportRecordText(hand);
      el('ioImportBtn').click();
    };
    load();
    const backs = el('seat1Melds').querySelectorAll('svg.mj-back').length;
    const exposed = el('seat1Melds').querySelectorAll('[data-meld-type],svg[aria-label]').length;
    const liveLog = el('moveLog').textContent;
    const open = el('seat2Melds').querySelectorAll('svg[aria-label="八萬"]').length;
    const added = el('seat3Melds').querySelectorAll('svg[aria-label="七萬"]').length;
    el('ioBtn').click();
    const blocked = !el('ioTextarea').value && el('ioCopyBtn').disabled &&
      el('ioDownloadBtn').disabled && !!el('ioStatus').textContent;
    el('ioDialog').close();
    const masked = ai.makePublicView(hand,0).players[1].melds[0].tile;
    const owner = ai.makePublicView(hand,1).players[1].melds[0].tile;
    hand.phase='ended';
    hand.result={ type:'draw', winners:[], deltas:[0,0,0,0], dealerSeat:0,
      nextDealerSeat:0,nextStreak:1,nextRoundWind:0,nextHandNumber:2 };
    load();
    const faces = el('showdownHands').querySelectorAll('.meld-group[data-meld-type="8"] svg[aria-label="九萬"]').length;
    const review = el('moveLog').textContent;
    el('ioBtn').click();
    const restored = !!el('ioTextarea').value && !el('ioCopyBtn').disabled && !el('ioDownloadBtn').disabled;
    el('ioDialog').close();
    return {backs,exposed,masked,owner,faces,liveLog,review,open,added,blocked,restored};
  })()`);
  assert.deepEqual([kongCheck.backs,kongCheck.exposed,kongCheck.masked,kongCheck.owner,kongCheck.faces],
    [4,0,-1,8,4],JSON.stringify(kongCheck));
  assert.deepEqual([kongCheck.open,kongCheck.added,kongCheck.blocked,kongCheck.restored],
    [4,4,true,true],JSON.stringify(kongCheck));
  assert.doesNotMatch(kongCheck.liveLog,/9萬|9m/);
  assert.match(kongCheck.review,/9萬|9m/);
  const dealer = await client.eval(`(() => {
    const core = window.HkmjCore;
    const hand = core.createNewHand({ seed: 251, dealerSeat: 0, initialDealerSeat: 0 });
    document.getElementById('ioTextarea').value = core.exportRecordText(hand);
    document.getElementById('ioImportBtn').click();
    return window.HkmjApp.getState().dealerSeat;
  })()`);
  assert.equal(dealer, 0, 'Imported dealer must not be redrawn');
  assert.equal(await client.eval("document.querySelectorAll('.seat-break:not([hidden])').length"), 0);
}

async function openTab(targetUrl) {
  const res = await fetch(`http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent(targetUrl)}`, { method: 'PUT' });
  const info = await res.json();
  const c = new CDPClient(info.webSocketDebuggerUrl);
  await c.ready;
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  await c.send('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => {});
  await c.send('Page.setDownloadBehavior', { behavior: 'deny' }).catch(() => {});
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

  if (process.argv.includes('--wins')) {
    const { checkWins } = await import('./test-wins.mjs');
    await checkWins({ url, openTab, watchErrors });
    assert.deepEqual(errors, []);
    console.log('PASS winning tiles, sources, multiple winners and offline results');
  } else if (process.argv.includes('--rivers')) {
    const { checkTable } = await import('./test-rivers.mjs');
    await checkTable({ url, openTab, watchErrors });
    assert.deepEqual(errors, []);
    console.log('PASS live and offline dense rivers, seat marker, claim targets and two-tap discard');
  } else {
    await runStandard(watchErrors, errors);
  }
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  try { proc.kill('SIGKILL'); } catch { /* ignore */ }
  server.close();
  await wait(250);
  try { rmSync(userData, { recursive: true, force: true }); } catch { /* ignore */ }
  process.exit(process.exitCode || 0);
}

async function runStandard(watchErrors, errors) {
  // ---- 1. Desktop 1280x800 single-page dual-pane ----
  const desk = await openTab(url + '?lang=zh-TW');
  watchErrors(desk.client, 'desktop');
  await desk.client.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await wait(700);
  await loadDealerRecord(desk.client);

  const dInfo = await desk.client.eval(`(() => {
    const tRect = document.querySelector('.pane-table').getBoundingClientRect();
    const hRect = document.querySelector('.topbar').getBoundingClientRect();
    const sRect = document.querySelector('.pane-side').getBoundingClientRect();
    return {
      lang: document.documentElement.lang,
      version: document.getElementById('version')?.textContent,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      hasSide: getComputedStyle(document.querySelector('.pane-side')).display !== 'none',
      mobileTabsHidden: getComputedStyle(document.querySelector('.mobile-tabs')).display === 'none',
      handSvgCount: document.querySelectorAll('#playerHand svg.mj-svg').length,
      undoText: document.getElementById('undoBtn')?.textContent,
      fwdText: document.getElementById('redoBtn')?.textContent,
      trackerCells: document.querySelectorAll('#tileMatrix .tm-cell').length,
      moreAppsHref: document.getElementById('moreApps')?.href,
      feedbackHref: document.getElementById('feedbackLink')?.href,
      tableTopAligned: Math.abs(tRect.top - hRect.top) <= 2 && tRect.bottom >= window.innerHeight - 16,
      topbarInSidebar: Math.abs(hRect.left - sRect.left) <= 4 && hRect.right <= sRect.right + 4 && tRect.right <= hRect.left + 2,
      seat0Name: document.getElementById('seat0Name')?.textContent,
      seat1Name: document.getElementById('seat1Name')?.textContent,
      seat2Name: document.getElementById('seat2Name')?.textContent,
      seat3Name: document.getElementById('seat3Name')?.textContent,
      sb0Name: document.querySelector('#scoreboardGrid .sb-name')?.textContent,
      evalTagName: document.getElementById('evalStatusTag')?.tagName,
      tileWidth: document.querySelector('#playerHand .tile-btn')?.getBoundingClientRect().width || 0
    };
  })()`);
  assert.equal(dInfo.lang, 'zh-TW');
  assert.match(dInfo.version, /^v\d{3,} by TaiOne$/);
  assert.equal(dInfo.overflow, false, 'Desktop horizontal overflow!');
  assert.equal(dInfo.hasSide, true);
  assert.equal(dInfo.mobileTabsHidden, true);
  assert.equal(dInfo.tableTopAligned, true, 'Desktop left table must align with topbar top and fill viewport height!');
  assert.equal(dInfo.topbarInSidebar, true, 'Desktop topbar must be tucked into the right sidebar!');
  assert.ok(dInfo.tileWidth >= 50, `Desktop hand tiles should scale up comfortably, got ${dInfo.tileWidth}px`);
  assert.equal(dInfo.seat0Name, '東家（你）', 'Player seat must show compass wind + (你)');
  assert.equal(dInfo.seat1Name, '南家');
  assert.equal(dInfo.seat2Name, '西家');
  assert.equal(dInfo.seat3Name, '北家');
  assert.equal(dInfo.sb0Name, '東家（你）', 'Scoreboard must show compass wind + (你)');
  assert.equal(dInfo.evalTagName, 'BUTTON', '#evalStatusTag must be a clickable <button>');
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
  await desk.client.eval(`document.querySelector('#playerHand .tile-btn.selected').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`window.HkmjApp.getState().undoDepth`), 1);

  // Undo -> Forward symmetry
  await desk.client.eval(`document.getElementById('undoBtn').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`window.HkmjApp.getState().handCount`), 14);
  await desk.client.eval(`document.getElementById('redoBtn').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`window.HkmjApp.getState().undoDepth`), 1);

  // Eval toggle ("◎ 評估") shows projected fan column + #evalStatusTag pill button toggles on/off
  await desk.client.eval(`document.getElementById('evalToggleBtn').click()`);
  await wait(200);
  assert.equal(await desk.client.eval(`document.getElementById('paneSide').dataset.sideTab`), 'eval');
  assert.equal(await desk.client.eval(`document.getElementById('evalStatusTag').getAttribute('aria-pressed')`), 'true');
  assert.equal(await desk.client.eval(`document.getElementById('evalStatusTag').textContent`), '開啟');
  await desk.client.eval(`document.getElementById('evalStatusTag').click()`);
  await wait(140);
  assert.equal(await desk.client.eval(`document.getElementById('evalStatusTag').getAttribute('aria-pressed')`), 'false');
  assert.equal(await desk.client.eval(`document.getElementById('evalStatusTag').textContent`), '關閉');
  await desk.client.eval(`document.getElementById('evalStatusTag').click()`);
  await wait(140);
  assert.equal(await desk.client.eval(`document.getElementById('evalStatusTag').getAttribute('aria-pressed')`), 'true');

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

  // #roundResult overlay × close button verification via ended record import
  const endedSample = C.createNewHand({ seed: 42, dealerSeat: 0 });
  endedSample.phase = 'ended';
  endedSample.result = {
    type: 'draw',
    winners: [],
    deltas: [0, 0, 0, 0],
    nextDealerSeat: 0,
    nextStreak: 1,
    nextRoundWind: 0,
    nextHandNumber: 1
  };
  const endedRec = C.exportRecordText(endedSample);
  await desk.client.eval(`document.getElementById('ioBtn').click()`);
  await wait(120);
  await desk.client.eval(`document.getElementById('ioTextarea').value = ${JSON.stringify(endedRec)}; document.getElementById('ioImportBtn').click()`);
  await wait(180);
  assert.equal(await desk.client.eval(`document.getElementById('roundResult').hidden`), false, '#roundResult must appear on ended hand');
  assert.equal(await desk.client.eval(`document.querySelector('#resultScores .res-sc-cell span')?.textContent`), '東家（你）', 'Result breakdown must show compass wind + (你)');
  await desk.client.eval(`document.getElementById('resultCloseBtn').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`document.getElementById('roundResult').hidden`), true, '#resultCloseBtn (×) must dismiss #roundResult overlay');
  assert.equal(await desk.client.eval(`document.getElementById('reopenResultBtn').hidden`), false, 'Reopen result button should remain visible after dismissing');

  // Dialog Button Liveness Audit
  for (const [id, verifyExpr] of [
    ['puzzleBtn', `document.getElementById('puzzleDialog').open`],
    ['modeBtn', `document.getElementById('modeDialog').open`],
    ['modeBadge', `document.getElementById('modeDialog').open`],
    ['help', `document.getElementById('helpDialog').open`]
  ]) {
    await desk.client.eval(`document.querySelectorAll('dialog[open]').forEach(d=>d.close()); document.getElementById('${id}').click()`);
    await wait(120);
    assert.equal(await desk.client.eval(verifyExpr), true, `Button #${id} failed to open dialog!`);
    await desk.client.eval(`document.querySelectorAll('dialog[open]').forEach(d=>d.close())`);
  }

  // Verify Online Lobby lives inside Mode menu and not on solo home screen
  const lobbyCheck = await desk.client.eval(`(() => {
    const homeP2P = [...document.querySelectorAll('.topbar button, .side-toolbar button')].some(b => /p2p|連線/i.test(b.textContent || ''));
    document.getElementById('modeBtn').click();
    const title = document.querySelector('#p2pLobbyBox .p2p-lobby-title')?.textContent || '';
    document.querySelector('#modeSegRow [data-mode="p2p"]').click();
    const vis = !document.getElementById('p2pLobbyBox').hidden;
    document.getElementById('modeDialog').close();
    return { homeP2P, title, vis };
  })()`);
  assert.equal(lobbyCheck.homeP2P, false, 'Solo screen must not expose P2P button outside Mode menu');
  assert.ok(lobbyCheck.title.includes('連線大廳'), 'Mode dialog P2P box must have Online Lobby heading');
  assert.equal(lobbyCheck.vis, true, 'Online Lobby must open when P2P mode is selected');

  // Verify R163 eye-care shell theme swatches + dark-mode tracker separation + custom color contrast
  await desk.client.eval(`document.getElementById('sideTabTracker').click(); document.getElementById('help').click();`);
  await wait(120);
  const darkCheck = await desk.client.eval(`(() => {
    document.querySelector('#helpShellSwatches [data-swatch="pineDark"]').click();
    const cs = getComputedStyle(document.documentElement);
    const cellBg = getComputedStyle(document.querySelector('#tileMatrix .tm-cell')).backgroundColor;
    const tileRectFill = document.querySelector('#playerHand svg.mj-svg rect')?.getAttribute('fill');
    return { shell: document.documentElement.dataset.shell, tone: document.documentElement.dataset.themeTone, bg: cs.getPropertyValue('--bg').trim(), cellBg, tileRectFill };
  })()`);
  assert.equal(darkCheck.shell, 'pineDark');
  assert.equal(darkCheck.tone, 'dark');
  assert.equal(darkCheck.bg, '#17211d');
  assert.notEqual(darkCheck.cellBg, 'rgb(255, 255, 255)', 'Dark mode 34-tile tracker cell must not stay pure white');
  assert.ok(darkCheck.tileRectFill && darkCheck.tileRectFill !== '#17211d', 'Mahjong tile face must remain light high-contrast');
  await desk.client.eval(`(() => {
    const inp = document.getElementById('helpShellColor');
    inp.value = '#334433';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  const customTone = await desk.client.eval(`({ shell: document.documentElement.dataset.shell, tone: document.documentElement.dataset.themeTone })`);
  assert.equal(customTone.shell, 'custom');
  assert.equal(customTone.tone, 'dark');
  await desk.client.eval(`document.querySelector('#helpShellSwatches [data-swatch="warm"]').click(); document.getElementById('helpDialog').close();`);

  // ---- 2. Mobile 390x844 full-viewport + 2-row 14-tile hand + 4 tabs + 0px overflow ----
  const mob = await openTab(url + '?lang=zh-TW');
  watchErrors(mob.client, 'mobile');
  await mob.client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await wait(700);
  await loadDealerRecord(mob.client);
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
  const extra = await openTab(url + '?lang=en');
  watchErrors(extra.client, 'fourth-seat');
  await wait(500);
  await extra.client.eval(`window.HkmjApp.startLocalP2P({ isHost: false, roomCode: 'HK77', role: 'player' })`);
  await wait(550);
  const tables = [host,guest,guest2,extra,spec].map(tab=>tab.client);
  const observe = () => Promise.all(tables.map(c => c.eval('window.HkmjApp.getState()')));
  const lobby = await observe();
  assert.ok(lobby.every(s=>s.phase==='opening' && !s.ownValidTileCount && !s.opening), JSON.stringify(lobby));
  // A spectator leaving before the first throw must not deal from a masked wall.
  const leaver = await openTab(url + '?lang=en');
  watchErrors(leaver.client, 'leave-before-roll');
  await wait(500);
  await leaver.client.eval(`window.HkmjApp.startLocalP2P({ isHost: false, roomCode: 'HK77', role: 'spectator' })`);
  const readLeaver = () => leaver.client.eval('window.HkmjApp.getState()');
  for (let i = 0; i < 30 && (await readLeaver()).wallArrayLen; i++) await wait(100);
  assert.equal((await readLeaver()).wallArrayLen, 0);
  await leaver.client.eval("document.getElementById('disconnectBtn').click()");
  await wait(100);
  assert.equal((await readLeaver()).wallArrayLen, 144);
  leaver.client.close();
  await tables[0].eval("document.getElementById('roomBegin').click()");
  for (let turn=0; turn<1; turn++) {
    await wait(350);
    const before = await observe();
    const actor = before.findIndex(s=>s.p2pRole !== 'spectator' && s.p2pSeat === before[0].roller);
    assert.ok(actor >= 0);
    for (const [i,c] of tables.entries()) {
      const canRoll = await c.eval(`(() => {
        const el=document.getElementById('throwButton'), r=el.getBoundingClientRect();
        return !el.hidden && document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===el;
      })()`);
      assert.equal(canRoll, i===actor, 'Only the designated player can throw, seat '+i+' turn '+turn);
    }
    await tables[actor].eval("document.getElementById('throwButton').click()");
    await wait(420);
    const roll = await observe();
    for (const st of roll) {
      assert.deepEqual(st.opening,roll[0].opening);
      assert.equal(st.ownValidTileCount,0);
    }

  }
  for (let i=0; i<60 && (await observe()).some(s=>s.phase==='opening'); ++i) await wait(100);
  const all = await observe();
  for (const [i, c] of tables.entries()) {
    const g = await c.eval(`(() => {
      const el = document.getElementById('windGuide');
      return { markers: [...document.querySelectorAll('.seat-break:not([hidden])')].map(m=>m.id),
        visible: !!el.offsetWidth, details: el.dataset.details };
    })()`);
    assert.ok(g.visible);
    const seat = i === 0 || i === 4 ? 0 : all[i].p2pSeat;
    assert.deepEqual(g.markers, ['seat' + ((all[0].opening.side - seat + 4) % 4) + 'Break']);
    if (i < 4) {
      const rank = (seat - all[0].dealerSeat + 4) % 4;
      assert.ok(['ESWN'[rank], '東南西北'[rank]].some(w => g.details.includes(' ' + w + ' +')),g.details);
    } else assert.doesNotMatch(g.details,/Seat|門風|自風/);
  }
  for (const st of all) {
    assert.notEqual(st.phase,'opening');
    assert.deepEqual(st.opening,all[0].opening);
    assert.equal(st.opening.dice.length,3);
  }
  assert.equal(all[3].ownValidTileCount,13+Number(all[3].dealerSeat===all[3].p2pSeat));
  assert.equal(all[3].otherConcealedNonMaskedCount,0);
  assert.equal(all[3].wallArrayLen,0);
  extra.client.close();
  const hSt = await host.client.eval(`window.HkmjApp.getState()`);
  const gSt = await guest.client.eval(`window.HkmjApp.getState()`);
  const g2St = await guest2.client.eval(`window.HkmjApp.getState()`);
  const spSt = await spec.client.eval(`window.HkmjApp.getState()`);
  assert.equal(hSt.room, 'HK77');
  assert.equal(gSt.room, 'HK77');
  const drawnSeats = [0, gSt.p2pSeat, g2St.p2pSeat, all[3].p2pSeat];
  assert.equal(new Set(drawnSeats).size, 4, 'Four distinct human seats');
  assert.ok(drawnSeats.every(n => Number.isInteger(n) && n >= 0 && n < 4));
  assert.deepEqual(hSt.seatTypes, [0, 1, 2, 3].map(n => drawnSeats.includes(n) ? 'human' : 'ai'));
  assert.equal(gSt.ownValidTileCount, 13 + Number(gSt.p2pSeat === hSt.dealerSeat), 'Dealer receives the extra tile');
  assert.equal(g2St.ownValidTileCount, 13 + Number(g2St.p2pSeat === hSt.dealerSeat), 'Dealer receives the extra tile');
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
  await loadDealerRecord(off.client);
  const offTiles = await off.client.eval(`document.querySelectorAll('#playerHand svg.mj-svg').length`);
  assert.equal(offTiles, 14, 'offline.html must render 14 playable SVG tiles via file://');

  assert.equal(errors.length, 0, 'Browser errors detected:\n' + errors.join('\n'));
  console.log(`PASS e2e-edge: desktop(1280x800)=0px (full-height left table, tileW=${Math.round(dInfo.tileWidth)}px, topbar-in-sidebar), mobile(390x844)=${mobHandInfo.overflow}px (2-row 14 tiles, 4 tabs), seats=OK, eval-pill-btn=OK, result-close-x=OK, qr=${qrCheck.w}x${qrCheck.h}, undo/redo/io=OK, liveness=OK, chaos-ls=OK, de/ar=OK, p2p-5tab-privacy=OK, offline-file=OK, errors=0`);
  desk.client.close(); mob.client.close(); host.client.close(); guest.client.close(); guest2.client.close(); spec.client.close(); off.client.close();
}
