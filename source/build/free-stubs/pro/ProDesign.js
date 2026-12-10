// FREE edition: the Pro plugin's design tools (second toolbar row, fonts, copy style, charts, equations, symbols, vertical ruler,
// cover image position, table styles) are not part of the free plugin. Nothing is shown in their place.
export const PRO_DESIGN = false;
export const FONTS = [];
export function useProDesign() { return { enabled: false }; }
export function CoverPosition() { return null; }
export function TableStyle() { return null; }
