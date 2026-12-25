// Gate 2: Property-Based Invariant, Conservation, Undo/Forward Symmetry & AI Isolation Tests
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const T = require('../mahjong-tiles.js');
const C = require('../hkmj-core.js');
const AI = require('../hkmj-ai.js');

function assertTileConservation(st, expectedCount, ctxLabel) {
  const seen = [];
  for (let i = st.wallStart; i < st.wallEnd; i++) seen.push(st.wall[i]);
  for (const p of st.players) {
    for (const u of p.hand) seen.push(u);
    for (const f of p.flowers) seen.push(f);
    for (const m of p.melds) for (const u of m.uids) seen.push(u);
    for (const d of p.discards) if (!d.claimed) seen.push(d.uid);
  }
  if (st.lastDiscard && st.lastDiscard.isKakan) seen.push(st.lastDiscard.uid);
  if (st.phase === 'ended' && st.result && st.result.type === 'ron') {
    const dSeat = st.result.discarderSeat;
    const dList = st.players[dSeat].discards;
    const isKakanWin = st.result.winners.some(w => st.log.some(l => l.type === 'kakan' && l.uid === w.winUid));
    if (!isKakanWin && dList.length && dList[dList.length - 1].claimed) {
      seen.push(dList[dList.length - 1].uid);
    }
  }
  assert.equal(seen.length, expectedCount, `[${ctxLabel}] tile count mismatch: got ${seen.length}, want ${expectedCount}`);
  assert.equal(new Set(seen).size, expectedCount, `[${ctxLabel}] duplicate tile detected!`);
}

function assertIsolation(pubView) {
  assert.equal('wall' in pubView, false, 'Wall must NEVER leak into public view!');
  assert.equal('wallStart' in pubView, false);
  assert.equal('wallEnd' in pubView, false);
  for (const pl of pubView.players) {
    assert.equal('hand' in pl, false, 'Opponent concealed hand must NEVER leak!');
  }
}

let totalGames = 0;
let totalSteps = 0;
let undoChecks = 0;

for (const presetName of ['hkClassic3_13', 'hkStandard3_10', 'hkChicken0_8', 'hkNoFlower1_10']) {
  const rules = C.RULE_PRESETS[presetName];
  const expectedTiles = rules.withFlowers ? 144 : 136;

  for (let g = 0; g < 15; g++) {
    const seed = 1000 + g * 37 + presetName.length;
    const rng = C.createRng(seed);
    let st = C.createNewHand({ rules, seed });
    assertTileConservation(st, expectedTiles, `${presetName}#${g}:init`);

    let step = 0;
    while (st.phase === 'playing' && step++ < 360) {
      totalSteps++;
      if (st.turnPhase === 'discard') {
        const s = st.currentTurn;
        const pub = AI.makePublicView(st, s);
        assertIsolation(pub);
        const acts = C.getSelfActions(st, s);
        const pick = AI.chooseSelfAction(pub, acts, 4, rng);

        // Spot-check Undo / Forward strict symmetry on first discard of early games
        if (g < 3 && step === 2 && !pick) {
          const snapBefore = JSON.stringify(st.players[s].hand);
          const uid = AI.pickDiscard(pub, 4, rng);
          C.applyDiscard(st, s, uid);
          const snapAfter = JSON.stringify(st.players[s].hand);
          const undone = C.undoState(st);
          assert.ok(undone);
          assert.equal(JSON.stringify(undone.players[s].hand), snapBefore);
          assertTileConservation(undone, expectedTiles, `${presetName}#${g}:undo`);
          const redone = C.redoState(undone);
          assert.ok(redone);
          assert.equal(JSON.stringify(redone.players[s].hand), snapAfter);
          st = redone;
          undoChecks++;
        } else if (pick && pick.type === 'zimo') {
          C.applySelfAction(st, s, { type: 'zimo' }, { skipUndo: true });
        } else if (pick && (pick.type === 'ankan' || pick.type === 'kakan')) {
          C.applySelfAction(st, s, pick, { skipUndo: true });
        } else {
          const uid = AI.pickDiscard(pub, (s % 6) + 1, rng);
          C.applyDiscard(st, s, uid, { skipUndo: true });
        }
      } else if (st.turnPhase === 'claim') {
        const waiters = Object.keys(st.pendingClaims).map(Number).filter(s => !st.claimDeclarations[s]);
        for (const s of waiters) {
          const pub = AI.makePublicView(st, s);
          assertIsolation(pub);
          const cl = AI.chooseClaim(pub, st.pendingClaims[s], (s % 6) + 1, rng);
          C.submitClaimDeclaration(st, s, cl, { skipUndo: true });
          if (st.phase === 'ended' || st.turnPhase !== 'claim') break;
        }
      }
      assertTileConservation(st, expectedTiles, `${presetName}#${g}:s${step}`);
    }

    assert.equal(st.phase, 'ended', `Game ${presetName}#${g} failed to terminate`);
    // Verify zero-sum chip conservation
    const deltaSum = st.result.deltas.reduce((a, b) => a + b, 0);
    assert.equal(deltaSum, 0, `Non-zero-sum deltas in ${presetName}#${g}: ${JSON.stringify(st.result.deltas)}`);
    const scoreSum = st.scores.reduce((a, b) => a + b, 0);
    assert.equal(scoreSum, 0, `Non-zero-sum scores in ${presetName}#${g}`);

    // Verify ended game rejects further moves
    assert.throws(() => C.applyDiscard(st, 0, st.players[0].hand[0]));

    // Verify plaintext record export / import roundtrip
    const txt = C.exportRecordText(st);
    const restored = C.importRecordText(txt);
    assert.equal(restored.phase, st.phase);
    assert.deepEqual(restored.scores, st.scores);
    assert.equal(restored.rules.minFan, st.rules.minFan);
    assert.equal(restored.rules.payMode, st.rules.payMode);
    totalGames++;
  }
}

console.log(`PASS properties: ${totalGames} games (${totalSteps} steps), 144/136 bijection=100%, zero-sum=100%, undo/fwd=${undoChecks}, isolation=OK, endgame-lock=OK, record-roundtrip=OK`);
