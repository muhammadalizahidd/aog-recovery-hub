# The app without a server

Netlify serves files only. For that build (`npm run build:static`) the code in `server/src` is bundled into the page and runs in the browser, with PGlite as the database. The server code itself is not changed or copied: `vite.config.ts` swaps the few Node packages it imports for the small stand-ins in this folder.

- `lazy.js` downloads all of this when something first asks for data, so the front page stays light.
- `snapshot.js` runs during the build. It makes a copy of the empty database with the migrations applied, which opens much faster than a new one.
- `index.js` starts the database and answers `/api` requests. After each change it saves a copy, and it tells other open tabs to read it again.
- `storage.js` keeps that copy in the browser's IndexedDB, so it is still there after the browser is closed.
- `express.js` is the part of Express that `server/src/app.js` uses.
- `node.js` stands in for Node's `fs`, `path`, `url`, `util` and `crypto`, and for `pg` and the AI client, which are never used here.
- `none.js` replaces all of this in the normal build.

Each visitor has their own copy of the data. For several people to share incidents, run the server with a `DATABASE_URL`.

The password and token helpers in `node.js` are not secure. They do not need to be: all the data is synthetic and stays in the visitor's own browser.
