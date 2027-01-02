// The Collector, One Piece starting decks: official starter decks as they come in the box (leader + 50 cards).
// Each list is written as "count x card number" lines, the way the app's deck import reads them.
export const ONEPIECE_STARTERS = [
  {
    id: "st30", name: "Luffy & Ace (ST-30 starter deck)", format: "standard",
    // Card numbers and counts from cardgamebase.com's ST-30 list (English release June 2026), checked to add up to 50
    source: "List from cardgamebase.com's ST-30 page",
    list: `1xST30-001
2xST30-002
4xST30-003
2xST30-004
4xST30-005
4xST30-006
2xST30-007
4xST30-008
4xST30-009
4xST30-010
2xST30-011
2xST30-012
4xST30-013
2xST30-014
4xST30-015
2xST30-016
4xST30-017`,
  },
  // a second official starter deck and two tournament lists for Extra Regulation, read on January 2, 2027
  {
    id: "st38", name: "Crocodile (ST-38 starter deck)", format: "standard",
    source: "List from bountytcg.app's ST-38 page",
    list: `1xST38-001
4xST38-002
2xST38-003
4xST38-004
2xST38-005
4xST38-006
4xST38-007
2xST38-008
2xST38-009
4xST38-010
2xST38-011
4xST38-012
4xST38-013
4xST38-014
2xST38-015
2xST38-016
4xST38-017`,
  },
  {
    id: "enel", name: "Purple Enel (Extra Regulation)", format: "extra",
    source: "1st-place list, Flagship Battle, October 6, 2026, from gumgum.gg",
    list: `1xOP15-058
4xOP15-118
3xST10-010
1xOP12-063
4xOP15-061
4xOP12-071
4xOP15-066
4xOP15-067
1xOP13-076
1xOP15-060
4xOP15-078
4xOP15-075
4xOP15-077
4xOP15-076
4xOP15-074
2xOP05-077
2xOP09-077`,
  },
  {
    id: "rocks", name: "Blue Rocks (Extra Regulation)", format: "extra",
    source: "mblawluffy's 1st-place list, ChinoizeCup #135, November 11, 2026, from onepiecedecklists.com",
    list: `1xOP17-039
3xOP08-051
2xOP17-050
4xOP17-045
3xOP17-052
4xOP17-054
1xEB05-028
2xOP17-044
4xOP17-046
3xOP17-042
4xOP17-049
4xOP17-040
4xOP17-048
4xOP17-118
4xOP17-056
4xOP17-055`,
  },
];
