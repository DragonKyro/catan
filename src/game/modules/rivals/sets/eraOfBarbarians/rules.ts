import type { PlayerId, RivalsLocation, RivalsLogEvent, RivalsPending, RivalsPrincipality, RivalsSiteRef } from '../../../../types';
import { RIVALS_RESOURCES } from '../../../../types';
import { rollDie } from '../../../../rng';
import { RIVALS_CARDS, placementOf } from '../../catalogue';
import {
  compact,
  enqueue,
  gainEach,
  holds,
  inTurnOrder,
  locationKey,
  markUsedThisTurn,
  namesOf,
  popDecision,
  resourceChoice,
  sendPlacedCardAway,
  toDiscard,
  unitsOf,
  usedThisTurn,
} from '../../core';
import {
  cardPoints,
  hasPrincipalityCard,
  heroCount,
  isRivalsUnit,
  isSiteLocation,
  legalLocationsIn,
  ownCards,
  patchPrincipality,
  patchRivals,
  payRivalsResources,
  principalityCards,
  regionsBesideLocation,
  rivalsResourcesOf,
  sameLocation,
  storageRoom,
  totalRivalsResources,
  type RivalsGame,
} from '../../state';
import type { RivalsSetRules } from '../rulesTypes';
import {
  addToRegion,
  cardsInStacks,
  chooseStackDecision,
  drawTop,
  gain,
  hasCity,
  isShip,
  levelOf,
  liftCard,
  opponent,
  prin,
  putCard,
  regionAt,
  setLevelAt,
} from '../eraOfIntrigue/darkness';

// The Era of Barbarians' card effects and events (Age of Darkness pp. 6,
// 16-18): the Barbarian Attack, the Triumph Card, the heroes' abilities.


// ---------------------------------------------------------------------------
// The Triumph Card and the barbarians
// ---------------------------------------------------------------------------

export function triumphOf(state: RivalsGame, pid: PlayerId): { loc: RivalsLocation; level: number; vp: number } | null {
  const x = ownCards(prin(state, pid)).find((c) => c.def.id === 'triumphCard');
  if (!x) return null;
  const level = levelOf(x.placed, x.def);
  return { loc: x.loc, level, vp: x.def.levels?.points?.vp?.[level - 1] ?? 0 };
}

export function canRotateTriumph(state: RivalsGame, pid: PlayerId): boolean {
  const t = triumphOf(state, pid);
  return !!t && t.level < 4;
}

function rotateTriumph(state: RivalsGame, pid: PlayerId): RivalsGame {
  const t = triumphOf(state, pid);
  if (!t || t.level >= 4) throw new Error('Your Triumph Card can’t rotate further');
  return setLevelAt(state, pid, t.loc, t.level + 1);
}

// The barbarians' strength against a player: the printed VP of their
// cities (2 each), Metropolises and city expansions, +1 per Barbarian
// Stronghold in their principality.
export function barbarianStrength(state: RivalsGame, pid: PlayerId): number {
  const p = prin(state, pid);
  let n = 0;
  for (const s of p.settlements) if (s.isCity) n += 2;
  for (const x of principalityCards(p)) {
    if (x.foreign) {
      if (x.def.id === 'barbarianStronghold') n += 1;
      continue;
    }
    const placement = placementOf(x.def);
    if (placement === 'metropolis' || (placement === 'city' && isSiteLocation(x.loc))) n += x.def.vp ?? 0;
  }
  return n;
}

// A player's units against the barbarians: one each, a hero beside Arnd /
// a ship beside the Caravel counting twice, the Border Fortress's strength
// as extra units with a Castle.
export function barbarianUnits(state: RivalsGame, pid: PlayerId): number {
  const p = prin(state, pid);
  const own = ownCards(p);
  let n = own.filter((x) => isRivalsUnit(x.def)).length;
  const inSettlement = (i: number) => own.filter((x) => isSiteLocation(x.loc) && x.loc.settlementIndex === i);
  for (const x of own) {
    if (!isSiteLocation(x.loc)) continue;
    const here = inSettlement(x.loc.settlementIndex).filter((y) => y !== x);
    if (x.def.id === 'arnd') n += here.filter((y) => y.def.kind === 'unitHero').length;
    if (x.def.id === 'caravel') n += here.filter((y) => isShip(y.def)).length;
  }
  if (hasPrincipalityCard(p, 'castle')) {
    for (const x of own) if (x.def.id === 'borderFortress') n += cardPoints(p, x, 'strength');
  }
  return n;
}

export function unitCount(state: RivalsGame, pid: PlayerId): number {
  return unitsOf(prin(state, pid)).length;
}

// ---------------------------------------------------------------------------
// Heroes
// ---------------------------------------------------------------------------

function heroLocs(state: RivalsGame, pid: PlayerId): RivalsLocation[] {
  return unitsOf(prin(state, pid), (x) => x.def.kind === 'unitHero');
}

function heroStrength(state: RivalsGame, pid: PlayerId, loc: RivalsLocation): number {
  const p = prin(state, pid);
  const x = principalityCards(p).find((c) => !c.foreign && sameLocation(c.loc, loc));
  return x ? cardPoints(p, x, 'strength') : 0;
}

// The opponent's heroes that could stand on Marie's building site (once she
// has left it).
export function marieCandidates(state: RivalsGame, pid: PlayerId, marieSite: RivalsSiteRef): RivalsLocation[] {
  const oppId = opponent(state, pid);
  const me = prin(state, pid);
  const without: RivalsPrincipality = {
    ...me,
    settlements: me.settlements.map((s, i) => {
      if (i !== marieSite.settlementIndex) return s;
      const slots = { ...s.slots };
      delete slots[marieSite.slot];
      return { ...s, slots };
    }),
  };
  return heroLocs(state, oppId).filter((loc) => {
    const placed = principalityCards(prin(state, oppId)).find((c) => sameLocation(c.loc, loc));
    if (!placed) return false;
    return legalLocationsIn(without, without, placed.def).some((l) => sameLocation(l, marieSite));
  });
}

// Marie: lift the chosen hero from the opponent onto Marie's site; Marie goes to the discard pile.
function marieTakes(state: RivalsGame, pid: PlayerId, marieSite: RivalsSiteRef, heroLoc: RivalsLocation, events: RivalsLogEvent[]): RivalsGame {
  const oppId = opponent(state, pid);
  let next = sendPlacedCardAway(state, pid, marieSite, 'discard', false);
  const [after, card] = liftCard(next, oppId, heroLoc, true);
  next = patchPrincipality(after, pid, (p) => putCard(p, marieSite, { cardId: card.cardId, set: card.set }));
  events.push({ kind: 'choice', playerId: pid, text: `Marie the Shieldmaiden: took over ${RIVALS_CARDS[card.cardId]?.name}` });
  return next;
}

// Wolfgang's takeover: the sites the opponent could put him on.
export function wolfgangSites(state: RivalsGame, pid: PlayerId): RivalsLocation[] {
  const def = RIVALS_CARDS.wolfgang!;
  const p = prin(state, pid);
  return legalLocationsIn(p, p, def);
}

// ---------------------------------------------------------------------------
// The rules
// ---------------------------------------------------------------------------

export const ERA_OF_BARBARIANS_RULES: RivalsSetRules = {
  set: 'eraOfBarbarians',
  actions: {
    allianceAgainstTheBarbarians: {
      requirement: (state, pid) => {
        if ((triumphOf(state, pid)?.vp ?? 0) < 1) return 'Requires a Triumph Card showing at least 1 VP';
        if (unitCount(state, pid) < 1) return 'Requires at least 1 unit';
        const anyRoom = state.playerOrder.some((id) => unitCount(state, id) > 0 && RIVALS_RESOURCES.some((r) => storageRoom(prin(state, id), r) > 0));
        return anyRoom ? null : 'Nobody could store a resource';
      },
      play: ({ state }) => {
        const order = inTurnOrder(state);
        const units = Object.fromEntries(order.map((pid) => [pid, unitCount(state, pid)]));
        const best = Math.max(...Object.values(units));
        const top = order.filter((pid) => units[pid] === best);
        return enqueue(
          state,
          compact(
            order.map((pid) => {
              if (units[pid]! < 1) return null;
              // The single player with the most units: up to 1 more. ASSUMPTION: a tie gives nobody the extra.
              const extra = top.length === 1 && top[0] === pid ? 1 : 0;
              return resourceChoice(state, pid, 'card', 1 + extra, { min: 1, cardId: 'allianceAgainstTheBarbarians' });
            }),
          ),
        );
      },
    },
    castellan: {
      requirement: (state, pid) => {
        const p = prin(state, pid);
        const castle = ownCards(p).find((x) => x.def.id === 'castle');
        if (!castle) return 'Requires a Castle';
        return regionsBesideLocation(p, castle.loc).some(({ row, index }) => (regionAt(p, row, index)?.stored ?? 3) < 3)
          ? null
          : 'The regions beside your Castle are full';
      },
      play: ({ state, playerId }) => {
        const p = prin(state, playerId);
        const castle = ownCards(p).find((x) => x.def.id === 'castle')!;
        let next = state;
        for (const { row, index } of regionsBesideLocation(p, castle.loc)) next = patchPrincipality(next, playerId, (pr) => addToRegion(pr, row, index, 1));
        return next;
      },
    },
    contestOfTheHeroes: {
      requirement: (state, pid) => {
        if (heroLocs(state, pid).length === 0) return 'Requires a hero';
        const room = (id: PlayerId) => RIVALS_RESOURCES.some((r) => storageRoom(prin(state, id), r) > 0);
        return room(pid) && room(opponent(state, pid)) ? null : 'Both players need room for a resource';
      },
      play: ({ state, playerId, opponentId, action, events }) => {
        const mine = action.targetSlot;
        if (!mine || !heroLocs(state, playerId).some((h) => sameLocation(h, mine))) throw new Error('Name one of your heroes');
        const theirs = heroLocs(state, opponentId);
        const their = action.secondSlot;
        if (theirs.length > 0 && (!their || !theirs.some((h) => sameLocation(h, their)))) throw new Error('Name one of your opponent’s heroes');
        const a = heroStrength(state, playerId, mine);
        const b = their && theirs.length > 0 ? heroStrength(state, opponentId, their) : 0;
        let rng = state.rngState;
        let da = 0;
        let db = 0;
        for (let guard = 0; guard < 50; guard++) {
          [da, rng] = rollDie(rng);
          [db, rng] = rollDie(rng);
          if (da + a !== db + b) break;
        }
        const winner = da + a > db + b ? playerId : opponentId;
        const loser = winner === playerId ? opponentId : playerId;
        let next: RivalsGame = { ...state, rngState: rng };
        events.push({ kind: 'choice', playerId, text: `Contest of the Heroes: ${da} + ${a} against ${db} + ${b}` });
        next = enqueue(
          next,
          compact([
            resourceChoice(next, winner, 'card', 1, { cardId: 'contestOfTheHeroes' }),
            resourceChoice(next, winner, 'card', 1, { min: 0, fromPlayer: loser, cardId: 'contestOfTheHeroes' }),
          ]),
        );
        return next;
      },
    },
    siegfried: {
      requirement: (state, pid) =>
        hasPrincipalityCard(prin(state, pid), 'castle') && heroCount(prin(state, pid)) >= 2 ? null : 'Requires a Castle and at least 2 heroes',
      play: ({ state, playerId, action, events }) => {
        if (action.option === 1) {
          events.push({ kind: 'choice', playerId, text: 'Siegfried: rotated the Triumph Card' });
          return rotateTriumph(state, playerId);
        }
        const res = action.resources ?? [];
        if (res.length < 1 || res.length > 2) throw new Error('Take 1 or 2 resources (or rotate your Triumph Card)');
        return gainEach(state, playerId, res);
      },
    },
  },
  builds: {
    caravel: { requirement: (state, pid) => (hasCity(prin(state, pid)) ? null : 'Requires a city') },
    triumphCard: { requirement: (state, pid) => (hasCity(prin(state, pid)) ? null : 'Requires a city') },
    marie: { onBuild: ({ state }) => markUsedThisTurn(state, 'new:marie') },
  },
  abilities: {
    // 1 ore + 1 wool: rotate the Border Fortress up.
    borderFortress: {
      usable: ({ state, playerId, placed }) => {
        if (levelOf(placed) >= 4) return 'Already at its highest level';
        return rivalsResourcesOf(prin(state, playerId)).ore >= 1 && rivalsResourcesOf(prin(state, playerId)).sheep >= 1 ? null : 'Costs 1 ore + 1 wool';
      },
      use: ({ state, playerId, location, placed, events }) => {
        let next = patchPrincipality(state, playerId, (p) => payRivalsResources(p, { ore: 1, sheep: 1 }));
        next = setLevelAt(next, playerId, location, levelOf(placed) + 1);
        events.push({ kind: 'choice', playerId, text: 'Border Fortress: rotated up' });
        return next;
      },
    },
    // Once per turn: 1 gold, roll — 3-5 one resource, 6 two.
    whiteRavenTavern: {
      usable: ({ state, playerId, location }) => {
        if (usedThisTurn(state, `whiteRavenTavern@${locationKey(location)}`) > 0) return 'Already used this turn';
        return rivalsResourcesOf(prin(state, playerId)).gold >= 1 ? null : 'Costs 1 gold';
      },
      use: ({ state, playerId, location, events }) => {
        let next = markUsedThisTurn(state, `whiteRavenTavern@${locationKey(location)}`);
        next = patchPrincipality(next, playerId, (p) => payRivalsResources(p, { gold: 1 }));
        const [die, rng] = rollDie(next.rngState);
        next = { ...next, rngState: rng };
        const n = die >= 6 ? 2 : die >= 3 ? 1 : 0;
        events.push({ kind: 'choice', playerId, text: `White Raven Tavern: rolled ${die} — ${n} resource${n === 1 ? '' : 's'}` });
        return n > 0 ? enqueue(next, compact([resourceChoice(next, playerId, 'card', n, { cardId: 'whiteRavenTavern' })])) : next;
      },
    },
    // In a later turn: the opponent offers 2 heroes that fit Marie's site; take 1.
    marie: {
      usable: ({ state, playerId, location }) => {
        if (usedThisTurn(state, 'new:marie') > 0) return 'Only in your later turns';
        if (!isSiteLocation(location)) return 'Not on a building site';
        return marieCandidates(state, playerId, location).length > 0 ? null : 'Your opponent has no hero that fits Marie’s site';
      },
      use: ({ state, playerId, opponentId, location, events }) => {
        if (!isSiteLocation(location)) throw new Error('Not on a building site');
        const cands = marieCandidates(state, playerId, location);
        if (cands.length === 1) return marieTakes(state, playerId, location, cands[0]!, events);
        return enqueue(state, [{ kind: 'set', playerId: opponentId, handler: 'eraOfBarbarians.marieOffer', cardId: 'marie', data: { taker: playerId, site: location } }]);
      },
    },
    // Once per turn: look at the top 3 event cards (option 0), the top 3 of a
    // draw stack (option 1, `params.stackId`), or — 1 gold — the opponent's
    // hand (option 2).
    siward: {
      usable: ({ state, location }) => (usedThisTurn(state, `siward@${locationKey(location)}`) > 0 ? 'Already used this turn' : null),
      use: ({ state, playerId, opponentId, location, action, events }) => {
        const what = action.option ?? 0;
        let next = markUsedThisTurn(state, `siward@${locationKey(location)}`);
        const stackId = action.params?.stackId as string | undefined;
        if (what === 1 && !state.rivals.drawStacks.some((st) => st.id === stackId && st.cards.length > 0)) throw new Error('Choose a draw stack with cards');
        if (what === 2) {
          if (rivalsResourcesOf(prin(state, playerId)).gold < 1) throw new Error('Costs 1 gold');
          if (prin(state, opponentId).hand.length === 0) throw new Error('Your opponent has no cards in hand');
          next = patchPrincipality(next, playerId, (p) => payRivalsResources(p, { gold: 1 }));
        }
        events.push({
          kind: 'choice',
          playerId,
          text: what === 0 ? 'Siward: looked at the top of the event stack' : what === 1 ? 'Siward: looked at the top of a draw stack' : 'Siward: paid 1 gold to look at the opponent’s hand',
        });
        return enqueue(next, [{ kind: 'set', playerId, handler: 'eraOfBarbarians.siward', cardId: 'siward', data: { what, ...(stackId ? { stackId } : {}) } }]);
      },
    },
    // Once per turn: the top card of a draw stack (`params.stackId`).
    bailiwick: {
      usable: ({ state }) => (usedThisTurn(state, 'bailiwick') > 0 ? 'Already used this turn' : cardsInStacks(state) > 0 ? null : 'The draw stacks are empty'),
      use: ({ state, playerId, action, events }) => {
        const stackId = action.params?.stackId as string | undefined;
        if (!stackId) throw new Error('Choose a draw stack');
        events.push({ kind: 'choice', playerId, text: 'Bailiwick: drew a card' });
        return drawTop(markUsedThisTurn(state, 'bailiwick'), playerId, stackId);
      },
    },
    // Once per turn: discard an unplayed unit or action card (`option` = its
    // hand index) for 1 resource of choice (`resources[0]`).
    secretBrotherhood: {
      usable: ({ state, playerId }) => {
        if (usedThisTurn(state, 'secretBrotherhood') > 0) return 'Already used this turn';
        return prin(state, playerId).hand.some((c) => sellable(c.cardId)) ? null : 'No unit or action card in your hand';
      },
      use: ({ state, playerId, action, events }) => {
        const i = action.option ?? -1;
        const card = prin(state, playerId).hand[i];
        if (!card || !sellable(card.cardId)) throw new Error('Discard a unit or action card from your hand');
        const r = action.resources?.[0];
        if (!r) throw new Error('Choose the resource you receive');
        let next = markUsedThisTurn(state, 'secretBrotherhood');
        next = patchPrincipality(next, playerId, (p) => ({ ...p, hand: p.hand.filter((_, k) => k !== i) }));
        next = toDiscard(next, card);
        next = gainEach(next, playerId, [r]);
        events.push({ kind: 'choice', playerId, text: `Secret Brotherhood: discarded ${RIVALS_CARDS[card.cardId]?.name} for 1 ${r}` });
        return next;
      },
    },
  },
  events: {
    barbarianAttack: {
      resolve: (state, _roller, events) => {
        let next = state;
        const items: RivalsPending[] = [];
        for (const pid of inTurnOrder(state)) {
          const strength = barbarianStrength(next, pid);
          const units = barbarianUnits(next, pid);
          if (units < strength) {
            const n = hasPrincipalityCard(prin(next, pid), 'secretBrotherhood') ? 1 : 2;
            events.push({ kind: 'choice', playerId: pid, text: `Barbarian Attack: ${units} units against ${strength} — ransacked` });
            const total = totalRivalsResources(prin(next, pid));
            if (total === 0) continue;
            if (total <= n) {
              const have = rivalsResourcesOf(prin(next, pid));
              next = patchPrincipality(next, pid, (p) => payRivalsResources(p, have));
              continue;
            }
            items.push({ kind: 'set', playerId: pid, handler: 'eraOfBarbarians.ransack', cardId: 'barbarianAttack', data: { count: n } });
          } else if (units > strength && hasCity(prin(next, pid))) {
            events.push({ kind: 'choice', playerId: pid, text: `Barbarian Attack: ${units} units against ${strength} — victorious` });
            const c = resourceChoice(next, pid, 'card', 2, { cardId: 'barbarianAttack' });
            if (canRotateTriumph(next, pid)) items.push({ kind: 'set', playerId: pid, handler: 'eraOfBarbarians.victory', cardId: 'barbarianAttack' });
            else if (c) items.push(c);
          } else {
            events.push({ kind: 'choice', playerId: pid, text: `Barbarian Attack: ${units} units against ${strength} — nothing happens` });
          }
        }
        return enqueue(next, items);
      },
    },
    retreatOfTheBarbarians: {
      resolve: (state) => {
        const who = inTurnOrder(state).filter((pid) => unitCount(state, pid) >= 1 && cardsInStacks(state) > 0);
        if (who.length === 0) return state;
        const spec = (pid: PlayerId) => (state.rivals.strengthHolder === pid ? { playerId: pid, max: 2, min: 0 } : { playerId: pid, max: 1, min: 1 });
        const [first, ...rest] = who.map(spec);
        return enqueue(state, [chooseStackDecision(first!.playerId, 'retreatOfTheBarbarians', { max: first!.max, min: first!.min, next: rest })]);
      },
    },
  },
  decisions: {
    // Lost to the barbarians: discard `count` resources of your choice.
    'eraOfBarbarians.ransack': {
      answer: (state, head, action, events) => {
        if (head.kind !== 'set') throw new Error('Not a Barbarian Attack decision');
        const n = Math.min((head.data as { count: number }).count, totalRivalsResources(prin(state, head.playerId)));
        const res = action.resources ?? [];
        if (res.length !== n || !holds(rivalsResourcesOf(prin(state, head.playerId)), res)) throw new Error(`Discard ${n} of your resources`);
        let next = popDecision(state);
        for (const r of res) next = patchPrincipality(next, head.playerId, (p) => payRivalsResources(p, { [r]: 1 }));
        events.push({ kind: 'choice', playerId: head.playerId, text: `Barbarian Attack: discarded ${namesOf(res)}` });
        return next;
      },
    },
    // Victorious: 2 resources of choice (`resources`), or rotate the Triumph Card (`option: 1`).
    'eraOfBarbarians.victory': {
      answer: (state, head, action, events) => {
        if (head.kind !== 'set') throw new Error('Not a Barbarian Attack decision');
        let next = popDecision(state);
        if (action.option === 1) {
          events.push({ kind: 'choice', playerId: head.playerId, text: 'Barbarian Attack: rotated the Triumph Card' });
          return rotateTriumph(next, head.playerId);
        }
        const res = action.resources ?? [];
        if (res.length > 2) throw new Error('Take up to 2 resources');
        next = gainEach(next, head.playerId, res);
        events.push({ kind: 'choice', playerId: head.playerId, text: `Barbarian Attack: took ${namesOf(res)}` });
        return next;
      },
    },
    // Marie: the opponent offers 2 of their heroes (`sites`) that fit.
    'eraOfBarbarians.marieOffer': {
      answer: (state, head, action) => {
        if (head.kind !== 'set') throw new Error('Not a Marie decision');
        const { taker, site } = head.data as { taker: PlayerId; site: RivalsSiteRef };
        const cands = marieCandidates(state, taker, site);
        const sites = (action.sites ?? []).filter((s, i, all) => all.findIndex((t) => sameLocation(s, t)) === i);
        const want = Math.min(2, cands.length);
        if (sites.length !== want || !sites.every((s) => cands.some((c) => sameLocation(c, s)))) throw new Error(`Offer ${want} of your heroes that fit Marie’s site`);
        return enqueue(popDecision(state), [{ kind: 'set', playerId: taker, handler: 'eraOfBarbarians.marieTake', cardId: 'marie', data: { site, offered: sites } }], true);
      },
    },
    'eraOfBarbarians.marieTake': {
      answer: (state, head, action, events) => {
        if (head.kind !== 'set') throw new Error('Not a Marie decision');
        const { site, offered } = head.data as { site: RivalsSiteRef; offered: RivalsLocation[] };
        const pick = action.site;
        if (!pick || !offered.some((o) => sameLocation(o, pick))) throw new Error('Take one of the offered heroes');
        return marieTakes(popDecision(state), head.playerId, site, pick, events);
      },
    },
    // Siward: the cards were shown; nothing to answer.
    'eraOfBarbarians.siward': { answer: (state) => popDecision(state) },
    // Wolfgang on Celebration: `option` = which regions beside him get 1
    // (bit 1: the first, bit 2: the second; 0 = none).
    'eraOfBarbarians.wolfgang': {
      answer: (state, head, action, events) => {
        if (head.kind !== 'set') throw new Error('Not a Wolfgang decision');
        const loc = (head.data as { loc: RivalsLocation }).loc;
        const pid = head.playerId;
        const regs = regionsBesideLocation(prin(state, pid), loc);
        const mask = action.option ?? 0;
        let next = popDecision(state);
        let took = 0;
        regs.forEach(({ row, index }, k) => {
          if (!(mask & (1 << k))) return;
          const reg = regionAt(prin(next, pid), row, index)!;
          if (reg.stored >= 3) return;
          next = patchPrincipality(next, pid, (p) => addToRegion(p, row, index, 1));
          took++;
        });
        events.push({ kind: 'choice', playerId: pid, text: `Wolfgang: took ${took} resource${took === 1 ? '' : 's'}` });
        const oppId = opponent(next, pid);
        if (took > 0 && rivalsResourcesOf(prin(next, oppId)).gold >= 2 && wolfgangSites(next, oppId).length > 0) {
          next = enqueue(next, [{ kind: 'set', playerId: oppId, handler: 'eraOfBarbarians.wolfgangTakeover', cardId: 'wolfgang', data: { from: pid, loc } }], true);
        }
        return next;
      },
    },
    // Take Wolfgang over for 2 gold (`site` in your principality) or not (`use: false`).
    'eraOfBarbarians.wolfgangTakeover': {
      answer: (state, head, action, events) => {
        if (head.kind !== 'set') throw new Error('Not a Wolfgang decision');
        const { from, loc } = head.data as { from: PlayerId; loc: RivalsLocation };
        let next = popDecision(state);
        if (action.use === false || !action.site) return next;
        const site = action.site;
        const pid = head.playerId;
        if (!wolfgangSites(next, pid).some((l) => sameLocation(l, site))) throw new Error('Wolfgang can’t go there');
        // ASSUMPTION: the 2 gold go to the supply.
        next = patchPrincipality(next, pid, (p) => payRivalsResources(p, { gold: 2 }));
        const [after, card] = liftCard(next, from, loc, false);
        next = patchPrincipality(after, pid, (p) => putCard(p, site, { cardId: card.cardId, set: card.set }));
        events.push({ kind: 'choice', playerId: pid, text: 'took Wolfgang the Street Performer over for 2 gold' });
        return next;
      },
    },
  },
  hooks: {
    // Baroc: 1 ore after a Brigand Attack (2 with your Barbarian Stronghold
    // in the opponent's principality).
    afterBrigandAttack: (state, events) => {
      let next = state;
      for (const pid of state.playerOrder) {
        if (!hasPrincipalityCard(prin(next, pid), 'baroc')) continue;
        const oppId = opponent(next, pid);
        const stronghold = principalityCards(prin(next, oppId)).some((x) => x.foreign && x.placed.owner === pid && x.def.id === 'barbarianStronghold');
        const [after, got] = gain(next, pid, 'ore', stronghold ? 2 : 1);
        next = after;
        if (got > 0) events.push({ kind: 'choice', playerId: pid, text: `Baroc the Barbarian: ${got} ore` });
      }
      return next;
    },
    // Wolfgang on Celebration (the event die): his owner may fill the regions beside him.
    afterProduction: (state) => {
      if (state.rivals.eventDie !== 'celebration') return state;
      const items: RivalsPending[] = [];
      for (const pid of inTurnOrder(state)) {
        const p = prin(state, pid);
        for (const x of ownCards(p)) {
          if (x.def.id !== 'wolfgang') continue;
          if (!regionsBesideLocation(p, x.loc).some(({ row, index }) => (regionAt(p, row, index)?.stored ?? 3) < 3)) continue;
          items.push({ kind: 'set', playerId: pid, handler: 'eraOfBarbarians.wolfgang', cardId: 'wolfgang', data: { loc: x.loc } });
        }
      }
      return enqueue(state, items);
    },
    // The Triumph Card comes into play with the first city (Theme Game: from
    // the face-up stack, beside the first free region).
    afterCenterBuild: (state, pid, kind, _idx, events) => {
      if (kind !== 'city') return state;
      const p = prin(state, pid);
      if (p.settlements.filter((s) => s.isCity).length !== 1 || hasPrincipalityCard(p, 'triumphCard')) return state;
      const i = state.rivals.faceUpStack.indexOf('triumphCard');
      if (i < 0) return state;
      let next = patchRivals(state, (r) => ({ ...r, faceUpStack: r.faceUpStack.filter((_, k) => k !== i) }));
      const free = [
        ...p.topRegions.map((reg, index) => ({ row: 'top' as const, index, free: !reg.expansion })),
        ...p.bottomRegions.map((reg, index) => ({ row: 'bottom' as const, index, free: !reg.expansion })),
      ].find((x) => x.free);
      next = patchPrincipality(next, pid, (pr) => ({
        ...pr,
        markers: [...(pr.markers ?? []), { card: { cardId: 'triumphCard', set: 'eraOfBarbarians', fromFaceUp: true, level: 1 }, ...(free ? { row: free.row, index: free.index } : {}) }],
      }));
      events.push({ kind: 'buildCenter', playerId: pid, text: 'took the Triumph Card (first city)' });
      return next;
    },
  },
};

// A hand card the Secret Brotherhood buys: a unit or an action card.
export function sellable(cardId: string): boolean {
  const def = RIVALS_CARDS[cardId];
  return !!def && (def.kind === 'action' || isRivalsUnit(def));
}

