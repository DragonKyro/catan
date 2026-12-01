// Shared <defs> for the Starfarers space map: planet gradients and planet
// symbols (one per resource), the static starfield patterns, glows, and the
// player-piece symbols. Everything repeated on the map is drawn once here
// and placed with <use>, so the board stays a few hundred elements.
//
// Piece symbols leave fill / stroke unset on their body paths: a <use> with
// fill = player colour and stroke = `pieceOutline(colour)` paints them.

import { memo } from 'react';
import type { Resource } from '@/game/types';
import { SF_PLANET_PALETTE, SF_RESOURCE_ORDER } from './palette';

// Planet symbols are drawn in a -64…64 box with the planet itself r = 48
// (the rest is its glow): a planet of radius r takes a <use> of side
// r * PLANET_BOX_SCALE.
export const PLANET_R = 48;
export const PLANET_BOX = 128;
export const PLANET_BOX_SCALE = PLANET_BOX / PLANET_R;

export const planetSymbolId = (r: Resource) => `sfm-planet-${r}`;

// A small deterministic star scatter (no Math.random: the same sky on every
// render and device).
function scatter(n: number, w: number, h: number, seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const tints = ['#ffffff', '#dfe9ff', '#fff3d6', '#cfe0ff'];
  return Array.from({ length: n }, () => ({
    x: +(next() * w).toFixed(1),
    y: +(next() * h).toFixed(1),
    r: +(0.35 + next() * next() * 1.25).toFixed(2),
    o: +(0.35 + next() * 0.6).toFixed(2),
    c: tints[Math.floor(next() * tints.length)]!,
  }));
}

const FINE_STARS = scatter(46, 230, 230, 7);
const BRIGHT_STARS = scatter(7, 520, 430, 91);

function PlanetDetails({ r }: { r: Resource }) {
  const p = SF_PLANET_PALETTE[r];
  switch (r) {
    case 'wood':
      // Carbon: a blue world under bright streaks of cloud.
      return (
        <g fill="none" strokeLinecap="round">
          <path d="M-56 -18 C-24 -32 8 -6 56 -22" stroke="#e8f6ff" strokeOpacity="0.5" strokeWidth="7" />
          <path d="M-54 8 C-20 -4 18 22 54 4" stroke="#e8f6ff" strokeOpacity="0.36" strokeWidth="5.5" />
          <path d="M-44 30 C-12 22 16 40 46 28" stroke="#e8f6ff" strokeOpacity="0.3" strokeWidth="4" />
          <path d="M-20 -40 C-4 -46 14 -40 26 -44" stroke={p.light} strokeOpacity="0.6" strokeWidth="3" />
        </g>
      );
    case 'ore':
      // Ore: a rusty, cratered rock.
      return (
        <g>
          <circle cx="-16" cy="-12" r="11" fill={p.dark} fillOpacity="0.38" />
          <circle cx="-17.5" cy="-13.5" r="11" fill="none" stroke={p.light} strokeOpacity="0.35" strokeWidth="2" />
          <circle cx="19" cy="9" r="7.5" fill={p.dark} fillOpacity="0.36" />
          <circle cx="-5" cy="24" r="5.5" fill={p.dark} fillOpacity="0.32" />
          <circle cx="24" cy="-21" r="4" fill={p.dark} fillOpacity="0.3" />
          <path d="M-40 4 C-30 10 -24 2 -12 8" fill="none" stroke={p.dark} strokeOpacity="0.3" strokeWidth="3" />
        </g>
      );
    case 'brick':
      // Fuel: an orange gas giant with bands and a storm.
      return (
        <g>
          <path d="M-60 -26 Q0 -36 60 -26 L60 -15 Q0 -24 -60 -15Z" fill={p.light} fillOpacity="0.45" />
          <path d="M-60 0 Q0 -9 60 0 L60 11 Q0 3 -60 11Z" fill={p.dark} fillOpacity="0.3" />
          <path d="M-60 24 Q0 17 60 24 L60 31 Q0 26 -60 31Z" fill={p.light} fillOpacity="0.32" />
          <ellipse cx="16" cy="6" rx="10" ry="5.5" fill={p.dark} fillOpacity="0.38" />
        </g>
      );
    case 'wheat':
      // Food: a green world with darker continents and pale fields.
      return (
        <g>
          <path d="M-32 -32 C-10 -42 10 -28 3 -13 C-3 -1 -27 -3 -36 -13Z" fill={p.dark} fillOpacity="0.5" />
          <path d="M6 5 C23 -1 42 12 31 27 C21 39 0 31 4 16Z" fill={p.dark} fillOpacity="0.46" />
          <path d="M-33 12 C-24 5 -15 11 -19 19 C-23 26 -34 24 -33 12Z" fill={p.light} fillOpacity="0.42" />
          <path d="M18 -30 C26 -34 34 -26 28 -20 C22 -16 14 -24 18 -30Z" fill={p.light} fillOpacity="0.35" />
        </g>
      );
    case 'sheep':
      // Goods: the multicoloured planets, banded in pink, violet, gold and teal.
      return (
        <g fillOpacity="0.82">
          <path d="M-60 -48 H60 V-31 Q0 -38 -60 -31Z" fill="#f472b6" />
          <path d="M-60 -31 Q0 -38 60 -31 V-15 Q0 -22 -60 -15Z" fill="#a855f7" />
          <path d="M-60 -15 Q0 -22 60 -15 V0 Q0 -7 -60 0Z" fill="#fbbf24" />
          <path d="M-60 0 Q0 -7 60 0 V15 Q0 8 -60 15Z" fill="#2dd4bf" />
          <path d="M-60 15 Q0 8 60 15 V31 Q0 24 -60 31Z" fill="#fb7185" />
          <path d="M-60 31 Q0 24 60 31 V60 H-60Z" fill="#8b5cf6" />
        </g>
      );
  }
}

function SpaceDefsImpl() {
  return (
    <defs>
      {/* ----- Sky ----- */}
      <radialGradient id="sfm-sky" cx="0.45" cy="0.42" r="0.8">
        <stop offset="0" stopColor="#1b2756" />
        <stop offset="0.55" stopColor="#0e1636" />
        <stop offset="1" stopColor="#060a1c" />
      </radialGradient>
      <radialGradient id="sfm-nebula-violet" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stopColor="#8a4fd8" stopOpacity="0.34" />
        <stop offset="0.6" stopColor="#5a2f9a" stopOpacity="0.12" />
        <stop offset="1" stopColor="#3a1f6a" stopOpacity="0" />
      </radialGradient>
      <radialGradient id="sfm-nebula-teal" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stopColor="#2aa6c4" stopOpacity="0.26" />
        <stop offset="0.6" stopColor="#1a6a8a" stopOpacity="0.1" />
        <stop offset="1" stopColor="#0f3a5a" stopOpacity="0" />
      </radialGradient>
      <pattern id="sfm-stars-fine" width="230" height="230" patternUnits="userSpaceOnUse">
        {FINE_STARS.map((s, i) => (
          <circle key={i} cx={s.x} cy={s.y} r={s.r} fill={s.c} fillOpacity={s.o} />
        ))}
      </pattern>
      <pattern id="sfm-stars-bright" width="520" height="430" patternUnits="userSpaceOnUse">
        {BRIGHT_STARS.map((s, i) => (
          <g key={i} transform={`translate(${s.x} ${s.y})`}>
            <circle r={1.6} fill="#ffffff" />
            <path d="M-5 0H5M0 -5V5" stroke="#dfe9ff" strokeOpacity="0.55" strokeWidth="0.7" />
          </g>
        ))}
      </pattern>

      {/* ----- Planets ----- */}
      <radialGradient id="sfm-planet-shade" cx="0.32" cy="0.28" r="0.9">
        <stop offset="0.5" stopColor="#000010" stopOpacity="0" />
        <stop offset="1" stopColor="#000010" stopOpacity="0.62" />
      </radialGradient>
      <clipPath id="sfm-planet-clip">
        <circle r={PLANET_R} />
      </clipPath>
      {SF_RESOURCE_ORDER.map((r) => {
        const p = SF_PLANET_PALETTE[r];
        return (
          <g key={r}>
            <radialGradient id={`sfm-pg-${r}`} cx="0.36" cy="0.32" r="0.78">
              <stop offset="0" stopColor={p.light} />
              <stop offset="0.48" stopColor={p.mid} />
              <stop offset="1" stopColor={p.dark} />
            </radialGradient>
            <radialGradient id={`sfm-ph-${r}`} cx="0.5" cy="0.5" r="0.5">
              <stop offset="0.7" stopColor={p.rim} stopOpacity="0.42" />
              <stop offset="1" stopColor={p.rim} stopOpacity="0" />
            </radialGradient>
            <symbol id={planetSymbolId(r)} viewBox="-64 -64 128 128" overflow="visible">
              <circle r="63" fill={`url(#sfm-ph-${r})`} />
              <circle r={PLANET_R} fill={`url(#sfm-pg-${r})`} />
              <g clipPath="url(#sfm-planet-clip)">
                <PlanetDetails r={r} />
              </g>
              <circle r={PLANET_R} fill="url(#sfm-planet-shade)" />
              <circle r={PLANET_R - 1} fill="none" stroke={p.rim} strokeOpacity="0.85" strokeWidth="2.2" />
            </symbol>
          </g>
        );
      })}

      {/* Highlight for clickable targets and the planets the last roll hit
          (a soft gold halo: a gradient, not a filter, so it is cheap). */}
      <radialGradient id="sfm-halo-gold" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0.55" stopColor="#ffd35a" stopOpacity="0.75" />
        <stop offset="1" stopColor="#ffd35a" stopOpacity="0" />
      </radialGradient>
      <radialGradient id="sfm-halo-cyan" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0.5" stopColor="#7fe8ff" stopOpacity="0.6" />
        <stop offset="1" stopColor="#7fe8ff" stopOpacity="0" />
      </radialGradient>
      <radialGradient id="sfm-node-glow" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stopColor="#9cc8ff" stopOpacity="0.5" />
        <stop offset="1" stopColor="#9cc8ff" stopOpacity="0" />
      </radialGradient>

      {/* ----- Player pieces (fill / stroke from the <use>) ----- */}
      {/* Colony: a dome on its landing pad, with an antenna. */}
      <symbol id="sfm-colony" viewBox="-12 -12 24 24" overflow="visible">
        <path d="M-9.5 4.5 H9.5 V8 H-9.5Z" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M-7.5 4.5 A7.5 7.5 0 0 1 7.5 4.5Z" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M0 -3 V-9" strokeWidth="1.6" strokeLinecap="round" />
        <circle cx="0" cy="-9.5" r="1.7" strokeWidth="1" />
        <circle cx="-2.8" cy="0.8" r="1.6" fill="#ffffff" fillOpacity="0.6" stroke="none" />
      </symbol>
      {/* Spaceport: a ringed platform with a tall dome and a beacon tower. */}
      <symbol id="sfm-spaceport" viewBox="-14 -14 28 28" overflow="visible">
        <ellipse cx="0" cy="7" rx="13" ry="4.6" strokeWidth="1.4" />
        <path d="M-8.5 6 A8.5 9.5 0 0 1 8.5 6Z" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M5.5 -1 V-12 H9 V-1" strokeWidth="1.3" strokeLinejoin="round" />
        <circle cx="7.25" cy="-12.2" r="1.9" fill="#fff6c8" strokeWidth="0.8" />
        <path d="M-6 6 A6 6.8 0 0 1 2 -0.2" fill="none" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="1.4" />
      </symbol>
      {/* Ships point east (the way out of the Catanian Colonies). */}
      <symbol id="sfm-ship-colony" viewBox="-18 -12 36 24" overflow="visible">
        <path d="M-11 -2.6 L-18 0 L-11 2.6Z" fill="#ffb02e" stroke="none" />
        <path d="M-11 -4 L-15.5 -9.5 L-6 -4Z M-11 4 L-15.5 9.5 L-6 4Z" strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M-12 -4 H5 Q12 -4 15 0 Q12 4 5 4 H-12Z" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M-7 -4 A5.5 4.6 0 0 1 4 -4Z" strokeWidth="1.2" strokeLinejoin="round" />
        <circle cx="8" cy="0" r="1.6" fill="#dff6ff" stroke="none" />
      </symbol>
      <symbol id="sfm-ship-trade" viewBox="-18 -12 36 24" overflow="visible">
        <path d="M-11 -2.6 L-18 0 L-11 2.6Z" fill="#ffb02e" stroke="none" />
        <path d="M-11 -4 L-15.5 -9.5 L-6 -4Z M-11 4 L-15.5 9.5 L-6 4Z" strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M-12 -4 H5 Q12 -4 15 0 Q12 4 5 4 H-12Z" strokeWidth="1.4" strokeLinejoin="round" />
        <rect x="-8" y="-10.5" width="11" height="6.5" rx="1.2" strokeWidth="1.2" />
        <path d="M-4.3 -10.5 V-4 M-0.6 -10.5 V-4" stroke="#000" strokeOpacity="0.35" strokeWidth="0.9" />
        <circle cx="8" cy="0" r="1.6" fill="#dff6ff" stroke="none" />
      </symbol>
      <symbol id="sfm-ship-mission" viewBox="-18 -12 36 24" overflow="visible">
        <path d="M-9 -2 L-16 0 L-9 2Z" fill="#8fe8ff" stroke="none" />
        <path d="M16 0 L-9 -10 L-4.5 0 L-9 10Z" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M10 0 L-2 -4.4 M10 0 L-2 4.4" stroke="#ffffff" strokeOpacity="0.6" strokeWidth="1.1" />
      </symbol>
      {/* Trade station docked at an outpost. */}
      <symbol id="sfm-station" viewBox="-8 -8 16 16" overflow="visible">
        <circle r="5.2" strokeWidth="1.3" />
        <path d="M-7.6 0 H7.6" strokeWidth="1.6" strokeLinecap="round" />
        <circle r="1.8" fill="#ffffff" fillOpacity="0.7" stroke="none" />
      </symbol>
    </defs>
  );
}

export const SpaceDefs = memo(SpaceDefsImpl);
