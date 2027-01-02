# Map, a plugin for Wanderful

Places and routes on a map, kept in an ordinary GeoJSON file on the canvas. It also shows GPX files.

```bash
bun install && bun build.ts
wanderful plugin add .      # or Settings, Plugins, in the app
```

⌘Z or Ctrl+Z in full screen takes back a change to the places or the route, and with Shift it comes back.

It works without network: pins by click or coordinates, order, and estimates in straight lines. With it, places are searched with Nominatim,
streets come from OpenStreetMap, and directions from the public service of FOSSGIS, for car, bike and foot. That one is for light use, and
takes at most one request a second. The map asks no faster than that, and names OpenStreetMap wherever it draws these directions. These
services learn what you search for, which area you look at, and where your stops are.

Agents can put a map on the canvas and change it, as the GeoJSON file that it is. `agents` in `plugin.json` tells them the form.

Agents also get both kinds of files in words: the stops in their order, how far apart they are, the other places, and for a recording its distance,
climb and time. Coordinates are left out there. An agent that needs them, or wants to change the map, reads the file itself. `src/read.ts` does this.

## GPX files

Tracks from watches, bike computers and hiking apps, planned routes and marked places, with distance, climb, descent, highest and
lowest point, time and moving time. Point at the heights, or use the arrow keys there, to see the place on the map. When a file has
several tracks, such as one for each day, each can be looked at alone. Without tracks, the routes are measured.

A GPX file is only read, never changed: `readOnly` in `plugin.json` says so, and Wanderful refuses any save. Nothing in it is run or fetched.
One that ends in the middle shows what is there. It can have up to 20 MB, which is about 190,000 points. A larger one is shown as a plain
file. GeoJSON files, which can be changed here, can have 1.5 MB.

How it is measured:

- **Climb.** A device is wrong about the height by some metres at every point, and adding all of that up can give many times the real climb.
  So each height is first averaged with the points up to 30 m before and after it, and with the next two on each side when they are within
  150 m. Then a way up or down counts once it is 5 m or more. On a made-up walk with 530 m of climb and noise of 3 m, adding up every step
  gives more than 10,000 m, and this gives between 500 and 525 m. Bumps of less than 5 m are left out, sharp tops are rounded off, and a device
  whose height drifts slowly by more than 5 m still adds to it. Other apps count in other ways, so their numbers differ.
- **Highest and lowest** come from the same averaged heights as the picture.
- **Distance** is along the ground, without the way between two recordings. Planned routes are straight lines between their points.
- **Moving time** leaves out where less than 0.25 m a second was made over about 20 seconds. **Time** has the rests in it, but not the nights
  between two tracks.
- Very long tracks are drawn with fewer points, but measured with all of them.

`bun test` checks the data and the route, and that `dist/` was built from `src/`. `src/plan.ts`
holds them and `src/main.ts` the screen. For GPX these are `src/gpx.ts` and `src/track.ts`.
