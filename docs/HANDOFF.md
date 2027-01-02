# North Star — project handoff

Paste or attach this file at the start of a new chat. It describes the app, how it is built and run, the decisions already made, and what is still open.

## What it is
**North Star** (formerly "Vantage") is a premium, always-on intelligence map: headline first, over a dark navy map (restyled 30 Dec 2026 after cubasitrep.com, at Pavle's request). It is meant to run on a big screen all day and be checked from a phone in the morning, so you "don't skip a beat".

- **Live site:** https://ovrshp.github.io/vantage/
- **Repo:** GitHub `ovrshp/vantage`, branch `main`. GitHub Pages serves the repo root.
- **Owner:** Pavle (GitHub user `ovrshp`), Toronto time zone.

## Access for the next chat
- **GitHub:** attach the repo `ovrshp/vantage` with push access (the add-repo tool), then clone it. Commit as `ovrshp <ovrshp@users.noreply.github.com>`. Before each push, run `git fetch origin main && git rebase --autostash FETCH_HEAD`, because the collectors commit data every few minutes.
- **Repository secrets** (GitHub → Settings → Secrets; never put them in code):
  - `FIRMS_KEY`: the NASA FIRMS key, used by `collect.yml`.
  - `AISSTREAM_KEY`: not used. AISStream closes on 31 Dec 2026; ships come from Open Waters AIS instead, which needs no key.
- **Google Maps key:** in `config.js`, public by design, now only for the "View in 3D" close-up, which loads Google when it is opened. It is a Maps Demo Key capped at 100 loads a day; the map itself no longer uses Google (30 Dec 2026), so running out only makes 3D say so. Tests should still block `maps.googleapis.com`.
- **Cloudflare relay for live flights:** `https://vantage-relay.peppethefroggo.workers.dev`. It forwards adsb.lol and only answers requests from ovrshp.github.io.
- **Data hosts:** the cloud workspace can't reach most of them (arcgis.com, obsidian, Wikidata and so on). Collectors therefore run in **GitHub Actions**. Inspect data hosts from the **built-in browser**, using fetch inside the page.
- **Testing:** serve the repo with `python3 -m http.server 8765`, then run Playwright with system Chrome (`/usr/bin/google-chrome`), blocking `maps.googleapis.com`. The test scripts lived in `/home/claude/test` in the old session and will need recreating: `sweep.py` (full click-through at 1600/1280/390, overlap and error checks) and `deckstub2.js` (runs every layer accessor to catch errors). Then check the live site in the built-in browser.
- **Before each commit:** run `bash tools/bump.sh`. It updates the `?v=` cache-busting stamps in `index.html`.

## Architecture
- **Front end:** a static single page, `index.html` + `app.js` (one large IIFE, about 2,000 lines) + `app.css` (one ordered stylesheet with tokens in `:root`; add rules to the matching section).
- **Map:** `basemap.js`, MapLibre GL 5 (`vendor/`), no key and no daily cap. One style holds three looks (dark, map, sat) switched by visibility. **deck.gl 9.4.1** draws every feature on top (`MapboxOverlay`, not interleaved).
  - **Streets, borders, names:** OpenFreeMap (OpenStreetMap data, no limits, no key). Its terms ask only for the credit.
  - **Satellite:** EOxCloudless Sentinel-2 mosaic, 10 m per pixel, so it softens past zoom 14. Free for **non-commercial** use only with its credit; if North Star ever earns money it needs a licence or the 2016 layer. A new year is one constant, `S2_YEAR`.
  - **Credit line:** `#credit`, in the `--foot` strip. It is a condition of both sources: never hide it.
  - **Zoom:** `M.map` is a small wrapper that keeps Google's zoom numbers (MapLibre's are one lower), so every threshold in `app.js` still holds.
- **Data:** the `data/*.js|json` files, written by GitHub Actions workflows in `.github/workflows` from the scripts in `tools/`.
  - **One commit per round:** GitHub Pages asks for at most 10 builds an hour, and every commit is a build.
  - **Push retry:** every workflow uses the same retry loop: `git pull --rebase -X theirs && git push`, up to 5 times.

**Everything that changes during the day is one round, about every 15 minutes** (Pavle, 1 Jan 2027: "update the information and data sets every 15 minutes or every time someone launches North Star"). `tools/collect.py` runs these side by side, and `collect.yml` publishes the result as one commit:

| Script | Output |
|---|---|
| build_data.py | data/data.js (Ukraine My Maps) |
| build_s2.py | data/s2.js, data/s2icons.json |
| build_wire.py | data/wire.js (S2 "The Wire" + library) |
| build_news.py | data/news.js (Disclose.tv + AF Post) |
| build_alerts.py | data/alerts.json (news bombshells, picked from news.js and wire.js) |
| build_na.py | data/na.js (White House, Federal Register, Canada PM, border waits, markets) |
| build_cuba.py | data/cuba.js (Cuba Sitrep event log + seven newsroom feeds) |
| build_airspace.py | data/airspace.json (FAA closures, EASA conflict-zone warnings), data/sua.json (FAA training areas, once a day) |
| build_articles.py | data/articles.json, data/articles/*.json (whole articles from publishers that allow republishing) |
| build_fires.py | data/fires.js (NASA FIRMS) |
| build_wars.py | data/wars.json (three volunteers' Google My Maps: Yemen, Ethiopia and Eritrea, Haiti) |

- **A new source that changes during the day** goes in `JOBS` in `collect.py`, its file in `FEEDS` in `app.js`, and its script in the `push` paths of `collect.yml`. Do not give it a workflow of its own.
- **One source cannot hurt another:** a collector that fails, hangs or comes back with far fewer entries has its files put back. `data/status.json` records per source when it was last read and, while it fails, why.
- **The rhythm:** GitHub starts scheduled runs late and skips many (the old half-hourly ones came about once an hour), so the job `next` starts the following round after the wait timer of the `next-round` environment (Settings > Environments, 12 minutes; waiting uses no machine). `clock-1` to `clock-4` start rounds as well, in case that chain breaks or the timer is missing; a round within 9 minutes of the last one ends at once. Do not replace this with a job that sleeps: it would hold a GitHub machine around the clock, which its terms ask not to do.
- **On a branch** a push that touches a collector runs a full round without publishing it, which is how to test one.
- **How the page keeps up:** it reads `data/status.json` at launch, every two minutes, and whenever the app comes back to the front, and asks for each file by the version given there (`loadData`, `fetchData`, `takeFresh` in `app.js`). Only files whose content changed are loaded again. Without the status file it reads everything every ten minutes. "Synced" in the top bar is the end of the last round; hovering names any source not read for over an hour.
- **Nothing to gain from 15 minutes:** the sources below publish daily, monthly or yearly, so they keep their own slower workflows.

| Workflow | Script | Output | Schedule |
|---|---|---|---|
| s2ref | build_s2.py ref | data/ref-iran/world/us.json | weekly (Mon) |
| politics | build_politics.py | data/politics.js (who governs) | 6 h |
| demog | build_demog.py | data/demog.js (Eurostat, UN/World Bank) | daily-ish |
| census | build_census.py | data/census.js (UK Census 2021) | rarely |
| nws-zones | build_nws_zones.py | data/nws-zones.json (a middle point for every US weather zone, for the incident feeds) | monthly |
| cameras | build_cameras.py | data/cameras.json (positions of public traffic cameras) | weekly (Wed) |
| bases | build_bases.py | data/bases.json (positions for the hand-picked list in tools/bases.txt) | monthly |
| econ | build_econ.py | data/econ.js (IMF WEO, World Bank fallback, US Treasury) | daily 14:23 UTC |
| trust | build_trust.py | data/trust.js (GDP trust check: night lights vs reported growth, V-Dem, World Bank SPI; reads data/econ.js) | Mondays 15:41 UTC |

## Tabs (theatres)
- **Ukraine:** a faithful copy of two Google My Maps.
  - **Sources:** the main map `mid=1gzOhGdBcaGduxnL7XULkXNqS1BK1nz4` and the UA Control Map `mid=1xPxgT8LtUjuspSOGHJc2VzA5O5jWMTE`.
  - **Contents:** reports, geolocations, units, zones, front line, fortress belt and fortifications.
- **Iran** (Iranian flag):
  - **Events:** S2 Underground's Iran Kinetic Events: US strikes, Iranian missile strikes, ships sunk or struck, losses, mines.
    - **The log runs days late.** When it stops two or more days ago (`irBehind`), the list says which day it has reached and shows news headlines of things that happened in Iran or the Gulf for the days after it (`irNews`: no pins, no opinion or threats). The front page and key figures then count the last seven days the log covers.
  - **Sites:** S2's Iranian military sites (about 2,400), plus Gulf oil, gas and water infrastructure, pipelines and minefields.
  - **Wire card:** the latest S2 Wire paragraph on the Middle East is pinned at the top of the feed.
- **Cuba crisis** (temporary, added 29 Dec 2026):
  - **Feed:** checked reports from Cuba Sitrep's event log (cubasitrep.com/log), each linked to its original source, plus Cuba headlines from newsroom feeds and the World news feed. Three labels: Confirmed, One report, Headline. Its unverified social posts are never collected, and its robots.txt closes `/api/`.
  - **By hand:** `data/cuba-ref.json` holds the strike facts, the 12 reference sites, ships and units at the exact place a news report put them (entries with `seen`; they drop off the map after 14 days) and the FAA flight ban. The FAA refuses automated requests (403), so update `faa` from its notice when a new one is issued; once `end` passes, the app says the last notice ran out.
  - **To remove it:** delete the "Cuba crisis (temporary tab)" block in `app.js` and its hooks (search `cuba`, `isCu`, `cu_`), the button and `#cuCtl` in `index.html`, `.cu*` rules in `app.css`, `tools/build_cuba.py`, `.github/workflows/cuba.yml`, `data/cuba*`, and the `cuba` area in `tools/build_fires.py`.
- **World:**
  - **Briefing feed:** News, S2 Wire, Incidents, White House, US orders and Canada PM, each with a filter button.
  - **Map:** the biggest news as cyan square pins with counts (stacked edge when several stories share a place) and no labels; clicking one filters to that place. Gold Wire star pins from the last 7 days, under the same exact-place rule. S2 incidents use S2's own symbols.
  - **Other layers:** US–Canada border waits, US infrastructure (power plants of 100 MW+, the 345 kV+ grid, substations, pipelines, DoD bases), submarine cables, China PLA and Saudi sites.
  - **Events / Economy lens** (top bar, World only; its own row on phones): Economy colours every country by real GDP growth, budget balance, government debt, inflation or unemployment for a chosen year, ranks them in the Countries tab and fades news, incident, Wire and border-wait pins. Every country is clickable and its panel has an Economy section (tiles, charts with IMF projections shaded, reliability label); the US adds the Treasury's monthly deficit and total debt. Detail panels stay light (Pavle, Dec 17): Analysis is number tiles plus at most four one-line takeaways and a one-line reliability label; no explanatory paragraphs. A sixth measure, **GDP trust**, colours countries Consistent / Some doubts / Strong doubts (no year slider), and every country panel has a "Can the growth figures be trusted?" block: reported GDP against what its night lights suggest, the three signals with sources, and a Mixed reliability label.
  - **Countries tab:** demographics (fertility, immigrant background, new arrivals, net migration, natural change, 65+) and Who governs (president and PM, coalition and opposition, documented ties from Wikidata). Country colouring is **off by default**, with a "Colours" button in the right rail. Countries stay clickable and their card shows the flag.
- **UK:** Census 2021, White British share by council, listed from least to most.
- **Air, sea and bases** (every tab, block "air, sea, airspace and forces" in `app.js`), modelled on what cubasitrep.com advertises but rebuilt from the original public sources. Never read its paid layers or `/api/`.
  - **Aircraft:** adsb.lol through the relay. Silhouette by type (`data/aircraft-types.json`). The panel updates live, with an operator from adsbdb.com (asked only for military and airliner-sized aircraft, so a private owner's name never shows) and a credited Wikipedia picture of the type.
  - **Ships:** Open Waters AIS (ais.openwaters.io), asked **from the browser only**. Its AISHub data may not be redistributed, so never store positions in the repo. Limits: 100 square degrees a question, 20 questions a minute. The credit and "not for navigation" must stay. Entries whose source is `aisstream` are dropped.
  - **Airspace:** red = FAA closures (drone-only ones left out), amber dashes = EASA warnings drawn as country outlines, and FAA warning areas from zoom 5. Full NOTAMs need an FAA NMS login that Pavle would have to request.
  - **Bases and Cuba sites:** bases are rounded navy tiles with an anchor or a jet (`baseIcon`), Cuba sites are dots. US ships that news reports placed near Cuba get a ring and the report's date, for 14 days.
  - **Only craft that broadcast appear.** Warships and combat aircraft often don't.
- **News** (Pavle, 29 Dec 2026, Toronto time): text only, no map. `news-tab.js`, opened by `setTheatre('news')`.
  - **Stories:** everything the map no longer shows, from the same merged list as World and Cuba, plus the S2 Wire and whole articles. Filters: All, Big stories (`top`), Read in full. The top bar search filters it.
  - **Whole articles only where the licence allows it** (see "Republishing articles" below). For the rest the reader shows the short text we already hold, says whose it is (Disclose.tv or the outlet), and links to the original.
  - **Who is behind the outlet:** under every article, from `data/publishers.json`: bias meter (sum of the listed reasons, 0 to 5), political leaning on its own scale, funders with amounts and sources, what is not published, and owners' political gifts. A missing rating reads "Not rated", never Centre. Funder amounts can overlap, so never add them up. The AllSides credit must stay visible.
- **Pin look** (Pavle, 30 Dec 2026: "reset the pins to what they were, the new ones suck"): each kind of report keeps its own look, as before. Ukraine reports = teardrops, geolocations = round badges, units = their insignia, S2 incidents and sites = S2's own symbols, Wire = gold star, news and Cuba reports = cyan square tiles with a count. A single design for all sections (PR #18, `pins.js`) was tried and rejected the same night: do not bring it back.
- **Only the biggest news on the map** (Pavle, 30 Dec 2026): `tools/headline.py` marks at most six stories a day with `top: 1`, by what happened (toll, moves between states, wars, ceasefires), not by who commented. The World map, the briefing's "All" list, the front page and the top stories use only those (`topNews`); the "News" filter, a search and the News tab reach the rest. See what it picks with `python3 tools/headline.py`.
- **Pins only for exact places** (Pavle, 30 Dec 2026): a news story or Wire paragraph gets a pin only when the report names the spot where it happened: a named site (airport, port, air base, nuclear plant) or a town under 100,000 people. Never a country, region, capital or big city. Everything else stays in the feed without a pin, and opening it leaves the map where it is. Rules in `tools/places.py` (`Places.exact`), list of sites in `tools/sites.json` (rebuild by hand with `tools/build_sites.py`). The result is `loc` on each item; `places` are only countries and cities mentioned, for tags and filters. After changing the rules raise `LOC_V` in `build_news.py` so stored items are placed again.
- **Reliability of news** (Pavle, 30 Dec 2026): set by the newsrooms that reported the story, not by the feed it came through. Two or more solid newsrooms = High, one = Good, only Disclose.tv, AF Post or tabloids = Mixed. The `SOLID` list is in `tools/build_alerts.py`; `rate()` there and `newsRel()` in `app.js` must agree, and a story with an alert uses the alert's label. S2 (Wire, incidents, sites) = Good.
- **One entry per story** (Pavle, 30 Dec 2026): `same-story.js` groups reports of one event in the browser and keeps the most solid one; the others are listed under "Also reported". The data files keep every report, because the alerts count outlets. Repeated map points of one event (S2 incidents, Ukraine events on both maps) become one pin that says how many points it stands for. Check changes with `node tools/test_same_story.js`.
- **News bombshells:** a small bar pops up at the top centre for the few events big enough to interrupt (modelled on cubasitrep.com's alert). Rules live in `tools/build_alerts.py`: a first-order event that happened (new front, war, coup, nuclear, leader killed or out, diplomatic break, ceasefire, NATO–Russia clash, attack with 50+ dead, disaster with 200+), two outlets with one established, not an ongoing war and not a repeat. S2 Wire alerts alone only when marked FLASH or IMMEDIATE. Shows for 12 hours after the event, once per device; the bell reopens the last 30 days; Command view tells it at once (see below) and keeps the bar for 5 minutes. Check rule changes with `python3 tools/test_alerts.py` and `python3 tools/build_alerts.py --backtest`.
- **Command view** (`command.js`): the wall display, made to run all day untouched. See its own section below. **While you were away** is a catch-up card shown when you return.

## UX decisions already made (keep them)
- The default date range is **This week**.
- **Layer presets** sit at the top of the Layers tab; the individual switches sit below under "Customize".
  - **World:** Briefing, Threats, Infrastructure, Military, Everything.
  - **Iran:** Strikes, Targets, Energy & shipping, Everything.
- **Right detail panel:** about 400px wide, the **full page height on desktop**.
  - **Header:** shows the clicked pin's own symbol, or the flag for a country.
  - **Text and links:** long text is shown in full, and a **related items** section sits below.
- **The left panel stays put** when the detail panel opens. The user asked to revert the slide-away.
- **Clicking a pin** zooms in and rings it in gold.
- **Front page:** with the left panel closed, the left side shows the main headline, "What just happened" (three newest), counts for the last 7 days and buttons that open the panel. `homeRender()` in `app.js`; the panel's X returns to it. Every item keeps its reliability label and opens its source and details.
- **No country hover highlight.**
- **Bottom bar:** top stories (with a play button), the key figures, and a 14-day bar chart where clicking a day filters the feed. The figures scroll with the wheel, drag or arrow. Hidden on phones.
- **Right rail:** basemap, layer shortcuts, then zoom and full map.
- **Phones:** tabs sit in a bottom bar, the headline is a card above it, and the panel and details open as sheets.
- **Toasts and the colour key:** small glass cards.
- **Visual language:** glass panels over a navy map (Pavle, 30 Dec 2026): the map shows through blurred, a coloured glow drifts across the top, and the detail panel's glow takes the colour of the open story. No pointer or hover effect on the glass itself (Pavle, 30 Dec). The recipe is one block in `app.css` ("glass"), with a solid fallback. Keep small grey text at 4.5:1 or better over the light Economy map. White = selected or the main button. Cyan (`#79d8ee`) = data, news and switches. Amber, green and red are for reliability and event types only. Gold is kept for the logo, the S2 Wire and the ring on a clicked pin.
- **Logo:** a glass and gold eight-pointed Star of Bethlehem. Favicon and app icons are in `icons/`.

## Security in place
- **Content policy:** strict CSP and a referrer policy as meta tags in `index.html`.
  - **When adding a new external fetch:** add its host to `connect-src`.
  - **Limitation:** GitHub Pages can't send the `frame-ancestors` header.
- **Inline handlers:** none. Broken images use `data-err="hide|rm"` with a single capture listener instead.
- **Escaping:** text from data sources goes through `esc()`. URLs go through `escU()`/`safeUrl()`, which allow only http(s). Party colours are checked as hex in both the collector and the browser (`cleanColours`).
- **Flags:** stored on the site in `flags/` (flag-icons, MIT; the licence file is included).
- **Dependabot:** watches the GitHub Actions versions. Its first pull request (setup-python 6 → 7) may still be open.

## Content rules (decided; do not reverse)
- **S2 Domestic Terrorist Organization Tracker:** never imported as a layer. Its entries are libraries, cafés, churches, a mosque, a Jewish centre, League of Women Voters chapters and DSA meeting spots.
  - **What is allowed:** only entries tied to designated terrorist groups, cartels or weapons cases, with a non-social-media news or government source. They show as incidents. At the moment that is one entry: the Irvine FBI raid.
  - **Filters:** political, religious and civic entries are filtered out in `build_s2.py` (the THREAT and POLITICAL regexes).
- **Cultural Crime Tracker:** included, but suspect names and photos are never collected. Names are scrubbed from the notes, and US locations are rounded to about 100 m.
- **PLA layer:** keeps only military sites. Community associations, embassies and businesses are dropped (the CIVIL regex).
- **UK asylum accommodation:** no locations are mapped, only council-level census figures.
- **Blocked sites:** no scraping of sites that are blocked to my tools (Financial Post, National Post) and no workarounds.
- **Who governs:** "Documented ties" are labelled factually (worked for, member of, attended), never as a "globalist bloc".
- **Republishing articles** (`tools/build_articles.py`; checked 29 Dec 2026). Never copy a whole article from a publisher that is not on the first list.
  - **In use:** Meduza (CC BY 4.0, war coverage, no photos), The Conversation (CC BY-ND: unchanged text, author named, its view counter kept, a few topical pieces a day, not the whole feed), Democracy Now! (CC BY-NC-ND 3.0 US, non-commercial), US State Department and White House (public domain), S2 Wire (CC BY-NC-SA 4.0).
  - **Left out:** ProPublica (forbids automated republishing), The New Humanitarian (its site refuses automated requests, 403), Global Voices (its feed times out from GitHub Actions), UN News (asks to be told first), The Guardian (needs a free developer key, and the text may not be stored longer than 24 hours, so it would have to go through the relay).

### Who funds each news source (`data/publishers.json`)
- Hand-kept, no collector. Per outlet: funders (each labelled owner, shareholder, state, licence_fee, grant, donation, subscribers, advertising or commercial), political gifts by owners (kept apart from money to the outlet), leaning, and the reasons behind the bias meter. Every funder and reason carries a link and a year. Where nothing is published, `undisclosed` says so; never estimate.
- After any edit run `python3 tools/check_publishers.py`.
- Leaning comes from AllSides (CC BY-NC 4.0: credit them, non-commercial only). European papers without one use the eurotopics description, placed on the scale by us (`approx: true`). Do not use Ad Fontes or Media Bias/Fact Check ratings, their terms do not allow it. If the app ever makes money, the AllSides ratings and the OpenSecrets donor figures must be licensed or removed.
- Bias points are our own measure: leaning 1 to under 3 = 1, 3 to under 5 = 2, 5 or more = 3; publisher controlled by a state or by the body it reports on = 2; owner or editor with a political role, $1 million or more in recent political gifts, or a record of steering the outlet's politics = 1 (also an outlet that says it promotes a political movement); false, hidden or copied content shown by a court case, settlement, regulator, press council or published investigation = 1, or 2 for large payouts and repeated cases. Public money alone adds nothing. Apply the same rule to every outlet. Readers see these rules as `bias_rules`, a list of plain lines at the top of the file: change both together.
- Refresh about once a year (annual reports, election filings) and when an outlet is sold.

### Command view (`command.js`)

By itself it plays one thing, over and over: **the briefing**, a news report that flies to every place where something happened in the last day (modelled on the briefing at cubasitrep.com, own code and look). Eight more scenes (Ukraine, Iran, Cuba, World, Air and sea, News, Economy, Power) are in the strip at the top when the mouse moves; when one is over, the briefing takes up again. `app.js` creates it with `CommandView({...})`. Scenes are the `SC` list: add one there. `steps(n)` gets a number that counts up each round, so Air and sea, Economy and Power show something else every time.

- **The briefing** (`briefing.js`, `shot()` in `command.js`, `reelStops()` and `reelLayers()` in `app.js`): title card, a world view with the count, then one shot per place: `cross()` flies there, `scr.shot()` writes headline, text, reliability, time and source, the camera drifts on for 9 to 16 seconds depending on the length, the text wipes away. The list is built again from the newest data at the start of every round. The map leans here (`setMaxPitch(60)`); `level()` puts it back flat with north up for every other scene and on leaving.
- **Where something happened** (`Briefing.where`): a pin only when the source gave an exact spot. A headline that names a city, region, sea or country gets a dashed ring or the country's outline and the words "Exact spot not given". Only headlines about an event count, not talk, plans or background after "after"; a country counts only when the event is in it. When unsure it returns null and the story is left out. After changing the word lists or place lists run `node tools/test_briefing.js`.
- **Which places** (`reelStops`): last 24 hours, at most 12 places and 3 from the Ukraine map; when there are fewer than 8, the days before fill it up with their own dates. One story once (`SameStory.group`), one stop per place ("Also here"), and the next stop is preferably far away. Each kind of report keeps its own pin.
- **Changing to another scene:** `turn()` fades the drawing (`body.cut`), holds the map (`M.hold`), swaps the data, moves the camera, then fades in once the layers are ready. Scenes without a map sit on a veil (`body.veil`). Satellite tiles for the next stop are fetched ahead (`warm`), and a coarse world picture lies under the sharp one (`under`), so the ground is never black. A scene that throws is skipped, never left hanging.
- **The cover while it starts:** `shot()` puts the title card over the map (`body.veil`) until the pictures are there. If anything cuts that entrance short (going full screen resizes the window, a bombshell, a key), the next shot makes the entrance again. It must never just fly on, or the text plays over a blank screen. Failed map tiles are asked for again (`mend()` in `basemap.js`).
- **Fresh data without a reload:** `takeFresh()` swaps in whatever the last round brought, in place, once the camera stands still. The page reloads by itself only when a newer app version is out and the browser is not in full screen (a reload would drop full screen); otherwise an Update button appears. It also reloads if the graphics card drops the map, at most every 10 minutes.
- **Bombshells:** a new one is told at once as a shot of its own with a red label, then the briefing goes on with the next place. Its bar waits at the top left for 5 minutes.
- **Hands on:** a click or scroll holds the scene for 90 seconds; Space pauses; arrow keys change place; Exit leaves. Controls hide after 5 seconds.
- **Leaving** puts back the tab, lens, panel and filters the reader had. Nothing the wall shows is saved over them.
- **Rules that hold here too:** a tie keeps its label and is never shown as control, the map credit shows whenever a map does, the ships credit and "not for navigation" stay in Air and sea, the AllSides credit stays in News, ship positions are never stored. Planes and ships are shown only in Air and sea, so the reports stay readable.

### Wars (`wars.js`)
World > **Wars**, beside Events, Economy and Power (Pavle, 2 Jan 2027: three more war maps, without three more tabs). One war at a time: Yemen, Ethiopia & Eritrea, Haiti. Ukraine, Iran and Cuba keep their own tabs.

- **Source:** each war is one Google My Map, read every round by `tools/build_wars.py`, which keeps its layers, colours and icons. `WARS` there says which folder, and which names in it, make one switch; a folder nobody listed comes through under its own name. The viewer page tells when the author last changed the map.
- **To add a war:** an entry in `WARS` (build_wars.py) and one in `TEXT` (wars.js). `TEXT` has the two-line summary, which is written by hand from the linked reports and carries its date: check it when the situation changes.
- **Age is shown:** a map unchanged for more than 30 days gets an amber line with its date. The maps are one person's drawing, so every card says Mixed reliability.
- **Left out on purpose:** pins in another country and, in Yemen's older town list, the places already in the newer one. That older list starts switched off.
- **Havana pins:** the Haiti map also holds pins in the Port of Havana. `build_wars.py` writes them to `data/cuba-pins.json` and the Cuba tab draws them (Pavle, 2 Jan 2027): switch `cu_map`, visible from zoom 14 because they stand metres apart, and listed in the strike's card.
- **Names follow what is happening:** El Salvador's soldiers are in Haiti by agreement with its government, and Ethiopia and Eritrea are not in open war, so neither is called a war between the two.
- Nothing else from World is drawn here; the air, sea, fires and bases switches still work. Test: `node tools/test_wars.js`.

### Satellite photos (`satphoto.js`)
Opening a strike, fire or blast shows recent satellite photos of the spot in its detail panel (Pavle, 2 Jan 2027, from the God's Eye View list): before and after with a slider, and a strip of every day a satellite passed. `satSpot()` in `app.js` decides which items get one.

- **Source:** Copernicus Sentinel-2, 10 m per pixel, read straight from the public AWS bucket `sentinel-cogs` (Element 84): no key, open to browsers, usually there about three hours after the pass. Chosen over NASA GIBS HLS, which is 30 m and two to four days behind. The credit "Contains modified Copernicus Sentinel data [year]" is a condition: keep it visible.
- **How:** one folder listing per month gives the passes, `SCL.tif` says whether the 2 km around the spot were under cloud or snow, `TCI.tif` is the picture. The reader is our own small GeoTIFF code and only fetches the blocks it needs. Nothing is stored in the repo.
- **Which two:** the first clear day after the event and the last clear one before it, at least two days earlier because reports run late, up to 120 days back. The reader can pick any other day. A pass on the day itself is never called "after" unless the exact time is known (NASA heat detections).
- **Honesty:** when cloud hid every pass, or no satellite has passed yet, the panel says so and gives the likely next pass (each satellite returns after ten days). A news or Wire report names a town or a site, so its photo has no ring and says the exact spot is not given. Items without a place get no photo. Live incidents (police calls, alerts) get none either: nothing would show at 10 m.
- **Download:** the 20 m picture comes first, then the 10 m one; phones wait for a tap and get 10 m only when enlarged.
- **Test:** `node tools/test_satphoto.js` (`--live` also reads the real archive).

### Incident feeds (`incidents/`)
Live incidents from open sources as one GeoJSON FeatureCollection (Pavle, 1 Jan 2027: "track more incidents across Toronto/Canada, the United States, and globally"). On the map as **Live incidents** in the World tab's Layers (`LI`, `liLayers`, `liDetail` in `app.js`), off until the reader switches it on; while it is off nothing is read. It is apart from the headline pins and no preset switches it.

- **Pins:** a round badge. Its dark one-colour symbol says what happened (gun = shooting or gun call, burst = explosion, bombing, shelling or air strike); its fill is the severity: grey, yellow, orange, red = low to critical. Emojis were tried on 1 Jan 2027 and dropped the next day (Pavle: "tacky and childish"): do not bring them back. `incidents/icons.js` holds the title rules (`kindOf`, first match wins, never the town's name) and the shapes (Font Awesome Free 6, CC BY 4.0, credit in the Layers note). A dashed ring = only the town is known. Alert areas are outlined from zoom 6. Below zoom 8.5 Toronto's calls are one number. A town-only pin within 60 km of a headline pin is left out.
- **Use:** `createIncidentFeed({onUpdate: c => …}).start()`. `c.features` is the merged list, newest first; `c.sources` says per source when it was last read, how many incidents, and why it failed. Read in the browser, kept in memory only. A new source needs its host in `connect-src`, its `credit` shown, and a line in `LI_SRC`. `tools/bump.sh` stamps the module files.
- **Files:** `types.js` (the schema and its check), `feed.js` (pace, memory, failures, merging), `adapters/*.js` (one per source: `read` fetches, `normalize` only converts). A new source is a new adapter in the list in `index.js`. Test: `node tools/test_incidents.mjs` (`--live` also reads the real sources).
- **Schema:** `properties` has exactly the nine fields Pavle set. What they cannot say sits beside them: `where.precision` (`intersection`, `area`, `city`), `area` (the outline of a weather alert) and `until`. A `city` is not an exact place: never an ordinary pin.
- **No wildfires for now** (Pavle, 2 Jan 2027: "I dont actually really want to track any wildifres for the time being"; also no San Francisco or Seattle feeds). Fire-weather alerts and wildfire evacuations are left out, wildfire stories get no pin or front-page place (still in the News tab), and the NASA heat layer shows only in the Ukraine and Iran tabs, where it is a trace of strikes. To bring them back set `WILDFIRES` to true in `app.js`, `incidents/adapters/nws.js` and `tools/headline.py`. Toronto fire calls are city fires and stay.
- **Pace:** police and weather every 2 minutes, GDELT every 15, only while the page is in view. A source that fails waits longer each time and keeps its last good answer for a while (`dropAfter`).

| Source | State | What to know |
|---|---|---|
| Toronto Police | built | About the last 4 hours of calls, nearest crossing. Republished about every 20 minutes. Browser can read it. The ArcGIS layer `C4S_Public_NoGO` is the live one; `..._TPS_Website` stopped in 2022. Row numbers change at every refresh, so the id is time + type + place. |
| US weather service | built | Extreme and Severe alerts plus civil emergencies. Most have no outline: the point comes from `data/nws-zones.json` (`build_nws_zones.py`, monthly). Child abduction alerts are linked, names are not copied. |
| GDELT | built | The GEO 2.0 API is gone (404) and DOC 2.0 gives no places, so it reads the 15-minute event files from GDELT's bucket. Single entries are often wrong: an event needs 3 outlets with 3 different articles in one town. |
| San Francisco police | declined by Pavle | `data.sf.gov/resource/gnap-fj3t` (the old data.sfgov.org address redirects and fails in browsers). About 10 to 20 minutes behind, nearest crossing. |
| Seattle fire and medical | declined by Pavle | `data.seattle.gov/resource/kzjm-xkqj`, live. |
| Chicago, New York police | not live | Chicago is about a week behind, New York about three months. |
| Toronto fire calls | needs work | `toronto.ca/data/fire/livecad.xml`, live, but closed to browsers and without coordinates (street names, or only a postal area for medical calls). |
| Toronto road closures | needs the collector or the relay | `secure.toronto.ca/opendata/cart/road_restrictions/v3`, has coordinates, closed to browsers. |
| PulsePoint | no | No open API, and its terms forbid storing or re-sharing its incidents. |
| ACLED | no | A free account with a personal address gets totals only, no API; its terms forbid showing its data on one's own dashboard. |

### Public cameras (`cameras.js`, `data/cameras.json`)
Traffic cameras that cities and road agencies publish (Pavle, 2 Jan 2027: "add 1 and 3 those would be most important"). World tab, Layers, off by default, no preset switches it. Dots from far, pins from zoom 11.5. A live incident's card shows the nearest camera and up to two others, also when the layer is off.

- **Pictures are never stored.** The reader's browser asks the operator for one picture when a card is open and again every 2 minutes. Only positions are in the repo (`tools/build_cameras.py`, `cameras.yml`, Wednesdays; a source that fails keeps its last list).
- **When it was taken:** read from the operator's answer for London and California, with a warning above an hour. Toronto and British Columbia do not let a page read it, so the card points to the time stamped on the picture.
- **Nearest camera:** within 2 km of a crossing, or inside an alert's outline (25 km from the pin when it has none). Never for a report that only names a town. The card always says the camera may not show the incident.
- **Only openly published cameras, no keys.** Toronto (OGL Toronto), DriveBC (OGL BC; cameras shown for another owner are left out), Transport for London (its credit line is required), Caltrans (public domain). The credits must stay.
- **Not used:** Ontario 511 (needs a free developer key, which would have to sit behind the relay), Québec 511 (only the positions are open, not the pictures), Florida 511 (personal use only), New York City (its agreement needs checking first), Washington State (allowed with credit, but its list needs a key).
- **Test:** `node tools/test_cameras.js`. `opendata.toronto.ca`, `drivebc.ca` and `cwwp2.dot.ca.gov` are blocked in the cloud session: check those pictures from the built-in browser.

### Power lens (`power.js`, `data/power.json`)
The third lens in the World tab shows documented ties in three views: Map (one G7 leader), Web (one person or body) and Connect two (the chain between two people). It is desktop only: phones hide the button. Command view shows all three views as one scene. `app.js` creates it with `PowerLens({...})`; `powerOn()` says when it owns the page. While its map shows, the map may repeat sideways (world copies on, bounds off) and is restored on leaving.

`data/power.json` is kept by hand. Run `python3 tools/check_power.py` after every edit. Rules:
- Every tie has a source, dates and a reliability label. `to: null` is live, `"?"` means the end is not on record. Recheck live ties: ownership goes stale fast.
- Named people and firms with a documented role, deal, grant or holding only. A shared surname is not a tie. No relatives without a public role, no homes, religion or ethnicity. Same rules for every leader.
- Attending an event (`att`) is shown dotted and never links two people. Bilderberg is "attended" or "organises", never influence.
- Leaked papers go in `docs`, never as a tie: one document, what it says, its date, labelled leaked, never High. No private people or personal details.
- Wording states facts ("worked for", "sits on"), never control. Each view says a tie is not proof of influence.

## Data notes
- **Economy:** IMF World Economic Outlook via the DataMapper API (`/api/v1/<indicator>` returns every country; `/api/v1/indicators` gives the edition, e.g. "October 2026"). The current year is an IMF estimate, later years projections. World Bank fills only series the IMF lacks. US: Treasury Fiscal Data, MTS table 1 (deficit is reported positive; the collector flips it) and Debt to the Penny. World outlines for non-European countries come from world-atlas 50m (`tools/build_geo.py`, coarser tolerance). GDP trust (`tools/build_trust.py`): a credibility check, never a verdict of "fake". Growth from 2013-15 to 2022-24 (3-year means at each end) in VIIRS VNL V2 night lights (Hotham 2026 country sums, pinned commit, doi:10.5281/zenodo.23857868) against IMF real GDP; reference line fitted on democracies only as a reduced major axis (OLS flattens the slope and flags every fast grower). Points: gap ≥1.5 pts a year 1, ≥2.5 2; mostly autocratic since 2013 (V-Dem v2x_regime ≤1 in half the years) +1 when there is a gap; World Bank SPI < 50 +1. 3+ Strong doubts, 2 Some doubts. Countries under 1 million people or with little light are not rated. The gap is rounded to one decimal before scoring so the badge matches the number shown. Sources come from raw.githubusercontent.com (V-Dem's vdemdata package via pyreadr, worldbank/SPI). Not used yet: GDP revision history (no free archive of past WEO editions by API).
- **S2 Underground data:** licence CC BY-NC-SA 4.0, fine for personal, non-commercial use with credit.
  - **Quality:** dates are often wrong. Future dates show as "date unclear". Where S2 typed the month after its linked X post was published (same day, one month out), `build_s2.py` corrects the month and keeps the typed day in `dt`, which the detail panel shows. Test: `python3 tools/test_s2_dates.py`. Many entries rest on a single X post.
- **The Wire:** comes from S2's Obsidian Publish site.
  - **Endpoints:** the file list is `https://publish-01.obsidian.md/cache/36dbce946d96b0d624ab0a49432efd3e`; files are fetched from `/access/<site>/<path>`.
  - **Parsing:** each report is split into its regional paragraphs and analyst comments, and each paragraph is placed through a gazetteer (`build_wire.py`).
- **Retired:** UKMTO (replaced by S2), earthquakes (replaced by incidents), governors and premiers on the map, and the "International alliance" field.

## Open ideas the user has not picked yet
1. Group nearby pins into numbered bubbles at low zoom.
2. Fade older items: today bright, older dim.
3. A phone "Today" home screen: the top 3 items per tab, the latest Wire summary, and what changed.
4. Watch zones: a circle around home or work with a quiet incident count.
5. Data freshness: a status menu showing when each source last updated.
6. Air and sea extras: replay of the last days, ships matched to the US sanctions list, CSV export.
