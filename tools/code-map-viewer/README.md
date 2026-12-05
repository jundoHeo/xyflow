# 코드 흐름 맵

코드 계층과 상속 구조를 React Flow로 탐색하는 로컬 뷰어입니다. 확대하면 타입·함수·내부 로직이 나타납니다. 검색, 움직이는 흐름선, 코드 근거와 화면 밖 연결 탐색을 지원합니다.

Node.js 22.12 이상과 저장소 루트 `package.json`에 명시된 pnpm 버전을 사용합니다. 포크를 체크아웃한 뒤 저장소 루트에서 실행합니다.

```sh
pnpm --filter @xyflow/react... install --frozen-lockfile --ignore-scripts
pnpm --filter @xyflow/system build
pnpm --filter @xyflow/react build
npm --prefix tools/code-map-viewer ci
npm --prefix tools/code-map-viewer run dev
```

터미널에 표시된 로컬 주소를 열면 가상의 C++ 예제가 나타납니다. 다른 프로젝트는 **맵 파일 열기**에서 `schemaVersion: 1`의 맵 JSON을 선택합니다. [예제 맵](example/map.json)에 노드, 소속, 관계와 파일·줄 근거의 형식이 들어 있습니다. 분석은 별도로 수행합니다.

아래 명령은 외부 연결 없이 브라우저에서 열 수 있는 `tools/code-map-viewer/dist/code-flow-map.html`을 생성합니다. 이 HTML에는 예제와 의존성 고지가 포함되고, 다른 맵은 실행 중 파일을 선택해 엽니다.

```sh
npm --prefix tools/code-map-viewer run build
```

뷰어는 이 저장소에서 빌드한 `@xyflow/react`를 상대 경로로 사용합니다. npm 잠금 파일은 뷰어의 런타임 의존성과 고지 수집에 사용됩니다.
