---
version: 1.0
name: Rail-Tracker Design System
source: Adapted from VoltAgent/awesome-design-md (design-md/apple/DESIGN.md)
description: >
  Gallery-grade minimalist rail completion tracker built on Apple's quiet surface hierarchy.
  High-contrast light parchment (#f5f5f7) and pure white (#ffffff) canvases alternate with a single
  deep obsidian (#000000) summary tile so railway route colors, official transit logos, and Leaflet
  track geometries take center stage. Interactive chrome stays strictly Action Blue (#0066cc / #0071e3)
  on light surfaces and Sky Blue (#2997ff) on dark surfaces, with zero decorative chrome gradients.

colors:
  primary: "#0066cc"
  primary-focus: "#0071e3"
  primary-on-dark: "#2997ff"
  ink: "#1d1d1f"
  body: "#1d1d1f"
  body-on-dark: "#ffffff"
  ink-muted-80: "#333333"
  ink-muted-56: "#6e6e73"
  ink-muted-48: "#86868b"
  divider-soft: "#f0f0f0"
  hairline: "#d2d2d7"
  canvas: "#ffffff"
  canvas-parchment: "#f5f5f7"
  surface-pearl: "#fafafc"
  surface-black: "#000000"
  surface-tile-dark: "#1d1d1f"
  on-primary: "#ffffff"

rail-palette:
  seoul-line-1: "#0052A4"      # 서울교통공사·수도권 1호선 공식 남색
  ktx: "#204080"               # 한국어 위키백과 틀:한국 철도 노선색(KR|K) KTX 공식 색상 (코레일 CI KTX 차량 추출색)
  srt: "#5A2149"               # SR 공식 BI 전용색상 (R90 G33 B73)
  itx-saemaeul-maeum: "#C30E2F" # ITX-새마을·ITX-마음 공식 빨간색 (코레일 공식 로고 #C30E2E / 틀:한국 철도 노선색 #C30E2F)
  itx-cheongchun: "#1CAE4C"    # ITX-청춘 공식 초록색 (코레일 공식 로고 #1BAE4C / 틀:한국 철도 노선색 #1CAE4C)
  saemaeul: "#5288F5"          # 새마을호 공식 청색 (코레일 공식 로고 #5F81C1 / 틀:한국 철도 노선색 #5288F5)
  mugunghwa: "#E06040"         # 무궁화호 공식 다홍색 (코레일 공식 로고 #E0603F / 틀:한국 철도 노선색 #E06040)

typography:
  hero-display:
    fontSize: "56px (sm: 68px)"
    fontWeight: 600
    lineHeight: 1.07
    letterSpacing: "-0.03em"
  display-lg:
    fontSize: "36px (sm: 48px)"
    fontWeight: 600
    lineHeight: 1.12
    letterSpacing: "-0.028em"
  section-heading:
    fontSize: "22px"
    fontWeight: 600
    lineHeight: 1.24
    letterSpacing: "-0.02em"
  body-strong:
    fontSize: "17px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.015em"
  body:
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.47
    letterSpacing: "-0.012em"
  caption:
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.43
  fine-print:
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.35

rounded:
  sm: 8px
  md: 12px
  lg: 18px
  xl: 22px
  pill: 9999px

rules:
  do:
    - Keep Action Blue (#0066cc / #0071e3) as the sole UI chrome accent on light surfaces, and #2997ff on dark surfaces.
    - Let official railway colors and transit logos carry visual variety against calm #ffffff and #f5f5f7 surfaces.
    - Use pill-shaped search inputs (44px height, 1px hairline border, subtle focus ring) and pill CTAs.
    - Use tabular-nums for every percentage, station count, and distance metric.
    - Use tactile scale(0.97-0.98) press feedback on buttons and interactive category cards.
    - Respect Apple's weight ladder (400 body, 600 display/strong, 700 hero numerals).
  dont:
    - Do not use rainbow/multi-stop gradient text on headlines or percentages.
    - Do not add heavy drop-shadows to cards or buttons; rely on crisp surface contrast and 1px hairlines.
    - Do not clutter cards with redundant borders or nested card layers.
---
