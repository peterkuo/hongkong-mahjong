import test from 'node:test';
import assert from 'node:assert/strict';
import C from '../hkmj-core.js';
import AI from '../hkmj-ai.js';

const rules = { flowerWin:true, withFlowers:true, basePts:8, flowerCountsForMinFan:false };
function table(slots, config=rules) {
  const wall=Array.from({length:144},(_,i)=>i);
  slots.forEach((k,i)=>{
    const j=wall.indexOf(136+i);
    [wall[k],wall[j]]=[wall[j],wall[k]];
  });
  return C.createNewHand({wall:wall.slice(-10).concat(wall.slice(0,-10)),dice:[1,1,3],rules:config});
}
function draw(st) {
  C.applyDiscard(st,0,st.players[0].hand[0]);
  for(const seat of Object.keys(st.pendingClaims)) {
    if(st.turnPhase==='claim') C.submitClaimDeclaration(st,Number(seat),{type:'pass'});
  }
}
function take(st,yes=true) {
  return C.applySelfAction(st,st.currentTurn,{type:yes?'flowerWin':'flowerPass'});
}
const firstSeven=[0,1,2,3,16,17,18,65];
test('opt-in only, compatible old links and no-flower games',()=>{
  assert.equal(C.DEFAULT_RULES.flowerWin,false);
  assert.equal(C.decodeRules(C.encodeRules(rules)).flowerWin,true);
  assert.equal(C.decodeRules(C.encodeRules(rules).split('.').slice(0,12).join('.')).flowerWin,false);
  assert.equal(C.normalizeRules({...rules,withFlowers:false}).flowerWin,false);
  assert.equal(table(firstSeven,{}).flowerOffer,undefined);
});
test('seven is an optional three-faan self draw, even if the last flower is elsewhere',()=>{
  const st=table([0,1,2,3,16,17,18,4]);
  assert.equal(st.flowerOffer.count,7);
  assert.equal(AI.chooseSelfAction(AI.makePublicView(st,0),C.getSelfActions(st,0),1).type,'flowerWin');
  assert.throws(()=>C.applyDiscard(st,0,st.players[0].hand[0]));
  const loaded=C.importRecordText(C.exportRecordText(st));
  assert.deepEqual(loaded.flowerOffer,st.flowerOffer);
  take(loaded);
  assert.deepEqual(loaded.result.deltas,[96,-32,-32,-32]);
  assert.equal(loaded.result.winners[0].fan,3);
  assert.equal(loaded.result.nextDealerSeat,0);
  assert.equal(C.undoState(loaded).flowerOffer.count,7);
  take(st,false);
  assert.equal(st.phase,'playing');
  assert.equal(st.players[0].hand.length,14);
  assert.ok(!st.flowerOffer);
});
test('non-dealer with seven at start decides just before their first draw',()=>{
  const st=table([4,5,6,7,20,21,22,65]);
  assert.equal(st.currentTurn,0);
  assert.ok(!st.flowerOffer);
  draw(st);
  assert.equal(st.flowerOffer.resume,'firstDraw');
  assert.equal(st.wallStart,53);
  take(st,false);
  assert.equal(st.wallStart,54);
  assert.equal(st.players[1].hand.length,14);
});
test('seventh flower from wall, decline then eighth from replacement',()=>{
  const st=table([4,5,6,7,20,21,53,137]);
  draw(st);
  assert.equal(st.wallEnd,138);
  assert.equal(st.flowerOffer.count,7);
  take(st,false);
  assert.equal(st.wallEnd,137);
  assert.equal(st.flowerOffer.count,8);
  take(st);
  assert.deepEqual(st.result.deltas,[-1024,3072,-1024,-1024]);
  assert.equal(st.result.winners[0].fan,8);
  assert.equal(st.result.nextDealerSeat,1);
});
test('kong flower and resume after declining the offer',()=>{
  const st=table([16,17,18,19,32,33,137,61]);
  C.applySelfAction(st,0,{type:'ankan',tileType:0});
  assert.equal(st.flowerOffer.resume,'kong');
  take(st,false);
  assert.equal(st.players[0].hand.length,11);
  assert.ok(st.justDrewFromKong);
});
test('seat flowers use the dealer, not the broken wall',()=>{
  const st=C.createNewHand({dealerSeat:0,dice:[2,2,3],rules,seed:2});
  assert.equal(st.opening.side,2);
  assert.deepEqual(C.computeFlowerItems([136,140],0,st.rules).map(i=>i.fan),[1,1]);
  assert.deepEqual(C.computeFlowerItems([138,142],0,st.rules),[]);
});
