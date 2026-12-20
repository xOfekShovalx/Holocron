// Sorcery starting decks: the four official Beta Elemental preconstructed decks, read back with
// importSorceryDeck from sorcery-logic.js. Each has 36 spells and 16 sites, smaller than a
// Constructed deck (60 spells, 30 sites). Lists from Erik's Curiosa's article
// "Introducing the Beta Elemental Preconstructed Decks" (8 November 2023) on sorcerytcg.com.
const SOURCE = "Official Beta preconstructed deck, list from sorcerytcg.com (November 2023)";

export const SORCERY_STARTERS = [
  {
    id: "beta-air", name: "Sparkmage (Beta Air precon)", source: SOURCE,
    list: `Avatar
1 Sparkmage
Spellbook
1 Sling Pixies
2 Snow Leopard
2 Cloud Spirit
2 Dead of Night Demon
2 Spectral Stalker
2 Headless Haunt
1 Kite Archer
2 Midnight Rogue
2 Plumed Pegasus
1 Spire Lich
2 Apprentice Wizard
1 Gyre Hippogriffs
1 Skirmishers of Mu
1 Roaming Monster
1 Nimbus Jinn
1 Grandmaster Wizard
1 Highland Clansmen
3 Lightning Bolt
2 Blink
1 Teleport
2 Chain Lightning
1 Raise Dead
1 Thunderstorm
1 Lucky Charm
Atlas
3 Gothic Tower
3 Dark Tower
3 Lone Tower
2 Mountain Pass
2 Updraft Ridge
1 Observatory
1 Planar Gate
1 Cloud City`,
  },
  {
    id: "beta-earth", name: "Geomancer (Beta Earth precon)", source: SOURCE,
    list: `Avatar
1 Geomancer
Spellbook
2 Wild Boars
2 Land Surveyor
2 Scent Hounds
3 Belmotte Longbowmen
3 Cave Trolls
2 Autumn Unicorn
1 Slumbering Giantess
1 Pudge Butcher
2 House Arn Bannerman
1 Dalcean Phalanx
2 Amazon Warriors
1 Wraetannis Titan
1 King of the Realm
1 Mountain Giant
2 Overpower
1 Divine Healing
1 Border Militia
2 Bury
1 Cave-In
1 Craterize
1 Entangle Terrain
1 Siege Ballista
1 Rolling Boulder
1 Payload Trebuchet
Atlas
3 Humble Village
3 Rustic Village
3 Simple Village
2 Vantage Hills
2 Quagmire
1 Bedrock
1 Holy Ground
1 Sinkhole`,
  },
  {
    id: "beta-fire", name: "Flamecaller (Beta Fire precon)", source: SOURCE,
    list: `Avatar
1 Flamecaller
Spellbook
2 Raal Dromedary
2 Pit Vipers
1 Lava Salamander
2 Rimland Nomads
2 Sacred Scarabs
2 Wayfaring Pilgrim
1 Colicky Dragonettes
3 Ogre Goons
1 Quarrelsome Kobolds
1 Clamor of Harpies
1 Petrosian Cavalry
2 Sand Worm
1 Hillock Basilisk
1 Askelon Phoenix
1 Infernal Legion
1 Escyllion Cyclops
2 Firebolts
1 Mad Dash
1 Blaze
1 Heat Ray
2 Minor Explosion
1 Fireball
1 Incinerate
1 Cone of Flame
1 Major Explosion
1 Wildfire
Atlas
4 Arid Desert
4 Red Desert
4 Remote Desert
2 Shifting Sands
1 Vesuvius
1 Cornerstone`,
  },
  {
    id: "beta-water", name: "Waveshaper (Beta Water precon)", source: SOURCE,
    list: `Avatar
1 Waveshaper
Spellbook
1 Sedge Crabs
2 Swamp Buffalo
1 Porcupine Pufferfish
2 Tide Naiads
1 Swan Maidens
2 Polar Bears
2 Coral-Reef Kelpie
1 Brobdingnag Bullfrog
2 Deep-Sea Mermaids
1 Guile Sirens
1 Tufted Turtles
2 Sea Serpent
2 Pirate Ship
2 Anui Undine
1 Seirawan Hydra
1 Diluvian Kraken
2 Riptide
2 Drown
2 Ice Lance
1 Font of Life
1 Stormy Seas
1 Wrath of the Sea
1 Mariner's Curse
1 Flood
1 Sunken Treasure
Atlas
3 Autumn River
3 Spring River
3 Summer River
3 Undertow
2 Floodplain
1 Maelström
1 Island Leviathan`,
  },
];
