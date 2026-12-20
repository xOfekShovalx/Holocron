# The Collector (web)

Unofficial, fan-made collection, binder and deck tracker for **Star Wars: Unlimited**. It's the
web version of the Holocron Android app and runs on iPad, iPhone and computers.
**Open it:** https://xofekshovalx.github.io/Holocron/

On an iPad or iPhone, open it in Safari and choose **Share → Add to Home Screen**. It then opens like
an app, works offline, and Safari keeps your data.

## What it does
- Card browser with every printing, Cardmarket (EUR) and TCGplayer (USD) prices, and a foil effect
- Binders with 9-pocket pages: sort by set, by aspect (each combination on its own pages), by cost, or drag manually
- Decks: real costs with the aspect penalty, rules check, owned and missing cards, list and visual views, SWUDB/Karabast JSON import and export
- Shopping list of missing cards, exportable as a Cardmarket wants list
- Backup file (optionally encrypted with AES-256-GCM) in the same format as the Android app, plus automatic earlier versions

## Privacy and security
- Your binders and decks stay in your browser on your device. Nothing you enter is sent anywhere; there is no account, analytics or tracking.
- A strict Content Security Policy allows only this site's own files and card images from SWU-DB.
- No third-party scripts. Dependencies of the build: none (plain HTML, CSS and JavaScript).

## Data
Card data and images come from [SWU-DB](https://www.swu-db.com). Prices: [Cardmarket](https://www.cardmarket.com) price guide and TCGplayer
(via SWU-DB). A GitHub Action (`.github/workflows/site.yml`) refreshes `data/` daily with `tools/update_data.py`.

## Development
No build step. Serve the folder (`python3 -m http.server`) and open it. Tests: `node --test tests/logic.test.mjs`.

Star Wars: Unlimited and all related names and images are trademarks or copyrights of Lucasfilm Ltd.
and Fantasy Flight Games. This project is not affiliated with or endorsed by them.

## Magic: The Gathering

Switch with SWU / MTG at the top. Magic card data, images and prices come from Scryfall's daily bulk file, built at deploy time by `tools/build_mtg.py` into `mtg/` (not committed). Magic binders, earlier versions and backups are kept separately from the Star Wars data.

Unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.

## Flesh and Blood

Pick the game from the menu at the top (Star Wars, Magic, Flesh and Blood). Flesh and Blood card data and printings come from
[The FaB Cube](https://github.com/the-fab-cube/flesh-and-blood-cards) open card data, built at deploy time by `tools/build_fab.py`
into `fab/` (not committed); pictures load from Legend Story Studios' public picture server. Prices are Cardmarket trend prices in euros,
per card and colour (not per printing). Flesh and Blood binders are kept separately from the other games, sync with Account & sync, and
have their own backup. Collections import from CSV, JSON or text lists. Decks follow the official
Classic Constructed, Blitz and Silver Age rules (hero, class and talent, copies, deck and card-pool size) and import and
export Fabrary-style text lists.

Unofficial fan-made tracker, not affiliated with or endorsed by Legend Story Studios. Flesh and Blood and its card names and images are property of Legend Story Studios.
