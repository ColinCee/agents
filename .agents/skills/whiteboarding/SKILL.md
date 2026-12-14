---
name: whiteboarding
description: Sketches and reviews system architecture on a shared Excalidraw board. Use when whiteboarding, drawing a system design or practising a design interview on a canvas.
license: MIT
compatibility: Local boards require Node 20 or later and npm.
---

Reuse the user's board. For a local board, run `npx -y mcp-excalidraw-server@2.2.0 status`. If stopped, replace `status` with `start` and open the printed URL on the same machine.

1. Read the scene with `query` and the current focus with `selection`. For feedback, discuss the selection before drawing. In a mock interview, let the candidate lead.
2. Use the user's Library first. Pick [Users or Server](https://libraries.excalidraw.com/#anna-pastushko-architecture-diagram-components) for generic roles and [AWS icons](https://libraries.excalidraw.com/#childishgirl-aws-architecture-icons) for named services such as CloudFront. Use a labelled shape when no icon fits.
3. Drop a missing `.excalidrawlib` onto the canvas. Insert each copy from Library so repeated icons get independent IDs. Keep each icon grouped and label its role once.
4. Trace one request at a time. Align related components and draw only the arrows needed to follow the flow.
5. Recheck the scene before editing. Preserve others' work and verify the result with `screenshot`.
