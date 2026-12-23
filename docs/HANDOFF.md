# Rumminarok (루미나록) — 새 세션 인수인계 가이드

이 문서는 새 대화창에서 맥락 손실이나 환각 없이 바로 개발을 이어가기 위한 단일 기준점입니다.

## 1. 프로젝트 위치 및 절대 규칙
- **작업 경로**: `C:\Users\User\Desktop\private\Rumminarok`
  - `TRUMI_CUBE`와 `C:\Users\User\Desktop\private\_assets` 원본은 **절대 수정 금지**.
- **스택 / 환경**: Vite + React 19 + TypeScript + Vitest (Windows PowerShell 5.1 — `&&`/`||` 대신 `;` + `$LASTEXITCODE` 사용).
- **개발 서버**: `npm run dev -- --port 5175 --strictPort` (`http://localhost:5175/`)
- **협업 규칙**:
  1. 새 기능·변경 요청은 **작업 전 이해 요약 + 피드백**을 먼저 주고 승인 후 구현.
  2. 응답 첫 줄에 `[모델: <모델명> (플래너|실행기)]` 표기.
  3. **브라우저 서브에이전트 / 스크린샷 검증은 사용자가 명시적으로 요청할 때만 실행** (기본 검증은 `npm run typecheck`, `npm test`, `npm run build`까지만 수행해 토큰 절약).
  4. CSS 크기는 `calc(N * var(--u))` 네이티브 스케일링 엄수 (`1280×720`, 스크롤바 `0`, `999px` pill radius 및 unitless `border-image-slice` 제외).

## 2. 구현 완료된 핵심 규칙 & UI
- **2페이즈 변신 테이블**:
  - **Phase 1 (`assemble`)**: 넓은 통합 양피지 매트 1개(한 줄 8칸, 9~16칸 2줄, 17+ 컴팩트), 단일 연속 손패 랙, 상단 `READY` / 하단 `↩ Undo | ↺ Reset`.
  - **Phase 2 (`deploy`)**: 좌 블루 방어 / 우 레드 공격 분할(자동 Balance 배치), 중앙 `Battle` / `◀◀ ◀▶ ▶▶` / `← Cancel` 매트 상하단 `0px` 정렬. 읽기 전용 카드 팝아웃 + 족보 통째 이동.
- **루미큐브 코어 규칙**:
  - 초기 손패 8장(유효 족보 1개 이상 보장), 슬롯 수 제한 폐지(`Infinity`).
  - 데미지/실드는 카드 숫자를 무시하고 **족보 고정값**만 사용 (`J-Q-K-A-2` 랩어라운드 허용, 조커 위치에 따라 족보 변환).
  - 이번 턴 조작해 완성·변경된 족보는 **150% 활성화 보너스(`🔥`)** + 노란 오오라.
  - 손패 0장 **`CLEAR!!`** 시 `(총공격 + 총방어) * 0.5` 추가타.
  - **마지막 몬스터 오버킬(A안)**: 0 HP에서도 남은 공격 족보를 풀 데미지로 모두 맞은 뒤 `☠ OVERKILL` → 보물 상자 등장.
  - 화톳불 삭제(우하단 덱 뷰어 버튼에 54장 매트릭스 + 10족보 시각 가이드 통합).
- **보급 & 보상**:
  - 매 턴 보급: `×1`(78%) / `×2`(22%), `suit_only`(40%) / `rank_only`(40%) / `hidden`(20%). **조커는 `hidden` 슬롯에서만 등장**.
  - 상자 보상 3종: `♥ +25 HP`, `⚔ 모든 족보 +15%`, `📦 2장 보급 +15%`.

## 3. 적용된 픽셀 에셋 (`public/assets/`)
- **전장 / 캐릭터**: `bg_act1_plains.png`(1280×360), 전사 9포즈(`hero_warrior_*`), Act 1 몬스터 4종(`slime`, `goblin`, `orc`, `orc_boss`), 상자 2종(`chest_closed`, `chest_open`).
- **카드 (`public/assets/cards/`, 모두 `80×112`)**:
  - `Pixel_Card_Deck_v1` `2x` 원본 4색: `♠` 로열 블루(`#3462aa`), `♥` 레드(`#c93038`), `♦` 앰버 오렌지(`#d68028`), `♣` 포레스트 그린(`#3a884c`).
  - 뒷면: `back.png`(`back_dark.png`). 듀얼 조커: `JK_1.png`(`joker_red`), `JK_2.png`(`joker_dark`).
  - 자동 합성 보급 카드 17장: `supply_suit_S/H/D/C.png`, `supply_rank_1..13.png`.
- **UI (`public/assets/ui/`)**:
  - `9slice/`: `mat_unified/defense/attack.png`, `rpg_wood_dark.png`, `rpg_modal_dark.png`, `btn_yellow/blue/red/grey(_pressed).png`, `panel_brown(_pressed).png`.
  - `cursors/`: `32×32` 픽셀 커서 5종(`default`, `pointer`, `grab`, `grabbing`, `sword`).
  - `emotes/`: `emote_anger`, `emote_swirl`, `emote_stars`, `emote_exclamation`, `emote_drop`.

## 4. 주요 파일 맵
- **엔진(`src/engine/`)**: `types.ts`, `deck.ts`, `rules.ts`, `combat.ts`, `supply.ts`, `rules.test.ts` (`24/24` 통과 기준).
- **컴포넌트(`src/components/`)**:
  - `battle/`: `Battlefield.tsx`, `PixelSprites.tsx`(에셋 프리로드 포함), `SupplyModal.tsx`, `DeckViewerModal.tsx`.
  - `table/`: `CardView.tsx`, `HandRack.tsx`, `SplitTable.tsx`.
- **스타일 / 루트**: `src/App.tsx`, `src/styles.css`.
- **기획서**: `docs/GDD_Rummikub_Defense.md` (섹션 7: 디버프/스탠스 버프/유물 아이디어 메모).

## 5. 다음 예정 작업 후보
- 디버프 / 버프 / 유물 시스템 설계 및 구현 (`docs/GDD_Rummikub_Defense.md` 섹션 7).
- 도적 / 마법사 픽셀 스프라이트 추가 및 Act 2+ 배경/몬스터 확장.
- 모바일 터치 슬라이드 및 반응형 튜닝.

## 6. 새 대화창 시작 프롬프트 (복붙용)
```
C:\Users\User\Desktop\private\Rumminarok\docs\HANDOFF.md 먼저 읽고 시작해줘.
브라우저 검증은 내가 요청할 때만 하고, 평소엔 typecheck/test/build까지만 확인해.
```
