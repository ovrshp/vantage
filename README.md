# Vantage — Russia–Ukraine geomonitor (prototype)

## Open it
1. Unzip the folder anywhere.
2. Double-click `index.html`. It opens in your browser and flies into the theatre.
3. If the map stays blank, run the small local server instead:
   - Mac: double-click `Start Vantage (Mac).command` (first time: right-click > Open)
   - Windows: double-click `Start Vantage (Windows).bat` (needs Python installed)
   Then use http://localhost:8642



## Controls
- Satellite / Map: switch the basemap
- Click any pin or report to open its details, date and source links
- Left/right arrows step through reports, Esc closes, / searches
- Fortification lines: switch on in the panel, then zoom in to see trenches

## Updating the map data
The app reads `data/data.js`, built from the Google My Maps KML.
To pull the latest version of the source map:

    pip install pillow   (once)
    python3 tools/build_data.py

(Downloads the live map from Google and rebuilds the data files.)
Next step: this runs automatically on a schedule once the app is hosted on Vercel.

## Keys
The map needs no key. `config.js` holds a Google Maps Demo Key used only by the
"View in 3D" close-up; it has a daily limit.

## Credits
Map: MapLibre GL, OpenFreeMap, OpenMapTiles, OpenStreetMap contributors. Satellite: EOxCloudless by EOX
(contains modified Copernicus Sentinel data), free for non-commercial use.
Event data: "Russo - Ukrainian War Frontlines" Google My Map and its author.
Fortification overlays credited by the author to @Playfra0, @projectowlosint and @clement_molin.
Get their permission before charging for access.
