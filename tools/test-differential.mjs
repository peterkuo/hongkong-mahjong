// Gate 1: Independent Reference Model Differential Test for Hong Kong 13-Tile Mahjong
// Does NOT share winning-decomposition or fan-scoring logic with hkmj-core.js.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const T = require('../mahjong-tiles.js');
const C = require('../hkmj-core.js');

const rng = C.createRng(20261225);

// Independent reference validator for 4-meld+1-pair & Thirteen Orphans
function refCanDecomposeMelds(counts, rem) {
  if (rem === 0) return counts.every(v => v === 0);
  let i = counts.findIndex(v => v > 0);
  if (i < 0) return false;
  if (counts[i] >= 3) {
    counts[i] -= 3;
    const ok = refCanDecomposeMelds(counts, rem - 1);
    counts[i] += 3;
    if (ok) return true;
  }
  if (i < 27 && i % 9 <= 6 && counts[i + 1] > 0 && counts[i + 2] > 0) {
    counts[i]--; counts[i + 1]--; counts[i + 2]--;
    const ok = refCanDecomposeMelds(counts, rem - 1);
    counts[i]++; counts[i + 1]++; counts[i + 2]++;
    if (ok) return true;
  }
  return false;
}

function refCanWin13(counts, openCount) {
  const sum = counts.reduce((a, b) => a + b, 0);
  const need = 4 - openCount;
  if (sum !== need * 3 + 2 || counts.some(v => v < 0 || v > 4)) return false;
  if (openCount === 0) {
    const orphans = new Set([0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33]);
    let hasPair = false, okOrph = true;
    for (let i = 0; i < 34; i++) {
      if (!orphans.has(i) && counts[i] !== 0) { okOrph = false; break; }
      if (orphans.has(i)) {
        if (counts[i] === 0 || counts[i] > 2) { okOrph = false; break; }
        if (counts[i] === 2) { if (hasPair) { okOrph = false; break; } hasPair = true; }
      }
    }
    if (okOrph && hasPair) return true;
  }
  for (let p = 0; p < 34; p++) {
    if (counts[p] >= 2) {
      counts[p] -= 2;
      const ok = refCanDecomposeMelds(counts, need);
      counts[p] += 2;
      if (ok) return true;
    }
  }
  return false;
}

function randInt(n) { return Math.floor(rng() * n); }

function makeRandomWinningCounts() {
  for (let attempt = 0; attempt < 200; attempt++) {
    const c = Array(34).fill(0);
    let ok = true;
    for (let m = 0; m < 4; m++) {
      if (rng() < 0.35) {
        const t = randInt(34);
        if (c[t] + 3 > 4) { ok = false; break; }
        c[t] += 3;
      } else {
        const suit = randInt(3);
        const r = randInt(7);
        const base = suit * 9 + r;
        if (c[base] + 1 > 4 || c[base + 1] + 1 > 4 || c[base + 2] + 1 > 4) { ok = false; break; }
        c[base]++; c[base + 1]++; c[base + 2]++;
      }
    }
    if (!ok) continue;
    const p = randInt(34);
    if (c[p] + 2 > 4) continue;
    c[p] += 2;
    return c;
  }
  throw new Error('Could not generate random winning hand');
}

let checks = 0;
let mismatches = 0;

// 1. 1200 random winning & mutated non-winning hands differential check
for (let i = 0; i < 600; i++) {
  const winC = makeRandomWinningCounts();
  assert.equal(C.canWinCounts(Int8Array.from(winC), 0), true);
  assert.equal(refCanWin13(winC.slice(), 0), true);
  checks++;

  // Mutate one tile randomly and verify strict equivalence
  const mut = winC.slice();
  const nonZero = mut.map((v, idx) => v > 0 ? idx : -1).filter(x => x >= 0);
  const from = nonZero[randInt(nonZero.length)];
  const to = randInt(34);
  if (mut[to] < 4) {
    mut[from]--; mut[to]++;
    const actual = C.canWinCounts(Int8Array.from(mut), 0);
    const expected = refCanWin13(mut.slice(), 0);
    if (actual !== expected) mismatches++;
    checks++;
  }
}

const uidsOf = codes => {
  const used = new Set();
  return codes.map(code => {
    const t = T.parseTileCode(code);
    const start = t >= 34 ? 136 + (t - 34) : t * 4;
    for (let u = start; u < start + (t >= 34 ? 1 : 4); u++) {
      if (!used.has(u)) { used.add(u); return u; }
    }
    throw new Error('Exhausted ' + code);
  });
};
const typesOf = codes => codes.map(c => T.parseTileCode(c));

const hasKey = (res, k) => res.items.some(i => i.key === k);
const R_NOFL = C.normalizeRules({ withFlowers: false, minFan: 0, maxFan: 13 });
const R_FL3 = C.normalizeRules({ withFlowers: true, minFan: 3, maxFan: 13, flowerCountsForMinFan: true });
const R_FL3_STRICT = C.normalizeRules({ withFlowers: true, minFan: 3, maxFan: 13, flowerCountsForMinFan: false });

// 2. Authentic Hong Kong Fan Table edge-case suite
// 2a. 雞糊 (0 fan allowed vs rejected in 3-fan mode)
{
  const ht = typesOf(['1m', '2m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', '2m', '2m', '2s', '2s', '2s']);
  const open = [{ kind: 'pong', tile: T.parseTileCode('2s'), fromSeat: 1 }];
  const sub = ht.slice(0, 11);
  const r0 = C.scoreHand({ handTypes: sub, openMelds: open, flowers: [], winTileType: T.parseTileCode('2m'), isZimo: false, seat: 0, dealerSeat: 0, roundWind: 0, rules: R_NOFL });
  assert.equal(r0.fan, 0); assert.equal(r0.meetsMinFan, true); assert.ok(hasKey(r0, 'jihu')); checks++;
  const r3 = C.scoreHand({ handTypes: sub, openMelds: open, flowers: [], winTileType: T.parseTileCode('2m'), isZimo: false, seat: 0, dealerSeat: 0, roundWind: 0, rules: Object.assign({}, R_NOFL, { minFan: 3 }) });
  assert.equal(r3.meetsMinFan, false); checks++;
}

// 2b. 平糊 (1) + 門前清 (1) + 自摸 (1) = 3 fan (meets 3-fan min!)
{
  const ht = typesOf(['1m', '2m', '3m', '4m', '5m', '6m', '2p', '3p', '4p', '6s', '7s', '8s', '9p', '9p']);
  const r = C.scoreHand({ handTypes: ht, openMelds: [], flowers: [], winTileType: T.parseTileCode('9p'), isZimo: true, seat: 0, dealerSeat: 0, roundWind: 0, rules: Object.assign({}, R_NOFL, { minFan: 3 }) });
  assert.equal(r.fan, 3); assert.equal(r.meetsMinFan, true);
  assert.ok(hasKey(r, 'pinghu') && hasKey(r, 'menqing') && hasKey(r, 'zimo')); checks++;
}

// 2c. 花牌：無花 (1) / 正花 (1) / 一台花 (2) / 八仙過海 (8) + flowerCountsForMinFan=false
{
  const base = typesOf(['1m', '2m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', '5m', '5m']);
  const open = [{ kind: 'pong', tile: T.parseTileCode('2s'), fromSeat: 1 }];
  const rNoF = C.scoreHand({ handTypes: base, openMelds: open, flowers: [], winTileType: T.parseTileCode('5m'), isZimo: false, seat: 0, dealerSeat: 0, roundWind: 0, rules: R_FL3 });
  assert.ok(hasKey(rNoF, 'noFlower')); assert.equal(rNoF.fan, 1); assert.equal(rNoF.meetsMinFan, false); checks++;

  const seatFl = C.scoreHand({ handTypes: base, openMelds: open, flowers: [136, 140], winTileType: T.parseTileCode('5m'), isZimo: false, seat: 0, dealerSeat: 0, roundWind: 0, rules: R_FL3 }); // 春+梅 = 2 正花
  assert.equal(seatFl.fan, 2); checks++;

  const oneSet = C.scoreHand({ handTypes: base, openMelds: open, flowers: [136, 137, 138, 139], winTileType: T.parseTileCode('5m'), isZimo: false, seat: 0, dealerSeat: 0, roundWind: 0, rules: R_FL3 }); // 春夏秋冬一台花=2
  assert.ok(hasKey(oneSet, 'oneSetFlower')); assert.equal(oneSet.fan, 2); assert.equal(hasKey(oneSet, 'seatFlower'), false); checks++;

  const strict = C.scoreHand({ handTypes: base, openMelds: open, flowers: [136, 137, 138, 139], winTileType: T.parseTileCode('5m'), isZimo: true, seat: 0, dealerSeat: 0, roundWind: 0, rules: R_FL3_STRICT });
  assert.equal(strict.fan, 3); assert.equal(strict.nonFlowerFan, 1); assert.equal(strict.meetsMinFan, false); checks++;

  const eightF = C.scoreHand({ handTypes: base, openMelds: open, flowers: [136, 137, 138, 139, 140, 141, 142, 143], winTileType: T.parseTileCode('5m'), isZimo: false, seat: 0, dealerSeat: 0, roundWind: 0, rules: R_FL3_STRICT });
  assert.ok(hasKey(eightF, 'eightFlowers')); assert.equal(eightF.fan, 8); assert.equal(eightF.meetsMinFan, true); checks++;
}

// 2d. 圈風+門風雙東 (2) + 三元牌 (1) = 3 fan
{
  const ht = typesOf(['E', 'E', 'E', 'C', 'C', 'C', '1m', '2m', '3m', '5p', '5p']);
  const open = [{ kind: 'chi', tile: T.parseTileCode('4s'), fromSeat: 3 }];
  const r = C.scoreHand({ handTypes: ht, openMelds: open, flowers: [], winTileType: T.parseTileCode('5p'), isZimo: false, seat: 0, dealerSeat: 0, roundWind: 0, rules: R_NOFL });
  assert.ok(hasKey(r, 'roundWind') && hasKey(r, 'seatWind') && hasKey(r, 'sanyuan'));
  assert.equal(r.fan, 3); checks++;
}

// 2e. 對對糊 (3) / 混一色 (3) / 花么九 (4) / 小三元 (5) / 清一色 (7) / 大三元 (8) / 坎坎糊 (8)
{
  const dd = typesOf(['2m', '2m', '2m', '5p', '5p', '5p', '8s', '8s', '8s', '3m', '3m']);
  const rDD = C.scoreHand({ handTypes: dd, openMelds: [{ kind: 'pong', tile: T.parseTileCode('S'), fromSeat: 1 }], flowers: [], winTileType: T.parseTileCode('3m'), isZimo: false, seat: 0, dealerSeat: 0, roundWind: 0, rules: R_NOFL });
  assert.ok(hasKey(rDD, 'duiduihu')); assert.equal(rDD.fan, 3); checks++;

  const hy = typesOf(['1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m', 'N', 'N']);
  const rHY = C.scoreHand({ handTypes: hy, openMelds: [{ kind: 'pong', tile: T.parseTileCode('W'), fromSeat: 1 }], flowers: [], winTileType: T.parseTileCode('N'), isZimo: false, seat: 0, dealerSeat: 0, roundWind: 0, rules: R_NOFL });
  assert.ok(hasKey(rHY, 'hunyise')); assert.equal(rHY.fan, 3); checks++;

  const hyj = typesOf(['1m', '1m', '1m', '9m', '9m', '9m', '1p', '1p', '1p', 'S', 'S']);
  const rHYJ = C.scoreHand({ handTypes: hyj, openMelds: [{ kind: 'pong', tile: T.parseTileCode('W'), fromSeat: 1 }], flowers: [], winTileType: T.parseTileCode('S'), isZimo: false, seat: 0, dealerSeat: 0, roundWind: 0, rules: R_NOFL });
  assert.ok(hasKey(rHYJ, 'huayaojiu') && !hasKey(rHYJ, 'duiduihu')); assert.equal(rHYJ.fan, 4); checks++;

  const xsy = typesOf(['C', 'C', 'C', 'F', 'F', 'F', 'B', 'B', '2m', '3m', '4m']);
  const rXSY = C.scoreHand({ handTypes: xsy, openMelds: [{ kind: 'chi', tile: T.parseTileCode('5p'), fromSeat: 3 }], flowers: [], winTileType: T.parseTileCode('B'), isZimo: false, seat: 0, dealerSeat: 0, roundWind: 0, rules: R_NOFL });
  assert.ok(hasKey(rXSY, 'xiaosanyuan') && !hasKey(rXSY, 'sanyuan')); assert.equal(rXSY.fan, 5); checks++;

  const qys = typesOf(['1p', '2p', '3p', '4p', '5p', '6p', '7p', '8p', '9p', '5p', '5p']);
  const rQYS = C.scoreHand({ handTypes: qys, openMelds: [{ kind: 'chi', tile: T.parseTileCode('2p'), fromSeat: 3 }], flowers: [], winTileType: T.parseTileCode('5p'), isZimo: false, seat: 0, dealerSeat: 0, roundWind: 0, rules: R_NOFL });
  assert.ok(hasKey(rQYS, 'qingyise') && hasKey(rQYS, 'pinghu') && !hasKey(rQYS, 'hunyise')); assert.equal(rQYS.fan, 8); checks++;

  const dsy = typesOf(['C', 'C', 'C', 'F', 'F', 'F', 'B', 'B', 'B', '3m', '3m']);
  const rDSY = C.scoreHand({ handTypes: dsy, openMelds: [{ kind: 'chi', tile: T.parseTileCode('4p'), fromSeat: 3 }], flowers: [], winTileType: T.parseTileCode('3m'), isZimo: false, seat: 0, dealerSeat: 0, roundWind: 0, rules: R_NOFL });
  assert.ok(hasKey(rDSY, 'dasanyuan') && !hasKey(rDSY, 'sanyuan')); assert.equal(rDSY.fan, 8); checks++;

  const kk = typesOf(['2m', '2m', '2m', '5p', '5p', '5p', '8s', '8s', '8s', '3p', '3p', '3p', '7m', '7m']);
  const rKK = C.scoreHand({ handTypes: kk, openMelds: [], flowers: [], winTileType: T.parseTileCode('7m'), isZimo: true, seat: 0, dealerSeat: 0, roundWind: 0, rules: R_NOFL });
  assert.ok(hasKey(rKK, 'kankanhu') && !hasKey(rKK, 'duiduihu') && !hasKey(rKK, 'menqing')); checks++;
}

// 2f. 例牌：小四喜 (6)、字一色 (10)、清么九 (10)、九子連環 (10)、大四喜 (13)、十三么 (13)、天/地/人糊
{
  const xsx = typesOf(['E', 'E', 'E', 'S', 'S', 'S', 'W', 'W', 'W', 'N', 'N']);
  const rXSX = C.scoreHand({ handTypes: xsx, openMelds: [{ kind: 'chi', tile: T.parseTileCode('2m'), fromSeat: 3 }], flowers: [], winTileType: T.parseTileCode('N'), isZimo: false, seat: 1, dealerSeat: 0, roundWind: 1, rules: R_NOFL });
  assert.ok(hasKey(rXSX, 'xiaosixi') && !hasKey(rXSX, 'roundWind')); checks++;

  const zys = typesOf(['E', 'E', 'E', 'S', 'S', 'S', 'C', 'C', 'C', 'F', 'F', 'F', 'B', 'B']);
  const rZYS = C.scoreHand({ handTypes: zys, openMelds: [], flowers: [], winTileType: T.parseTileCode('B'), isZimo: true, seat: 0, dealerSeat: 0, roundWind: 0, rules: R_NOFL });
  assert.ok(hasKey(rZYS, 'ziyise')); assert.equal(rZYS.fan, 13); assert.equal(rZYS.capped, true); checks++;

  const qyj = typesOf(['1m', '1m', '1m', '9m', '9m', '9m', '1p', '1p', '1p', '9p', '9p', '9p', '1s', '1s']);
  const rQYJ = C.scoreHand({ handTypes: qyj, openMelds: [], flowers: [], winTileType: T.parseTileCode('1s'), isZimo: false, seat: 0, dealerSeat: 0, roundWind: 0, rules: R_NOFL });
  assert.ok(hasKey(rQYJ, 'qingyaojiu') && !hasKey(rQYJ, 'huayaojiu')); assert.equal(rQYJ.fan, 11); checks++;

  const jzlh = typesOf(['1m', '1m', '1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m', '9m', '9m', '5m']);
  const rJZ = C.scoreHand({ handTypes: jzlh, openMelds: [], flowers: [], winTileType: T.parseTileCode('5m'), isZimo: false, seat: 0, dealerSeat: 0, roundWind: 0, rules: R_NOFL });
  assert.ok(hasKey(rJZ, 'jiulianbaodeng')); assert.equal(rJZ.fan, 10); checks++;

  const dsx = typesOf(['E', 'E', 'E', 'S', 'S', 'S', 'W', 'W', 'W', 'N', 'N', 'N', '2m', '2m']);
  const rDSX = C.scoreHand({ handTypes: dsx, openMelds: [], flowers: [], winTileType: T.parseTileCode('2m'), isZimo: false, seat: 0, dealerSeat: 0, roundWind: 0, rules: R_NOFL });
  assert.ok(hasKey(rDSX, 'dasixi')); assert.equal(rDSX.fan, 13); checks++;

  const ssy = typesOf(['1m', '9m', '1p', '9p', '1s', '9s', 'E', 'S', 'W', 'N', 'C', 'F', 'B', '1m']);
  const rSSY = C.scoreHand({ handTypes: ssy, openMelds: [], flowers: [], winTileType: T.parseTileCode('1m'), isZimo: false, seat: 0, dealerSeat: 0, roundWind: 0, rules: R_NOFL });
  assert.ok(hasKey(rSSY, 'shisanyao')); assert.equal(rSSY.fan, 13); checks++;

  const rh = C.scoreHand({ handTypes: jzlh, openMelds: [], flowers: [], winTileType: T.parseTileCode('5m'), isZimo: false, isRenhu: true, seat: 1, dealerSeat: 0, roundWind: 0, rules: Object.assign({}, R_NOFL, { maxFan: 10 }) });
  assert.ok(hasKey(rh, 'renhu')); assert.equal(rh.fan, 10); assert.equal(rh.capped, true); checks++;

  const th = C.scoreHand({ handTypes: typesOf(['1m', '2m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', '2m', '2m', '2s', '2s', '2s']), openMelds: [], flowers: [], winTileType: T.parseTileCode('2m'), isZimo: true, isTianhu: true, seat: 0, dealerSeat: 0, roundWind: 0, rules: R_NOFL });
  assert.ok(hasKey(th, 'tianhu')); assert.equal(th.fan, 13); checks++;

  const dh = C.scoreHand({ handTypes: typesOf(['1m', '2m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', '2m', '2m', '2s', '2s', '2s']), openMelds: [], flowers: [], winTileType: T.parseTileCode('2m'), isZimo: true, isDihu: true, seat: 1, dealerSeat: 0, roundWind: 0, rules: R_NOFL });
  assert.ok(hasKey(dh, 'dihu')); assert.equal(dh.fan, 13); checks++;
}

// 2g. Full-shooter vs Half-shooter & Bao Zimo zero-sum scoring verification
{
  const rFull = C.normalizeRules({ basePts: 8, maxFan: 13, payMode: 'full', allowBaoZimo: true });
  const rHalf = C.normalizeRules({ basePts: 8, maxFan: 13, payMode: 'half', allowBaoZimo: true });
  // 3 fan: 8 * 2^3 = 64
  const dFull = C.computePointDeltas([{ seat: 0, fan: 3, isZimo: false }], 2, rFull);
  assert.deepEqual(dFull, [64, 0, -64, 0]); checks++;
  const dHalf = C.computePointDeltas([{ seat: 0, fan: 3, isZimo: false }], 2, rHalf);
  assert.deepEqual(dHalf, [64, -16, -32, -16]); checks++;
  // Zimo 3 fan: each pays 32 -> winner +96
  const dZimo = C.computePointDeltas([{ seat: 0, fan: 3, isZimo: true }], null, rFull);
  assert.deepEqual(dZimo, [96, -32, -32, -32]); checks++;
  // Bao Zimo: seat 3 pays all 96!
  const dBao = C.computePointDeltas([{ seat: 0, fan: 3, isZimo: true, baoSeat: 3 }], null, rFull);
  assert.deepEqual(dBao, [96, 0, 0, -96]); checks++;

  // Verify actual baoSeat triggers for 十二落抬 (4 open melds) & 大三元 (3 open dragons)
  const rBaoTest = C.scoreHand({
    handTypes: typesOf(['5m', '5m']),
    openMelds: [
      { kind: 'pong', tile: T.parseTileCode('C'), fromSeat: 1 },
      { kind: 'pong', tile: T.parseTileCode('F'), fromSeat: 2 },
      { kind: 'pong', tile: T.parseTileCode('B'), fromSeat: 3 },
      { kind: 'chi', tile: T.parseTileCode('2m'), fromSeat: 1 }
    ],
    flowers: [], winTileType: T.parseTileCode('5m'), isZimo: true, seat: 0, dealerSeat: 0, roundWind: 0, rules: rFull
  });
  assert.equal(rBaoTest.baoSeat, 3); assert.equal(rBaoTest.baoReason, 'dasanyuan'); checks++;
}

// 2h. Multi-Ron vs 截胡 arbitration & Chi next-seat restriction
{
  const decls = [
    { seat: 1, action: { type: 'chi' } },
    { seat: 2, action: { type: 'hu' } },
    { seat: 3, action: { type: 'hu' } }
  ];
  assert.equal(C.arbitrateClaims(decls, 0, { multiRon: false }).winners.length, 1);
  assert.equal(C.arbitrateClaims(decls, 0, { multiRon: false }).winners[0].seat, 2);
  assert.equal(C.arbitrateClaims(decls, 0, { multiRon: true }).winners.length, 2);
  checks += 2;

  // Verify chi only legal for next seat ((discarder + 1) % 4)
  const st = C.createNewHand({ rules: R_NOFL, seed: 9 });
  st.players[2].hand = uidsOf(['1m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', 'E', 'E', 'S', 'S', 'W']);
  st.players[1].hand = uidsOf(['1m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', 'E', 'E', 'S', 'S', 'W']);
  const cNext = C.getLegalClaimsForSeat(st, 1, uidsOf(['2m'])[0], 0, false);
  const cOpp = C.getLegalClaimsForSeat(st, 2, uidsOf(['2m'])[0], 0, false);
  assert.ok(cNext.some(c => c.type === 'chi'));
  assert.equal(cOpp.some(c => c.type === 'chi'), false);
  checks += 2;
}

// 2i. Situational bonuses (海底撈月 / 槓上開花 / 搶槓)
{
  const ht = typesOf(['1m', '2m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', '2m', '2m', '2s', '2s', '2s']);
  const rSit = C.scoreHand({ handTypes: ht, openMelds: [], flowers: [], winTileType: T.parseTileCode('2m'), isZimo: true, isGangShang: true, isHaidi: true, seat: 0, dealerSeat: 0, roundWind: 0, rules: R_NOFL });
  assert.ok(hasKey(rSit, 'gangshangkaihua') && hasKey(rSit, 'haidi')); checks++;
  const rQG = C.scoreHand({ handTypes: ht, openMelds: [], flowers: [], winTileType: T.parseTileCode('2m'), isZimo: false, isQiangGang: true, seat: 0, dealerSeat: 0, roundWind: 0, rules: R_NOFL });
  assert.ok(hasKey(rQG, 'qianggang')); checks++;
}

assert.equal(mismatches, 0, `Differential mismatches: ${mismatches}`);
console.log(`PASS differential: ${checks} checks, 0 mismatches (1200 random win/mut + full HK fan table + bao zimo + full/half shooter + multiRon + chi-seat)`);
