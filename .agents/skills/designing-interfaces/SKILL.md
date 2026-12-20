---
name: designing-interfaces
description: Designs pages, dashboards and charts that answer their reader at a glance, minimal and technical, with colour only for results and groups, every chart labelled. Use when designing, building or changing a page, dashboard, app screen or chart.
license: MIT
---

What a page must answer comes before how it looks; the rest keeps it quiet enough to read at a glance. Each rule is binding; the values in brackets are examples.

## Before any screen

- **Write who uses it and what it must answer.** Who reads it, on what (a phone, a link an agent sent, a desktop), and the few questions it answers at a glance. Every element answers one of them or goes. Put this in the project's own product or design doc, beside the code.
- **For a new page or a new look, show real variants, working:** two or three directions as working pages with real data at real size, not mockups or text art, switched by one floating switcher on the page, never by editing the URL, removed once one is picked.
- **Before a visible change merges, the person sees it running** on its branch (the dev server or a preview), not only a screenshot.

## Look

- **What relates sits together:** a cause beside its result, a control beside what it changes, and a label close to its value — never stretch a label and its number across a wide empty gap (use tight inline pills or a capped width instead).
- **Minimal and technical,** on the component library the project already has: neutral colours, hairlines, small type, numbers in monospace.
- **Text meets 4.5:1 contrast against every colour that can sit behind it;** where the background varies (art, sky, effects), give the text an outline in the opposite tone.
- **Colour only for what the reader must tell apart at a glance:** a result (good, bad, unsure), or a few groups (about five at most) with one hue each, the same everywhere on the page, never a result's hue, and a shape or name beside it for colour-blind readers. Never for decoration or emphasis.
- **One number format** for one quantity across the page (a signed percent change everywhere, not a ratio in one place and a percent in another).
- **Words only for names and verdicts.** What a mark means (a band, a dashed line, a colour) is said once on the page, never under each chart.
- **A detail view adds to its row and never repeats it:** what the row already shows stays out.
- **No dot, bullet or bar between two facts** (`12 tasks · 3 days`): each fact gets its own labelled place.
- **Every chart has labelled axes with units.**
- **Panels side by side start at the same top edge.**

## Behaviour

- **Hover or focus previews, a click keeps.** Leaving returns to what was kept.
- **Every change of state moves, briefly (about 150ms) and slightly;** nothing moves under `prefers-reduced-motion: reduce`.
