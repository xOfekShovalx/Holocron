# The Collector (web)

Unofficial, fan-made collection, binder and deck tracker for eight card games: **Star Wars: Unlimited**, Magic: The Gathering,
Flesh and Blood, Sorcery: Contested Realm, One Piece Card Game, Pokémon TCG, Cyberpunk TCG and Lorcana. It runs in the browser on
phones, iPad and computers.
**Open it:** https://xofekshovalx.github.io/Holocron/

On an iPad or iPhone, open it in Safari and choose **Share → Add to Home Screen**. It then opens like
an app, works offline, and Safari keeps your data. On Android, use Chrome's **Add to Home screen** (the app is called "The Collector").

## What it does
- Card browser with every printing, Cardmarket (EUR) and TCGplayer (USD) prices, and a foil effect
- Binders with 9-pocket pages: sort by set, by aspect (each combination on its own pages), by cost, or drag manually
- Decks: real costs with the aspect penalty, rules check, owned and missing cards, list and visual views, SWUDB/Karabast JSON import and export
- Shopping list of missing cards, exportable as a Cardmarket wants list
- Card scanner (all eight games): one card at a time, a 3 x 3 binder page, a stack shown card after card (Auto) or one photo of loose cards (Table), with a review list before anything is added
- Backup file (optionally encrypted with AES-256-GCM) in the same format as the Android app, plus automatic earlier versions

## Privacy and security
- Without an account, your binders and decks stay in your browser on your device. No analytics or tracking.
- **Account & sync (optional):** an email and password account (Supabase) keeps the same collection on several devices. Your data is
  encrypted on the device before upload (AES-256-GCM, key from your sync passphrase with PBKDF2-SHA256, 600,000 rounds, salted with
  the account id; `js/sync.js`), so the server only stores ciphertext. Each account can read and write only its own rows (row-level security).
  There is no "forgot password": email confirmation and password reset are off, as the site isn't shared publicly.
- **Sign-up alert:** a Supabase database trigger sends the owner a push (ntfy) when a new account is created. It carries only the number of
  accounts, no email or other personal data. The ntfy channel name is kept in Supabase Vault, not in this repository.
- A strict Content Security Policy allows only this site's own files, the sync server, and the card picture servers of each game
  (plus wsrv.nl, used only to shrink pictures saved for offline use).
- No third-party scripts. Dependencies of the build: none (plain HTML, CSS and JavaScript).

## Data
Card data and images come from [SWU-DB](https://www.swu-db.com). Prices: [Cardmarket](https://www.cardmarket.com) price guide and TCGplayer
(via SWU-DB). A GitHub Action (`.github/workflows/site.yml`) refreshes `data/` daily with `tools/update_data.py`.

## Development
No build step. To try it locally, serve the folder (`python3 -m http.server`) and open it. Tests: `node --test tests/*.test.mjs`.
Card data for the other games is built at deploy time by the `tools/build_*.py` scripts (not committed).

Star Wars: Unlimited and all related names and images are trademarks or copyrights of Lucasfilm Ltd.
and Fantasy Flight Games. This project is not affiliated with or endorsed by them.

## The Binders and Decks lists

In every game a row swipes right to show Delete and moves by its dots (`js/binder-list.js`, `startRowSwipe` and `startRowDrag` in
`js/app.js`). A deck goes at once; a binder asks first, because its cards stop counting as owned. The order is saved and syncs.
New cards go to the last binder picked, or else to the first one that isn't a trade binder. All my binders shows the same
covers without swipe or dots.

While a row is dragged the others only slide aside, and the drop moves one row without redrawing the page. Any other redraw goes
through `js/redraw.js`, which carries the loaded pictures over, so nothing turns dark and fades in again.

## Naming the binder on import

After a list is read, the import screen has a name box for the new binder (`js/binder-name.js`, the same in all six games). It
starts with the name inside the list (The Collector's .json, SWUDB's JSON or a "Name: …" first line), then a link's own name,
then the file's name, then "Imported 23 Dec". A name another binder has gets a number, with a button to add to that binder
instead. Names are cleaned (control characters and direction marks out), cut to 60 and escaped wherever they're shown.

## Import from a link

Every game's import dialogs have "Or import from a link". Archidekt, SWUDB and Curiosa deck links and DotGG's permanent export
link are read from each site's own data address (`js/links.js`); any other link is read as page text and only lines that look like
cards ("3 Card name", "4xOP01-016") are kept. Pages are fetched by the Supabase Edge Function `supabase/functions/read-link`
(signed-in accounts only; https on port 443, no IP addresses, every host and redirect must resolve to public addresses only,
no cookies, 12 seconds, 3 MB, text types only, 20 links a minute per account). Nothing from a page is run or shown as HTML.

## Magic: The Gathering

Switch with SWU / MTG at the top. Magic card data, images and prices come from Scryfall's daily bulk file, built at deploy time by `tools/build_mtg.py` into `mtg/` (not committed). Magic binders, earlier versions and backups are kept separately from the Star Wars data.

Unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.

## Flesh and Blood

Pick the game from the menu at the top (Star Wars, Magic, Flesh and Blood, Sorcery). Flesh and Blood card data and printings come from
[The FaB Cube](https://github.com/the-fab-cube/flesh-and-blood-cards) open card data, built at deploy time by `tools/build_fab.py`
into `fab/` (not committed); pictures load from Legend Story Studios' public picture server. Prices are Cardmarket trend prices in euros
and TCGplayer market prices in dollars, per printing where the shop's product can be told apart (Cardmarket's price list doesn't name
the foil or the edition, so `finish_prices` pairs its products with our printings by the order of their prices and leaves out a euro
price more than 8 times away from the dollar one); otherwise the card's own price shows. Flesh and Blood binders are kept separately from the other games, sync with Account & sync, and
have their own backup. Collections import from CSV, JSON or text lists. Decks follow the official
Classic Constructed, Blitz, Silver Age and Living Legend rules (hero, class and talent, copies, deck and card-pool size) and import and
export Fabrary-style text lists.

Unofficial fan-made tracker, not affiliated with or endorsed by Legend Story Studios. Flesh and Blood and its card names and images are property of Legend Story Studios.

## Sorcery: Contested Realm

Sorcery card data comes from the official public card API (api.sorcerytcg.com), built at deploy time by
`tools/build_sorcery.py` into `sorcery/` (not committed). The API asks fan sites to host the pictures themselves, so they live in
the separate picture repository [collector-sorcery-images](https://github.com/xOfekShovalx/collector-sorcery-images), shrunk to WebP
from the picture folder the game's makers share. Prices are Cardmarket trend prices in euros, per card. Binders group cards by element
(sites lie on their side in a pocket); decks follow the official constructed rules: one avatar, a spellbook of at least 60 cards and
an atlas of at least 30 sites, with up to 4 copies of an Ordinary card, 3 Exceptional, 2 Elite and 1 Unique.

Unofficial fan-made tracker, not affiliated with or endorsed by Erik's Curiosa. Sorcery: Contested Realm and its card names and images are property of Erik's Curiosa Limited.

## The same rows, filters and menus in every game

`js/controls.js` draws the rows of a binder and of the Cards screen for all eight games. A binder has search and "+ Add cards", then
the order, the price source and Filters, then the game's colour circles. The Cards screen has search and a Filters button, the circles,
then the count and the order. Filters opens a panel with the menus, the game's own symbols (One Piece attributes), only cards I own, where
to search and the price source; what is picked there shows under the circles, and a tap drops it.
Each game's `-logic.js` says which menus it has (`filterMenus`) and when a card fits one (`FITS`): set, type, rarity, format where the
game has formats with card rules, and the game's own (class, stage, attribute and so on). Set and rarity have to fit the same printing.
"+ Add cards" searches the whole game and adds to the open binder. Every deck's menu has the same entries in the same order: Change
format (not in Cyberpunk, which has one), copy, download, Add missing cards to collection, save for offline, rename, delete. Magic's
rarity menu needs the rarity letters that `tools/build_mtg.py` writes into `mtg/cards.json`, and stays away without them.

## Bling up, shops and starting decks

All eight games share three things:

- **Bling up** on a deck's page swaps its cards for the best-looking version (all, or only owned ones), and **Bling to get** in the
  Shop lists the versions still missing (`js/bling.js`; each game gives its own order of looks). **+ Add to collection** puts the whole
  deck, or only what's missing, in any binder or a new one.
- Every Shop and card page links **Cardmarket** and **TCGplayer** (`js/shop.js`).
- **Starting decks**: at least two per format, in `js/<game>-starters.js` (Star Wars: `data/decks.json`), shown format by format
  (`js/starters.js`). They are official decks or tournament lists; each has its source beside it. `tests/starters.test.mjs` reads every
  list against the built card data and checks it with the game's own rules, so a later ban or rotation shows up there.

## Wish lists

The Binders tab of every game has **Wish lists** under the binders: named lists of cards to buy. Add a card from its card page, or from
**+ Add cards** on the list. **Copy wants list** copies text for Cardmarket, **My cards arrived** moves what came into a real binder.

- Cards on a wish list are never owned. The lists are saved as `wants`, beside the binders and not inside one, so the counts, set progress,
  totals, decks, Shop, trade and downloads never see them (`js/wants.js`; the screens are in `js/wish.js`).
- `wants` is written only once a game has had a wish list. Saved text without it comes from a copy of the app that doesn't know wish lists
  yet, so sync and **Restore backup** keep the lists of this device. An empty `wants` means that all of them were deleted.
- Cardmarket's help pages set the format of the copied lines: a Pokémon card needs its abilities and attacks after the name, a One Piece card
  its number without brackets, Lorcana "Name - Subtitle". Shop copies the same lines. A wants list holds 150 lines, so a longer one is
  copied in parts. TCGplayer needs other lines for Pokémon and One Piece, and has its own copy button there.

## Price order on the Cards screen

Every game has a Sort menu beside the number of cards (`js/price-sort.js`): default, price high to low, price low to high. In a price order
every version of a card (printing and finish) is its own tile with its own picture and price, and tapping it opens that version. It goes
by the picked source and works together with every filter: a set or rarity keeps only the versions from it, "Only cards I own" only the
versions owned. Versions without a price in that source go to the end. With prices off the menu is hidden and does nothing. "Clear"
keeps the order; switching games resets it. Magic's prices are split over its set files, so `tools/build_mtg.py` also writes
`mtg/version-prices.json` (every printing's prices), downloaded the first time a price order is picked.

## Card data downloads

The app opens from the card data saved on the device and downloads a file again only when its content changed. Each deploy lists a
fingerprint per card data file in `data-versions.json` (`tools/data_versions.py`); `sw.js` compares it with the saved copies.
GitHub Pages gives every file a new ETag on every deploy, so ETags can't tell. Without the list, files are asked for one by one.
`tests/sw-data.test.mjs` runs the real `sw.js` against a stand-in site and counts the downloads. `sizes` in the list is only for reading.

## Card scanner

The Scan button (Cards and binders, in every game) opens the camera with four modes: **1 card**, **3x3** (a binder page),
**Auto** (a stack) and **Table** (loose cards). The **Photos** button takes pictures from the gallery: in 3 x 3 mode each photo is a
binder page, and the 9 pockets are found on their own (no lining up), in Table mode loose cards, otherwise one card. Without a camera (or with it turned down) Photos still works.
The camera button lists the cameras the browser gives the page (`findCameras`, shown when there's more than one) and the pick is kept on the device. What a mode is for shows for a few seconds when it changes (`HINTS`).

Everything is matched on the phone, nothing is uploaded: a 512-bit picture fingerprint (`js/scan-core.js`) is compared with one per
card picture in `data/swu-hashes.json` (about 450 KB compressed). Foil printings share their picture with the plain one, so the
Foil switch picks the foil version. Every card goes to a review list ("Other match", Foil, remove) and then to the usual import
screen. A photo with no card in it (a hand, a table) gives "No card found": a real card's closest picture differs in at most 150
of the 512 bits, a photo without one in at least 166.

How a page photo is read (`findGrid`, `scanPhoto`): every grid of 9 card-shaped boxes is tried on a small copy, at -4 to 4 degrees,
and the one whose box edges sit on the straightest lines, with busy cards and quiet gaps, wins. It is then moved one pocket each
way to keep the place that matches most cards (pages with an empty row), and a pocket that comes back unsure is looked at again a
little to each side (photos taken at an angle).

**Auto** reads the frame a few times a second (`autoLoop`) and `AutoPicker` in `js/scan-core.js` decides what's new: a card is added
after two reads in a row that agree (four when unsure). The card just added never counts again on its own, because a second copy laid
on the first looks the same as one card held still: the +1 copy button adds copies, Undo takes the last one back. The screen stays on
while it runs.

**Table** takes one photo. `findCards` fits the table's colour, takes every card-shaped patch that differs from it (looking several times, with thin lines like folds in a cloth rubbed out), at any angle, and
`identifyLoose` turns each one upright and matches it (whichever end is up). Each card gets an outline: green sure, yellow to check,
red not read. When the table isn't plain (a playmat, a carpet), or something
card-sized is left over, `findOutlines` also looks for card shapes by their edges, and `identifyOutline` fits each one (moved, turned,
stretched and leaned, as a phone is rarely held straight) to its closest picture and drops it when it doesn't come close, so patterns
aren't taken for cards. Once a few cards are read, the rest are looked for where a row would go on (`beside`) and at the same size and
angle, which finds cards in sleeves and cards that touch. Copies laid over each other count once.
On simulated photos (6 to 20 cards, any angle) 98 to 100% of whole cards were read right on plain, dark and wood tables and
on a creased sheet, 90% on a patterned playmat and about two thirds on a dark carpet, with no card made up.

### Other games

`js/scanner.js` knows no game. Each game gives it an adapter (`scan()` in the game's file, `SWU_SCAN` in `js/app.js`; the fields are listed above `install`): its
fingerprint file, how to show a card, which printings count as the same card, and its import screen. A game without one has no Scan button.

The other games' fingerprints are `<game>/hashes.json`, made at deploy time by `tools/build_game_hashes.py` from the addresses in
`tools/game_pictures.py`. A deploy takes over the live site's fingerprints and downloads only new pictures; `tools/hashes/<game>.json`
(Magic: `mtg.bin`) is the first full run, for when the site can't be read. A picture that lies on its side gets a fingerprint for each way round,
and a picture ten or more cards share (the server's "no image yet") gets none. Without fingerprints for a game the scanner says it couldn't read the card list; nothing else changes.

**Flesh and Blood**: red, yellow and blue versions of a card have the same picture, so its fingerprint says which card it is, not which colour.
`pitchColour` (`js/scan-core.js`) reads the coloured line above the name from the photo, with the cream name bar as the measure of white, and
`scanOrder` (`js/fab-logic.js`) puts that colour first. When the line can't be read the card is marked. Reprints with the same picture in
several sets can't always be told apart; "Other match" goes through them first, then the other colours.

**Magic, Sorcery, One Piece, Pokémon, Cyberpunk and Lorcana** share `pictureGame` (`js/scan-game.js`). There the hard part isn't the card but which printing it
is: pictures of one name at most 60 bits apart (40 in Pokémon) are one artwork, and the answer is the closest printing of it, or the likelier one within 3 bits
(a regular one before a promo, else the newest set). When a printing with another version name (Parallel, Promo, ...) looks the same, the card is marked. "Other match" goes through
the printings with that artwork first, then the card's other artworks, then other cards. A game where no picture has both a foil and a normal copy (One Piece, Cyberpunk) has no Foil button.

Magic has about 100,000 pictures: its fingerprints are split into one file for each year (`mtg/hashes/`, 6 MB together, loaded when the scanner first opens), so a new set
brings back only its year, and the matcher makes a shortlist from a quarter of the bits before it looks closely (`shortlist`). On 400 simulated
photos per game the name was right in all of them (398 in Magic); the exact printing in 97% for Pokémon, 95% for Lorcana, 80% for One Piece and 75% for Magic, as many printings share a picture.
One Piece's pictures carry Bandai's SAMPLE stamp, which real cards don't have.

The list of scanned cards is kept on the device (`scanList` in the preferences, `scanList-<game>` for the others) until it's imported into a binder or removed.

`tools/build_hashes.py` makes the fingerprints (Python, same math as the app: `tools/scanhash.py`, checked by `tests/scan.test.mjs`).
The daily job adds fingerprints for new pictures only.

Measured on simulated phone photos (tilt, blur, glare, colour casts; binder pages with sleeves, sheen, empty pockets and photos
taken at an angle): the right card about 9 times in 10 with the camera, and on binder-page photos 91% exactly right (94 to 100% the
right card, the rest the right card in another version). Printings with the same art (Normal and Hyperspace of some cards,
Prestige and Serialized, some promos) are hard to tell apart from a photo, so they are marked to check.

## Updates

A push to `main` deploys in about 3 to 5 minutes. `sw.js` installs the new version in the background. The app looks for a new version
when it opens, when it comes back into view (at most every 10 minutes) and every 30 minutes while open; the gear menu also has
"Check for updates". When a new version is ready, a bar at the bottom says "An update is ready" with an Update button (the opening is
skipped). Left alone, the app switches by itself the next time it is on the home screen and out of view.

A version is always whole. `tools/stamp_version.py` runs at deploy: it makes the version from the content of the app files, writes it
into `sw.js` and `js/app.js`, and lists every app file's fingerprint in `sw.js`. A device saves a new version only when all its files
match, and never refreshes them one by one. The page compares its own version with the saved one when it opens, when it comes back into
view and in "Check for updates", so it also offers an update whose notice it missed. A deploy with only new card data is not a new version.

"What's new" in the gear menu lists the last 40 updates by day. The deploy writes them into `changes.json` from the commit messages
(`tools/changes.py`, daily data runs left out), so a commit message should say in a plain sentence what changed for the user.
