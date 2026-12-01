import type {
  RivalsEventDieFace,
  RivalsResource,
  RivalsThemeSet,
} from '../../types';
import type { RivalsCardDef, RivalsDeckCardEntry, RivalsEventDef, RivalsPlacement, RivalsSetData } from './sets/types';
import { RIVALS_SETS, RIVALS_SET_DATA, mergeRivalsCards, type RivalsThemeSetId } from './sets/registry';

// The Rivals for Catan (2020 4th Edition Rulebook, `docs/catan rivals.pdf`,
// plus the Age of Darkness / Age of Enlightenment expansions): scenarios,
// starting principalities, center cards, and — merged from the set registry
// (sets/registry.ts) — every card definition, draw-stack list and event card.

export type { RivalsCardDef, RivalsCardKind, RivalsDeckCardEntry, RivalsEventDef, RivalsPlacement, RivalsPointKind } from './sets/types';

// The scenarios, ids and Theme Game facts live in meta.ts, which the menus
// and createGame read without loading this catalogue.
export {
  DEFAULT_RIVALS_SCENARIO_ID,
  RIVALS_EXPANSION_ID,
  RIVALS_MAX_PLAYERS,
  RIVALS_MIN_PLAYERS,
  RIVALS_SCENARIOS,
  RIVALS_SCENARIO_LIST,
  RIVALS_SCENARIO_ORDER,
  getRivalsScenario,
  type RivalsScenario,
} from './meta';

// Event die faces (6 faces: 1 brigand, 1 trade, 1 celebration, 1 plentifulHarvest, 2 eventCard).
export const RIVALS_EVENT_DIE_FACES: readonly RivalsEventDieFace[] = [
  'brigand',
  'trade',
  'celebration',
  'plentifulHarvest',
  'eventCard',
  'eventCard',
];

export const RIVALS_EVENT_DIE_LABEL: Record<RivalsEventDieFace, string> = {
  brigand: 'Brigand Attack',
  trade: 'Trade',
  celebration: 'Celebration',
  plentifulHarvest: 'Plentiful Harvest',
  eventCard: 'Event card',
};

const SET_LABEL: Record<RivalsThemeSet, string> = Object.fromEntries(RIVALS_SETS.map((s) => [s.id, s.name])) as Record<
  RivalsThemeSet,
  string
>;

// "Basic Set stack 2", "Era of Gold stack 1", "Era of Progress stack" (the
// Duel's single Theme stacks) — for the log and the UI.
export function rivalsStackLabel(stack: { id: string; set: RivalsThemeSet }): string {
  const n = /-(\d+)$/.exec(stack.id)?.[1];
  return `${SET_LABEL[stack.set]} stack${n ? ` ${n}` : ''}`;
}

// Center card costs (Rulebook p. 8-9).
export const RIVALS_CENTER_COSTS: Record<'road' | 'settlement' | 'city', Partial<Record<RivalsResource, number>>> = {
  road: { brick: 2, wood: 1 },
  settlement: { brick: 1, wood: 1, wheat: 1, sheep: 1 },
  city: { ore: 3, wheat: 2 },
};

// Starting regions (Rulebook pp. 2, 4, 5): Red shield (player 0) and Blue shield (player 1).
// Every region starts with 1 resource stored EXCEPT the Gold Field (0 stored).
export const RIVALS_START_REGIONS_RED: {
  top: Array<{ resource: RivalsResource; die: number; stored: number }>;
  bottom: Array<{ resource: RivalsResource; die: number; stored: number }>;
} = {
  top: [
    { resource: 'wood', die: 2, stored: 1 },
    { resource: 'gold', die: 1, stored: 0 },
    { resource: 'wheat', die: 6, stored: 1 },
  ],
  bottom: [
    { resource: 'brick', die: 3, stored: 1 },
    { resource: 'sheep', die: 4, stored: 1 },
    { resource: 'ore', die: 5, stored: 1 },
  ],
};

export const RIVALS_START_REGIONS_BLUE: {
  top: Array<{ resource: RivalsResource; die: number; stored: number }>;
  bottom: Array<{ resource: RivalsResource; die: number; stored: number }>;
} = {
  top: [
    { resource: 'wood', die: 3, stored: 1 },
    { resource: 'gold', die: 4, stored: 0 },
    { resource: 'wheat', die: 5, stored: 1 },
  ],
  bottom: [
    { resource: 'brick', die: 2, stored: 1 },
    { resource: 'sheep', die: 1, stored: 1 },
    { resource: 'ore', die: 6, stored: 1 },
  ],
};

// The 12 center Region cards (2 of each terrain, Rulebook p. 18).
// ASSUMPTION: the rulebook pictures only a Gold Field 2 and a Mountains 4
// from this stack (pp. 8, 13); the other numbers are ours, each number twice.
export const RIVALS_CENTER_REGIONS: ReadonlyArray<{ resource: RivalsResource; die: number }> = [
  { resource: 'wood', die: 1 },
  { resource: 'wood', die: 4 },
  { resource: 'gold', die: 2 },
  { resource: 'gold', die: 6 },
  { resource: 'wheat', die: 3 },
  { resource: 'wheat', die: 5 },
  { resource: 'brick', die: 2 },
  { resource: 'brick', die: 6 },
  { resource: 'sheep', die: 1 },
  { resource: 'sheep', die: 5 },
  { resource: 'ore', die: 3 },
  { resource: 'ore', die: 4 },
];

// Every card (all sets), keyed by id.
export const RIVALS_CARDS: Record<string, RivalsCardDef> = mergeRivalsCards(RIVALS_SETS);

// Where a card goes (its "second tab"): set on the card, else from its kind.
export function placementOf(def: RivalsCardDef): RivalsPlacement {
  if (def.placement) return def.placement;
  switch (def.kind) {
    case 'action':
      return 'none';
    case 'cityBuilding':
      return 'city';
    case 'regionExpansion':
      return 'region';
    case 'metropolis':
      return 'metropolis';
    case 'marker':
      return 'marker';
    default:
      return 'settlementCity';
  }
}

// 36 Basic Set draw cards (Rulebook pp. 18-20).
export const RIVALS_BASIC_DRAW_CARDS: readonly RivalsDeckCardEntry[] = RIVALS_SET_DATA.basic.drawCards;

// Theme Set cards other than event cards, with the face-up expansion stack's.
export const RIVALS_THEME_DRAW_CARDS: Record<RivalsThemeSetId, readonly RivalsDeckCardEntry[]> = Object.fromEntries(
  RIVALS_SETS.filter((s) => s.id !== 'basic').map((s) => [s.id, s.drawCards]),
) as Record<RivalsThemeSetId, readonly RivalsDeckCardEntry[]>;

// Event cards of each set ('yule' is kept separate and placed 4th from the bottom).
export const RIVALS_EVENT_CARDS: Record<RivalsThemeSet, readonly RivalsDeckCardEntry[]> = Object.fromEntries(
  RIVALS_SETS.map((s) => [s.id, s.events]),
) as Record<RivalsThemeSet, readonly RivalsDeckCardEntry[]>;

export const RIVALS_EVENT_DEFS: Record<string, RivalsEventDef> = Object.assign(
  {},
  ...RIVALS_SETS.map((s: RivalsSetData) => s.eventDefs),
) as Record<string, RivalsEventDef>;

export const RIVALS_EVENT_NAMES: Record<string, string> = Object.fromEntries(
  Object.entries(RIVALS_EVENT_DEFS).map(([id, e]) => [id, e.name]),
);
