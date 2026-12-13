# I Want My Pencil Back ✏️

A stylised low-poly 3D browser game. You get so stressed in a maths test that you hurl your pencil through the classroom window… it flies around the moon and lands in a huge field of long grass. Your teacher says: **"You have to go get that. NOW."**

Drive to the field, pluck grass to find your pencil, sell the grass and buy better gear to find it faster.

- **Models** (`public/models/v2/`, meshopt-compressed GLBs):
  - Generated with **Hyper3D Rodin**: student, teacher and two classmates (rigged + animated by Rodin: idle, walk, run, sitting, throw, pick-up, joyful jump, sad idle, pointing, wrist-tap), pencil, desk, chair, school, fence, and every Garden Shop item (gloves, backpack, sneakers, rake, metal detector, huge sack, premium grass deal, ride-on mower, wheelbarrow, coin).
  - Made by the game's owner: the car, the shop stall + sell cart (painted per region for the game), and the nature pack (trees, pines, dead tree, bushes, flowers, grass tufts, rocks, stumps, logs, hay, mushrooms, pond, scarecrow, signpost, bird, butterfly, moon).
  - `public/models/world.glb` (Higgsfield 3D Jutsu): classroom shell and the instanced field grass blade.
- **Shop icons**: rendered from the generated 3D items (`public/icons/`)
- **Voices, sound effects & music**: ElevenLabs (`public/audio`)
- **Engine**: three.js + Vite, runs in any modern browser on desktop, iPad and phones

## Controls
| | Desktop | Touch |
|---|---|---|
| Walk | WASD / arrows | drag anywhere |
| Pluck | Click / Space / F | tap (hold still to keep plucking) |
| Turn camera | Q / E | – |
| Drive | W/S + A/D | hold to drive, drag left/right to steer, drag down to brake |
| Skip cinematic | Esc | double-tap |
| Pause | Esc / menu button | menu button |

## Develop
```bash
npm install
npm run dev
npm run build   # outputs to dist/
```
