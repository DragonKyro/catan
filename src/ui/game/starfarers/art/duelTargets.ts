// What the acting player can do in a Starfarers Duel right now, each with
// the action it sends. As on the 3-6 player board (targets.ts), the engine is
// the oracle: an option is offered only when the reducer accepts it. Hidden
// cards (the stacks, a pirate not yet answered) are never read.

import { applyAction } from '@/game/engine';
import type { Action, GameState, PlayerId, SfdGood, SfdModuleId, SfdResource, StarfarersDuelState } from '@/game/types';
import { SFD_RESOURCES } from '@/game/types';
import { SFD_MODULE_SHORT, SFD_RESOURCE_LABEL } from './duelArt';

type DuelGame = GameState & { starfarersDuel: StarfarersDuelState };

export interface DuelOption {
  key: string;
  label: string;
  title?: string;
  action: Action;
  primary?: boolean;
}

export interface DuelTargets {
  sectors: Map<number, Action>;
  missions: Map<string, Action>;
  // Buttons for the card the flight is on (or the pirate waiting).
  flight: DuelOption[];
  // Trade and Build phase: trades at each of your trade stations, and the
  // Trade module.
  stations: Map<string, DuelOption[]>;
  moduleTrade: DuelOption[];
  // Trade and Build phase: a module bay you can build (level 1) or upgrade
  // (level 2) — clicked on your starship.
  modules: Map<SfdModuleId, Action>;
  // Trade and Build phase: ships, boosters and cannons you can build now.
  builds: DuelOption[];
  // An open decision (`starfarersDuel.choice`) the acting player answers.
  choice: DuelOption[];
}

const EMPTY: DuelTargets = {
  sectors: new Map(),
  missions: new Map(),
  flight: [],
  stations: new Map(),
  moduleTrade: [],
  modules: new Map(),
  builds: [],
  choice: [],
};

function legal(state: GameState, action: Action): boolean {
  try {
    applyAction(state, action);
    return true;
  } catch {
    return false;
  }
}

// Starship parts built from the action bar (modules are built on the ship).
export const DUEL_BUILDS = ['colonyShip', 'tradeShip', 'booster1', 'booster2', 'cannon1', 'cannon2'] as const;
export type DuelBuildItem = (typeof DUEL_BUILDS)[number];
export const DUEL_BUILD_LABEL: Record<DuelBuildItem, string> = {
  colonyShip: 'Colony ship',
  tradeShip: 'Trade ship',
  booster1: 'Booster',
  booster2: 'Booster 2',
  cannon1: 'Cannon',
  cannon2: 'Cannon 2',
};

const goodLabel = (g: SfdGood) => (g === 'tech' ? 'tech' : SFD_RESOURCE_LABEL[g as SfdResource].toLowerCase());

export function computeDuelTargets(game: DuelGame, acting: PlayerId): DuelTargets {
  const sfd = game.starfarersDuel;
  const pid = acting;
  const out: DuelTargets = {
    sectors: new Map(),
    missions: new Map(),
    flight: [],
    stations: new Map(),
    moduleTrade: [],
    modules: new Map(),
    builds: [],
    choice: [],
  };
  const tryAdd = (list: DuelOption[], opt: DuelOption) => {
    if (legal(game, opt.action)) list.push(opt);
  };

  if (game.phase === 'sfdChooseSector' || game.phase === 'sfdFlight') {
    for (let i = 0; i < 4; i++) {
      const a: Action = { type: 'sfdFlight', playerId: pid, step: 'chooseSector', sectorIndex: i };
      if (legal(game, a)) out.sectors.set(i, a);
    }
  }

  if (game.phase === 'sfdFlight') {
    const card = sfd.flight?.currentCard ?? null;
    tryAdd(out.flight, { key: 'colonize', label: 'Found a colony', title: 'Land a colony ship from your hangar: +1 VP', action: { type: 'sfdFlight', playerId: pid, step: 'colonize' }, primary: true });
    tryAdd(out.flight, { key: 'station', label: 'Build a trade station', title: 'Land a trade ship from your hangar: +1 friendship icon', action: { type: 'sfdFlight', playerId: pid, step: 'establishStation' }, primary: true });
    if (card?.trade) {
      const goods: SfdGood[] = card.trade.good === 'anyResource' ? [...SFD_RESOURCES] : [card.trade.good];
      for (const g of goods) {
        tryAdd(out.flight, { key: `buy-${g}`, label: `Buy 1 ${goodLabel(g)}`, title: `Pay ${card.trade.price} astro`, action: { type: 'sfdFlight', playerId: pid, step: 'buyResource', resource: g } });
        tryAdd(out.flight, { key: `sell-${g}`, label: `Sell 1 ${goodLabel(g)}`, title: `Get ${card.trade.price} astro`, action: { type: 'sfdFlight', playerId: pid, step: 'sellResource', resource: g } });
      }
    }
    for (const m of sfd.missionsFaceUp) {
      const a: Action = { type: 'sfdFlight', playerId: pid, step: 'completeMission', missionId: m.id };
      if (legal(game, a)) {
        out.missions.set(m.id, a);
        out.flight.push({ key: `mission-${m.id}`, label: `Complete mission #${m.number}`, action: a, primary: true });
      }
    }
    tryAdd(out.flight, { key: 'scan', label: 'Sensor scan', title: 'Look at the top cards of this sector and order them', action: { type: 'sfdFlight', playerId: pid, step: 'scan' } });
    tryAdd(out.flight, { key: 'next', label: 'Fly on ▸', title: 'Your opponent reveals the next card', action: { type: 'sfdFlight', playerId: pid, step: 'nextCard' } });
    tryAdd(out.flight, { key: 'end', label: 'End flight', action: { type: 'sfdFlight', playerId: pid, step: 'endFlight' } });
  }

  if (game.phase === 'sfdPirate') {
    tryAdd(out.flight, { key: 'fight', label: 'Fight the pirate', title: 'Your cannons + a blue die against theirs', action: { type: 'sfdPirate', playerId: pid, decision: 'fight' }, primary: true });
    tryAdd(out.flight, { key: 'pay', label: 'Pay 3 astro', title: 'Pay the pirate off and fly on', action: { type: 'sfdPirate', playerId: pid, decision: 'pay3Astro' } });
  }

  if (game.phase === 'main') {
    const ship = sfd.starships[pid];
    for (const st of ship?.tradeStations ?? []) {
      const opts: DuelOption[] = [];
      const goods: SfdGood[] = st.trade?.good === 'anyResource' ? [...SFD_RESOURCES] : st.trade ? [st.trade.good] : [];
      for (const g of goods) {
        tryAdd(opts, { key: `b-${g}`, label: `Buy ${goodLabel(g)}`, title: `Pay ${st.trade?.price} astro`, action: { type: 'sfdTrade', playerId: pid, stationId: st.id, direction: 'buy', resource: g } });
        tryAdd(opts, { key: `s-${g}`, label: `Sell ${goodLabel(g)}`, title: `Get ${st.trade?.price} astro`, action: { type: 'sfdTrade', playerId: pid, stationId: st.id, direction: 'sell', resource: g } });
      }
      if (opts.length) out.stations.set(st.id, opts);
    }
    for (const m of Object.keys(SFD_MODULE_SHORT) as SfdModuleId[]) {
      const lvl = ship?.modules[m] ?? 0;
      if (lvl >= 2) continue;
      const a: Action = { type: 'sfdBuild', playerId: pid, item: lvl === 0 ? 'module1' : 'module2', moduleId: m };
      if (legal(game, a)) out.modules.set(m, a);
    }
    for (const item of DUEL_BUILDS) {
      tryAdd(out.builds, { key: item, label: DUEL_BUILD_LABEL[item], action: { type: 'sfdBuild', playerId: pid, item } });
    }
    for (const r of SFD_RESOURCES) {
      tryAdd(out.moduleTrade, { key: `mt-${r}`, label: `Take ${goodLabel(r)}`, title: "Trade module: pay your opponent 3 astro for 1 of this resource from their cargo", action: { type: 'sfdModuleTrade', playerId: pid, resource: r } });
    }
  }

  const ch = sfd.choice;
  if (game.phase === 'sfdChoice' && ch && ch.playerId === pid) {
    if (ch.kind === 'production' || ch.kind === 'pirateReward') {
      const opts = ch.kind === 'production' ? ch.options : [...SFD_RESOURCES];
      for (const r of opts) {
        tryAdd(out.choice, { key: r, label: SFD_RESOURCE_LABEL[r], action: { type: 'sfdChoose', playerId: pid, resource: r }, primary: true });
      }
    } else if (ch.kind === 'pirateDamage') {
      if (ch.part === 'module') {
        for (const m of Object.keys(SFD_MODULE_SHORT) as SfdModuleId[]) {
          tryAdd(out.choice, { key: m, label: `${SFD_MODULE_SHORT[m]} module`, action: { type: 'sfdChoose', playerId: pid, moduleId: m } });
        }
      } else {
        const part = ch.part === 'booster' ? 'booster' : 'cannon';
        tryAdd(out.choice, { key: 'l1', label: `Lose a level 1 ${part}`, action: { type: 'sfdChoose', playerId: pid, level: 1 } });
        tryAdd(out.choice, { key: 'l2', label: `Level 2 ${part} → level 1`, action: { type: 'sfdChoose', playerId: pid, level: 2 } });
      }
    }
  }
  return out;
}

export function startingModulesAction(pid: PlayerId, modules: SfdModuleId[]): Action {
  return { type: 'sfdChoose', playerId: pid, modules };
}

export const NO_DUEL_TARGETS = EMPTY;
