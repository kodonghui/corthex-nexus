# Viewer interaction change

The maintainer chose the panel, gestures, text behavior and route layout on 2026-11-30 after trying the previous release. The [original interaction inventory](../12-qa/runs/interaction-inventory-2026-11-30.md) and [browser cases](../../server/browser/interactions.js) track what must still work.

| Stage | Difference from the previous design |
| --- | --- |
| 01 Domain | The same owner and agent concepts, inputs and outcomes apply. |
| 02 Requirements | Diagram zoom and fit remain available (REQ-081). Picture pins keep the existing drawing and note semantics (REQ-084). |
| 03 Flows | Diagram reading and confirmation keep their entry and outcome (FL-002, FL-006). Existing thread actions remain available (FL-003). |
| 04 Specification | The viewer uses the zoom and fit contract (SPEC-053). The plain wheel moves the canvas, a drag over background pans, and Meta with wheel has the same effect as Ctrl. Preview controls still use the isolated mockup (SPEC-009). |
| 05 Data | The diagram, positions and pin tables retain their contracts. The canvas maps display coordinates back to the original drawing when saving a pin or moving an element. |
| 06 API | Existing operations and the mockup sandbox policy are retained. Browser previews request presentation helpers in the sandboxed response. |
| 07 Sitemap | The standalone picture has an enlarged preview variant. Conversation and comparison deep links are retained (SCR-145, SCR-146). The project address names the open stage panel (SCR-144). Browser Back revisits the previous stage panel or closes the first panel opened from the project. |
| 08 Screens | The live right panel pushes content on desktop and opens a modal on narrow windows. The header closes from anywhere in the panel. From 1024 CSS px the panel can narrow below half width to leave 400 CSS px for the project. Below 1024 CSS px use a modal with a dismissible backdrop. The thread route shows the selected discussion in the first viewport of the shared picture layout. |
| 09 Mockup | The device layout keeps its own width. Fit and 100% controls, a visible scroll position and an enlarged preview are available in the implemented, interactive mockup. |
| 10 Work | One PR keeps the regression baseline and the implementation in separate commits so the changes can be reviewed together. |
| 11 Implementation | Both viewers share wheel zoom and canvas drag. The comparison renders the same read-only picture beside its change list. |
| 12 Validation | CI uses real browser input. The [scene plan](../12-qa/interaction-plan.json) covers route and opened-state checks at 1440, 1024 and 390 CSS px. An independent tester performs the pre-merge walk. |
| 13 Presentation | No presentation deliverable was requested. |
