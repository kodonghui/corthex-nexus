# Interaction inventory before the redesign

Baseline source is c6c5342. The regression run records what the browser actually does.

| Entry | Existing controls and behavior to preserve |
| --- | --- |
| Home and full to-do (`/`, `/?view=todo`) | Read morning report or full to-do. Follow a project, stage or thread. Switch project and theme. |
| Projects (`/p`) | Open a project, manage credentials, preview and remove a project. |
| Project (`/p/{project}`) | Select a stage to open its viewer. Open the same stage address in another tab with a modified or middle click. Pick another diagram, close the panel, or return through the project breadcrumb. |
| Picture (`?view=picture[&d=…]`) | Select a variant, use zoom buttons, choose a pin position and write a note, find existing pins or history, confirm or cancel where available. Open related conversation or change details. The panel shares these controls. |
| Stage workbench (`[?d=…]`) | Switch diagrams, select and inspect elements, zoom with Ctrl/Meta+wheel and buttons, move editable elements, undo or redo, open threads, respond to proposals and inspect changes. Domain workshop links retain their destination. |
| Thread (`?d=…&thread=…`) | Open the workbench with the addressed thread. Read and reply, close or reopen as allowed. The diagram still supports Ctrl/Meta+wheel and selection. |
| Changes (`/changes[?d=…]`) | Read pending edits, the confirmed version and changed elements. Cancel eligible edits, confirm or cancel eligible drawings, return to the drawing. |
| Mockup within picture or workbench | Scroll and use the sandboxed document. The picture view adds pin placement and locating pins. A frame that navigates away is reopened once, then offers a retry. |
| Unknown, empty or failed states | Keep explanations, retry links and recovery paths. |
