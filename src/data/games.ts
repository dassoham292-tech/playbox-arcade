import type { GameId, GameMeta } from '../types';

export const GAME_CATALOG: Omit<GameMeta, 'bestScore' | 'plays'>[] = [
  {
    id: 'criss-cross',
    title: 'Criss-Cross',
    subtitle: 'Classic 3×3 board against the Python Minimax AI or a friend.',
    category: 'Board',
    controls: 'Click cell',
    coverImage: '/src/assets/images/cover_criss_cross_1798460550685.jpg',
    accent: '#B45309',
    accentSoft: '#FEF3C7',
  },
  {
    id: 'snake',
    title: 'Snake',
    subtitle: 'Steer across the grid, collect crisp apples, and chain speed ramps.',
    category: 'Arcade',
    controls: 'Arrows / WASD',
    coverImage: '/src/assets/images/cover_snake_game_1798460552602.jpg',
    accent: '#047857',
    accentSoft: '#D1FAE5',
  },
  {
    id: 'floppy-bird',
    title: 'Floppy Bird',
    subtitle: 'Time each wing flap cleanly between sunlit architectural columns.',
    category: 'Reflex',
    controls: 'Space / Click',
    coverImage: '/src/assets/images/cover_floppy_bird_1798460552463.jpg',
    accent: '#2563EB',
    accentSoft: '#DBEAFE',
  },
  {
    id: 'stack-box',
    title: 'Stack-Box',
    subtitle: 'Slice overhangs cleanly and stack precision slabs higher.',
    category: 'Timing',
    controls: 'Space / Click',
    coverImage: '/src/assets/images/cover_stack_box_1798460552074.jpg',
    accent: '#4F46E5',
    accentSoft: '#E0E7FF',
  },
  {
    id: 'house-builder',
    title: 'House Builder',
    subtitle: 'Release swinging townhouse floors from the crane with balance.',
    category: 'Physics',
    controls: 'Space / Click',
    coverImage: '/src/assets/images/cover_house_builder_1798460553305.jpg',
    accent: '#C2410C',
    accentSoft: '#FFEDD5',
  },
  {
    id: 'drawing-pad',
    title: 'Drawing Pad',
    subtitle: 'Sketch with brushes, shapes, templates, and save to the gallery.',
    category: 'Creative',
    controls: 'Mouse / Touch',
    coverImage: '/src/assets/images/cover_drawing_pad_1798460553195.jpg',
    accent: '#0F766E',
    accentSoft: '#CCFBF1',
  },
  {
    id: 'bowling',
    title: 'Bowling',
    subtitle: 'Line up your shot, add hook spin, and roll strikes down the maple lane.',
    category: 'Sports',
    controls: 'Click / Space',
    coverImage: '/src/assets/images/cover_bowling_1798462703742.jpg',
    accent: '#1D4ED8',
    accentSoft: '#DBEAFE',
  },
  {
    id: 'darts',
    title: 'Darts',
    subtitle: 'Steady your aim and release for triple-20s and center bullseyes.',
    category: 'Precision',
    controls: 'Click / Space',
    coverImage: '/src/assets/images/cover_darts_1798462704312.jpg',
    accent: '#B91C1C',
    accentSoft: '#FEE2E2',
  },
  {
    id: 'temple-run',
    title: 'Temple Run',
    subtitle: 'Sprint across ancient ruins, dodge barriers, and gather gold coins.',
    category: 'Runner',
    controls: 'Arrows / WASD',
    coverImage: '/src/assets/images/cover_temple_run_1798462705221.jpg',
    accent: '#D97706',
    accentSoft: '#FEF3C7',
  },
];

export const GAME_MAP: Record<GameId, Omit<GameMeta, 'bestScore' | 'plays'>> =
  GAME_CATALOG.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<GameId, Omit<GameMeta, 'bestScore' | 'plays'>>,
  );
