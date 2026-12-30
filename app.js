/*
 * Hong Kong / Cantonese 13-Tile Mahjong — Main Application Controller.
 * Features:
 *   - 4 Play Modes: Solo vs AI, Pass & Play (anti-peek curtain), Online P2P (WebRTC / BroadcastChannel + Spectator), Puzzles
 *   - Two-tap discard anti-misclick + river/meld matching-tile highlight
 *   - Responsive two-row mobile hand (13-14 tiles = 7+7, zero horizontal overflow)
 *   - Pure SVG tiles + toggleable corner numeric/letter index + 4 eye-care felt themes
 *   - Exact 13-tile shanten (+ Thirteen Orphans), projected fan, defense risk "◎ Evaluation" panel + 34-tile tracker
 *   - Full HK fan table (0/1/3 min fan, 8/10/13 cap, Full/Half shooter, Bao Zimo)
 *   - Undo/Forward rule (instant vs AI; consent dialog vs human)
 *   - Mental Poker 257-bit SRA proof verification badge & simultaneous claim window in P2P
 *   - Record export/download/paste restore (#ioDialog) + Share QR SVG + 18 locales + fatal escape hatch
 * MIT License (c) 2026 TaiOne.
 */
(() => {
  'use strict';

  const T = window.MahjongTiles;
  const C = window.HkmjCore;
  const AI = window.HkmjAI;
  const MP = window.MentalPoker;
  const P2P = window.HkmjP2P || null;

  const STORAGE_KEY = 'hongkong-mahjong:state:v1';
  const SCHEMA_VERSION = 1;
  const RTL_LANGS = new Set(['ar']);
  const WIND_CHARS = ['東', '南', '西', '北'];
  const WIND_EN = ['E', 'S', 'W', 'N'];

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      if (!obj || obj.schemaVersion !== SCHEMA_VERSION) return null;
      return obj;
    } catch {
      return null;
    }
  }

  function savePrefs() {
    try {
      const payload = {
        schemaVersion: SCHEMA_VERSION,
        lang: prefs.lang,
        felt: prefs.felt,
        shellTheme: prefs.shellTheme,
        shellCustomColor: prefs.shellCustomColor,
        showIndex: prefs.showIndex,
        pace: prefs.pace,
        aiLevel: prefs.aiLevel,
        rules: prefs.rules,
        scoresSolo: prefs.scoresSolo,
        scoresMulti: prefs.scoresMulti
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch { /* ignore storage errors */ }
  }

  const saved = loadPrefs();
  const prefs = {
    lang: saved?.lang || 'auto',
    felt: saved?.felt || 'pine',
    shellTheme: saved?.shellTheme || 'warm',
    shellCustomColor: saved?.shellCustomColor || '#e6dfd3',
    showIndex: saved?.showIndex !== undefined ? Boolean(saved.showIndex) : true,
    pace: ['normal', 'slow', 'fast'].includes(saved?.pace) ? saved.pace : 'normal',
    aiLevel: saved?.aiLevel >= 1 && saved?.aiLevel <= 6 ? Number(saved.aiLevel) : 3,
    rules: C.normalizeRules(saved?.rules || C.DEFAULT_RULES),
    scoresSolo: Array.isArray(saved?.scoresSolo) && saved.scoresSolo.length === 4 ? saved.scoresSolo : [0, 0, 0, 0],
    scoresMulti: Array.isArray(saved?.scoresMulti) && saved.scoresMulti.length === 4 ? saved.scoresMulti : [0, 0, 0, 0]
  };

  let state = null;
  let playMode = 'solo';
  let seatTypes = ['human', 'ai', 'ai', 'ai'];
  let seatLevels = [3, 3, 3, 3];
  let assistPolicy = 'off';
  let evalEnabled = false;
  let viewingSeat = 0;
  let selectedTileUid = null;
  let hintedTileUid = null;
  let activeTab = 'table';
  let activeSideTab = 'tracker';
  let aiTimer = null;
  let toastTimer = null;
  let visualTimer = null;
  let lastVisualRoundKey = '';
  let lastVisualLogLen = 0;
  let activeDiscardPop = null;
  let activeCallout = null;
  let freshMeldRef = null;
  let lastActionWasMeld = false;
  let pendingUndoResolver = null;
  let activeTransport = null;
  let p2pRole = 'player';
  let p2pRoomCode = null;
  let p2pSeat = 0;
  let p2pConnectedPeers = 0;
  let p2pActionPending = false;
  let controllerEpoch = 0;
  let lastSyncSeq = 0;
  let hostSyncSeq = 0;
  const p2pPeers = new Map(); // host-only: peerId -> { seat, role }
  let currentRoundProof = null;
  let resultDismissed = false;
  let puzzleSolvedCurrent = false;
  let newRoundConfirmTimer = null;
  let newRoundConfirmPending = false;
  let currentRoundKey = '';
  const committedRoundKeys = new Set();

  function newRoundKey() {
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  function resetNewRoundConfirm() {
    if (newRoundConfirmTimer) { clearTimeout(newRoundConfirmTimer); newRoundConfirmTimer = null; }
    newRoundConfirmPending = false;
    const nb = $('newRoundBtn'), mnb = $('mNewBtn');
    if (nb) { nb.classList.remove('confirm-danger'); nb.textContent = t('newRound'); }
    if (mnb) { mnb.classList.remove('confirm-danger'); mnb.textContent = t('newShort'); }
  }

  const $ = id => document.getElementById(id);

  function getActiveLang() {
    if (prefs.lang && prefs.lang !== 'auto' && messages[prefs.lang]) return prefs.lang;
    return detectLanguage(navigator.languages, navigator.language);
  }

  function t(key, vars) {
    const lang = getActiveLang();
    const dict = messages[lang] || messages.en;
    let str = dict[key] !== undefined ? dict[key] : (messages.en[key] !== undefined ? messages.en[key] : key);
    if (vars) {
      for (const [k, v] of Object.entries(vars)) str = str.replaceAll('{' + k + '}', String(v));
    }
    return str;
  }

  function showToast(msg) {
    const el = $('appToast');
    if (!el) return;
    el.textContent = msg;
    try {
      if (typeof el.showPopover === 'function') {
        if (!el.matches(':popover-open')) el.showPopover();
      } else {
        el.hidden = false;
      }
    } catch {
      el.hidden = false;
    }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      try {
        if (typeof el.hidePopover === 'function' && el.matches(':popover-open')) el.hidePopover();
        else el.hidden = true;
      } catch {
        el.hidden = true;
      }
    }, 1900);
  }

  const SHELL_PRESETS = {
    warm: { tone: 'light', bg: '#f4f1e8' },
    parchment: { tone: 'light', bg: '#ded8ca' },
    moss: { tone: 'light', bg: '#d1ddd5' },
    stone: { tone: 'light', bg: '#d7dcd9' },
    pineDark: { tone: 'dark', bg: '#17211d' },
    walnut: { tone: 'dark', bg: '#1e1b18' }
  };
  const SHELL_CUSTOM_VARS = ['--bg', '--surface', '--surface-2', '--line', '--ink', '--muted', '--accent', '--accent-ink', '--danger'];

  function parseHexColor(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return null;
    const v = parseInt(m[1], 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }
  function rgbToHex(rgb) {
    return '#' + rgb.map(n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('');
  }
  function mixRgb(a, b, ratio) {
    return [a[0] + (b[0] - a[0]) * ratio, a[1] + (b[1] - a[1]) * ratio, a[2] + (b[2] - a[2]) * ratio];
  }
  function relLum(rgb) {
    const f = c => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
  }
  function contrastRatio(a, b) {
    const l1 = relLum(a), l2 = relLum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }
  function applyShellTheme() {
    const root = document.documentElement;
    const theme = prefs.shellTheme || 'warm';
    const customHex = parseHexColor(prefs.shellCustomColor) ? prefs.shellCustomColor : '#e6dfd3';
    for (const v of SHELL_CUSTOM_VARS) root.style.removeProperty(v);
    let metaBg = '#f4f1e8';
    if (theme === 'custom') {
      const bg = parseHexColor(customHex);
      const isDark = relLum(bg) < 0.25;
      const white = [255, 255, 255];
      const black = [0, 0, 0];
      const surface = isDark ? mixRgb(bg, white, 0.065) : mixRgb(bg, white, relLum(bg) > 0.78 ? 0.55 : 0.28);
      const surface2 = isDark ? mixRgb(bg, white, 0.13) : mixRgb(bg, black, 0.075);
      const line = isDark ? mixRgb(bg, white, 0.26) : mixRgb(bg, black, 0.18);
      let ink = isDark ? [237, 244, 240] : [22, 24, 21];
      if (contrastRatio(ink, bg) < 7 || contrastRatio(ink, surface) < 7) {
        ink = contrastRatio(white, bg) >= contrastRatio(black, bg) ? white : black;
      }
      const tone = relLum(ink) > 0.5 ? 'dark' : 'light';
      let muted = mixRgb(ink, surface, 0.28);
      if (contrastRatio(muted, surface) < 4.8) muted = mixRgb(ink, surface, 0.16);
      root.dataset.shell = 'custom';
      root.dataset.themeTone = tone;
      root.style.setProperty('--bg', rgbToHex(bg));
      root.style.setProperty('--surface', rgbToHex(surface));
      root.style.setProperty('--surface-2', rgbToHex(surface2));
      root.style.setProperty('--line', rgbToHex(line));
      root.style.setProperty('--ink', rgbToHex(ink));
      root.style.setProperty('--muted', rgbToHex(muted));
      root.style.setProperty('--accent', tone === 'dark' ? '#83d4ad' : '#254a3c');
      root.style.setProperty('--accent-ink', tone === 'dark' ? '#102019' : '#f7f9f8');
      root.style.setProperty('--danger', tone === 'dark' ? '#ff8a80' : '#a8261c');
      metaBg = rgbToHex(bg);
    } else {
      const preset = SHELL_PRESETS[theme] || SHELL_PRESETS.warm;
      root.dataset.shell = SHELL_PRESETS[theme] ? theme : 'warm';
      root.dataset.themeTone = preset.tone;
      metaBg = preset.bg;
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', metaBg);
    const activeKey = theme === 'custom' ? 'custom' : (SHELL_PRESETS[theme] ? theme : 'warm');
    document.querySelectorAll('#helpShellSwatches .shell-swatch').forEach(btn => {
      const on = btn.dataset.swatch === activeKey;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-checked', String(on));
    });
    const customWrap = $('helpShellColor')?.closest('.shell-swatch-custom');
    if (customWrap) customWrap.classList.toggle('active', activeKey === 'custom');
    const customInp = $('helpShellColor');
    if (customInp) customInp.value = customHex;
  }

  function applyThemeAndIndex() {
    document.documentElement.dataset.felt = prefs.felt || 'pine';
    const hfs = $('helpFeltSelect');
    if (hfs) hfs.value = prefs.felt;
    const hit = $('helpIndexToggle'), chip = $('tileIndexToggle');
    if (hit) hit.checked = prefs.showIndex;
    if (chip) chip.setAttribute('aria-pressed', String(prefs.showIndex));
    const hps = $('helpPaceSelect');
    if (hps) hps.value = prefs.pace || 'normal';
    applyShellTheme();
  }

  function getPaceConfig() {
    if (prefs.pace === 'slow') return { discard: 1500, claim: 1000, afterMeld: 1700, pop: 1500, callout: 1800 };
    if (prefs.pace === 'fast') return { discard: 340, claim: 240, afterMeld: 420, pop: 650, callout: 800 };
    return { discard: 1000, claim: 720, afterMeld: 1250, pop: 1050, callout: 1350 };
  }

  function clearVisualTimer() {
    if (visualTimer) { clearTimeout(visualTimer); visualTimer = null; }
  }

  function applyLanguage() {
    const lang = getActiveLang();
    document.documentElement.lang = lang;
    document.documentElement.dir = RTL_LANGS.has(lang) ? 'rtl' : 'ltr';
    document.title = t('appTitle');

    document.querySelectorAll('[data-text]').forEach(el => {
      const k = el.dataset.text;
      if (!k) return;
      if (k.startsWith('help') && k !== 'help') {
        el.innerHTML = t(k).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      } else {
        el.textContent = t(k);
      }
    });

    const verEl = $('version');
    if (verEl && typeof RELEASE === 'string') verEl.textContent = RELEASE + ' by TaiOne';

    const rcBtn = $('resultCloseBtn');
    if (rcBtn) rcBtn.setAttribute('aria-label', t('close'));
    const mbBtn = $('modeBadge');
    if (mbBtn) {
      mbBtn.setAttribute('aria-label', t('modeMenu'));
      mbBtn.setAttribute('title', t('modeMenu'));
    }

    const swatchKeys = {
      warm: 'shellWarm',
      parchment: 'shellParchment',
      moss: 'shellMoss',
      stone: 'shellStone',
      pineDark: 'shellPineDark',
      walnut: 'shellWalnut'
    };
    document.querySelectorAll('#helpShellSwatches .shell-swatch').forEach(btn => {
      const label = t(swatchKeys[btn.dataset.swatch] || 'shellWarm');
      if (label) { btn.setAttribute('aria-label', label); btn.title = label; }
    });
    const shellGrp = $('helpShellSwatches');
    if (shellGrp) shellGrp.setAttribute('aria-label', t('shellTheme'));
    const customLabel = $('helpShellColor')?.closest('.shell-swatch-custom');
    if (customLabel) customLabel.title = t('shellCustom');
    const customInp = $('helpShellColor');
    if (customInp) customInp.setAttribute('aria-label', t('shellCustom'));

    const fb = $('feedbackLink');
    if (fb && typeof RELEASE === 'string') {
      fb.setAttribute('href', 'https://peterkuo.github.io/webApps/feedback/?app=hongkong-mahjong&v=' +
        encodeURIComponent(RELEASE) + '&lang=' + encodeURIComponent(lang));
    }

    const langSel = $('language');
    if (langSel) {
      if (langSel.options.length === 0) {
        const autoOpt = document.createElement('option');
        autoOpt.value = 'auto';
        langSel.append(autoOpt);
        for (const [code, dict] of Object.entries(messages)) {
          const opt = document.createElement('option');
          opt.value = code;
          opt.textContent = dict.name;
          langSel.append(opt);
        }
      }
      langSel.options[0].textContent = t('auto');
      langSel.value = prefs.lang;
    }

    const lvSel = $('levelSelect');
    if (lvSel) {
      if (lvSel.options.length === 0) {
        for (let lv = 1; lv <= 6; lv++) {
          const opt = document.createElement('option');
          opt.value = String(lv);
          lvSel.append(opt);
        }
      }
      for (let i = 0; i < 6; i++) lvSel.options[i].textContent = t('aiLevel', { n: i + 1 });
      lvSel.value = String(prefs.aiLevel);
    }

    renderModeBadge();
    resetNewRoundConfirm();
    renderAll();
  }

  function renderModeBadge() {
    const b = $('modeBadge');
    if (!b) return;
    if (state && state.puzzleId) b.textContent = t('modePuzzle');
    else if (playMode === 'p2p') b.textContent = p2pRole === 'spectator' ? t('modeSpectate') : t('modeP2P');
    else if (playMode === 'local') b.textContent = t('modeLocal');
    else b.textContent = t('modeSolo');
  }

  function seatWindName(sw) {
    return [t('seatEast'), t('seatSouth'), t('seatWest'), t('seatNorth')][((sw % 4) + 4) % 4];
  }

  function seatDisplayName(seat) {
    const sw = state ? (seat - state.dealerSeat + 4) % 4 : seat;
    const compass = seatWindName(sw);
    if (playMode === 'p2p') {
      if (p2pRole === 'spectator') return compass;
      if (seat === p2pSeat) return t('seatYou', { seat: compass });
      return compass;
    }
    if (playMode === 'local') {
      if (seat === viewingSeat) return t('seatYou', { seat: compass });
      return compass;
    }
    if (seat === 0) return t('seatYou', { seat: compass });
    return compass;
  }

  function isHumanSeat(seat) {
    if (playMode === 'p2p') return seatTypes[seat] === 'human';
    if (playMode === 'local') return seatTypes[seat] === 'human';
    return seat === 0;
  }

  function isLocalControlSeat(seat) {
    if (waitingForStart && activeTransport) return false;
    if (playMode === 'p2p') return p2pRole !== 'spectator' && seat === p2pSeat && seatTypes[seat] === 'human';
    return isHumanSeat(seat);
  }

  function getActiveScores() {
    return playMode === 'solo' ? prefs.scoresSolo : prefs.scoresMulti;
  }

  function isEvalAllowedForSeat(seat) {
    if (playMode === 'solo') return true;
    if (assistPolicy === 'all') return true;
    if (assistPolicy === 'seat0' && seat === 0) return true;
    return false;
  }

  function shortTileLabel(tIdx) {
    const lang = getActiveLang();
    if (lang === 'zh-TW' || lang === 'zh-CN' || lang === 'ja') return T.tileLabel(tIdx, true);
    return T.tileCode(tIdx);
  }

  // handNumber is cumulative and includes dealer repeats. A wind has four seats.
  function windHand(wind, dealer, full = false) {
    const n = 1 + (dealer - (state.initialDealerSeat ?? 0) + 4) % 4;
    const label = windLabel(wind);
    if (getActiveLang().startsWith('zh')) return label + (full ? (getActiveLang() === 'zh-TW' ? '風' : '风') : '') + '一二三四'[n - 1] + '局';
    return label + n;
  }

  function windLabel(w) {
    const lang = getActiveLang();
    return (lang === 'zh-TW' || lang === 'zh-CN' || lang === 'ja') ? WIND_CHARS[w % 4] : WIND_EN[w % 4];
  }

  function clearAiTimer() {
    if (aiTimer) { clearTimeout(aiTimer); aiTimer = null; }
  }

  function cleanup(opts) {
    const o = opts || {};
    clearAiTimer();
    clearVisualTimer();
    resetNewRoundConfirm();
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
    controllerEpoch++;
    p2pActionPending = false;
    pendingUndoResolver = null;
    if (o.closeTransport) {
      if (activeTransport) {
        try {
          if (o.voluntaryLeave) activeTransport.leaveVoluntarily();
          else activeTransport.close();
        } catch { /* ignore */ }
        activeTransport = null;
      }
      p2pPeers.clear();
      p2pConnectedPeers = 0;
      lastSyncSeq = 0;
      hostSyncSeq = 0;
      if (o.resetP2PState) {
        p2pRoomCode = null;
        p2pSeat = 0;
        p2pRole = 'player';
      }
    }
  }

  function isP2PGuest() {
    return playMode === 'p2p' && activeTransport && !activeTransport.isHost;
  }

  function startNewHand(opts) {
    if (playMode === 'p2p' && activeTransport && !activeTransport.isHost) { showToast(t('waitHost')); return; }
    stopThrow();
    cleanup();
    const o = { ...opts };
    const continuing = o.keepScores && state;
    const initialDealerSeat = continuing ? (state.initialDealerSeat ?? 0) : drawIndex(4);
    if (!continuing) o.dealerSeat = initialDealerSeat;
    selectedTileUid = null;
    hintedTileUid = null;
    currentRoundProof = null;
    resultDismissed = false;
    puzzleSolvedCurrent = false;
    currentRoundKey = newRoundKey();

    const rules = C.normalizeRules(o.rules || prefs.rules);
    prefs.rules = rules;
    const deckSize = rules.withFlowers ? 144 : 136;

    let wall = o.wall || null;
    let cryptoProof = null;
    if (!wall && o.useCrypto) {
      const mp = MP.runFullProtocol(['P0', 'P1', 'P2', 'P3'], { deckSize, handSize: 13, dealerSeat: o.dealerSeat || 0, dealerExtra: true });
      const proof = mp.buildProofBundle();
      const verified = MP.verifyProofBundle(proof);
      if (verified.ok) {
        wall = verified.deckOrder;
        currentRoundProof = proof;
        cryptoProof = { verified: true, deckSize, version: proof.version };
      }
    }

    const baseScores = o.keepScores && state ? state.scores.slice() : [0, 0, 0, 0];
    state = C.createNewHand({
      initialDealerSeat,
      deferDeal: true,
      rules,
      dealerSeat: o.dealerSeat != null ? o.dealerSeat : 0,
      roundWind: o.roundWind != null ? o.roundWind : 0,
      streak: o.streak != null ? o.streak : 0,
      handNumber: o.handNumber != null ? o.handNumber : 1,
      scores: baseScores,
      seed: o.seed,
      wall,
      cryptoProof
    });

    viewingSeat = playMode === 'p2p' ? p2pSeat : 0;
    $('passCurtain').hidden = true;
    if (playMode === 'local') viewingSeat = isHumanSeat(state.dealerSeat) ? state.dealerSeat : Math.max(0, seatTypes.indexOf('human'));
    setMobileTab('table');

    savePrefs();
    renderModeBadge();
    syncVisualCuesFromState();
    syncAllP2PPeers();
    renderAll();
    scheduleAiIfNeeded();
  }

  function showPassCurtain(seat) {
    const c = $('passCurtain');
    if (!c) return;
    const sw = state ? (seat - state.dealerSeat + 4) % 4 : seat;
    const label = `${seatWindName(sw)} · ${t('seatLabel', { n: seat + 1 })}`;
    $('curtainTitle').textContent = t('passCurtainTitle', { name: label });
    $('curtainDesc').textContent = t('passCurtainDesc');
    c.hidden = false;
  }

  function hidePassCurtain() {
    const c = $('passCurtain');
    if (c) c.hidden = true;
  }

  function renderMeldHtml(m, opts) {
    const o = opts || {};
    const sizeCls = o.sizeClass || 'mj-tile-sm';
    const calledUid = m.calledUid !== undefined ? m.calledUid
      : (m.kind !== 'ankan' && m.kind !== 'chi' && m.fromSeat !== undefined && Array.isArray(m.uids) && m.uids.length ? m.uids[m.uids.length - 1] : null);
    // Table, callout and shared-screen play all keep concealed kongs face down until settlement.
    const ankan = m.kind === 'ankan';
    const hide = ankan && (state.phase !== 'ended' || !Number.isInteger(m.tile) || m.tile < 0);
    const tiles = ankan
      ? Array.from({ length: 4 }, () => '<span class="meld-tile ' + sizeCls + '">' + (hide
          ? T.renderTileSvg(0, { faceDown: true })
          : T.renderTileSvg(m.tile, { isType: true, showIndex: prefs.showIndex })) + '</span>')
      : m.uids.map(u => {
          const isCalled = calledUid !== null && u === calledUid;
          return '<span class="meld-tile ' + sizeCls + (isCalled ? ' called-tile' : '') + '">' +
            T.renderTileSvg(u, { showIndex: prefs.showIndex }) + '</span>';
        });
    const freshCls = o.isFresh ? ' meld-fresh' : '';
    const attr = hide ? '' : ' data-meld-type="' + m.tile + '"';
    return '<div class="meld-group' + freshCls + '"' + attr + '>' + tiles.join('') + '</div>';
  }

  function hasLocalHumanClaimPending() {
    return Boolean(state && state.phase === 'playing' && state.turnPhase === 'claim' &&
      state.pendingClaims && state.pendingClaims[viewingSeat] && !state.claimDeclarations[viewingSeat] && isLocalControlSeat(viewingSeat));
  }

  function syncVisualCuesFromState() {
    if (!state) { clearVisualTimer(); activeDiscardPop = null; activeCallout = null; freshMeldRef = null; lastActionWasMeld = false; return; }
    const rKey = `${state.seed}:${state.handNumber}:${state.roundWind}:${state.dealerSeat}:${state.puzzleId || ''}`;
    const logLen = Array.isArray(state.log) ? state.log.length : 0;
    if (rKey !== lastVisualRoundKey || logLen < lastVisualLogLen) {
      lastVisualRoundKey = rKey;
      lastVisualLogLen = logLen;
      activeDiscardPop = null;
      activeCallout = null;
      freshMeldRef = null;
      lastActionWasMeld = false;
      clearVisualTimer();
      return;
    }
    if (logLen === lastVisualLogLen) return;
    const newEvents = state.log.slice(lastVisualLogLen);
    lastVisualLogLen = logLen;
    const now = Date.now();
    const pace = getPaceConfig();
    let changed = false;

    for (const ev of newEvents) {
      if (!ev || !ev.type) continue;
      if (ev.type === 'discard') {
        // A rapid discard ends the previous meld preview, not the exposed meld.
        if (activeCallout?.meld) activeCallout = null;
        freshMeldRef = null;
        activeDiscardPop = { seat: ev.seat, uid: ev.uid, tileType: T.tileType(ev.uid), at: now };
        lastActionWasMeld = false;
        changed = true;
      } else if (ev.type === 'chi' || ev.type === 'pong' || ev.type === 'kong' || ev.type === 'ankan' || ev.type === 'kakan') {
        const pl = state.players[ev.seat];
        const mIdx = pl && pl.melds.length ? pl.melds.length - 1 : -1;
        const mObj = mIdx >= 0 ? pl.melds[mIdx] : null;
        const kindCss = (ev.type === 'ankan' || ev.type === 'kakan') ? 'kong' : ev.type;
        const stampKey = ev.type === 'ankan' ? 'actAnkan' : (ev.type === 'kakan' ? 'actKakan' : ev.type);
        activeCallout = { seat: ev.seat, kind: kindCss, stampKey, meld: mObj, at: now, persistent: false };
        if (mIdx >= 0) freshMeldRef = { seat: ev.seat, index: mIdx, at: now };
        activeDiscardPop = null;
        lastActionWasMeld = true;
        changed = true;
      } else if (ev.type === 'flower') {
        if (!activeCallout || activeCallout.kind === 'flower') {
          activeCallout = { seat: ev.seat, kind: 'flower', stampKey: 'actFlower', meld: null, at: now, persistent: false };
          changed = true;
        }
      } else if (ev.type === 'zimo' || ev.type === 'hu' || ev.type === 'ron') {
        activeCallout = { seat: ev.seat, kind: 'hu', stampKey: ev.type === 'zimo' ? 'zimo' : 'hu', meld: null, at: now, persistent: true };
        changed = true;
      }
    }
    if (state.phase === 'ended' && state.result && state.result.type === 'win' && Array.isArray(state.result.winners) && state.result.winners.length) {
      const w0 = state.result.winners[0];
      activeCallout = { seat: w0.seat, kind: 'hu', stampKey: state.result.isZimo ? 'zimo' : 'hu', meld: null, at: now, persistent: true };
      changed = true;
    }

    if (changed) {
      clearVisualTimer();
      const waitMs = Math.max(pace.pop, pace.callout);
      visualTimer = setTimeout(() => {
        const tNow = Date.now();
        let needRender = false;
        if (activeDiscardPop && !hasLocalHumanClaimPending() && (tNow - activeDiscardPop.at >= pace.pop - 40)) {
          activeDiscardPop = null;
          needRender = true;
        }
        if (activeCallout && !activeCallout.persistent && (tNow - activeCallout.at >= pace.callout - 40)) {
          activeCallout = null;
          freshMeldRef = null;
          needRender = true;
        }
        if (needRender) renderVisualOverlays();
      }, waitMs);
    }
  }

  function renderVisualOverlays() {
    const popEl = $('discardPop');
    if (popEl) {
      const holdClaim = hasLocalHumanClaimPending() && state.lastDiscard && !state.lastDiscard.isKakan;
      const pop = holdClaim
        ? { seat: state.lastDiscard.seat, uid: state.lastDiscard.uid, tileType: T.tileType(state.lastDiscard.uid) }
        : activeDiscardPop;
      if (pop && state && state.phase === 'playing') {
        const rel = (pop.seat - viewingSeat + 4) % 4;
        popEl.className = 'discard-pop pos-' + rel;
        popEl.innerHTML =
          '<div class="discard-pop-tile">' + T.renderTileSvg(pop.uid, { showIndex: prefs.showIndex }) + '</div>' +
          '<div class="discard-pop-label">' + seatDisplayName(pop.seat) + ' · ' + shortTileLabel(pop.tileType) + '</div>';
        popEl.hidden = false;
      } else {
        popEl.hidden = true;
      }
    }
    for (let rel = 0; rel < 4; rel++) {
      const el = $('seat' + rel + 'Callout');
      if (!el) continue;
      const seat = state ? (viewingSeat + rel) % 4 : -1;
      if (activeCallout && activeCallout.seat === seat) {
        const stampText = t(activeCallout.stampKey);
        const meldHtml = activeCallout.meld
          ? '<div class="callout-meld">' + renderMeldHtml(activeCallout.meld, { sizeClass: 'callout-tile' }) + '</div>'
          : '';
        el.className = 'seat-callout pos-' + rel;
        el.innerHTML = '<span class="callout-stamp kind-' + activeCallout.kind + '">' + stampText + '</span>' + meldHtml;
        el.hidden = false;
      } else {
        el.hidden = true;
      }
    }
  }

  function renderTable() {
    if (!state) return;
    const remWall = Math.max(0, state.wallEnd - state.wallStart);
    const rules = state.rules;
    const deckCnt = rules.withFlowers ? 144 : 136;
    const payLbl = rules.payMode === 'half' ? t('payHalfShort') : t('payFullShort');
    $('ruleTag').textContent = `${deckCnt} · ${rules.minFan}–${rules.maxFan}F · ${payLbl}${rules.allowBaoZimo ? ' · Bao' : ''}`;
    $('wallMeta').textContent = t('guideWall', { n: remWall });

    const cb = $('cryptoBadge');
    if (cb) {
      if (state.cryptoProof && state.cryptoProof.verified) {
        cb.hidden = false;
        cb.textContent = t('cryptoVerified', { n: state.cryptoProof.deckSize });
      } else {
        cb.hidden = true;
      }
    }

    $('compassWind').textContent = windHand(state.roundWind, state.dealerSeat);
    $('compassWall').textContent = String(remWall);
    const cs = $('compassStreak');
    if (cs) {
      cs.hidden = state.streak <= 0;
      cs.textContent = t('streakMark', { n: state.streak });
    }

    const tb = $('turnBanner');
    if (state.phase === 'ended') {
      tb.textContent = state.result?.type === 'draw' ? t('drawGame') : t('roundComplete');
    } else if (state.turnPhase === 'claim') {
      tb.textContent = t('waitingClaim');
    } else if (state.currentTurn === viewingSeat && isLocalControlSeat(viewingSeat)) {
      tb.textContent = t('yourTurn');
    } else {
      tb.textContent = t('seatTurn', { name: seatDisplayName(state.currentTurn) });
    }

    const hlType = selectedTileUid !== null ? T.tileType(selectedTileUid) : -1;
    const scores = state.scores;
    for (let rel = 0; rel < 4; rel++) {
      const seat = (viewingSeat + rel) % 4;
      const pl = state.players[seat];
      const sw = (seat - state.dealerSeat + 4) % 4;
      const isTurn = state.phase === 'playing' && state.turnPhase === 'discard' && state.currentTurn === seat;

      const windEl = $('seat' + rel + 'Wind');
      const nameEl = $('seat' + rel + 'Name');
      const roleEl = $('seat' + rel + 'Role');
      const dealEl = $('seat' + rel + 'Dealer');
      const marker = $('seat' + rel + 'Break');
      marker.hidden = state.phase === 'opening' || state.opening?.side !== seat;
      marker.textContent = marker.hidden ? '' : t('guideBreak');
      const scEl = $('seat' + rel + 'Score');
      if (windEl) windEl.textContent = windLabel(sw);
      if (nameEl) nameEl.textContent = seatDisplayName(seat);
      if (roleEl) roleEl.textContent = isHumanSeat(seat) ? t('human') : t('aiLevel', { n: seatLevels[seat] });
      if (dealEl) {
        dealEl.hidden = seat !== state.dealerSeat;
        dealEl.textContent = t('dealerMark');
      }
      if (scEl) scEl.textContent = (scores[seat] >= 0 ? '+' : '') + scores[seat];

      const seatBox = $('seat' + rel);
      if (seatBox) seatBox.classList.toggle('active-turn', isTurn);

      const flBox = rel === 0 ? $('selfFlowers') : $('seat' + rel + 'Flowers');
      if (flBox) {
        flBox.innerHTML = pl.flowers.map(u =>
          '<span class="mj-tile-sm">' + T.renderTileSvg(u, { showIndex: prefs.showIndex }) + '</span>'
        ).join('');
      }
      const meldBox = rel === 0 ? $('selfMelds') : $('seat' + rel + 'Melds');
      if (meldBox) {
        meldBox.innerHTML = pl.melds.map((m, idx) =>
          renderMeldHtml(m, { isFresh: Boolean(freshMeldRef && freshMeldRef.seat === seat && freshMeldRef.index === idx) })
        ).join('');
      }
      if (rel > 0) {
        const backs = $('seat' + rel + 'Backs');
        if (backs) backs.innerHTML = Array.from({ length: pl.hand.length }, () => T.renderMiniBackSvg()).join('');
        const bc = $('seat' + rel + 'BackCount');
        if (bc) bc.innerHTML = T.renderMiniBackSvg() + '<span>×' + pl.hand.length + '</span>';
      }

      const rEl = $('river' + rel);
      if (rEl) {
        rEl.innerHTML = pl.discards.map((d, idx) => {
          const dt = T.tileType(d.uid);
          const isLast = state.lastDiscard && state.lastDiscard.seat === seat && idx === pl.discards.length - 1 && !state.lastDiscard.isKakan;
          const isHl = hlType >= 0 && dt === hlType;
          const cls = ['river-tile'];
          if (d.claimed) cls.push('claimed');
          if (isLast) cls.push('last-discard');
          if (isHl) cls.push('highlight');
          return '<div class="' + cls.join(' ') + '">' + T.renderTileSvg(d.uid, { showIndex: prefs.showIndex }) + '</div>';
        }).join('');
      }
    }

    const pb = $('puzzleBanner');
    if (pb) {
      if (state.puzzleId) {
        const pz = C.PUZZLES.find(p => p.id === state.puzzleId);
        pb.hidden = false;
        $('puzzleTitle').textContent = pz ? t(pz.titleKey) : state.puzzleId;
        const pnb = $('puzzleNextBtn');
        if (pnb) pnb.hidden = !puzzleSolvedCurrent;
      } else {
        pb.hidden = true;
      }
    }

    renderSelfHand();
    renderActionsAndClaims();
    renderVisualOverlays();
    renderRoundResult();
    if (!riverFrame) riverFrame = requestAnimationFrame(() => {
      riverFrame = 0;
      fitRivers();
    });
  }

  // One scale for all four rivers. Top and bottom span the full width,
  // while the two side stacks share their row with the compass.
  let riverFrame = 0;
  function fitRivers() {
    const arena = document.querySelector('.center-arena');
    if (!arena.clientHeight) return;
    const hubHeight = arena.querySelector('.compass-hub').getBoundingClientRect().height;
    const full = $('river0').getBoundingClientRect().width;
    const side = Math.min($('river1').getBoundingClientRect().width, $('river3').getBoundingClientRect().width);
    const box = getComputedStyle(arena);
    const height = arena.clientHeight - 2 * (parseFloat(box.paddingTop) + parseFloat(box.rowGap)) - 1;
    const gap = parseFloat(getComputedStyle($('river0')).columnGap);
    const counts = [0, 1, 2, 3].map(i => $('river' + i).childElementCount);
    const cap = innerWidth < 960 ? 26 : Math.min(42, Math.max(33, innerWidth * .0285));
    let width = Math.floor(Math.min(cap, side));
    function stack(n, space) {
      const columns = Math.max(1, Math.floor((space + gap) / (width + gap)));
      const rows = Math.ceil(n / columns);
      return rows * (width * 4 / 3 + gap) - (rows ? gap : 0);
    }
    for (; width > 1; width--) {
      const middle = Math.max(hubHeight, stack(Math.max(counts[1], counts[3]), side));
      if (stack(counts[0], full) + middle + stack(counts[2], full) <= height) break;
    }
    arena.style.setProperty('--river-size', width + 'px');
  }

  function renderSelfHand() {
    const container = $('playerHand');
    if (!container || !state) return;
    const pl = state.players[viewingSeat];
    const hand = pl.hand.slice();
    const isMyTurn = state.phase === 'playing' && state.turnPhase === 'discard' && state.currentTurn === viewingSeat && isLocalControlSeat(viewingSeat);

    let drawnUid = null;
    if (isMyTurn && state.lastDrawnUid != null && hand.includes(state.lastDrawnUid)) {
      drawnUid = state.lastDrawnUid;
      const idx = hand.indexOf(drawnUid);
      hand.splice(idx, 1);
      hand.push(drawnUid);
    }

    const isMobile = window.matchMedia('(max-width: 959px)').matches;
    const showEval = evalEnabled && isEvalAllowedForSeat(viewingSeat);
    let evalMap = null;
    if (showEval && isMyTurn) {
      const pub = AI.makePublicView(state, viewingSeat);
      const ev = AI.evaluateHand(pub, prefs.aiLevel);
      evalMap = new Map(ev.candidates.map(c => [c.tileType, c]));
    }

    function buildBtn(uid, isDrawn) {
      const tt = T.tileType(uid);
      const cls = ['tile-btn'];
      if (uid === selectedTileUid) cls.push('selected');
      if (uid === hintedTileUid) cls.push('hinted');
      if (isDrawn) cls.push('drawn-gap');
      let badge = '';
      if (evalMap && evalMap.has(tt)) {
        const info = evalMap.get(tt);
        badge = '<span class="risk-dot ' + info.riskLevel + '" aria-hidden="true"></span>';
      }
      return '<button type="button" class="' + cls.join(' ') + '" data-uid="' + uid + '" aria-label="' + shortTileLabel(tt) + '">' +
        T.renderTileSvg(uid, { showIndex: prefs.showIndex }) + badge + '</button>';
    }

    if (isMobile && hand.length > 7) {
      const splitAt = Math.ceil((hand.length - (drawnUid !== null ? 1 : 0)) / 2);
      const row1 = hand.slice(0, splitAt);
      const row2 = hand.slice(splitAt);
      container.innerHTML =
        '<div class="hand-row">' + row1.map(u => buildBtn(u, false)).join('') + '</div>' +
        '<div class="hand-row">' + row2.map(u => buildBtn(u, u === drawnUid)).join('') + '</div>';
    } else {
      container.innerHTML = '<div class="hand-row">' + hand.map(u => buildBtn(u, u === drawnUid)).join('') + '</div>';
    }

    container.querySelectorAll('.tile-btn').forEach(btn => {
      btn.addEventListener('click', () => onTileClick(Number(btn.dataset.uid)));
    });

    const strip = $('tilePreviewStrip');
    if (strip) {
      if (selectedTileUid !== null) {
        const tt = T.tileType(selectedTileUid);
        let msg = shortTileLabel(tt) + ' · ' + t('tapAgainToDiscard');
        if (evalMap && evalMap.has(tt)) {
          const c = evalMap.get(tt);
          const shStr = c.shanten <= -1 ? t('shantenWin') : c.shanten === 0 ? t('shantenTenpai') : t('shantenN', { n: c.shanten });
          msg = `${shortTileLabel(tt)} · ${shStr} · +${c.ukeireCount} · ~${c.projectedFan}F · ${riskLabel(c.riskLevel)}`;
        }
        strip.textContent = msg;
      } else {
        strip.textContent = '';
      }
    }
  }

  function onTileClick(uid) {
    if (state?.flowerOffer) return;
    if (!state || state.phase !== 'playing') return;
    const isMyTurn = state.turnPhase === 'discard' && state.currentTurn === viewingSeat && isLocalControlSeat(viewingSeat);
    if (!isMyTurn) {
      selectedTileUid = selectedTileUid === uid ? null : uid;
      renderTable();
      return;
    }
    if (selectedTileUid === uid) performHumanDiscard(uid);
    else { selectedTileUid = uid; renderTable(); }
  }

  function performHumanDiscard(uid) {
    if (!state || state.flowerOffer || state.phase !== 'playing' || state.turnPhase !== 'discard' || state.currentTurn !== viewingSeat) return;
    if (!isLocalControlSeat(viewingSeat)) return;

    if (isP2PGuest()) {
      if (p2pActionPending) return;
      p2pActionPending = true;
      const reqId = `d:${viewingSeat}:${state.seq || 0}:${uid}:${Date.now()}`;
      selectedTileUid = null;
      hintedTileUid = null;
      activeTransport.sendTo(activeTransport.hostPeerId, { type: 'action_discard', seat: viewingSeat, uid, reqId });
      renderAll();
      return;
    }

    if (state.puzzleId) {
      const pz = C.PUZZLES.find(p => p.id === state.puzzleId);
      const code = T.tileCode(T.tileType(uid));
      if (pz && pz.bestDiscards.includes(code)) {
        puzzleSolvedCurrent = true;
        showToast(t('puzzleSolved') + ' · ' + t(pz.descKey));
      } else {
        showToast(t('puzzleTryAgain'));
      }
    }

    try {
      C.applyDiscard(state, viewingSeat, uid);
      selectedTileUid = null;
      hintedTileUid = null;
      afterStateChange();
    } catch (err) {
      showToast(err.message);
    }
  }

  function renderActionsAndClaims() {
    const reviewingEnded = Boolean(state && state.phase === 'ended' && resultDismissed);
    const canActSelf = state && state.phase === 'playing' && state.turnPhase === 'discard' &&
      state.currentTurn === viewingSeat && isLocalControlSeat(viewingSeat) && !p2pActionPending;

    $('hintBtn').hidden = reviewingEnded;
    $('clearSelBtn').hidden = reviewingEnded;
    $('nextHandInlineBtn').hidden = !reviewingEnded;
    $('reopenResultBtn').hidden = !reviewingEnded;
    $('nextHandInlineBtn').disabled = isP2PGuest();

    $('clearSelBtn').disabled = selectedTileUid === null;
    $('hintBtn').disabled = !canActSelf || !isEvalAllowedForSeat(viewingSeat);

    const selfActs = canActSelf ? C.getSelfActions(state, viewingSeat) : [];
    const choosing = selfActs.some(a => a.type === 'flowerWin');
    $('flowerWinBtn').hidden = $('flowerPassBtn').hidden = !choosing;
    if (choosing) {
      $('flowerWinBtn').textContent = t(state.flowerOffer.count === 7 ? 'fan_sevenFlowers' : 'fan_eightFlowers')
        + ' · ' + t('fanTotal', { n: state.flowerOffer.count === 7 ? 3 : 8 });
      $('flowerPassBtn').textContent = t('flowerContinue');
      $('hintBtn').hidden = $('clearSelBtn').hidden = true;
    }
    const hasZimo = selfActs.some(a => a.type === 'zimo');
    const kongAct = selfActs.find(a => a.type === 'ankan' || a.type === 'kakan');

    $('zimoBtn').hidden = reviewingEnded || !hasZimo;
    $('kongSelfBtn').hidden = reviewingEnded || !kongAct;
    if (kongAct) $('kongSelfBtn').textContent = t('kong') + ' ' + shortTileLabel(kongAct.tileType);

    const cb = $('claimBar');
    const chiP = $('chiPicker');
    if (chiP) chiP.hidden = true;
    const hasPending = state && state.phase === 'playing' && state.turnPhase === 'claim' &&
      state.pendingClaims[viewingSeat] && !state.claimDeclarations[viewingSeat] && isLocalControlSeat(viewingSeat) && !p2pActionPending;

    if (!hasPending) {
      cb.hidden = true;
      cb.innerHTML = '';
    } else {
      cb.hidden = false;
      const list = state.pendingClaims[viewingSeat];
      const dt = T.tileType(state.lastDiscard.uid);
      const btns = [];
      if (list.some(c => c.type === 'hu')) btns.push('<button type="button" class="claim-btn hu" data-claim="hu">' + t('hu') + ' ' + shortTileLabel(dt) + '</button>');
      if (list.some(c => c.type === 'kong')) btns.push('<button type="button" class="claim-btn kong" data-claim="kong">' + t('kong') + ' ' + shortTileLabel(dt) + '</button>');
      if (list.some(c => c.type === 'pong')) btns.push('<button type="button" class="claim-btn pong" data-claim="pong">' + t('pong') + ' ' + shortTileLabel(dt) + '</button>');
      const chis = list.filter(c => c.type === 'chi');
      if (chis.length > 0) btns.push('<button type="button" class="claim-btn chi" data-claim="chi">' + t('chi') + ' ' + shortTileLabel(dt) + '</button>');
      btns.push('<button type="button" class="claim-btn" data-claim="pass">' + t('pass') + '</button>');
      cb.innerHTML = btns.join('');
      cb.querySelectorAll('.claim-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const kind = btn.dataset.claim;
          if (kind === 'chi' && chis.length > 1) {
            chiP.hidden = false;
            chiP.innerHTML = chis.map((ch, idx) =>
              '<button type="button" class="chi-opt-btn" data-chi-idx="' + idx + '">' +
              ch.combo.map(tt => '<span class="mj-tile-sm">' + T.renderTileSvg(tt, { isType: true, showIndex: prefs.showIndex }) + '</span>').join('') +
              '</button>'
            ).join('');
            chiP.querySelectorAll('.chi-opt-btn').forEach(ob => {
              ob.addEventListener('click', () => submitHumanClaim(chis[Number(ob.dataset.chiIdx)]));
            });
            return;
          }
          const chosen = kind === 'pass' ? { type: 'pass' } : list.find(c => c.type === kind);
          submitHumanClaim(chosen);
        });
      });
    }

    const canUndo = Boolean(state && state.undoStack && state.undoStack.length > 0);
    const canRedo = Boolean(state && state.redoStack && state.redoStack.length > 0);
    $('undoBtn').disabled = !canUndo;
    $('redoBtn').disabled = !canRedo;
    $('mUndoBtn').disabled = !canUndo;
    $('mRedoBtn').disabled = !canRedo;
  }

  function submitHumanClaim(action) {
    if (!state || state.turnPhase !== 'claim' || !isLocalControlSeat(viewingSeat)) return;
    if (isP2PGuest()) {
      if (p2pActionPending) return;
      p2pActionPending = true;
      const reqId = `c:${viewingSeat}:${state.seq || 0}:${action?.type || 'pass'}:${Date.now()}`;
      activeTransport.sendTo(activeTransport.hostPeerId, { type: 'action_claim', seat: viewingSeat, action, reqId });
      renderAll();
      return;
    }
    try {
      C.submitClaimDeclaration(state, viewingSeat, action);
      afterStateChange();
    } catch (err) {
      showToast(err.message);
    }
  }

  function renderSidePanels() {
    if (!state) return;

    const sbGrid = $('scoreboardGrid');
    const persistentScores = getActiveScores();
    sbGrid.innerHTML = [0, 1, 2, 3].map(s => {
      const val = state.scores[s];
      const cls = val > 0 ? 'pos' : val < 0 ? 'neg' : '';
      return '<div class="sb-cell"><span class="sb-name">' + seatDisplayName(s) + '</span>' +
        '<span class="sb-val ' + cls + '" dir="ltr">' + (val >= 0 ? '+' : '') + val + '</span></div>';
    }).join('');
    $('scoreScopeNote').textContent = (playMode === 'solo' ? t('scoreSolo') : t('scoreMulti')) +
      ' · Total: ' + persistentScores.map(n => (n >= 0 ? '+' : '') + n).join(' / ');

    const pub = AI.makePublicView(state, viewingSeat);
    const vis = AI.getVisibleCounts(pub);
    const handCounts = C.countsFromUids(pub.myHand);
    let totalRem = 0;
    const rows = [[0, 8], [9, 17], [18, 26], [27, 33]];
    $('tileMatrix').innerHTML = rows.map(([a, b]) => {
      const cls = a === 27 ? 'tm-row honors' : 'tm-row';
      const cells = [];
      for (let tt = a; tt <= b; tt++) {
        const rem = Math.max(0, 4 - vis[tt]);
        totalRem += rem;
        const cCls = ['tm-cell', rem === 0 ? 'rem-zero' : rem === 1 ? 'rem-low' : 'rem-full'];
        if (handCounts[tt] > 0) cCls.push('in-hand');
        cells.push('<div class="' + cCls.join(' ') + '"><span class="tm-lbl">' + shortTileLabel(tt) +
          '</span><span class="tm-cnt">' + rem + '</span></div>');
      }
      return '<div class="' + cls + '">' + cells.join('') + '</div>';
    }).join('');
    $('trackerSummary').textContent = `${totalRem} / 136`;

    const waitsEl = $('waitsSummary');
    if (waitsEl && state.phase === 'opening') {
      waitsEl.textContent = waitingForStart ? t('waitHost') : t('rollDice') + ' · ' + seatDisplayName(rollerSeat());
    } else if (waitsEl) {
      const pl = state.players[viewingSeat];
      if (pl.hand.length % 3 === 1) {
        const waits = C.getWaitsForCounts(handCounts, pl.melds.length);
        if (waits.length > 0) {
          waitsEl.textContent = t('waitsLabel') + ': ' + waits.map(w => `${shortTileLabel(w)}(${Math.max(0, 4 - vis[w])})`).join(' ');
        } else {
          waitsEl.textContent = t('noWaits');
        }
      } else {
        const sh = AI.calculateShanten(handCounts, pl.melds.length);
        waitsEl.textContent = sh <= -1 ? t('shantenWin') : sh === 0 ? t('shantenTenpai') : t('shantenN', { n: sh });
      }
    }

    const logEl = $('moveLog');
    if (logEl) {
      const slice = state.log.slice(-80);
      logEl.innerHTML = slice.map(ev => {
        const who = ev.seat != null ? '<span class="log-seat">' + seatDisplayName(ev.seat) + '</span>' : '';
        if (ev.type === 'deal') return '<li>' + windHand(ev.roundWind, ev.dealerSeat, true) + ' · ' + seatDisplayName(ev.dealerSeat) + ' ' + t('dealerMark') + '</li>';
        if (ev.type === 'draw') return '<li>' + who + '↗</li>';
        if (ev.type === 'flower') return '<li>' + who + '✿ ' + shortTileLabel(T.tileType(ev.uid)) + '</li>';
        if (ev.type === 'discard') return '<li>' + who + shortTileLabel(T.tileType(ev.uid)) + '</li>';
        if (ev.type === 'chi') return '<li>' + who + t('chi') + ' ' + shortTileLabel(ev.tileType) + '</li>';
        if (ev.type === 'pong') return '<li>' + who + t('pong') + ' ' + shortTileLabel(ev.tileType) + '</li>';
        if (ev.type === 'ankan') {
          const reveal = state.phase === 'ended' && Number.isInteger(ev.tileType) && ev.tileType >= 0;
          return '<li>' + who + t('actAnkan') + (reveal ? ' ' + shortTileLabel(ev.tileType) : '') + '</li>';
        }
        if (ev.type === 'kong' || ev.type === 'kakan') return '<li>' + who + t('kong') + ' ' + shortTileLabel(ev.tileType) + '</li>';
        if (ev.type === 'zimo' || ev.type === 'ron') {
          const tile = Number.isInteger(ev.uid) ? '<b>' + shortTileLabel(T.tileType(ev.uid)) + '</b>' : '';
          const source = ev.type === 'ron' && Number.isInteger(ev.from) ? seatDisplayName(ev.from) + ' → ' : '';
          const action = t(ev.type === 'zimo' ? 'zimo' : 'hu');
          return '<li>' + source + tile + (tile ? ' · ' : '') + who + action + ' ' + t('fanTotal', { n: ev.fan }) + '</li>';
        }
        if (ev.type === 'draw_game') return '<li>' + t('drawGame') + '</li>';
        return '<li>' + ev.type + '</li>';
      }).join('');
      logEl.scrollTop = logEl.scrollHeight;
    }

    renderEvalPanel();
  }

  function riskLabel(level) {
    if (level === 'safe') return t('riskSafe');
    if (level === 'low') return t('riskLow');
    if (level === 'mid') return t('riskMid');
    return t('riskHigh');
  }

  function adviceLabel(adv) {
    if (adv === 'push') return t('advicePush');
    if (adv === 'fold') return t('adviceFold');
    if (adv === 'buildFan') return t('adviceBuild');
    return t('adviceBal');
  }

  function renderEvalPanel() {
    const allowed = isEvalAllowedForSeat(viewingSeat);
    const active = evalEnabled && allowed;
    $('evalToggleBtn').setAttribute('aria-pressed', String(active));
    $('mEvalBtn').setAttribute('aria-pressed', String(active));
    const pill = $('evalStatusTag');
    pill.classList.toggle('on', active);
    pill.setAttribute('aria-pressed', String(active));
    pill.disabled = !allowed;
    pill.title = t('evalBtn');
    pill.textContent = !allowed ? t('evalLocked') : active ? t('evalOn') : t('evalOff');

    const body = $('evalBody');
    if (!active) {
      body.innerHTML = '<p class="eval-empty">' + t('evalPrompt') + '</p>';
      return;
    }
    const pub = AI.makePublicView(state, viewingSeat);
    const pl = state.players[viewingSeat];
    if (pl.hand.length % 3 !== 2) {
      const sh = AI.calculateShanten(C.countsFromUids(pl.hand), pl.melds.length);
      const vis = AI.getVisibleCounts(pub);
      const waits = sh === 0 ? C.getWaitsForCounts(C.countsFromUids(pl.hand), pl.melds.length) : [];
      body.innerHTML = '<div class="eval-summary"><span>' +
        (sh <= 0 ? t('shantenTenpai') : t('shantenN', { n: sh })) + '</span>' +
        '<span>' + (waits.length ? waits.map(w => `${shortTileLabel(w)}(${Math.max(0, 4 - vis[w])})`).join(' ') : '') + '</span></div>';
      return;
    }

    const ev = AI.evaluateHand(pub, prefs.aiLevel);
    const shStr = ev.shanten <= -1 ? t('shantenWin') : ev.shanten === 0 ? t('shantenTenpai') : t('shantenN', { n: ev.shanten });
    const rows = ev.candidates.slice(0, 8).map((c, idx) => {
      const cSh = c.shanten <= -1 ? t('shantenWin') : c.shanten === 0 ? t('shantenTenpai') : String(c.shanten);
      return '<tr class="' + (idx === 0 ? 'top-pick' : '') + '">' +
        '<td><button type="button" class="eval-pick-btn" data-eval-uid="' + c.sampleUid + '">' + shortTileLabel(c.tileType) + '</button></td>' +
        '<td>' + cSh + '</td>' +
        '<td>' + c.ukeireCount + '</td>' +
        '<td>~' + c.projectedFan + '</td>' +
        '<td><span class="risk-pill ' + c.riskLevel + '">' + riskLabel(c.riskLevel) + '</span></td>' +
        '<td>' + adviceLabel(c.advice) + '</td></tr>';
    }).join('');

    body.innerHTML =
      '<div class="eval-summary"><span>' + shStr + '</span><span>' + adviceLabel(ev.posture) + '</span></div>' +
      '<table class="eval-table"><thead><tr><th>' + t('colTile') + '</th><th>' + t('colShanten') + '</th><th>' +
      t('colUkeire') + '</th><th>' + t('colFan') + '</th><th>' + t('colRisk') + '</th><th>' + t('colAdvice') + '</th></tr></thead><tbody>' +
      rows + '</tbody></table>';

    body.querySelectorAll('.eval-pick-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        selectedTileUid = Number(btn.dataset.evalUid);
        setMobileTab('table');
        renderTable();
      });
    });
  }

  // Use the recorded physical tile, including UID 0. A sorted hand cannot tell us what was drawn.
  function renderWinningPlays(res) {
    const box = $('winningPlays');
    box.replaceChildren();
    const bySeat = new Map();
    const plays = new Map();
    for (const w of res.winners || []) {
      const uid = w.winUid;
      if (!Number.isInteger(uid) || uid < 0 || uid >= 144) continue;
      const self = res.type === 'zimo';
      const from = self ? null : res.discarderSeat;
      if (!self && !state.players[from]) continue;
      bySeat.set(w.seat, uid);
      // One physical discard may be claimed by several players.
      if (!plays.has(uid)) plays.set(uid, { from, winners: [] });
      plays.get(uid).winners.push(w);
    }
    box.hidden = plays.size === 0;
    for (const [uid, { from, winners }] of plays) {
      const self = from === null;
      const robbed = !self && (state.log?.some(e => e.uid === uid && e.seat === from && e.type === 'kakan') ||
        winners.some(w => w.items.some(item => item.key === 'qianggang')));
      const row = document.createElement('div');
      row.className = 'winning-play' + (self ? ' self-draw' : '');
      row.dataset.uid = uid;
      const add = (parent, tag, cls, text) => {
        const el = document.createElement(tag);
        el.className = cls;
        if (text != null) el.textContent = text;
        parent.append(el);
        return el;
      };
      const arrow = () => add(row, 'span', 'win-arrow', document.documentElement.dir === 'rtl' ? '←' : '→').setAttribute('aria-hidden', 'true');
      let action = self ? t('zimo') : t('hu');
      if (robbed) action = t('fan_qianggang');
      const flower = winners[0].items.find(it => ['sevenFlowers', 'eightFlowers'].includes(it.key));
      if (flower) action = t('fan_' + flower.key);
      if (!self) {
        const source = add(row, 'div', 'win-source');
        add(source, 'span', 'win-role', robbed ? t('kong') : t('winDiscarder'));
        add(source, 'strong', 'win-seat', seatDisplayName(from));
        arrow();
      }
      const tile = add(row, 'div', 'win-face');
      add(tile, 'span', 'win-picture').innerHTML = T.renderTileSvg(uid, { showIndex: prefs.showIndex });
      add(tile, 'b', 'win-name', shortTileLabel(T.tileType(uid)));
      if (!self) arrow();
      const target = add(row, 'div', 'win-target');
      add(target, 'span', 'win-role', action);
      for (const w of winners) add(target, 'strong', 'win-seat', seatDisplayName(w.seat));
      box.append(row);
    }
    return bySeat;
  }

  function showdownTiles(pl, uid) {
    const show = u => T.renderTileSvg(u, { showIndex: prefs.showIndex });
    const rest = [...pl.flowers, ...pl.hand].filter(u => u !== uid);
    const tiles = rest.map(u => '<span class="mj-tile-sm">' + show(u) + '</span>').join('');
    return uid == null ? tiles : tiles + '<span class="mj-tile-sm winning-tile">' + show(uid) + '</span>';
  }

  let lastShownResult = null;
  function renderRoundResult() {
    const ov = $('roundResult');
    if (!state || state.phase !== 'ended' || !state.result || resultDismissed) {
      ov.hidden = true;
      return;
    }
    ov.hidden = false;
    const res = state.result;
    const wins = renderWinningPlays(res);
    if (lastShownResult !== res) {
      ov.querySelector('.result-card').scrollTop = 0;
      lastShownResult = res;
    }
    if (res.type === 'draw') {
      $('resultHeadline').textContent = t('drawGame');
      $('resultSub').textContent = res.nextStreak > 0 ? t('streakMark', { n: res.nextStreak }) : '';
      $('resultBreakdown').innerHTML = '';
    } else if (res.winners.length === 1) {
      const w = res.winners[0];
      $('resultHeadline').textContent = res.type === 'zimo'
        ? t('winnerZimo', { name: seatDisplayName(w.seat), fan: w.fan })
        : t('winnerRon', { name: seatDisplayName(w.seat), from: seatDisplayName(res.discarderSeat), fan: w.fan });
      const parts = [t('fanTotal', { n: w.fan })];
      if (w.capped) parts.push(t('cappedLabel', { max: state.rules.maxFan, raw: w.rawFan }));
      if (w.baoSeat != null) parts.push(t('baoLabel', { name: seatDisplayName(w.baoSeat) }));
      $('resultSub').textContent = parts.join(' · ');
      $('resultBreakdown').innerHTML = renderFanBox(w);
    } else {
      const tot = res.winners.reduce((s, w) => s + w.fan, 0);
      $('resultHeadline').textContent = t('multiWinner', { count: res.winners.length, fan: tot });
      $('resultSub').textContent = wins.size ? '' : seatDisplayName(res.discarderSeat);
      $('resultBreakdown').innerHTML = res.winners.map(renderFanBox).join('');
    }

    const rc = $('resultCrypto');
    if (currentRoundProof) {
      const check = MP.verifyProofBundle(currentRoundProof);
      rc.hidden = false;
      rc.textContent = check.ok ? t('cryptoVerified', { n: currentRoundProof.deckSize }) : t('cryptoFailed');
    } else {
      rc.hidden = true;
    }

    $('resultScores').innerHTML = [0, 1, 2, 3].map(s => {
      const d = res.deltas[s];
      const cls = d > 0 ? 'pos' : d < 0 ? 'neg' : '';
      return '<div class="res-sc-cell"><span>' + seatDisplayName(s) + '</span>' +
        '<span class="res-sc-delta ' + cls + '" dir="ltr">' + (d >= 0 ? '+' : '') + d + '</span></div>';
    }).join('');

    $('showdownHands').innerHTML = [0, 1, 2, 3].map(s => {
      const pl = state.players[s];
      const meldsHtml = pl.melds.map(renderMeldHtml).join('');
      const handHtml = showdownTiles(pl, wins.get(s));
      return '<div class="sd-row"><div class="sd-head">' + seatDisplayName(s) + '</div><div class="sd-tiles">' + meldsHtml + handHtml + '</div></div>';
    }).join('');
  }

  function renderFanBox(w) {
    const tags = w.items.map(it => '<span class="tai-tag">' + t('fan_' + it.key) + (it.fan > 0 ? ' +' + it.fan : '') + '</span>');
    if (w.baoSeat != null) tags.push('<span class="tai-tag bao">' + t('baoLabel', { name: seatDisplayName(w.baoSeat) }) + '</span>');
    return '<div class="tai-box"><strong>' + seatDisplayName(w.seat) + ' · ' + t('fanTotal', { n: w.fan }) +
      '</strong><div class="tai-tags">' + tags.join('') + '</div></div>';
  }

  function afterStateChange() {
    if (state.phase === 'ended' && state.result) {
      if (!state._scoreCommitted && !committedRoundKeys.has(currentRoundKey)) {
        state._scoreCommitted = true;
        committedRoundKeys.add(currentRoundKey);
        const bucket = playMode === 'solo' ? prefs.scoresSolo : prefs.scoresMulti;
        for (let s = 0; s < 4; s++) bucket[s] += state.result.deltas[s];
        savePrefs();
      }
    }

    if (playMode === 'local' && state.phase === 'playing') {
      const nextHuman = findNextLocalHumanActor();
      if (nextHuman !== null && nextHuman !== viewingSeat) {
        viewingSeat = nextHuman;
        selectedTileUid = null;
        showPassCurtain(viewingSeat);
      }
    }

    syncVisualCuesFromState();
    syncAllP2PPeers();
    renderAll();
    scheduleAiIfNeeded();
  }

  function findNextLocalHumanActor() {
    if (state.turnPhase === 'claim') {
      const waiting = Object.keys(state.pendingClaims).map(Number).filter(s => !state.claimDeclarations[s] && isHumanSeat(s));
      return waiting.length ? waiting[0] : null;
    }
    if (state.turnPhase === 'discard' && isHumanSeat(state.currentTurn)) return state.currentTurn;
    return null;
  }

  function scheduleAiIfNeeded() {
    if (state?.phase === 'opening' || (waitingForStart && activeTransport)) return;
    clearAiTimer();
    if (!state || state.phase !== 'playing') return;
    const epoch = controllerEpoch;
    const stateEpoch = state.controllerEpoch || 0;

    const pace = getPaceConfig();
    if (state.turnPhase === 'claim') {
      const aiWaiters = Object.keys(state.pendingClaims).map(Number)
        .filter(s => !state.claimDeclarations[s] && !isHumanSeat(s));
      if (aiWaiters.length > 0 && (playMode !== 'p2p' || activeTransport?.isHost)) {
        const delayMs = hasLocalHumanClaimPending() ? 220 : pace.claim;
        aiTimer = setTimeout(() => {
          if (epoch !== controllerEpoch || !state || state.phase !== 'playing' || (state.controllerEpoch || 0) !== stateEpoch) return;
          for (const s of aiWaiters) {
            if (isHumanSeat(s) || !state.pendingClaims[s] || state.claimDeclarations[s]) continue;
            const pub = AI.makePublicView(state, s);
            const chosen = AI.chooseClaim(pub, state.pendingClaims[s], seatLevels[s]);
            C.submitClaimDeclaration(state, s, chosen, { skipUndo: true, controllerEpoch: stateEpoch });
          }
          afterStateChange();
        }, delayMs);
      }
      return;
    }

    if (state.turnPhase === 'discard' && !isHumanSeat(state.currentTurn)) {
      if (playMode === 'p2p' && activeTransport && !activeTransport.isHost) return;
      const delayMs = lastActionWasMeld ? pace.afterMeld : pace.discard;
      aiTimer = setTimeout(() => {
        if (epoch !== controllerEpoch || !state || state.phase !== 'playing' || state.turnPhase !== 'discard' || (state.controllerEpoch || 0) !== stateEpoch) return;
        const s = state.currentTurn;
        if (isHumanSeat(s)) return;
        const pub = AI.makePublicView(state, s);
        const selfActs = C.getSelfActions(state, s);
        const choice = AI.chooseSelfAction(pub, selfActs, seatLevels[s]);
        if (choice && (choice.type === 'zimo' || choice.type === 'flowerWin')) {
          C.applySelfAction(state, s, choice, { skipUndo: true, controllerEpoch: stateEpoch });
        } else if (choice && (choice.type === 'ankan' || choice.type === 'kakan')) {
          C.applySelfAction(state, s, choice, { skipUndo: true, controllerEpoch: stateEpoch });
        } else {
          const uid = AI.pickDiscard(pub, seatLevels[s]);
          C.applyDiscard(state, s, uid, { skipUndo: true, controllerEpoch: stateEpoch });
        }
        afterStateChange();
      }, delayMs);
    }
  }

  // Full records include every meld and the wall. Keep imports available during play.
  function hasUnrevealedKong() {
    return state && state.phase !== 'ended' &&
      state.players.some(p => p.melds.some(m => m.kind === 'ankan'));
  }

  function renderAll() {
    if (state) { renderOpening(); renderThrow(); }
    renderTable();
    renderSidePanels();
  }

  function setMobileTab(tab) {
    activeTab = tab;
    const ws = $('workspace');
    if (ws) ws.dataset.tab = tab;
    document.querySelectorAll('.mobile-tabs .tab-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tabTarget === tab);
    });
    if (tab !== 'table') setSideTab(tab);
    renderSelfHand();
  }

  function setSideTab(tab) {
    activeSideTab = tab;
    const ps = $('paneSide');
    if (ps) ps.dataset.sideTab = tab;
    document.querySelectorAll('.side-tab-btn').forEach(btn => {
      const on = btn.dataset.sideTarget === tab;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', String(on));
    });
  }

  function handleUndo() {
    if (!state || !state.undoStack.length) { showToast(t('undoEmpty')); return; }
    if (playMode !== 'solo') {
      const dlg = $('undoReqDialog');
      $('undoReqDesc').textContent = t('undoRequestDesc', { name: seatDisplayName(viewingSeat) });
      pendingUndoResolver = () => {
        const prev = C.undoState(state);
        if (prev) { state = prev; if (state.phase !== 'ended') resultDismissed = false; selectedTileUid = null; showToast(t('undoAccepted')); renderAll(); }
      };
      dlg.showModal();
      return;
    }
    const prev = C.undoState(state);
    if (prev) { clearAiTimer(); state = prev; if (state.phase !== 'ended') resultDismissed = false; selectedTileUid = null; renderAll(); }
  }

  function handleRedo() {
    if (!state || !state.redoStack.length) { showToast(t('redoEmpty')); return; }
    const next = C.redoState(state);
    if (next) {
      clearAiTimer();
      state = next;
      selectedTileUid = null;
      renderAll();
      // Resume only at the live end of solo history. Earlier positions stay paused.
      if (playMode === 'solo' && !state.redoStack.length && !state.puzzleId) scheduleAiIfNeeded();
    }
  }

  function toggleEval() {
    if (!isEvalAllowedForSeat(viewingSeat)) { showToast(t('evalLocked')); return; }
    evalEnabled = !evalEnabled;
    if (evalEnabled) {
      setSideTab('eval');
      if (window.matchMedia('(max-width: 959px)').matches) setMobileTab('eval');
    }
    renderAll();
  }

  function buildShareUrl() {
    const base = location.protocol === 'file:'
      ? 'https://peterkuo.github.io/hongkong-mahjong/'
      : location.origin + location.pathname;
    const lang = getActiveLang();
    const params = ['rules=' + encodeURIComponent(C.encodeRules(state.rules))];
    if (state.puzzleId) params.push('puzzle=' + encodeURIComponent(state.puzzleId));
    if (p2pRoomCode && playMode === 'p2p') params.push('room=' + encodeURIComponent(p2pRoomCode));
    return `${base}?lang=${encodeURIComponent(lang)}#${params.join('&')}`;
  }

  function buildResultSummaryText() {
    if (!state || state.phase !== 'ended' || !state.result || state.result.type === 'draw') return '';
    const res = state.result;
    const roundLbl = windHand(state.roundWind, state.dealerSeat);
    const wLines = (res.winners || []).map(w => {
      const fanNames = (w.items || []).map(it => t('fan_' + it.key)).join(' + ');
      const delta = res.deltas[w.seat] || 0;
      const deltaStr = (delta >= 0 ? '+' : '') + delta;
      const winKind = res.type === 'zimo' ? t('zimo') : t('hu');
      return `${seatDisplayName(w.seat)} ${winKind} · ${t('fanTotal', { n: w.fan })} (${fanNames}) ${deltaStr}`;
    });
    return `${t('appTitle')}｜${roundLbl}｜${wLines.join(' / ')}`;
  }

  function openShareDialog() {
    const url = buildShareUrl();
    $('shareUrlInput').value = url;
    $('shareDesc').textContent = t('shareDesc');
    const summary = buildResultSummaryText();
    const sBox = $('shareSummaryBox'), sTxt = $('shareSummaryText'), sBtn = $('shareCopySummaryBtn');
    if (sBox && sTxt && sBtn) {
      if (summary) {
        sTxt.textContent = summary;
        sBox.hidden = false;
        sBtn.hidden = false;
      } else {
        sBox.hidden = true;
        sBtn.hidden = true;
      }
    }
    const qrBox = $('shareQrBox');
    try {
      qrBox.innerHTML = QrEncode(url, 'L').toSvg({ pixelSize: 180, margin: 2 });
    } catch {
      qrBox.textContent = url;
    }
    const nat = $('shareNativeBtn');
    if (nat) nat.hidden = typeof navigator.share !== 'function';
    $('shareDialog').showModal();
  }

  function openPuzzleDialog() {
    const list = $('puzzleList');
    list.innerHTML = C.PUZZLES.map(pz =>
      '<div class="puzzle-item"><div class="puzzle-meta"><h4>' + t(pz.titleKey) + '</h4><p>' + t(pz.descKey) + '</p></div>' +
      '<button type="button" class="act-btn primary" data-pz-id="' + pz.id + '">' + t('applyStart') + '</button></div>'
    ).join('');
    list.querySelectorAll('[data-pz-id]').forEach(btn => {
      btn.addEventListener('click', () => {
        loadPuzzle(btn.dataset.pzId);
        $('puzzleDialog').close();
      });
    });
    $('puzzleDialog').showModal();
  }

  function loadPuzzle(puzzleId) {
    cleanup({ closeTransport: true, resetP2PState: true });
    playMode = 'solo';
    seatTypes = ['human', 'ai', 'ai', 'ai'];
    state = C.createPuzzleState(puzzleId, prefs.rules);
    viewingSeat = 0;
    selectedTileUid = null;
    hintedTileUid = null;
    resultDismissed = false;
    puzzleSolvedCurrent = false;
    currentRoundKey = newRoundKey();
    renderModeBadge();
    renderAll();
  }

  function syncModeDialogFromState() {
    const r = state ? state.rules : prefs.rules;
    $('rMinFan').value = String(r.minFan);
    $('rMaxFan').value = String(r.maxFan);
    $('rPayMode').value = r.payMode;
    updatePointPreview();
    fillPoints(r);
    $('rWinds').value = String(r.winds);
    $('rIronWall').value = String(r.ironWall);
    $('rWithFlowers').checked = r.withFlowers;
    $('rFlowerMinFan').checked = r.flowerCountsForMinFan;
    $('rFlowerWin').checked = r.flowerWin;
    $('rFlowerWin').disabled = !r.withFlowers;
    $('rAllowBaoZimo').checked = r.allowBaoZimo;
    $('rMultiRon').checked = r.multiRon;
    $('rStreakOnDraw').checked = r.streakOnDraw;
    $('rAllowRenhu').checked = r.allowRenhu;
    $('assistPolicySelect').value = assistPolicy;

    document.querySelectorAll('#modeSegRow .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === playMode));
    const preset = C.detectPreset(r);
    document.querySelectorAll('#presetSegRow .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.preset === preset));
    $('p2pLobbyBox').hidden = playMode !== 'p2p';
    renderSeatConfigBox(playMode);
  }

  function renderSeatConfigBox(modeArg) {
    const mode = modeArg || playMode;
    const box = $('seatConfigBox');
    if (mode === 'p2p') {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    box.hidden = false;
    if (mode === 'solo') {
      box.innerHTML = [0, 1, 2, 3].map(s => {
        const sw = state ? (s - state.dealerSeat + 4) % 4 : s;
        const compass = seatWindName(sw);
        if (s === 0) {
          return '<div class="seat-cfg-row"><span>' + t('seatLabel', { n: 1 }) + '</span>' +
            '<span class="seat-cfg-fixed">' + t('seatYou', { seat: compass }) + ' (' + t('human') + ')</span></div>';
        }
        return '<div class="seat-cfg-row"><span>' + compass + ' (' + t('ai') + ')</span>' +
          '<select class="ctrl-select" data-seat-lv="' + s + '">' +
          [1, 2, 3, 4, 5, 6].map(lv => '<option value="' + lv + '"' + (seatLevels[s] === lv ? ' selected' : '') + '>Lv.' + lv + '</option>').join('') +
          '</select></div>';
      }).join('');
      return;
    }
    box.innerHTML = [0, 1, 2, 3].map(s => {
      const sw = state ? (s - state.dealerSeat + 4) % 4 : s;
      const compass = seatWindName(sw);
      return '<div class="seat-cfg-row"><span>' + compass + '</span>' +
      '<select class="ctrl-select" data-seat-type="' + s + '">' +
      '<option value="human"' + (seatTypes[s] === 'human' ? ' selected' : '') + '>' + t('human') + '</option>' +
      '<option value="ai"' + (seatTypes[s] === 'ai' ? ' selected' : '') + '>' + t('ai') + '</option></select>' +
      '<select class="ctrl-select" data-seat-lv="' + s + '">' +
      [1, 2, 3, 4, 5, 6].map(lv => '<option value="' + lv + '"' + (seatLevels[s] === lv ? ' selected' : '') + '>Lv.' + lv + '</option>').join('') +
      '</select></div>';
    }).join('');
  }

  function readRulesFromDialog() {
    return C.normalizeRules({
      withFlowers: $('rWithFlowers').checked,
      minFan: Number($('rMinFan').value),
      maxFan: Number($('rMaxFan').value),
      payMode: $('rPayMode').value,
      basePts: pointDraft().basePts,
      winds: Number($('rWinds').value),
      ironWall: Number($('rIronWall').value),
      flowerCountsForMinFan: $('rFlowerMinFan').checked,
      flowerWin: $('rFlowerWin').checked,
      allowBaoZimo: $('rAllowBaoZimo').checked,
      multiRon: $('rMultiRon').checked,
      streakOnDraw: $('rStreakOnDraw').checked,
      allowRenhu: $('rAllowRenhu').checked
    });
  }

  function syncAllP2PPeers() {
    if (playMode !== 'p2p' || !activeTransport || !activeTransport.isHost || !state) return;
    const sSeq = ++hostSyncSeq;
    for (const [peerId, info] of p2pPeers) {
      const targetSeat = info.role === 'spectator' ? -1 : info.seat;
      activeTransport.sendTo(peerId, {
        type: 'sync_state',
        waitingForStart,
        syncSeq: sSeq,
        state: makeSanitizedSnapshotForSeat(state, targetSeat),
        assignedSeat: info.seat,
        role: info.role,
        seatTypes: seatTypes.slice()
      });
    }
  }

  function resyncPeer(peerId) {
    if (playMode !== 'p2p' || !activeTransport || !activeTransport.isHost || !state) return;
    const info = p2pPeers.get(peerId);
    if (!info) return;
    const targetSeat = info.role === 'spectator' ? -1 : info.seat;
    activeTransport.sendTo(peerId, {
      type: 'sync_state',
      waitingForStart,
      syncSeq: ++hostSyncSeq,
      state: makeSanitizedSnapshotForSeat(state, targetSeat),
      assignedSeat: info.seat,
      role: info.role,
      seatTypes: seatTypes.slice()
    });
  }

  function startP2P(opts) {
    if (opts.isHost && !$('modeDialog').open) syncModeDialogFromState();
    if (opts.isHost && !updatePointPreview(true)) return;
    announcedPoints = '';
    if (!P2P) { showToast(t('onlineOnly')); return; }
    cleanup({ closeTransport: true, resetP2PState: true });
    stopThrow();
    playMode = 'p2p';
    p2pRole = opts.role || 'player';
    p2pRoomCode = P2P.normalizeRoomCode(opts.roomCode) || P2P.genRoomCode();
    p2pSeat = opts.isHost ? 0 : (opts.role === 'spectator' ? 0 : -1);
    p2pConnectedPeers = 0;
    if (opts.isHost) seatTypes = ['human', 'ai', 'ai', 'ai'];

    const transport = new P2P.PeerTransport({
      mode: opts.mode || $('p2pTransportSelect').value || 'webrtc',
      roomCode: p2pRoomCode,
      isHost: Boolean(opts.isHost),
      role: p2pRole,
      onStatus: (status, info) => {
        const box = $('p2pRoomInfo');
        box.hidden = false;
        $('p2pLeaveRow').hidden = false;
        box.textContent = t('roomStatus', { code: p2pRoomCode, role: p2pRole, count: p2pConnectedPeers }) +
          ' · ' + status + (info ? ' (' + info + ')' : '') + ' — ' + t('p2pReadyHint');
      },
      onPeerJoin: (peerId, role, hello = {}) => {
        p2pConnectedPeers++;
        if (transport.isHost && state) {
          let assignedSeat = -1;
          let assignedRole = role === 'spectator' ? 'spectator' : 'player';
          if (assignedRole === 'player') {
            const occupied = new Set([...p2pPeers.values()].filter(p => p.role === 'player' && p.seat >= 1).map(p => p.seat));
            assignedSeat = availableSeat(occupied, hello.reconnectToken);
            if (assignedSeat < 1) assignedRole = 'spectator';
            else {
              seatTypes[assignedSeat] = 'human';
              clearAiTimer();
              controllerEpoch++;
              state.controllerEpoch = (state.controllerEpoch || 0) + 1;
            }
          }
          p2pPeers.set(peerId, { seat: assignedSeat, role: assignedRole });
          syncAllP2PPeers();
          renderAll();
        }
        const box = $('p2pRoomInfo');
        box.hidden = false;
        box.textContent = t('roomStatus', { code: p2pRoomCode, role: p2pRole, count: p2pConnectedPeers });
      },
      onPeerLeave: (peerId) => {
        p2pConnectedPeers = Math.max(0, p2pConnectedPeers - 1);
        if (transport.isHost && peerId && p2pPeers.has(peerId)) {
          const info = p2pPeers.get(peerId);
          p2pPeers.delete(peerId);
          if (info && info.role === 'player' && info.seat >= 1) {
            seatTypes[info.seat] = 'ai';
            clearAiTimer();
            controllerEpoch++;
            if (state) state.controllerEpoch = (state.controllerEpoch || 0) + 1;
            syncAllP2PPeers();
            renderAll();
            scheduleAiIfNeeded();
          }
        }
        const box = $('p2pRoomInfo');
        box.textContent = t('roomStatus', { code: p2pRoomCode, role: p2pRole, count: p2pConnectedPeers });
      },
      onMessage: (msg, fromPeer) => handleP2PMessage(msg, fromPeer)
    });
    prepareSeats(Boolean(opts.isHost));
    activeTransport = transport;
    transport.start();
    lockTablePoints(true);
    if (opts.isHost) startNewHand({ rules: readRulesFromDialog(), useCrypto: true });
    renderModeBadge();
    renderAll();
  }

  function makeSanitizedSnapshotForSeat(st, targetSeat) {
    const snapshot = C.sanitizeStateForPlayer(st, targetSeat);
    if (st.phase === 'opening' && thrownDice()) snapshot.throwElapsed = performance.now() - throwStart;
    return snapshot;
  }

  function makeSanitizedSnapshotForSpectator(st) {
    return C.sanitizeStateForPlayer(st, -1);
  }

  function handleP2PMessage(msg, fromPeer) {
    if (waitingForStart && activeTransport?.isHost) return;
    if (!msg || !msg.type) return;
    if (msg.type === 'roll_dice') {
      const peer = p2pPeers.get(fromPeer);
      if (activeTransport?.isHost && state?.phase === 'opening' &&
          peer?.role === 'player' && peer.seat === rollerSeat() && isHumanSeat(peer.seat) &&
          msg.throwId === state.throwId) beginThrow();
      return;
    }
    if (state?.phase === 'opening' && msg.type !== 'sync_state') return;
    if (msg.type === 'sync_state' && msg.state) {
      if (activeTransport?.isHost) return;
      if (activeTransport && activeTransport.isHost) return;
      if (activeTransport && fromPeer && fromPeer !== activeTransport.hostPeerId) return;
      if (typeof msg.syncSeq === 'number' && (!Number.isFinite(msg.syncSeq) || msg.syncSeq <= lastSyncSeq)) return;
      if (typeof msg.syncSeq === 'number') lastSyncSeq = msg.syncSeq;
      p2pActionPending = false;
      const wasWaiting = waitingForStart;
      waitingForStart = Boolean(msg.waitingForStart);
      state = msg.state;
      if (wasWaiting && !waitingForStart) { $('pointNotice').close(); $('modeDialog').close(); }
      if (Array.isArray(msg.seatTypes) && msg.seatTypes.length === 4) seatTypes = msg.seatTypes.slice();
      if (msg.role === 'spectator' || msg.assignedSeat === -1) {
        p2pRole = 'spectator';
        p2pSeat = 0;
      } else if (typeof msg.assignedSeat === 'number' && msg.assignedSeat >= 0) {
        p2pRole = 'player';
        p2pSeat = msg.assignedSeat;
      }
      viewingSeat = p2pSeat;
      syncVisualCuesFromState();
      renderModeBadge();
      showRoomPoints(state.rules);
      if (state.phase === 'opening' && !waitingForStart) setMobileTab('table');
      renderAll();
      return;
    }
    if (activeTransport && !activeTransport.isHost) return;
    if (msg.type === 'action_discard' && state && msg.seat != null && msg.uid != null) {
      if (activeTransport && activeTransport.isHost && fromPeer) {
        const info = p2pPeers.get(fromPeer);
        if (!info || info.role !== 'player' || info.seat !== msg.seat) return;
      }
      try {
        C.applyDiscard(state, msg.seat, msg.uid, { skipUndo: true, reqId: msg.reqId || msg.msgId });
        afterStateChange();
      } catch {
        if (fromPeer) resyncPeer(fromPeer);
      }
      return;
    }
    if (msg.type === 'action_claim' && state && msg.seat != null) {
      if (activeTransport && activeTransport.isHost && fromPeer) {
        const info = p2pPeers.get(fromPeer);
        if (!info || info.role !== 'player' || info.seat !== msg.seat) return;
      }
      try {
        C.submitClaimDeclaration(state, msg.seat, msg.action, { skipUndo: true, reqId: msg.reqId || msg.msgId });
        afterStateChange();
      } catch {
        if (fromPeer) resyncPeer(fromPeer);
      }
      return;
    }
    if (msg.type === 'action_self' && state && msg.seat != null && msg.action) {
      if (activeTransport && activeTransport.isHost && fromPeer) {
        const info = p2pPeers.get(fromPeer);
        if (!info || info.role !== 'player' || info.seat !== msg.seat) return;
      }
      try {
        C.applySelfAction(state, msg.seat, msg.action, { skipUndo: true, reqId: msg.reqId || msg.msgId });
        afterStateChange();
      } catch {
        if (fromPeer) resyncPeer(fromPeer);
      }
    }
  }

  // Draft points are isolated from the hand until a new game or room starts.
  const pointFields = ["basePts"];
  let announcedPoints = '';
  function pointDraft() {
    const values = {};
    for (const key of pointFields) values[key] = $('points-' + key).valueAsNumber;
    return values;
  }

  function pointExample(values) {
    const rules = { basePts: values.basePts, payMode: values.payMode ?? $('rPayMode').value };
    const pay = isZimo => C.computePointDeltas([{ seat: 0, fan: 3, isZimo }], 1, rules);
    const ron = pay(false);
    return t('fanTotal', { n: 3 }) + ' · ' + t('pointRon') + ' ' + -ron[1] + ' / ' + -ron[2] + ' / ' + -ron[3] +
      '\n' + t('pointDraw') + ' · ' + t('pointEach') + ' ' + -pay(true)[1];
  }

  function updatePointPreview(report = false) {
    const values = pointDraft();
    const first = pointFields.find(key => !C.validTablePoint(key, values[key]));
    for (const key of pointFields) {
      const input = $('points-' + key);
      input.setAttribute('aria-invalid', String(!C.validTablePoint(key, values[key])));
    }
    $('pointPicks').querySelectorAll('button').forEach(btn => {
      btn.setAttribute('aria-pressed', String(btn.dataset.values === pointFields.map(k => values[k]).join('/')));
    });
    if (first) {
      const input = $('points-' + first);
      $('pointPreview').textContent = input.labels[0].querySelector('span').textContent + ' · ' +
        t('pointInteger') + ' (' + input.min + '–' + input.max + (input.step > 1 ? ', ×' + input.step : '') + ')';
      if (report) {
        input.scrollIntoView({block: 'center'});
        input.focus({preventScroll: true});
        input.reportValidity();
      }
      return false;
    }
    $('pointPreview').textContent = t('pointExample') + ' · ' + pointExample(values);
    return true;
  }

  function fillPoints(rules) {
    for (const key of pointFields) $('points-' + key).value = rules[key];
    updatePointPreview();
  }

  let waitingForStart = false;
  let guestSeats = [];
  const returningSeats = new Map();

  function drawIndex(n) {
    const value = new Uint32Array(1);
    do { crypto.getRandomValues(value); } while (value[0] >= Math.floor(4294967296 / n) * n);
    return value[0] % n;
  }

  // The host alone cuts the wall. The public animation contains no concealed tiles.
  let autoRollTimer = null, throwTimer = null, throwKey = '', throwSkipped = false;
  let throwStart = 0;
  const isTableHost = () => playMode !== 'p2p' || activeTransport?.isHost;
  const rollerSeat = () => state.dealerSeat;
  const rollDuration = () => 4250;

  function stopThrow() {
    clearTimeout(autoRollTimer);
    clearTimeout(throwTimer);
    autoRollTimer = throwTimer = null;
    throwKey = '';
    throwSkipped = false;
    $('throwStage').hidden = true;
  }

  function beginThrow() {
    if (!isTableHost() || waitingForStart || state.phase !== 'opening' || state.opening) return;
    const dice = rollDice();
    state.opening = C.wallOpening(dice, state.wall.length, state.dealerSeat);
    throwStart = performance.now();
    syncAllP2PPeers();
    renderAll();
  }

  function finishThrow() {
    if (!isTableHost() || state.phase !== 'opening') return;
    stopThrow();
    const table = state;
    if (!table.opening) return;
    state = C.createNewHand({ ...table, dice: table.opening.dice });
    state.controllerEpoch = table.controllerEpoch;
    if (playMode === 'local') {

      if (isHumanSeat(viewingSeat)) showPassCurtain(viewingSeat);
    }
    afterStateChange();
  }

  function makeDice(values) {
    const pips = ['', '5', '19', '159', '1379', '13579', '134679'];
    return values.map(front => {
      const top = [0,2,3,1,1,3,2][front];
      const right = [0,3,1,2,5,6,4][front];
      const faces = [front, 7 - front, top, 7 - top, right, 7 - right];
      return '<div class="toss"><div class="cube">' + faces.map(n =>
        '<span class="die-face d' + n + '">' + Array.from(pips[n], k =>
          '<i style="grid-area:' + (1 + Math.floor((k - 1) / 3)) + '/' + (1 + (k - 1) % 3) + '"></i>').join('') +
        '</span>').join('') + '</div></div>';
    }).join('');
  }

  function throwSummary() {
    if (playMode === 'p2p' && p2pRole === 'spectator') return '';
    const w = (viewingSeat - state.dealerSeat + 4) % 4;
    return t('ownWindLabel') + ' ' + windLabel(w) + (state.rules.withFlowers ?
      ' · ' + t('ownFlowerLabel') + ' ' + shortTileLabel(34+w) + ' ' + shortTileLabel(38+w) : '');
  }

  function thrownDice() {
    return state.opening?.dice;
  }

  function paintThrow(ms) {
    const o = state.opening, dice = thrownDice();
    const roller = rollerSeat();
    const total = dice ? dice.reduce((sum, n) => sum+n, 0) : 0;
    const countEnd = 2150;
    const counting = dice && ms >= 1000 && ms < countEnd;
    const reveal = o && ms >= countEnd;
    const packet = reveal ? Math.max(0, Math.min(17, Math.floor((ms - rollDuration() + 1190) / 65) + 1)) : 0;
    const step = counting ? Math.min(total, 1 + Math.floor((ms - 1000) * total / (countEnd - 1000))) : 1;
    const active = reveal ? (packet ? (state.dealerSeat + packet - 1) % 4 : o.side)
      : (roller + step - 1) % 4;
    for (let rel = 0; rel < 4; rel++) {
      const seat = (viewingSeat + rel) % 4;
      const chip = $('throwSeat' + rel);
      chip.classList.toggle('lit', seat === active);
      chip.classList.toggle('east', Boolean(reveal && seat === o.side));
      const offset = (seat - state.dealerSeat + 4) % 4;
      const taken = Math.min(12, 4 * Math.floor((packet + 3 - offset) / 4))
        + Number(packet > 12 + offset) + Number(packet === 17 && !offset);
      const name = (seat === state.dealerSeat ? t('dealerMark') + ' · ' : '') +
        seatDisplayName(seat) + (taken ? ' ×' + taken : '');
      if (chip.textContent !== name) chip.textContent = name;
      const rack = $('throwRack' + rel);
      if (rack.childElementCount !== taken) rack.innerHTML = '<i></i>'.repeat(taken);
    }
    const button = $('throwButton');
    button.hidden = !dice ? !isLocalControlSeat(roller) : throwSkipped || ms >= rollDuration();
    button.textContent = t(dice ? 'skipRoll' : 'rollDice');
    $('throwTotal').textContent = dice && ms >= 1000 ?
      dice.join(' + ') + ' = ' + total
      : t('pointDealer') + ' · ' + seatDisplayName(state.dealerSeat);
    $('throwStatus').textContent = packet ? t('dealTiles') : reveal
      ? t('wallBreak').split('·')[0].trim() + ' · ' + openSeatName(o.side) + ' − ' + o.skip
      : counting ? step + ' / ' + total
      : seatDisplayName(roller) + ' · ' + (isHumanSeat(roller) ? t('human') : t('ai'));
    const summary = reveal ? throwSummary() : !dice && button.hidden ? t('rollDice') + ' …' : '';
    if ($('throwSummary').textContent !== summary) $('throwSummary').textContent = summary;
    $('throwStage').classList.toggle('settled', throwSkipped);
  }

  function renderThrow() {
    if (state.phase !== 'opening' || waitingForStart || (!isTableHost() && !announcedPoints)) {
      if (throwKey) stopThrow();
      return;
    }
    const dice = thrownDice();
    const key = state.throwId + (dice ? '-roll' : '-ready');
    if (key !== throwKey) {
      stopThrow();
      throwKey = key;
      $('throwStage').hidden = false;
      $('throwDice').classList.toggle('rolling', Boolean(dice));
      $('throwDice').innerHTML = makeDice(dice || [1, 4, 6]);
      if (dice && !isTableHost()) {
        const elapsed = Math.min(rollDuration(), Math.max(0, state.throwElapsed || 0));
        throwStart = performance.now() - elapsed;
        for (const animation of $('throwDice').getAnimations({ subtree: true })) animation.currentTime = elapsed;
      }
    }
    clearTimeout(autoRollTimer);
    clearTimeout(throwTimer);
    if (!dice) {
      paintThrow(0);
      if (isTableHost() && !isHumanSeat(rollerSeat())) autoRollTimer = setTimeout(beginThrow, 350);
      return;
    }
    function tick() {
      if (key !== throwKey) return;
      const ms = performance.now() - throwStart;
      if (ms >= rollDuration() && isTableHost()) { finishThrow(); return; }
      if (!throwSkipped) paintThrow(ms);
      if (ms < rollDuration()) throwTimer = setTimeout(tick, 30);
    }
    tick();
  }

  function handleThrowClick() {
    if (state.phase !== 'opening' || waitingForStart) return;
    if (thrownDice()) {
      if (isTableHost() && !p2pPeers.size) finishThrow();
      else { throwSkipped = true; paintThrow(rollDuration()); }
    } else if (isLocalControlSeat(rollerSeat())) {
      if (isTableHost()) beginThrow();
      else activeTransport.sendTo(activeTransport.hostPeerId, { type: 'roll_dice', throwId: state.throwId });
    }
  }

  function rollDice() {
    return Array.from({ length: 3 }, () => drawIndex(6) + 1);
  }

  function prepareSeats(host) {
    returningSeats.clear();
    guestSeats = [1, 2, 3];
    for (let i = guestSeats.length - 1; i > 0; i--) {
      const j = drawIndex(i + 1);
      [guestSeats[i], guestSeats[j]] = [guestSeats[j], guestSeats[i]];
    }
    waitingForStart = host;
    $('roomBegin').hidden = !host;
  }

  function availableSeat(occupied, token) {
    const previous = token && returningSeats.get(token);
    const seat = previous && !occupied.has(previous) ? previous : guestSeats.find(n => !occupied.has(n));
    if (seat && token && returningSeats.size < 64) returningSeats.set(token, seat);
    return seat ?? -1;
  }

  function openSeatName(seat) {
    return windLabel((seat - state.dealerSeat + 4) % 4);
  }

  function openingText(compact = false) {
    const o = state?.opening;
    if (state?.phase === 'opening') return '';
    if (!o || !Array.isArray(o.dice)) return '';
    const total = o.dice.reduce((sum, n) => sum + n, 0);
    const first = openSeatName(o.firstSeat) + ' #' + o.firstStack;
    if (compact) {
      const value = total;
      if (getActiveLang() === 'zh-TW') return value + '點 · ' + openSeatName(o.firstSeat) + '第' + o.firstStack + '墩';
      if (getActiveLang() === 'zh-CN') return value + '点 · ' + openSeatName(o.firstSeat) + '第' + o.firstStack + '墩';
      return value + ' · ' + first;
    }
    return t('pointDealer') + ' · ' + seatDisplayName(state.dealerSeat) + '\n' +
      o.dice.join('+') + ' = ' + total + '\n' + t('wallBreak') + ' · ' + openSeatName(o.side) + ' − ' + o.skip +
      '\n' + t('firstStack') + ' · ' + first;
  }

  function renderWindGuide() {
    const guide = $('windGuide');
    guide.hidden = state.phase === 'opening';
    if (guide.hidden) return;
    const zh = getActiveLang().startsWith('zh');
    const spectator = playMode === 'p2p' && p2pRole === 'spectator';
    const side = state.opening?.side;
    const rel = Number.isInteger(side) ? (side - viewingSeat + 4) % 4 : null;
    const pos = t(spectator ? 'guidePositions' : 'guideSides').split('|')[rel];
    const round = state.roundWind % 4;
    const seat = spectator ? null : (viewingSeat - state.dealerSeat + 4) % 4;
    const title = windHand(round, state.dealerSeat, true);
    const wall = rel === null ? t('guideBreak') + (zh ? '未知' : ' —') : (zh ? pos : '') + t('guideBreak');
    guide.textContent = title.replace(/局$/, '');
    const unit = zh ? '番' : '';
    const points = 1;
    const winds = [[round, t('guideRound'), points]];
    if (seat === round) {
      winds[0] = [round, t('guideRound') + '＋' + t('guideSeat'), 2 * points];
    } else if (seat !== null) {
      winds.push([seat, t('guideSeat'), points]);
    }
    const breakInfo = zh || rel === null ? wall : wall + ' ' + pos;
    const detail = winds.map(([w, label, n]) => label + ' ' + windLabel(w) + ' +' + n + unit).join(' · ');
    guide.dataset.details = title + ' · ' + breakInfo + '\n' + t('windSet') + ' · ' + detail;
    if (state.rules.withFlowers && seat !== null) {
      guide.dataset.details += '\n' + t('fan_seatFlower') + ' · ' + shortTileLabel(34 + seat) + ' ' + shortTileLabel(38 + seat) + ' +1' + unit;
    }
    guide.setAttribute('aria-label', guide.dataset.details);
  }

  function renderOpening() {
    renderWindGuide();
    const el = $('openingInfo');
    const text = openingText(true);
    el.hidden = !text;
    el.textContent = text;
    el.title = openingText();
    el.setAttribute('aria-label', el.title || t('wallBreak'));
    $('roomBegin').hidden = !(waitingForStart && activeTransport?.isHost);
    $('roomWait').hidden = !(waitingForStart && activeTransport && !activeTransport.isHost);
  }

  function bindOpening() {
    $('throwButton').addEventListener('click', handleThrowClick);
    $('openingInfo').addEventListener('click', () => showPointDetails(state.rules));
    $('windGuide').addEventListener('click', () => showPointDetails(state.rules));
    $('roomBegin').addEventListener('click', () => {
      if (!activeTransport?.isHost || !waitingForStart) return;
      waitingForStart = false;
      $('modeDialog').close();
      syncAllP2PPeers();
      renderAll();
      scheduleAiIfNeeded();
    });
    for (const id of ['disconnectBtn', 'leaveToAiBtn']) {
      $(id)?.addEventListener('click', () => {
        prepareSeats(false);
        if (state?.phase !== 'opening') return;
        const pending = state;
        stopThrow();
        // A guest has no private wall. Start a fresh solo hand after the room closes.
        queueMicrotask(() => {
          if (state !== pending || playMode !== 'solo' || activeTransport) return;
          p2pSeat = viewingSeat = 0;
          p2pRole = 'player';
          seatTypes = ['human', 'ai', 'ai', 'ai'];
          startNewHand({ rules: prefs.rules });
        });
      });
    }
  }



  function bindTablePoints() {
    bindOpening();
    const riverObserver = new ResizeObserver(fitRivers);
    riverObserver.observe(document.querySelector('.center-arena'));
    riverObserver.observe(document.querySelector('.compass-hub'));
    $('ruleTag').addEventListener('click', () => { if (state) showPointDetails(state.rules); });
    const changed = () => {
      updatePointPreview();
      document.querySelectorAll('#presetSegRow .seg-btn').forEach(btn => btn.classList.remove('active'));
    };
    $('pointCard').addEventListener('input', changed);
    $('pointPicks').querySelectorAll('button').forEach(btn => {
      btn.addEventListener('click', () => {
        const fields = btn.dataset.values.split('/');
        pointFields.forEach((key, i) => { $('points-' + key).value = fields[i]; });
        changed();
      });
    });
    $('pointAccept').addEventListener('click', () => $('pointNotice').close());
    for (const id of ['disconnectBtn', 'leaveToAiBtn']) {
      $(id)?.addEventListener('click', () => {
        announcedPoints = '';
        lockTablePoints(false);
      });
    }
  }

  function lockTablePoints(locked) {
    $('pointCard').disabled = locked;
    $('createRoomBtn').disabled = locked;
    $('applyModeBtn').disabled = locked;
    document.querySelectorAll('#presetSegRow button').forEach(b => { b.disabled = locked; });
  }

  function pointGuide(rules) {
    return $('ruleTag').textContent;
  }

  function showPointDetails(rules) {
    const guide = $('windGuide');
    const summary = guide.hidden ? '' : guide.dataset.details + '\n\n';
    $('pointTerms').textContent = summary + (openingText() ? openingText() + '\n\n' : '') + pointFields.map(key => {
      const label = $('points-' + key).labels[0].querySelector('span').textContent;
      return label + ' ' + rules[key];
    }).join(' · ') + '\n' + t('pointExample') + ' · ' + pointExample(rules) + '\n\n' + pointGuide(rules);
    if (rules.flowerWin) $('pointTerms').textContent += '\n' + t('ruleFlowerWin');
    if (!$('pointNotice').open) $('pointNotice').showModal();
  }

  function showRoomPoints(rules) {
    const signature = C.encodeRules(rules);
    if (signature === announcedPoints) return;
    announcedPoints = signature;
    fillPoints(rules);
    lockTablePoints(true);
    showPointDetails(rules);
  }


  function wireEvents() {
    bindTablePoints();
    $('rPayMode').addEventListener('change', () => updatePointPreview());
    $('language').addEventListener('change', e => {
      prefs.lang = e.target.value;
      savePrefs();
      applyLanguage();
    });
    $('levelSelect').addEventListener('change', e => {
      const lv = Number(e.target.value);
      prefs.aiLevel = lv;
      seatLevels = [lv, lv, lv, lv];
      savePrefs();
      renderAll();
    });
    $('shareBtn').addEventListener('click', openShareDialog);
    $('resultShareBtn').addEventListener('click', openShareDialog);
    $('resultCloseBtn').addEventListener('click', () => {
      resultDismissed = true;
      $('roundResult').hidden = true;
      renderActionsAndClaims();
    });
    $('modeBadge').addEventListener('click', () => { syncModeDialogFromState(); $('modeDialog').showModal(); });
    $('help').addEventListener('click', () => $('helpDialog').showModal());

    $('tileIndexToggle').addEventListener('click', () => {
      prefs.showIndex = !prefs.showIndex;
      savePrefs();
      applyThemeAndIndex();
      renderAll();
    });

    $('rWithFlowers').addEventListener('change', () => {
      $('rFlowerWin').disabled = !$('rWithFlowers').checked;
    });
    for (const type of ['flowerWin', 'flowerPass']) {
      $(type + 'Btn').addEventListener('click', () => {
        if (!state?.flowerOffer || state.currentTurn !== viewingSeat ||
            !isLocalControlSeat(viewingSeat) || p2pActionPending) return;
        selectedTileUid = null;
        if (isP2PGuest()) {
          p2pActionPending = true;
          activeTransport.sendTo(activeTransport.hostPeerId, {
            type:'action_self', seat:viewingSeat, action:{ type },
            reqId:'flower:' + viewingSeat + ':' + state.seq + ':' + Date.now()
          });
          renderAll();
        } else {
          C.applySelfAction(state, viewingSeat, { type });
          afterStateChange();
        }
      });
    }
    $('zimoBtn').addEventListener('click', () => {
      if (!state || state.phase !== 'playing' || state.turnPhase !== 'discard' || state.currentTurn !== viewingSeat || !isLocalControlSeat(viewingSeat)) return;
      if (isP2PGuest()) {
        if (p2pActionPending) return;
        p2pActionPending = true;
        const reqId = `s:${viewingSeat}:${state.seq || 0}:zimo:${Date.now()}`;
        activeTransport.sendTo(activeTransport.hostPeerId, { type: 'action_self', seat: viewingSeat, action: { type: 'zimo' }, reqId });
        renderAll();
        return;
      }
      try {
        C.applySelfAction(state, viewingSeat, { type: 'zimo' });
        afterStateChange();
      } catch (err) {
        showToast(err.message);
      }
    });
    $('kongSelfBtn').addEventListener('click', () => {
      if (!state || state.phase !== 'playing' || state.turnPhase !== 'discard' || state.currentTurn !== viewingSeat || !isLocalControlSeat(viewingSeat)) return;
      const acts = C.getSelfActions(state, viewingSeat);
      const kong = acts.find(a => a.type === 'ankan' || a.type === 'kakan');
      if (!kong) return;
      if (isP2PGuest()) {
        if (p2pActionPending) return;
        p2pActionPending = true;
        const reqId = `s:${viewingSeat}:${state.seq || 0}:${kong.type}:${kong.tileType}:${Date.now()}`;
        activeTransport.sendTo(activeTransport.hostPeerId, { type: 'action_self', seat: viewingSeat, action: kong, reqId });
        selectedTileUid = null;
        renderAll();
        return;
      }
      try {
        C.applySelfAction(state, viewingSeat, kong);
        selectedTileUid = null;
        afterStateChange();
      } catch (err) {
        showToast(err.message);
      }
    });
    $('hintBtn').addEventListener('click', () => {
      if (!state || state.turnPhase !== 'discard' || state.currentTurn !== viewingSeat) return;
      const pub = AI.makePublicView(state, viewingSeat);
      const rec = AI.pickDiscard(pub, 6);
      if (rec != null) { hintedTileUid = rec; selectedTileUid = rec; renderTable(); }
      else showToast(t('noHint'));
    });
    $('puzzleHintBtn').addEventListener('click', () => {
      const pz = state && state.puzzleId ? C.PUZZLES.find(p => p.id === state.puzzleId) : null;
      if (pz) showToast(t('puzzleHintMsg', { tiles: pz.bestDiscards.join(' / ') }));
    });
    $('puzzleNextBtn').addEventListener('click', () => {
      const idx = state && state.puzzleId ? C.PUZZLES.findIndex(p => p.id === state.puzzleId) : -1;
      const next = C.PUZZLES[(idx + 1) % C.PUZZLES.length];
      if (next) loadPuzzle(next.id);
    });
    $('clearSelBtn').addEventListener('click', () => {
      selectedTileUid = null;
      hintedTileUid = null;
      renderTable();
    });

    function requestNewRound() {
      if (isP2PGuest()) return;
      if (state && state.phase === 'playing' && state.turnCount > 0 && !newRoundConfirmPending) {
        newRoundConfirmPending = true;
        const nb = $('newRoundBtn'), mnb = $('mNewBtn');
        if (nb) { nb.classList.add('confirm-danger'); nb.textContent = t('confirmNewShort'); }
        if (mnb) { mnb.classList.add('confirm-danger'); mnb.textContent = '?'; }
        showToast(t('confirmNewRoundToast'));
        clearTimeout(newRoundConfirmTimer);
        newRoundConfirmTimer = setTimeout(resetNewRoundConfirm, 2800);
        return;
      }
      resetNewRoundConfirm();
      startNewHand({ rules: prefs.rules, useCrypto: playMode === 'p2p' });
    }

    function startNextHandFromResult() {
      if (isP2PGuest()) return;
      const r = state.result || {};
      startNewHand({
        rules: prefs.rules,
        dealerSeat: r.nextDealerSeat != null ? r.nextDealerSeat : 0,
        streak: r.nextStreak || 0,
        roundWind: r.nextRoundWind || 0,
        handNumber: r.nextHandNumber || 1,
        keepScores: true,
        useCrypto: playMode === 'p2p'
      });
    }

    $('undoBtn').addEventListener('click', handleUndo);
    $('redoBtn').addEventListener('click', handleRedo);
    $('mUndoBtn').addEventListener('click', handleUndo);
    $('mRedoBtn').addEventListener('click', handleRedo);
    $('evalToggleBtn').addEventListener('click', toggleEval);
    $('evalStatusTag').addEventListener('click', toggleEval);
    $('mEvalBtn').addEventListener('click', toggleEval);
    $('newRoundBtn').addEventListener('click', requestNewRound);
    $('mNewBtn').addEventListener('click', requestNewRound);
    $('resultNextBtn').addEventListener('click', startNextHandFromResult);
    $('nextHandInlineBtn').addEventListener('click', startNextHandFromResult);
    $('reopenResultBtn').addEventListener('click', () => {
      resultDismissed = false;
      renderRoundResult();
      renderActionsAndClaims();
    });
    $('resultReplayBtn').addEventListener('click', () => {
      resultDismissed = true;
      $('roundResult').hidden = true;
      renderActionsAndClaims();
      setSideTab('record');
      if (window.matchMedia('(max-width: 959px)').matches) setMobileTab('record');
    });

    $('modeBtn').addEventListener('click', () => { syncModeDialogFromState(); $('modeDialog').showModal(); });
    $('mModeBtn').addEventListener('click', () => { syncModeDialogFromState(); $('modeDialog').showModal(); });

    document.querySelectorAll('#modeSegRow .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const m = btn.dataset.mode;
        document.querySelectorAll('#modeSegRow .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        $('p2pLobbyBox').hidden = m !== 'p2p';
        renderSeatConfigBox(m);
      });
    });

    document.querySelectorAll('#presetSegRow .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const p = C.RULE_PRESETS[btn.dataset.preset];
        if (!p) return;
        $('rMinFan').value = String(p.minFan);
        $('rMaxFan').value = String(p.maxFan);
        $('rPayMode').value = p.payMode;
        updatePointPreview();
        fillPoints(p);
        $('rWinds').value = String(p.winds);
        $('rIronWall').value = String(p.ironWall);
        $('rWithFlowers').checked = p.withFlowers;
        $('rFlowerMinFan').checked = p.flowerCountsForMinFan;
        $('rFlowerWin').checked = p.flowerWin;
        $('rFlowerWin').disabled = !p.withFlowers;
        $('rAllowBaoZimo').checked = p.allowBaoZimo;
        $('rMultiRon').checked = p.multiRon;
        $('rStreakOnDraw').checked = p.streakOnDraw;
        $('rAllowRenhu').checked = p.allowRenhu;
        document.querySelectorAll('#presetSegRow .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
      });
    });

    $('applyModeBtn').addEventListener('click', () => {
      if (!document.querySelector('#modeSegRow [data-mode="puzzle"].active') && !updatePointPreview(true)) return;
      const modeBtnActive = document.querySelector('#modeSegRow .seg-btn.active');
      const nextMode = modeBtnActive ? modeBtnActive.dataset.mode : 'solo';
      assistPolicy = $('assistPolicySelect').value;
      const rules = readRulesFromDialog();
      prefs.rules = rules;

      // If already in an active P2P room and staying in P2P mode, keep the room intact instead of wiping it
      if (nextMode === 'p2p' && playMode === 'p2p' && activeTransport) {
        savePrefs();
        $('modeDialog').close();
        renderAll();
        return;
      }

      if (nextMode !== 'p2p' && activeTransport) {
        cleanup({ closeTransport: true, resetP2PState: true });
      }
      playMode = nextMode;
      document.querySelectorAll('[data-seat-type]').forEach(sel => {
        seatTypes[Number(sel.dataset.seatType)] = sel.value;
      });
      document.querySelectorAll('[data-seat-lv]').forEach(sel => {
        seatLevels[Number(sel.dataset.seatLv)] = Number(sel.value);
      });
      if (playMode === 'solo') {
        seatTypes = ['human', 'ai', 'ai', 'ai'];
        prefs.aiLevel = seatLevels[1];
        const lvSel = $('levelSelect');
        if (lvSel) lvSel.value = String(prefs.aiLevel);
      }
      $('modeDialog').close();
      startNewHand({ rules });
    });

    $('createRoomBtn').addEventListener('click', () => startP2P({ isHost: true, role: 'player' }));
    $('joinRoomBtn').addEventListener('click', () => startP2P({ isHost: false, roomCode: $('joinRoomInput').value, role: 'player' }));
    $('spectateBtn').addEventListener('click', () => startP2P({ isHost: false, roomCode: $('joinRoomInput').value, role: 'spectator' }));
    if ($('p2pInviteBtn')) {
      $('p2pInviteBtn').addEventListener('click', () => {
        $('modeDialog').close();
        openShareDialog();
      });
    }
    $('leaveToAiBtn').addEventListener('click', () => {
      cleanup({ closeTransport: true, voluntaryLeave: true, resetP2PState: true });
      playMode = 'solo';
      seatTypes = ['human', 'ai', 'ai', 'ai'];
      renderModeBadge();
      renderAll();
      scheduleAiIfNeeded();
    });
    $('disconnectBtn').addEventListener('click', () => {
      cleanup({ closeTransport: true, resetP2PState: true });
      playMode = 'solo';
      seatTypes = ['human', 'ai', 'ai', 'ai'];
      $('p2pRoomInfo').hidden = true;
      $('p2pLeaveRow').hidden = true;
      renderModeBadge();
      renderAll();
    });

    $('resetScoreBtn').addEventListener('click', () => {
      if (playMode === 'solo') prefs.scoresSolo = [0, 0, 0, 0];
      else prefs.scoresMulti = [0, 0, 0, 0];
      if (state) state.scores = [0, 0, 0, 0];
      savePrefs();
      showToast(t('scoresReset'));
      renderAll();
    });

    $('ioBtn').addEventListener('click', () => {
      const hidden = Boolean(hasUnrevealedKong());
      $('ioTextarea').value = !hidden && state && state.phase !== 'opening' ? C.exportRecordText(state) : '';
      $('ioStatus').textContent = hidden ? t('ioConcealedKong') : '';
      $('ioCopyBtn').disabled = $('ioDownloadBtn').disabled = hidden;
      $('ioDialog').showModal();
    });
    $('ioCopyBtn').addEventListener('click', async () => {
      if (hasUnrevealedKong()) return showToast(t('ioConcealedKong'));
      try { await copyWithFallback($('ioTextarea').value); showToast(t('copied')); }
      catch { $('ioTextarea').select(); }
    });
    $('ioDownloadBtn').addEventListener('click', () => {
      if (hasUnrevealedKong()) return showToast(t('ioConcealedKong'));
      const blob = new Blob([$('ioTextarea').value], { type: 'text/plain;charset=utf-8' });
      const a = document.createElement('a');
      a.setAttribute('href', URL.createObjectURL(blob));
      a.download = 'hongkong-mahjong-record.txt';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.getAttribute('href')), 1500);
    });
    $('ioImportBtn').addEventListener('click', () => {
      try {
        const loaded = C.importRecordText($('ioTextarea').value);
        clearAiTimer();
        state = loaded;
        selectedTileUid = null;
        resultDismissed = false;
        puzzleSolvedCurrent = false;
        currentRoundKey = newRoundKey();
        // Never carry the previous discard overlay into an imported position.
        lastVisualRoundKey = '';
        syncVisualCuesFromState();
        $('ioStatus').textContent = t('ioLoaded');
        renderAll();
        $('ioDialog').close();
      } catch (err) {
        $('ioStatus').textContent = t('ioError') + ' ' + err.message;
      }
    });

    $('puzzleBtn').addEventListener('click', openPuzzleDialog);

    $('shareCopyLinkBtn').addEventListener('click', async () => {
      try { await copyWithFallback($('shareUrlInput').value); showToast(t('copied')); }
      catch { $('shareUrlInput').select(); }
    });
    $('shareCopySummaryBtn').addEventListener('click', async () => {
      const txt = buildResultSummaryText() + '\n' + $('shareUrlInput').value;
      try { await copyWithFallback(txt); showToast(t('copied')); }
      catch { showToast(t('copyFailed')); }
    });
    $('shareCopyRecordBtn').addEventListener('click', async () => {
      if (hasUnrevealedKong()) return showToast(t('ioConcealedKong'));
      try { await copyWithFallback(C.exportRecordText(state)); showToast(t('copied')); }
      catch { showToast(t('copyFailed')); }
    });
    $('shareNativeBtn').addEventListener('click', async () => {
      try { if (navigator.share) await navigator.share({ title: t('appTitle'), url: $('shareUrlInput').value }); }
      catch { /* cancelled */ }
    });

    $('curtainRevealBtn').addEventListener('click', () => { hidePassCurtain(); renderAll(); });
    $('undoAcceptBtn').addEventListener('click', () => {
      $('undoReqDialog').close();
      if (pendingUndoResolver) { pendingUndoResolver(); pendingUndoResolver = null; }
    });
    $('undoDeclineBtn').addEventListener('click', () => {
      $('undoReqDialog').close();
      pendingUndoResolver = null;
      showToast(t('undoDeclined'));
    });

    $('helpFeltSelect').addEventListener('change', e => { prefs.felt = e.target.value; savePrefs(); applyThemeAndIndex(); });
    $('helpIndexToggle').addEventListener('change', e => { prefs.showIndex = e.target.checked; savePrefs(); applyThemeAndIndex(); renderAll(); });
    $('helpPaceSelect')?.addEventListener('change', e => {
      prefs.pace = ['normal', 'slow', 'fast'].includes(e.target.value) ? e.target.value : 'normal';
      savePrefs();
      applyThemeAndIndex();
    });
    document.querySelectorAll('#helpShellSwatches .shell-swatch').forEach(btn => {
      btn.addEventListener('click', () => {
        prefs.shellTheme = btn.dataset.swatch;
        savePrefs();
        applyShellTheme();
      });
    });
    if ($('helpShellColor')) {
      $('helpShellColor').addEventListener('input', e => {
        prefs.shellTheme = 'custom';
        prefs.shellCustomColor = e.target.value;
        savePrefs();
        applyShellTheme();
      });
    }

    document.querySelectorAll('.side-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => setSideTab(btn.dataset.sideTarget));
    });
    document.querySelectorAll('.mobile-tabs .tab-btn').forEach(btn => {
      btn.addEventListener('click', () => setMobileTab(btn.dataset.tabTarget));
    });
    document.querySelectorAll('[data-close]').forEach(btn => {
      btn.addEventListener('click', () => {
        const dlg = $(btn.dataset.close);
        if (dlg && dlg.open) dlg.close();
      });
    });

    document.addEventListener('keydown', e => {
      if (e.key === '?' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName)) {
        const hd = $('helpDialog');
        if (hd && !hd.open) hd.showModal();
      }
      if (e.key === 'Escape') {
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
      }
    });

    $('fatalResetBtn').addEventListener('click', () => {
      try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
      $('fatalOverlay').hidden = true;
      startNewHand({ rules: C.DEFAULT_RULES });
    });
    $('fatalReloadBtn').addEventListener('click', () => {
      $('fatalOverlay').hidden = true;
      startNewHand({ rules: prefs.rules });
    });
  }

  function handleFatal(err) {
    const ov = $('fatalOverlay');
    if (!ov) return;
    $('fatalMsg').textContent = err && err.message ? err.message : String(err);
    ov.hidden = false;
  }

  window.addEventListener('error', e => handleFatal(e.error || e.message));
  window.addEventListener('unhandledrejection', e => handleFatal(e.reason));
  window.addEventListener('beforeunload', () => cleanup({ closeTransport: true }));

  window.hkmjCanReload = () => !state || state.phase === 'ended' || state.turnCount === 0;

  window.HkmjApp = {
    getState: () => ({
      phase: state?.phase,
      turnPhase: state?.turnPhase,
      currentTurn: state?.currentTurn,
      handCount: state?.players[viewingSeat]?.hand.length || 0,
      selected: selectedTileUid,
      room: p2pRoomCode,
      dealerSeat: state?.dealerSeat,
      opening: state?.opening ? { ...state.opening, dice: state.opening.dice.slice() } : null,
      roller: state?.phase === 'opening' ? rollerSeat() : null,
      p2pSeat,
      p2pRole,
      seatTypes: seatTypes.slice(),
      wallArrayLen: state?.wall?.length || 0,
      ownValidTileCount: state?.players[viewingSeat]?.hand.filter(u => u >= 0).length || 0,
      otherConcealedNonMaskedCount: state ? state.players.reduce((acc, p, idx) => acc + (idx === viewingSeat ? 0 : p.hand.filter(u => u >= 0).length), 0) : 0,
      puzzleId: state?.puzzleId || null,
      wallRemaining: state ? Math.max(0, state.wallEnd - state.wallStart) : 0,
      undoDepth: state?.undoStack.length || 0,
      redoDepth: state?.redoStack.length || 0
    }),
    loadPuzzle,
    startLocalP2P: opts => startP2P(Object.assign({ mode: 'local' }, opts)),
    setTab: setMobileTab
  };

  function parseInitialRoute() {
    const sp = new URLSearchParams(location.search);
    const qlang = sp.get('lang');
    if (qlang && messages[qlang]) prefs.lang = qlang;
    const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
    if (hash.has('rules')) prefs.rules = C.decodeRules(hash.get('rules'));
    return { puzzle: hash.get('puzzle'), room: hash.get('room') };
  }

  function init() {
    const route = parseInitialRoute();
    applyThemeAndIndex();
    wireEvents();
    if (route.puzzle && C.PUZZLES.some(p => p.id === route.puzzle)) {
      loadPuzzle(route.puzzle);
    } else {
      startNewHand({ rules: prefs.rules });
    }
    applyLanguage();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();

async function copyWithFallback(text) {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    // Clipboard access can be unavailable even on a secure origin.
  }
  const active = document.activeElement;
  const field = document.createElement('textarea');
  field.readOnly = true;
  field.value = text;
  field.style.cssText = 'position:fixed;inset:0 auto auto 0;opacity:0;font-size:16px';
  (active?.closest('dialog[open]') || document.body).append(field);
  try {
    field.focus({ preventScroll: true });
    field.select();
    if (!document.execCommand('copy')) throw new Error('Copy unavailable');
  } finally {
    field.remove();
    active?.focus({ preventScroll: true });
  }
}
