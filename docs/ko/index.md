---
layout: home
title: 타입 지원 WebSocket 토픽
titleTemplate: typed-topic-socket

hero:
  name: typed-topic-socket
  text: WebSocket 하나로 타입 있는 토픽
  tagline: 참조 카운팅 구독, 자동 재연결, 요청/응답. 런타임 의존성은 없습니다.
  actions:
    - theme: brand
      text: 시작하기
      link: /ko/guide
    - theme: alt
      text: 비교
      link: /ko/comparison
    - theme: alt
      text: API 레퍼런스
      link: /ko/api
    - theme: alt
      text: GitHub
      link: https://github.com/BlueHeartsWorkShop/typed-topic-socket

features:
  - title: 타입 있는 이벤트
    details: 수신·송신 이벤트를 한 번 정의하면 핸들러와 payload 타입이 검사됩니다.
  - title: 참조 카운팅 토픽
    details: 첫 구독자가 토픽에 참여하고 마지막 구독자가 나갑니다.
  - title: 끊김에 강한 연결
    details: full jitter 지수 백오프, online 복구, ping/pong heartbeat를 제공합니다.
  - title: 큐와 요청
    details: 크기가 제한된 FIFO 송신 큐, 타임아웃과 AbortSignal을 지원하는 요청/응답.
  - title: 프레임워크 어댑터
    details: React hook, Vue 3 composable, Svelte 4/5 store.
  - title: 교체 가능한 프로토콜
    details: 기본은 작은 JSON 프로토콜이며 ProtocolAdapter로 바꿀 수 있습니다.
---
