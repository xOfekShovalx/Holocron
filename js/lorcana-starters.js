// The Collector, Disney Lorcana starting decks: the two 60-card decks of the Hyperia City 2-Player Starter Set (set 14).
// Written as "count name" lines, the way the app's deck import reads them.
// Names, counts and sets from aftermidnighttavern.com's upgrade guide for the set (November 5, 2026); checked to add up to 60.
export const LORCANA_STARTERS = [
  {
    id: "madcap", name: "Madcap Whimsy (starter deck)", format: "core", inks: "MT",
    list: `2 Central Station - Transportation Hub
1 Zootopia - Police Headquarters
3 Madam Mim - Bauble Chaser
1 Marie - Caught in the Act
3 Kit Cloudkicker - Unpredictable Courier
3 Arthur - Novice Blacksmith
3 Merlin's Shop and Smithy - Magical Market
2 Merlin's Wand
2 Mim's Malice
2 Scuttle - Directing Traffic
1 Archimedes - Messenger Owl
1 Arthur - Merlin's Assistant
3 Merlin - Bauble Expert
2 Napoleon - Patient Watchdog
2 Sir Pellinore - Tougher Than He Looks
2 Jousting Match
3 Archimedes - Has Had Enough
1 Merlin - Profoundly Curious
3 Ink Explosion
2 Magnificent, Marvelous
3 David Xanatos - Arcane Industrialist
2 Lumpy - Hunny Druid
2 Sir Ector - Blustery Knight
3 Sir Kay - Determined to Win
2 Arthur - Jousting Knight
2 Merlin - Ink Drop Tinkerer
1 Creative Inspiration
1 Madam Mim - Resourceful Trickster
2 Tick-Tock - Canal Croc`,
  },
  {
    id: "technical", name: "Technically Terrific (starter deck)", format: "core", inks: "ES",
    list: `3 Don Karnage - Khan's Courier
3 Honey Lemon - Endlessly Curious
3 Blinding Chem Ball
3 Prototype Chem Ball
2 Go Go Tomago - Extreme Tester
2 Hiro Hamada - Versatile Inventor
2 Chemical Reaction
2 Intense Research
1 Upgraded Chem Purse
1 Institute of Technology - Honey Lemon's Lab
3 Baymax - Qualified Physician
1 Dug - Good Boy
3 Fred - Assembling the Team
2 Honey Lemon - Testing the Limits
1 A Dark Age No More
1 Baymax - Lab Assistant
3 Hiro Hamada - Pioneering Inventor
3 Jock - Enjoying the Sights
3 Air Drop
2 Fred - Big Stomper
2 Pluto - Suspicious Sentry
3 Trusty - Along for the Ride
2 Wasabi - Future Thinker
2 Don Karnage - Debonair Pirate
1 Fred - Awesome Boss
1 Baymax - Amped Up
2 Honey Lemon - Ingenious Researcher
2 Captain Hook - Concerned Captain
1 Minnie Mouse - Urban Visionary`,
  },
  // two Infinity tournament lists, read on January 2, 2027
  {
    id: "inf-aggro", name: "Amber and Emerald Aggro (Infinity)", format: "infinity", inks: "AE",
    source: "Corbin H's 5th-place list, Infinity tournament at DLC Tampa, December 19, 2026, from inkdecks.com",
    list: `4 Aurora - Holding Court
4 Bobby Zimuruski - Spray Cheese Kid
4 Kida - Atlantean
4 Lady - Decisive Dog
4 Grandmother Willow - Ancient Advisor
4 Lilo - Escape Artist
4 Mike Wazowski - Heroic Climber
4 Tramp - Enterprising Dog
4 Ursula - Deceiver
4 Nani - Stage Manager
4 Elinor - Renowned Diplomat
4 Kida - Protector of Atlantis
4 Tramp - Street-Smart Dog
2 Rapunzel - Tower Defender
2 Lady - Miss Park Avenue
4 Under the Sea`,
  },
  {
    id: "inf-rocket", name: "Ruby and Sapphire Rocket (Infinity)", format: "infinity", inks: "RS",
    source: "Jana R's top-4 list, Infinity tournament at DLC Tampa, December 19, 2026, from inkdecks.com",
    list: `4 Tipo - Growing Son
4 Gramma Tala - Keeper of Ancient Stories
4 Mulan - Martial Arts Master
4 Maui - Half-Shark
4 Tamatoa - Happy as a Clam
2 Hades - Infernal Schemer
4 Olaf - Snowman of Action
3 Mushu's Rocket
4 Pawpsicle
2 Next Stop, Olympus
4 Sail the Azurite Sea
4 Vision of the Future
4 How Far I'll Go
2 What Else Can I Do?
4 A Pirate's Life
4 Be Prepared
4 McDuck Manor - Scrooge's Mansion`,
  },
];
