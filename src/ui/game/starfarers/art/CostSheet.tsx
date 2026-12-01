// The 💰 building-costs popover for Catan: Starfarers and the Duel, with the
// costs as planet pips (the island game's sheet lists roads and cities).

import { useEffect, useRef } from 'react';
import type { Resource, SfdGood } from '@/game/types';
import { useGameStore } from '@/store/gameStore';
import { SF_COSTS } from '@/game/modules/starfarers/constants';
import { SFD_COSTS } from '@/game/modules/starfarers/duelData';
import { SfCost } from './BuildBar';
import { SfResourceIcon, TechIcon } from './icons';
import { duelKey } from './palette';
import '@/ui/panels/ActionBar.css';

const MAIN_ROWS: Array<{ label: string; note?: string; cost: Partial<Record<Resource, number>>; scenario?: string }> = [
  { label: 'Spaceport', note: 'a colony becomes a spaceport, +1 VP', cost: SF_COSTS.spaceport },
  { label: 'Colony ship', cost: SF_COSTS.colonyShip },
  { label: 'Trade ship', cost: SF_COSTS.tradeShip },
  { label: 'Booster', note: '+1 speed', cost: SF_COSTS.booster },
  { label: 'Cannon', note: '+1 strength', cost: SF_COSTS.cannon },
  { label: 'Freight pod', note: '+1 freight capacity', cost: SF_COSTS.freightPod },
  { label: 'Corvette', cost: SF_COSTS.corvette, scenario: 'hogKahm' },
  { label: 'Drone ship', cost: SF_COSTS.droneShip, scenario: 'spaceAmoebas' },
  { label: 'Research vessel', cost: SF_COSTS.researchVessel, scenario: 'lostPeople' },
];

const DUEL_ROWS: Array<{ label: string; cost: Partial<Record<SfdGood, number>> }> = [
  { label: 'Colony ship', cost: SFD_COSTS.colonyShip },
  { label: 'Trade ship', cost: SFD_COSTS.tradeShip },
  { label: 'Booster', cost: SFD_COSTS.booster1 },
  { label: 'Booster level 2', cost: SFD_COSTS.booster2 },
  { label: 'Cannon', cost: SFD_COSTS.cannon1 },
  { label: 'Cannon level 2', cost: SFD_COSTS.cannon2 },
  { label: 'Module level 1', cost: SFD_COSTS.module1 },
  { label: 'Module level 2 (+1 VP)', cost: SFD_COSTS.module2 },
];

function DuelCost({ cost }: { cost: Partial<Record<SfdGood, number>> }) {
  const order: SfdGood[] = ['ore', 'fuel', 'carbon', 'food', 'goods', 'tech'];
  return (
    <span className="sf-cost">
      {order.flatMap((g) =>
        Array.from({ length: cost[g] ?? 0 }, (_, i) =>
          g === 'tech' ? <TechIcon key={`${g}${i}`} size={13} /> : <SfResourceIcon key={`${g}${i}`} resource={duelKey(g)} size={13} />,
        ),
      )}
    </span>
  );
}

export function StarfarersCostSheet({ onClose }: { onClose: () => void }) {
  const game = useGameStore((s) => s.game);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  const scenario = game?.starfarers?.scenarioId;
  return (
    <div className="cost-cheatsheet" ref={ref} role="dialog" aria-label="Building costs">
      <div className="cost-cheatsheet-title">Building costs</div>
      <ul className="cost-cheatsheet-list">
        {game?.starfarersDuel
          ? DUEL_ROWS.map((r) => (
              <li key={r.label} className="cost-cheatsheet-row">
                <span className="cost-cheatsheet-build">{r.label}</span>
                <DuelCost cost={r.cost} />
              </li>
            ))
          : MAIN_ROWS.filter((r) => !r.scenario || r.scenario === scenario).map((r) => (
              <li key={r.label} className="cost-cheatsheet-row" title={r.note}>
                <span className="cost-cheatsheet-build">{r.label}</span>
                <SfCost cost={r.cost} />
              </li>
            ))}
      </ul>
      {!game?.starfarersDuel && (
        <div className="cost-cheatsheet-title" style={{ fontWeight: 400, fontSize: '0.8em', marginTop: 6 }}>
          Supply trades: 3:1, Goods 2:1 (friendship cards may give 2:1).
        </div>
      )}
    </div>
  );
}
