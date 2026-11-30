# Item 240: selected screen combination

[한국어](README.ko.md)

On 2026-11-28 the maintainer selected a combination of morning report, to-do, picture pins and timeline at the stage 09 checkpoint (item 240). The selected direction combines J's morning report, A's inbox, C's numbered pins, J's changed-place tour and I's 13-stage timeline. The original comparison is in the project's private records. The files below preserve the supplied candidate screens; they are references to the selected direction.

- [J: morning report](references/v3/j-digest/01-home.html), [confirmation](references/v3/j-digest/02-confirm.html), [changed places](references/v3/j-digest/03-picture.html)
- [A: inbox](references/v2/a-inbox/01-home.html)
- [C: picture and pins](references/v2/c-canvas/01-home.html)
- [I: timeline](references/v3/i-timeline/01-home.html)

[The combined mockup](nexus-combination.html) shows those parts, a confirmation preview and second question, and responsive layout. Its undo control simulates a ten-second wait without sending a decision. The original candidates include other behaviors; they do not supersede the approved stage sources. The earlier full state mockup remains at `design/mockup/legacy-states.html`; this combination has not been checked across every screen state.

The combined mockup's normal home was rendered locally at 1440 and 360 pixels. The CORTHEX page checker reported no errors, warnings or informational findings at either width; the token check found no off-token colours. Those results do not cover the other views and states.

## Project sidebar and picture review

The approved picture review keeps the project list in the sidebar, with the 13 stages in the project grid. The panel and separate tab use the same viewer. Pinning uses a location and a note. Confirmation asks once more, and cancellation is a single action with no deadline.

## Interaction acceptance

Use the implemented viewer as a clickable preview. Exercise the half-width panel and phone modal, pointer wheel and drag, preview scale and scroll position, and the conversation and comparison routes. The automated plan lives in [the interaction plan](../12-qa/interaction-plan.json). A different tester tries the interaction before a screen-change pull request merges.
