// Vitest setup (vite.config.ts `test.setupFiles`): the app loads The Rivals for
// Catan and Starfarers on demand — their rules (src/game/ruleSets.ts) and AIs
// (src/ai/ruleSetAi.ts). Tests register both up front so `createGame`,
// `applyAction` and `chooseAction` work synchronously for every rule set, as
// they always have. Their game-screen pieces (src/ui/game/ruleSetUi.ts) are
// registered only by the UI tests that draw them (`import '@/test/ruleSetUi'`),
// since loading them costs every other test file about a second.
import { registerRuleSet } from '@/game/ruleSets';
import * as rivals from '@/game/modules/rivals/ruleSet';
import * as starfarers from '@/game/modules/starfarers/ruleSet';
import { registerRuleSetAi } from '@/ai/ruleSetAi';
import * as rivalsAi from '@/ai/rivals';
import * as starfarersAi from '@/ai/starfarers';

registerRuleSet('rivals', rivals);
registerRuleSet('starfarers', starfarers);
registerRuleSetAi('rivals', rivalsAi);
registerRuleSetAi('starfarers', starfarersAi);
