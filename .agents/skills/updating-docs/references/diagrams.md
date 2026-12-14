# Drawing a diagram

Use Excalidraw for a shared board. For docs, prefer a hand-drawn SVG over Mermaid. Save it beside the document and link it.

## Shared board

1. Run `npx -y mcp-excalidraw-server@2.2.0 status`. Reuse the shared board. If stopped, replace `status` with `start` and share the URL it prints.
2. Check `query` and `selection`. Use the user's library first. Match icons to what the diagram says, such as [Users or Server](https://libraries.excalidraw.com/#anna-pastushko-architecture-diagram-components) for generic roles and [CloudFront](https://libraries.excalidraw.com/#childishgirl-aws-architecture-icons) for a named AWS service.
3. Insert the whole item from Library or merge its `.excalidrawlib` elements with `import`. Keep the icon grouped and label its role once. Use a labelled shape when no icon fits.
4. Preserve others' edits. Check the result with `screenshot`.

## Layout

Show only the arrows that explain the flow. Align related parts on a grid.

- Boxes in one column share both edges. A box's text and icons are centred or a fixed inset from its left, with equal space above and below and at least 12px to every edge.
- A new part means re-laying out the grid, not squeezing it into a gap.
- For SVG, render it and measure each label against its box (`getBBox` in a browser). Small overflows are easy to miss.
