import type { PlayerId, RivalsLocation, RivalsPending, RivalsResource, RivalsSiteRef, RivalsSlotId, RivalsThemeSet } from '../../../../types';
import { RIVALS_RESOURCES } from '../../../../types';
import { calculateVictoryPoints } from '../../../../scoring/points';
import { RIVALS_CARDS } from '../../catalogue';
import {
  compact,
  demandFromOpponent,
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
  transfer,
  usedThisTurn,
} from '../../core';
import {
  cardAtLocation,
  commercePoints,
  hasPrincipalityCard,
  isRivalsBuilding,
  isSiteLocation,
  ownCards,
  patchPrincipality,
  payRivalsResources,
  principalityCards,
  regionsBesideLocation,
  rivalsResourcesOf,
  sameLocation,
  totalRivalsResources,
  type RivalsGame,
} from '../../state';
import type { RivalsPlacedInfo } from '../types';
import type { RivalsAbilityRules, RivalsSetRules } from '../rulesTypes';
import {
  addToRegion,
  extOf,
  gain,
  hasCity,
  levelOf,
  masterMerchantsAlliance,
  opponent,
  patchExt,
  payFromRegion,
  prin,
  regionAt,
  setLevelAt,
} from '../eraOfIntrigue/darkness';

// The Era of Merchant Princes' card effects and events (Age of Darkness
// pp. 12-15).

const SET: RivalsThemeSet = 'eraOfMerchantPrinces';

export interface MerchantPrincesExt {
  // Hergild the Master Merchant: this turn's player trades 1:1 with the
  // resources they have a trade ship for.
  hergild?: PlayerId;
}

export const merchantExt = (state: RivalsGame): Partial<MerchantPrincesExt> => extOf<MerchantPrincesExt>(state, SET);

export const RESIDENCES: readonly string[] = ['clothMerchantsResidence', 'paperMerchantsResidence'];

const vp = (state: RivalsGame, pid: PlayerId) => calculateVictoryPoints(state, pid, true);

export function tradeShips(state: RivalsGame, pid: PlayerId): RivalsPlacedInfo[] {
  return ownCards(prin(state, pid)).filter((x) => x.def.kind === 'unitTradeShip');
}

// The resources a player has a (common, one-resource) trade ship for.
export function shipResources(state: RivalsGame, pid: PlayerId): RivalsResource[] {
  return [...new Set(tradeShips(state, pid).map((x) => x.def.tradeShipResource).filter((r): r is RivalsResource => !!r))];
}

// A player's Residences and their book level (0-3).
export function residencesOf(state: RivalsGame, pid: PlayerId): Array<RivalsPlacedInfo & { level: number }> {
  return ownCards(prin(state, pid))
    .filter((x) => RESIDENCES.includes(x.def.id))
    .map((x) => ({ ...x, level: levelOf(x.placed, x.def) - 1 }));
}

const hasResources = (state: RivalsGame, pid: PlayerId) => totalRivalsResources(prin(state, pid)) > 0;

// The Hergild trade's requirement (also the UI's).
export function hergildIssue(state: RivalsGame, pid: PlayerId): string | null {
  const ships = tradeShips(state, pid).length;
  if (!hasPrincipalityCard(prin(state, pid), 'commercialHarbor') && ships < 2) return 'Requires a Commercial Harbor or 2 trade ships';
  return shipResources(state, pid).length > 0 ? null : 'Requires a trade ship for a resource';
}

// The building site "right beside" a city building: the other site of the
// same column (above ↔ 2nd above, below ↔ 2nd below). ASSUMPTION: the
// Lighthouse's "directly adjacent" means this one site.
export function besideSite(loc: RivalsSiteRef): RivalsSiteRef {
  const pair: Record<RivalsSlotId, RivalsSlotId> = { above: 'above2', above2: 'above', below: 'below2', below2: 'below' };
  return { settlementIndex: loc.settlementIndex, slot: pair[loc.slot] };
}

// The trade ship a Lighthouse at `loc` serves (if any).
export function lighthouseShip(state: RivalsGame, pid: PlayerId, loc: RivalsLocation): { site: RivalsSiteRef; cardId: string } | null {
  if (!isSiteLocation(loc)) return null;
  const site = besideSite(loc);
  const placed = cardAtLocation(prin(state, pid), site);
  const def = placed && placed.owner === undefined ? RIVALS_CARDS[placed.cardId] : undefined;
  return def?.kind === 'unitTradeShip' ? { site, cardId: def.id } : null;
}

// The two regions beside a road complement (top / bottom of its road).
function roadRegions(loc: RivalsLocation): Array<{ row: 'top' | 'bottom'; index: number }> {
  if (isSiteLocation(loc) || loc.at !== 'road') return [];
  return [
    { row: 'top', index: loc.index },
    { row: 'bottom', index: loc.index },
  ];
}

// Hour of the Master Merchants / the Craft Guild: rotate every Residence below
// level 3; `bonus` = a Residence already at level 3 gives its region 1.
function rotateResidences(state: RivalsGame, pid: PlayerId, bonus: boolean): [RivalsGame, number] {
  let next = state;
  let rotated = 0;
  for (const r of residencesOf(state, pid)) {
    if (r.level < 3) {
      next = setLevelAt(next, pid, r.loc, levelOf(r.placed, r.def) + 1);
      rotated++;
    } else if (bonus) {
      for (const { row, index } of regionsBesideLocation(prin(next, pid), r.loc)) next = patchPrincipality(next, pid, (p) => addToRegion(p, row, index, 1));
    }
  }
  return [next, rotated];
}

// The resource types a player's Fortunate Trade Voyage may bring: each trade
// ship's, and the Large Trade Ship's left and right regions.
export function voyageChoices(state: RivalsGame, pid: PlayerId): RivalsResource[] {
  const p = prin(state, pid);
  const out = new Set<RivalsResource>();
  for (const x of tradeShips(state, pid)) {
    if (x.def.tradeShipResource) out.add(x.def.tradeShipResource);
    if (x.def.id === 'largeTradeShip') for (const { row, index } of regionsBesideLocation(p, x.loc)) out.add(regionAt(p, row, index)!.resource);
  }
  return RIVALS_RESOURCES.filter((r) => out.has(r));
}

export const ERA_OF_MERCHANT_PRINCES_RULES: RivalsSetRules = {
  set: SET,
  actions: {
    gero: {
      requirement: (state, pid) => (tradeShips(state, pid).length >= 2 ? null : 'Requires at least 2 trade ships'),
      play: ({ state, playerId, action }) => {
        const res = action.resources ?? [];
        if (res.length < 1 || res.length > 2) throw new Error('Take 1 or 2 resources');
        return gainEach(state, playerId, res);
      },
    },
    guildMaster: {
      play: ({ state, playerId, action }) => {
        const res = action.resources ?? [];
        if (res.length > 2) throw new Error('Take up to 2 resources');
        return gainEach(state, playerId, res);
      },
    },
    hergild: {
      requirement: (state, pid) => hergildIssue(state, pid),
      play: ({ state, playerId }) => patchExt<MerchantPrincesExt>(state, SET, (e) => ({ ...e, hergild: playerId })),
    },
    maritimeTradeMonopoly: {
      requirement: (state, pid) => {
        const oppId = opponent(state, pid);
        if (tradeShips(state, pid).length <= tradeShips(state, oppId).length) return 'You need more trade ships than your opponent';
        return hasResources(state, oppId) ? null : 'Your opponent has no resources';
      },
      play: ({ state, playerId, opponentId, action }) => {
        const max = Math.min(2, tradeShips(state, playerId).length - tradeShips(state, opponentId).length);
        return demandFromOpponent(state, playerId, opponentId, action.resources ?? [], max);
      },
    },
    mendicants: {
      requirement: (state, pid) => {
        const oppId = opponent(state, pid);
        if (state.rivals.tradeHolder !== oppId) return 'Your opponent doesn’t hold the Trade Advantage';
        return hasResources(state, oppId) ? null : 'Your opponent has no resources';
      },
      play: ({ before, state, playerId, opponentId, action }) => {
        const max = vp(before, opponentId) > vp(before, playerId) ? 2 : 1;
        return demandFromOpponent(state, playerId, opponentId, action.resources ?? [], max);
      },
    },
    tacticalRetreat: {
      requirement: (state, pid) => {
        const oppId = opponent(state, pid);
        if (foreignBuildings(state, pid).length === 0) return 'You have no building in your opponent’s principality';
        return hasResources(state, oppId) ? null : 'Your opponent has no resources';
      },
      play: ({ state, playerId, opponentId, action, events }) => {
        const target = action.targetSlot;
        if (!target || !foreignBuildings(state, playerId).some((l) => sameLocation(l, target))) {
          throw new Error('Choose one of your buildings in your opponent’s principality');
        }
        const [fromOpp, fromSupply] = action.resources ?? [];
        if (!fromOpp || !fromSupply) throw new Error('Choose the resource from your opponent and the one from the supply');
        if (rivalsResourcesOf(prin(state, opponentId))[fromOpp] <= 0) throw new Error('Your opponent does not have that resource');
        const name = RIVALS_CARDS[cardAtLocation(prin(state, opponentId), target)!.cardId]?.name ?? 'a building';
        let next = sendPlacedCardAway(state, opponentId, { ...target, in: opponentId }, 'discard', false);
        next = transfer(next, opponentId, playerId, [fromOpp])[0];
        next = gainEach(next, playerId, [fromSupply]);
        events.push({ kind: 'choice', playerId, text: `Tactical Retreat: removed ${name}, took ${fromOpp} and ${fromSupply}` });
        return next;
      },
    },
    tradeMonopoly: {
      requirement: (state, pid) => (hasResources(state, opponent(state, pid)) ? null : 'Your opponent has no resources'),
      play: ({ state, playerId, opponentId, action }) => {
        const res = action.resources ?? [];
        if (res.length < 1 || res.length > 3 || res.some((r) => r !== res[0])) throw new Error('Demand 1-3 resources of one type');
        const back = action.giveResources?.[0];
        return demandFromOpponent(state, playerId, opponentId, res, 3, back, true);
      },
    },
  },
  builds: {
    commercialMetropolis: {
      requirement: (state, pid) =>
        residencesOf(state, pid).some((r) => r.level >= 3) || commercePoints(prin(state, pid)) >= 6
          ? null
          : 'Requires a Residence at its highest level or 6 commerce points',
    },
    clothMerchantsResidence: { requirement: (state, pid) => (hasCity(prin(state, pid)) ? null : 'Requires a city') },
    paperMerchantsResidence: { requirement: (state, pid) => (hasCity(prin(state, pid)) ? null : 'Requires a city') },
    lighthouse: {
      requirement: (state, pid) =>
        hasPrincipalityCard(prin(state, pid), 'commercialHarbor') || tradeShips(state, pid).length >= 2
          ? null
          : 'Requires a Commercial Harbor or 2 trade ships',
    },
    olaf: { onBuild: ({ state }) => markUsedThisTurn(state, 'new:olaf') },
    craftGuild: {
      onBuild: ({ state, playerId, events }) => {
        const [next, rotated] = rotateResidences(state, playerId, false);
        if (rotated > 0) {
          events.push({ kind: 'choice', playerId, text: `Craft Guild: rotated ${rotated} Residence${rotated === 1 ? '' : 's'}` });
          return next;
        }
        return enqueue(next, compact([resourceChoice(next, playerId, 'card', 2, { cardId: 'craftGuild' })]));
      },
    },
  },
  abilities: {
    // Once per turn: 1 resource from one region beside its road into the other.
    tradingPost: {
      usable: ({ state, playerId, location, ability }) => {
        if (usedThisTurn(state, `tradingPost@${locationKey(location)}`) > 0) return 'Already used this turn';
        const [a, b] = roadRegions(location).map((r) => regionAt(prin(state, playerId), r.row, r.index));
        if (!a || !b) return 'No regions beside this road';
        const down = a.stored > 0 && b.stored < 3;
        const up = b.stored > 0 && a.stored < 3;
        const ok = ability === 'up' ? up : ability === 'down' ? down : up || down;
        return ok ? null : 'Nothing to move between these regions';
      },
      use: ({ state, playerId, location, action, events }) => {
        const [top, bottom] = roadRegions(location);
        const fromTop = action.ability !== 'up';
        const from = fromTop ? top! : bottom!;
        const to = fromTop ? bottom! : top!;
        let next = markUsedThisTurn(state, `tradingPost@${locationKey(location)}`);
        const p = prin(next, playerId);
        const src = regionAt(p, from.row, from.index)!;
        const dst = regionAt(p, to.row, to.index)!;
        if (src.stored <= 0 || dst.stored >= 3) throw new Error('Nothing to move between these regions');
        next = patchPrincipality(next, playerId, (pr) => addToRegion(addToRegion(pr, from.row, from.index, -1), to.row, to.index, 1));
        events.push({ kind: 'trade', playerId, text: `Trading Post: traded 1 ${src.resource} → ${dst.resource}` });
        return next;
      },
    },
    clothMerchantsResidence: residenceRotation('sheep'),
    paperMerchantsResidence: residenceRotation('wood'),
    // Once per turn: move resources between 2 regions of one type, or 3 resources → 1 other.
    wainwright: {
      usable: ({ state, location }) => (usedThisTurn(state, `wainwright@${locationKey(location)}`) > 0 ? 'Already used this turn' : null),
      use: ({ state, playerId, location, action, events }) => {
        let next = markUsedThisTurn(state, `wainwright@${locationKey(location)}`);
        if (action.ability === 'move') {
          const params = (action.params ?? {}) as { from?: { row: 'top' | 'bottom'; index: number }; to?: { row: 'top' | 'bottom'; index: number }; count?: number };
          const { from, to } = params;
          const p = prin(next, playerId);
          const a = from && regionAt(p, from.row, from.index);
          const b = to && regionAt(p, to.row, to.index);
          if (!a || !b || a === b || a.resource !== b.resource) throw new Error('Choose 2 of your regions of the same type');
          const n = Math.max(1, Math.min(params.count ?? 1, a.stored, 3 - b.stored));
          if (a.stored <= 0 || b.stored >= 3) throw new Error('Nothing to move');
          next = patchPrincipality(next, playerId, (pr) => addToRegion(addToRegion(pr, from!.row, from!.index, -n), to!.row, to!.index, n));
          events.push({ kind: 'trade', playerId, text: `Wainwright: moved ${n} ${a.resource} between regions` });
          return next;
        }
        const give = action.giveResources ?? [];
        const receive = action.resources?.[0];
        if (give.length !== 3 || !receive || give.includes(receive)) throw new Error('Give 3 resources for 1 different resource');
        if (!holds(rivalsResourcesOf(prin(next, playerId)), give)) throw new Error('You do not have those resources');
        for (const g of give) next = patchPrincipality(next, playerId, (pr) => payRivalsResources(pr, { [g]: 1 }));
        const [after, got] = gain(next, playerId, receive, 1);
        if (got === 0) throw new Error(`No room to store ${receive}`);
        events.push({ kind: 'trade', playerId, text: `Wainwright: traded ${namesOf(give)} → ${receive}` });
        return give.every((g) => g === give[0]) ? masterMerchantsAlliance(after, playerId, give[0]!, 3, events) : after;
      },
    },
    // In a later turn: demand 1-2 resources, give 1 back; then Olaf leaves.
    olaf: {
      usable: ({ state, opponentId }) => {
        if (usedThisTurn(state, 'new:olaf') > 0) return 'Only in your later turns';
        return hasResources(state, opponentId) ? null : 'Your opponent has no resources';
      },
      use: ({ state, playerId, opponentId, location, action, events }) => {
        let next = demandFromOpponent(state, playerId, opponentId, action.resources ?? [], 2, action.giveResources?.[0], true);
        next = sendPlacedCardAway(next, playerId, location, 'discard', false);
        events.push({ kind: 'choice', playerId, text: `Olaf: took ${namesOf(action.resources ?? [])}, gave back ${action.giveResources?.[0]}; Olaf goes to the discard pile` });
        return next;
      },
    },
    // 1 gold: a trade ship from the discard pile into your hand.
    shipBuilder: {
      usable: ({ state, playerId }) => {
        if (rivalsResourcesOf(prin(state, playerId)).gold < 1) return 'Costs 1 gold';
        return state.rivals.discardPile.some((c) => RIVALS_CARDS[c.cardId]?.kind === 'unitTradeShip') ? null : 'No trade ship on the discard pile';
      },
      use: ({ state, playerId, action, events }) => {
        const i = action.option ?? -1;
        const card = state.rivals.discardPile[i];
        if (!card || RIVALS_CARDS[card.cardId]?.kind !== 'unitTradeShip') throw new Error('Choose a trade ship on the discard pile');
        let next = patchPrincipality(state, playerId, (p) => payRivalsResources(p, { gold: 1 }));
        next = { ...next, rivals: { ...next.rivals, discardPile: next.rivals.discardPile.filter((_, k) => k !== i) } };
        next = patchPrincipality(next, playerId, (p) => ({ ...p, hand: [...p.hand, { cardId: card.cardId, set: card.set }] }));
        events.push({ kind: 'choice', playerId, text: `Ship Builder: paid 1 gold for the ${RIVALS_CARDS[card.cardId]!.name} on the discard pile` });
        return next;
      },
    },
    // Once per turn: a Residence 1 level back for 2 resources of choice.
    commercialHarbor: {
      usable: ({ state, playerId }) => {
        if (usedThisTurn(state, 'commercialHarbor') > 0) return 'Already used this turn';
        return residencesOf(state, playerId).some((r) => r.level >= 1) ? null : 'No Residence above level 0';
      },
      use: ({ state, playerId, action, events }) => {
        const target = action.target;
        const res = residencesOf(state, playerId).find((r) => target && sameLocation(r.loc, target));
        if (!res || res.level < 1) throw new Error('Choose one of your Residences above level 0');
        const picks = action.resources ?? [];
        if (picks.length !== 2) throw new Error('Take 2 resources');
        let next = markUsedThisTurn(state, 'commercialHarbor');
        next = setLevelAt(next, playerId, res.loc, levelOf(res.placed, res.def) - 1);
        next = gainEach(next, playerId, picks);
        events.push({ kind: 'choice', playerId, text: `Commercial Harbor: turned the ${res.def.name} back, took ${namesOf(picks)}` });
        return next;
      },
    },
    // Once per turn: the trade ship right beside it trades 1:1 (the Large
    // Trade Ship: 1 of its left / right region).
    lighthouse: {
      usable: ({ state, playerId, location }) => {
        if (usedThisTurn(state, `lighthouse@${locationKey(location)}`) > 0) return 'Already used this turn';
        const ship = lighthouseShip(state, playerId, location);
        if (!ship) return 'No trade ship right beside the Lighthouse';
        return null;
      },
      use: ({ state, playerId, location, action, events }) => {
        const ship = lighthouseShip(state, playerId, location);
        if (!ship) throw new Error('No trade ship right beside the Lighthouse');
        const receive = action.resources?.[0];
        if (!receive) throw new Error('Choose the resource you receive');
        let next = markUsedThisTurn(state, `lighthouse@${locationKey(location)}`);
        let give: RivalsResource;
        if (ship.cardId === 'largeTradeShip') {
          const p = prin(next, playerId);
          const side = (action.params?.side as 'left' | 'right' | undefined) ?? 'left';
          const regs = ship.site.slot === 'above' || ship.site.slot === 'above2' ? 'top' : 'bottom';
          const index = side === 'right' ? ship.site.settlementIndex + 1 : ship.site.settlementIndex;
          const reg = regionAt(p, regs, index);
          if (!reg || reg.stored < 1) throw new Error('That region holds nothing');
          give = reg.resource;
          next = payFromRegion(next, playerId, regs, index, 1);
        } else {
          give = RIVALS_CARDS[ship.cardId]!.tradeShipResource!;
          if (rivalsResourcesOf(prin(next, playerId))[give] < 1) throw new Error(`You have no ${give}`);
          next = patchPrincipality(next, playerId, (p) => payRivalsResources(p, { [give]: 1 }));
        }
        if (give === receive) throw new Error('Trade for a different resource');
        const [after, got] = gain(next, playerId, receive, 1);
        if (got === 0) throw new Error(`No room to store ${receive}`);
        events.push({ kind: 'trade', playerId, text: `Lighthouse: traded 1 ${give} → ${receive}` });
        return after;
      },
    },
    // A foreign card: once per turn, 1 gold buys 1 resource from the host.
    // ASSUMPTION: the gold goes to the opponent (it's a purchase from them).
    tradingStation: {
      usable: ({ state, playerId, opponentId, location }) => {
        if (usedThisTurn(state, `tradingStation@${locationKey(location)}`) > 0) return 'Already used this turn';
        if (rivalsResourcesOf(prin(state, playerId)).gold < 1) return 'Costs 1 gold';
        return hasResources(state, opponentId) ? null : 'Your opponent has no resources';
      },
      use: ({ state, playerId, opponentId, location, action, events }) => {
        const want = action.resources?.[0];
        if (!want) throw new Error('Choose the resource you buy');
        if (rivalsResourcesOf(prin(state, opponentId))[want] <= 0) throw new Error('Your opponent does not have that resource');
        let next = markUsedThisTurn(state, `tradingStation@${locationKey(location)}`);
        const [moved, got] = transfer(next, opponentId, playerId, [want]);
        if (got.length === 0) throw new Error(`No room to store ${want}`);
        next = patchPrincipality(moved, playerId, (p) => payRivalsResources(p, { gold: 1 }));
        next = gain(next, opponentId, 'gold', 1)[0];
        events.push({ kind: 'trade', playerId, text: `Trading Station: bought 1 ${want} for 1 gold` });
        return next;
      },
    },
  },
  setActions: {
    // Hergild's 1:1 trades (`params: { give, receive }`).
    hergildTrade: (state, action, events) => {
      const pid = action.playerId;
      if (state.phase !== 'main' || state.playerOrder[state.currentPlayerIndex] !== pid) throw new Error('Trade in your Action phase');
      if (merchantExt(state).hergild !== pid) throw new Error('Play Hergild first');
      const give = action.params?.give as RivalsResource | undefined;
      const receive = action.params?.receive as RivalsResource | undefined;
      if (!give || !receive || give === receive) throw new Error('Trade 1 resource for a different one');
      if (!shipResources(state, pid).includes(give)) throw new Error(`You have no ${give} trade ship`);
      if (rivalsResourcesOf(prin(state, pid))[give] < 1) throw new Error(`You have no ${give}`);
      let next = patchPrincipality(state, pid, (p) => payRivalsResources(p, { [give]: 1 }));
      const [after, got] = gain(next, pid, receive, 1);
      if (got === 0) throw new Error(`No room to store ${receive}`);
      next = after;
      events.push({ kind: 'trade', playerId: pid, text: `Hergild: traded 1 ${give} → ${receive}` });
      return next;
    },
  },
  events: {
    capriciousSea: {
      resolve: (state, roller, events) => {
        const die = state.rivals.productionDie ?? 1;
        const items: RivalsPending[] = [];
        let next = state;
        events.push({ kind: 'eventCard', playerId: roller, text: die <= 4 ? `Capricious Sea: Calm Sea (${die})` : `Capricious Sea: Storm (${die})` });
        for (const pid of inTurnOrder(state)) {
          const ships = tradeShips(next, pid);
          if (ships.length === 0) continue;
          if (die <= 4) {
            const c = resourceChoice(next, pid, 'card', ships.length, { cardId: 'capriciousSea' });
            if (c) items.push(c);
          } else if (!hasPrincipalityCard(prin(next, pid), 'lighthouse')) {
            if (ships.length === 1) {
              next = sendPlacedCardAway(next, pid, ships[0]!.loc, 'stack', true);
              events.push({ kind: 'choice', playerId: pid, text: `Capricious Sea: lost the ${ships[0]!.def.name}` });
            } else {
              items.push({ kind: 'loseCard', playerId: pid, reason: 'card', cardId: 'capriciousSea', options: ships.map((s) => s.loc) });
            }
          }
        }
        return enqueue(next, items);
      },
    },
    fortunateTradeVoyage: {
      resolve: (state, _roller, events) => {
        let next = state;
        const items: RivalsPending[] = [];
        for (const pid of inTurnOrder(state)) {
          const choices = voyageChoices(next, pid);
          if (choices.length === 0) continue;
          if (choices.length === 1) {
            const [after, got] = gain(next, pid, choices[0]!, 2);
            next = after;
            events.push({ kind: 'choice', playerId: pid, text: `Fortunate Trade Voyage: took ${got} ${choices[0]}` });
          } else {
            items.push({ kind: 'set', playerId: pid, handler: 'eraOfMerchantPrinces.voyage', cardId: 'fortunateTradeVoyage', data: { choices } });
          }
        }
        return enqueue(next, items);
      },
    },
    hourOfTheMasterMerchants: {
      resolve: (state, _roller, events) => {
        let next = state;
        for (const pid of inTurnOrder(state)) {
          if (residencesOf(next, pid).length === 0) continue;
          next = rotateResidences(next, pid, true)[0];
          events.push({ kind: 'choice', playerId: pid, text: 'Hour of the Master Merchants: their Residences rotate' });
        }
        return next;
      },
    },
  },
  decisions: {
    // Fortunate Trade Voyage: the ship (resource type) that brings up to 2.
    'eraOfMerchantPrinces.voyage': {
      answer: (state, head, action, events) => {
        if (head.kind !== 'set') throw new Error('Not a Fortunate Trade Voyage decision');
        const choices = (head.data as { choices: RivalsResource[] }).choices;
        const r = action.resources?.[0];
        if (!r || !choices.includes(r)) throw new Error('Choose one of your trade ships’ resources');
        const [next, got] = gain(popDecision(state), head.playerId, r, 2);
        events.push({ kind: 'choice', playerId: head.playerId, text: `Fortunate Trade Voyage: took ${got} ${r}` });
        return next;
      },
    },
  },
  hooks: {
    // Brigand Camp: the host's Marketplace pays the camp's owner 1 gold.
    afterProduction: (state, _die, events) => {
      let next = state;
      for (const hostId of state.playerOrder) {
        const market = next.rivals.pending.some((d) => d.kind === 'resources' && d.reason === 'marketplace' && d.playerId === hostId);
        if (!market) continue;
        for (const x of principalityCards(prin(next, hostId))) {
          if (!x.foreign || x.def.id !== 'brigandCamp' || !x.placed.owner) continue;
          const [after, got] = gain(next, x.placed.owner, 'gold', 1);
          next = after;
          if (got > 0) events.push({ kind: 'choice', playerId: x.placed.owner, text: 'Brigand Camp: 1 gold from the opponent’s Marketplace' });
        }
      }
      return next;
    },
    // The Master Merchants' Alliance: the opponent's 2:1 / 3:1 trades.
    afterTrade: (state, pid, action, events) => {
      const n = action.mode === 'bank3to1' ? 3 : action.mode === 'mint1to1' ? 1 : 2;
      return masterMerchantsAlliance(state, pid, action.give, n, events);
    },
    onTurnEnd: (state) =>
      merchantExt(state).hergild
        ? patchExt<MerchantPrincesExt>(state, SET, (e) => {
            const { hergild: _gone, ...rest } = e;
            return rest;
          })
        : state,
  },
};

// A Residence: pay 2 of its region's resource from that region to rotate it up.
function residenceRotation(resource: RivalsResource): RivalsAbilityRules {
  return {
    usable: ({ state, playerId, location, placed }) => {
      if (isSiteLocation(location) || location.at !== 'region') return 'Not beside a region';
      if (levelOf(placed) >= 4) return 'Already at level 3';
      const reg = regionAt(prin(state, playerId), location.row, location.index);
      return reg && reg.resource === resource && reg.stored >= 2 ? null : `Its region needs 2 ${resource === 'sheep' ? 'wool' : 'lumber'}`;
    },
    use: ({ state, playerId, location, placed, events }) => {
      if (isSiteLocation(location) || location.at !== 'region') throw new Error('Not beside a region');
      const level = levelOf(placed);
      if (level >= 4) throw new Error('Already at level 3');
      let next = payFromRegion(state, playerId, location.row, location.index, 2);
      next = setLevelAt(next, playerId, location, level + 1);
      events.push({ kind: 'choice', playerId, text: `${RIVALS_CARDS[placed.cardId]?.name}: rotated to level ${level}` });
      return next;
    },
  };
}

// Your foreign buildings in the opponent's principality (Tactical Retreat),
// as locations there (`in` = the opponent).
export function foreignBuildings(state: RivalsGame, pid: PlayerId): RivalsLocation[] {
  const oppId = opponent(state, pid);
  return principalityCards(prin(state, oppId))
    .filter((x) => x.foreign && x.placed.owner === pid && isRivalsBuilding(x.def))
    .map((x) => ({ ...x.loc, in: oppId }));
}
