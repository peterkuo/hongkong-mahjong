/*
 * Complete Hong Kong / Cantonese 13-Tile Mahjong Core Engine (Mahjong Family #4).
 * Covers:
 *   - 144-tile (with flowers) & 136-tile (no-flower) wall, opening deal (13/14) & dead-wall flower replacement
 *   - Chi (next seat only) / Pong / Ming-Kong / An-Kong / Ka-Kong (Robbing the Kong) & priority arbitration
 *   - 4-meld+1-pair, Thirteen Orphans (十三么), Nine Gates (九子連環) decomposition
 *   - Full authentic Hong Kong fan table (0..13+ fan, cap 8/10/13, minFan 0/1/3, flowerCountsForMinFan)
 *   - Full-shooter (全銃制) vs Half-shooter (半銃制) zero-sum virtual point scoring (2^fan, zero gambling)
 *   - Bao Zimo (包自摸: 十二落抬 / 大三元 / 大四喜 / 清一色), Multi-Ron vs 截胡, draw streak option
 *   - Undo/Forward snapshots, record export/import (HONGKONG-MAHJONG-RECORD v1), URL rule sync, 8 curated HK puzzles
 * Zero external dependencies. MIT License (c) 2026 TaiOne.
 */
(function (root) {
  'use strict';

  const T = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./mahjong-tiles.js')
    : root.MahjongTiles;

  const ORPHAN_TYPES = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
  const TERMINAL_TYPES = [0, 8, 9, 17, 18, 26];

  const DEFAULT_RULES = {
    withFlowers: true,            // 144 tiles (false = 136 tiles)
    minFan: 3,                    // 0 (雞糊) | 1 | 3 (經典三番起糊)
    maxFan: 13,                   // 8 | 10 | 13 (例牌封頂)
    payMode: 'full',              // 'full' (全銃制) | 'half' (半銃制)
    basePts: 8,                   // 虛擬底分 (4 的倍數，確保半銃制恆為整數)
    winds: 4,                     // 1 (東風圈) | 2 | 4 (一將東南西北)
    ironWall: 0,                  // 0 (經典摸完) | 8 | 14 (鐵七墩) | 16
    allowBaoZimo: true,           // 包自摸（十二落抬／大三元／大四喜／清一色）
    multiRon: false,              // false = 截胡, true = 一炮多響
    streakOnDraw: true,           // 流局連莊
    flowerWin: false,             // Optional HK small / great flower win
    flowerCountsForMinFan: true,  // 花牌是否計入起糊番數
    allowRenhu: true              // 人糊 (10 番)
  };

  const RULE_PRESETS = {
    hkClassic3_13: Object.assign({}, DEFAULT_RULES),
    hkStandard3_10: Object.assign({}, DEFAULT_RULES, { maxFan: 10 }),
    hkChicken0_8: Object.assign({}, DEFAULT_RULES, { minFan: 0, maxFan: 8, payMode: 'half', basePts: 4 }),
    hkNoFlower1_10: Object.assign({}, DEFAULT_RULES, { withFlowers: false, minFan: 1, maxFan: 10, basePts: 8 })
  };

  function validTablePoint(key, value) {
    if (!Number.isSafeInteger(value)) return false;
    if (key === 'basePts') return value >= 4 && value <= 99996 && value % 4 === 0;
    return false;
  }

  function normalizeRules(r) {
    const o = Object.assign({}, DEFAULT_RULES, r || {});
    o.withFlowers = Boolean(o.withFlowers);
    o.flowerWin = o.withFlowers && Boolean(o.flowerWin);
    o.minFan = [0, 1, 3].includes(Number(o.minFan)) ? Number(o.minFan) : 3;
    o.maxFan = [8, 10, 13].includes(Number(o.maxFan)) ? Number(o.maxFan) : 13;
    o.payMode = o.payMode === 'half' ? 'half' : 'full';
    if (typeof o.basePts === 'string' && /^[0-9]+$/.test(o.basePts)) o.basePts = Number(o.basePts);
    o.basePts = validTablePoint('basePts', o.basePts) ? o.basePts : DEFAULT_RULES.basePts;
    o.winds = [1, 2, 4].includes(Number(o.winds)) ? Number(o.winds) : 4;
    o.ironWall = [0, 8, 14, 16].includes(Number(o.ironWall)) ? Number(o.ironWall) : 0;
    o.allowBaoZimo = Boolean(o.allowBaoZimo);
    o.multiRon = Boolean(o.multiRon);
    o.streakOnDraw = Boolean(o.streakOnDraw);
    o.flowerCountsForMinFan = Boolean(o.flowerCountsForMinFan);
    o.allowRenhu = Boolean(o.allowRenhu);
    return o;
  }

  function detectPreset(rules) {
    const r = normalizeRules(rules);
    for (const [k, p] of Object.entries(RULE_PRESETS)) {
      if (Object.keys(DEFAULT_RULES).every(key => r[key] === p[key])) return k;
    }
    return 'custom';
  }

  function encodeRules(rules) {
    const r = normalizeRules(rules);
    return [
      r.withFlowers ? 1 : 0, r.minFan, r.maxFan,
      r.payMode === 'half' ? 0 : 1, r.basePts, r.winds, r.ironWall,
      r.allowBaoZimo ? 1 : 0, r.multiRon ? 1 : 0,
      r.streakOnDraw ? 1 : 0, r.flowerCountsForMinFan ? 1 : 0,
      r.allowRenhu ? 1 : 0, r.flowerWin ? 1 : 0
    ].join('.');
  }

  function decodeRules(str) {
    if (!str || typeof str !== 'string') return normalizeRules();
    const p = str.split('.');
    if (p.length < 12) return normalizeRules();
    return normalizeRules({
      withFlowers: p[0] === '1',
      minFan: Number(p[1]),
      maxFan: Number(p[2]),
      payMode: p[3] === '0' ? 'half' : 'full',
      basePts: Number(p[4]),
      winds: Number(p[5]),
      ironWall: Number(p[6]),
      allowBaoZimo: p[7] === '1',
      multiRon: p[8] === '1',
      streakOnDraw: p[9] === '1',
      flowerCountsForMinFan: p[10] === '1',
      allowRenhu: p[11] === '1', flowerWin: p[12] === '1'
    });
  }

  function createRng(seed) {
    let s = (Number(seed) || 1) >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffleArray(arr, rng) {
    const out = arr.slice();
    const r = rng || Math.random;
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const tmp = out[i]; out[i] = out[j]; out[j] = tmp;
    }
    return out;
  }

  function countsFromUids(uids) {
    const c = new Int8Array(34);
    for (let i = 0; i < uids.length; i++) {
      const t = T.tileType(uids[i]);
      if (t >= 0 && t < 34) c[t]++;
    }
    return c;
  }

  function countsFromTypes(types) {
    const c = new Int8Array(34);
    for (let i = 0; i < types.length; i++) {
      const t = types[i];
      if (t >= 0 && t < 34) c[t]++;
    }
    return c;
  }

  function cloneState(st) {
    if (typeof structuredClone === 'function') return structuredClone(st);
    try {
      return JSON.parse(JSON.stringify(st));
    } catch {
      return Object.assign({}, st);
    }
  }

  function checkIdempotencyAndOrder(state, opts) {
    const o = opts || {};
    if (o.reqId && Array.isArray(state.processedReqIds) && state.processedReqIds.includes(o.reqId)) {
      return false;
    }
    if (typeof o.seq === 'number' && (!Number.isFinite(o.seq) || o.seq < (state.seq || 0))) {
      return false;
    }
    if (typeof o.controllerEpoch === 'number' && (!Number.isFinite(o.controllerEpoch) || o.controllerEpoch < (state.controllerEpoch || 0))) {
      return false;
    }
    return true;
  }

  function markActionApplied(state, opts) {
    const o = opts || {};
    state.seq = (state.seq || 0) + 1;
    if (o.reqId) {
      if (!Array.isArray(state.processedReqIds)) state.processedReqIds = [];
      state.processedReqIds.push(o.reqId);
      if (state.processedReqIds.length > 64) state.processedReqIds.shift();
    }
  }

  // Strict P2P per-seat snapshot sanitizer (targetSeat = -1 for spectators)
  function sanitizeStateForPlayer(state, targetSeat) {
    const copy = cloneState(state);
    copy.wall = [];
    copy.seed = 0;
    copy.undoStack = [];
    copy.redoStack = [];
    copy.processedReqIds = [];
    if (copy.phase !== 'ended') {
      copy.lastDrawnUid = copy.currentTurn === targetSeat ? copy.lastDrawnUid : null;
      copy.players.forEach((p, idx) => {
        if (idx !== targetSeat) {
          p.hand = p.hand.map(() => -1);
          p.melds = p.melds.map(m => m.kind === 'ankan'
            ? { kind: 'ankan', tile: -1, uids: [], fromSeat: m.fromSeat } : m);
        }
      });
      const ownPending = targetSeat >= 0 && copy.pendingClaims && copy.pendingClaims[targetSeat];
      copy.pendingClaims = ownPending ? { [targetSeat]: ownPending } : {};
      const ownDecl = targetSeat >= 0 && copy.claimDeclarations && copy.claimDeclarations[targetSeat];
      copy.claimDeclarations = ownDecl ? { [targetSeat]: ownDecl } : {};
      if (Array.isArray(copy.log)) {
        copy.log = copy.log.map(ev => {
          if (!ev || ev.seat === targetSeat) return ev;
          if (ev.type === 'draw' || ev.type === 'ankan') return { type: ev.type, seat: ev.seat };
          return ev;
        });
      }
    }
    return copy;
  }

  // ---- Winning Hand Decomposition (4 melds + 1 pair, Thirteen Orphans, Nine Gates) ----
  function decomposeMeldsRecursive(counts, needMelds, acc, results, limit) {
    if (results.length >= limit) return;
    if (needMelds === 0) {
      results.push(acc.slice());
      return;
    }
    let idx = -1;
    for (let i = 0; i < 34; i++) {
      if (counts[i] > 0) { idx = i; break; }
    }
    if (idx < 0) return;

    if (counts[idx] >= 3) {
      counts[idx] -= 3;
      acc.push({ kind: 'triplet', tile: idx, open: false });
      decomposeMeldsRecursive(counts, needMelds - 1, acc, results, limit);
      acc.pop();
      counts[idx] += 3;
    }

    if (idx < 27 && (idx % 9) <= 6 && counts[idx + 1] > 0 && counts[idx + 2] > 0) {
      counts[idx]--; counts[idx + 1]--; counts[idx + 2]--;
      acc.push({ kind: 'seq', tile: idx, open: false });
      decomposeMeldsRecursive(counts, needMelds - 1, acc, results, limit);
      acc.pop();
      counts[idx]++; counts[idx + 1]++; counts[idx + 2]++;
    }
  }

  function findStandardDecompositions(counts34, neededMelds, limit) {
    const maxRes = limit || 32;
    const results = [];
    const c = Int8Array.from(counts34);
    for (let p = 0; p < 34; p++) {
      if (c[p] < 2) continue;
      c[p] -= 2;
      const meldSets = [];
      decomposeMeldsRecursive(c, neededMelds, [], meldSets, maxRes);
      for (const ms of meldSets) {
        results.push({ type: 'standard', pair: p, melds: ms });
        if (results.length >= maxRes) { c[p] += 2; return results; }
      }
      c[p] += 2;
    }
    return results;
  }

  function isShisanyao(counts34, openMeldsCount) {
    if (openMeldsCount !== 0) return false;
    let total = 0;
    for (let i = 0; i < 34; i++) total += counts34[i];
    if (total !== 14) return false;
    let hasPair = false;
    for (let i = 0; i < 34; i++) {
      const isOrphan = i >= 27 || i % 9 === 0 || i % 9 === 8;
      if (!isOrphan) {
        if (counts34[i] !== 0) return false;
      } else {
        if (counts34[i] === 0 || counts34[i] > 2) return false;
        if (counts34[i] === 2) {
          if (hasPair) return false;
          hasPair = true;
        }
      }
    }
    return hasPair;
  }

  function isJiulianBaodeng(counts34, openMeldsCount) {
    if (openMeldsCount !== 0) return false;
    for (let i = 27; i < 34; i++) if (counts34[i] > 0) return false;
    const suitTotals = [0, 0, 0];
    for (let i = 0; i < 27; i++) suitTotals[Math.floor(i / 9)] += counts34[i];
    let suit = -1;
    for (let s = 0; s < 3; s++) {
      if (suitTotals[s] === 14) suit = s;
      else if (suitTotals[s] !== 0) return false;
    }
    if (suit < 0) return false;
    const base = suit * 9;
    const req = [3, 1, 1, 1, 1, 1, 1, 1, 3];
    for (let r = 0; r < 9; r++) {
      if (counts34[base + r] < req[r]) return false;
    }
    return true;
  }

  function canWinCounts(counts34, openMeldsCount) {
    const neededMelds = 4 - openMeldsCount;
    if (neededMelds < 0) return false;
    let total = 0;
    for (let i = 0; i < 34; i++) {
      if (counts34[i] < 0 || counts34[i] > 4) return false;
      total += counts34[i];
    }
    if (total !== neededMelds * 3 + 2) return false;
    if (isShisanyao(counts34, openMeldsCount)) return true;
    if (findStandardDecompositions(counts34, neededMelds, 1).length > 0) return true;
    return false;
  }

  function getWaitsForCounts(counts34, openMeldsCount) {
    const c = Int8Array.from(counts34);
    const waits = [];
    for (let t = 0; t < 34; t++) {
      if (c[t] >= 4) continue;
      c[t]++;
      if (canWinCounts(c, openMeldsCount)) waits.push(t);
      c[t]--;
    }
    return waits;
  }

  function computeFlowerItems(flowers, seatWind, rules) {
    const items = [];
    if (!rules.withFlowers) return items;
    if (!flowers || flowers.length === 0) {
      items.push({ key: 'noFlower', fan: 1, isFlower: true });
      return items;
    }
    const seasonTiles = flowers.map(u => T.tileType(u)).filter(t => t >= 34 && t <= 37);
    const plantTiles = flowers.map(u => T.tileType(u)).filter(t => t >= 38 && t <= 41);
    if (!rules.flowerWin && seasonTiles.length === 4 && plantTiles.length === 4) {
      items.push({ key: 'eightFlowers', fan: 8, isFlower: true, isLimit: true });
      return items;
    }
    const seatFlowerNum = seatWind + 1;
    if (seasonTiles.length === 4) {
      items.push({ key: 'oneSetFlower', fan: 2, isFlower: true, detail: 'season' });
    } else {
      for (const t of seasonTiles) {
        if (T.rankOfType(t) === seatFlowerNum) {
          items.push({ key: 'seatFlower', fan: 1, isFlower: true, tile: t });
        }
      }
    }
    if (plantTiles.length === 4) {
      items.push({ key: 'oneSetFlower', fan: 2, isFlower: true, detail: 'plant' });
    } else {
      for (const t of plantTiles) {
        if (T.rankOfType(t) === seatFlowerNum) {
          items.push({ key: 'seatFlower', fan: 1, isFlower: true, tile: t });
        }
      }
    }
    return items;
  }

  // ---- Complete Authentic Hong Kong 13-Tile Fan Scorer ----
  function scoreHand(ctx) {
    const rules = normalizeRules(ctx.rules);
    const openMelds = ctx.openMelds || [];
    const flowers = ctx.flowers || [];
    const counts = ctx.handCounts ? Int8Array.from(ctx.handCounts) : countsFromTypes(ctx.handTypes);
    const neededMelds = 4 - openMelds.length;
    const isMenqing = openMelds.every(m => m.kind === 'ankan');
    const winType = ctx.winTileType;
    const seatWind = (ctx.seat - ctx.dealerSeat + 4) % 4; // 0=東, 1=南, 2=西, 3=北
    const roundWind = ctx.roundWind % 4;

    const decomps = findStandardDecompositions(counts, neededMelds, 32);
    const hasShisanyao = isShisanyao(counts, openMelds.length);
    if (hasShisanyao) decomps.push({ type: 'shisanyao', pair: winType, melds: [] });
    if (decomps.length === 0) return { valid: false, meetsMinFan: false, fan: 0, tai: 0, rawFan: 0, capped: false, items: [], baoSeat: null };

    // Collect global suit/honor/terminal membership across ALL tiles (hand + open melds)
    let hasMan = false, hasPin = false, hasSou = false, hasHonor = false, allTermOrHonor = true;
    for (let i = 0; i < 34; i++) {
      if (counts[i] > 0) {
        if (i < 9) hasMan = true;
        else if (i < 18) hasPin = true;
        else if (i < 27) hasSou = true;
        else hasHonor = true;
        if (i < 27 && i % 9 !== 0 && i % 9 !== 8) allTermOrHonor = false;
      }
    }
    for (const m of openMelds) {
      if (m.kind === 'chi') {
        const t = m.tile;
        if (t < 9) hasMan = true;
        else if (t < 18) hasPin = true;
        else hasSou = true;
        allTermOrHonor = false;
      } else {
        const t = m.tile;
        if (t < 9) hasMan = true;
        else if (t < 18) hasPin = true;
        else if (t < 27) hasSou = true;
        else hasHonor = true;
        if (t < 27 && t % 9 !== 0 && t % 9 !== 8) allTermOrHonor = false;
      }
    }
    const suitCount = (hasMan ? 1 : 0) + (hasPin ? 1 : 0) + (hasSou ? 1 : 0);
    const isNineGates = isJiulianBaodeng(counts, openMelds.length);
    const flowerItems = computeFlowerItems(flowers, seatWind, rules);
    const hasEightFlowers = flowerItems.some(f => f.key === 'eightFlowers');

    let best = null;
    for (const decomp of decomps) {
      const items = [];
      const add = (key, fan, extra) => {
        if (fan > 0) items.push(extra ? Object.assign({ key, fan, tai: fan }, extra) : { key, fan, tai: fan });
      };

      let isBigFourWinds = false;
      let isBigThreeDragons = false;
      let isFullFlush = false;

      if (decomp.type === 'shisanyao') {
        add('shisanyao', 13);
        if (ctx.isTianhu) add('tianhu', 13);
        else if (ctx.isDihu) add('dihu', 13);
        else if (ctx.isRenhu && rules.allowRenhu) add('renhu', 10);
        if (ctx.isZimo) add('zimo', 1);
      } else {
        // Instant wins
        if (ctx.isTianhu) add('tianhu', 13);
        else if (ctx.isDihu) add('dihu', 13);
        else if (ctx.isRenhu && rules.allowRenhu) add('renhu', 10);

        const allMelds = [
          ...openMelds.map(m => ({
            kind: m.kind === 'chi' ? 'seq' : 'triplet',
            tile: m.tile,
            open: m.kind !== 'ankan',
            isAnkan: m.kind === 'ankan',
            fromSeat: m.fromSeat
          })),
          ...decomp.melds.map(m => ({ kind: m.kind, tile: m.tile, open: false, isAnkan: false, fromSeat: null }))
        ];

        const tripletMelds = allMelds.filter(m => m.kind === 'triplet');
        const seqMelds = allMelds.filter(m => m.kind === 'seq');
        const isAllTriplets = tripletMelds.length === 4;
        const isAllSeq = seqMelds.length === 4;

        // Dragon triplets / pairs (中=31, 發=32, 白=33)
        let dragonTriplets = 0;
        for (const m of tripletMelds) if (m.tile >= 31 && m.tile <= 33) dragonTriplets++;
        const dragonPair = decomp.pair >= 31 && decomp.pair <= 33;

        // Wind triplets / pairs (東=27, 南=28, 西=29, 北=30)
        let windTriplets = 0;
        for (const m of tripletMelds) if (m.tile >= 27 && m.tile <= 30) windTriplets++;
        const windPair = decomp.pair >= 27 && decomp.pair <= 30;

        isBigThreeDragons = dragonTriplets === 3;
        isBigFourWinds = windTriplets === 4;

        const isAllHonors = suitCount === 0 && hasHonor;
        const isPureTerminals = suitCount > 0 && !hasHonor && allTermOrHonor;
        const isMixedTerminals = suitCount > 0 && hasHonor && allTermOrHonor;
        isFullFlush = suitCount === 1 && !hasHonor;
        const isHalfFlush = suitCount === 1 && hasHonor;

        // Concealed triplets (坎坎糊 / 四暗刻)
        let concealedTriplets = 0;
        let ronTripletUsed = false;
        for (const m of allMelds) {
          if (m.kind !== 'triplet') continue;
          if (m.isAnkan) { concealedTriplets++; continue; }
          if (!m.open) {
            if (!ctx.isZimo && !ronTripletUsed && m.tile === winType && decomp.pair !== winType) {
              ronTripletUsed = true;
            } else {
              concealedTriplets++;
            }
          }
        }
        const isKankanhu = isMenqing && concealedTriplets === 4;

        // Example / Limit hands (10-13 fan)
        if (isBigFourWinds) add('dasixi', 13);
        if (isAllHonors) add('ziyise', 10);
        if (isPureTerminals) add('qingyaojiu', 10);
        if (isNineGates) add('jiulianbaodeng', 10);

        // Dragons (mutually exclusive)
        if (isBigThreeDragons) add('dasanyuan', 8);
        else if (dragonTriplets === 2 && dragonPair) add('xiaosanyuan', 5);
        else {
          for (const m of tripletMelds) {
            if (m.tile >= 31 && m.tile <= 33) add('sanyuan', 1, { tile: m.tile });
          }
        }

        // Winds (mutually exclusive with Big/Small Four Winds)
        if (!isBigFourWinds) {
          if (windTriplets === 3 && windPair) add('xiaosixi', 6);
          else {
            for (const m of tripletMelds) {
              if (m.tile === 27 + roundWind) add('roundWind', 1, { wind: roundWind });
              if (m.tile === 27 + seatWind) add('seatWind', 1, { wind: seatWind });
            }
          }
        }

        // Flush (mutually exclusive with All Honors / Nine Gates)
        if (!isAllHonors && !isNineGates) {
          if (isFullFlush) add('qingyise', 7);
          else if (isHalfFlush) add('hunyise', 3);
        }

        // All-Triplets / Kankanhu / Mixed Terminals / Pinghu (mutually exclusive core shapes)
        const kankanhuCounted = isKankanhu && !isAllHonors && !isPureTerminals && !isBigFourWinds;
        if (kankanhuCounted) {
          add('kankanhu', 8);
        } else if (isMixedTerminals && !isAllHonors && !isPureTerminals) {
          add('huayaojiu', 4);
        } else if (isAllTriplets && !isAllHonors && !isPureTerminals && !isBigFourWinds) {
          add('duiduihu', 3);
        } else if (isAllSeq) {
          add('pinghu', 1);
        }

        // Menqing (excluded only if Kankanhu or Nine Gates already counted)
        if (isMenqing && !kankanhuCounted && !isNineGates) add('menqing', 1);

        // Self-draw & situational
        if (ctx.isZimo) add('zimo', 1);
        if (ctx.isGangShang) add('gangshangkaihua', 1);
        if (ctx.isQiangGang) add('qianggang', 1);
        if (ctx.isHaidi || ctx.isHedi) add('haidi', 1);
      }

      // Flowers
      for (const fi of flowerItems) add(fi.key, fi.fan, fi.detail ? { detail: fi.detail } : fi.tile != null ? { tile: fi.tile } : null);

      const rawFan = items.reduce((s, it) => s + it.fan, 0);
      const nonFlowerFan = items.filter(it => !it.key.includes('Flower') && it.key !== 'eightFlowers').reduce((s, it) => s + it.fan, 0);
      const cappedFan = Math.min(rawFan, rules.maxFan);

      const meetsMinFan = rules.minFan === 0
        || (rules.flowerCountsForMinFan ? rawFan >= rules.minFan : (nonFlowerFan >= rules.minFan || hasEightFlowers));

      if (meetsMinFan && items.length === 0) {
        items.push({ key: 'jihu', fan: 0, tai: 0 });
      }

      // Check Bao Zimo (包自摸) when rules.allowBaoZimo && ctx.isZimo
      let baoSeat = null;
      let baoReason = null;
      if (rules.allowBaoZimo && ctx.isZimo) {
        const openNoAnkan = openMelds.filter(m => m.kind !== 'ankan' && m.fromSeat != null && m.fromSeat !== ctx.seat);
        const openWinds = openNoAnkan.filter(m => m.kind !== 'chi' && m.tile >= 27 && m.tile <= 30);
        const openDragons = openNoAnkan.filter(m => m.kind !== 'chi' && m.tile >= 31 && m.tile <= 33);
        if (isBigFourWinds && openWinds.length >= 3) {
          baoSeat = openWinds[openWinds.length - 1].fromSeat;
          baoReason = 'dasixi';
        } else if (isBigThreeDragons && openDragons.length >= 2) {
          baoSeat = openDragons[openDragons.length - 1].fromSeat;
          baoReason = 'dasanyuan';
        } else if (openNoAnkan.length === 4) {
          baoSeat = openNoAnkan[openNoAnkan.length - 1].fromSeat;
          baoReason = 'shierluotai';
        } else if (isFullFlush && openNoAnkan.length >= 3) {
          baoSeat = openNoAnkan[openNoAnkan.length - 1].fromSeat;
          baoReason = 'qingyise';
        }
      }

      if (!best || (meetsMinFan && !best.meetsMinFan) || (meetsMinFan === best.meetsMinFan && rawFan > best.rawFan)) {
        best = {
          valid: true,
          meetsMinFan,
          fan: cappedFan,
          tai: cappedFan,
          rawFan,
          nonFlowerFan,
          capped: rawFan > rules.maxFan,
          items,
          decomp,
          baoSeat,
          baoReason
        };
      }
    }
    return best;
  }

  // Zero-sum Hong Kong 2^fan scoring table (full-shooter vs half-shooter + Bao Zimo)
  function computePointDeltas(winners, discarderSeat, rules) {
    const r = normalizeRules(rules);
    const deltas = [0, 0, 0, 0];
    for (const w of winners) {
      const ws = w.seat;
      const capFan = Math.min(Math.max(0, w.fan != null ? w.fan : (w.tai || 0)), r.maxFan);
      const tableScore = r.basePts * Math.pow(2, capFan); // always divisible by 4!
      if (w.isZimo) {
        const perLoser = tableScore / 2;
        if (r.allowBaoZimo && w.baoSeat != null && w.baoSeat !== ws) {
          const totalBao = perLoser * 3;
          deltas[w.baoSeat] -= totalBao;
          deltas[ws] += totalBao;
        } else {
          for (let s = 0; s < 4; s++) {
            if (s === ws) continue;
            deltas[s] -= perLoser;
            deltas[ws] += perLoser;
          }
        }
      } else {
        if (r.payMode === 'half') {
          const shooterPay = tableScore / 2;
          const otherPay = tableScore / 4;
          for (let s = 0; s < 4; s++) {
            if (s === ws) continue;
            const pay = s === discarderSeat ? shooterPay : otherPay;
            deltas[s] -= pay;
            deltas[ws] += pay;
          }
        } else {
          deltas[discarderSeat] -= tableScore;
          deltas[ws] += tableScore;
        }
      }
    }
    return deltas;
  }

  // Check if a player can legally win on winTileType (must satisfy minFan!)
  function canLegallyWin(state, seat, winTileType, isZimo, isQiangGang) {
    const p = state.players[seat];
    const handTypes = p.hand.map(u => T.tileType(u));
    if (!isZimo) handTypes.push(winTileType);
    const c = countsFromTypes(handTypes);
    if (!canWinCounts(c, p.melds.length)) return false;

    const isTianhu = isZimo && seat === state.dealerSeat && state.turnCount === 0 && !state.anyMeldMade;
    const isDihu = isZimo && seat !== state.dealerSeat && !p.firstDrawDone && !state.anyMeldMade;
    const isRenhu = !isZimo && state.rules.allowRenhu && !state.dealerFirstDiscardDone && !state.anyMeldMade && seat !== state.dealerSeat;

    const res = scoreHand({
      handCounts: c,
      openMelds: p.melds,
      flowers: p.flowers,
      winTileType,
      isZimo,
      seat,
      dealerSeat: state.dealerSeat,
      roundWind: state.roundWind,
      isTianhu,
      isDihu,
      isRenhu,
      isGangShang: isZimo && state.justDrewFromKong,
      isQiangGang: Boolean(isQiangGang),
      isHaidi: isZimo && state.isLastWallTile,
      isHedi: !isZimo && state.isRiverBottom,
      rules: state.rules
    });
    return res.valid && res.meetsMinFan;
  }

  // ---- Legal Claims Helper (Hu > Kong/Pong > Chi) ----
  function getLegalChiCombos(handUids, discardUid) {
    const dt = T.tileType(discardUid);
    if (dt < 0 || dt > 26) return [];
    const r = dt % 9;
    const suitBase = dt - r;
    const byType = new Map();
    for (const u of handUids) {
      const t = T.tileType(u);
      if (!byType.has(t)) byType.set(t, []);
      byType.get(t).push(u);
    }
    const combos = [];
    for (const [r1, r2] of [[r - 2, r - 1], [r - 1, r + 1], [r + 1, r + 2]]) {
      if (r1 < 0 || r1 > 8 || r2 < 0 || r2 > 8) continue;
      const t1 = suitBase + r1, t2 = suitBase + r2;
      const u1 = byType.get(t1), u2 = byType.get(t2);
      if (u1 && u1.length && u2 && u2.length) {
        combos.push({ tileTypes: [t1, t2].sort((a, b) => a - b), useUids: [u1[0], u2[0]] });
      }
    }
    return combos;
  }

  function getLegalClaimsForSeat(state, seat, discardUid, discarderSeat, isKakan) {
    const rules = state.rules;
    const p = state.players[seat];
    const claims = [];
    if (seat === discarderSeat) return claims;
    const dt = T.tileType(discardUid);
    const remainingWall = Math.max(0, state.wallEnd - state.wallStart);
    const canKongDraw = remainingWall > rules.ironWall;

    // 1. Hu (食糊) — must satisfy minFan AND not blocked by 過水
    if (!p.missedWin && canLegallyWin(state, seat, dt, false, isKakan)) {
      claims.push({ type: 'hu', tileType: dt, priority: 3 });
    }

    if (isKakan) return claims; // Robbing the kong only allows hu

    const matching = p.hand.filter(u => T.tileType(u) === dt);
    if (matching.length >= 3 && canKongDraw) {
      claims.push({ type: 'kong', tileType: dt, useUids: matching.slice(0, 3), priority: 2 });
    }
    if (matching.length >= 2) {
      claims.push({ type: 'pong', tileType: dt, useUids: matching.slice(0, 2), priority: 2 });
    }
    if (seat === (discarderSeat + 1) % 4) {
      const chis = getLegalChiCombos(p.hand, discardUid);
      for (const ch of chis) {
        claims.push({ type: 'chi', tileType: dt, combo: ch.tileTypes, useUids: ch.useUids, priority: 1 });
      }
    }
    return claims;
  }

  function arbitrateClaims(declarations, discarderSeat, rules) {
    const r = rules || DEFAULT_RULES;
    const active = declarations.filter(d => d && d.action && d.action.type !== 'pass');
    if (active.length === 0) return { type: 'pass', winners: [] };

    const huClaims = active.filter(d => d.action.type === 'hu');
    if (huClaims.length > 0) {
      huClaims.sort((a, b) => ((a.seat - discarderSeat + 4) % 4) - ((b.seat - discarderSeat + 4) % 4));
      return { type: 'hu', winners: r.multiRon ? huClaims : [huClaims[0]] };
    }

    const kongPong = active.filter(d => d.action.type === 'kong' || d.action.type === 'pong');
    if (kongPong.length > 0) return { type: kongPong[0].action.type, winners: [kongPong[0]] };

    const chi = active.filter(d => d.action.type === 'chi');
    if (chi.length > 0) {
      chi.sort((a, b) => ((a.seat - discarderSeat + 4) % 4) - ((b.seat - discarderSeat + 4) % 4));
      return { type: 'chi', winners: [chi[0]] };
    }
    return { type: 'pass', winners: [] };
  }

  function getSelfActions(state, seat) {
    const p = state.players[seat];
    const rules = state.rules;
    const actions = [];
    if (state.phase !== 'playing' || state.turnPhase !== 'discard' || state.currentTurn !== seat) return actions;

    if (state.flowerOffer) return [{ type: 'flowerWin' }, { type: 'flowerPass' }];
    if (state.lastDrawnUid != null && p.hand.includes(state.lastDrawnUid)) {
      if (canLegallyWin(state, seat, T.tileType(state.lastDrawnUid), true, false)) {
        actions.push({ type: 'zimo' });
      }
    }

    const canKongDraw = Math.max(0, state.wallEnd - state.wallStart) > rules.ironWall;
    if (canKongDraw) {
      const byType = new Map();
      for (const u of p.hand) {
        const t = T.tileType(u);
        if (!byType.has(t)) byType.set(t, []);
        byType.get(t).push(u);
      }
      for (const [t, uids] of byType) {
        if (uids.length === 4) actions.push({ type: 'ankan', tileType: t, useUids: uids.slice(0, 4) });
      }
      for (const m of p.melds) {
        if (m.kind === 'pong') {
          const extra = p.hand.find(u => T.tileType(u) === m.tile);
          if (extra !== undefined) actions.push({ type: 'kakan', tileType: m.tile, useUid: extra });
        }
      }
    }
    return actions;
  }

  // HK flower wins are optional self-draws. No one else's flower is claimed.
  function offerFlowers(state, seat, resume) {
    const flowers = state.players[seat].flowers;
    if (!state.rules.flowerWin || flowers.length < 7) return false;
    state.currentTurn = seat;
    state.turnPhase = 'discard';
    state.flowerOffer = { resume, count: flowers.length };
    return true;
  }

  function resolveFlowers(state, seat, action, opts) {
    const offer = state.flowerOffer;
    const p = state.players[seat];
    if (!state.rules.flowerWin || offer.count !== p.flowers.length || ![7,8].includes(offer.count) ||
        !['flowerWin','flowerPass'].includes(action.type)) throw Error('Choose flower win or continue');
    if (!opts.skipUndo) pushUndo(state);
    markActionApplied(state, opts);
    delete state.flowerOffer;
    if (action.type === 'flowerWin') {
      const fan = offer.count === 7 ? 3 : 8;
      const key = fan === 3 ? 'sevenFlowers' : 'eightFlowers';
      state.lastDrawnUid = null;
      return settleWinners(state, [{
        seat, isZimo:true, winUid:p.flowers.at(-1), fan, tai:fan, rawFan:fan, capped:false,
        items:[{ key, fan, tai:fan }], decomp:null, baoSeat:null, baoReason:null
      }], null, true);
    }
    if (offer.resume === 'opening') {
      state.currentTurn = state.dealerSeat;
      state.lastDrawnUid = state.players[state.dealerSeat].hand.at(-1);
      return state;
    }
    if (offer.resume === 'firstDraw') return drawNextTileForSeat(state, seat);
    const uid = drawFromDeadWallWithFlowers(state, seat, offer.resume);
    if (state.flowerOffer) return state;
    if (uid === null) return finishExhaustiveDraw(state);
    p.hand.push(uid);
    p.hand = T.sortTiles(p.hand);
    p.hasDrawnOrMelded = true;
    state.lastDrawnUid = uid;
    state.justDrewFromKong = offer.resume === 'kong';
    state.isLastWallTile = state.wallEnd - state.wallStart <= state.rules.ironWall;
    return state;
  }

  function drawFromDeadWallWithFlowers(state, seat, resume = 'kong') {
    const p = state.players[seat];
    while (state.wallEnd > state.wallStart) {
      const uid = state.wall[--state.wallEnd];
      if (state.rules.withFlowers && T.isFlower(uid)) {
        p.flowers.push(uid);
        state.log.push({ type: 'flower', seat, uid, source: 'deadWall' });
        if (resume !== 'opening' && offerFlowers(state, seat, resume)) {
          state.lastDrawnUid = null;
          return null;
        }
        continue;
      }
      return uid;
    }
    return null;
  }

  function replaceOpeningFlowers(state) {
    let replaced = true;
    while (replaced) {
      replaced = false;
      for (let off = 0; off < 4; off++) {
        const seat = (state.dealerSeat + off) % 4;
        const p = state.players[seat];
        const fls = p.hand.filter(u => state.rules.withFlowers && T.isFlower(u));
        if (fls.length > 0) {
          replaced = true;
          p.hand = p.hand.filter(u => !(state.rules.withFlowers && T.isFlower(u)));
          for (const fuid of fls) {
            p.flowers.push(fuid);
            state.log.push({ type: 'flower', seat, uid: fuid, source: 'opening' });
            const rep = drawFromDeadWallWithFlowers(state, seat, 'opening');
            if (rep !== null) p.hand.push(rep);
          }
          p.hand = T.sortTiles(p.hand);
        }
      }
    }
  }

  function makeInitialPlayer(seat) {
    return {
      seat,
      hand: [],
      melds: [],
      flowers: [],
      discards: [],
      missedWin: false,
      firstDrawDone: false,
      hasDrawnOrMelded: false
    };
  }

  // Relative to East, seat order is counter-clockwise. The wall runs clockwise.
  function wallOpening(dice, size, dealerSeat) {
    if (!Array.isArray(dice) || dice.length !== 3 ||
        !dice.every(n => Number.isInteger(n) && n >= 1 && n <= 6)) throw new RangeError('Invalid dice');
    const total = dice.reduce((a, b) => a + b, 0);
    const side = (total - 1) % 4;
    const skip = total;
    const stacks = size === 108 ? [14, 13, 14, 13] : Array(4).fill(size / 8);
    let offset = 0;
    for (let w = 0; w !== side; w = (w + 3) % 4) offset += stacks[w];
    let first = side;
    let index = skip;
    while (index >= stacks[first]) {
      index -= stacks[first];
      first = (first + 3) % 4;
    }
    return {
      dice: dice.slice(), side: (dealerSeat + side) % 4, skip,
      firstSeat: (dealerSeat + first) % 4, firstStack: index + 1,
      offset: ((offset + skip) * 2) % size
    };
  }

  function cutWall(wall, opening) {
    if (!opening) return wall;
    return wall.slice(opening.offset).concat(wall.slice(0, opening.offset));
  }



  function createNewHand(opts) {
    const o = opts || {};
    const rules = normalizeRules(o.rules);
    const dealerSeat = o.dealerSeat || 0;
    const roundWind = o.roundWind || 0;
    const streak = o.streak || 0;
    const handNumber = o.handNumber || 1;
    const seed = o.seed != null ? o.seed : Math.floor(Math.random() * 0xffffffff);
    const rng = createRng(seed);

    const uncut = o.wall ? o.wall.slice() : shuffleArray(T.buildDeckUids(rules.withFlowers), rng);
    const opening = o.dice ? wallOpening(o.dice, uncut.length, dealerSeat) : null;
    const wall = cutWall(uncut, opening);
    const players = [0, 1, 2, 3].map(makeInitialPlayer);
    const state = {
      rules,
      seed,
      opening,
      roundWind,
      dealerSeat,
      initialDealerSeat: o.initialDealerSeat != null ? o.initialDealerSeat : 0,
      streak,
      handNumber,
      scores: o.scores ? o.scores.slice() : [0, 0, 0, 0],
      wall,
      wallStart: 0,
      wallEnd: wall.length,
      players,
      currentTurn: dealerSeat,
      turnPhase: 'discard',
      phase: 'playing',
      lastDrawnUid: null,
      lastDiscard: null,
      pendingClaims: {},
      claimDeclarations: {},
      justDrewFromKong: false,
      isLastWallTile: false,
      isRiverBottom: false,
      turnCount: 0,
      anyMeldMade: false,
      dealerFirstDiscardDone: false,
      log: [],
      result: null,
      cryptoProof: o.cryptoProof || null,
      puzzleId: null,
      seq: 0,
      controllerEpoch: 0,
      processedReqIds: [],
      undoStack: [],
      redoStack: []
    };

    // Wait for the actual throw before exposing or dealing any tiles.
    if (o.deferDeal) {
      state.phase = state.turnPhase = 'opening';
      state.throwId = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
      return state;
    }

    // Deal 13 tiles to each seat, plus 14th to dealer
    // Older fixtures use the original one-at-a-time order. Live tables take two stacks at a time.
    for (let taken = 0; taken < 13;) {
      const packet = opening ? Math.min(4, 13 - taken) : 1;
      for (let off = 0; off < 4; off++) {
        const seat = (dealerSeat + off) % 4;
        for (let j = 0; j < packet; j++) players[seat].hand.push(state.wall[state.wallStart++]);
      }
      taken += packet;
    }
    const dealerExtra = state.wall[state.wallStart++];
    players[dealerSeat].hand.push(dealerExtra);
    state.lastDrawnUid = dealerExtra;

    if (rules.withFlowers) replaceOpeningFlowers(state);
    for (let s = 0; s < 4; s++) players[s].hand = T.sortTiles(players[s].hand);
    if (!players[dealerSeat].hand.includes(state.lastDrawnUid)) {
      state.lastDrawnUid = players[dealerSeat].hand[players[dealerSeat].hand.length - 1];
    }
    state.log.push({ type: 'deal', dealerSeat, roundWind, streak, handNumber });
    if (rules.flowerWin) {
      const owner = players.findIndex(p => p.flowers.length >= 7);
      if (owner >= 0) {
        // Non-dealer opening seven: offer just before their first draw, unless they meld first.
        if (owner !== dealerSeat && players[owner].flowers.length === 7) players[owner].openingSeven = true;
        else {
          offerFlowers(state, owner, 'opening');
          if (owner !== dealerSeat) state.lastDrawnUid = null;
        }
      }
    }
    return state;
  }

  function snapshotForUndo(state) {
    const copy = cloneState(state);
    copy.undoStack = [];
    copy.redoStack = [];
    return copy;
  }

  function pushUndo(state) {
    state.undoStack.push(snapshotForUndo(state));
    if (state.undoStack.length > 250) state.undoStack.shift();
    state.redoStack = [];
  }

  function restoreSnapshot(state, snap) {
    const undoStack = state.undoStack;
    const redoStack = state.redoStack;
    const kept = cloneState(snap);
    kept.undoStack = undoStack;
    kept.redoStack = redoStack;
    kept.seq = Math.max(kept.seq || 0, state.seq || 0) + 1;
    kept.controllerEpoch = Math.max(kept.controllerEpoch || 0, state.controllerEpoch || 0);
    kept.processedReqIds = Array.isArray(state.processedReqIds) ? state.processedReqIds.slice(-64) : [];
    return kept;
  }

  function undoState(state) {
    if (!state.undoStack || state.undoStack.length === 0) return null;
    const curr = snapshotForUndo(state);
    const prev = state.undoStack.pop();
    state.redoStack.push(curr);
    return restoreSnapshot(state, prev);
  }

  function redoState(state) {
    if (!state.redoStack || state.redoStack.length === 0) return null;
    const curr = snapshotForUndo(state);
    const next = state.redoStack.pop();
    state.undoStack.push(curr);
    return restoreSnapshot(state, next);
  }

  function finishExhaustiveDraw(state) {
    const stay = Boolean(state.rules.streakOnDraw);
    let nextDealer = state.dealerSeat;
    let nextStreak = state.streak;
    let nextWind = state.roundWind;
    if (stay) {
      nextStreak += 1;
    } else {
      nextDealer = (state.dealerSeat + 1) % 4;
      nextStreak = 0;
      if (nextDealer === state.initialDealerSeat) nextWind = (state.roundWind + 1) % 4;
    }
    state.phase = 'ended';
    state.turnPhase = 'ended';
    state.result = {
      type: 'draw',
      winners: [],
      deltas: [0, 0, 0, 0],
      dealerSeat: state.dealerSeat,
      nextDealerSeat: nextDealer,
      nextStreak,
      nextRoundWind: nextWind,
      nextHandNumber: state.handNumber + 1
    };
    state.log.push({ type: 'draw_game', streak: nextStreak });
    return state;
  }

  function drawNextTileForSeat(state, seat) {
    const remaining = Math.max(0, state.wallEnd - state.wallStart);
    if (remaining <= state.rules.ironWall) return finishExhaustiveDraw(state);

    const p = state.players[seat];
    p.missedWin = false;
    state.currentTurn = seat;
    state.turnPhase = 'discard';
    state.justDrewFromKong = false;
    state.isRiverBottom = false;
    state.lastDiscard = null;
    state.pendingClaims = {};
    state.claimDeclarations = {};

    if (p.openingSeven) {
      delete p.openingSeven;
      if (!p.melds.length && offerFlowers(state, seat, 'firstDraw')) return state;
    }
    let drawn = state.wall[state.wallStart++];
    state.log.push({ type: 'draw', seat, uid: drawn });
    while (state.rules.withFlowers && T.isFlower(drawn)) {
      p.flowers.push(drawn);
      state.log.push({ type: 'flower', seat, uid: drawn, source: 'draw' });
      if (offerFlowers(state, seat, 'draw')) return state;
      drawn = drawFromDeadWallWithFlowers(state, seat, 'draw');
      if (state.flowerOffer) return state;
      if (drawn === null) return finishExhaustiveDraw(state);
    }
    p.hand.push(drawn);
    p.hand = T.sortTiles(p.hand);
    state.lastDrawnUid = drawn;
    p.hasDrawnOrMelded = true;
    state.isLastWallTile = Math.max(0, state.wallEnd - state.wallStart) <= state.rules.ironWall;
    return state;
  }

  function finalizeWin(state, winEntries, discarderSeat, isZimo) {
    const scoredWinners = winEntries.map(we => {
      const p = state.players[we.seat];
      const handTypes = p.hand.map(u => T.tileType(u));
      if (!isZimo) handTypes.push(T.tileType(we.winUid));
      const isTianhu = isZimo && we.seat === state.dealerSeat && state.turnCount === 0 && !state.anyMeldMade;
      const isDihu = isZimo && we.seat !== state.dealerSeat && !p.firstDrawDone && !state.anyMeldMade;
      const isRenhu = !isZimo && state.rules.allowRenhu && !state.dealerFirstDiscardDone && !state.anyMeldMade && we.seat !== state.dealerSeat;
      const res = scoreHand({
        handTypes,
        openMelds: p.melds,
        flowers: p.flowers,
        winTileType: T.tileType(we.winUid),
        isZimo,
        seat: we.seat,
        dealerSeat: state.dealerSeat,
        roundWind: state.roundWind,
        isTianhu,
        isDihu,
        isRenhu,
        isGangShang: isZimo && state.justDrewFromKong,
        isQiangGang: Boolean(we.isQiangGang),
        isHaidi: isZimo && state.isLastWallTile,
        isHedi: !isZimo && state.isRiverBottom,
        rules: state.rules
      });
      return {
        seat: we.seat,
        isZimo,
        winUid: we.winUid,
        fan: res.fan,
        tai: res.fan,
        rawFan: res.rawFan,
        capped: res.capped,
        items: res.items,
        decomp: res.decomp,
        baoSeat: res.baoSeat,
        baoReason: res.baoReason
      };
    });

    return settleWinners(state, scoredWinners, discarderSeat, isZimo);
  }

  function settleWinners(state, scoredWinners, discarderSeat, isZimo) {
    const deltas = computePointDeltas(scoredWinners, discarderSeat, state.rules);
    for (let s = 0; s < 4; s++) state.scores[s] += deltas[s];

    const dealerWon = scoredWinners.some(w => w.seat === state.dealerSeat);
    let nextDealer = state.dealerSeat;
    let nextStreak = state.streak;
    let nextWind = state.roundWind;
    if (dealerWon) {
      nextStreak += 1;
    } else {
      nextDealer = (state.dealerSeat + 1) % 4;
      nextStreak = 0;
      if (nextDealer === state.initialDealerSeat) nextWind = (state.roundWind + 1) % 4;
    }

    state.phase = 'ended';
    state.turnPhase = 'ended';
    state.result = {
      type: isZimo ? 'zimo' : 'ron',
      discarderSeat: isZimo ? null : discarderSeat,
      winners: scoredWinners,
      deltas,
      dealerSeat: state.dealerSeat,
      nextDealerSeat: nextDealer,
      nextStreak,
      nextRoundWind: nextWind,
      nextHandNumber: state.handNumber + 1
    };
    for (const w of scoredWinners) {
      state.log.push({ type: isZimo ? 'zimo' : 'ron', seat: w.seat, from: discarderSeat, uid: w.winUid, fan: w.fan, baoSeat: w.baoSeat });
    }
    return state;
  }

  function applyDiscard(state, seat, uid, opts) {
    const o = opts || {};
    if (!checkIdempotencyAndOrder(state, o)) return state;
    if (state.phase !== 'playing' || state.turnPhase !== 'discard' || state.currentTurn !== seat) {
      throw new Error('Not seat ' + seat + ' discard turn');
    }
    const p = state.players[seat];
    if (state.flowerOffer) throw Error('Resolve flower offer before discarding');
    const idx = p.hand.indexOf(uid);
    if (idx < 0) throw new Error('Tile not in hand');
    if (!o.skipUndo) pushUndo(state);
    markActionApplied(state, o);

    p.hand.splice(idx, 1);
    p.hand = T.sortTiles(p.hand);
    p.missedWin = false;
    if (seat !== state.dealerSeat && p.hasDrawnOrMelded) p.firstDrawDone = true;

    p.discards.push({ uid, claimed: false });
    state.turnCount++;
    state.isRiverBottom = state.isLastWallTile;
    state.lastDrawnUid = null;
    state.justDrewFromKong = false;
    state.lastDiscard = { seat, uid, isKakan: false };
    state.log.push({ type: 'discard', seat, uid });

    const pending = {};
    for (let off = 1; off < 4; off++) {
      const s = (seat + off) % 4;
      const cl = getLegalClaimsForSeat(state, s, uid, seat, false);
      if (cl.length > 0) pending[s] = cl;
    }
    if (Object.keys(pending).length > 0) {
      state.turnPhase = 'claim';
      state.pendingClaims = pending;
      state.claimDeclarations = {};
    } else {
      state.dealerFirstDiscardDone = true;
      drawNextTileForSeat(state, (seat + 1) % 4);
    }
    return state;
  }

  function applySelfAction(state, seat, action, opts) {
    const o = opts || {};
    if (!checkIdempotencyAndOrder(state, o)) return state;
    if (state.phase !== 'playing' || state.turnPhase !== 'discard' || state.currentTurn !== seat) {
      throw new Error('Invalid self action timing');
    }
    const p = state.players[seat];
    if (state.flowerOffer) return resolveFlowers(state, seat, action, o);
    if (action.type === 'zimo') {
      if (state.lastDrawnUid == null || !p.hand.includes(state.lastDrawnUid)) {
        throw new Error('Cannot zimo without drawing a tile');
      }
      const winUid = state.lastDrawnUid;
      if (!canLegallyWin(state, seat, T.tileType(winUid), true, false)) throw new Error('Illegal zimo (below minFan or invalid)');
      if (!o.skipUndo) pushUndo(state);
      markActionApplied(state, o);
      return finalizeWin(state, [{ seat, winUid }], null, true);
    }

    if (action.type === 'ankan') {
      const uids = p.hand.filter(u => T.tileType(u) === action.tileType);
      if (uids.length !== 4) throw new Error('Illegal ankan');
      if (!o.skipUndo) pushUndo(state);
      markActionApplied(state, o);
      p.hand = p.hand.filter(u => T.tileType(u) !== action.tileType);
      p.melds.push({ kind: 'ankan', tile: action.tileType, uids: uids.slice(0, 4), fromSeat: seat });
      state.anyMeldMade = true;
      state.dealerFirstDiscardDone = true;
      state.log.push({ type: 'ankan', seat, tileType: action.tileType });
      const rep = drawFromDeadWallWithFlowers(state, seat);
      if (state.flowerOffer) return state;
      if (rep === null) return finishExhaustiveDraw(state);
      p.hand.push(rep);
      p.hand = T.sortTiles(p.hand);
      state.lastDrawnUid = rep;
      state.justDrewFromKong = true;
      state.isLastWallTile = Math.max(0, state.wallEnd - state.wallStart) <= state.rules.ironWall;
      return state;
    }

    if (action.type === 'kakan') {
      const meld = p.melds.find(m => m.kind === 'pong' && m.tile === action.tileType);
      const extraUid = p.hand.find(u => T.tileType(u) === action.tileType);
      if (!meld || extraUid === undefined) throw new Error('Illegal kakan');
      if (!o.skipUndo) pushUndo(state);
      markActionApplied(state, o);
      p.hand = p.hand.filter(u => u !== extraUid);
      state.log.push({ type: 'kakan', seat, tileType: action.tileType, uid: extraUid });
      const pending = {};
      for (let off = 1; off < 4; off++) {
        const s = (seat + off) % 4;
        const cl = getLegalClaimsForSeat(state, s, extraUid, seat, true);
        if (cl.length > 0) pending[s] = cl;
      }
      if (Object.keys(pending).length > 0) {
        state.turnPhase = 'claim';
        state.lastDiscard = { seat, uid: extraUid, isKakan: true };
        state.pendingClaims = pending;
        state.claimDeclarations = {};
        return state;
      }
      meld.kind = 'kong';
      meld.uids.push(extraUid);
      meld.addedUid = extraUid;
      state.dealerFirstDiscardDone = true;
      const rep = drawFromDeadWallWithFlowers(state, seat);
      if (state.flowerOffer) return state;
      if (rep === null) return finishExhaustiveDraw(state);
      p.hand.push(rep);
      p.hand = T.sortTiles(p.hand);
      state.lastDrawnUid = rep;
      state.justDrewFromKong = true;
      state.isLastWallTile = Math.max(0, state.wallEnd - state.wallStart) <= state.rules.ironWall;
      return state;
    }

    throw new Error('Unknown self action: ' + action.type);
  }

  function submitClaimDeclaration(state, seat, action, opts) {
    const o = opts || {};
    if (!checkIdempotencyAndOrder(state, o)) return state;
    if (state.phase !== 'playing' || state.turnPhase !== 'claim') throw new Error('Not in claim phase');
    if (!state.pendingClaims[seat]) throw new Error('Seat ' + seat + ' has no pending claim');
    if (state.claimDeclarations[seat]) return state;

    const legalList = state.pendingClaims[seat];
    let committed = { type: 'pass' };
    if (action && action.type && action.type !== 'pass') {
      const matched = legalList.find(c => {
        if (c.type !== action.type) return false;
        if (c.type === 'chi') {
          if (Array.isArray(action.useUids) && action.useUids.length === 2) {
            return c.useUids.length === 2 &&
              c.useUids.slice().sort((a, b) => a - b).join(',') === action.useUids.slice().sort((a, b) => a - b).join(',');
          }
          if (Array.isArray(action.combo) && action.combo.length === 2) {
            return c.combo.join(',') === action.combo.slice().sort((a, b) => a - b).join(',');
          }
        }
        return true;
      });
      if (!matched) throw new Error('Illegal claim action: ' + action.type);
      committed = Object.assign({}, matched);
    }

    if (!o.skipUndo && Object.keys(state.claimDeclarations).length === 0) pushUndo(state);
    markActionApplied(state, o);

    const hadHu = legalList.some(c => c.type === 'hu');
    state.claimDeclarations[seat] = committed;
    if (hadHu && committed.type !== 'hu') {
      state.players[seat].missedWin = true;
    }

    const waitingSeats = Object.keys(state.pendingClaims).map(Number);
    if (!waitingSeats.every(s => Boolean(state.claimDeclarations[s]))) return state;

    const decls = waitingSeats.map(s => ({ seat: s, action: state.claimDeclarations[s] }));
    const { seat: discarderSeat, uid: discardUid, isKakan } = state.lastDiscard;
    const verdict = arbitrateClaims(decls, discarderSeat, state.rules);

    if (verdict.type === 'hu') {
      if (!isKakan) {
        const dList = state.players[discarderSeat].discards;
        if (dList.length) dList[dList.length - 1].claimed = true;
      }
      return finalizeWin(
        state,
        verdict.winners.map(w => ({ seat: w.seat, winUid: discardUid, isQiangGang: isKakan })),
        discarderSeat,
        false
      );
    }

    if (isKakan) {
      const p = state.players[discarderSeat];
      const meld = p.melds.find(m => m.kind === 'pong' && m.tile === T.tileType(discardUid));
      if (meld) {
        meld.kind = 'kong';
        meld.uids.push(discardUid);
        meld.addedUid = discardUid;
      }
      state.turnPhase = 'discard';
      state.lastDiscard = null;
      state.pendingClaims = {};
      state.claimDeclarations = {};
      const rep = drawFromDeadWallWithFlowers(state, discarderSeat);
      if (state.flowerOffer) return state;
      if (rep === null) return finishExhaustiveDraw(state);
      p.hand.push(rep);
      p.hand = T.sortTiles(p.hand);
      state.lastDrawnUid = rep;
      state.justDrewFromKong = true;
      state.isLastWallTile = Math.max(0, state.wallEnd - state.wallStart) <= state.rules.ironWall;
      return state;
    }

    if (verdict.type === 'pass') {
      state.dealerFirstDiscardDone = true;
      return drawNextTileForSeat(state, (discarderSeat + 1) % 4);
    }

    const winner = verdict.winners[0];
    const wp = state.players[winner.seat];
    const act = winner.action;
    const dList = state.players[discarderSeat].discards;
    if (dList.length) dList[dList.length - 1].claimed = true;
    state.anyMeldMade = true;
    state.dealerFirstDiscardDone = true;
    wp.missedWin = false;

    if (act.type === 'kong') {
      const used = wp.hand.filter(u => T.tileType(u) === T.tileType(discardUid)).slice(0, 3);
      wp.hand = wp.hand.filter(u => !used.includes(u));
      wp.melds.push({ kind: 'kong', tile: T.tileType(discardUid), uids: [...used, discardUid], fromSeat: discarderSeat, calledUid: discardUid });
      state.log.push({ type: 'kong', seat: winner.seat, from: discarderSeat, tileType: T.tileType(discardUid) });
      state.currentTurn = winner.seat;
      state.turnPhase = 'discard';
      state.lastDiscard = null;
      state.pendingClaims = {};
      state.claimDeclarations = {};
      const rep = drawFromDeadWallWithFlowers(state, winner.seat);
      if (state.flowerOffer) return state;
      if (rep === null) return finishExhaustiveDraw(state);
      wp.hand.push(rep);
      wp.hand = T.sortTiles(wp.hand);
      state.lastDrawnUid = rep;
      state.justDrewFromKong = true;
      state.isLastWallTile = Math.max(0, state.wallEnd - state.wallStart) <= state.rules.ironWall;
      return state;
    }

    if (act.type === 'pong') {
      const used = wp.hand.filter(u => T.tileType(u) === T.tileType(discardUid)).slice(0, 2);
      wp.hand = wp.hand.filter(u => !used.includes(u));
      wp.melds.push({ kind: 'pong', tile: T.tileType(discardUid), uids: [...used, discardUid], fromSeat: discarderSeat, calledUid: discardUid });
      state.log.push({ type: 'pong', seat: winner.seat, from: discarderSeat, tileType: T.tileType(discardUid) });
    } else if (act.type === 'chi') {
      const used = act.useUids.slice(0, 2);
      wp.hand = wp.hand.filter(u => !used.includes(u));
      const allUids = T.sortTiles([...used, discardUid]);
      const minType = Math.min(...allUids.map(u => T.tileType(u)));
      wp.melds.push({ kind: 'chi', tile: minType, uids: allUids, fromSeat: discarderSeat, calledUid: discardUid });
      state.log.push({ type: 'chi', seat: winner.seat, from: discarderSeat, tileType: minType, uid: discardUid });
    }

    state.currentTurn = winner.seat;
    state.turnPhase = 'discard';
    state.lastDiscard = null;
    state.lastDrawnUid = null;
    state.pendingClaims = {};
    state.claimDeclarations = {};
    return state;
  }

  // ---- Plaintext Record Serialization / Restore (#ioDialog) ----
  function exportRecordText(state) {
    const payload = {
      rules: state.rules,
      seed: state.seed,
      opening: state.opening || null,
      roundWind: state.roundWind,
      dealerSeat: state.dealerSeat,
      initialDealerSeat: state.initialDealerSeat,
      streak: state.streak,
      handNumber: state.handNumber,
      scores: state.scores,
      currentTurn: state.currentTurn,
      turnPhase: state.turnPhase,
      phase: state.phase,
      wall: state.wall,
      wallStart: state.wallStart,
      wallEnd: state.wallEnd,
      players: state.players,
      ...(state.flowerOffer ? { flowerOffer: state.flowerOffer } : {}),
      lastDrawnUid: state.lastDrawnUid,
      lastDiscard: state.lastDiscard,
      pendingClaims: state.pendingClaims,
      claimDeclarations: state.claimDeclarations,
      justDrewFromKong: state.justDrewFromKong,
      isLastWallTile: state.isLastWallTile,
      isRiverBottom: state.isRiverBottom,
      turnCount: state.turnCount,
      anyMeldMade: state.anyMeldMade,
      dealerFirstDiscardDone: state.dealerFirstDiscardDone,
      log: state.log,
      result: state.result,
      seq: state.seq || 0,
      controllerEpoch: state.controllerEpoch || 0,
      processedReqIds: Array.isArray(state.processedReqIds) ? state.processedReqIds.slice(-64) : []
    };
    const header = [
      'HONGKONG-MAHJONG-RECORD v1',
      `# Hand ${state.handNumber} | Wind ${['E', 'S', 'W', 'N'][state.roundWind]} | Dealer Seat ${state.dealerSeat + 1} | Streak ${state.streak} | MinFan ${state.rules.minFan}`,
      `# Moves: ${state.log.length} | Phase: ${state.phase}`,
      JSON.stringify(payload)
    ];
    return header.join('\n');
  }

  function importRecordText(text) {
    const lines = String(text || '').trim().split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (!lines.length || !lines[0].startsWith('HONGKONG-MAHJONG-RECORD v1')) {
      throw new Error('Invalid record header (expected HONGKONG-MAHJONG-RECORD v1)');
    }
    const jsonLine = lines.find(l => l.startsWith('{'));
    if (!jsonLine) throw new Error('Missing record payload');
    let data;
    try {
      data = JSON.parse(jsonLine);
    } catch {
      throw new Error('Malformed record JSON');
    }
    if (!Array.isArray(data.players) || data.players.length !== 4 || !Array.isArray(data.wall)) {
      throw new Error('Corrupted record structure');
    }
    data.rules = normalizeRules(data.rules);
    data.seq = Number.isInteger(data.seq) ? data.seq : 0;
    data.controllerEpoch = Number.isInteger(data.controllerEpoch) ? data.controllerEpoch : 0;
    data.processedReqIds = Array.isArray(data.processedReqIds) ? data.processedReqIds.slice(-64) : [];
    data.undoStack = [];
    data.redoStack = [];
    data.cryptoProof = null;
    data.puzzleId = null;
    return data;
  }

  // ---- Curated Classic Hong Kong 13-Tile Puzzles (何切 / 做牌 / 十三么 / 防守) ----
  function pickUidsFromCodes(codes, usedSet) {
    const used = usedSet || new Set();
    const out = [];
    for (const code of codes) {
      const t = T.parseTileCode(code);
      if (t < 0) throw new Error('Bad puzzle tile code: ' + code);
      const start = t >= 34 ? 136 + (t - 34) : t * 4;
      const end = t >= 34 ? start + 1 : start + 4;
      let picked = -1;
      for (let u = start; u < end; u++) {
        if (!used.has(u)) { picked = u; break; }
      }
      if (picked < 0) throw new Error('Puzzle tile exhausted: ' + code);
      used.add(picked);
      out.push(picked);
    }
    return out;
  }

  const PUZZLES = [
    {
      id: 'hk1-heqie-hunyise',
      category: 'heqie',
      titleKey: 'pz1Title',
      descKey: 'pz1Desc',
      hand: ['1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', 'C', 'C', 'C', 'F', 'F', '3p'],
      bestDiscards: ['3p'],
      discardsBySeat: { 1: ['1s'], 2: ['9s'], 3: ['2s'] },
      roundWind: 0,
      dealerSeat: 0
    },
    {
      id: 'hk2-heqie-duidui',
      category: 'heqie',
      titleKey: 'pz2Title',
      descKey: 'pz2Desc',
      hand: ['2m', '2m', '2m', '5p', '5p', '5p', '7s', '7s', '7s', 'E', 'E', 'C', 'C', '4m'],
      bestDiscards: ['4m'],
      discardsBySeat: { 1: ['1p'], 2: ['9p'], 3: ['8m'] },
      roundWind: 0,
      dealerSeat: 0
    },
    {
      id: 'hk3-heqie-qingyise',
      category: 'heqie',
      titleKey: 'pz3Title',
      descKey: 'pz3Desc',
      hand: ['1p', '2p', '3p', '4p', '5p', '6p', '7p', '8p', '9p', '3p', '4p', '6p', '6p', '8s'],
      bestDiscards: ['8s'],
      discardsBySeat: { 1: ['N'], 2: ['W'], 3: ['S'] },
      roundWind: 0,
      dealerSeat: 0
    },
    {
      id: 'hk4-tenpai-shisanyao',
      category: 'tenpai',
      titleKey: 'pz4Title',
      descKey: 'pz4Desc',
      hand: ['1m', '9m', '1p', '9p', '1s', '9s', 'E', 'S', 'W', 'N', 'C', 'F', 'B', '5p'],
      bestDiscards: ['5p'],
      discardsBySeat: { 1: ['2m'], 2: ['3m'], 3: ['4m'] },
      roundWind: 0,
      dealerSeat: 0
    },
    {
      id: 'hk5-heqie-dragon',
      category: 'heqie',
      titleKey: 'pz5Title',
      descKey: 'pz5Desc',
      hand: ['2m', '3m', '4m', '5s', '6s', '7s', '3p', '4p', '5p', 'C', 'C', 'C', '6p', '1s'],
      bestDiscards: ['1s'],
      discardsBySeat: { 1: ['9m'], 2: ['N'], 3: ['W'] },
      roundWind: 0,
      dealerSeat: 0
    },
    {
      id: 'hk6-heqie-sanmen',
      category: 'tenpai',
      titleKey: 'pz6Title',
      descKey: 'pz6Desc',
      hand: ['2m', '3m', '4m', '5m', '6m', '7m', '8m', '3p', '4p', '5p', 'C', 'C', 'C', 'N'],
      bestDiscards: ['N'],
      discardsBySeat: { 1: ['1s'], 2: ['9s'], 3: ['1p'] },
      roundWind: 0,
      dealerSeat: 0
    },
    {
      id: 'hk7-defense-genbutsu',
      category: 'defense',
      titleKey: 'pz7Title',
      descKey: 'pz7Desc',
      hand: ['1m', '2m', '3m', '4m', '5m', '6m', '7p', '8p', '9p', '2s', '3s', '4s', '6s', 'E'],
      bestDiscards: ['E'],
      discardsBySeat: { 1: ['E', '1s', '9s', '2p', '8p'], 2: ['E', 'C', 'F'], 3: ['E', 'B'] },
      meldsBySeat: { 1: [['pong', 'C'], ['pong', 'F'], ['chi', '1m']] },
      roundWind: 0,
      dealerSeat: 1
    },
    {
      id: 'hk8-defense-dead-honor',
      category: 'defense',
      titleKey: 'pz8Title',
      descKey: 'pz8Desc',
      hand: ['1m', '2m', '3m', '4p', '5p', '6p', '2s', '3s', '4s', '6m', '7m', '8m', '5s', 'B'],
      bestDiscards: ['B'],
      discardsBySeat: { 1: ['B', 'B', '1s', '9s'], 2: ['B', 'E', 'S'], 3: ['W', 'N'] },
      meldsBySeat: { 1: [['pong', '2p'], ['pong', '3p'], ['pong', '8p']] },
      roundWind: 0,
      dealerSeat: 1
    }
  ];

  function createPuzzleState(puzzleId, baseRules) {
    const pz = PUZZLES.find(p => p.id === puzzleId);
    if (!pz) throw new Error('Unknown puzzle: ' + puzzleId);
    const rules = normalizeRules(Object.assign({}, baseRules, { withFlowers: false }));
    const used = new Set();
    const players = [0, 1, 2, 3].map(makeInitialPlayer);
    players[0].hand = T.sortTiles(pickUidsFromCodes(pz.hand, used));
    if (pz.discardsBySeat) {
      for (const [seatStr, codes] of Object.entries(pz.discardsBySeat)) {
        const s = Number(seatStr);
        const uids = pickUidsFromCodes(codes, used);
        players[s].discards = uids.map(u => ({ uid: u, claimed: false }));
      }
    }
    if (pz.meldsBySeat) {
      for (const [seatStr, specs] of Object.entries(pz.meldsBySeat)) {
        const s = Number(seatStr);
        for (const [kind, code] of specs) {
          const mt = T.parseTileCode(code);
          const mCodes = kind === 'chi'
            ? [T.tileCode(mt), T.tileCode(mt + 1), T.tileCode(mt + 2)]
            : [code, code, code];
          try {
            const uids = pickUidsFromCodes(mCodes, used);
            players[s].melds.push({ kind, tile: mt, uids, fromSeat: (s + 3) % 4 });
          } catch { /* ignore if tile exhausted */ }
        }
      }
    }

    const remaining = [];
    for (let u = 0; u < 136; u++) if (!used.has(u)) remaining.push(u);
    const shuffled = shuffleArray(remaining, createRng(pz.id.length * 997 + 42));
    let ptr = 0;
    for (let s = 1; s < 4; s++) {
      const target = 13 - players[s].melds.length * 3;
      for (let i = 0; i < target && ptr < shuffled.length; i++) players[s].hand.push(shuffled[ptr++]);
      players[s].hand = T.sortTiles(players[s].hand);
    }
    const wall = shuffled.slice(ptr);
    return {
      rules,
      seed: 42,
      roundWind: pz.roundWind || 0,
      dealerSeat: pz.dealerSeat || 0,
      initialDealerSeat: pz.dealerSeat || 0,
      streak: 0,
      handNumber: 1,
      scores: [0, 0, 0, 0],
      wall,
      wallStart: 0,
      wallEnd: wall.length,
      players,
      currentTurn: 0,
      turnPhase: 'discard',
      phase: 'playing',
      lastDrawnUid: players[0].hand[players[0].hand.length - 1],
      lastDiscard: null,
      pendingClaims: {},
      claimDeclarations: {},
      justDrewFromKong: false,
      isLastWallTile: false,
      isRiverBottom: false,
      turnCount: pz.meldsBySeat ? 9 : 3,
      anyMeldMade: Boolean(pz.meldsBySeat),
      dealerFirstDiscardDone: true,
      log: [{ type: 'puzzle', id: pz.id }],
      result: null,
      cryptoProof: null,
      puzzleId: pz.id,
      seq: 0,
      controllerEpoch: 0,
      processedReqIds: [],
      undoStack: [],
      redoStack: []
    };
  }

  const api = {
    ORPHAN_TYPES,
    TERMINAL_TYPES,
    DEFAULT_RULES,
    RULE_PRESETS,
    PUZZLES,
    wallOpening,
    validTablePoint,
    normalizeRules,
    detectPreset,
    encodeRules,
    decodeRules,
    createRng,
    shuffleArray,
    countsFromUids,
    countsFromTypes,
    cloneState,
    sanitizeStateForPlayer,
    findStandardDecompositions,
    isShisanyao,
    isJiulianBaodeng,
    canWinCounts,
    getWaitsForCounts,
    computeFlowerItems,
    scoreHand,
    computePointDeltas,
    canLegallyWin,
    getLegalChiCombos,
    getLegalClaimsForSeat,
    arbitrateClaims,
    getSelfActions,
    createNewHand,
    createPuzzleState,
    undoState,
    redoState,
    applyDiscard,
    applySelfAction,
    submitClaimDeclaration,
    exportRecordText,
    importRecordText
  };

  root.HkmjCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
