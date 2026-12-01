// The New Encounters scenario tracker (side panel, under the supply): what
// the map can't show at a glance. Hog Kahm: the face-up location card's
// reward spaces, the base and its attackers, escape pods, reinforcements,
// each corvette's pods. Space Amoebas: the face-up research cards and how
// many are left. Lost People: the research track with its rewards, each
// player's marker and stored artifacts. Parchment card, like the bank.
// Hidden piles (the location and research decks) are counted, never read.

import type { GameState, PlayerId, SfUpgradeKind, StarfarersState } from '@/game/types';
import { SF_RESEARCH_CARD_BY_ID, SF_RESEARCH_TRACK, SF_RESEARCH_TRACK_END } from '@/game/modules/starfarers/neCards';
import { hogStrength } from '@/game/modules/starfarers/hogKahm';
import { playerColorVar } from '@/ui/shared/playerColors';
import { ArtifactIcon, EscapePodIcon, FameIcon, FriendshipIcon, UpgradeIcon } from './icons';
import './starfarers.css';

type SfGame = GameState & { starfarers: StarfarersState };

const UP_ICON: Record<SfUpgradeKind, 'booster' | 'cannon' | 'pod'> = { booster: 'booster', cannon: 'cannon', freightPod: 'pod' };
const UP_NAME: Record<SfUpgradeKind, string> = { booster: 'booster', cannon: 'cannon', freightPod: 'freight pod' };

function Who({ game, pid }: { game: GameState; pid: PlayerId }) {
  const p = game.players.find((x) => x.id === pid);
  if (!p) return null;
  return (
    <span className="sf-who">
      <span className="sf-swatch" style={{ background: playerColorVar(p.color) }} aria-hidden />
      {p.name}
    </span>
  );
}

function HogTracker({ game }: { game: SfGame }) {
  const sf = game.starfarers;
  const h = sf.hogKahm!;
  const card = h.locationCard;
  const corvettes = sf.ships.filter((s) => s.kind === 'mission');
  return (
    <>
      <div className="sf-trk-row">
        <span className="sf-trk-k">Location card</span>
        {card ? (
          <span className="sf-trk-v">
            {card.number === null ? 'Asteroid' : `Location ${card.number}`}
            <span className="sf-trk-spaces">
              {card.spaces.map((sp, i) => (
                <span
                  key={i}
                  className={`sf-trk-space${sp.covered ? ' is-covered' : ''}`}
                  title={`Space ${i + 1}: ${UP_NAME[sp.reward]} or a fame medal piece${sp.covered ? ' (covered)' : ''}`}
                >
                  {sp.covered ? <EscapePodIcon size={14} /> : <UpgradeIcon kind={UP_ICON[sp.reward]} size={14} />}
                </span>
              ))}
            </span>
          </span>
        ) : (
          <span className="sf-trk-v">none left</span>
        )}
      </div>
      <div className="sf-trk-row">
        <span className="sf-trk-k">Hog Kahm</span>
        <span className="sf-trk-v">
          {h.drivenOff ? 'driven out of the quadrant' : h.baseHexId ? `base on the board · ${h.attackers.length}/${h.baseFields} fields` : 'beside the board'}
        </span>
      </div>
      {h.attackers.length > 0 && (
        <div className="sf-trk-row">
          <span className="sf-trk-k">Attackers</span>
          <span className="sf-trk-v sf-trk-list">
            {h.attackers.map((a) => (
              <span key={a.playerId} title={`Combat die ${a.die} + reinforcements`}>
                <Who game={game} pid={a.playerId} /> {hogStrength(h, a.playerId, a.die)}
              </span>
            ))}
          </span>
        </div>
      )}
      <div className="sf-trk-row">
        <span className="sf-trk-k">Escape pods</span>
        <span className="sf-trk-v">
          <EscapePodIcon size={14} /> {h.asteroidPods} on the asteroid · {h.podSupply} in the supply
        </span>
      </div>
      <div className="sf-trk-row">
        <span className="sf-trk-k">Reinforcements</span>
        <span className="sf-trk-v sf-trk-list">
          <span title="Reinforcement tokens left">supply 2×{h.reinforcementSupply.two} · 4×{h.reinforcementSupply.four}</span>
          {Object.entries(h.reinforcements)
            .filter(([, t]) => t.length > 0)
            .map(([pid, t]) => (
              <span key={pid}>
                <Who game={game} pid={pid} /> +{t.reduce((a, b) => a + b, 0)}
              </span>
            ))}
        </span>
      </div>
      {corvettes.length > 0 && (
        <div className="sf-trk-row">
          <span className="sf-trk-k">Corvettes</span>
          <span className="sf-trk-v sf-trk-list">
            {corvettes.map((c) => (
              <span key={c.id}>
                <Who game={game} pid={c.owner} /> <EscapePodIcon size={13} /> {c.cargo}
              </span>
            ))}
          </span>
        </div>
      )}
    </>
  );
}

function AmoebaTracker({ game }: { game: SfGame }) {
  const am = game.starfarers.amoebas!;
  return (
    <>
      <div className="sf-trk-row">
        <span className="sf-trk-k">Amoebas</span>
        <span className="sf-trk-v">{am.removed ? 'fully researched: they left the quadrant' : 'in the amoeba zone'}</span>
      </div>
      <div className="sf-trk-row">
        <span className="sf-trk-k">Research</span>
        <span className="sf-trk-v">{am.researchCardsLeft} card{am.researchCardsLeft === 1 ? '' : 's'} left</span>
      </div>
      {am.researchFaceUp.length > 0 && (
        <div className="sf-trk-cards">
          {am.researchFaceUp.map((id) => {
            const c = SF_RESEARCH_CARD_BY_ID[id];
            return (
              <span key={id} className="sf-trk-card" title={c?.text ?? 'Research card'}>
                <span className="sf-trk-stars">{'★'.repeat(c?.stars ?? 1)}</span>
                {(c?.upgrades ?? []).map((u, i) => (
                  <UpgradeIcon key={i} kind={UP_ICON[u]} size={14} />
                ))}
                {c?.fame ? (
                  <>
                    <FameIcon size={13} />
                    {c.fame}
                  </>
                ) : null}
              </span>
            );
          })}
        </div>
      )}
    </>
  );
}

const TRACK_REWARD_LABEL = (space: number): string | null => {
  const r = SF_RESEARCH_TRACK[space];
  if (!r) return null;
  if (r.kind === 'upgrade') return `a ${UP_NAME[r.upgrade]}`;
  if (r.kind === 'fame') return `${r.pieces} fame`;
  if (r.kind === 'lostPeople') return 'the Lost People appear';
  return 'finish: 4 fame (first) / 2';
};

function LostPeopleTracker({ game }: { game: SfGame }) {
  const sf = game.starfarers;
  const lp = sf.lostPeople!;
  const spaces = Array.from({ length: SF_RESEARCH_TRACK_END + 1 }, (_, i) => i);
  return (
    <>
      <div className="sf-trk-row">
        <span className="sf-trk-k">Research track</span>
        <span className="sf-trk-v">friendship cards × stored artifacts</span>
      </div>
      <div className="sf-trk-track" role="list" aria-label="Research track">
        {spaces.map((i) => {
          const here = game.playerOrder.filter((pid) => (sf.motherships[pid]?.researchTrackPos ?? 0) === i);
          const reward = TRACK_REWARD_LABEL(i);
          return (
            <span key={i} role="listitem" className={`sf-trk-cell${reward ? ' has-reward' : ''}`} title={reward ? `Space ${i}: ${reward}` : `Space ${i}`}>
              <span className="sf-trk-n">{i}</span>
              {here.length > 0 && (
                <span className="sf-trk-markers">
                  {here.map((pid) => {
                    const p = game.players.find((x) => x.id === pid);
                    return p ? <span key={pid} className="sf-trk-marker" style={{ background: playerColorVar(p.color) }} title={p.name} /> : null;
                  })}
                </span>
              )}
            </span>
          );
        })}
      </div>
      <div className="sf-trk-list sf-trk-players">
        {game.playerOrder.map((pid) => {
          const ms = sf.motherships[pid];
          if (!ms) return null;
          return (
            <span key={pid} title="Stored artifacts × friendship cards = research space">
              <Who game={game} pid={pid} /> <ArtifactIcon size={13} /> {ms.storedArtifacts} × <FriendshipIcon size={13} /> {ms.friendshipCards.length} → {ms.researchTrackPos}
              {lp.finished.includes(pid) ? ' (finished)' : ''}
            </span>
          );
        })}
      </div>
      <div className="sf-trk-row">
        <span className="sf-trk-k">Artifacts</span>
        <span className="sf-trk-v">
          <ArtifactIcon size={13} /> {lp.artifactSupply} in the supply · Lost People {lp.outpostDiscovered ? 'found' : 'not found yet'}
        </span>
      </div>
    </>
  );
}

export function ScenarioTracker({ game }: { game: SfGame }) {
  const sf = game.starfarers;
  if (!sf.hogKahm && !sf.amoebas && !sf.lostPeople) return null;
  const title = sf.hogKahm ? 'The Pirate Hog Kahm' : sf.amoebas ? 'The Space Amoebas' : 'The Lost People';
  return (
    <section className="sf-trk" aria-label={title}>
      <header className="bank-header">
        <span>{title}</span>
      </header>
      {sf.hogKahm && <HogTracker game={game} />}
      {sf.amoebas && <AmoebaTracker game={game} />}
      {sf.lostPeople && <LostPeopleTracker game={game} />}
    </section>
  );
}
