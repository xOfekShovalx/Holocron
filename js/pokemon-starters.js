// The Collector, Pokémon starting decks: official League Battle Decks as they come in the box (60 cards).
// Each list is "count set-number" lines (TCGdex set ids), the way the app's deck import reads them.
export const POKEMON_STARTERS = [
  {
    id: "lbd-greninja", name: "Mega Greninja ex (League Battle Deck)",
    // pokemon.com's product page (launch December 11, 2026) gives every card with its set code and number; checked to add up to 60
    source: "List from pokemon.com's Mega Greninja ex League Battle Deck page",
    list: `3 me04-022
2 me04-021
4 me04-020
2 me03-021
3 me03-020
2 me01-032
1 me03-062
4 me01-119
2 me01-114
2 sv09-146
2 me02-087
2 me03-076
1 sv10-176
3 me01-129
4 me03-081
3 me01-125
3 me01-131
2 sv10.5w-082
2 me04-082
1 me01-121
2 sv10.5b-079
10 mee-003`,
  },
  {
    id: "lbd-lucario", name: "Mega Lucario ex (League Battle Deck)",
    // pokemon.com's product page (launch June 19, 2026) gives the Pokémon with set numbers and the Trainers and Energy by name;
    // The Collector picked a regular printing of each of those. Checked to add up to 60
    source: "List from pokemon.com's Mega Lucario ex League Battle Deck page",
    list: `3 me01-077
4 me01-076
2 me01-073
3 me01-072
2 me01-075
2 me01-074
1 sv06.5-038
1 sv06-141
4 me01-116
4 me01-119
3 sv09-149
2 me01-114
1 sv08-187
2 sv08-177
4 me01-124
4 me01-131
2 sv06.5-061
1 sv06-163
1 me01-130
2 sv10.5b-079
12 mee-006`,
  },
];
