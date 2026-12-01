import { describe, expect, it } from 'vitest';
import { loadGameScreenFor, ruleSetUi } from './ruleSetUi';
import { ruleSetAi } from '@/ai/ruleSetAi';
import { ruleSet } from '@/game/ruleSets';

// The game screen loads a Rivals / Starfarers game's pieces on demand (this
// file deliberately doesn't import '@/test/ruleSetUi', so the real loaders run).
describe('the game screen loads Rivals / Starfarers pieces on demand', () => {
  it('nothing is there before the load; the board, panels, action bar, AI and rules after it', async () => {
    expect(() => ruleSetUi('rivals')).toThrow(/hasn't loaded/);
    await loadGameScreenFor(['rivals']);
    const rv = ruleSetUi('rivals');
    for (const c of [rv.RivalsBoard, rv.RivalsHandStrip, rv.RivalsPlayersPanel, rv.RivalsActionBar]) expect(typeof c).toBe('function');
    expect(typeof ruleSetAi('rivals').chooseRivalsAction).toBe('function');
    expect(typeof ruleSet('rivals').rivalsModule.handlers).toBe('object');
    // Other rule sets stay unloaded.
    expect(() => ruleSetUi('starfarers')).toThrow(/hasn't loaded/);
    await loadGameScreenFor(['starfarers']);
    expect(typeof ruleSetUi('starfarers').StarfarersBoard).toBe('function');
    // A base game needs nothing.
    await expect(loadGameScreenFor([])).resolves.toBeUndefined();
  });
});
