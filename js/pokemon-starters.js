// The Collector, Pokémon starting decks: official League Battle Decks as they come in the box (60 cards).
// Each list is "count set-number" lines (TCGdex set ids), the way the app's deck import reads them.
export const POKEMON_STARTERS = [
  {
    id: "lbd-greninja", name: "Mega Greninja ex (League Battle Deck)", format: "standard",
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
    id: "lbd-lucario", name: "Mega Lucario ex (League Battle Deck)", format: "standard",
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
  // two Expanded tournament lists, read on January 2, 2027
  {
    id: "mew", name: "Fusion Mew VMAX (Expanded)", format: "expanded",
    source: "PaulTcg's 1st-place list, Hydra TCG, August 30, 2026, from pokemondecklists.com",
    list: `4 Genesect V FST 185
3 Mew V FST 113
3 Mew VMAX FST 114
1 Lillie's Clefairy ex JTG 56
1 Meloetta FST 124
1 Eiscue BRS 44
4 Iono PAL 185
3 Arven OBF 186
3 Elesa's Sparkle FST 233
2 Guzma BUS 115
2 Acerola BUS 112
4 Battle VIP Pass FST 225
4 Cram-o-matic FST 229
4 Power Tablet FST 236
2 VS Seeker PHF 109
2 Hisuian Heavy Ball ASR 146
2 Night Stretcher ASC 196
1 Switch Cart ASR 154
1 Secret Box TWM 163
2 Forest Seal Stone SIT 156
2 Sky Field ROS 89
1 Path to the Peak CRE 148
4 Fusion Strike Energy FST 244
4 Double Colorless Energy SUM 136`,
  },
  {
    id: "regidrago", name: "Regidrago VSTAR (Expanded)", format: "expanded",
    source: "Mikoshu2108's 1st-place list, Wild Area #10, August 22, 2026, from pokemondecklists.com",
    list: `4 Regidrago V SIT 135
3 Regidrago VSTAR SIT 136
1 Dialga-GX UPR 100
1 Hisuian Goodra VSTAR LOR 136
1 Kyurem SFA 47
1 Salamence ex JTG 114
1 Noivern ex PAL 153
1 Dragapult ex TWM 130
1 Budew ASC 16
1 Tapu Lele-GX GRI 60
1 Squawkabilly ex PAL 169
1 Latias ex SSP 76
1 Dedenne-GX UNB 57
1 Wobbuffet PHF 36
1 Marshadow UNB 81
2 Guzma BUS 115
2 Professor's Research JTG 155
1 Lillie's Determination MEG 119
1 Crispin SCR 133
1 Carmine TWM 145
1 Marnie SSH 169
1 Raihan EVS 152
1 Iono PAL 185
3 Mysterious Treasure FLI 113
3 VS Seeker PHF 109
3 Battle VIP Pass FST 225
3 Quick Ball FST 237
1 Hisuian Heavy Ball ASR 146
1 Prime Catcher TEF 157
1 Super Rod PAL 188
1 Battle Compressor PHF 92
2 Muscle Band XY 121
1 Parallel City BKT 145
1 Silent Lab PRC 140
4 Double Dragon Energy ROS 97
4 Grass Energy MEE 1
2 Fire Energy MEE 2`,
  },
];
