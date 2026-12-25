// Gate 3: Duplicate 4-Seat Rotated AI Calibration (L1..L6) + HK Tactical Puzzle Regression
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const T = require('../mahjong-tiles.js');
const C = require('../hkmj-core.js');
const AI = require('../hkmj-ai.js');

function playOneHand(wall, levels, seed, rules) {
  const rng = C.createRng(seed);
  const st = C.createNewHand({ wall, rules, dealerSeat: 0, roundWind: 0, streak: 0, seed });
  let steps = 0;
  while (st.phase === 'playing' && steps++ < 360) {
    if (st.turnPhase === 'discard') {
      const s = st.currentTurn;
      const pub = AI.makePublicView(st, s);
      const acts = C.getSelfActions(st, s);
      const pickAct = AI.chooseSelfAction(pub, acts, levels[s], rng);
      if (pickAct && pickAct.type === 'zimo') C.applySelfAction(st, s, { type: 'zimo' }, { skipUndo: true });
      else if (pickAct && (pickAct.type === 'ankan' || pickAct.type === 'kakan')) C.applySelfAction(st, s, pickAct, { skipUndo: true });
      else C.applyDiscard(st, s, AI.pickDiscard(pub, levels[s], rng), { skipUndo: true });
    } else if (st.turnPhase === 'claim') {
      const waiters = Object.keys(st.pendingClaims).map(Number).filter(s => !st.claimDeclarations[s]);
      for (const s of waiters) {
        const pub = AI.makePublicView(st, s);
        const cl = AI.chooseClaim(pub, st.pendingClaims[s], levels[s], rng);
        C.submitClaimDeclaration(st, s, cl, { skipUndo: true });
        if (st.phase === 'ended' || st.turnPhase !== 'claim') break;
      }
    }
  }
  return st.result || { type: 'draw', deltas: [0, 0, 0, 0], winners: [] };
}

function runDuplicateMatchup(lowLv, highLv, deals, rules) {
  let highPts = 0, highWins = 0, lowWins = 0, hands = 0;
  for (let d = 0; d < deals; d++) {
    const baseWall = C.shuffleArray(T.buildDeckUids(rules.withFlowers), C.createRng(8000 + d * 137));
    for (let seat = 0; seat < 4; seat++) {
      const levels = [lowLv, lowLv, lowLv, lowLv];
      levels[seat] = highLv;
      const res = playOneHand(baseWall, levels, 4000 + d * 19 + seat, rules);
      highPts += res.deltas[seat];
      if (res.winners.some(w => w.seat === seat)) highWins++;
      if (res.winners.some(w => w.seat !== seat)) lowWins++;
      hands++;
    }
  }
  return { hands, avgHighPts: Number((highPts / hands).toFixed(1)), highWins, lowWins };
}

const args = process.argv.slice(2);
const dealsIdx = args.indexOf('--deals');
const deals = dealsIdx >= 0 ? Math.max(4, Number(args[dealsIdx + 1]) || 20) : 20;

// 1. Tactical Puzzle Regression (L6 must solve 100% of 8 HK puzzles under 3-fan classic mode!)
let pzPass = 0;
for (const pz of C.PUZZLES) {
  const st = C.createPuzzleState(pz.id, C.RULE_PRESETS.hkNoFlower1_10);
  const pub = AI.makePublicView(st, 0);
  const pickedUid = AI.pickDiscard(pub, 6, C.createRng(42));
  const code = T.tileCode(T.tileType(pickedUid));
  assert.ok(pz.bestDiscards.includes(code), `Puzzle ${pz.id} failed: L6 picked ${code}, expected [${pz.bestDiscards.join(',')}]`);
  pzPass++;
}

// 2. Duplicate Monotonic Calibration Ladder under Classic 3-Fan HK rules!
const pairs = [[1, 3], [2, 4], [3, 6]];
const summary = [];
const rules = C.RULE_PRESETS.hkClassic3_13;
for (const [lo, hi] of pairs) {
  const r = runDuplicateMatchup(lo, hi, deals, rules);
  summary.push(`L${hi} vs 3xL${lo}: ${r.avgHighPts >= 0 ? '+' : ''}${r.avgHighPts} pts/hand (wins ${r.highWins} vs ${r.lowWins})`);
  assert.ok(r.avgHighPts > 0,
    `Calibration failed: L${hi} did not outperform L${lo} (${JSON.stringify(r)})`);
}

console.log(`PASS calibrate-levels (${deals * 4} duplicate hands/pair, 3-fan HK): ${summary.join(' | ')} | puzzles=${pzPass}/${C.PUZZLES.length}`);
