# Browser tests (Playwright)

Vitest (`tests/`) covers logic in happy-dom, which has no WebGL, no real pointer events and no Workers. This suite
covers what needs a real browser: that graphs are actually drawn, where, and how the renderer reacts to the mouse.

```sh
npm run build        # the specs load the built dist/index.umd.js
npm run test:e2e     # all projects (Chromium)
npx playwright test e2e/renderer/pointer.e2e.ts --project=umd   # one file
npx playwright test --ui                                        # debug interactively
```

CI runs this as the `e2e` job in `.github/workflows/test.yml`. Failed runs upload screenshots and traces as the
`playwright-results` artifact (`npx playwright show-trace <trace.zip>`).

## Layout

| Path                            | What it covers                                                                            |
| ------------------------------- | ----------------------------------------------------------------------------------------- |
| `umd.e2e.ts`                    | the built bundle via a classic `<script>` tag: `window.trellis` API surface, first render |
| `native.e2e.ts`, `react.e2e.ts` | the `examples/` apps start and draw                                                       |
| `renderer/render.e2e.ts`        | nodes, edges, widths, strokes, arrows, labels, update/add/remove, culling                 |
| `renderer/pointer.e2e.ts`       | node / edge / viewport enter, leave, click, double click, drag, hit areas                 |
| `renderer/viewport.e2e.ts`      | `x` / `y` / `zoom` options, `animateViewport`, wheel zoom (direction, anchor, min/max)    |
| `renderer/bindings.e2e.ts`      | native Zoom, Selection and Download controls in an app-like page                          |
| `renderer/layout.e2e.ts`        | the force layout running in a real Web Worker                                             |
| `renderer/lifecycle.e2e.ts`     | constructor validation, canvas sizing, `delete()`, WebGL context release, image export    |
| `fixtures/harness.html`         | test page for `renderer/*`: one renderer, every callback recorded in `window.events`      |
| `fixtures/bindings.html`        | renderer wired to the native controls the way a consumer would                            |
| `harness.ts`                    | typed helpers: `mount`, `update`, `events`, `waitForEvent`, `colorStats`, `toScreen`, …   |

## Writing a renderer test

```ts
const { canvas, finish } = await openHarness(page)          // also collects page errors
await mount(page, { nodes: [...], edges: [...], options: { zoom: 2 } })
await expectStats(page, canvas, hex('#ff0000'), (s) => s.count > 0, 'node drawn')
await page.mouse.click(...(await pagePoint(canvas, x, y)))  // canvas CSS px
await waitForEvent(page, 'onNodeClick', 'a')
await finish()                                              // fails on any pageerror / console.error
```

- **Coordinates.** `toScreen(graphPoint, view)` converts graph coordinates to canvas CSS pixels. `options.x/y` is the
  graph point at the canvas centre, and sizes scale by `zoom`. This was measured against the real renderer, so
  don't change it without re-measuring.
- **Pixels.** WebGL canvases have no preserved drawing buffer, so `colorStats` decodes a real screenshot. It returns
  the count, centroid and bounding box of pixels near a colour, optionally within a `region`. Use saturated, distinct
  colours, and give nodes a 1px stroke (see #166).
- **The renderer is controlled.** Gestures only emit events; the app moves nodes and the view. Pass `behaviour` to
  `mount` (`followNodeDrag`, `followViewport`) to make the harness act like a typical app, and `handlers: [...]` to
  wire only some callbacks.
- **No sleeps for rendering.** Poll with `expectStats` / `waitForEvent`. A fixed wait is only acceptable when the
  test is _about_ time, e.g. the 500ms double-click window.
- **Workers are capped at 2.** Each test drives a software-rendered WebGL canvas, and more concurrent pages starve
  each other.

## Known bugs

Bugs found by this suite are pinned with `test.fail(true, '<issue url>: …')`. Each pin fails today and will start
"unexpectedly passing" when the bug is fixed; when that happens, delete the `test.fail` line.

| Issue                                                                                                   | Pinned in          |
| ------------------------------------------------------------------------------------------------------- | ------------------ |
| #166 nodes without `style.stroke` are treated as radius 0 (label overlap, hidden arrows, early culling) | `render.e2e.ts`    |
| #167 an edge arrow added via `update()` is never positioned                                             | `render.e2e.ts`    |
| #168 `Image.Renderer` / `Renderer.image()` returns an empty Blob                                        | `lifecycle.e2e.ts` |
