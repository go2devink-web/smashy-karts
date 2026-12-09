# Worklog

## 2026-12-09 - Built Smashy Karts end-to-end

Built the whole browser game in one session: a raised 3D arena with ramps,
walls and spawn points; eight karts with arcade driving (acceleration, steering,
drift, boost, gravity and raycast ground/jump handling); five weapons
(Blaster, Boomstick, Minigun, homing Rockets, Mines) with projectile collisions,
splash damage and pickup crates; bots with three difficulty profiles that
target, orbit, dodge, unstick themselves and detour for loot; health, death,
respawn and smash scoring; full match flow (menu, countdown, first-to-20 or
3-minute timer, pause, game-over scoreboard, restart); HUD with health/boost
bars, weapon panel, scoreboard, kill feed, minimap, hit markers and toasts;
synthesized Web Audio SFX and music with a persisted mute; and keyboard, mouse,
gamepad and touch controls.

Verified by running the local server and driving the game in a headless browser
across menu, driving, combat, pause and game-over states, plus the smoke and
combat scripts under `scripts/`. No live deploy - it runs locally via
`npm start` at http://localhost:5173.

Next: online multiplayer, extra arenas, power-ups, a local stats screen, and a
Cloudflare Pages deploy for a public link.

## 2026-12-09 - Live deploy and final polish

Fixed the bot fire logic (reaction timer could lock up behind a tiny negative
value), so bots now actively fight and score. Tightened the chase camera, raised
the floating center ornament out of the driving view, and shipped a full UI
polish pass (menu, HUD, pause, results, mobile layout).

Deployed the static site to Cloudflare Workers (static assets) at
https://smashy-karts.smashy-karts.workers.dev and updated the README with the
live link and deploy commands.

Next: online multiplayer, more arenas, more power-ups.


## 2026-12-09 - UI polish pass (arcade shell)

Refined `css/style.css` only (plus three decorative menu spans in `index.html`):
stronger menu hierarchy with an animated grid, scanlines and floating bokeh,
shimmering logo and play button, framed HUD panels (minimap corners, match-time
label, standings header, weapon label), segmented health bar above the red ghost
layer, flowing boost stripes, card-styled respawn overlay, and tighter pause /
results cards with scroll safety at short heights. Added responsive rules for
1366x768, phones and short landscape touch screens, plus a reduced-motion
fallback. No JS changes.

Next: visual QA on a real device, then Cloudflare Pages deploy.
