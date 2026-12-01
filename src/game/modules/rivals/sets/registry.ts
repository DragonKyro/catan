// The Rivals for Catan — the Theme Set registry (the data layer).
//
// =============================================================================
// GUIDE: ADDING A THEME SET (Age of Darkness / Age of Enlightenment)
// =============================================================================
// The six expansion sets are pre-registered everywhere with empty placeholder
// files, so you never add a registration line: fill in your set's own files.
//
//   src/game/modules/rivals/sets/<set>/cards.ts   RivalsSetData  (sets/types.ts)
//   src/game/modules/rivals/sets/<set>/rules.ts   RivalsSetRules (sets/rulesTypes.ts)
//   src/ai/rivals/sets/<set>.ts                    RivalsSetAi    (src/ai/rivals/sets/types.ts)
//   src/ui/game/rivals/sets/<set>.tsx              RivalsSetUi    (src/ui/game/rivals/sets/types.ts)
//   src/rulebook/rivals/sets/<set>.tsx             Topic[]        (ids 'rivals-<set>-…')
//   tests: your own files next to them (e.g. sets/<set>/<set>.test.ts and
//   src/ai/rivals/sets/<set>.sim.test.ts) — don't add to the shared test files.
//   The Basic Set and the first three Theme Sets (sets/basic, eraOfGold,
//   eraOfTurmoil, eraOfProgress) are worked examples of cards.ts / rules.ts.
//
// 1. CARDS (cards.ts — data only: import nothing but types). Each card is a
//    RivalsCardDef with a unique id (reuse an existing card's id where the
//    book says "see …", e.g. the second Pirate Ship or Relocation: list it in
//    `drawCards` only). Pick `kind` (what it is: building / cityBuilding /
//    unitHero / unitTradeShip / unitOther / unitSage / extraordinarySite /
//    metropolis / marker / action) and set `placement` (its second tab:
//    settlementCity / city / region / road / metropolis / marker). The
//    engine then places it, checks legality, pays and removes it:
//      region expansions — `regionType`, `regionMinStored`, `payFromRegion`,
//        `canPlaceAt` (tied to a locality); one per region; they move with
//        their region on Relocation;
//      road complements — any free road of yours (a foreign one: the
//        opponent's); the road keeps its functions;
//      metropolises — on a city: +`vp` on top of the city's 2; never
//        removed or attacked; the city keeps its sites;
//      marker cards — beside a region, moved with `rivalsMoveMarker`,
//        immune to everything else;
//      extraordinary sites — neither buildings nor units, so building
//        attacks (Feud, Arsonist) and voluntary removal never touch them;
//      foreign cards — `foreign: true` (built in the opponent's principality,
//        `placed.owner` = builder), `autoRemove`, `modifyTotal` / `modifyCard`
//        (what they do to their host's points);
//      cards on cards (Bran on the Temple) — `onCard`;
//      levels — `levels` (+ `levels.points` per level, read by the points and
//        VP totals); stored owls / stars / gold — `placed.stored` (`storage`
//        when they are resources);
//      passive rules — `bonus`, `discount`, `exchangePickCost`,
//        `brigandShelter` (`notRobbed`), `plentifulHarvestGold`,
//        `yearOfPlentyBonus`, the `requires…` fields, `attack: true`.
//    "A building in a settlement/city" = a card at a building site
//    (`placedCardsOf`, `inSettlementOrCity`); "buildings" / "units" in
//    general (`buildingsOf` / `unitsOf` in core.ts) include region
//    expansions and road complements.
//    Decks: `drawCards` (+ `faceUp` for the Theme Game's face-up stack),
//    `events` (half-moon flags) + `eventDefs` (name, text, `returnUnderTop`).
//    `duelEvents` and `eventStack.aboveYule` are already filled in from the
//    books. Set-up: `setup` (starting cards such as the Explorers' sea area
//    or Public Feeling; push decisions onto `r.pending`; `ctx.duel` for the
//    Duel's variant). Extra VP from the set's state: `vp`.
// 2. EFFECTS (rules.ts). Keyed by card / event id: `actions[id].play`
//    (+ `requirement`, `beforeRoll`), `builds[id]` (`validate`, `onBuild`),
//    `events[id].resolve` (+ `decisionFor` for Sebastian-like immunities),
//    `abilities[id]` for placed cards ("1x during your turn", rotating a
//    card: the `rivalsUseCard` action; use core's `markUsedThisTurn`), and
//    `setActions[name]` for moves that aren't cards (`rivalsSetAction`, e.g.
//    explorer ships). Turn-flow `hooks` run in every game the cards are in:
//    afterProduction, afterBrigandAttack, tradeEvent, eventImmunity,
//    defendAttack, afterCardLost, cardRequirement, afterCenterBuild (the
//    Triumph Card / Manifesto with the first city), afterTrade, onTurnEnd,
//    onTurnStart. Build on core.ts (enqueue / popDecision / resourceChoice /
//    transfer / sendPlacedCardAway / demandFromOpponent …) and state.ts.
//    Pure and deterministic: dice only from `state.rngState` (rng.ts).
// 3. DECISIONS. Resource picks and losing a card reuse the generic kinds
//    (reason 'card' + `cardId`). Anything else: push `{ kind: 'set', handler:
//    '<set>.<name>', playerId, cardId?, data? }` and answer it in
//    `decisions['<set>.<name>']` (any rivalsChoose fields: resources, site(s),
//    handIndices, stackIds, option, params…). Name handlers with your set id.
// 4. STATE. Per-set shared state in `rivals.ext[<set>]`, per player in
//    `principality.ext[<set>]`, per card in `placed.level / stored / data`
//    (JSON values only). Write typed accessors in your own files.
// 5. AI (src/ai/rivals/sets/<set>.ts): `cardValue`, `locationValue`,
//    `actionValue`, `actionPlays` (with parameters), `decisions`,
//    `mainMoves` (abilities, set moves), `preRoll`. Read only what the player
//    may see (view.ts). The generic AI already places cards of every
//    placement class (bestSite / playExpansion) and answers 'duelSet'.
// 6. UI (src/ui/game/rivals/sets/<set>.tsx): `composerFields` (extra fields
//    in the Play / Build prompt), `abilityFields` (the Use prompt; the
//    ActionBar lists usable abilities by itself), `decisions` +
//    `decisionSummary`, `principalityExtras` (drawn beside each
//    principality, e.g. the sea area), `actionBarExtras`. The principality
//    already draws every placement class and makes it clickable (keys in
//    rivalsRules.ts: siteKey / regionKey / regionExpansionKey / roadKey /
//    nodeKey / metropolisKey / markerKey).
// 7. READY. When the cards, rules, AI and UI exist, set the set's
//    `RIVALS_THEME_SET_READY` entry in ../meta.ts to true (its Theme Game's
//    name, description and VP target are there too, `RIVALS_THEME_GAMES`, so
//    the menus needn't load the catalogue): the Theme Game appears in the New
//    Game screen and the set can be chosen in the Duel. A game can be created with the set's scenario id
//    before that (testSupport's `game('<set>')`; `withReadySets` for Duels,
//    `addFakeCards` for test-only cards).
//
// SHARED FILES you may still touch — keep each edit to a line or two:
//   • sets/types.ts / sets/rulesTypes.ts: a new optional card field or flow
//     hook when nothing above fits (add it at the end of its group, with a
//     comment naming your set); then its one call site in state.ts /
//     index.ts / core.ts: `for (const h of rivalsFlowHooks('x')) next = h(…)`.
//   • src/game/types.ts: avoid it — the extension slots above (ext, data,
//     'set' decisions, rivalsUseCard / rivalsSetAction params) cover new
//     state, decisions and moves without touching the unions.
//   • CLAUDE.md: one short paragraph for your set in "The Rivals for Catan".
//   • Never touch createGame.ts or the other set's files.
// =============================================================================
import type { RivalsThemeSet } from '../../../types';
import type { RivalsCardDef, RivalsSetData } from './types';
import { BASIC_SET } from './basic/cards';
import { ERA_OF_GOLD } from './eraOfGold/cards';
import { ERA_OF_TURMOIL } from './eraOfTurmoil/cards';
import { ERA_OF_PROGRESS } from './eraOfProgress/cards';
import { ERA_OF_INTRIGUE } from './eraOfIntrigue/cards';
import { ERA_OF_MERCHANT_PRINCES } from './eraOfMerchantPrinces/cards';
import { ERA_OF_BARBARIANS } from './eraOfBarbarians/cards';
import { ERA_OF_EXPLORERS } from './eraOfExplorers/cards';
import { ERA_OF_SAGES } from './eraOfSages/cards';
import { ERA_OF_PROSPERITY } from './eraOfProsperity/cards';

// Every set, in this order (the Duel's draw stacks, the New Game list, and
// which definition wins when merging cards — ids must be unique anyway).
export const RIVALS_SETS: readonly RivalsSetData[] = [
  BASIC_SET,
  ERA_OF_GOLD,
  ERA_OF_TURMOIL,
  ERA_OF_PROGRESS,
  ERA_OF_INTRIGUE,
  ERA_OF_MERCHANT_PRINCES,
  ERA_OF_BARBARIANS,
  ERA_OF_EXPLORERS,
  ERA_OF_SAGES,
  ERA_OF_PROSPERITY,
];

export type { RivalsThemeSetId } from '../meta';
import type { RivalsThemeSetId } from '../meta';

export const RIVALS_SET_DATA: Record<RivalsThemeSet, RivalsSetData> = Object.fromEntries(
  RIVALS_SETS.map((s) => [s.id, s]),
) as Record<RivalsThemeSet, RivalsSetData>;

export function rivalsSetData(id: RivalsThemeSet): RivalsSetData {
  const s = RIVALS_SET_DATA[id];
  if (!s) throw new Error(`Unknown Rivals for Catan set: ${id}`);
  return s;
}

// The Theme Sets (not the Basic Set), in registry order.
export const RIVALS_THEME_SET_IDS: readonly RivalsThemeSetId[] = RIVALS_SETS.filter((s) => s.id !== 'basic').map(
  (s) => s.id as RivalsThemeSetId,
);

// Theme Sets whose cards exist: `RIVALS_THEME_SET_READY` in meta.ts (read
// at call time: tests may flip a flag).
export { readyRivalsThemeSets } from '../meta';

// Every card definition, merged (a duplicate id is a bug in a set file).
export function mergeRivalsCards(sets: readonly RivalsSetData[]): Record<string, RivalsCardDef> {
  const out: Record<string, RivalsCardDef> = {};
  for (const s of sets) {
    for (const [id, def] of Object.entries(s.cards)) {
      if (out[id]) throw new Error(`Rivals card id "${id}" is defined twice (${s.id})`);
      if (def.id !== id) throw new Error(`Rivals card "${id}" has id "${def.id}"`);
      out[id] = def;
    }
  }
  return out;
}
