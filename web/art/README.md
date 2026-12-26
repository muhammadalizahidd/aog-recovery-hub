# Where the pictures come from

Every aircraft picture on the site is rendered from the 3D model in this folder. No photographs, stock images or image generators are used. The aircraft type (SJ-200), its paint and its registration (N0472R) are fictional.

- `aircraft.ts` builds and paints the aircraft.
- `stage.ts` holds the scene: the wet stand at night, the see-through view and the dawn sky.
- `index.html` renders one picture. The page title changes to `ready` when it is done, and `window.file` holds the image.

This folder is not part of the website build. Only the finished files in `public/img` are.

## Make a picture again

Run `npx vite --port 5199` in `web/`, then open `http://localhost:5199/art/index.html?` followed by one of these:

| File | Settings |
| --- | --- |
| `stand.webp` | `w=2000&h=1250&passes=20&quality=.8` |
| `stand-skin.webp` | `w=1400&h=875&passes=6&xray=1&show=jet&quality=.6` |
| `stand-phone.webp` | `w=900&h=2000&passes=16&quality=.8` |
| `stand-phone-skin.webp` | `w=900&h=2000&passes=6&xray=1&show=jet&quality=.6` |
| `gate.webp` | `w=1800&h=1125&passes=20&stand=1&quality=.8` |
| `dawn.webp` | `w=1800&h=1125&passes=8&leave=1&show=back&quality=.95` |
| `dawn-jet.webp` | `w=1800&h=1125&passes=10&leave=1&show=jet&quality=.84` |

The second theme has its own set in `public/img/navy`. Add `&theme=navy` to the same settings.

If a graphics driver stalls, start Chrome with `--use-angle=swiftshader --enable-unsafe-swiftshader`. Each picture then takes up to a minute. Make them one at a time.

To look at the aircraft from another side, add `cam=` with the eye, the target and the lens, for example `cam=6,0,-45,8,0,0,17`.

If the camera or the aircraft moves, render `stand` and `stand-skin` together, and read `window.valve` for the new position of the valve label in `src/landing/landing.css`.
