// Sorcery starting decks: the four official Beta Elemental and four Gothic preconstructed decks, read back with
// importSorceryDeck from sorcery-logic.js. Each has 36 spells and 16 sites, smaller than a
// Constructed deck (60 spells, 30 sites). Lists from Erik's Curiosa's article
// "Introducing the Beta Elemental Preconstructed Decks" (8 November 2023) on sorcerytcg.com.
const SOURCE = "Official Beta preconstructed deck, list from sorcerytcg.com (November 2023)";
// The four Gothic "Prophets of Doom" precons (dual-element, also 36 spells and 16 sites, per Erik's Curiosa's article
// "Prophets of Doom: Meet the Necromancer", 1 October 2025). Lists from the decks that the "Sorcery TCG Official"
// account posted in sorcerytcg.com's deck library, read December 2026. Each box also has a few Collection cards
// (Ghouls, Shoggoths, Hellhounds, Townsfolk and the like) that sit outside the deck; they aren't in these lists.
const GOTHIC = "Official Gothic preconstructed deck, list from sorcerytcg.com (December 2026)";

export const SORCERY_STARTERS = [
  {
    id: "beta-air", name: "Sparkmage (Beta Air precon)", format: "precon", source: SOURCE,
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
    id: "beta-earth", name: "Geomancer (Beta Earth precon)", format: "precon", source: SOURCE,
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
    id: "beta-fire", name: "Flamecaller (Beta Fire precon)", format: "precon", source: SOURCE,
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
    id: "beta-water", name: "Waveshaper (Beta Water precon)", format: "precon", source: SOURCE,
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
  {
    id: "gothic-necromancer", name: "Necromancer (Gothic precon)", format: "precon", source: GOTHIC,
    list: `Avatar
1 Necromancer
Spellbook
1 Bone Jumble
2 Fowl Bones
1 Bitter Departed
2 Ignited
2 Novice Necromancer
1 Noxious Corpse
1 Khamaseen Mummy
1 Order of the Pale Worm
3 Screamer
2 Snallygaster
1 Stygian Archers
2 Hotwheel
1 Dreadwing
1 Master Necromancer
1 Vesper Swarm
1 Those Who Linger
1 Draconian Bonekite
1 Stitched Abomination
3 Bone Spear
1 Detonate
1 Carrionette
2 Kiss of Death
1 Witching Hour
1 Necronomiconcert
1 Panpipes of Pnom
1 Corpse Catapult
Atlas
1 Accursed Desert
1 Accursed Tower
1 Darkest Dungeon
1 Den of Evil
1 Desert Bloom
1 Dread Thicket
1 Forsaken Crypt
2 Open Mausoleum
1 Sold-out Cemetery
2 Spire
1 Twilight Bloom
1 Vast Desert
2 Wasteland`,
  },
  {
    id: "gothic-harbinger", name: "Harbinger (Gothic precon)", format: "precon", source: GOTHIC,
    list: `Avatar
1 Harbinger
Spellbook
1 Aaj-kegon Ghost Crabs
2 Forsaken
2 Sea Witch
1 Static Servant
2 Willing Tribute
2 Mesmer Demon
2 Nommo Monitor
2 Bound Spirit
1 Frozen Horror
1 Lacuna Entity
1 Regurgitator
1 Slimy Mutants
1 Gnarled Wendigo
1 Hearkening Kraken
2 Shoggoth
1 Dormant Monstrosity
2 Ten-tonne Slug
1 Yog-Sothoth
2 Gift of the Frog
2 Ice Shards
1 Monstermorphosis
1 Swap
1 Abyssal Assault
1 Into the Abyss
1 Call of the Sea
1 Falling Star
Atlas
1 Accursed Tower
1 Algae Bloom
2 Croaking Swamp
1 Dark Alley
1 Deep Sea
1 Den of Evil
1 Elder Ruins
1 Peculiar Port
2 Spire
2 Stinging Kelp
2 Stream
1 Twilight Bloom`,
  },
  {
    id: "gothic-persecutor", name: "Persecutor (Gothic precon)", format: "precon", source: GOTHIC,
    list: `Avatar
1 Persecutor
Spellbook
1 One-shot Wizard
1 Flagellant
1 Flaming Skull
2 Holy Warrior
1 Kissers of Wounds
2 Lesser Blood Demon
1 Redmane Hyena
2 Wild Fanatic
1 Intrepid Hero
1 Martyrs of Tomorrow
1 Màzuj Ifrit
1 Angry Mob
1 Fallen Angel
1 Flayer
1 Greater Blood Demon
1 Shackled Demon
2 Zeppelin of Zealots
1 Cherubim
1 Undesirables
2 Bind Evil
1 Blaze of Glory
2 Flame Strike
1 Lash
2 Trial by Fire
1 Wreathed in Righteousness
1 Release the Hounds
1 Holy Water
1 Blade of Thorns
1 Peacemaker Arbalest
Atlas
1 Active Volcano
1 Autumn Bloom
1 Blessed Village
1 Consecrated Ground
2 Desert Bloom
1 Hillside Chapel
1 Molten Maar
1 Purgatory
1 Road to Perdition
2 Valley
2 Vast Desert
2 Wasteland`,
  },
  {
    id: "gothic-savior", name: "Savior (Gothic precon)", format: "precon", source: GOTHIC,
    list: `Avatar
1 Savior
Spellbook
1 Eltham Townsfolk
2 Revered Revenant
1 Serava Townsfolk
1 Town Priest
1 Angel Ascendant
2 Muddy Pigs
2 Survivors of Serava
2 Virgin in Prayer
1 Mayor of Milborne
1 Nightwatchmen
1 Order of the White Wing
1 Rowdy Boys
3 Search Party
1 Guardian Angel
2 Monks of Kobalsa
2 Weathered Trunks
1 Faith Incarnate
1 Malakhim
1 Enduring Faith
1 Wave of Eviction
1 Baptize
1 Divine Lance
1 Holy Nova
2 Smite
1 Golden Dawn
1 Flame of the First Ones
1 Makeshift Barricade
Atlas
1 Algae Bloom
2 Autumn Bloom
2 Blessed Village
1 Blessed Well
1 Consecrated Ground
1 Fertile Earth
1 Forlorn Keep
1 Mudslide
2 Stream
2 Troubled Town
2 Valley`,
  },
  // two Constructed tournament lists, read on January 2, 2027
  {
    id: "cons-pathfinder", name: "Pathfinder Fire (Constructed)", format: "constructed",
    source: "Moritz B's winning list, Siege at the Core 2026, from sorcerersatthecore.com",
    list: `Avatar
1 Pathfinder
Spellbook
1 Balor of the Evil Eye
1 Boudicca
1 Clamor of Harpies
3 Colicky Dragonettes
1 Courtesan Thaïs
2 Infernal Legion
1 Morgana le Fay
2 Màzuj Ifrit
3 Quarrelsome Kobolds
1 Rebecks
3 Redcap Powries
3 Redmane Hyena
3 Saracen Raiders
2 Siege Giant
3 Sinterfee
3 Snapjaw Raptor
4 Vile Imp
3 War Horse
1 Blaze of Glory
2 Disintegrate
2 Firebolts
2 Gift of the Serpent
1 Immolation
2 Infiltrate
2 Shatter Strike
1 Jihad
1 The Great Famine
1 Char Omphalos
1 Ring of Morrigan
3 Toolbox
1 Torrid Omphalos
Atlas
1 Accursed Desert
1 Active Volcano
1 Arid Desert
1 Bureau of Occult Control
1 Combusting Busts
1 Forge
1 Funeral Pyre
1 Hellmouth
1 Horns of Behemoth
1 Kor Crematory
1 Mismanaged Mortuary
1 Mobbed Court
1 Molten Maar
1 Plague Pits
1 Poisoned Well
1 Red Desert
1 Remote Desert
1 River of Blood
1 River of Flame
1 Road to Perdition
1 Shifting Sands
1 Sinkhole
1 Smoldering Hollow
1 Sulfur Vents
1 Supervolcano
1 Vast Desert
1 Vesuvius
1 Vindictive Nation
1 Volcanic Eruption
1 Wizard's Den`,
  },
  {
    id: "cons-elementalist", name: "Elementalist (Constructed)", format: "constructed",
    source: "Denis S's 2nd-place list, Siege at the Core 2026, from sorcerersatthecore.com",
    list: `Avatar
1 Elementalist
Spellbook
2 Abaddon Succubus
2 Adept Illusionist
3 Autumn Unicorn
1 Fey Changeling
2 Gargantula
4 Kettletop Leprechaun
1 King Arthur
2 Lacuna Entity
3 Lugbog Cat
3 Order of the Sacred Oak
3 Pudge Butcher
3 Quarrelsome Kobolds
1 Ruler of Thul
2 Sacred Stag
1 Sister Stefánia
2 Stiff-pitch Witch
3 Tufted Turtles
2 War Horse
2 Apply Alkahest
4 Grapple Shot
2 Infiltrate
1 Mesmerism
2 Pollimorph
1 Swap
1 Atlantean Fate
1 Ring of Morrigan
3 Toolbox
3 Torshammar Trinket
Atlas
3 Aqueduct
2 Boulevard of Bones
1 City of Glass
1 City of Souls
1 Garden of Eden
1 Innsmouth Dock
1 Kingdom of Agartha
1 Lone Tower
2 Mismanaged Mortuary
4 Pond
2 River Rapids
2 Rustic Village
2 Sinkhole
1 Tintagel
2 Valley of Delight
2 Wizard's Den
2 Wuthering Heights`,
  },
];
