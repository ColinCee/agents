# Drawing a diagram

Use Excalidraw for a shared board. For docs, prefer a hand-drawn SVG over Mermaid. Save it beside the document and link it.

## Shared board

1. Reuse the shared board. For local practice, run `npx -y mcp-excalidraw-server@2.2.0 status`. If stopped, use `start` and open the printed URL on the same machine.
2. Check `query` and `selection` before editing. Use the user's library first. Match the component, such as [Users or Server](https://libraries.excalidraw.com/#anna-pastushko-architecture-diagram-components) for generic roles and [CloudFront](https://libraries.excalidraw.com/#childishgirl-aws-architecture-icons) for a named AWS service.
3. If Library is empty, drop the matching `.excalidrawlib` file onto the board. Insert each copy from Library. Reimporting raw elements can overwrite the first copy.
4. Keep each icon grouped and label its role once. Use a labelled shape when no icon fits.
5. Preserve others' edits. Check the result with `screenshot`.

## Layout

Show only the arrows that explain the flow. Align related parts on a grid.

- Boxes in one column share both edges. A box's text and icons are centred or a fixed inset from its left, with equal space above and below and at least 12px to every edge.
- A new part means re-laying out the grid, not squeezing it into a gap.
- For SVG, render it and measure each label against its box (`getBBox` in a browser). Small overflows are easy to miss.
