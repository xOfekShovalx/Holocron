// Small drawn icons, in the same line style as the gear and the tab bar. Strings of SVG for the app's templates.
const A = 'class="ic" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
const dot = (x, y) => `<circle cx="${x}" cy="${y}" r="1.6" fill="currentColor" stroke="none"/>`;
export const ICON = {
  more: `<svg ${A}>${dot(12, 5)}${dot(12, 12)}${dot(12, 19)}</svg>`,
  grip: `<svg ${A}>${dot(9, 6)}${dot(15, 6)}${dot(9, 12)}${dot(15, 12)}${dot(9, 18)}${dot(15, 18)}</svg>`,
  close: `<svg ${A}><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>`,
  minus: `<svg ${A}><path d="M5.5 12h13"/></svg>`,
  plus: `<svg ${A}><path d="M12 5.5v13M5.5 12h13"/></svg>`,
  down: `<svg ${A}><path d="M6.5 9.5l5.5 5.5 5.5-5.5"/></svg>`,
};
