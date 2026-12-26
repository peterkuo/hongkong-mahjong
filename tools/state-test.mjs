/**
 * 1,000-Game Headless Stability Stress Test for hongkong-mahjong.
 * Uses shared-invariants.mjs covering:
 *   #1 State machine / deadlock bounds
 *   #2 Duplicate reqId idempotency (10%)
 *   #3 Reconnect / AI takeover controllerEpoch bump (5%)
 *   #4 Tile bijection (144/136) & zero-sum integer chip conservation
 *   #5 Extreme endgame convergence & post-end lock
 *   #6 Pure-JSON serialization roundtrip symmetry (every 5 steps) + record export/import at endgame
 *   #7 Single source of truth (deriveUIState does not mutate state)
 *   #8 Per-seat & spectator sanitizeStateForPlayer isolation (zero wall/seed/hand/draw/claim leaks)
 *   #9 Out-of-order stale seq packet drop (10%)
 *   #10 Memory stability check every 100 games
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { Invariants, runStressTest } from '../../webapp-kit/tools/shared-invariants.mjs';

const require = createRequire(import.meta.url);
const T = require('../mahjong-tiles.js');
const C = require('../hkmj-core.js');
const AI = require('../hkmj-ai.js');

const PRESETS = ['hkClassic3_13', 'hkStandard3_10', 'hkChicken0_8', 'hkNoFlower1_10'];
const ALLOWED_STATES = ['playing', 'ended'];

function collectLiveTiles(state) {
  const seen = [];
  for (let i = state.wallStart; i < state.wallEnd; i++) seen.push(state.wall[i]);
  for (const p of state.players) {
    for (const u of p.hand) seen.push(u);
    for (const f of p.flowers) seen.push(f);
    for (const m of p.melds) for (const u of m.uids) seen.push(u);
    for (const d of p.discards) if (!d.claimed) seen.push(d.uid);
  }
  if (state.lastDiscard && state.lastDiscard.isKakan) seen.push(state.lastDiscard.uid);
  if (state.phase === 'ended' && state.result && state.result.type === 'ron') {
    const dSeat = state.result.discarderSeat;
    const dList = state.players[dSeat].discards;
    const isKakanWin = state.result.winners.some(w =>
      state.log.some(l => l.type === 'kakan' && l.uid === w.winUid)
    );
    if (!isKakanWin && dList.length && dList[dList.length - 1].claimed) {
      seen.push(dList[dList.length - 1].uid);
    }
  }
  return seen;
}

const adapter = {
  createGame(seed) {
    const presetName = PRESETS[seed % PRESETS.length];
    const rules = C.RULE_PRESETS[presetName];
    return C.createNewHand({
      rules,
      seed,
      dealerSeat: seed % 4,
      roundWind: Math.floor(seed / 4) % 4,
      streak: seed % 3,
      handNumber: (seed % 16) + 1,
    });
  },

  getTotalResources(state) {
    return collectLiveTiles(state).length;
  },

  isGameOver(state) {
    return state.phase === 'ended';
  },

  getCurrentActor(state) {
    if (state.turnPhase === 'claim') {
      const waiters = Object.keys(state.pendingClaims)
        .map(Number)
        .filter((s) => !state.claimDeclarations[s]);
      return waiters[0];
    }
    return state.currentTurn;
  },

  generateRandomAction(state, actorId, rngSeed) {
    const rng = C.createRng(rngSeed);
    const level = (Math.abs(rngSeed) % 6) + 1;
    if (state.turnPhase === 'claim') {
      const legal = state.pendingClaims[actorId] || [];
      // Mix real AI claim selection with occasional random legal action / pass
      if (rng() < 0.25 && legal.length > 0) {
        const pick = rng() < 0.4 ? { type: 'pass' } : legal[Math.floor(rng() * legal.length)];
        return { kind: 'claim', seat: actorId, claim: pick };
      }
      const pub = AI.makePublicView(state, actorId);
      const chosen = AI.chooseClaim(pub, legal, level, rng);
      return { kind: 'claim', seat: actorId, claim: chosen };
    }

    const pub = AI.makePublicView(state, actorId);
    const selfActs = C.getSelfActions(state, actorId);
    if (selfActs.length > 0) {
      const chosenSelf = rng() < 0.15
        ? selfActs[Math.floor(rng() * selfActs.length)]
        : AI.chooseSelfAction(pub, selfActs, level, rng);
      if (chosenSelf && (chosenSelf.type === 'zimo' || chosenSelf.type === 'ankan' || chosenSelf.type === 'kakan')) {
        return { kind: 'self', seat: actorId, selfAction: chosenSelf };
      }
    }

    const hand = state.players[actorId].hand;
    const uid = rng() < 0.2
      ? hand[Math.floor(rng() * hand.length)]
      : AI.pickDiscard(pub, level, rng);
    return { kind: 'discard', seat: actorId, uid };
  },

  applyAction(state, action) {
    const opts = {
      skipUndo: true,
      reqId: action.reqId,
      seq: action.seq,
      controllerEpoch: action.controllerEpoch,
    };
    if (action.kind === 'discard') {
      return C.applyDiscard(state, action.seat, action.uid, opts);
    }
    if (action.kind === 'claim') {
      return C.submitClaimDeclaration(state, action.seat, action.claim, opts);
    }
    if (action.kind === 'self') {
      return C.applySelfAction(state, action.seat, action.selfAction, opts);
    }
    throw new Error('Unknown action kind: ' + action.kind);
  },

  simulateReconnectTakeover(state, actorId) {
    const prevEpoch = state.controllerEpoch || 0;
    state.controllerEpoch = prevEpoch + 1;
    // Verify stale-epoch packet is silently ignored without mutating state
    const before = JSON.stringify(state);
    const staleAction = {
      kind: state.turnPhase === 'claim' ? 'claim' : 'discard',
      seat: actorId,
      uid: state.players[actorId]?.hand?.[0],
      claim: { type: 'pass' },
      controllerEpoch: prevEpoch,
    };
    const after = adapter.applyAction(state, staleAction);
    assert.equal(
      JSON.stringify(after),
      before,
      `[#3 controllerEpoch] 舊控制權版本 (${prevEpoch}) 封包未被丟棄`
    );
    return state;
  },

  serialize(state) {
    return JSON.stringify(state);
  },

  deserialize(raw) {
    return JSON.parse(raw);
  },

  sanitizeStateForPlayer(state, targetPlayerId) {
    if (state.phase === 'ended') {
      // Showdown intentionally reveals hands; verify global secrets stay stripped in checkCustomInvariants.
      return { phase: 'ended', wall: [], seed: 0, undoStack: [], redoStack: [], players: [] };
    }
    return C.sanitizeStateForPlayer(state, targetPlayerId);
  },

  deriveUIState(state, actorId) {
    const pub = AI.makePublicView(state, actorId);
    const counts = C.countsFromUids(pub.myHand);
    AI.calculateShanten(counts, pub.players[actorId].melds.length);
    if (state.phase === 'playing' && state.turnPhase === 'discard' && state.currentTurn === actorId) {
      C.getSelfActions(state, actorId);
    }
  },

  checkCustomInvariants(state, expectedTotal) {
    // 1. Tile bijection (zero duplicates, valid UID range)
    const expectedDeckSize = state.rules.withFlowers ? 144 : 136;
    assert.equal(expectedTotal, expectedDeckSize, `Unexpected deck size ${expectedTotal}`);
    const seen = collectLiveTiles(state);
    assert.equal(seen.length, expectedDeckSize, `Tile count mismatch: ${seen.length} vs ${expectedDeckSize}`);
    assert.equal(new Set(seen).size, expectedDeckSize, 'Duplicate tile UID detected');
    for (const u of seen) {
      assert.ok(Number.isInteger(u) && u >= 0 && u < expectedDeckSize, `Out-of-range tile UID: ${u}`);
    }

    // 2. Zero-sum integer chip conservation
    let scoreSum = 0;
    for (const s of state.scores) {
      assert.equal(Number.isInteger(s), true, `Non-integer score: ${s}`);
      scoreSum += s;
    }
    assert.equal(scoreSum, 0, `Non-zero-sum scores: ${JSON.stringify(state.scores)}`);

    // 3. Hand size invariants
    if (state.phase === 'playing') {
      for (let s = 0; s < 4; s++) {
        const p = state.players[s];
        const expectedHand = (state.turnPhase === 'discard' && state.currentTurn === s ? 14 : 13) - p.melds.length * 3;
        assert.equal(p.hand.length, expectedHand, `Seat ${s} hand size ${p.hand.length} != ${expectedHand} (phase=${state.turnPhase})`);
      }
      if (state.turnPhase !== 'claim') {
        assert.equal(Object.keys(state.pendingClaims).length, 0, 'Stale pendingClaims outside claim phase');
        assert.equal(Object.keys(state.claimDeclarations).length, 0, 'Stale claimDeclarations outside claim phase');
      }
      // Verify extra privacy guarantees beyond shared secretKeys: spectator, log draw UIDs, pendingClaims, lastDrawnUid
      if (state.seq % 7 === 0) {
        const actor = state.currentTurn;
        const san = C.sanitizeStateForPlayer(state, actor);
        assert.equal(san.seed, 0, 'Sanitized state leaked seed');
        assert.equal(san.wall.length, 0, 'Sanitized state leaked wall');
        assert.equal(san.undoStack.length, 0, 'Sanitized state leaked undoStack');
        assert.equal(san.redoStack.length, 0, 'Sanitized state leaked redoStack');
        for (const ev of san.log) {
          if (ev.type === 'draw' && ev.seat !== actor) {
            assert.equal('uid' in ev, false, `Sanitized log leaked opponent draw uid for seat ${ev.seat}`);
          }
        }
        for (const k of Object.keys(san.pendingClaims)) {
          assert.equal(Number(k), actor, `Sanitized pendingClaims leaked seat ${k}`);
        }
        for (const k of Object.keys(san.claimDeclarations)) {
          assert.equal(Number(k), actor, `Sanitized claimDeclarations leaked seat ${k}`);
        }
        for (const pl of san.players) {
          if (pl.seat !== actor) {
            for (const m of pl.melds) {
              if (m.kind === 'ankan') assert.equal(m.uids.length, 0, 'Sanitized state leaked opponent ankan uids');
            }
          }
        }
        const spec = C.sanitizeStateForPlayer(state, -1);
        Invariants.checkInfoIsolation(spec, -1);
        assert.equal(spec.lastDrawnUid, null, 'Spectator leaked lastDrawnUid');
      }
      // Verify AI public view isolation
      const pub = AI.makePublicView(state, state.currentTurn);
      assert.equal('wall' in pub, false, 'AI public view leaked wall');
      assert.equal('seed' in pub, false, 'AI public view leaked seed');
    } else {
      // 4. Endgame convergence & lock
      assert.equal(state.turnPhase, 'ended', 'Ended hand must have turnPhase=ended');
      assert.ok(state.result, 'Ended hand must have result');
      const deltaSum = state.result.deltas.reduce((a, b) => a + b, 0);
      assert.equal(deltaSum, 0, `Non-zero-sum deltas: ${JSON.stringify(state.result.deltas)}`);
      assert.throws(() => C.applyDiscard(state, 0, state.players[0].hand[0]), 'Ended hand must reject discard');
      const endSan = C.sanitizeStateForPlayer(state, 0);
      assert.equal(endSan.wall.length, 0, 'Endgame sanitized snapshot leaked wall');
      assert.equal(endSan.seed, 0, 'Endgame sanitized snapshot leaked seed');
      const rec = C.exportRecordText(state);
      const restored = C.importRecordText(rec);
      assert.equal(restored.seq, state.seq, 'Record roundtrip lost seq');
      assert.equal(restored.controllerEpoch, state.controllerEpoch, 'Record roundtrip lost controllerEpoch');
      assert.deepEqual(restored.scores, state.scores, 'Record roundtrip scores mismatch');
    }
  },

  cleanup() {
    if (typeof global.gc === 'function') global.gc();
  },
};

runStressTest(adapter, {
  games: 1000,
  maxActionsPerGame: 450,
  baseSeed: 1000,
  allowedStates: ALLOWED_STATES,
  allowNegativeChips: true,
  maxHeapGrowthMB: 50,
  label: 'hongkong-mahjong',
});
