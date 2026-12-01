import type { Topic } from '../../topics';
import { ERA_OF_INTRIGUE_TOPICS } from './eraOfIntrigue';
import { ERA_OF_MERCHANT_PRINCES_TOPICS } from './eraOfMerchantPrinces';
import { ERA_OF_BARBARIANS_TOPICS } from './eraOfBarbarians';
import { ERA_OF_EXPLORERS_TOPICS } from './eraOfExplorers';
import { ERA_OF_SAGES_TOPICS } from './eraOfSages';
import { ERA_OF_PROSPERITY_TOPICS } from './eraOfProsperity';

// The expansions' Theme Sets in the rulebook, one file each.
export const RIVALS_SET_TOPICS: Topic[] = [
  ...ERA_OF_INTRIGUE_TOPICS,
  ...ERA_OF_MERCHANT_PRINCES_TOPICS,
  ...ERA_OF_BARBARIANS_TOPICS,
  ...ERA_OF_EXPLORERS_TOPICS,
  ...ERA_OF_SAGES_TOPICS,
  ...ERA_OF_PROSPERITY_TOPICS,
];
