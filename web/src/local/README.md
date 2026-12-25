# The app without a server

Netlify serves files only. For that build (`npm run build:static`) the code in `server/src` is bundled into the page and runs in the browser tab, with PGlite as the database. The server code itself is not changed or copied: `vite.config.ts` swaps the few Node packages it imports for the small stand-ins in this folder.

- `index.js` starts the database and answers `/api` requests.
- `express.js` is the part of Express that `server/src/app.js` uses.
- `node.js` stands in for Node's `fs`, `path`, `url`, `util` and `crypto`, and for `pg` and the AI client, which are never used here.
- `none.js` replaces all of this in the normal build.

The password and token helpers in `node.js` are not secure. They do not need to be: all the data is synthetic and stays in the visitor's own tab.
