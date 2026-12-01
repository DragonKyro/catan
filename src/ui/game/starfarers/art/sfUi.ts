// UI-only state of the Starfarers screen, shared by the board and the action
// bar: the ship picked to fly, a build waiting for its spot on the map, the
// open HUD card (supply trade, donation, a friendship card to choose), the
// Space Jump mode and the 5-6 set-up picks. Nothing here reaches the engine
// until a move is sent.

import { create } from 'zustand';
import type { Action, GameState, PlayerId, StarfarersState } from '@/game/types';
import type { SfDecisionPick, SfSetupPick } from './targets';

// A build that needs a spot on the map: the colony to turn into a spaceport,
// or the spaceport site a new ship starts on.
export type SfPlaceBuild = 'spaceport' | 'colonyShip' | 'tradeShip' | 'missionShip';
// New Encounters: the ship comes from a ship token, or the mission ship is
// taken off the board to build it.
export interface SfPlacing {
  item: SfPlaceBuild;
  fromToken?: boolean;
  fromMissionShip?: boolean;
}

export type SfPanel = 'supply' | 'donation' | null;

// A trade station about to be built: the friendship card is chosen first.
export interface SfFriendshipChoice {
  outpostId: string;
  shipId: string;
  move: Action | null;
}

interface SfUiState {
  pickedShipId: string | null;
  pickShip: (id: string | null) => void;
  placing: SfPlacing | null;
  setPlacing: (b: SfPlacing | null) => void;
  decisionPick: SfDecisionPick;
  setDecisionPick: (p: SfDecisionPick) => void;
  panel: SfPanel;
  setPanel: (p: SfPanel) => void;
  friendship: SfFriendshipChoice | null;
  setFriendship: (f: SfFriendshipChoice | null) => void;
  jumping: boolean;
  setJumping: (j: boolean) => void;
  setupPick: SfSetupPick;
  setSetupPick: (p: SfSetupPick) => void;
  // Everything back to rest (a new turn / phase).
  reset: () => void;
}

export const useSfUi = create<SfUiState>((set) => ({
  pickedShipId: null,
  pickShip: (pickedShipId) => set({ pickedShipId, jumping: false }),
  placing: null,
  setPlacing: (placing) => set({ placing }),
  panel: null,
  setPanel: (panel) => set({ panel }),
  friendship: null,
  setFriendship: (friendship) => set({ friendship }),
  jumping: false,
  setJumping: (jumping) => set({ jumping }),
  setupPick: {},
  setSetupPick: (setupPick) => set({ setupPick }),
  decisionPick: {},
  setDecisionPick: (decisionPick) => set({ decisionPick }),
  reset: () => set({ pickedShipId: null, placing: null, panel: null, friendship: null, jumping: false, setupPick: {}, decisionPick: {} }),
}));

// The ship flying now: the one picked, or the only one in space. Only in the
// acting player's Flight phase.
export function selectedShipFor(
  game: GameState & { starfarers: StarfarersState },
  acting: PlayerId,
  canAct: boolean,
  picked: string | null,
): string | null {
  if (!canAct || game.phase !== 'sfFlight') return null;
  const mine = game.starfarers.ships.filter((s) => s.owner === acting);
  return mine.find((s) => s.id === picked)?.id ?? (mine.length === 1 ? mine[0]!.id : null);
}
