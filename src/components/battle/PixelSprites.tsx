import React, { useEffect } from 'react';
import { Enemy, HeroClassId, HeroPose } from '../../engine/types';

const WARRIOR_POSES: Record<HeroPose, string> = {
  idle: '/assets/hero_warrior_idle_01.png',
  attack1: '/assets/hero_warrior_attack1_01.png',
  attack2: '/assets/hero_warrior_attack2_01.png',
  attack3: '/assets/hero_warrior_attack3_01.png',
  defend: '/assets/hero_warrior_defend_01.png',
  hit: '/assets/hero_warrior_hit_01.png',
  run: '/assets/hero_warrior_run_01.png',
  victory: '/assets/hero_warrior_victory_01.png',
  dead: '/assets/hero_warrior_dead_01.png',
};

const ENEMY_SPRITES: Record<'slime' | 'goblin' | 'orc' | 'orc_boss', string> = {
  slime: '/assets/enemy_slime_idle_01.png',
  goblin: '/assets/enemy_goblin_idle_01.png',
  orc: '/assets/enemy_orc_idle_01.png',
  orc_boss: '/assets/enemy_orc_boss_idle_01.png',
};

const CHEST_SPRITES = {
  closed: '/assets/chest_closed.png',
  open: '/assets/chest_open.png',
} as const;

const BG_ASSETS = ['/assets/bg_act1_plains.png'] as const;

const UI_AND_CARD_ASSETS = [
  '/assets/cards/back.png',
  '/assets/cards/blank.png',
  '/assets/cards/JK_1.png',
  '/assets/cards/JK_2.png',
  '/assets/ui/9slice/mat_unified.png',
  '/assets/ui/9slice/mat_defense.png',
  '/assets/ui/9slice/mat_attack.png',
  '/assets/ui/9slice/rpg_wood_dark.png',
  '/assets/ui/9slice/rpg_modal_dark.png',
  '/assets/ui/9slice/btn_yellow.png',
  '/assets/ui/9slice/btn_yellow_pressed.png',
  '/assets/ui/9slice/btn_blue.png',
  '/assets/ui/9slice/btn_blue_pressed.png',
  '/assets/ui/9slice/btn_red.png',
  '/assets/ui/9slice/btn_red_pressed.png',
  '/assets/ui/9slice/btn_grey.png',
  '/assets/ui/9slice/panel_brown.png',
  '/assets/ui/9slice/panel_brown_pressed.png',
  '/assets/ui/emotes/emote_anger.png',
  '/assets/ui/emotes/emote_swirl.png',
  '/assets/ui/emotes/emote_stars.png',
  '/assets/ui/emotes/emote_exclamation.png',
  '/assets/ui/emotes/emote_drop.png',
] as const;

let battleAssetsPreloaded = false;

export function preloadBattleAssets(): void {
  if (battleAssetsPreloaded || typeof Image === 'undefined') return;
  battleAssetsPreloaded = true;
  const allUrls = [
    ...Object.values(WARRIOR_POSES),
    ...Object.values(ENEMY_SPRITES),
    ...Object.values(CHEST_SPRITES),
    ...BG_ASSETS,
    ...UI_AND_CARD_ASSETS,
  ];
  allUrls.forEach((src) => {
    const img = new Image();
    img.src = src;
  });
}

export const preloadWarriorSprites = preloadBattleAssets;

const HeroFallbackSvg: React.FC = () => (
  <svg
    className="pixel-sprite hero-svg"
    viewBox="0 0 32 36"
    shapeRendering="crispEdges"
    aria-label="Hero"
  >
    {/* Ground shadow */}
    <rect x="8" y="33" width="16" height="2" fill="rgba(42,29,24,0.35)" />
    {/* Blue cape (back) */}
    <rect x="5" y="13" width="7" height="16" fill="#1E4B8A" />
    <rect x="4" y="17" width="4" height="12" fill="#2A65B5" />
    <rect x="5" y="27" width="5" height="3" fill="#163868" />
    {/* Outline hair & head */}
    <rect x="10" y="3" width="11" height="2" fill="#2A1D18" />
    <rect x="9" y="5" width="13" height="7" fill="#2A1D18" />
    {/* Blonde hair */}
    <rect x="10" y="4" width="11" height="4" fill="#E8C25B" />
    <rect x="9" y="6" width="3" height="4" fill="#D1A23A" />
    <rect x="19" y="6" width="3" height="3" fill="#F6DC84" />
    {/* Face */}
    <rect x="12" y="8" width="9" height="4" fill="#F5D3B3" />
    <rect x="14" y="9" width="2" height="2" fill="#2A1D18" />
    <rect x="18" y="9" width="2" height="2" fill="#2A1D18" />
    <rect x="14" y="9" width="1" height="1" fill="#4A7BD0" />
    <rect x="18" y="9" width="1" height="1" fill="#4A7BD0" />
    {/* Silver armor torso */}
    <rect x="10" y="12" width="12" height="11" fill="#2A1D18" />
    <rect x="11" y="13" width="10" height="9" fill="#B8C2CC" />
    <rect x="12" y="13" width="8" height="4" fill="#DCE4EC" />
    {/* Blue tabard */}
    <rect x="13" y="18" width="6" height="8" fill="#2A65B5" />
    <rect x="15" y="19" width="2" height="5" fill="#E8C25B" />
    {/* Belt */}
    <rect x="11" y="20" width="10" height="2" fill="#6E4427" />
    <rect x="15" y="20" width="2" height="2" fill="#E8C25B" />
    {/* Shoulder pauldrons */}
    <rect x="8" y="12" width="4" height="4" fill="#9AA6B2" />
    <rect x="20" y="12" width="4" height="4" fill="#DCE4EC" />
    {/* Legs & boots */}
    <rect x="11" y="25" width="4" height="6" fill="#3A424D" />
    <rect x="17" y="25" width="4" height="6" fill="#3A424D" />
    <rect x="10" y="29" width="6" height="4" fill="#6E4427" />
    <rect x="17" y="29" width="6" height="4" fill="#5A361F" />
    <rect x="11" y="30" width="3" height="1" fill="#8C5B36" />
    <rect x="18" y="30" width="3" height="1" fill="#8C5B36" />
    {/* Kite shield (left/front) */}
    <rect x="6" y="15" width="6" height="9" fill="#2A1D18" />
    <rect x="7" y="16" width="4" height="7" fill="#3B82F6" />
    <rect x="8" y="17" width="2" height="5" fill="#93C5FD" />
    <rect x="8" y="19" width="2" height="1" fill="#E8C25B" />
    {/* Broadsword (right) */}
    <rect x="23" y="16" width="3" height="2" fill="#8C5B36" />
    <rect x="22" y="14" width="5" height="2" fill="#E8C25B" />
    <rect x="24" y="6" width="3" height="8" fill="#2A1D18" />
    <rect x="25" y="7" width="1" height="7" fill="#E2E8F0" />
    <rect x="25" y="4" width="2" height="3" fill="#FFFFFF" />
    <rect x="26" y="8" width="1" height="6" fill="#94A3B8" />
  </svg>
);

export const HeroSprite: React.FC<{ heroClass?: HeroClassId; pose?: HeroPose }> = ({
  heroClass = 'warrior',
  pose = 'idle',
}) => {
  useEffect(() => {
    preloadBattleAssets();
  }, []);

  if (heroClass === 'warrior') {
    return (
      <div className={`hero-sprite-stage hero-stage-${pose}`}>
        <div className="hero-ground-shadow" aria-hidden="true" />
        <img
          className={`pixel-sprite hero-img hero-pose-${pose}`}
          src={WARRIOR_POSES[pose]}
          alt="Warrior"
          draggable={false}
        />
      </div>
    );
  }

  return <HeroFallbackSvg />;
};

export const EnemySprite: React.FC<{ kind: Enemy['kind']; isBoss?: boolean }> = ({
  kind,
  isBoss = false,
}) => {
  const key = kind === 'orc' && isBoss ? 'orc_boss' : kind;
  const label =
    key === 'orc_boss' ? 'Orc Lord' : key === 'orc' ? 'Orc' : key === 'goblin' ? 'Goblin' : 'Slime';

  return (
    <div className={`enemy-sprite-stage enemy-stage-${key}`}>
      <div className="enemy-ground-shadow" aria-hidden="true" />
      <img
        className={`pixel-sprite enemy-img enemy-img-${key}`}
        src={ENEMY_SPRITES[key]}
        alt={label}
        draggable={false}
      />
    </div>
  );
};

export const ChestSprite: React.FC<{ open: boolean }> = ({ open }) => (
  <div className={`chest-sprite-stage ${open ? 'chest-stage-open' : 'chest-stage-closed'}`}>
    <div className="chest-ground-shadow" aria-hidden="true" />
    <img
      className={`pixel-sprite chest-img ${open ? 'chest-img-open' : 'chest-img-closed'}`}
      src={open ? CHEST_SPRITES.open : CHEST_SPRITES.closed}
      alt="Treasure Chest"
      draggable={false}
    />
  </div>
);
