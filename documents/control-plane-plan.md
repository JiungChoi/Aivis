# AIVIS 하위 서비스 관제 플러그인(Control Plane) 설계

작성 2026-12-12 (Fable). 지시: "메인서비스에서 하위 앱 서버를 끄고 킬 수 있게 플러그인식으로, 우리가 만든 앱들을 관제한다."
관련: `design-system-unification.md`, `06_process/git-flow.md`.

## 1. 목표 / 비범위

| 구분 | 내용 |
|---|---|
| 목표 | 메인 UI "서비스" 탭에서 하위 앱 9개의 상태·버전·주소·백업·로그를 보고 켜기/끄기/재시작한다. 새 앱은 레포 루트 매니페스트 1개로 자동 발견 |
| 비범위 | 빌드·배포, 폰 원격 제어, 승인 루프 통합, 메트릭 DB |
| 원칙 | 로컬 1인 규모. 의존성 추가 0, 데몬 1개 상한. **터널 자동 재시작 금지**(주소 변경 = 폰 홈화면 아이콘 무효) |

## 2. 현황 진단

### 2-1. 메인·매니저

| 항목 | 사실 | 근거 |
|---|---|---|
| 메인 백엔드 | .NET 9 Minimal API, **docker `aivis-backend`(:5050)**. `Routers/*Router.cs` + `Program.cs` `MapXxxRoutes()` 1줄 = 확장 지점 | `src/docker-compose.yml`, `src/backend/AIVIS.API/Program.cs` |
| 메인 프론트 | Vite+React docker(:5173). 페이지 등록 = `App.tsx PAGES` + `NavBar.tsx PageKey` | `src/frontend/src/App.tsx`, `components/layout/NavBar.tsx` |
| 메인 인증 | **로그인 없음.** `X-User-Id` 없으면 기본 사용자. 포트 0.0.0.0 바인딩 | `AIVIS.API/Constants/AppConstants.cs` |
| 토큰·프리미티브 | `index.css` :root Design Tokens v1 + `.ui-btn/.ui-card/.ui-badge/.ui-field` | `src/frontend/src/index.css` |
| Develop-Manager | :4500. README는 compose지만 **실제는 `dev-loop.sh`가 node로 호스트 네이티브 기동**(PID 2036) | `ps -p 2036`, `Aivis-Develop-Manager/scripts/dev-loop.sh` |

**관제 위치: 메인(Aivis).** ① 지시가 "메인서비스에서". ② Develop-Manager CLAUDE.md는 자신을 "개발 도구", 본체를 "출시 앱"으로 분리 — on/off는 운영 기능. ③ Develop-Manager 자체가 관제 대상. 실행은 호스트 에이전트(2-3), Develop-Manager는 후속으로 읽기 API만 소비.

### 2-2. 하위 앱 운영 방식 (12-12 `launchctl list`·`docker ps` 실측)

| 앱 | 종류/포트 | launchd 라벨(로드됨) · 컨테이너 | health 응답 | 공개 주소 | 백업 | 로그 · 버전 |
|---|---|---|---|---|---|---|
| Mobile | launchd 8120 | `com.aivis.mobile-server`, `-tunnel`(metrics 20294) | `{ok,version}`(로그인 시 +calendars,news,backup,push) | `data/public-url.txt` | `data/backups/` 03:10 KST, 7개 | `data/logs/{server,tunnel,cloudflared}.log` · 0.13.1 |
| Bus | launchd 8130 | `com.aivis.bus-server`, `-tunnel`(20295) | `{ok,version}`(+provider,live,stops,quota) | 동일 | `data/backups/` 03:10 | 동일 · 0.6.1 |
| English-Tutor | launchd 8090 | `com.aivis.tutor-server`, `-tunnel`(20291) | `{ok,busy}` | 동일 | 없음 | 동일 · 0.1.0(health에 없음) |
| Workout-Planner | launchd 8100 | `com.aivis.workout-server`, `-tunnel`(20292) | `{ok}` | 동일 | 수동 export만 | 동일 · 0.8.0 |
| Usage-Dashboard | launchd 8110 | `com.aivis.usage-server`, `-tunnel`(20293), `usage-digest`(07:00) | `{ok,scannedFiles,lastScanAt,scanning}` | 동일 | 없음 | 동일 · 0.2.1 |
| Order-Manager | docker 8080 | `aom-*` 8컨테이너 + launchd `oms-watchdog`(5분)·`db-backup`(03:30)·`keepawake`·`tailscaled`; `order-daily`(09:00) **미로드** | `/api/oms/health` → `{status,service}` | 파일 없음. `aom-tunnel`→OMS 내부 `POST /system/public-url` | `~/.aivis-backups/db/*.sql.gz` 14일 | `data/logs/{watchdog,db-backup}.log` · 0.1.0 |
| Stock-Reporter | batch | `com.stockreport.daily`(06:00) → `compose run --rm report` | 없음(`out/YYYY-MM-DD.png`로 판정) | - | - | `~/Library/Logs/stock-report.log` · 0.1.0 |
| Develop-Manager | launchd 4500 | `com.aivis.dev-loop` | `/health` → `{status,sseClients}` | `.env PUBLIC_URL` | `data/approvals.json` | `~/Library/Logs/aivis-dev-loop.log` · 0.1.0 |
| Video-Editor | cli | 없음 | - | - | - | `work/` · `avedit/__init__.py` |
| Newsletter-Images | repo | 없음(Stock이 push) | 최신 PNG 날짜 | raw.githubusercontent | - | - |

`.env` 키(값 미출력): PWA 5종 `PORT, APP_PASSWORD, OWNER_EMAIL, GMAIL_SENDER, GMAIL_APP_PASSWORD`(Bus +`METRICS_PORT`); Develop-Manager `PORT, PUBLIC_URL, DEV_LOOP_INTERVAL, APPROVAL_TOKEN, APPROVAL_TIMEOUT_SEC`; Order-Manager 24개.

공통 관례(PWA 5종 `scripts/install-launchd.sh`): `gui/$(id -u)` 도메인, `bootout`→`bootstrap`, plist 치환 설치, KeepAlive. `scripts/tunnel-run.sh`가 cloudflared quick tunnel을 띄워 `data/public-url.txt` 기록, 변경 시 Gmail 1통. **tunnel이 죽으면 새 주소** → 재시작 금지 대상.

### 2-3. 실행 주체

메인 백엔드는 컨테이너다. ① 호스트 `launchctl gui/501` 불가, ② `data/*` 접근은 마운트 필요, ③ docker.sock 마운트 = 호스트 전권 부여.

| 대안 | 장점 | 단점 | 판정 |
|---|---|---|---|
| A. 호스트 데몬 `aivis-agentd`(launchd, :8150, 토큰) + 메인은 프록시 | launchctl·docker·파일을 호스트 권한으로 접근. 메인 구조 불변. 하위 앱과 같은 launchd 관례. Develop-Manager도 재사용 | 데몬 1개·토큰 1개 추가 | **채택** |
| B. 메인을 호스트 네이티브로 전환 | 중간 계층 없음 | compose 전제 전면 수정, 관제보다 큰 리팩토링. Phase 4(Electron)에서 다시 바뀜 | 보류 |
| C. docker.sock 마운트, launchctl 포기 | 최소 구현 | launchd 앱 7종 제어 불가, 소켓 노출 | 기각 |

**권고: A. `com.aivis.agentd`(127.0.0.1:8150, Bearer 토큰). 메인 백엔드는 `host.docker.internal:8150`으로 프록시.**

## 3. 설계

### 3-1. 레지스트리 `aivis-service.json`(각 레포 루트). 발견: `~/development/Aivis-*/aivis-service.json` 글롭, 60초 캐시, `POST /v1/reload`

| 필드 | 필수 | 의미 |
|---|---|---|
| `schema: 1`, `name`(slug), `displayName`, `kind: launchd\|docker\|batch\|cli\|repo` | 예 | 식별·제어 방식 |
| `port`, `healthPath` | 아니오 | `http://127.0.0.1:{port}{healthPath}` 2xx = up. 응답 `version/ok/status` 키는 있으면 표시 |
| `labels.primary[]` | launchd | start/stop/restart 대상 |
| `labels.tunnel[]` | 아니오 | **재시작 금지.** 상태 표시 + "주소 재발급"만 |
| `labels.jobs[]` | 아니오 | 배치 라벨. `kickstart -k`로 즉시 실행 |
| `labels.stopAlso[]` | 아니오 | stop 시 함께 내리는 라벨(OMS watchdog) |
| `docker.composeFile`, `docker.healthContainer` | docker | `compose up -d / stop / restart / ps` |
| `publicUrl: {file}` 또는 `{command}` | 아니오 | file=`data/public-url.txt`; command=허용 목록 내 명령(OMS) |
| `versionSource: {file,jsonKey}` 또는 `{health}` | 아니오 | 기본 `server/package.json .version` |
| `backup: {dir, glob}` | 아니오 | 최신 파일 mtime = 마지막 백업 |
| `logs: [{name,path}]`, `openUrl`, `artifactGlob` | 아니오 | tail 허용 목록 / 열기 / 배치 마지막 실행 판정 |

9개 초안:

| name | kind | port·health | primary | tunnel / jobs / stopAlso | publicUrl | backup | logs |
|---|---|---|---|---|---|---|---|
| mobile 아이비스 모바일 | launchd | 8120 /api/health | com.aivis.mobile-server | tunnel: mobile-tunnel | file | data/backups | data/logs/server.log, tunnel.log |
| bus 내 버스 조회 | launchd | 8130 /api/health | com.aivis.bus-server | tunnel: bus-tunnel | file | data/backups | 동일 |
| tutor 영어 튜터 | launchd | 8090 /api/health | com.aivis.tutor-server | tunnel: tutor-tunnel | file | - | 동일 |
| workout 운동메이트 | launchd | 8100 /api/health | com.aivis.workout-server | tunnel: workout-tunnel | file | - | 동일 |
| usage 아이비스 사용량 | launchd | 8110 /api/health | com.aivis.usage-server | tunnel: usage-tunnel · jobs: usage-digest | file | - | 동일 |
| order-manager 주문관리 | docker | 8080 /api/oms/health | compose `docker-compose.yml`, aom-oms | jobs: db-backup, oms-watchdog · stopAlso: oms-watchdog | command `docker exec aom-oms wget -qO- localhost:4700/system/public-url` | ~/.aivis-backups/db | watchdog.log, db-backup.log |
| stock-reporter 증시 레터 | batch | - | - | jobs: com.stockreport.daily | - | - | ~/Library/Logs/stock-report.log · artifactGlob out/*.png |
| develop-manager 개발 매니저 | launchd | 4500 /health | com.aivis.dev-loop | - | - | data/approvals.json | ~/Library/Logs/aivis-dev-loop.log |
| video-editor 영상 편집 | cli | - | - | - | - | - | 표시만(상태 없음) |

Newsletter-Images는 Stock-Reporter 카드의 "최신 이미지 날짜" meta로 흡수(별도 카드 없음).

### 3-2. 호스트 에이전트 `aivis-agentd`

| 항목 | 결정 |
|---|---|
| 레포 | 신규 `~/development/Aivis-Agentd`. Node 20 내장 모듈만. 구조는 하위 앱과 동일(`server/src`, `scripts/launchd/com.aivis.agentd.plist`, `scripts/install-launchd.sh`) |
| 바인딩·인증 | `127.0.0.1:8150`(미사용 확인). `.env AGENT_TOKEN`. 메인 compose `AGENT__TOKEN`, `AGENT__BASEURL=http://host.docker.internal:8150` |
| 허용 명령 | `launchctl print/kickstart -k/bootout/bootstrap gui/$UID/<라벨>`, `docker compose -f <경로> up -d\|stop\|restart\|ps`, `docker logs --tail`, `tail -n <logs 경로>`. 라벨·경로는 매니페스트 값만, `spawn(argv[])` 전용 |
| stop 의미 | launchd `bootout`(plist 유지, start=`bootstrap`). docker `compose stop` |
| 폴링·가용성 | 10초마다 health·launchctl 캐시. `data/avail-YYYYMMDD.jsonl`에 샘플 1줄, 24h up 비율, 7일 보관 |
| 감사 | `data/logs/actions.log` 1줄/동작 |

| 메서드 | 경로 | 설명 |
|---|---|---|
| GET | `/v1/services` | `{name, displayName, kind, state: up\|down\|degraded\|unknown, pid, lastExit, version, port, publicUrl, lastBackupAt, lastRunAt, avail24h}[]` (캐시) |
| GET | `/v1/services/:name` | 상세: health 원문, 라벨별 launchctl 상태, 컨테이너별 상태 |
| POST | `/v1/services/:name/start\|stop\|restart` | primary(+stopAlso)만. 15초 내 재검사 결과 동봉 |
| POST | `/v1/services/:name/jobs/:label/run` | 배치 즉시 실행 |
| POST | `/v1/services/:name/tunnel/reissue` | 명시적 주소 재발급. `{confirm:"<name>"}` 필수 |
| GET | `/v1/services/:name/logs/:logName?lines=200` | tail, 2000줄 상한 |
| POST | `/v1/reload` | 매니페스트 재스캔 |

### 3-3. 메인 백엔드 플러그인 `Routers/ServicesRouter.cs`

- `Program.cs`에 `app.MapServicesRoutes();` 1줄. `IAgentClient`(HttpClient+토큰)로 `/api/services/**` ↔ `/v1/**` 1:1 프록시, 목록 10초 캐시.
- **인증**: 메인에 `APP_PASSWORD` 로그인 추가(PWA와 같은 `POST /api/auth/login` → HttpOnly 쿠키). 1차는 `/api/services/**`만 세션 필수. compose 포트 `127.0.0.1:5050`.
- **2단계 확인**: stop/restart/reissue는 `POST …/confirm` → 60초 1회용 `confirmToken` 동봉, 없으면 403.
- 알림(D3): `ServiceWatchService`(60초)가 down 2회 연속 또는 avail24h<95%를 `~/Documents/AIVIS/ops/alerts.jsonl`에 기록. 카톡은 본체가 PlayMCP를 못 쓰므로 Develop-Manager 20분 루프가 읽어 발송. UI 토스트는 즉시.

### 3-4. UI "서비스" 탭 (Design Tokens v1, 이모지 0, lucide 16px)

| 영역 | 내용 |
|---|---|
| 등록 | `PAGES.services`, `PageKey 'services'`, 아이콘 `server` |
| 히어로 | `ui-card`: display 28 tabular "실행 중 7 / 9" + meta "10초 전 확인" + 24h 가용성. 로딩=스켈레톤, 에이전트 미연결=EmptyState + secondary "설치 안내" |
| 카드 | 3/2/1열. 상태 dot(ok·danger·warn·text-3, live-dot은 up만) + title-sm + kind 배지 / 버전·포트·주소(복사)·마지막 백업(48h 초과 warn)·가용성 / 켜기·끄기·재시작(secondary sm), 열기·로그(ghost) |
| 상세 패널 | 우측 420px(bg-3, border-2, r12). 라벨별 상태(pid/lastExit), health 원문(mono 13), 로그 tail 200줄(5초 갱신), 터널 박스 분리 + danger "주소 재발급"(2단계 + 홈화면 아이콘 무효 경고) |
| 4상태·피드백 | 로딩/빈/오류/정상. 동작 중 배지 "재시작 중…" → 결과 토스트 |

### 3-5. 터널·백업 정책
"끄기"는 server 라벨만 bootout → 터널 유지, 외부 502지만 **주소 불변**(카드 "주소 유지됨"). 재발급만 2단계. 백업은 읽기 표시만.

## 4. 일정 (git-flow: `develop`→`feature/*`→`--no-ff` 머지, 신규 레포도 동일)

| 라운드 | 범위 | 브랜치 | 테스트 목표 |
|---|---|---|---|
| D1 | `Aivis-Agentd` 레포 + 매니페스트 9개 + 메인 compose `AGENT__*` | `feature/agentd-core`, 각 레포 `feature/aivis-service-manifest` | `/v1/services` 9개가 실측과 일치. tutor stop→start 후 health 200·`public-url.txt` 불변·메일 0. 무토큰 401, 라벨 외 400. node:test(파서·허용목록·avail) |
| D2 | `ServicesRouter` + `APP_PASSWORD` 세션 + confirmToken + 127.0.0.1 바인딩 + ServicesPage | `feature/services-api`, `feature/services-tab-ui` | 빌드 통과. 미로그인 401, 10초 캐시. 4상태 스크린샷, 토큰 외 hex 0. OMS stop 시 watchdog 동반 정지 |
| D3 | 로그 tail, 가용성 jsonl+히어로, `ServiceWatchService`+alerts.jsonl+카톡 릴레이 | `feature/services-logs-availability`, dev-mgr `feature/ops-alerts-relay` | 강제 kill 후 2분 내 alerts·토스트·카톡 각 1건(중복 0). 2000줄 상한, 7일 로테이션 |

## 5. 리스크·대안

| 리스크 | 대응 |
|---|---|
| OMS 워치독이 stop을 5분 내 되돌림 | `stopAlso: oms-watchdog`, start 시 복구 |
| `bootout` 후 plist 잔존 → 재로그인 시 자동 기동 | 의도된 기본값. 영구 비활성은 `--uninstall` 안내 |
| 에이전트 자체 다운 | KeepAlive + UI EmptyState 설치 안내. 외부 의존 0 |
| 메인이 0.0.0.0·무로그인이었음 | D2에서 세션 필수 + 127.0.0.1 바인딩 |
| `com.stockreport` 접두어 예외 | 매니페스트에 라벨 명시, 리네임 안 함 |
| 사용 한도로 중단 | 라운드 단위 머지, D1만으로 CLI 가치 성립 |

## 6. 미결 → 기본값
Develop-Manager 끄기 = 자율 루프 정지(카드에 명시) · 매니페스트 없는 레포는 카드 미표시 · 폰에서 관제는 비범위 · 가용성 저장은 jsonl.

## 7. 검증 기준
1. 카드 9개가 실측과 일치. 2. tutor 왕복 후 `public-url.txt` 불변·메일 0. 3. 미로그인 401, confirmToken 없이 403. 4. 에이전트 중단 10초 내 표시·자동 회복. 5. 토큰 외 hex 0·이모지 0·4상태 스크린샷.

## D2 구현 메모 (2026-12-12)

설계 §3-3 의 `confirmToken`(POST …/confirm → 60초 1회용 토큰)은 지시에 따라 **`X-Confirm: <name>` 헤더**로 단순화했다.
UI 가 2단계(결과 설명 → 이름 입력)를 강제하고, 백엔드는 헤더가 서비스 이름과 정확히 같을 때만 agentd 로 보낸다.

### 엔드포인트 (메인 백엔드)

| 메서드 | 경로 | 인증 | agentd | 비고 |
|---|---|---|---|---|
| POST | `/api/auth/login` `{password}` | - | - | 200 쿠키 `aivis_session` · 401 `invalid_password` · 429 `too_many_attempts`(5회/5분) · 503 `auth_not_configured` |
| POST | `/api/auth/logout` | - | - | 세션 폐기 + 쿠키 삭제 |
| GET | `/api/auth/me` | - | - | 항상 200 `{ok, authenticated, configured}` |
| GET | `/api/services` | 세션 | `GET /v1/services` | 성공 응답 10초 캐시(`X-Cache: hit`), POST 동작 후 무효화 |
| GET | `/api/services/:name` | 세션 | `GET /v1/services/:name` | 상세(health 원문·라벨·컨테이너) |
| GET | `/api/services/:name/logs/:log?lines=n` | 세션 | `GET …/logs/:log` | `lines` 1~2000 으로 절단 |
| POST | `/api/services/:name/start` | 세션 | `POST …/start` | |
| POST | `/api/services/:name/stop\|restart` | 세션 + `X-Confirm` | `POST …/stop\|restart` | 헤더 없음/불일치 403 `confirm_required` |
| POST | `/api/services/:name/tunnel/reissue` | 세션 + `X-Confirm` | `POST …/tunnel/reissue` | 본문 `{"confirm":name}` 은 백엔드가 생성 |
| POST | `/api/services/:name/jobs/:label/run` | 세션 | `POST …/jobs/:label/run` | |
| POST | `/api/services/reload` | 세션 | `POST /v1/reload` | |

- 그 외 형태는 agentd 로 보내지 않는다: 404 `not_allowed`, GET/POST 외 405, 세그먼트 `^[A-Za-z0-9._-]{1,80}$` 위반·점만 있는 세그먼트 400 `bad_param`.
- 세션 없음 401 `unauthorized`(허용목록 판정보다 먼저). agentd 응답은 상태코드·본문 그대로 패스스루.
- agentd 연결 실패 503 `{ok:false, reason:'agentd_unreachable'}` · 응답 지연 504 `agentd_timeout` · 토큰 미설정 503 `agent_token_missing`.
- 코드: `AIVIS.API/Routers/ServicesRouter.cs`(프록시 + `ServicesProxyRules`), `Routers/AuthRouter.cs`, `Auth/SessionAuth.cs`,
  `AIVIS.Infrastructure/InfraServices/Agent/AgentClient.cs`. 테스트: `src/backend/tests/AIVIS.API.Tests`(xUnit 48, 실 HTTP 호스트 + 가짜 agentd).

### env

| 변수(compose) | `src/.env` | 기본 | 의미 |
|---|---|---|---|
| `AGENT__BASEURL` | - | `http://host.docker.internal:8150` | agentd 주소 |
| `AGENT__TOKEN` | `AGENT_TOKEN` | 빈 값 → 503 | agentd Bearer 토큰 |
| `APP_PASSWORD` | `APP_PASSWORD` | 빈 값 → 로그인 503 | 관제 로그인 비밀번호 |
| `BIND_ADDRESS` | - | 네이티브 `127.0.0.1`, compose `0.0.0.0` | Kestrel 바인딩(컨테이너 안은 0.0.0.0 필수) |
| 포트 매핑 `PUBLISH_ADDRESS` | `PUBLISH_ADDRESS` | `0.0.0.0`(현행 유지) | **권고 `127.0.0.1`**. backend 5050·frontend 5173 동시 적용 |

### 프런트

- `pages/ServicesPage.tsx` + `pages/services/*`(카드·상세 패널·2단계 확인 시트·로그인·아이콘), `services/controlPlaneService.ts`.
  NavBar `services`(lucide server), CommandPalette 항목 추가. 10초 폴링(탭 숨김 시 중지, 복귀 시 즉시 갱신).
- `@aivis/ui-tokens` v1.1.1 설치. dev 컨테이너가 `src/` 만 마운트해서 패키지 경로 import 는 재빌드 전 컨테이너를 깨뜨리므로
  `npm run sync:tokens` 로 `src/styles/ui-tokens/{tokens,components}.css` 에 복사해 `main.tsx` 에서 index.css **앞**에 import
  (기존 :root·.ui-* 가 이겨 기존 화면 불변, `.ui-btn-sm` min-height 만 index.css 에서 보정). `npm run lint:tokens` = 드리프트 검사 + 새 파일 9개 린트 0건.

### 배포 절차 (오케스트레이터 승인 후)

1. `src/.env` 에 `AGENT_TOKEN`(Aivis-Agentd `.env` 와 동일)·`APP_PASSWORD` 기입. 선택: `PUBLISH_ADDRESS=127.0.0.1`.
2. `cd src && docker compose up -d --build backend frontend` (frontend 재빌드로 node_modules 에 패키지 설치).
3. 확인:
   ```sh
   curl -s -o /dev/null -w '%{http_code}\n' localhost:5050/api/services          # 401
   curl -s -c /tmp/cj -H 'content-type: application/json' \
     -d "{\"password\":\"$APP_PASSWORD\"}" localhost:5050/api/auth/login           # {"ok":true}
   curl -s -b /tmp/cj localhost:5050/api/services | python3 -m json.tool | head    # agentd 목록
   curl -s -b /tmp/cj -X POST -o /dev/null -w '%{http_code}\n' localhost:5050/api/services/tutor/stop   # 403 (X-Confirm 없음)
   ```
4. 브라우저 :5173 → "서비스" 탭 로그인 → 카드 10개 확인.

### 남은 것 (D3 이후)
가용성 jsonl 영속화·`ServiceWatchService` 알림, 기존 화면 전체 토큰 전환(`base.css`·`fonts.css` 포함), OMS stop 시 watchdog 동반 정지 실측.

## D4 구현 메모 (2026-12-12) — Aivis-Agentd v0.2.0 연결

agentd v0.2.0(D3)의 가용성 시계열·이벤트·알림 outbox 를 메인 프록시와 서비스 탭에 연결했다.
`/api/services/events` 는 서비스 이름 `events` 와 충돌하므로 서비스 횡단 API 는 별도 접두어 **`/api/ops/**`** 로 뒀다(세션 필터 공유).

### 엔드포인트 (메인 백엔드, D2 표에 추가)

| 메서드 | 경로 | 인증 | agentd | 비고 |
|---|---|---|---|---|
| GET | `/api/services/:name/avail?range=24h\|7d` | 세션 | `GET /v1/services/:name/avail?range=` | `range` 생략 시 `24h`, 그 외 값 400 `bad_range`. `range` 외 쿼리는 버림 |
| GET | `/api/ops/events?limit=&service=` | 세션 | `GET /v1/events` | `limit` 1~500 절단(0·음수·비숫자 400), `service` 세그먼트 규칙 위반 400 `bad_param` |
| GET | `/api/ops/notify/outbox` | 세션 | `GET /v1/notify/outbox` | agentd `notify_disabled`(503) 등은 패스스루 |
| POST | `/api/ops/notify/ack` `{ids:[...]}` | 세션 | `POST /v1/notify/ack` | 본문 64KB 초과 413 `body_too_large`. `ids` 1~500개·세그먼트 규칙 검증 후 `{"ids":[...]}` 로 **재직렬화**해 전달(원문 미전달), 위반 400 `bad_ids` |

- `/api/ops` 의 그 외 형태(`GET notify/ack`, `POST events` 등) 404 `not_allowed`, GET/POST 외 405 — agentd 로 가지 않는다.
- `/v1/services` 의 `reason`·`issues[]`·`avail7d` 는 기존 목록 프록시로 그대로 전달.
- 코드: `ServicesProxyRules.Resolve(…, range)`·`ResolveOps`·`ParseAckIds`. 테스트: `OpsProxyRulesTests.cs`·`OpsProxyHttpTests.cs` 추가 → xUnit **90**(기존 48).

### 프런트 (서비스 탭)

- 카드: `issues[]` 경고 배지(`backup_stale` 백업 지연 · `tunnel_url_missing` 터널 주소 없음 · `high_restarts` 재시작 잦음, 미지 코드는 원문),
  상태가 up 이 아니면 `reason` 한 줄, 24h/7d 가용성 미니 바(`--chart-grid` 트랙 · `--chart-seq-3` 채움 · 99% 미만 `--chart-cat-2`).
  백업 지연 판정은 `issues` 우선, 구 agentd 면 기존 48h 클라이언트 판정으로 폴백.
- 상세 패널 상단: 가용성 스파크라인(SVG 칸 막대, 24시간/7일 칩 토글, 약 1분마다 재조회) · 최근 이벤트 20건(전이·알림 생성·억제).
- 카드 그리드 아래 "알림 대기함": outbox 목록, 항목별 '확인'·'모두 확인' = ack(오케스트레이터 카톡 릴레이 대상에서 빠짐).
- 404/401 은 오류 대신 "백엔드 재배포 필요" 안내 한 줄로 흡수(`needsRedeploy`·`describeOpsError`) — 현재 운영 backend 가 D2 미배포라 이 상태로 보인다.
- 파일: `services/AvailBar.tsx`·`ServiceOpsSections.tsx`·`NotifyOutboxPanel.tsx` 신규, `ServiceCard`·`ServiceDetailPanel`·`ServicesPage`·`format.ts`·`services.css`·`controlPlaneService.ts` 수정.
  토큰만 사용(`npm run lint:tokens` 0건), 신규 의존성 없음.

### 남은 것
- 운영 반영은 backend 이미지 재빌드(D2+D4) 후. 그 전까지 서비스 탭은 기존 "백엔드 재배포" 안내 화면.
- 알림 ack 는 확인 단계 없이 즉시 실행(되돌릴 수 없음 — 카톡 전달 전 수동 확인 시 유실 가능). 필요 시 확인 시트 추가.
