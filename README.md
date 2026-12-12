# Aivis

메인 AIVIS — .NET 9 백엔드(`src/backend`, :5050) + Vite/React 프런트(`src/frontend`, :5173), `src/docker-compose.yml` 로 실행.

## 관제("서비스" 탭)

하위 앱(Aivis-*)의 상태·버전·주소·백업·로그를 보고 켜기/끄기/재시작한다. 호스트 데몬 `Aivis-Agentd`(127.0.0.1:8150)를
백엔드가 `/api/services/**` 로 프록시한다. 설계·엔드포인트: [`documents/control-plane-plan.md`](documents/control-plane-plan.md) "D2 구현 메모".

| `src/.env` 키 | 용도 |
|---|---|
| `AGENT_TOKEN` | Aivis-Agentd `.env` 의 `AGENT_TOKEN` 과 같은 값 |
| `APP_PASSWORD` | "서비스" 탭 로그인 비밀번호. 비우면 로그인 불가 |
| `PUBLISH_ADDRESS` | (선택) 호스트 포트 노출 주소. 기본 `0.0.0.0`, **권고 `127.0.0.1`**(같은 Mac 에서만 접속) |

- 로그인은 HttpOnly 세션 쿠키(SameSite=Lax, https 일 때 Secure, 12시간, 메모리 저장 → backend 재시작 시 재로그인).
- 끄기·재시작·주소 재발급은 화면에서 2단계 확인(서비스 이름 입력) 후 `X-Confirm: <이름>` 헤더로 보낸다.
- 백엔드 네이티브 실행(`dotnet run`)은 기본 `127.0.0.1` 바인딩(`BIND_ADDRESS` 로 변경). 컨테이너는 compose 가 `BIND_ADDRESS=0.0.0.0`.

## 개발

```sh
cd src/backend/tests/AIVIS.API.Tests && dotnet test     # 관제 프록시·세션 테스트(DB 불필요)
cd src/frontend && npm run build && npm run lint:tokens  # 타입체크+빌드, 새 화면 토큰 린트
```

- 디자인 토큰은 `@aivis/ui-tokens`(git 태그 의존). dev 컨테이너는 `src/` 만 마운트하므로 패키지 CSS 를
  `npm run sync:tokens` 로 `src/frontend/src/styles/ui-tokens/` 에 복사해 import 한다(`lint:tokens` 가 드리프트 검사).
- 테스트 프로젝트는 `AIVIS.sln` 에 넣지 않는다(백엔드 Dockerfile 이 앱 csproj 4개만 복사한 뒤 sln 을 restore).
