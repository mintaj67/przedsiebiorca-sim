import type { MinigameId, MinigameResult } from './types';
import { RoadFighterGame } from './RoadFighterGame';
import { PatternPaintGame } from './PatternPaintGame';

export const DEBUG_MINIGAMES: { id: MinigameId; label: string }[] = [
  { id: 'road_fighter', label: '🏎️ Road Fighter' },
  { id: 'pattern_paint', label: '🖋️ Odtwórz wzorek' },
];

interface MinigameHostProps {
  id: MinigameId;
  onFinish?: (result: MinigameResult) => void;
  onClose: () => void;
}

export function MinigameHost({ id, onFinish, onClose }: MinigameHostProps) {
  switch (id) {
    case 'road_fighter':
      return <RoadFighterGame onFinish={onFinish} onClose={onClose} />;
    case 'pattern_paint':
      return <PatternPaintGame onFinish={onFinish} onClose={onClose} />;
    default:
      return null;
  }
}