import type {
  GameState,
  PlayerId,
  SfAlienId,
  SfdStarship,
  StarfarersDuelState,
  StarfarersState,
} from '../../types';

export type StarfarersGame = GameState & { starfarers: StarfarersState };
export type StarfarersDuelGame = GameState & { starfarersDuel: StarfarersDuelState };

export function isStarfarers(state: GameState): state is StarfarersGame {
  return state.starfarers !== undefined;
}

export function isStarfarersDuel(state: GameState): state is StarfarersDuelGame {
  return state.starfarersDuel !== undefined;
}

export function patchStarfarers(
  state: StarfarersGame,
  fn: (sf: StarfarersState) => StarfarersState,
): StarfarersGame {
  return { ...state, starfarers: fn(state.starfarers) };
}

export function patchStarfarersDuel(
  state: StarfarersDuelGame,
  fn: (sfd: StarfarersDuelState) => StarfarersDuelState,
): StarfarersDuelGame {
  return { ...state, starfarersDuel: fn(state.starfarersDuel) };
}

export function pushStarfarersEvents(
  state: StarfarersGame,
  events: Array<{ playerId: PlayerId; text: string }>,
): StarfarersGame {
  if (events.length === 0) return state;
  const seq = (state.starfarers.lastEvents?.seq ?? 0) + 1;
  return patchStarfarers(state, (sf) => ({ ...sf, lastEvents: { seq, events } }));
}

export function pushStarfarersDuelEvents(
  state: StarfarersDuelGame,
  events: Array<{ playerId: PlayerId; text: string }>,
): StarfarersDuelGame {
  if (events.length === 0) return state;
  const seq = (state.starfarersDuel.lastEvents?.seq ?? 0) + 1;
  return patchStarfarersDuel(state, (sfd) => ({ ...sfd, lastEvents: { seq, events } }));
}

export function sfColonyCount(sf: StarfarersState, playerId: PlayerId): number {
  let n = 0;
  for (const sys of sf.systems) {
    for (const site of sys.sites) {
      if (site.owner === playerId && !site.isSpaceport) n++;
    }
  }
  return n;
}

export function sfSpaceportCount(sf: StarfarersState, playerId: PlayerId): number {
  let n = 0;
  for (const sys of sf.systems) {
    for (const site of sys.sites) {
      if (site.owner === playerId && site.isSpaceport) n++;
    }
  }
  return n;
}

export function sfTradeStationCount(sf: StarfarersState, playerId: PlayerId): number {
  let n = 0;
  for (const out of sf.outposts) {
    for (const owner of out.stations) {
      if (owner === playerId) n++;
    }
  }
  return n;
}

// Recompute Friendship Marker holders at each outpost (Rulebook p. 7: first
// to establish a trade station takes it; transfers only when another player has
// strictly more stations at that outpost).
export function refreshOutpostHolders(sf: StarfarersState): StarfarersState {
  const outposts = sf.outposts.map((out) => {
    if (out.id === 'lostPeople') return { ...out, friendshipHolder: null };
    const counts = new Map<PlayerId, number>();
    for (const pid of out.stations) counts.set(pid, (counts.get(pid) ?? 0) + 1);
    let holder = out.friendshipHolder;
    let bestCount = holder ? counts.get(holder) ?? 0 : 0;
    for (const [pid, c] of counts) {
      if (c > bestCount) {
        bestCount = c;
        holder = pid;
      }
    }
    return { ...out, friendshipHolder: holder };
  });
  return { ...sf, outposts };
}

// Victory points in Catan: Starfarers (Rulebook p. 3, New Encounters p. 23):
//   - Colony: 1 VP
//   - Spaceport: 2 VP
//   - Friendship Marker: 2 VP (1 VP in Scenario 3: The Lost People)
//   - Lost People Friendship Card: 1 VP each
//   - Special Token (defeated Pirate Base / terraformed Ice Planet / 5-6p Artifact): 1 VP each
//   - Every 2 Fame Medal Pieces: 1 VP
export function calculateStarfarersVp(state: GameState, playerId: PlayerId): number {
  if (!isStarfarers(state)) return 0;
  const sf = state.starfarers;
  const ms = sf.motherships[playerId];
  if (!ms) return 0;
  let vp = 0;
  for (const sys of sf.systems) {
    for (const site of sys.sites) {
      if (site.owner === playerId) vp += site.isSpaceport ? 2 : 1;
    }
  }
  const markerVp = sf.scenarioId === 'lostPeople' ? 1 : 2;
  for (const out of sf.outposts) {
    if (out.friendshipHolder === playerId) vp += markerVp;
  }
  const lostCards = ms.friendshipCards.filter((c) => c.startsWith('lostPeople:')).length;
  vp += lostCards;
  vp += ms.specialMedals;
  vp += Math.floor(ms.fameMedalPieces / 2);
  return vp;
}

// Storage capacity per resource dial in Starfarers Duel (Rulebook p. 5: 2 base,
// 3 with L1 Storage module, 4 with L2 Storage module).
export function sfdStorageCapacity(ship: SfdStarship): number {
  const lvl = ship.modules.storage;
  return lvl === 2 ? 4 : lvl === 1 ? 3 : 2;
}

export function sfdBoosterPower(ship: SfdStarship): number {
  return ship.boosters.reduce((s, b) => s + b, 0);
}

export function sfdCannonPower(ship: SfdStarship): number {
  return ship.cannons.reduce((s, c) => s + c, 0);
}

export function sfdMaxFlightActions(ship: SfdStarship): number {
  const lvl = ship.modules.command;
  return lvl === 2 ? 4 : lvl === 1 ? 3 : 2;
}

// Refresh "Friend of the People" (most friendship icons, >= 3; null on tie) and
// "Hero of the People" (most fame icons, >= 3; null on tie) (Rulebook pp. 7, 9).
export function refreshSfdSpecialCards(sfd: StarfarersDuelState, playerOrder: PlayerId[]): StarfarersDuelState {
  const [p0, p1] = playerOrder as [PlayerId, PlayerId];
  const s0 = sfd.starships[p0]!;
  const s1 = sfd.starships[p1]!;

  let friendOfThePeopleHolder: PlayerId | null = null;
  if (s0.friendshipIcons >= 3 && s0.friendshipIcons > s1.friendshipIcons) friendOfThePeopleHolder = p0;
  else if (s1.friendshipIcons >= 3 && s1.friendshipIcons > s0.friendshipIcons) friendOfThePeopleHolder = p1;

  let heroOfThePeopleHolder: PlayerId | null = null;
  if (s0.fameIcons >= 3 && s0.fameIcons > s1.fameIcons) heroOfThePeopleHolder = p0;
  else if (s1.fameIcons >= 3 && s1.fameIcons > s0.fameIcons) heroOfThePeopleHolder = p1;

  return { ...sfd, friendOfThePeopleHolder, heroOfThePeopleHolder };
}

// Victory points in Starfarers Duel (Rulebook pp. 7-11):
//   - 1 VP per Colony planet (including the Starting Colony)
//   - 1 VP per Level 2 Module on your starship
//   - Mission VPs
//   - +1 VP for Friend of the People, +1 VP for Hero of the People
export function calculateStarfarersDuelVp(state: GameState, playerId: PlayerId): number {
  if (!isStarfarersDuel(state)) return 0;
  const sfd = state.starfarersDuel;
  const ship = sfd.starships[playerId];
  if (!ship) return 0;
  let vp = ship.colonies.length;
  for (const lvl of Object.values(ship.modules)) {
    if (lvl === 2) vp += 1;
  }
  vp += ship.missionVp;
  if (sfd.friendOfThePeopleHolder === playerId) vp += 1;
  if (sfd.heroOfThePeopleHolder === playerId) vp += 1;
  return vp;
}

export function sfOutpostFor(sf: StarfarersState, alienId: SfAlienId) {
  return sf.outposts.find((o) => o.id === alienId);
}
