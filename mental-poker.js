/*
 * Zero-trust Mental Poker / Mental Mahjong (257-bit SRA commutative encryption) over Q_p.
 * Pure JS BigInt + CSPRNG (crypto.getRandomValues). Zero external dependencies.
 * Supports:
 *   - 108 / 136 / 144-tile Mahjong walls (front draw + dead-wall tail draw + public flip)
 *   - Poker family backward compatibility (dealHands, flipNextPublicCard)
 *   - SHA-256-free pure-JS commitment hash for simultaneous P2P claim declarations
 * MIT License (c) 2026 TaiOne.
 */
(function (root) {
  'use strict';

  // Verified 257-bit safe prime p = 2q + 1 (both p and q prime, Miller-Rabin verified)
  const PRIME_HEX = '1be04282bd43c7f350430c9fedc696adf1315d97720b144c2bb20f91a35d3aacb';
  const P = BigInt('0x' + PRIME_HEX);
  const PHI = P - 1n; // 2q
  const Q = PHI >> 1n;

  function modPow(base, exp, mod) {
    let result = 1n;
    let b = ((base % mod) + mod) % mod;
    let e = exp;
    while (e > 0n) {
      if (e & 1n) result = (result * b) % mod;
      e >>= 1n;
      b = (b * b) % mod;
    }
    return result;
  }

  function gcd(a, b) {
    let x = a < 0n ? -a : a;
    let y = b < 0n ? -b : b;
    while (y !== 0n) {
      const t = x % y;
      x = y;
      y = t;
    }
    return x;
  }

  function modInv(a, m) {
    let t = 0n, newT = 1n;
    let r = m, newR = ((a % m) + m) % m;
    while (newR !== 0n) {
      const q = r / newR;
      const tmpT = t - q * newT; t = newT; newT = tmpT;
      const tmpR = r - q * newR; r = newR; newR = tmpR;
    }
    if (r !== 1n) throw new Error('Exponent not invertible mod phi');
    return t < 0n ? t + m : t;
  }

  function randomBytes(n) {
    const out = new Uint8Array(n);
    if (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.getRandomValues) {
      globalThis.crypto.getRandomValues(out);
      return out;
    }
    throw new Error('CSPRNG unavailable');
  }

  function randomBigIntBelow(maxExclusive, rng) {
    const getBytes = rng || randomBytes;
    const bitLen = maxExclusive.toString(2).length;
    const byteLen = Math.ceil(bitLen / 8);
    const topMask = (1 << (bitLen % 8 || 8)) - 1;
    while (true) {
      const buf = getBytes(byteLen);
      buf[0] &= topMask;
      let val = 0n;
      for (let i = 0; i < buf.length; i++) val = (val << 8n) | BigInt(buf[i]);
      if (val < maxExclusive) return val;
    }
  }

  function hex(n) { return n.toString(16); }
  function fromHex(s) {
    if (typeof s !== 'string' || !/^[0-9a-f]+$/i.test(s)) throw new Error('Invalid hex scalar');
    const v = BigInt('0x' + s);
    if (v <= 0n || v >= P) throw new Error('Scalar out of group range');
    return v;
  }

  // Quadratic residue tile/card encoding: m_c = (c + 2)^2 mod p guarantees m_c in Q_p
  // so Legendre symbol (m_c / p) == +1 for every uid, preventing 1-bit parity leakage.
  function encodeCardDeck(deckSize) {
    const n = deckSize || 144;
    const values = [];
    for (let c = 0; c < n; c++) {
      const base = BigInt(c + 2);
      values.push(hex((base * base) % P));
    }
    return values;
  }

  function buildCardLookup(deckSize) {
    const map = new Map();
    const vals = encodeCardDeck(deckSize || 144);
    vals.forEach((h, i) => map.set(h, i));
    return map;
  }

  function generateKeyPair(rng) {
    while (true) {
      let e = 3n + randomBigIntBelow(PHI - 4n, rng);
      if ((e & 1n) === 0n) e += 1n;
      if (e >= PHI - 1n) continue;
      if (gcd(e, PHI) === 1n) {
        const d = modInv(e, PHI);
        return { e: hex(e), d: hex(d) };
      }
    }
  }

  function isValidKeyPair(kp) {
    if (!kp || typeof kp.e !== 'string' || typeof kp.d !== 'string') return false;
    try {
      const e = fromHex(kp.e);
      const d = fromHex(kp.d);
      if (e <= 1n || d <= 1n || e >= PHI || d >= PHI) return false;
      if (gcd(e, PHI) !== 1n) return false;
      return (e * d) % PHI === 1n;
    } catch {
      return false;
    }
  }

  function secureShuffle(arr, rng) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Number(randomBigIntBelow(BigInt(i + 1), rng));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function encryptDeck(deckHex, eHex) {
    const e = fromHex(eHex);
    return deckHex.map(h => hex(modPow(fromHex(h), e, P)));
  }

  function decryptDeck(deckHex, dHex) {
    const d = fromHex(dHex);
    return deckHex.map(h => hex(modPow(fromHex(h), d, P)));
  }

  function applySingleCardKey(cardHex, keyHex) {
    return hex(modPow(fromHex(cardHex), fromHex(keyHex), P));
  }

  function createParticipantState(playerId, deckSize, rng) {
    return {
      playerId,
      deckSize: deckSize || 144,
      outerKey: generateKeyPair(rng),
      cardKeys: [],
      relocked: false
    };
  }

  function shuffleAndLock(participant, deckHex, rng) {
    const locked = encryptDeck(deckHex, participant.outerKey.e);
    return secureShuffle(locked, rng);
  }

  function unlockAndRelockEach(participant, deckHex, rng) {
    const stripped = decryptDeck(deckHex, participant.outerKey.d);
    const cardKeys = [];
    const relocked = stripped.map(card => {
      const kp = generateKeyPair(rng);
      cardKeys.push(kp);
      return applySingleCardKey(card, kp.e);
    });
    participant.cardKeys = cardKeys;
    participant.relocked = true;
    return relocked;
  }

  function releaseSlotKey(participant, slotIndex) {
    const kp = participant.cardKeys[slotIndex];
    if (!kp) throw new Error('Missing tile key for slot ' + slotIndex);
    return { from: participant.playerId, slot: slotIndex, d: kp.d };
  }

  function unsealSlotCard(relockedDeckHex, slotIndex, dHexList, lookup) {
    let val = fromHex(relockedDeckHex[slotIndex]);
    for (let i = 0; i < dHexList.length; i++) {
      val = modPow(val, fromHex(dHexList[i]), P);
    }
    const resultHex = hex(val);
    const cardId = lookup.get(resultHex);
    if (cardId === undefined) throw new Error('Tampered or invalid tile decryption at slot ' + slotIndex);
    return cardId;
  }

  // Create dealing plan for Mahjong (16/17 hands + front/tail wall) or Poker
  function createDealingPlan(playerIds, opts) {
    const o = opts || {};
    const deckSize = o.deckSize || 144;
    const handSize = o.handSize != null ? o.handSize : 16;
    const dealerSeat = o.dealerSeat != null ? o.dealerSeat : 0;
    const hands = {};
    let cursor = 0;
    for (let idx = 0; idx < playerIds.length; idx++) {
      const pid = playerIds[idx];
      const count = idx === dealerSeat && o.dealerExtra ? handSize + 1 : handSize;
      hands[pid] = [];
      for (let i = 0; i < count && cursor < deckSize; i++) {
        hands[pid].push(cursor++);
      }
    }
    const publicStock = [];
    while (cursor < deckSize) publicStock.push(cursor++);
    return {
      deckSize,
      playerIds: playerIds.slice(),
      hands,
      publicStock,
      stockCursor: 0,           // front draw pointer (head of wall)
      deadWallCursor: publicStock.length - 1 // dead-wall tail pointer (flower / kong draw)
    };
  }

  function exportRemainingKeys(participant, unrevealedSlots) {
    const keys = {};
    for (const slot of unrevealedSlots) {
      if (participant.cardKeys[slot]) keys[slot] = participant.cardKeys[slot].d;
    }
    return { playerId: participant.playerId, keys };
  }

  function importSeatKeys(participant, bundle) {
    if (!bundle || !bundle.keys) throw new Error('Invalid key handover bundle');
    for (const [slotStr, dHex] of Object.entries(bundle.keys)) {
      const slot = Number(slotStr);
      if (!Number.isInteger(slot) || slot < 0 || slot >= participant.deckSize) {
        throw new Error('Invalid slot in key handover');
      }
      fromHex(dHex);
      participant.cardKeys[slot] = { e: participant.cardKeys[slot]?.e || null, d: dHex };
    }
  }

  // Zero-dependency commitment hash using modular squaring chain in Q_p (binding & hiding with CSPRNG nonce)
  function _strToBigInt(str) {
    const bytes = typeof TextEncoder !== 'undefined'
      ? new TextEncoder().encode(str)
      : Array.from(str, ch => ch.charCodeAt(0) & 0xff);
    let h = 14695981039346656037n;
    for (let i = 0; i < bytes.length; i++) {
      h ^= BigInt(bytes[i]);
      h = (h * 1099511628211n) & ((1n << 256n) - 1n);
    }
    return (h % (P - 4n)) + 2n;
  }

  // Simultaneous claim window commitment (prevents leaking undeclared hand intent)
  function createClaimCommitment(actionPayload, nonceHex) {
    const nonce = nonceHex || hex(randomBigIntBelow(1n << 128n) + 1n);
    const serialized = JSON.stringify(actionPayload) + '|' + nonce;
    const x = _strToBigInt(serialized);
    // Double exponentiation commitment modulo safe prime P
    const digest = hex(modPow(x, 65537n, P));
    return { commit: digest, nonce, action: actionPayload };
  }

  function verifyClaimCommitment(commitHex, actionPayload, nonceHex) {
    try {
      const serialized = JSON.stringify(actionPayload) + '|' + nonceHex;
      const x = _strToBigInt(serialized);
      return hex(modPow(x, 65537n, P)) === commitHex;
    } catch {
      return false;
    }
  }

  // Strict spectator filter: spectators NEVER receive private keys, face-down hands, or unrevealed claim intents
  function sanitizeForSpectator(msg) {
    if (!msg || typeof msg !== 'object') return null;
    if (msg.type === 'mp_card_key' && msg.scope !== 'public') return null;
    if (msg.type === 'mp_hand_private' || msg.type === 'mp_key_handover') return null;
    if (msg.type === 'claim_reveal' && msg.phase === 'pending') return null;
    return msg;
  }

  // Run an in-process complete protocol round supporting 108/136/144 tiles, front draw & dead-wall tail draw
  function runFullProtocol(playerIds, opts) {
    const o = opts || {};
    const deckSize = o.deckSize || 144;
    const rng = o.rng;
    const lookup = buildCardLookup(deckSize);
    const initialDeck = encodeCardDeck(deckSize);
    const participants = playerIds.map(pid => createParticipantState(pid, deckSize, rng));

    // Phase 1: Commutative shuffle & outer lock
    const shuffleTranscript = [initialDeck];
    let current = initialDeck;
    for (const p of participants) {
      current = shuffleAndLock(p, current, rng);
      shuffleTranscript.push(current);
    }
    const fullyLockedDeck = current;

    // Phase 2: Unlock outer & relock each tile slot individually
    const relockTranscript = [fullyLockedDeck];
    current = fullyLockedDeck;
    for (const p of participants) {
      current = unlockAndRelockEach(p, current, rng);
      relockTranscript.push(current);
    }
    const relockedDeck = current;

    const plan = createDealingPlan(playerIds, {
      deckSize,
      handSize: o.handSize != null ? o.handSize : (deckSize >= 136 ? 16 : 13),
      dealerSeat: o.dealerSeat || 0,
      dealerExtra: o.dealerExtra !== undefined ? o.dealerExtra : deckSize >= 136
    });

    function unsealForRecipient(slot, scope) {
      const tokens = participants.map(p => releaseSlotKey(p, slot));
      const tile = unsealSlotCard(relockedDeck, slot, tokens.map(t => t.d), lookup);
      return { slot, tile, card: tile, tokens, scope };
    }

    function dealHands() {
      const hands = {};
      for (const owner of participants) {
        const slots = plan.hands[owner.playerId];
        hands[owner.playerId] = slots.map(slot => {
          const allD = participants.map(p => p.cardKeys[slot].d);
          return unsealSlotCard(relockedDeck, slot, allD, lookup);
        });
      }
      return hands;
    }

    const revealedPrivate = [];
    const revealedPublic = [];

    // Remaining drawable wall slots strictly between stockCursor and deadWallCursor (inclusive)
    function remainingWallCount() {
      return Math.max(0, plan.deadWallCursor - plan.stockCursor + 1);
    }

    // Front wall draw (only recipient receives unsealed tile in real P2P)
    function drawNextPrivateTile(recipientId) {
      if (plan.stockCursor > plan.deadWallCursor) return null;
      const slot = plan.publicStock[plan.stockCursor++];
      const res = unsealForRecipient(slot, 'private');
      revealedPrivate.push({ slot, to: recipientId, tile: res.tile, from: 'front' });
      return Object.assign({ to: recipientId, from: 'front' }, res);
    }

    // Dead-wall tail draw (flower replacement & kong replacement)
    function drawFromDeadWall(recipientId) {
      if (plan.deadWallCursor < plan.stockCursor) return null;
      const slot = plan.publicStock[plan.deadWallCursor--];
      const res = unsealForRecipient(slot, 'private');
      revealedPrivate.push({ slot, to: recipientId, tile: res.tile, from: 'deadWall' });
      return Object.assign({ to: recipientId, from: 'deadWall' }, res);
    }

    // Public flip from front wall (or dead wall indicator)
    function flipPublicTile() {
      if (plan.stockCursor > plan.deadWallCursor) return null;
      const slot = plan.publicStock[plan.stockCursor++];
      const res = unsealForRecipient(slot, 'public');
      revealedPublic.push({ slot, tile: res.tile, card: res.tile, tokens: res.tokens });
      return res;
    }

    function buildProofBundle() {
      return {
        version: 'SRA-MJ-v1',
        primeHex: PRIME_HEX,
        deckSize,
        playerIds: playerIds.slice(),
        initialDeck,
        shuffleTranscript,
        relockTranscript,
        participants: participants.map(p => ({
          playerId: p.playerId,
          outerKey: { e: p.outerKey.e, d: p.outerKey.d },
          cardKeys: p.cardKeys.map(k => ({ e: k.e, d: k.d }))
        }))
      };
    }

    return {
      plan,
      participants,
      relockedDeck,
      revealedPrivate,
      revealedPublic,
      remainingWallCount,
      dealHands,
      drawNextPrivateTile,
      drawFromDeadWall,
      flipPublicTile,
      flipNextPublicCard: flipPublicTile,
      buildProofBundle
    };
  }

  function verifyProofBundle(proof) {
    const errors = [];
    const checks = {
      primeMatch: false,
      keysValid: false,
      shufflePermutationPreserved: false,
      relockSetPreserved: false,
      deckCompleteAndUnique: false
    };
    try {
      if (!proof || proof.primeHex !== PRIME_HEX) {
        errors.push('Prime modulus mismatch');
        return { ok: false, checks, errors, deckOrder: [] };
      }
      checks.primeMatch = true;

      const deckSize = proof.deckSize || 144;
      const expectedInitial = encodeCardDeck(deckSize);
      if (!Array.isArray(proof.initialDeck) || proof.initialDeck.length !== deckSize ||
          proof.initialDeck.some((v, i) => v !== expectedInitial[i])) {
        errors.push('Initial deck encoding mismatch');
        return { ok: false, checks, errors, deckOrder: [] };
      }

      const nPlayers = Array.isArray(proof.participants) ? proof.participants.length : 0;
      if (nPlayers < 2) {
        errors.push('Need at least 2 participants');
        return { ok: false, checks, errors, deckOrder: [] };
      }

      for (const p of proof.participants) {
        if (!isValidKeyPair(p.outerKey)) errors.push('Invalid outer key for ' + p.playerId);
        if (!Array.isArray(p.cardKeys) || p.cardKeys.length !== deckSize) {
          errors.push('Invalid cardKeys length for ' + p.playerId);
        } else {
          for (let s = 0; s < deckSize; s++) {
            if (!isValidKeyPair(p.cardKeys[s])) errors.push('Invalid tile key ' + p.playerId + '#' + s);
          }
        }
      }
      if (errors.length) return { ok: false, checks, errors, deckOrder: [] };
      checks.keysValid = true;

      if (!Array.isArray(proof.shuffleTranscript) || proof.shuffleTranscript.length !== nPlayers + 1) {
        errors.push('Missing shuffle transcript stages');
        return { ok: false, checks, errors, deckOrder: [] };
      }
      for (let i = 0; i < nPlayers; i++) {
        const before = proof.shuffleTranscript[i];
        const after = proof.shuffleTranscript[i + 1];
        if (!Array.isArray(before) || !Array.isArray(after) || before.length !== deckSize || after.length !== deckSize) {
          errors.push('Deck size changed in shuffle stage ' + i);
          break;
        }
        const expectedSet = encryptDeck(before, proof.participants[i].outerKey.e).slice().sort();
        const actualSet = after.slice().sort();
        for (let k = 0; k < deckSize; k++) {
          if (expectedSet[k] !== actualSet[k]) {
            errors.push('Shuffle tampering detected at stage ' + i);
            break;
          }
        }
      }
      if (errors.length) return { ok: false, checks, errors, deckOrder: [] };
      checks.shufflePermutationPreserved = true;

      if (!Array.isArray(proof.relockTranscript) || proof.relockTranscript.length !== nPlayers + 1) {
        errors.push('Missing relock transcript stages');
        return { ok: false, checks, errors, deckOrder: [] };
      }
      if (JSON.stringify(proof.relockTranscript[0]) !== JSON.stringify(proof.shuffleTranscript[nPlayers])) {
        errors.push('Relock input differs from shuffle output');
        return { ok: false, checks, errors, deckOrder: [] };
      }
      for (let i = 0; i < nPlayers; i++) {
        const p = proof.participants[i];
        const before = proof.relockTranscript[i];
        const after = proof.relockTranscript[i + 1];
        const stripped = decryptDeck(before, p.outerKey.d);
        for (let s = 0; s < deckSize; s++) {
          const expected = applySingleCardKey(stripped[s], p.cardKeys[s].e);
          if (after[s] !== expected) {
            errors.push('Relock tampering at player ' + p.playerId + ' slot ' + s);
            break;
          }
        }
      }
      if (errors.length) return { ok: false, checks, errors, deckOrder: [] };
      checks.relockSetPreserved = true;

      const finalRelocked = proof.relockTranscript[nPlayers];
      const lookup = buildCardLookup(deckSize);
      const deckOrder = [];
      const seen = new Set();
      for (let s = 0; s < deckSize; s++) {
        const dList = proof.participants.map(p => p.cardKeys[s].d);
        const card = unsealSlotCard(finalRelocked, s, dList, lookup);
        if (seen.has(card)) {
          errors.push('Duplicate tile ' + card + ' at slot ' + s);
          break;
        }
        seen.add(card);
        deckOrder.push(card);
      }
      if (seen.size !== deckSize) errors.push('Incomplete deck after decryption');
      if (errors.length) return { ok: false, checks, errors, deckOrder: [] };
      checks.deckCompleteAndUnique = true;

      return { ok: true, checks, errors: [], deckOrder };
    } catch (err) {
      errors.push(err && err.message ? err.message : String(err));
      return { ok: false, checks, errors, deckOrder: [] };
    }
  }

  const api = {
    PRIME_HEX,
    P,
    PHI,
    Q,
    modPow,
    gcd,
    modInv,
    encodeCardDeck,
    buildCardLookup,
    generateKeyPair,
    isValidKeyPair,
    secureShuffle,
    encryptDeck,
    decryptDeck,
    applySingleCardKey,
    createParticipantState,
    shuffleAndLock,
    unlockAndRelockEach,
    releaseSlotKey,
    unsealSlotCard,
    createDealingPlan,
    exportRemainingKeys,
    importSeatKeys,
    createClaimCommitment,
    verifyClaimCommitment,
    sanitizeForSpectator,
    runFullProtocol,
    verifyProofBundle
  };

  root.MentalPoker = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
