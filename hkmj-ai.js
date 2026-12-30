/*
 * Hong Kong / Cantonese 13-Tile Mahjong AI, Exact Shanten (+ Thirteen Orphans),
 * Ukeire, Min-Fan Awareness, Defense Risk (Genbutsu/Suji/Kabe + Flush/Dragon Meld Alarm),
 * and "◎ Eval" Engine.
 * Strict information isolation: AI ONLY sees makePublicView(state, seat).
 * Zero peeking at wall order or opponents' concealed hands!
 * Levels L1..L6 calibrated via Duplicate 4-seat rotation (tools/calibrate-levels.mjs).
 * Pure JS, zero external dependencies. MIT License (c) 2026 TaiOne.
 */
(function (root) {
  'use strict';

  const T = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./mahjong-tiles.js')
    : root.MahjongTiles;
  const C = (typeof module !== 'undefined' && module.exports && typeof require === 'function')
    ? require('./hkmj-core.js')
    : root.HkmjCore;

  // Strict Information Isolation Filter
  function makePublicView(state, seat) {
    const p = state.players[seat];
    return {
      seat,
      rules: Object.assign({}, state.rules),
      roundWind: state.roundWind,
      dealerSeat: state.dealerSeat,
      streak: state.streak,
      handNumber: state.handNumber,
      wallRemaining: Math.max(0, state.wallEnd - state.wallStart),
      turnCount: state.turnCount,
      turnPhase: state.turnPhase,
      currentTurn: state.currentTurn,
      lastDrawnUid: state.currentTurn === seat ? state.lastDrawnUid : null,
      lastDiscard: state.lastDiscard ? Object.assign({}, state.lastDiscard) : null,
      isLastWallTile: state.isLastWallTile,
      isRiverBottom: state.isRiverBottom,
      justDrewFromKong: state.currentTurn === seat ? state.justDrewFromKong : false,
      myHand: p.hand.slice(),
      myFlowers: p.flowers.slice(),
      myMissedWin: p.missedWin,
      players: state.players.map((pl, idx) => ({
        seat: idx,
        handCount: pl.hand.length,
        melds: pl.melds.map(m => ({
          kind: m.kind,
          tile: m.kind === 'ankan' && idx !== seat && state.phase !== 'ended' ? -1 : m.tile,
          uids: m.kind === 'ankan' ? [] : m.uids.slice(),
          fromSeat: m.fromSeat
        })),
        flowers: pl.flowers.slice(),
        discards: pl.discards.map(d => ({ uid: d.uid, claimed: d.claimed }))
      }))
    };
  }

  function getVisibleCounts(pubView) {
    const vis = new Int8Array(34);
    for (const u of pubView.myHand) {
      const t = T.tileType(u);
      if (t >= 0 && t < 34) vis[t]++;
    }
    for (const pl of pubView.players) {
      for (const d of pl.discards) {
        const t = T.tileType(d.uid);
        if (t >= 0 && t < 34) vis[t]++;
      }
      for (const m of pl.melds) {
        if (m.kind === 'ankan') {
          if (m.tile >= 0) vis[m.tile] += 4;
        } else {
          for (const u of m.uids) {
            const t = T.tileType(u);
            if (t >= 0 && t < 34) vis[t]++;
          }
        }
      }
    }
    return vis;
  }

  // ---- Fast Exact 13-Tile Standard Shanten (4 melds + 1 pair) ----
  const suitCache = new Map();

  function suitKey(arr) {
    let k = 0;
    for (let i = 0; i < 9; i++) k = k * 5 + arr[i];
    return k;
  }

  function solveSuitRaw(arr, idx, melds, taatsu, best) {
    while (idx < 9 && arr[idx] === 0) idx++;
    if (idx >= 9) {
      const prev = best[melds];
      if (prev === undefined || taatsu > prev) best[melds] = taatsu;
      return;
    }
    const c = arr[idx];
    if (c < 3) {
      const saved = arr[idx];
      arr[idx] = 0;
      solveSuitRaw(arr, idx + 1, melds, taatsu, best);
      arr[idx] = saved;
    }
    if (c >= 3) {
      arr[idx] -= 3;
      solveSuitRaw(arr, idx, melds + 1, taatsu, best);
      arr[idx] += 3;
    }
    if (idx <= 6 && arr[idx] >= 1 && arr[idx + 1] >= 1 && arr[idx + 2] >= 1) {
      arr[idx]--; arr[idx + 1]--; arr[idx + 2]--;
      solveSuitRaw(arr, idx, melds + 1, taatsu, best);
      arr[idx]++; arr[idx + 1]++; arr[idx + 2]++;
    }
    if (c >= 2) {
      arr[idx] -= 2;
      solveSuitRaw(arr, idx, melds, taatsu + 1, best);
      arr[idx] += 2;
    }
    if (idx <= 7 && arr[idx] >= 1 && arr[idx + 1] >= 1) {
      arr[idx]--; arr[idx + 1]--;
      solveSuitRaw(arr, idx, melds, taatsu + 1, best);
      arr[idx]++; arr[idx + 1]++;
    }
    if (idx <= 6 && arr[idx] >= 1 && arr[idx + 2] >= 1) {
      arr[idx]--; arr[idx + 2]--;
      solveSuitRaw(arr, idx, melds, taatsu + 1, best);
      arr[idx]++; arr[idx + 2]++;
    }
  }

  function getSuitFrontiers(arr) {
    const k = suitKey(arr);
    const cached = suitCache.get(k);
    if (cached) return cached;
    const best = {};
    solveSuitRaw(arr.slice(), 0, 0, 0, best);
    const pairs = Object.keys(best).map(m => [Number(m), best[m]]);
    if (suitCache.size < 25000) suitCache.set(k, pairs);
    return pairs;
  }

  function computeStandardShantenNoPair(counts34, targetMelds) {
    const s0 = getSuitFrontiers([counts34[0], counts34[1], counts34[2], counts34[3], counts34[4], counts34[5], counts34[6], counts34[7], counts34[8]]);
    const s1 = getSuitFrontiers([counts34[9], counts34[10], counts34[11], counts34[12], counts34[13], counts34[14], counts34[15], counts34[16], counts34[17]]);
    const s2 = getSuitFrontiers([counts34[18], counts34[19], counts34[20], counts34[21], counts34[22], counts34[23], counts34[24], counts34[25], counts34[26]]);
    let hM = 0, hT = 0;
    for (let i = 27; i < 34; i++) {
      if (counts34[i] >= 3) hM++;
      else if (counts34[i] === 2) hT++;
    }
    let bestSh = 2 * targetMelds;
    for (let i = 0; i < s0.length; i++) {
      const m0 = s0[i][0], t0 = s0[i][1];
      for (let j = 0; j < s1.length; j++) {
        const m1 = s1[j][0], t1 = s1[j][1];
        for (let k = 0; k < s2.length; k++) {
          const m = m0 + m1 + s2[k][0] + hM;
          const t = Math.min(targetMelds - m, t0 + t1 + s2[k][1] + hT);
          const sh = 2 * (targetMelds - m) - t;
          if (sh < bestSh) bestSh = sh;
        }
      }
    }
    return bestSh;
  }

  function calculateStandardShanten(counts34, openMeldsCount) {
    const targetMelds = 4 - openMeldsCount;
    if (targetMelds < 0) return 10;
    const c = Int8Array.from(counts34);
    let minSh = computeStandardShantenNoPair(c, targetMelds);
    for (let i = 0; i < 34; i++) {
      if (c[i] >= 2) {
        c[i] -= 2;
        const sh = computeStandardShantenNoPair(c, targetMelds) - 1;
        c[i] += 2;
        if (sh < minSh) minSh = sh;
      }
    }
    return minSh;
  }

  // Exact Thirteen Orphans (十三么 / 國士無雙) shanten (0 open melds only)
  function calculateShisanyaoShanten(counts34, openMeldsCount) {
    if (openMeldsCount !== 0) return 99;
    let unique = 0;
    let hasPair = 0;
    for (const t of C.ORPHAN_TYPES) {
      if (counts34[t] >= 1) {
        unique++;
        if (counts34[t] >= 2) hasPair = 1;
      }
    }
    return 13 - unique - hasPair;
  }

  function calculateShanten(counts34, openMeldsCount) {
    const std = calculateStandardShanten(counts34, openMeldsCount);
    const kokushi = calculateShisanyaoShanten(counts34, openMeldsCount);
    return Math.min(std, kokushi);
  }

  function calculateUkeire(counts34, openMeldsCount, visibleCounts) {
    const curSh = calculateShanten(counts34, openMeldsCount);
    if (curSh <= -1) return { shanten: -1, kinds: [], count: 0 };
    const kinds = [];
    let count = 0;
    const c = Int8Array.from(counts34);
    for (let t = 0; t < 34; t++) {
      const rem = Math.max(0, 4 - visibleCounts[t]);
      if (rem <= 0 || c[t] >= 4) continue;
      c[t]++;
      const nextSh = calculateShanten(c, openMeldsCount);
      c[t]--;
      if (nextSh < curSh) {
        kinds.push({ tileType: t, remaining: rem });
        count += rem;
      }
    }
    return { shanten: curSh, kinds, count };
  }

  // ---- Estimate Guaranteed & Projected Fan (crucial for HK 3-fan minFan!) ----
  function estimateGuaranteedFan(counts34, pubView) {
    const me = pubView.players[pubView.seat];
    const rules = pubView.rules;
    const seatWind = (pubView.seat - pubView.dealerSeat + 4) % 4;
    const roundWind = pubView.roundWind % 4;
    const roundWindT = 27 + roundWind;
    const seatWindT = 27 + seatWind;

    let fan = 0;
    // Flowers (when enabled & counted toward minFan)
    if (rules.withFlowers && rules.flowerCountsForMinFan) {
      const fItems = C.computeFlowerItems(pubView.myFlowers, seatWind, rules);
      for (const f of fItems) fan += f.fan;
    }

    // Confirmed value-honor triplets (dragons / round wind / seat wind)
    let dragonTrips = 0, windTrips = 0;
    for (const m of me.melds) {
      if (m.kind === 'chi') continue;
      if (m.tile >= 31 && m.tile <= 33) { fan += 1; dragonTrips++; }
      if (m.tile === roundWindT) fan += 1;
      if (m.tile === seatWindT) fan += 1;
      if (m.tile >= 27 && m.tile <= 30) windTrips++;
    }
    for (let t = 27; t < 34; t++) {
      if (counts34[t] >= 3) {
        if (t >= 31) { fan += 1; dragonTrips++; }
        if (t === roundWindT) fan += 1;
        if (t === seatWindT) fan += 1;
        if (t >= 27 && t <= 30) windTrips++;
      }
    }
    if (dragonTrips === 3) fan += 5; // Big 3 Dragons jump (8 total vs 3)
    if (windTrips >= 3) fan += 3;

    // Suit concentration (混一色 / 清一色)
    const suitCounts = [0, 0, 0, 0];
    for (let i = 0; i < 34; i++) suitCounts[T.suitOfType(i)] += counts34[i];
    for (const m of me.melds) suitCounts[T.suitOfType(m.tile)] += 3;
    const maxSuit = Math.max(suitCounts[0], suitCounts[1], suitCounts[2]);
    const totalCount = suitCounts[0] + suitCounts[1] + suitCounts[2] + suitCounts[3];
    const hasOnlyOneSuit = maxSuit + suitCounts[3] === totalCount;
    const isFullFlushNow = maxSuit === totalCount;
    const isHalfFlushNow = hasOnlyOneSuit && suitCounts[3] > 0;

    if (isFullFlushNow) fan += 7;
    else if (isHalfFlushNow) fan += 3;

    // All-triplets (對對糊)
    const openSeq = me.melds.some(m => m.kind === 'chi');
    let tripletCount = me.melds.filter(m => m.kind !== 'chi').length;
    for (let i = 0; i < 34; i++) if (counts34[i] >= 3) tripletCount++;
    if (!openSeq && tripletCount >= 4) fan += 3;

    // Menqing
    if (me.melds.every(m => m.kind === 'ankan')) fan += 1;
    return fan;
  }

  function estimateProjectedFan(counts34, pubView) {
    const me = pubView.players[pubView.seat];
    const rules = pubView.rules;
    const seatWind = (pubView.seat - pubView.dealerSeat + 4) % 4;
    const roundWind = pubView.roundWind % 4;
    const roundWindT = 27 + roundWind;
    const seatWindT = 27 + seatWind;

    let proj = 0;
    const isMenqing = me.melds.every(m => m.kind === 'ankan');
    if (isMenqing) proj += 1.0;

    if (rules.withFlowers && rules.flowerCountsForMinFan) {
      for (const f of C.computeFlowerItems(pubView.myFlowers, seatWind, rules)) proj += f.fan;
    }

    // Suit concentration bonus (混一色 / 清一色 — measured realistically for HK Mahjong)
    const suitCounts = [0, 0, 0, 0];
    for (let i = 0; i < 34; i++) suitCounts[T.suitOfType(i)] += counts34[i];
    for (const m of me.melds) suitCounts[T.suitOfType(m.tile)] += 3;
    const maxSuit = Math.max(suitCounts[0], suitCounts[1], suitCounts[2]);
    const suitedPlusHonor = maxSuit + suitCounts[3];
    if (maxSuit >= 11 && suitedPlusHonor === 13) proj += 7.0;
    else if (maxSuit >= 9 && suitedPlusHonor >= 12) proj += 3.8;
    else if (suitedPlusHonor >= 11) proj += 2.6;
    else if (suitedPlusHonor >= 9) proj += 0.9;

    // Dragon / value wind triplets & pairs
    let dragonPairs = 0, dragonTrips = 0;
    for (let t = 27; t < 34; t++) {
      const isVal = t >= 31 || t === roundWindT || t === seatWindT;
      const openM = me.melds.some(m => m.kind !== 'chi' && m.tile === t);
      if (openM) {
        if (isVal) proj += 1.0;
        if (t >= 31) dragonTrips++;
        continue;
      }
      if (counts34[t] >= 3) {
        if (isVal) proj += 1.0;
        if (t >= 31) dragonTrips++;
      } else if (counts34[t] === 2) {
        if (isVal) proj += 0.6;
        if (t >= 31) dragonPairs++;
      }
    }
    if (dragonTrips >= 2 && dragonPairs >= 1) proj += 3.0;
    if (dragonTrips >= 3) proj += 5.0;

    // Triplet / pair density (對對糊 potential)
    const openChi = me.melds.some(m => m.kind === 'chi');
    const openTri = me.melds.filter(m => m.kind !== 'chi').length;
    let trips = openTri, pairs = 0;
    for (let i = 0; i < 34; i++) {
      if (counts34[i] >= 3) trips++;
      else if (counts34[i] === 2) pairs++;
    }
    if (!openChi && trips + Math.floor(pairs / 2) >= 3) {
      proj += (trips >= 3 ? 2.6 : 1.0);
    }

    // Thirteen Orphans bonus only when genuinely realistic (>= 9 unique orphans!)
    if (me.melds.length === 0) {
      let uniqOrph = 0;
      for (const t of C.ORPHAN_TYPES) if (counts34[t] > 0) uniqOrph++;
      if (uniqOrph >= 10) proj += 12;
      else if (uniqOrph >= 9) proj += 6.5;
    }

    // Pinghu potential
    if (!openChi && trips === 0 && suitCounts[3] === 0 && isMenqing) proj += 0.5;

    return Number(proj.toFixed(1));
  }

  // ---- Defense Risk Estimator (+ Flush / Dragon Meld Alarm for HK 包牌/大牌!) ----
  function estimateDanger(tileType, pubView) {
    const vis = getVisibleCounts(pubView);
    const visCount = vis[tileType];
    const seat = pubView.seat;
    const tags = [];
    let maxOppDanger = 0;

    for (const pl of pubView.players) {
      if (pl.seat === seat) continue;
      const riverTypes = pl.discards.map(d => T.tileType(d.uid));
      const isGenbutsu = riverTypes.includes(tileType);
      const isDealer = pl.seat === pubView.dealerSeat;
      const melds = pl.melds.length;
      const riverLen = pl.discards.length;

      // Detect HK Flush / Big 3 Dragons open-meld threat
      let flushSuit = -1;
      if (melds >= 2) {
        const suitM = [0, 0, 0];
        let honorM = 0;
        let dragonM = 0;
        for (const m of pl.melds) {
          const su = T.suitOfType(m.tile);
          if (su <= 2) suitM[su]++;
          else { honorM++; if (m.tile >= 31) dragonM++; }
        }
        for (let s = 0; s < 3; s++) {
          if (suitM[s] >= 2 && suitM[(s + 1) % 3] === 0 && suitM[(s + 2) % 3] === 0) {
            flushSuit = s;
          }
        }
        if (dragonM >= 2 && tileType >= 31 && !tags.includes('baoDanger')) tags.push('baoDanger');
      }

      let threat = 0.08;
      if (melds >= 3) threat = 0.80;
      else if (melds === 2) threat = 0.48;
      else if (riverLen >= 11) threat = 0.58;
      else if (riverLen >= 8) threat = 0.36;
      else if (riverLen >= 5) threat = 0.18;
      if (isDealer && threat >= 0.35) threat = Math.min(1.0, threat + 0.12);

      if (isGenbutsu) {
        if (!tags.includes('genbutsu')) tags.push('genbutsu');
        continue;
      }

      if (flushSuit >= 0 && (T.suitOfType(tileType) === flushSuit || tileType >= 27)) {
        threat = Math.min(1.0, threat + 0.25);
        if (!tags.includes('flushThreat')) tags.push('flushThreat');
      }
      if (isDealer && threat >= 0.48 && !tags.includes('dealerThreat')) tags.push('dealerThreat');

      let base = 42;
      if (tileType >= 27) {
        if (visCount >= 4) { base = 1; if (!tags.includes('deadHonor')) tags.push('deadHonor'); }
        else if (visCount === 3) { base = 5; if (!tags.includes('deadHonor')) tags.push('deadHonor'); }
        else if (visCount === 2) base = 18;
        else if (visCount === 1) { base = 36; if (riverLen >= 8 && !tags.includes('liveHonor')) tags.push('liveHonor'); }
        else { base = 56; if (riverLen >= 6 && !tags.includes('liveHonor')) tags.push('liveHonor'); }
      } else {
        const r = tileType % 9;
        const baseSuit = tileType - r;
        if (r === 0 || r === 8) base = 24;
        else if (r === 1 || r === 7) base = 35;
        else if (r === 2 || r === 6) base = 45;
        else base = 52;

        const sujiLeft = r >= 3 && riverTypes.includes(baseSuit + r - 3);
        const sujiRight = r <= 5 && riverTypes.includes(baseSuit + r + 3);
        if ((r <= 2 && sujiRight) || (r >= 6 && sujiLeft) || (sujiLeft && sujiRight)) {
          base *= 0.42;
          if (!tags.includes('suji')) tags.push('suji');
        } else if (sujiLeft || sujiRight) {
          base *= 0.72;
          if (!tags.includes('suji')) tags.push('suji');
        }

        const adjBlocks = [];
        if (r >= 1 && vis[baseSuit + r - 1] >= 4) adjBlocks.push('left');
        if (r <= 7 && vis[baseSuit + r + 1] >= 4) adjBlocks.push('right');
        if (adjBlocks.length >= 2) { base *= 0.25; if (!tags.includes('kabe')) tags.push('kabe'); }
        else if (adjBlocks.length === 1) { base *= 0.65; if (!tags.includes('kabe')) tags.push('kabe'); }
      }

      const d = Math.round(Math.min(100, base * (0.45 + threat * 1.15)));
      if (d > maxOppDanger) maxOppDanger = d;
    }

    const level = maxOppDanger <= 5 ? 'safe'
      : maxOppDanger <= 24 ? 'low'
      : maxOppDanger <= 50 ? 'mid' : 'high';
    return { score: maxOppDanger, level, tags };
  }

  // ---- Evaluate All Discard Candidates ("◎ 評估" + AI Decision Core) ----
  function evaluateDiscards(pubView, level) {
    const lv = Math.max(1, Math.min(6, Number(level) || 6));
    const me = pubView.players[pubView.seat];
    const vis = getVisibleCounts(pubView);
    const counts = C.countsFromUids(pubView.myHand || []);
    const openMelds = me.melds.length;
    const minFan = pubView.rules.minFan;
    const myShantenBefore = calculateShanten(counts, openMelds);
    // In three-fan games, avoid racing toward an ineligible mixed hand.
    const flushSuit = lv === 6 && minFan === 3 && estimateGuaranteedFan(counts, pubView) < minFan
      ? halfFlushSuit(counts, me.melds) : -1;

    let maxThreat = 0;
    for (const pl of pubView.players) {
      if (pl.seat === pubView.seat) continue;
      if (pl.melds.length >= 3) maxThreat = Math.max(maxThreat, 0.80);
      else if (pl.melds.length === 2) maxThreat = Math.max(maxThreat, 0.48);
      else if (pl.discards.length >= 11) maxThreat = Math.max(maxThreat, 0.58);
    }

    const candidates = [];
    const seen = new Set();
    const myHand = pubView.myHand;

    for (const uid of myHand) {
      const t = T.tileType(uid);
      if (seen.has(t)) continue;
      seen.add(t);
      const sampleUid = (pubView.lastDrawnUid != null && T.tileType(pubView.lastDrawnUid) === t && myHand.includes(pubView.lastDrawnUid))
        ? pubView.lastDrawnUid
        : uid;

      counts[t]--;
      const uk = calculateUkeire(counts, openMelds, vis);
      const projFan = estimateProjectedFan(counts, pubView);
      const guarFan = estimateGuaranteedFan(counts, pubView);
      const danger = estimateDanger(t, pubView);
      counts[t]++;

      const shPenalty = uk.shanten * 1000;
      const ukeireGain = uk.count * (lv >= 3 ? 16 : 8);

      // Min-Fan Awareness balanced strictly with speed (2-ply quality on L6):
      // Early hands focus on shanten + ukeire; gently favor real value sources (dragon/wind/flush)
      // and ensure tenpai waits actually satisfy minFan!
      let fanGain = 0;
      if (lv >= 4) {
        const needsFan = minFan > 0 && guarFan < minFan;
        const fanWeight = needsFan ? (minFan >= 3 ? (uk.shanten === 0 ? 38 : 11) : 8) : 9;
        fanGain = projFan * fanWeight;
        // At tenpai in minFan>=3 mode, heavily penalize un-winnable dead shapes (e.g. open 0-fan chicken hand)
        if (needsFan && uk.shanten === 0 && projFan < minFan - 0.5) {
          fanGain -= 340;
        }
      }

      // Only fold seriously when an opponent has a genuine open-hand threat (3 melds or very late river)
      const activeThreat = Math.max(0, maxThreat - 0.58);
      const hasMajorDanger = danger.tags.includes('baoDanger') || danger.tags.includes('flushThreat');
      const dangerWeight = lv >= 6
        ? (uk.shanten === 0 ? 0.14 : uk.shanten === 1 ? 0.52 : 1.65) * (activeThreat * 1.45 + (hasMajorDanger ? 0.45 : 0))
        : lv >= 5
          ? (uk.shanten === 0 ? 0.12 : uk.shanten === 1 ? 0.40 : 1.3) * (activeThreat * 1.2)
          : lv >= 4
            ? 0.08 * activeThreat
            : 0;
      const dangerPenalty = danger.score * dangerWeight;

      const isValHonor = t >= 31 || t === 27 + (pubView.roundWind % 4) || t === 27 + ((pubView.seat - pubView.dealerSeat + 4) % 4);
      const flexDiscardBonus = (lv >= 6)
        ? (t >= 27 ? (isValHonor ? 0.5 : 5.5) : (t % 9 === 0 || t % 9 === 8 ? 3.2 : (t % 9 === 1 || t % 9 === 7 ? 1.0 : 0)))
        : (lv >= 5 && t >= 27 && !isValHonor ? 2.5 : 0);

      // L6 2-ply lookahead: evaluate exact resulting tenpai wait count & winnability!
      let nextQual = 0;
      if (lv >= 6 && uk.shanten === 1 && uk.count > 0 && uk.kinds.length <= 12) {
        const tmp = Int8Array.from(counts);
        for (const w of uk.kinds) {
          tmp[w.tileType]++;
          let bestWaitCnt = 0;
          for (let d = 0; d < 34; d++) {
            if (tmp[d] <= 0) continue;
            tmp[d]--;
            const waits = C.getWaitsForCounts(tmp, openMelds);
            let wc = 0;
            for (const wt of waits) wc += Math.max(0, 4 - vis[wt]);
            if (wc > bestWaitCnt) bestWaitCnt = wc;
            tmp[d]++;
          }
          tmp[w.tileType]--;
          nextQual += w.remaining * (bestWaitCnt * 0.55);
        }
      } else if (lv >= 6 && uk.shanten === 2 && uk.count > 0) {
        for (const w of uk.kinds) {
          const wt = w.tileType;
          if (wt < 27) {
            const wr = wt % 9;
            nextQual += (wr >= 2 && wr <= 6 ? 1.1 : 0.45) * w.remaining;
          } else {
            nextQual += 0.3 * w.remaining;
          }
        }
      }

      // Bonus for winning tenpai wait width with guaranteed minFan (L6)
      let tenpaiBonus = 0;
      if (lv >= 6 && uk.shanten === 0 && uk.count > 0) {
        tenpaiBonus = (guarFan >= minFan || projFan >= minFan - 0.5 ? 25 : 0) + uk.count * 6;
      }

      let ev = -shPenalty + ukeireGain + fanGain + flexDiscardBonus + nextQual * 0.9 + tenpaiBonus - dangerPenalty;
      if (flushSuit >= 0 && T.suitOfType(t) < 3 && T.suitOfType(t) !== flushSuit && !hasMajorDanger) {
        ev += 1300; // Can trade one shanten for a feasible three-fan suit.
      }
      let advice = 'balance';
      if (maxThreat >= 0.80 && hasMajorDanger && uk.shanten >= 2 && danger.level === 'safe') {
        advice = 'fold';
        if (lv >= 5) ev += 360;
      } else if (uk.shanten === 0 && (minFan === 0 || projFan >= minFan - 0.5)) {
        advice = 'push';
      } else if (minFan >= 3 && guarFan < minFan && projFan >= minFan + 1) {
        advice = 'buildFan';
      } else if (maxThreat >= 0.80 && hasMajorDanger && uk.shanten >= 2 && danger.level === 'high') {
        advice = 'fold';
      } else if (uk.shanten <= 1 && danger.level !== 'high') {
        advice = 'push';
      }

      candidates.push({
        tileType: t,
        sampleUid,
        legal: true,
        shanten: uk.shanten,
        ukeireKinds: uk.kinds.length,
        ukeireCount: uk.count,
        waits: uk.kinds,
        projectedFan: Math.min(pubView.rules.maxFan, Math.round(projFan * 10) / 10),
        guaranteedFan: guarFan,
        riskScore: danger.score,
        riskLevel: danger.level,
        riskTags: danger.tags,
        advice,
        ev: Number(ev.toFixed(1))
      });
    }

    candidates.sort((a, b) => b.ev - a.ev);
    return {
      shanten: myShantenBefore,
      maxThreat: Number(maxThreat.toFixed(2)),
      posture: (maxThreat >= 0.75 && myShantenBefore >= 2) ? 'fold' : (myShantenBefore <= 0 ? 'push' : 'balance'),
      candidates
    };
  }

  // ---- AI Decision Selectors (L1..L6) ----
  function pickDiscard(pubView, level, rng) {
    const lv = Math.max(1, Math.min(6, Number(level) || 3));
    const r = rng || Math.random;
    const evalRes = evaluateDiscards(pubView, lv);
    const legal = evalRes.candidates;
    if (legal.length === 0) return pubView.myHand[0];

    if (lv === 1) {
      if (r() < 0.52) return legal[Math.floor(r() * legal.length)].sampleUid;
      const top = legal.slice(0, Math.min(4, legal.length));
      return top[Math.floor(r() * top.length)].sampleUid;
    }
    if (lv === 2) {
      if (r() < 0.26) {
        const top = legal.slice(0, Math.min(3, legal.length));
        return top[Math.floor(r() * top.length)].sampleUid;
      }
      return legal[0].sampleUid;
    }
    if (lv === 3) {
      // Pure shanten + Ukeire efficiency (0% illegal wins handled by core!)
      const pure = legal.slice().sort((a, b) => (a.shanten - b.shanten) || (b.ukeireCount - a.ukeireCount));
      return pure[0].sampleUid;
    }
    return legal[0].sampleUid;
  }

  function chooseSelfAction(pubView, selfActions, level, rng) {
    const lv = Math.max(1, Math.min(6, Number(level) || 3));
    const r = rng || Math.random;
    const flower = selfActions.find(a => a.type === 'flowerWin');
    if (flower) return flower;
    const zimo = selfActions.find(a => a.type === 'zimo');
    if (zimo) return zimo;

    const kongAct = selfActions.find(a => a.type === 'ankan' || a.type === 'kakan');
    if (kongAct) {
      const counts = C.countsFromUids(pubView.myHand);
      const mySh = calculateShanten(counts, pubView.players[pubView.seat].melds.length);
      if (lv <= 2) {
        if (r() < 0.65) return kongAct;
      } else {
        const nextC = Int8Array.from(counts);
        if (kongAct.type === 'ankan') nextC[kongAct.tileType] = 0;
        else nextC[kongAct.tileType] -= 1;
        const nextSh = calculateShanten(nextC, pubView.players[pubView.seat].melds.length + 1);
        if (nextSh <= mySh) return kongAct;
      }
    }
    return null;
  }

  function halfFlushSuit(counts, melds) {
    const sizes = [0, 0, 0, 0];
    for (let i = 0; i < 34; i++) sizes[T.suitOfType(i)] += counts[i];
    for (const m of melds) sizes[T.suitOfType(m.tile)] += 3;
    const suit = sizes.indexOf(Math.max(...sizes.slice(0, 3)));
    const compatible = melds.every(m => [3, suit].includes(T.suitOfType(m.tile)));
    return compatible && sizes[suit] >= 6 && sizes[suit] + sizes[3] >= 9 ? suit : -1;
  }

  function chooseClaim(pubView, legalClaims, level, rng) {
    const lv = Math.max(1, Math.min(6, Number(level) || 3));
    const r = rng || Math.random;
    const hu = legalClaims.find(c => c.type === 'hu');
    if (hu) return hu; // Always claim legal winning hand (already filtered by minFan!)

    if (lv === 1) {
      if (r() < 0.45 && legalClaims.length) return legalClaims[Math.floor(r() * legalClaims.length)];
      return { type: 'pass' };
    }

    const me = pubView.players[pubView.seat];
    const counts = C.countsFromUids(pubView.myHand);
    const vis = getVisibleCounts(pubView);
    const openBefore = me.melds.length;
    const shBefore = calculateShanten(counts, openBefore);
    const minFan = pubView.rules.minFan;
    const guarBefore = estimateGuaranteedFan(counts, pubView);
    const roundWindT = 27 + (pubView.roundWind % 4);
    const seatWindT = 27 + ((pubView.seat - pubView.dealerSeat + 4) % 4);
    const oppThreat = pubView.players.some(pl => pl.seat !== pubView.seat && pl.melds.length >= 3);

    // Check dominant suit for flush preservation
    const suitCounts = [0, 0, 0, 0];
    for (let i = 0; i < 34; i++) suitCounts[T.suitOfType(i)] += counts[i];
    for (const m of me.melds) suitCounts[T.suitOfType(m.tile)] += 3;
    const domSuit = suitCounts[0] >= suitCounts[1] && suitCounts[0] >= suitCounts[2] ? 0
      : suitCounts[1] >= suitCounts[2] ? 1 : 2;
    const goingFlush = suitCounts[domSuit] + suitCounts[3] >= 10;

    let bestClaim = { type: 'pass' };
    let bestScore = 0;

    for (const cl of legalClaims) {
      if (cl.type === 'pass') continue;
      const isValueHonor = cl.tileType >= 31 || cl.tileType === roundWindT || cl.tileType === seatWindT;
      const clSuit = T.suitOfType(cl.tileType);

      // Min-Fan Awareness: keep chi/pong fast when it genuinely reaches minFan
      // (already holds flowers/honors/flush/pinghu potential, or already 1-shanten -> tenpai)
      if (lv >= 4 && minFan >= 3 && guarBefore < minFan) {
        if (lv === 6 && minFan === 3) {
          const target = halfFlushSuit(counts, me.melds);
          if (target >= 0 && clSuit < 3 && clSuit !== target) continue;
          if (target < 0 && cl.type === 'chi') continue;
        }
        if (cl.type === 'pong' && goingFlush && clSuit !== domSuit && clSuit <= 2) {
          continue;
        }
      }

      const nextC = Int8Array.from(counts);
      if (cl.type === 'kong') {
        nextC[cl.tileType] -= 3;
        if (oppThreat && lv >= 5) continue;
      } else if (cl.type === 'pong') {
        nextC[cl.tileType] -= 2;
      } else if (cl.type === 'chi') {
        for (const u of cl.useUids) nextC[T.tileType(u)]--;
      } else continue;

      let shAfter = calculateShanten(nextC, openBefore + 1);
      if (cl.type === 'pong' || cl.type === 'chi') {
        let minD = 99;
        for (let t = 0; t < 34; t++) {
          if (nextC[t] <= 0) continue;
          nextC[t]--;
          const dSh = calculateShanten(nextC, openBefore + 1);
          nextC[t]++;
          if (dSh < minD) minD = dSh;
        }
        shAfter = minD;
      }

      const gain = shBefore - shAfter;
      if (lv === 2) {
        if (gain >= 0 && r() < 0.5) { bestClaim = cl; break; }
      } else if (lv === 3) {
        if (gain > bestScore || (gain === 0 && isValueHonor && cl.type !== 'chi')) {
          bestScore = gain + (isValueHonor ? 0.2 : 0);
          bestClaim = cl;
        }
      } else {
        let score = gain * 100;
        if (isValueHonor && cl.type !== 'chi') score += 170;
        if (goingFlush && (clSuit === domSuit || clSuit === 3)) score += 75;
        if (shAfter <= 0) score += 90;
        else if (cl.type === 'chi' && minFan >= 3 && guarBefore === 0 && !goingFlush && me.melds.length === 0) {
          score -= 55;
        }
        if (lv >= 5 && (cl.type === 'pong' || cl.type === 'chi') && shAfter < shBefore) {
          let bestUk = 0;
          for (let t = 0; t < 34; t++) {
            if (nextC[t] <= 0) continue;
            nextC[t]--;
            const uk = calculateUkeire(nextC, openBefore + 1, vis);
            nextC[t]++;
            if (uk.shanten === shAfter && uk.count > bestUk) bestUk = uk.count;
          }
          score += bestUk * 1.5;
        }
        if (oppThreat && shAfter >= 2 && lv >= 5) score -= 70;

        if (score >= 70 && score > bestScore) {
          bestScore = score;
          bestClaim = cl;
        }
      }
    }
    return bestClaim;
  }

  function evaluateHand(pubView, level) {
    return evaluateDiscards(pubView, level || 6);
  }

  const api = {
    makePublicView,
    getVisibleCounts,
    calculateStandardShanten,
    calculateShisanyaoShanten,
    calculateShanten,
    calculateUkeire,
    estimateGuaranteedFan,
    estimateProjectedFan,
    estimateDanger,
    evaluateDiscards,
    evaluateHand,
    pickDiscard,
    chooseSelfAction,
    chooseClaim
  };

  root.HkmjAI = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
