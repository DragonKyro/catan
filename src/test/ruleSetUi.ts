// For UI tests that draw a Rivals / Starfarers game through the shared game
// screen (GameView, ActionBar): registers those rule sets' game-screen pieces
// (src/ui/game/ruleSetUi.ts), which the app loads when such a game opens.
// Import it first in the test file: `import '@/test/ruleSetUi';`.
import { registerRuleSetUi } from '@/ui/game/ruleSetUi';
import * as rivalsUi from '@/ui/game/rivals/ui';
import * as starfarersUi from '@/ui/game/starfarers/ui';

registerRuleSetUi('rivals', rivalsUi);
registerRuleSetUi('starfarers', starfarersUi);
