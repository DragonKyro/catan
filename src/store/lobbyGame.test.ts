import { describe, expect, it } from 'vitest';
import { createGame } from '@/game/createGame';
import type { LobbyGame, LobbySeat, LobbyState } from '@/net/types';
import {
  defaultLobbyGame,
  lobbyBaseMaps,
  lobbyRules,
  lobbyScenario,
  lobbySettings,
  lobbyStartProblem,
  lobbyVariantLabels,
  lobbyVariantOn,
  lobbyVpTarget,
  normalizeLobbyGame,
  withLobbyRules,
} from './lobbyGame';

function lobby(game: LobbyGame, seats = 4): LobbyState {
  const seat = (i: number): LobbySeat => ({ uuid: `u${i}`, name: `P${i}`, isAI: false, color: 'red' });
  return {
    hostUuid: 'u0',
    seats: Array.from({ length: seats }, (_, i) => seat(i)),
    victoryPointsToWin: null,
    seed: 7,
    game,
  };
}

// The game the host would start from this lobby.
function startedGame(l: LobbyState) {
  return createGame({
    playerNames: l.seats.map((s) => s.name),
    playerTypes: l.seats.map(() => 'human'),
    seed: l.seed,
    settings: lobbySettings(l),
  });
}

describe('online lobby game choice', () => {
  it('offers one expansion at a time', () => {
    let g = withLobbyRules(defaultLobbyGame(), 'citiesKnights');
    expect(lobbyRules(g)).toBe('citiesKnights');
    g = withLobbyRules(g, 'traders');
    expect(g).toMatchObject({ seafarers: false, citiesKnights: false, traders: true });
    expect(lobbyRules(normalizeLobbyGame({ ...g, seafarers: true }))).toBe('seafarers');
  });

  it('Cities & Knights: 13 VP, 3-6 seats, its own first-game board, no Gold Rush / Volcano', () => {
    const g = withLobbyRules(defaultLobbyGame(), 'citiesKnights');
    const info = lobbyScenario(g);
    expect(info).toMatchObject({ name: 'Cities & Knights', minPlayers: 3, maxPlayers: 6 });
    expect(info.recommendedVp(4)).toBe(13);
    const maps = lobbyBaseMaps(g).map((m) => m.id);
    expect(maps).toContain('ckFirstGame');
    expect(maps).not.toContain('goldRush');
    expect(maps).not.toContain('volcano');
    // The first-game board is a C&K board only.
    expect(lobbyBaseMaps(defaultLobbyGame()).map((m) => m.id)).not.toContain('ckFirstGame');
    // A map the new rules refuse falls back to the standard board.
    const fromVolcano = withLobbyRules({ ...defaultLobbyGame(), baseScenarioId: 'volcano' }, 'citiesKnights');
    expect(fromVolcano.baseScenarioId).toBe('standard');

    const game = startedGame(lobby(g));
    expect(game.settings.expansions).toEqual(['citiesAndKnights']);
    expect(game.settings.victoryPointsToWin).toBe(13);
    expect(lobbyStartProblem(lobby(g, 7))).toMatch(/3–6 players/);
  });

  it('the C&K first-game board is 3-4 players', () => {
    const g = { ...withLobbyRules(defaultLobbyGame(), 'citiesKnights'), baseScenarioId: 'ckFirstGame' };
    expect(lobbyScenario(g)).toMatchObject({ minPlayers: 3, maxPlayers: 4 });
    expect(startedGame(lobby(g, 3)).settings.baseScenarioId).toBe('ckFirstGame');
  });

  it("Traders & Barbarians: each scenario's VP target and seat range", () => {
    const at = (id: string) => ({ ...withLobbyRules(defaultLobbyGame(), 'traders'), tradersScenarioId: id });
    expect(lobbyScenario(at('riversOfCatan'))).toMatchObject({ minPlayers: 3, maxPlayers: 6 });
    expect(lobbyScenario(at('riversOfCatan')).recommendedVp(4)).toBe(10);
    expect(lobbyScenario(at('merchantTrains')).recommendedVp(4)).toBe(12);
    expect(lobbyScenario(at('barbarianAttack')).recommendedVp(5)).toBe(12);
    expect(lobbyScenario(at('tradersAndBarbarians'))).toMatchObject({ minPlayers: 3, maxPlayers: 6 });
    expect(lobbyScenario(at('tradersAndBarbarians')).recommendedVp(4)).toBe(13);

    const game = startedGame(lobby(at('barbarianAttack'), 5));
    expect(game.settings).toMatchObject({
      expansions: ['traders'],
      tradersScenarioId: 'barbarianAttack',
      victoryPointsToWin: 12,
    });
    expect(game.barbarianAttack).toBeDefined();
  });

  it('the T&B variants go with a T&B scenario; Strongest Ports adds 1 to the target; the rule options go with anything', () => {
    const tb = withLobbyRules(
      { ...defaultLobbyGame(), variants: { friendlyRobber: true, strongestPorts: true, eventCards: true } },
      'traders',
    );
    const l = lobby(tb);
    expect(lobbyVpTarget(l)).toBe(11);
    const game = startedGame(l);
    expect(game.settings.victoryPointsToWin).toBe(11);
    expect(game.settings.tradersVariants).toEqual({ friendlyRobber: true, strongestPorts: true, eventCards: true });
    expect(game.eventCards).toBeDefined();
    // The Event Cards replace the dice: no balanced dice under them.
    expect(lobbyVariantOn(lobby({ ...tb, variants: { ...tb.variants, balancedDice: true } }), 'balancedDice')).toBe(false);

    // Other rules: the T&B variants switch off, the Friendly Robber stays.
    const ck = withLobbyRules(tb, 'citiesKnights');
    expect(ck.variants).toEqual({ friendlyRobber: true, strongestPorts: false, eventCards: false });
    expect(startedGame(lobby(ck)).settings.victoryPointsToWin).toBe(13);
    const base = lobbySettings(lobby({ ...defaultLobbyGame(), variants: { strongestPorts: false, eventCards: false, balancedDice: true } }));
    expect(base.balancedDice).toBe(true);
    expect(base.tradersVariants).toBeUndefined();
    // Balanced dice alone doesn't take the base game off the trained AI.
    expect(base.aiLevel).toBeDefined();
  });

  it('two seats: the base game on the standard board, 15 VP, Friendly Robber and balanced dice by default', () => {
    const g = defaultLobbyGame();
    const two = lobby(g, 2);
    expect(lobbyStartProblem(two)).toBeNull();
    expect(lobbyVpTarget(two)).toBe(15);
    expect(lobbyVariantLabels(two)).toEqual(['Friendly Robber', 'Balanced dice']);
    const game = startedGame(two);
    expect(game.settings).toMatchObject({ victoryPointsToWin: 15, discardLimit: 9, balancedDice: true });
    expect(game.settings.tradersVariants?.friendlyRobber).toBe(true);
    expect(game.settings.aiLevel).toBe('hard'); // the 2-player network, trained under these rules
    // The host can turn them off; at 3+ seats they're off unless chosen.
    const off = lobby({ ...g, variants: { ...g.variants, friendlyRobber: false, balancedDice: false } }, 2);
    expect(lobbyVariantLabels(off)).toEqual([]);
    expect(lobbyVariantLabels(lobby(g, 3))).toEqual([]);
    // Every other rule set needs 3.
    expect(lobbyStartProblem(lobby(withLobbyRules(g, 'citiesKnights'), 2))).toMatch(/3/);
    expect(lobbyStartProblem(lobby(withLobbyRules(g, 'seafarers'), 2))).toMatch(/3/);
    expect(lobbyStartProblem(lobby({ ...g, baseScenarioId: 'goldRush' }, 2))).toMatch(/3/);
  });

  it('no variants means no tradersVariants (the trained AI still plays the plain base game)', () => {
    const s = lobbySettings(lobby(defaultLobbyGame()));
    expect(s.tradersVariants).toBeUndefined();
    expect(s.aiLevel).toBeDefined();
    const withVariant = lobbySettings(lobby({ ...defaultLobbyGame(), variants: { friendlyRobber: true, strongestPorts: false, eventCards: false } }));
    expect(withVariant.aiLevel).toBeUndefined();
  });

  it('Explorers & Pirates: 17 VP (or scenario default), 3-6 seats (Land Ho! 3-4), its own map, no variants', () => {
    const g = withLobbyRules(
      { ...defaultLobbyGame(), variants: { friendlyRobber: true, strongestPorts: true, eventCards: true } },
      'explorersPirates',
    );
    expect(lobbyRules(g)).toBe('explorersPirates');
    expect(g).toMatchObject({ seafarers: false, citiesKnights: false, traders: false, explorersPirates: true });
    // No robber: the Friendly Robber is kept but off; the T&B variants are off.
    expect(g.variants).toEqual({ friendlyRobber: true, strongestPorts: false, eventCards: false });
    expect(lobbyVariantOn(lobby(g), 'friendlyRobber')).toBe(false);
    const info = lobbyScenario(g);
    expect(info).toMatchObject({ name: 'Explorers & Pirates', minPlayers: 3, maxPlayers: 6 });
    expect(info.recommendedVp(4)).toBe(17);
    expect(lobbyStartProblem(lobby(g, 7))).toMatch(/3–6 players/);
    const landHo = { ...g, explorersPiratesScenarioId: 'landHo' };
    expect(lobbyScenario(landHo)).toMatchObject({ name: 'Explorers & Pirates: Land Ho!', minPlayers: 3, maxPlayers: 4 });
    expect(lobbyScenario(landHo).recommendedVp(3)).toBe(8);
    expect(lobbyStartProblem(lobby(landHo, 5))).toMatch(/3–4 players/);
    const s = lobbySettings(lobby(g));
    expect(s).toMatchObject({ expansions: ['explorersPirates'], victoryPointsToWin: 17 });
    expect(s.baseScenarioId).toBeUndefined();
    expect(s.tradersVariants).toBeUndefined();
    expect(s.aiLevel).toBeUndefined();
    const game = startedGame(lobby(g, 3));
    expect(game.explorersPirates).toBeDefined();
    expect(game.settings.victoryPointsToWin).toBe(17);
    const game5 = startedGame(lobby(g, 5));
    expect(game5.explorersPirates).toBeDefined();
    expect(game5.players).toHaveLength(5);
    expect(game5.settings.specialBuildingPhase).toBe(true);
    // The lobby's scenario reaches the game; Land Ho! opens at the first roll.
    const landHoGame = startedGame(lobby(landHo, 4));
    expect(landHoGame.settings.explorersPiratesScenarioId).toBe('landHo');
    expect(landHoGame.phase).toBe('rollOrPlayKnight');
    // A scenario this build doesn't know falls back to the complete one.
    const unknown = normalizeLobbyGame({ ...g, explorersPiratesScenarioId: 'fromANewerBuild' });
    expect(unknown.explorersPiratesScenarioId).toBeUndefined();
    expect(lobbyScenario(unknown).name).toBe('Explorers & Pirates');
    // Switching away keeps the other rules intact.
    expect(withLobbyRules(g, 'base')).toMatchObject({ explorersPirates: false });
  });

  it('fills in a lobby from an older build (no C&K / T&B / variant fields)', () => {
    const old = { seafarers: true, scenarioId: 'fourIslands', baseScenarioId: 'standard' } as unknown as LobbyGame;
    const g = normalizeLobbyGame(old);
    expect(g).toMatchObject({
      seafarers: true,
      scenarioId: 'fourIslands',
      citiesKnights: false,
      traders: false,
      explorersPirates: false,
    });
    expect(g.variants).toEqual({ strongestPorts: false, eventCards: false });
    expect(lobbySettings(lobby(g)).expansions).toEqual(['seafarers']);
  });
});
