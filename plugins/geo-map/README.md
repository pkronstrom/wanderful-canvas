# Map, a plugin for Wanderful

Places and routes on a map, kept in an ordinary GeoJSON file on the canvas.

```bash
bun install && bun build.ts
wanderful plugin add .      # or Settings, Plugins, in the app
```

It works without network: pins by click or coordinates, order, and estimates in straight lines. In Settings, Plugins you
can allow one by one: search (Nominatim), map pictures (OpenStreetMap) and directions. Directions need the address of an
OSRM service of yours, such as `http://127.0.0.1:5000/route/v1/{mode}/{from};{to}?overview=full&geometries=geojson`. An
OSRM service often knows only one way to travel.

`bun test` checks the data and the route, and that `dist/` was built from `src/`. `src/plan.ts` holds them and `src/main.ts` the screen.
