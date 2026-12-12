# AIVIS 디자인 시스템 통일 — 감사와 `@aivis/ui-tokens` 추출 계획

작성 2026-12-12 (Fable). 지시: "타이포그래피·컬러북 등을 정의하고 앱 간 통일성을 지켜." 정본 후보: `/Users/choejiung/development/.claude/skills/frontend-design/SKILL.md`(AIVIS Design Tokens v1, 2026-07-04).

## 1. 목표 / 비범위

| 구분 | 내용 |
|---|---|
| 목표 | 토큰·폰트·기본 컴포넌트 CSS를 공용 패키지 1개로 추출, 앱들이 복사본 대신 패키지를 참조. 정본은 스킬 문서 → 패키지 `tokens.json` |
| 비범위 | React 컴포넌트 라이브러리(React/Vanilla 혼재), 화면 재설계, Order-Manager 글래스 v2 폐기(지시 예외 유지) |
| 원칙 | 의존성 0(토큰→CSS 변환은 node 스크립트), 앱 변경은 "import 1줄 + 삭제"가 기본. 시각 변화가 있는 앱은 스크린샷 diff 후 머지 |

## 2. 현행 감사 (2026-12-12, 각 앱 CSS·index.html grep)

| 앱 | 토큰 파일 | 폰트 로딩 | 색 변수 체계 | text-3 / danger | 반경 | 타이포 토큰 | 라이트 | 이모지(코드) | 토큰 외 hex | 판정 |
|---|---|---|---|---|---|---|---|---|---|---|
| Aivis 메인 (`src/frontend/src/index.css`) | :root v1 정본 + `.ui-*` 프리미티브 | CDN **full** variable(약 2MB) | v1 | #6B6B74 / #E5646E | 4종 | 없음(Tailwind·인라인 숫자) | 없음 | **15건/8파일** | **tsx 인라인 49건**, `holo.css` | 불일치(정본 레포가 최다 위반) |
| Mobile (`web/src/tokens.css`) | v1 복사 + 라이트 + 카테고리 8색 | CDN dynamic-subset | v1 + `--white-3/5/6`, `--focus-ring` | **#8E8E97 / #EE7680**(AA 보정) | 4종 | `--fs-*` rem 5종 | **있음** `data-theme` | 1 | 0 (css 18개, 차수별 누적) | 거의 일치, 값 분기 |
| Bus (`web/src/tokens.css`) | Mobile 복사 + `--rt-*` 노선색 | CDN dynamic-subset | 동일 | 동일 | 4종 | rem 5종 | 있음 | 0 | 0 (+#8FB86B 1색) | Mobile과 동일 |
| English-Tutor (`web/src/styles.css`) | 없음(단일 css) | CDN full | **글래스 v2 변형**(`--glass-*`, `--bg-ambient` radial, `--shadow-card`) | #6E6E78 / #E5646E | **10/16/22/28** | 없음 | 없음 | 0 | 16 | **불일치**(OMS 전용 예외를 복사) |
| Workout (`web/src/tokens.css`) | v1 복사 + `--g-*` 근육색 | CDN full | v1 | #6B6B74 / #E5646E | 4종 | `--fs-*` px 5종 | 없음 | 0 | 0 | 일치 |
| Usage-Dashboard (`web/src/tokens.css`) | v1 복사 + 차트 토큰(`--tk-*`,`--cat-1..4`,`--heat-*`) + `--fs-kpi 24/--fs-hero 34`, `--press` | CDN full | v1 | #6B6B74 / #E5646E | 4종 | px 5종 + kpi/hero | 없음 | 0 | 0 | 일치(확장분 정본 미반영) |
| Order-Manager (`frontend/src/styles.css` 1073줄) | 글래스 v2(승인 예외) | CDN full, **스택 순서 `-apple-system, SF Pro` 우선** | v2(`--glass-*`, `--chart-1..3`) | #8A8A94 / #E5646E | 10/16/22/28 | 없음 | 없음 | 2 | 16 | 예외 유지, 폰트 순서만 교정 |
| Develop-Manager (`public/style.css`) | v1 + accent #56B8D8(승인 예외) + `--serif` Noto Serif KR | CDN dynamic-subset | v1 | #6B6B74 / #E5646E | 4종 | 없음 | 없음 | 4 | 14 | 일치(예외 허용) |
| Stock-Reporter (`src/render.ts` PNG) | - | **Noto Sans KR** | 자체 | - | - | - | - | - | - | 뉴스레터 이미지, 선택 과제 |
| Video-Editor / Newsletter-Images | UI 없음 | - | - | - | - | - | - | - | - | 대상 외 |

### 불일치 상위 5

| # | 불일치 | 영향 |
|---|---|---|
| 1 | Tutor가 Order-Manager 전용 글래스 v2를 복사(반경·앰비언트 그라디언트·카드 그림자) — 스킬 §7 예외 범위 밖 | 브랜드 톤 2종 공존 |
| 2 | `--text-3`·`--danger` 값이 Mobile/Bus(접근성 AA 보정)와 나머지 6앱에서 다름. 정본(스킬)은 미보정 값 | 같은 이름, 다른 색 |
| 3 | 폰트 로딩 3갈래: full variable CDN(5앱, 약 2MB) / dynamic-subset CDN(3앱) / Noto Sans KR(PNG). 전부 CDN → 터널·오프라인 PWA에서 시스템 폰트로 흔들림. OMS는 SF Pro 우선 | 첫 로드·일관성 |
| 4 | 타이포 토큰 부재·상이: 메인은 토큰 없음(인라인 숫자), Mobile/Bus rem, Workout/Usage px, Usage만 hero 34/kpi 24 보유. 라이트 테마는 2앱만 | 히어로 숫자 위계가 앱마다 다름 |
| 5 | 메인 Aivis: tsx 인라인 hex 49건, 이모지 15건(`GlobalChatPanel`, `MemoryPage`, `NotesPage`, `FloatingCharacter`, `weatherService` 등), `holo.css` 글로우 | 정본 레포가 규칙 최다 위반 |

부수: 차트 팔레트 3갈래(Usage `--tk/--cat`, OMS `--chart-1..3`, Mobile `--cat-1..8`), 모션 값 2갈래(v1 100/150/200 vs v2 120/180/260), 스킬 문서와 코드 복사본 7개가 수동 동기화.

## 3. 통일안

### 3-1. 패키지 `@aivis/ui-tokens` (레포 `~/development/Aivis-UI-Tokens`, git-flow 동일)

| 파일 | 내용 |
|---|---|
| `tokens.json` | 단일 원천(dark/light 값, 타이포, 간격, 반경, 그림자, 모션, 차트) |
| `dist/tokens.css` | `:root`(dark) + `:root[data-theme="light"]` CSS 변수. 빌드 `node scripts/build.mjs`(의존성 0) |
| `dist/base.css` | reset, body 폰트·배경, `.tabular`, `:focus-visible`, 스크롤바, reduced-motion, 키프레임(skeleton/live-dot/overlay-in) |
| `dist/components.css` | `.ui-btn`, `.ui-card`, `.ui-badge`, `.ui-field/.ui-label`, `.ui-skeleton`, `.ui-empty`, `.ui-toast`, `.ui-sheet`(바텀시트), `.ui-tabbar`, `.ui-hero`(히어로 숫자 카드) — 메인 `index.css` 프리미티브 기준 |
| `dist/charts.css` | 차트 팔레트(3-2) |
| `dist/glass.css` | Order-Manager 전용 v2 덮어쓰기 레이어(기존 `styles.css` §1 토큰 블록 이동). 다른 앱 import 금지 |
| `fonts/pretendard/` + `fonts.css` | npm `pretendard` 패키지의 dynamic-subset woff2를 복사해 자체 호스팅(`unicode-range` 조각, 화면에 쓰인 글자만 로드). CDN 제거 |
| `tailwind.preset.js` | 메인용: 현 `tailwind.config.js`의 var() 매핑 이동 |
| `scripts/lint-tokens.mjs` | 각 앱에서 실행: 토큰 파일 외 hex, `gradient`, `box-shadow`에 색 rgba, 반경 4종 외, 이모지 코드포인트 → 0건 아니면 실패 |
| `README.md`, `CHANGELOG.md` | 정본 문서. 스킬 SKILL.md는 "정본은 패키지 README"로 개정 |

의존 방식: `"@aivis/ui-tokens": "github:JiungChoi/Aivis-UI-Tokens#v1.1.0"`(태그 고정). `file:` 의존은 docker 빌드(메인 프론트, OMS 프론트)에서 컨텍스트 밖이라 실패하므로 채택하지 않는다. 로컬 개발만 `npm link`. 번들러 없는 Develop-Manager는 `scripts/sync-tokens.sh`로 `dist/*.css`·폰트를 `public/vendor/`에 복사.

### 3-2. 컬러북 v1.1 (변경분은 굵게)

| 토큰 | Dark | Light | 용도 |
|---|---|---|---|
| `--bg-0/1/2/3` | #0A0A0C / #111113 / #17171A / #1D1D21 | #F3F3F5 / #F9F9FA / #FFFFFF / #FFFFFF | 베이스/서피스/카드/엘리베이티드 |
| `--bg-sunken` | #0E0E10 | #EEEEF1 | 인풋 내부 |
| `--border-1/2/3` | white 7% / 12% / 18% | black 8% / 14% / 24% | 헤어라인/인터랙티브/선택 |
| `--text-1/2/3` | #EDEDEF / #A0A0A8 / **#8E8E97** | #18181B / #4E4E56 / #5F5F69 | text-3: #6B6B74는 카드 위 3.4:1로 AA 미달 → Mobile 보정값 채택 |
| `--accent`, `-hover`, `-bg`, `-border`, `--on-accent` | #5E9EFF, #7DB1FF, 12%, 35%, #0B1526 | #1F58BC, #1A4CA6, 10%, 40%, #FFFFFF | 1색 원칙. Develop-Manager만 `[data-brand="dev"]`로 #56B8D8 덮어씀 |
| `--focus-ring` | **var(--accent)** | var(--accent) | 포커스 3:1 확보(accent-border 35%는 2:1) |
| `--ok` / `-bg` / `-border` | #4CC38A / 12% / 30% | #176B47 / 10% / 32% | 배지·dot·좌측 보더만 |
| `--warn` | #E3B341 / 12% / 30% | #7F5700 / 12% / 32% | |
| `--danger` | **#EE7680** / 12% / 30% | #A82B37 / 9% / 32% | 시트 위 버튼 5.05:1 |
| `--white-3/5/6`, `--overlay` | 3/5/6%, rgba(0,0,0,.6) | black 3/5/6%, rgba(0,0,0,.4) | 호버 채움·스켈레톤 |
| `--chart-seq-1..5` | #9EC5F4 #5598E7 #2A78D6 #1C5CAB #104281 | 동일 | 순차(한 색상 밝음→어두움) |
| `--chart-cat-1..4`, `--chart-neutral` | #3987E5 #D95926 #199E70 #C98500, var(--text-3) | 동일 | 범주(고정 슬롯) |
| `--chart-grid/axis` | white 6% / 14% | black 8% / 18% | |

앱 고유 의미색(Mobile `--cat-*`, Bus `--rt-*`, Workout `--g-*`, OMS `--chart-1..3`)은 각 앱 `app-tokens.css`에 남기되 **값은 코어 토큰 참조만**(신규 hex는 `--chart-cat-*`로 대체: Mobile 테라코타→cat-2, 라벤더 폐지→seq-2, Bus 마을버스 #8FB86B→cat-3).

### 3-3. 타이포 스케일 (rem, html 16px 기준. Mobile/Bus의 글자 크기 설정 호환)

| 토큰 | size/lh | weight | 숫자 | 용도 |
|---|---|---|---|---|
| `--fs-caption` | 11/16 | 500 | - | 배지 |
| `--fs-meta` | 12/16 | 500 | tabular | 테이블 헤더, 타임스탬프(text-3) |
| `--fs-body-sm` | 13/20 | 400 | - | 테이블 셀, 토스트 |
| `--fs-body` | 14/22 | 400 | - | 본문 |
| `--fs-title-sm` | 16/24 | 600 | - | 카드 타이틀 |
| `--fs-title` | 20/28 | 600 | - | 페이지 타이틀 |
| `--fs-kpi` **신규** | 24/30 | 600 | tabular | KPI 타일 숫자(Usage 고도화 값) |
| `--fs-display` | 28/34 | 600 | tabular | 섹션 대표 숫자 |
| `--fs-hero` **신규** | 34/40 | 600 | tabular | 히어로 카드 숫자 1개(화면당 1회) |

규칙: 폰트 `'Pretendard Variable', Pretendard, -apple-system, 'Apple SD Gothic Neo', system-ui, sans-serif`(OMS 순서 교정), 모노 `ui-monospace, 'SF Mono', Menlo`. 웨이트 400/500/600(700은 Develop-Manager 마스트헤드만). 헤딩 -0.01em, 본문 0. 한 화면 크기 5종 이하.

### 3-4. 간격·반경·그림자·모션

| 범주 | 토큰 | 값 |
|---|---|---|
| 간격 | `--sp-1..9` | 4, 8, 12, 16, 20, 24, 32, 40, 48 |
| 반경 | `--r-sm/md/lg/full` | 6 / 10 / 12 / 999 (v2 레이어만 10/16/22/28 덮어씀) |
| 그림자 | `--shadow-overlay`, `--shadow-modal` | 0 8px 24px rgba(0,0,0,.4) / 0 16px 48px rgba(0,0,0,.55)+inset 1px. 카드 그림자·컬러 글로우 금지 |
| 모션 | `--dur-1/2/3`, `--ease`, `--press` | 100/150/200ms, cubic-bezier(.25,.1,.25,1), scale(.98) 터치 피드백만. 등장 opacity+translateY(4~8px) |
| 레이아웃 | `--tabbar-h`, `--safe-t/b`, `--nav-w` | 60px, env(safe-area-inset-*), 240px |

### 3-5. 적용 순서(위험 낮은 앱부터)와 회귀 확인

| 순서 | 앱 | 작업 | 예상 시각 변화 | 회귀 확인 |
|---|---|---|---|---|
| 1 | Usage-Dashboard | `tokens.css` 삭제 → import, 차트 토큰 이름 변경(`--tk-*`→`--chart-seq-*`) | text-3·danger 미세 밝아짐 | 대시보드·모델별·설정 3장 diff |
| 2 | Workout-Planner | 동일, `--fs-*` px→rem(값 동일) | 동일 | 홈·기록·마네킹 3장 |
| 3 | Bus | 코어 블록 삭제, `--rt-*`만 app-tokens로 | 0(v1.1 값이 곧 Bus 값) | 기존 Playwright e2e + 다크/라이트 3장 |
| 4 | Mobile | 동일 + `ux*/qa*.css` 18개는 유지(정리는 별도 과제) | 0 | 동일 |
| 5 | Develop-Manager | `sync-tokens.sh` + `[data-brand="dev"]` accent | 0 | 대시보드 1장 |
| 6 | Aivis 메인 | `index.css` :root·프리미티브 삭제 → import, `tailwind.preset.js`, 인라인 hex 49건→var, 이모지 15건→lucide/텍스트, `holo.css` 글로우 검토 | 중(인라인 색 교정) | 7페이지 × 1장, 빌드, lint 0건 |
| 7 | English-Tutor | 글래스 v2 → v1 재작성(단일 css 교체) | **대** — 머지 전 사용자 확인 | 대화·교정·설정 3장 |
| 8 | Order-Manager | `tokens.css`+`glass.css` import, 폰트 스택 순서, 모션은 v2 값 유지 | 소(폰트) | 보드·주문·설정 3장 |
| 9 | Stock-Reporter(선택) | PNG 렌더 폰트를 패키지 woff2로 | 뉴스레터 폰트 변경 | 샘플 PNG 비교 |

스크린샷 비교: 각 앱 `scripts/shots.mjs`(Playwright, Mobile 설정 복사) — viewport 390×844·1280×800, 다크/라이트, `toHaveScreenshot(maxDiffPixelRatio 0.002)`. 변화 0 기대 앱(3·4·5)은 diff 0이 머지 조건.

## 4. 거버넌스

**새 앱 템플릿 체크리스트**(README 템플릿에 포함)
1. `@aivis/ui-tokens` 태그 의존 + `index.html`에 CDN 폰트 링크 없음(`fonts.css` import).
2. `web/src/app-tokens.css`에만 앱 고유 토큰, 값은 코어 참조.
3. `npm run lint:tokens` 0건이 빌드 전제. 4. 4상태(로딩/빈/오류/정상) 설계. 5. `data-theme` light 지원 여부 README에 명시(미지원이면 `color-scheme: dark` 고정). 6. 히어로 숫자 `--fs-hero` 화면당 1개. 7. 아이콘은 lucide 16px, 이모지는 콘텐츠 텍스트만. 8. `aivis-service.json` 동봉(관제 연동, `control-plane-plan.md`).

**토큰 변경 절차**

| 단계 | 내용 |
|---|---|
| 제안 | `Aivis-UI-Tokens` 레포 `feature/token-*` 브랜치, `tokens.json`만 수정(CSS는 빌드 산출) |
| 영향 | PR 본문에 대비 수치(AA 4.5:1) 또는 스크린샷 1장 |
| 버전 | semver: 토큰 **추가** = minor, **값 변경** = minor(+CHANGELOG에 시각 영향 표기), **이름 삭제/변경** = major. 태그 `vX.Y.Z` |
| 전파 | 각 앱은 `chore(deps): ui-tokens vX.Y.Z` PR로 개별 bump. 자율개발 루프가 bump PR을 제안하되 major는 사용자 승인 |
| 정본 | `README.md`가 정본, 스킬 SKILL.md는 요약 + 링크. 스킬과 패키지가 어긋나면 패키지가 우선 |

## 5. 리스크와 대안

| 리스크 | 대응 |
|---|---|
| git 의존이 인증 필요(푸시 권한 메모) | 레포는 public read 가능하므로 `npm ci` 영향 없음. 불가 시 `npm pack` 타르볼을 각 레포 `vendor/`에 커밋(대안) |
| 자체 호스팅 폰트 용량(dynamic subset 조각 다수) | 요청된 조각만 로드, 레포 용량만 증가. 대안: KS X 1001 범위만 선별 |
| Tutor 재작성이 사용자가 보던 모습을 바꿈 | 7순위, 머지 전 before/after 제시 후 승인 |
| 메인 인라인 스타일 교정 중 회귀 | 동작 보존·페이지 단위 브랜치 + 사용성 체크(포커스·단축키) |
| text-3 밝아짐으로 위계 약화 | 메타 텍스트는 크기 12로 유지해 위계 보존, Mobile/Bus에서 이미 검증됨 |

## 6. 검증 기준
1. UI 앱 8개(메인·Mobile·Bus·Tutor·Workout·Usage·OMS·Dev-Manager) 전부 패키지를 import하고 자체 `:root` 색 토큰 블록 0개(OMS는 `glass.css` 레이어만).
2. 모든 앱 `lint:tokens` 0건, `index.html`에 CDN 폰트 링크 0건.
3. 변화 0 기대 앱(Usage·Workout·Bus·Mobile·Dev-Manager) 스크린샷 diff ≤ 0.2%.
4. 메인: 이모지 0건, tsx hex 0건, 빌드 통과. 5. CHANGELOG v1.1.0에 text-3/danger/focus-ring/kpi/hero/chart 변경 기록, 스킬 SKILL.md가 패키지를 정본으로 가리킴.
