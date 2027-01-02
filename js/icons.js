// Small drawn icons, in the same line style as the gear and the tab bar. Strings of SVG for the app's templates.
const A = 'class="ic" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
const dot = (x, y) => `<circle cx="${x}" cy="${y}" r="1.6" fill="currentColor" stroke="none"/>`;
export const ICON = {
  fileIn: `<svg ${A}><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M12 18v-6"/><path d="M9.5 14.5L12 12l2.5 2.5"/></svg>`,
  paste: `<svg ${A}><rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4.5V3.5h6v1"/><path d="M9 10h6M9 14h6M9 18h3"/></svg>`,
  link: `<svg ${A}><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>`,
  more: `<svg ${A}>${dot(12, 5)}${dot(12, 12)}${dot(12, 19)}</svg>`,
  grip: `<svg ${A}>${dot(9, 6)}${dot(15, 6)}${dot(9, 12)}${dot(15, 12)}${dot(9, 18)}${dot(15, 18)}</svg>`,
  close: `<svg ${A}><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>`,
  minus: `<svg ${A}><path d="M5.5 12h13"/></svg>`,
  plus: `<svg ${A}><path d="M12 5.5v13M5.5 12h13"/></svg>`,
  down: `<svg ${A}><path d="M6.5 9.5l5.5 5.5 5.5-5.5"/></svg>`,
  // the Bling up button, the same on every game's deck page
  bling: `<button class="bling" data-act="blingOpen"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/></svg>Bling up</button>`,
};
