// The Collector, Cyberpunk TCG starting decks: the two official starter decks as they come in the box (3 Legends + 40 cards).
// Written as "count name" lines, the way the app's deck import reads them.
// Names and counts from gamertagmythras.com's comparison of the two decks (October 2026), which gives WeirdCo's deck list
// post of August 21, 2026 as its source; checked to add up to 40 cards and 3 Legends each.
export const CYBERPUNK_STARTERS = [
  {
    id: "heist", name: "The Heist (starter deck)", format: "constructed", set: "HEI",
    list: `Legends
1 V - Corporate Exile
1 Jackie Welles - Pour One Out For Me
1 Viktor Vektor - Sit Down and Relax
Main deck
2 Secondhand Bombus
2 Dexter DeShawn - One Last Chance
2 Offduty Malfini
2 T-Bug - Amateur Philosopher
2 Heywood Ripperdoc
3 Kiroshi Optics
3 Mandibular Upgrade
3 Zetatech Faceplate
2 Afterparty at Lizzie's
3 Evelyn Parker - Scheming Siren
3 Delamain Cab
2 Psycho Squad
2 MT0D12 Flathead
2 Tetratronic Rippler
2 Dying Night - V's Pistol
3 Floor It
2 Reboot Optics`,
  },
  {
    id: "power", name: "Embracing Power (starter deck)", format: "constructed", set: "EBP",
    list: `Legends
1 Goro Takemura - Hands Unclean
1 Saburo Arasaka - Stubborn Patriarch
1 Yorinobu Arasaka - Embracing Destruction
Main deck
3 Ruthless Lowlife
2 Swordwise Huscle
2 Chrome Fang
2 Minotaur
3 Mantis Blades
2 Arasaka Emergency Radioport
3 Satori - Sword of Saburo
2 Industrial Assembly
2 Over the Edge
2 Shattered Memories
3 Corpo Security
2 Emergency Atlus
2 Field Operator
2 Goro Takemura - Losing His Way
2 MaxTac AV
3 Sandevistan
3 Corporate Surveillance`,
  },
];
