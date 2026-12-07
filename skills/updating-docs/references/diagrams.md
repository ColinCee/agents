# Drawing a diagram

An SVG laid out on a grid, in layers where the parts have levels, saved beside the document and linked from it, with only the arrows the point turns on.

- Boxes in one column share both edges. A box's text and icons are centred or a fixed inset from its left, with equal space above and below and at least 12px to every edge.
- A new part means re-laying out the grid, not squeezing it into a gap.
- Before showing it, render it and measure each label against its box (`getBBox` in a browser): a few pixels do not show by eye.
