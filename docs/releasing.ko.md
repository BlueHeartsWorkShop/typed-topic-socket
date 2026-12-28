# 릴리스

[English](./releasing.md)

GitHub Actions에서 npm [Trusted Publishing](https://docs.npmjs.com/trusted-publishers)으로 배포합니다. 워크플로는 수명이 짧은 OIDC 토큰으로 인증하므로 npm 토큰을 저장하지 않습니다.

## 최초 1회 설정

1. Trusted publishing은 npm에 이미 존재하는 패키지에만 설정할 수 있습니다. 첫 버전은 깨끗한 체크아웃에서 직접 배포하세요.

   ```sh
   pnpm install --frozen-lockfile
   pnpm check
   npm publish --access public
   ```

2. npmjs.com의 패키지 설정에서 GitHub Actions trusted publisher를 추가합니다.
   - Organization: `BlueHeartsWorkShop`
   - Repository: `typed-topic-socket`
   - Workflow filename: `release.yml`
   - Environment: `npm`
3. GitHub 저장소에 `npm`이라는 environment를 만듭니다.
4. 문서 사이트를 위해 **Settings → Pages**의 source를 **GitHub Actions**로 설정합니다.

Provenance를 사용하려면 저장소가 공개 상태여야 합니다.

## 버전 릴리스

1. `package.json`의 `version`을 올립니다.
2. `CHANGELOG.md`와 `CHANGELOG.ko.md`의 `Unreleased` 항목을 새 버전 아래로 옮깁니다.
3. `main`에 병합하고 CI 통과를 확인합니다.
4. 다음 중 한 가지 방법으로 릴리스를 시작합니다.
   - 버전과 일치하는 태그를 push합니다.

     ```sh
     git tag v0.2.0
     git push origin v0.2.0
     ```

   - 또는 `main`에서 **Release** 워크플로를 수동 실행(`workflow_dispatch`)합니다. 태그는 워크플로가 만듭니다.

## 워크플로가 하는 일

1. 의존성을 설치하고 `pnpm check`와 `pnpm docs:build`를 실행합니다.
2. core, React, Vue, Svelte 진입점의 ESM·CommonJS export를 smoke test합니다.
3. 태그가 `v<package.json 버전>`이며 다른 커밋을 가리키지 않는지 검증합니다.
4. `npm publish --provenance --access public`을 실행합니다. 해당 버전이 이미 npm에 있으면 건너뜁니다.
5. 필요하면 git 태그를 만들고, GitHub Release가 없으면 생성합니다.

같은 커밋이라면 부분 실패 후 워크플로를 다시 실행해도 안전합니다.
