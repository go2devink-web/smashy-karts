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
