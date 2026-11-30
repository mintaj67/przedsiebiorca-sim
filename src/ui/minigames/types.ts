export type MinigameId =
  | 'road_fighter'
  | 'quiz'
  | 'pattern_paint'
  | 'pong'
  | 'stealth'
  | 'icy_tower'
  | 'escape_room'
  | 'pacman'
  | 'iso_skate';

export interface MinigameResult {
  won: boolean;
  score?: number;
  details?: string;
}

export interface MinigameProps {
  onFinish?: (result: MinigameResult) => void;
  onClose: () => void;
}