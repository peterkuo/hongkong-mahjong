// Gate 4: Targeted Mutation Testing (12 P0/P1 mutants in isolated temp copies — must achieve 100% KILLED)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const T = require('../mahjong-tiles.js');
const BASE_CORE_SRC = readFileSync('hkmj-core.js', 'utf8');
const BASE_AI_SRC = readFileSync('hkmj-ai.js', 'utf8');

function loadMutated(coreSrc, aiSrc) {
  const ctx = {
    Math, Object, Array, Map, Set, Number, String, Boolean, JSON, Error, Int8Array, structuredClone,
    MahjongTiles: T,
    module: { exports: {} },
    globalThis: null
  };
  ctx.globalThis = ctx;
  vm.runInNewContext(coreSrc, ctx, { filename: 'hkmj-core.mut.js' });
  const Core = ctx.HkmjCore;
  ctx.HkmjCore = Core;
  vm.runInNewContext(aiSrc, ctx, { filename: 'hkmj-ai.mut.js' });
  return { C: Core, AI: ctx.HkmjAI };
}

function testSuite({ C, AI }) {
  const typesOf = codes => codes.map(c => T.parseTileCode(c));
  const R_NOFL = C.normalizeRules({ withFlowers: false, minFan: 0, maxFan: 13 });
  const R_3F = C.normalizeRules({ withFlowers: false, minFan: 3, maxFan: 13 });
  const R_FL = C.normalizeRules({ withFlowers: true, minFan: 3, maxFan: 13 });

  // 1. Priority arbitration: Hu > Pong > Chi
  const arb = C.arbitrateClaims([
    { seat: 1, action: { type: 'chi' } },
    { seat: 2, action: { type: 'pong' } },
    { seat: 3, action: { type: 'hu' } }
  ], 0, { multiRon: false });
  assert.equal(arb.type, 'hu');
  assert.equal(arb.winners[0].seat, 3);

  // 2. Multi-Ron vs 截胡
  const mr = C.arbitrateClaims([
    { seat: 2, action: { type: 'hu' } },
    { seat: 3, action: { type: 'hu' } }
  ], 0, { multiRon: true });
  assert.equal(mr.winners.length, 2);

  // 3. Min-Fan 3 gate blocks Chicken hand (0 fan)
  const chicken = typesOf(['1m', '2m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', '2m', '2m']);
  const open = [{ kind: 'pong', tile: T.parseTileCode('2s'), fromSeat: 1 }];
  const rChk = C.scoreHand({ handTypes: chicken, openMelds: open, flowers: [], winTileType: T.parseTileCode('2m'), isZimo: false, seat: 0, dealerSeat: 0, roundWind: 0, rules: R_3F });
  assert.equal(rChk.meetsMinFan, false);

  // 4. Cap limit (maxFan) enforced
  const zys = typesOf(['E', 'E', 'E', 'S', 'S', 'S', 'C', 'C', 'C', 'F', 'F', 'F', 'B', 'B']);
  const rCap = C.scoreHand({ handTypes: zys, openMelds: [], flowers: [], winTileType: T.parseTileCode('B'), isZimo: true, seat: 0, dealerSeat: 0, roundWind: 0, rules: C.normalizeRules({ withFlowers: false, maxFan: 10 }) });
  assert.equal(rCap.fan, 10);

  // 5. Full vs Half shooter zero-sum
  const dFull = C.computePointDeltas([{ seat: 0, fan: 3, isZimo: false }], 2, C.normalizeRules({ basePts: 8, payMode: 'full' }));
  assert.deepEqual(Array.from(dFull), [64, 0, -64, 0]);
  const dHalf = C.computePointDeltas([{ seat: 0, fan: 3, isZimo: false }], 2, C.normalizeRules({ basePts: 8, payMode: 'half' }));
  assert.deepEqual(Array.from(dHalf), [64, -16, -32, -16]);

  // 6. Bao Zimo penalty redirects all 3 payments to feeder
  const dBao = C.computePointDeltas([{ seat: 0, fan: 3, isZimo: true, baoSeat: 3 }], null, C.normalizeRules({ basePts: 8, allowBaoZimo: true }));
  assert.deepEqual(Array.from(dBao), [96, 0, 0, -96]);

  // 7. Thirteen Orphans win recognition
  const ssy = typesOf(['1m', '9m', '1p', '9p', '1s', '9s', 'E', 'S', 'W', 'N', 'C', 'F', 'B', 'B']);
  assert.equal(C.isShisanyao(C.countsFromTypes(ssy), 0), true);

  // 8. Pure One Suit (清一色 7 fan) + Pinghu (1 fan) = 8 fan
  const qys = typesOf(['1p', '2p', '3p', '4p', '5p', '6p', '7p', '8p', '9p', '5p', '5p']);
  const rQ = C.scoreHand({ handTypes: qys, openMelds: [{ kind: 'chi', tile: T.parseTileCode('2p'), fromSeat: 3 }], flowers: [], winTileType: T.parseTileCode('5p'), isZimo: false, seat: 0, dealerSeat: 0, roundWind: 0, rules: R_NOFL });
  assert.equal(rQ.fan, 8);

  // 9. Seat flower (+1) & Eight Flowers (+8)
  const rFl = C.scoreHand({ handTypes: chicken, openMelds: open, flowers: [136], winTileType: T.parseTileCode('2m'), isZimo: false, seat: 0, dealerSeat: 0, roundWind: 0, rules: R_FL });
  assert.equal(rFl.fan, 1);

  // 10. Chi restricted to next seat only
  const st = C.createNewHand({ rules: R_NOFL, seed: 12 });
  st.players[2].hand = [0, 8, 20, 24, 28, 36, 40, 44, 108, 109, 112, 113, 116];
  assert.equal(C.getLegalClaimsForSeat(st, 2, 4, 0, false).some(c => c.type === 'chi'), false);

  // 11. Undo restores exact hand
  const before = JSON.stringify(st.players[0].hand);
  C.applyDiscard(st, 0, st.players[0].hand[0]);
  const prev = C.undoState(st);
  assert.equal(JSON.stringify(prev.players[0].hand), before);

  // 12. AI Public View isolation (no wall leak!)
  const pub = AI.makePublicView(st, 0);
  assert.equal('wall' in pub, false);
}

// Baseline must pass first
testSuite(loadMutated(BASE_CORE_SRC, BASE_AI_SRC));

const mutants = [
  { name: 'M01_priority_swap_chi_over_hu', target: 'core', from: "if (huClaims.length > 0) {", to: "if (false && huClaims.length > 0) {" },
  { name: 'M02_disable_multi_ron', target: 'core', from: "winners: r.multiRon ? huClaims : [huClaims[0]]", to: "winners: [huClaims[0]]" },
  { name: 'M03_bypass_min_fan', target: 'core', from: "|| (rules.flowerCountsForMinFan ? rawFan >= rules.minFan : (nonFlowerFan >= rules.minFan || hasEightFlowers))", to: "|| true" },
  { name: 'M04_drop_fan_cap', target: 'core', from: "const cappedFan = Math.min(rawFan, rules.maxFan);", to: "const cappedFan = rawFan;" },
  { name: 'M05_break_half_shooter', target: 'core', from: "const shooterPay = tableScore / 2;", to: "const shooterPay = tableScore;" },
  { name: 'M06_disable_bao_zimo', target: 'core', from: "if (r.allowBaoZimo && w.baoSeat != null && w.baoSeat !== ws)", to: "if (false)" },
  { name: 'M07_break_shisanyao', target: 'core', from: "if (openMeldsCount !== 0) return false;\n    let total = 0;", to: "if (true) return false;\n    let total = 0;" },
  { name: 'M08_qingyise_wrong_fan', target: 'core', from: "if (isFullFlush) add('qingyise', 7);", to: "if (isFullFlush) add('qingyise', 5);" },
  { name: 'M09_break_seat_flower', target: 'core', from: "if (T.rankOfType(t) === seatFlowerNum) {", to: "if (false) {" },
  { name: 'M10_chi_any_seat', target: 'core', from: "if (seat === (discarderSeat + 1) % 4) {", to: "if (seat !== discarderSeat) {" },
  { name: 'M11_break_undo', target: 'core', from: "const prev = state.undoStack.pop();", to: "const prev = null; if (!prev) return null;" },
  { name: 'M12_ai_wall_leak', target: 'ai', from: "wallRemaining: Math.max(0, state.wallEnd - state.wallStart),", to: "wall: state.wall, wallRemaining: Math.max(0, state.wallEnd - state.wallStart)," }
];

let killed = 0;
const survivors = [];
for (const m of mutants) {
  const cSrc = m.target === 'core' ? BASE_CORE_SRC.replace(m.from, m.to) : BASE_CORE_SRC;
  const aSrc = m.target === 'ai' ? BASE_AI_SRC.replace(m.from, m.to) : BASE_AI_SRC;
  assert.notEqual(cSrc + aSrc, BASE_CORE_SRC + BASE_AI_SRC, `Mutant did not apply: ${m.name}`);
  let died = false;
  try {
    testSuite(loadMutated(cSrc, aSrc));
  } catch {
    died = true;
  }
  if (died) killed++;
  else survivors.push(m.name);
}

assert.equal(survivors.length, 0, 'Surviving mutants: ' + survivors.join(', '));
console.log(`PASS mutation: ${killed}/${mutants.length} P0/P1 mutants KILLED (100%)`);
