import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import type { Action, GameState, PlayerId, RivalsLocation } from '@/game/types';
import { getActingPlayerId, useGameStore } from '@/store/gameStore';
import { getMyPlayerId, useNetworkStore } from '@/store/networkStore';
import { useCanAct } from '@/ui/shared/useCanAct';

// UI-only state of The Rivals for Catan screen: the prompt the player opened
// (a card to play, a center card to build, a trade…) and the board cells it
// lets them click. Nothing here reaches the engine until a move is sent.

export type RivalsCompose =
  | { kind: 'play'; cardId: string; fromFaceUp: boolean }
  | { kind: 'road' }
  | { kind: 'settlement' }
  | { kind: 'city' }
  | { kind: 'trade' }
  | { kind: 'remove' }
  // Use a placed card's ability (`location.in` = the opponent for a foreign card).
  | { kind: 'use'; location: RivalsLocation };

// Board cells a prompt lets the player click: building sites, regions,
// settlements or road ends of one principality (keys from rivalsRules).
export interface RivalsBoardPick {
  owner: PlayerId;
  options: string[];
  selected: string[];
  onPick: (key: string) => void;
}

interface RivalsUiState {
  compose: RivalsCompose | null;
  pick: RivalsBoardPick | null;
  open: (c: RivalsCompose) => void;
  close: () => void;
  // Drop the opened prompt but keep a board pick another prompt just set.
  dismiss: () => void;
  setPick: (p: RivalsBoardPick | null) => void;
}

export const useRivalsUi = create<RivalsUiState>((set) => ({
  compose: null,
  pick: null,
  open: (compose) => set({ compose, pick: null }),
  close: () => set({ compose: null, pick: null }),
  dismiss: () => set({ compose: null }),
  setPick: (pick) => set({ pick }),
}));

// Send a move; true when the engine took it (a refused move shows the
// store's error toast and leaves the game as it was).
export function sendRivals(action: Action): boolean {
  const before = useGameStore.getState().game;
  useGameStore.getState().dispatch(action);
  return useGameStore.getState().game !== before;
}

// Whose principality is "mine" on this device: online the local seat; in
// hot-seat the human the device was last handed to (the first human
// otherwise); with no human seat, whoever is acting. Spectators: nobody.
export function useRivalsViewer(game: GameState | null): PlayerId | null {
  const role = useNetworkStore((s) => s.role);
  const acked = useGameStore((s) => s.handoffAcknowledgedForPlayer);
  if (!game) return null;
  if (role === 'spectator') return null;
  if (role !== 'solo') return getMyPlayerId(game);
  const humans = game.players.filter((p) => !p.isAI);
  if (humans.length === 0) return getActingPlayerId(game);
  const ack = acked ? humans.find((p) => p.id === acked) : undefined;
  return ack?.id ?? humans[0]!.id;
}

// May this device answer for `pid` right now (its own seat, a human, and —
// in hot-seat — the seat the device is in the hands of)?
export function useRivalsCanAct(game: GameState | null, pid: PlayerId | null): boolean {
  const viewer = useRivalsViewer(game);
  const allowed = useCanAct(game, pid);
  return allowed && pid !== null && pid === viewer;
}

// Mirror a prompt's selectable cells onto the board (clickable, the chosen
// ones marked). Cleared when the prompt closes.
export function useBoardPick(
  owner: PlayerId | null,
  options: string[],
  selected: string[],
  onPick: (key: string) => void,
): void {
  const setPick = useRivalsUi((s) => s.setPick);
  const handler = useRef(onPick);
  handler.current = onPick;
  const optKey = options.join('|');
  const selKey = selected.join('|');
  useEffect(() => {
    if (!owner || (options.length === 0 && selected.length === 0)) {
      setPick(null);
      return;
    }
    setPick({ owner, options, selected, onPick: (k) => handler.current(k) });
    // (The keys stand for the arrays; the handler is read through the ref.)
  }, [owner, optKey, selKey, setPick]);
  useEffect(() => () => setPick(null), [setPick]);
}
