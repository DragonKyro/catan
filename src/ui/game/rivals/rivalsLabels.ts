import type {
  RivalsEventDieFace,
  RivalsPending,
  RivalsResource,
  RivalsResourceReason,
  RivalsSlotId,
  RivalsThemeSet,
} from '@/game/types';
import { RIVALS_RESOURCES } from '@/game/types';
import type { RivalsCardKind, RivalsPlacement } from '@/game/modules/rivals/catalogue';
import { RIVALS_CARDS, RIVALS_EVENT_DEFS, RIVALS_EVENT_NAMES } from '@/game/modules/rivals/catalogue';
import { RIVALS_SETS } from '@/game/modules/rivals/sets/registry';
import { uiDecisionSummary } from './sets';

// Display names for The Rivals for Catan: the rulebook's words (lumber,
// wool, grain; forest, pasture, fields…), not the engine's ids.

export const RV_ICON: Record<RivalsResource, string> = {
  wood: '🌲',
  brick: '🧱',
  sheep: '🐑',
  wheat: '🌾',
  ore: '🪨',
  gold: '🪙',
};

export const RV_RESOURCE_NAME: Record<RivalsResource, string> = {
  wood: 'Lumber',
  brick: 'Brick',
  sheep: 'Wool',
  wheat: 'Grain',
  ore: 'Ore',
  gold: 'Gold',
};

export const RV_REGION_NAME: Record<RivalsResource, string> = {
  wood: 'Forest',
  brick: 'Hills',
  sheep: 'Pasture',
  wheat: 'Fields',
  ore: 'Mountains',
  gold: 'Gold Field',
};

export const RV_SET_NAME: Record<RivalsThemeSet, string> = Object.fromEntries(RIVALS_SETS.map((s) => [s.id, s.name])) as Record<
  RivalsThemeSet,
  string
>;

export const RV_KIND_NAME: Record<RivalsCardKind, string> = {
  action: 'Action',
  building: 'Building',
  cityBuilding: 'City building',
  unitHero: 'Hero',
  unitTradeShip: 'Trade ship',
  unitOther: 'Unit',
  regionExpansion: 'Region expansion',
  unitSage: 'Sage',
  extraordinarySite: 'Extraordinary site',
  metropolis: 'Metropolis',
  marker: 'Marker card',
};

// The card's second tab: where it goes.
export const RV_PLACEMENT_NAME: Record<RivalsPlacement, string> = {
  settlementCity: 'Settlement/City',
  city: 'City',
  region: 'Region',
  road: 'Road',
  metropolis: 'On a city',
  marker: 'Marker',
  sea: 'Sea',
  none: '',
};

export const RV_SLOT_NAME: Record<RivalsSlotId, string> = {
  above: 'above',
  below: 'below',
  above2: 'above (2nd)',
  below2: 'below (2nd)',
};

// "Basic Set 1", "Era of Gold 2", "Era of Gold" (one per Theme Set in the Duel).
export function stackLabel(stack: { id: string; set: RivalsThemeSet }): string {
  const m = /-(\d+)$/.exec(stack.id);
  return m ? `${RV_SET_NAME[stack.set]} ${m[1]}` : RV_SET_NAME[stack.set];
}

export function costParts(cost: Partial<Record<RivalsResource, number>>): string {
  const parts = RIVALS_RESOURCES.filter((r) => (cost[r] ?? 0) > 0).map((r) => `${cost[r]}${RV_ICON[r]}`);
  return parts.length > 0 ? parts.join(' ') : 'free';
}

export function costWords(cost: Partial<Record<RivalsResource, number>>): string {
  const parts = RIVALS_RESOURCES.filter((r) => (cost[r] ?? 0) > 0).map(
    (r) => `${cost[r]} ${RV_RESOURCE_NAME[r].toLowerCase()}`,
  );
  return parts.length > 0 ? parts.join(', ') : 'free';
}

// A multiset of resources as "2 ore, 1 gold".
export function listWords(list: readonly RivalsResource[]): string {
  if (list.length === 0) return 'nothing';
  const counts = new Map<RivalsResource, number>();
  for (const r of list) counts.set(r, (counts.get(r) ?? 0) + 1);
  return [...counts].map(([r, n]) => `${n} ${RV_RESOURCE_NAME[r].toLowerCase()}`).join(', ');
}

export const RV_EVENT_DIE: Record<RivalsEventDieFace, { icon: string; name: string; text: string }> = {
  brigand: {
    icon: '🗡',
    name: 'Brigand Attack',
    text: 'Resolved before production: a player with more than 7 resources (not counting the regions beside a Storehouse, nor Gold Caches) loses all their gold and wool.',
  },
  trade: {
    icon: '⚖️',
    name: 'Trade',
    text: 'The Trade Advantage holder takes 1 resource of their choice from their opponent (up to 2 with a Moneylender).',
  },
  celebration: {
    icon: '🎉',
    name: 'Celebration',
    text: 'The player with the most skill points takes 1 resource of their choice; on a tie both do.',
  },
  plentifulHarvest: {
    icon: '🌻',
    name: 'Plentiful Harvest',
    text: 'Each player takes 1 resource of their choice (Toll Bridges and Pirate Ships add gold).',
  },
  eventCard: {
    icon: '❓',
    name: 'Event card',
    text: 'The roller reveals the top event card and both players resolve it.',
  },
};

// Every event card's rules text (each set's `eventDefs`).
export const RV_EVENT_CARD_TEXT: Record<string, string> = Object.fromEntries(
  Object.entries(RIVALS_EVENT_DEFS).map(([id, e]) => [id, e.text]),
);

export function eventCardName(id: string): string {
  return RIVALS_EVENT_NAMES[id] ?? id;
}

// Why a player is picking resources: the prompt's explanation.
export const RV_RESOURCE_REASON: Record<RivalsResourceReason, { title: string; text: string }> = {
  trade: {
    title: 'Trade event',
    text: 'You hold the Trade Advantage: take 1 resource of your choice from your opponent.',
  },
  moneylender: {
    title: 'Trade event — Moneylender',
    text: 'You hold the Trade Advantage and a Moneylender: take up to 2 resources from your opponent.',
  },
  celebration: {
    title: 'Celebration',
    text: 'You have the most skill points (or are tied for them): take 1 resource of your choice.',
  },
  reiner: {
    title: 'Celebration — Reiner the Herald',
    text: 'Reiner the Herald made this a Celebration: take your resources of choice (Reiner gives you 1 more).',
  },
  plentifulHarvest: {
    title: 'Plentiful Harvest',
    text: 'Each player takes 1 resource of their choice.',
  },
  tradeShipsRace: {
    title: 'Trade Ships Race',
    text: 'You have the most trade ships: take 1 resource of your choice.',
  },
  invention: {
    title: 'Invention',
    text: 'Take 1 resource of your choice per building with a progress point (at most 2).',
  },
  travelingMerchant: {
    title: 'Traveling Merchant',
    text: 'You may take up to 2 resources of your choice, paying 1 gold for each.',
  },
  pharmacy: {
    title: 'Plague — Pharmacy',
    text: 'Your Pharmacy gives you 1 resource of your choice for each Pharmacy you have.',
  },
  irmgard: {
    title: 'Irmgard, Keeper of the Light',
    text: 'You lost a card to an attack or an event: take 1 resource of your choice.',
  },
  marketplace: {
    title: 'Marketplace',
    text: "The number rolled shows on more of your opponent's regions than yours: take 1 resource their matching regions produce.",
  },
  card: { title: 'Resources', text: 'Take the resources of your choice.' },
};

// A card or event card's name.
export function rvCardOrEventName(id: string | undefined): string {
  if (!id) return 'Card';
  return RIVALS_CARDS[id]?.name ?? RIVALS_EVENT_NAMES[id] ?? id;
}

// A resource decision's title and text (reason 'card': from the card's text).
export function resourceReasonText(p: Extract<RivalsPending, { kind: 'resources' }>): { title: string; text: string } {
  if (p.reason !== 'card') return RV_RESOURCE_REASON[p.reason];
  const def = p.cardId ? RIVALS_CARDS[p.cardId] : undefined;
  const ev = p.cardId ? RIVALS_EVENT_DEFS[p.cardId] : undefined;
  return { title: rvCardOrEventName(p.cardId), text: def?.text ?? ev?.text ?? RV_RESOURCE_REASON.card.text };
}

const LOSE_REASON: Record<'archer' | 'pirateShip' | 'feud' | 'riots', string> = {
  archer: 'Archer',
  pirateShip: 'Pirate Ship',
  feud: 'Feud',
  riots: 'Riots',
};

export function loseReasonName(p: Extract<RivalsPending, { kind: 'loseCard' }>): string {
  return p.reason === 'card' ? rvCardOrEventName(p.cardId) : LOSE_REASON[p.reason];
}

// What a decision is about, in a few words — shown to everyone (it names
// no hidden card).
export function pendingSummary(p: RivalsPending): string {
  switch (p.kind) {
    case 'resources':
      return p.fromPlayer
        ? `taking resources from the opponent (${resourceReasonText(p).title})`
        : `choosing resources (${resourceReasonText(p).title})`;
    case 'loseCard':
      return p.payGold
        ? `paying ${p.payGold} gold or giving up a unit (${loseReasonName(p)})`
        : `choosing a card to give up (${loseReasonName(p)})`;
    case 'feudSelect':
      return "naming 3 of the opponent's buildings (Feud)";
    case 'handPick':
      return p.reason === 'traitor'
        ? "looking at the opponent's hand (Traitor)"
        : "looking at the opponent's hand (Fraternal Feuds)";
    case 'sebastian':
      return `deciding whether to play Sebastian against ${eventCardName(p.event)}`;
    case 'startingHand':
      return 'choosing 3 starting cards';
    case 'arrangeRegions':
      return 'arranging their regions';
    case 'placeRegions':
      return 'placing their new settlement’s 2 regions';
    case 'duelSet':
      return 'choosing a Theme Set for the Duel';
    case 'set':
      return uiDecisionSummary(p) ?? `deciding (${rvCardOrEventName(p.cardId)})`;
  }
}

export function loseReasonText(p: Extract<RivalsPending, { kind: 'loseCard' }>): string {
  const where = p.toDiscard ? 'goes to the discard pile' : 'goes under a draw stack with the same back';
  switch (p.reason) {
    case 'archer':
      return `Your opponent's Archer hit: choose one of your units with strength points. It ${where}.`;
    case 'pirateShip':
      return `Your opponent built a Pirate Ship: choose one of your trade ships to sink. It ${where}.`;
    case 'feud':
      return `Feud: your opponent holds the Strength Advantage and named these buildings. Choose one to give up — it ${where}.`;
    case 'riots':
      return p.payGold
        ? `Riots: pay ${p.payGold} gold, or give up one of your units with strength or commerce points (it ${where}).`
        : `Riots: you can't pay the gold — give up one of your units with strength or commerce points (it ${where}).`;
    case 'card':
      return `${rvCardOrEventName(p.cardId)}: choose one of these cards to give up${p.payGold ? ` (or pay ${p.payGold} gold)` : ''}. It ${where}.`;
  }
}
