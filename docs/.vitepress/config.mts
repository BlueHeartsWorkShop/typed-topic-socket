import { copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type DefaultTheme, type MarkdownOptions } from 'vitepress'

const base = '/typed-topic-socket/'
const site = `https://blueheartsworkshop.github.io${base}`
const repo = 'https://github.com/BlueHeartsWorkShop/typed-topic-socket'

type MarkdownIt = Parameters<NonNullable<MarkdownOptions['config']>>[0]

// Sources link to `page.md` / `page.ko.md` so they work on GitHub.
// Map both to the site routes, where Korean pages live under /ko/.
function bilingualLinks(md: MarkdownIt): void {
  md.core.ruler.after('inline', 'bilingual-links', (state) => {
    for (const block of state.tokens) {
      for (const token of block.children ?? []) {
        if (token.type !== 'link_open') continue
        const match = /^(?:\.\/|\.\.\/)?(ko\/)?([\w-]+)(\.ko)?\.md(#.*)?$/.exec(token.attrGet('href') ?? '')
        if (!match) continue
        const [, directory, page, suffix, hash = ''] = match
        const locale = directory || suffix ? '/ko' : ''
        token.attrSet('href', `${locale}/${page === 'index' ? '' : page}${hash}`)
      }
    }
  })
}

function sidebar(prefix: string, labels: string[]): DefaultTheme.SidebarItem[] {
  const [group, guide, yamlSpec, frameworks, protocol, comparison, troubleshooting, api, releasing] = labels
  return [
    {
      text: group,
      items: [
        { text: guide, link: `${prefix}/guide` },
        { text: yamlSpec, link: `${prefix}/yaml-spec` },
        { text: frameworks, link: `${prefix}/frameworks` },
        { text: protocol, link: `${prefix}/protocol` },
        { text: comparison, link: `${prefix}/comparison` },
        { text: troubleshooting, link: `${prefix}/troubleshooting` },
        { text: api, link: `${prefix}/api` },
        { text: releasing, link: `${prefix}/releasing` },
      ],
    },
  ]
}

export default defineConfig({
  title: 'typed-topic-socket',
  base,
  cleanUrls: true,
  lastUpdated: true,
  sitemap: { hostname: site },
  rewrites: { ':page.ko.md': 'ko/:page.md' },
  markdown: { config: bilingualLinks },
  // Serve the JSON Schema at its `$id` URL without keeping a second copy in docs/public.
  buildEnd({ outDir }) {
    copyFileSync(
      fileURLToPath(new URL('../../schema/topic-socket.schema.json', import.meta.url)),
      join(outDir, 'topic-socket.schema.json'),
    )
  },
  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: `${base}favicon.svg` }],
    ['meta', { property: 'og:image', content: `${site}og-image.png` }],
    ['meta', { property: 'og:image:width', content: '1200' }],
    ['meta', { property: 'og:image:height', content: '630' }],
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
    ['meta', { name: 'twitter:image', content: `${site}og-image.png` }],
  ],

  transformHead({ pageData, title, description }) {
    if (pageData.isNotFound) return []
    const korean = pageData.relativePath.startsWith('ko/')
    const route = pageData.relativePath
      .replace(/^ko\//, '')
      .replace(/(^|\/)index\.md$/, '$1')
      .replace(/\.md$/, '')
    const english = `${site}${route}`
    const translated = `${site}ko/${route}`
    const url = korean ? translated : english
    return [
      ['link', { rel: 'canonical', href: url }],
      ['link', { rel: 'alternate', hreflang: 'en', href: english }],
      ['link', { rel: 'alternate', hreflang: 'ko', href: translated }],
      ['link', { rel: 'alternate', hreflang: 'x-default', href: english }],
      ['meta', { property: 'og:type', content: 'website' }],
      ['meta', { property: 'og:title', content: title }],
      ['meta', { property: 'og:description', content: description }],
      ['meta', { property: 'og:url', content: url }],
      ['meta', { property: 'og:locale', content: korean ? 'ko_KR' : 'en_US' }],
    ]
  },

  locales: {
    root: {
      label: 'English',
      lang: 'en-US',
      description: 'Ref-counted, typed WebSocket topic client for TypeScript, React, Vue 3, and Svelte.',
      themeConfig: {
        nav: [
          { text: 'Guide', link: '/guide' },
          { text: 'Comparison', link: '/comparison' },
          { text: 'API', link: '/api' },
          { text: 'Changelog', link: `${repo}/blob/main/CHANGELOG.md` },
        ],
        sidebar: sidebar('', ['Documentation', 'Guide', 'YAML Spec', 'Frameworks', 'Protocol', 'Comparison', 'Troubleshooting', 'API reference', 'Releasing']),
        editLink: { pattern: `${repo}/edit/main/docs/:path`, text: 'Edit this page on GitHub' },
      },
    },
    ko: {
      label: '한국어',
      lang: 'ko-KR',
      link: '/ko/',
      description: 'TypeScript, React, Vue 3, Svelte를 위한 참조 카운팅 타입 WebSocket 토픽 클라이언트.',
      themeConfig: {
        nav: [
          { text: '가이드', link: '/ko/guide' },
          { text: '비교', link: '/ko/comparison' },
          { text: 'API', link: '/ko/api' },
          { text: '변경 이력', link: `${repo}/blob/main/CHANGELOG.ko.md` },
        ],
        sidebar: sidebar('/ko', ['문서', '가이드', 'YAML 스펙', '프레임워크', '프로토콜', '비교', '문제 해결', 'API 레퍼런스', '릴리스']),
        editLink: { pattern: `${repo}/edit/main/docs/:path`, text: 'GitHub에서 이 페이지 수정하기' },
        outline: { label: '이 페이지' },
        docFooter: { prev: '이전', next: '다음' },
        lastUpdated: { text: '마지막 수정' },
        darkModeSwitchLabel: '테마',
        lightModeSwitchTitle: '라이트 모드로 전환',
        darkModeSwitchTitle: '다크 모드로 전환',
        sidebarMenuLabel: '메뉴',
        returnToTopLabel: '맨 위로',
        langMenuLabel: '언어 변경',
      },
    },
  },

  themeConfig: {
    socialLinks: [{ icon: 'github', link: repo }],
    footer: { message: 'Released under the MIT License.' },
    search: {
      provider: 'local',
      options: {
        locales: {
          ko: {
            translations: {
              button: { buttonText: '검색', buttonAriaLabel: '검색' },
              modal: {
                displayDetails: '상세 목록 보기',
                resetButtonTitle: '검색어 지우기',
                backButtonTitle: '검색 닫기',
                noResultsText: '검색 결과가 없습니다',
                footer: { selectText: '선택', navigateText: '이동', closeText: '닫기' },
              },
            },
          },
        },
      },
    },
  },
})
