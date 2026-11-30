# Viewer interaction verification

Use the [route inventory](interaction-inventory-2026-11-30.md) and [interaction plan](../interaction-plan.json) with `node server/browser/fixture.js`. The tests in [the Chromium suite](../../../server/browser/interactions.js) exercise eight cases in a running temporary v3. All eight failed against the baseline at `c6c5342`. All eight pass with the implementation.

| Width | Baseline errors, warnings, info | Implementation errors, warnings, info |
| --- | --- | --- |
| 1440 CSS px | 43, 6, 10 | 0, 1, 9 |
| 390 CSS px | 39, 2, 14 | 3, 1, 17 |
| Total | 82, 8, 24 | 3, 2, 26 |

At 390 px, the 824 px mockup is legible at 100%. At Fit width the checker estimated its fixture text at 5.9 px inside the panel and 6.7 px in a tab, below its 9 px threshold. Opening the enlarged preview at 100% keeps the text size and uses horizontal scrolling. The checker reports the right edge of the frame beyond the visible slot. The vertical progress indicator stays outside that horizontal scroller. These choices preserve the mockup's source viewport and existing pin coordinates. The frame-bottom warnings count space below the current panel viewport. Scrolling the panel outside the preview reaches that area, and the native frame scrollbar and progress indicator remain available.

The automatic suite uses a headless browser. An independent pointer walk, the newcomer's prediction of the labels before clicking, and the maintainer's merge decision are separate checks.
