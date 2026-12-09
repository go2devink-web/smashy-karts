# Smashy Karts

A fast, silly 3D kart battle arena that runs in your web browser. You and up to seven computer rivals tear around a walled arena, grab weapon crates, and try to smash each other into scrap. First kart to **20 smashes** wins, or whoever is ahead when the **3-minute** clock runs out.

Inspired by Smash Karts. Everything is built from simple shapes and code: no downloaded art packs, no audio files, no build tools.

**Play it online:** https://smashy-karts.smashy-karts.workers.dev

## Run it

You need [Node.js](https://nodejs.org) installed (version 18 or newer).

```bash
npm start
```

Then open **http://localhost:5173** in a browser (Chrome, Edge, Firefox or Safari). Press `Ctrl+C` in the terminal to stop the server.

No `npm install` step is needed: there are no dependencies to download.

## Controls

| Action | Keyboard | Other |
| --- | --- | --- |
| Drive | `W` `A` `S` `D` or arrow keys | Left thumbstick on touch, gamepad stick |
| Shoot | `Space` | Left mouse button, fire button on touch, gamepad A |
| Boost | `Shift` | Boost button on touch, gamepad triggers |
| Pause | `Esc` or `P` | Pause button in the HUD |
| Mute | `M` | Speaker button in the HUD |
| Restart (after match) | `R` | "Play again" button |

Phones and tablets get an on-screen joystick plus fire and boost buttons automatically.

## What's in the game

- **8-kart arena** - you plus 3, 5 or 7 bots, on a raised arena with ramps, a climbable center platform, walls and props.
- **Three bot difficulties** - CHILL, NORMAL and INSANE change reaction time, aim accuracy, range, throttle, and how often bots boost or grab crates.
- **Weapon crates** - floating boxes respawn around the arena. Most give a random weapon; some repair 35 armor instead.
- **Five weapons** - Blaster (default, infinite ammo), Boomstick shotgun, Minigun, homing Rockets and drop-behind Mines. Each has its own ammo, cooldown, damage and sound.
- **Health and respawn** - 100 armor per kart. At zero you explode, the killer scores a smash, and you respawn after a short countdown with brief invulnerability.
- **Match rules** - first to 20 smashes, or highest score after 3 minutes. Kill feed, kill-streak callouts and an end-of-match scoreboard.
- **HUD** - health and boost bars, weapon/ammo panel, crosshair and hit markers, timer, live scoreboard, rotating minimap, damage vignette.
- **Synthesized audio** - engine hum, shots, explosions, pickups and a looping music track, all generated live with the Web Audio API (no audio files).
- **Touch and gamepad support**, pause on tab switch, and a `?lowfx` URL flag that turns off shadows and lowers resolution for weaker devices.

## How it works (short technical bit)

- **Three.js, vendored locally.** The 3D library lives in `vendor/` as plain ES modules, so the game loads offline and needs no bundler, npm install or build step.
- **Static files + a tiny server.** `server.js` is a small Node HTTP server that serves `index.html`, `css/`, `js/` and `vendor/` with the right content types. Any static file server would work; this one just avoids CORS issues.
- **Custom arcade physics.** Karts use a simple velocity/yaw model with acceleration, grip, drift, boost and gravity. Ground height comes from raycasts against the arena meshes, which makes ramps and jumps work without a full physics engine.
- **Bots.** Each bot is a small state machine: pick the nearest enemy, orbit and strafe, lead its aim with a difficulty-based jitter, dodge, reverse when stuck, and detour to crates when it needs a weapon or health.
- **Rendering and effects.** One scene, a follow camera, low-poly meshes, a shader sky, particles and additive-blended projectiles. The HUD is plain HTML and CSS on top of the canvas; the minimap is a 2D canvas.
- **Audio.** `js/audio.js` builds oscillators, noise buffers and filters at runtime for every sound effect, the engine loop and the music bed. The mute setting is saved in `localStorage`.

## Project structure

```
index.html          menu, HUD and overlays
css/style.css       all UI styling
server.js           tiny static file server (npm start)
js/main.js          boot, game loop, camera, input, match flow
js/kart.js          kart model, arcade physics, health, weapons
js/weapons.js       bullets, rockets, mines, crates
js/ai.js            computer opponents and difficulty tuning
js/arena.js         arena geometry, props, spawn points, raycast ground
js/fx.js            pooled particle effects
js/audio.js         synthesized Web Audio sound and music
js/ui.js            DOM HUD, menus, kill feed, minimap
vendor/             local copy of Three.js
```

## Status

The game is playable end-to-end: menu, countdown, combat, pickups, respawns, pause, match end and restart. It runs locally; there is no online multiplayer or live server component.

Next ideas: online multiplayer, extra arenas, more power-ups, a local stats/leaderboard screen, and a Cloudflare Pages deploy for a public link.
