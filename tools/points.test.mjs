// Virtual point settings must survive sharing, starting a hand and importing a record.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const C = createRequire(import.meta.url)('../hkmj-core.js');

function roundTrip(input) {
  const rules = C.normalizeRules(input);
  for (const [key, value] of Object.entries(input)) assert.equal(rules[key], value);
  assert.deepEqual(C.decodeRules(C.encodeRules(rules)), rules);
  const hand = C.createNewHand({ rules, seed: 123 });
  const replay = C.importRecordText(C.exportRecordText(hand));
  assert.deepEqual(replay.rules, rules);
  return replay.rules;
}

function reject(key, values) {
  for (const value of values) {
    assert.equal(C.validTablePoint(key, value), false);
    assert.equal(C.normalizeRules({ [key]: value })[key], C.DEFAULT_RULES[key]);
  }
}

for (const basePts of [4, 8, 16, 32, 99996]) roundTrip({ basePts });
reject('basePts', [0, 2, 5, 7.5, 100000, NaN, Infinity, null]);
const rules = roundTrip({ basePts: 12 });
const pay = (fan, isZimo, options = {}) =>
  C.computePointDeltas([{ seat: 0, fan, isZimo }], 1, { ...rules, ...options });
assert.deepEqual(pay(3, false), [96, -96, 0, 0]);
assert.deepEqual(pay(3, false, { payMode: 'half' }), [96, -48, -24, -24]);
assert.deepEqual(pay(0, false, { payMode: 'half', minFan: 0 }), [12, -6, -3, -3]);
assert.deepEqual(pay(3, true), [144, -48, -48, -48]);
assert.deepEqual(pay(15, false, { maxFan: 8 }), [3072, -3072, 0, 0]);

// Total 6 selects South. Count clockwise from the right, then take two stacks.
const dice = [1,2,3];
const size = 144;
const opening = C.wallOpening(dice, size, 2);
assert.equal(opening.side, 3);
assert.equal(opening.offset, 120);
assert.throws(() => C.wallOpening([0, 7], size, 0), RangeError);
const wall = Array.from({ length: size }, (_, i) => i);
const table = C.createNewHand({ wall, dice, seed: 456, dealerSeat: 2, initialDealerSeat: 2 });
assert.deepEqual(table.opening, opening);
assert.equal(table.wall.length, 144);
assert.equal(table.wall[0], wall[opening.offset]);
assert.equal(table.players[2].hand.length, 13 + 1);
assert.equal(table.players[3].hand.length, 13);
const savedTable = C.importRecordText(C.exportRecordText(table));
assert.deepEqual((savedTable.state ?? savedTable).opening, opening);
assert.deepEqual((savedTable.state ?? savedTable).wall, table.wall);

const pending = C.createNewHand({ wall, deferDeal: true, dealerSeat: 2, initialDealerSeat: 2 });
assert.equal(pending.phase, 'opening');
assert.ok(pending.throwId);
assert.ok(pending.players.every(player => player.hand.length === 0));
assert.deepEqual(pending.wall, wall);

// Neither another seat nor a spectator can identify a concealed kong before inspection.
const hiddenKong = C.createNewHand({seed: 251});
hiddenKong.players[1].melds.push({kind:'ankan',tile:8,uids:[32,33,34,35],fromSeat:1});
hiddenKong.log.push({type:'ankan',seat:1,tileType:8});
for (const target of [-1,0,2,3]) {
  const guest = C.sanitizeStateForPlayer(hiddenKong,target);
  assert.equal(guest.players[1].melds[0].tile,-1);
  assert.deepEqual(guest.players[1].melds[0].uids,[]);
  assert.notEqual(guest.log.at(-1).tileType,8);
}
assert.equal(C.sanitizeStateForPlayer(hiddenKong,1).players[1].melds[0].tile,8);
hiddenKong.phase='ended';
assert.equal(C.sanitizeStateForPlayer(hiddenKong,-1).players[1].melds[0].tile,8);
assert.equal(C.sanitizeStateForPlayer(hiddenKong,-1).log.at(-1).tileType,8);
