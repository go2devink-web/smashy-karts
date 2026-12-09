import * as THREE from '../vendor/three.module.js';
import { createArena, ARENA } from './arena.js';
import { Kart, KART_DEFS } from './kart.js';
import { ProjectileManager, PickupManager } from './weapons.js';
import { Bot } from './ai.js';
import { FX } from './fx.js';
import { AudioEngine } from './audio.js';
import { UI } from './ui.js';
import { clamp, lerp, rand, angleDiff, pick } from './utils.js';

const ZERO_INPUT = { throttle: 0, steer: 0, boost: false, fire: false };

/* ═══════════════════════════════════════════
   INPUT
   ═══════════════════════════════════════════ */
class Input {
  constructor(game) {
    this.game = game;
    this.keys = new Set();
    this.mouseFire = false;
    this.touchSteer = 0;
    this.touchThrottle = 0;
    this.touchFire = false;
    this.touchBoost = false;
    this.joyPointer = null;
    this.joyCenter = { x: 0, y: 0 };
    this.usesTouch = window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window;

    this.bindKeyboard();
    this.bindMouse();
    if (this.usesTouch) this.bindTouch();
    window.addEventListener('blur', () => this.keys.clear());
  }

  bindKeyboard() {
    window.addEventListener('keydown', (e) => {
      const code = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight'].includes(code)) {
        e.preventDefault();
      }
      if (e.repeat) return;
      this.keys.add(code);
      if (code === 'Escape') { this.game.togglePause(); return; }
      if (code === 'KeyM') { this.game.ui.toggleMute(); return; }
      if (code === 'KeyP') { this.game.togglePause(); return; }
      if (code === 'KeyR' && (this.game.state === 'over')) { this.game.restartMatch(); }
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
  }

  bindMouse() {
    const canvas = this.game.renderer.domElement;
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return;
      if (e.button === 0) this.mouseFire = true;
    });
    window.addEventListener('pointerup', (e) => {
      if (e.pointerType === 'touch') return;
      if (e.button === 0) this.mouseFire = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  bindTouch() {
    const tc = document.getElementById('touch-controls');
    tc.classList.remove('hidden');
    const base = document.getElementById('joy-base');
    const knob = document.getElementById('joy-knob');
    const fire = document.getElementById('touch-fire');
    const boost = document.getElementById('touch-boost');
    const R = 46;

    const setKnob = (x, y) => {
      knob.style.transform = `translate(${x}px, ${y}px)`;
    };

    base.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.joyPointer = e.pointerId;
      base.setPointerCapture(e.pointerId);
      const rect = base.getBoundingClientRect();
      this.joyCenter = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      this.updateJoy(e.clientX, e.clientY, R, setKnob);
    });
    base.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.joyPointer) return;
      this.updateJoy(e.clientX, e.clientY, R, setKnob);
    });
    const endJoy = (e) => {
      if (e.pointerId !== this.joyPointer) return;
      this.joyPointer = null;
      this.touchSteer = 0;
      this.touchThrottle = 0;
      setKnob(0, 0);
    };
    base.addEventListener('pointerup', endJoy);
    base.addEventListener('pointercancel', endJoy);

    const hold = (el, on, off) => {
      el.addEventListener('pointerdown', (e) => { e.preventDefault(); on(); el.setPointerCapture(e.pointerId); });
      el.addEventListener('pointerup', (e) => { e.preventDefault(); off(); });
      el.addEventListener('pointercancel', off);
      el.addEventListener('pointerleave', (e) => { if (e.buttons === 0) off(); });
    };
    hold(fire, () => { this.touchFire = true; }, () => { this.touchFire = false; });
    hold(boost, () => { this.touchBoost = true; }, () => { this.touchBoost = false; });
  }

  updateJoy(cx, cy, R, setKnob) {
    let dx = cx - this.joyCenter.x;
    let dy = cy - this.joyCenter.y;
    const len = Math.hypot(dx, dy);
    if (len > R) { dx = (dx / len) * R; dy = (dy / len) * R; }
    setKnob(dx, dy);
    this.touchSteer = clamp(-dx / R, -1, 1) * 1.15;
    this.touchThrottle = clamp(-dy / R, -1, 1) * 1.15;
  }

  down(...codes) {
    return codes.some((c) => this.keys.has(c));
  }

  getPlayerInput() {
    let throttle = 0;
    let steer = 0;
    if (this.down('KeyW', 'ArrowUp')) throttle += 1;
    if (this.down('KeyS', 'ArrowDown')) throttle -= 1;
    if (this.down('KeyA', 'ArrowLeft')) steer += 1;
    if (this.down('KeyD', 'ArrowRight')) steer -= 1;

    throttle += this.touchThrottle;
    steer += this.touchSteer;

    let fire = this.down('Space') || this.mouseFire || this.touchFire;
    let boost = this.down('ShiftLeft', 'ShiftRight') || this.touchBoost;

    // gamepad
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of pads) {
      if (!gp || !gp.connected) continue;
      const ax = gp.axes[0] || 0;
      const ay = gp.axes[1] || 0;
      if (Math.abs(ax) > 0.18) steer += -ax;
      if (Math.abs(ay) > 0.18) throttle += -ay;
      if (gp.buttons[0]?.pressed) fire = true;
      if (gp.buttons[7]?.pressed || gp.buttons[6]?.pressed) boost = true;
      break;
    }

    return {
      throttle: clamp(throttle, -1, 1),
      steer: clamp(steer, -1, 1),
      boost,
      fire,
    };
  }
}

/* ═══════════════════════════════════════════
   GAME
   ═══════════════════════════════════════════ */
class Game {
  constructor() {
    this.lowFx = new URLSearchParams(window.location.search).has('lowfx');
    this.renderer = new THREE.WebGLRenderer({ antialias: !this.lowFx, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(this.lowFx ? 0.55 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = !this.lowFx;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    document.getElementById('game-root').appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xcfe0f5, 170, 460);
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 900);
    this.camera.position.set(0, 32, 52);

    this.clock = new THREE.Clock();
    this.elapsed = 0;
    this.state = 'menu';
    this.arenaHalf = ARENA.half;
    this.bounds = ARENA.half - 2.4;
    this.scoreLimit = 20;
    this.timeLimit = 180;
    this.matchTime = this.timeLimit;
    this.pendingEnd = 0;
    this.pendingReason = 'score';
    this.shakeAmt = 0;
    this.hudTimer = 0;
    this.demoReset = 0;
    this.settings = { name: 'Rookie', bots: 5, difficulty: 'normal' };
    this.prevBoost = false;
    this.deathPos = new THREE.Vector3();

    this.setupEnvironment();

    this.arena = createArena(this.scene);
    for (const m of this.arena.ground) {
      m.receiveShadow = true;
      if (!m.material) continue;
      m.material.side = THREE.FrontSide;
    }

    this.raycaster = new THREE.Raycaster();
    this.raycaster.far = 160;
    this._rayOrigin = new THREE.Vector3();
    this._rayDir = new THREE.Vector3(0, -1, 0);

    this.fx = new FX(this.scene);
    this.audio = new AudioEngine();
    this.pickups = new PickupManager(this);
    this.projectiles = new ProjectileManager(this);
    this.karts = [];
    this.bots = [];
    this.player = null;

    this.ui = new UI(this);
    this.input = new Input(this);

    this.camPos = new THREE.Vector3(0, 34, 50);
    this.camLook = new THREE.Vector3(0, 2, 0);
    this._camTarget = new THREE.Vector3();
    this._lookTarget = new THREE.Vector3();
    this._fwd = new THREE.Vector3();
    this.orbitAngle = 0;

    window.addEventListener('resize', () => this.onResize());
    window.addEventListener('pointerdown', () => this.audio.init(), { capture: true });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'playing') this.togglePause(true);
    });

    this.startDemo();
    this.ui.hideLoading();
    this.animate();

    // handy for debugging / automated checks
    window.__game = this;
  }

  /* ────────── environment ────────── */
  setupEnvironment() {
    this.scene.background = new THREE.Color(0x9ec9ff);

    const skyGeo = new THREE.SphereGeometry(520, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x3d7ce0) },
        midColor: { value: new THREE.Color(0x9fd0ff) },
        bottomColor: { value: new THREE.Color(0xffd7a8) },
      },
      vertexShader: `
        varying vec3 vWorld;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorld = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: `
        uniform vec3 topColor; uniform vec3 midColor; uniform vec3 bottomColor;
        varying vec3 vWorld;
        void main() {
          float h = normalize(vWorld).y;
          vec3 c = mix(bottomColor, midColor, smoothstep(-0.08, 0.18, h));
          c = mix(c, topColor, smoothstep(0.12, 0.62, h));
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.sky = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(this.sky);

    // sun
    const sunCanvas = document.createElement('canvas');
    sunCanvas.width = sunCanvas.height = 256;
    const sctx = sunCanvas.getContext('2d');
    const grad = sctx.createRadialGradient(128, 128, 4, 128, 128, 128);
    grad.addColorStop(0, 'rgba(255,255,240,1)');
    grad.addColorStop(0.22, 'rgba(255,245,190,0.95)');
    grad.addColorStop(0.5, 'rgba(255,210,120,0.35)');
    grad.addColorStop(1, 'rgba(255,190,90,0)');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 256, 256);
    const sunTex = new THREE.CanvasTexture(sunCanvas);
    sunTex.colorSpace = THREE.SRGBColorSpace;
    const sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: sunTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    sun.scale.set(150, 150, 1);
    sun.position.set(-190, 150, -300);
    this.scene.add(sun);

    // clouds
    const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, emissive: 0xdfe9ff, emissiveIntensity: 0.15, fog: false });
    const cloudGeo = new THREE.SphereGeometry(1, 8, 6);
    this.clouds = new THREE.Group();
    for (let i = 0; i < 9; i++) {
      const cloud = new THREE.Group();
      const n = 3 + Math.floor(Math.random() * 4);
      for (let j = 0; j < n; j++) {
        const puff = new THREE.Mesh(cloudGeo, cloudMat);
        puff.position.set(rand(-11, 11), rand(-2, 2), rand(-5, 5));
        puff.scale.set(rand(6, 12), rand(4, 7), rand(5, 9));
        cloud.add(puff);
      }
      const ang = (i / 9) * Math.PI * 2 + rand(-0.2, 0.2);
      const r = rand(210, 300);
      cloud.position.set(Math.cos(ang) * r, rand(55, 95), Math.sin(ang) * r);
      cloud.rotation.y = -ang;
      this.clouds.add(cloud);
    }
    this.scene.add(this.clouds);

    // lights
    this.scene.add(new THREE.HemisphereLight(0xcbe6ff, 0x6a4a8a, 1.35));
    const sunLight = new THREE.DirectionalLight(0xfff1cf, 2.4);
    sunLight.position.set(55, 90, 30);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.left = -80;
    sunLight.shadow.camera.right = 80;
    sunLight.shadow.camera.top = 80;
    sunLight.shadow.camera.bottom = -80;
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 260;
    sunLight.shadow.bias = -0.0006;
    sunLight.shadow.normalBias = 0.03;
    this.scene.add(sunLight);
    this.scene.add(sunLight.target);
    const fill = new THREE.DirectionalLight(0x9db8ff, 0.55);
    fill.position.set(-60, 40, -50);
    this.scene.add(fill);
  }

  /* ────────── ground ────────── */
  getGroundHeight(x, z) {
    this._rayOrigin.set(x, 70, z);
    this.raycaster.set(this._rayOrigin, this._rayDir);
    const hits = this.raycaster.intersectObjects(this.arena.ground, false);
    if (hits && hits.length) return hits[0].point.y;
    return 0;
  }

  /* ────────── match lifecycle ────────── */
  startDemo() {
    this.clearMatch();
    this.state = 'menu';
    const spawns = this.shuffleSpawns();
    for (let i = 0; i < 6; i++) {
      const def = KART_DEFS[(i + 1) % KART_DEFS.length];
      const kart = new Kart(this, {
        name: def.name,
        colorIndex: (i + 1) % KART_DEFS.length,
        isPlayer: false,
        spawn: spawns[i % spawns.length],
        skill: 1,
      });
      this.karts.push(kart);
      this.bots.push(new Bot(this, kart, i % 3 === 2 ? 'hard' : 'normal'));
    }
    this.pickups.reset();
    this.ui.showMenu();
    this.ui.hideRespawn();
    this.prevBoost = false;
  }

  startMatch(settings) {
    this.settings = { ...this.settings, ...settings };
    this.clearMatch();
    this.state = 'countdown';
    this.countdownTime = 3.55;
    this.lastCount = 99;
    this.matchTime = this.timeLimit;
    this.pendingEnd = 0;
    this.demoReset = 0;
    this.shakeAmt = 0;
    this.prevBoost = false;
    this.elapsedMatch = 0;

    const spawns = this.shuffleSpawns();
    const player = new Kart(this, {
      name: this.settings.name,
      colorIndex: 0,
      isPlayer: true,
      spawn: spawns[0],
      skill: 1,
    });
    this.player = player;
    this.karts.push(player);

    const botCount = clamp(this.settings.bots, 1, 7);
    for (let i = 0; i < botCount; i++) {
      const ci = (i + 1) % KART_DEFS.length;
      const def = KART_DEFS[ci];
      const kart = new Kart(this, {
        name: def.name,
        colorIndex: ci,
        isPlayer: false,
        spawn: spawns[(i + 1) % spawns.length],
        skill: 1,
      });
      this.karts.push(kart);
      this.bots.push(new Bot(this, kart, this.settings.difficulty));
    }

    this.pickups.reset();
    this.projectiles.clear();
    this.ui.showHUD();
    this.ui.setHealth(100, 100);
    this.ui.setWeapon('blaster', Infinity);
    this.ui.setBoost(1);
    this.ui.setTimer(this.matchTime);
    this.ui.updateScoreboard(this.karts);
    this.ui.hideRespawn();
    this.ui.el.killfeed.innerHTML = '';
    this.ui.streak('');
    this.snapCamera();

    this.audio.init();
    this.audio.startEngine();
    this.audio.startMusic();
    this.audio.sfx('countdown', { index: 0 });
    this.ui.countdown('READY?', '#ffffff');
  }

  restartMatch() {
    this.startMatch(this.settings);
  }

  quitToMenu() {
    this.audio.stopEngine();
    this.audio.stopMusic();
    this.startDemo();
    this.snapCamera();
  }

  clearMatch() {
    for (const k of this.karts) {
      this.scene.remove(k.mesh);
      k.tagTexture?.dispose();
      k.tagSprite?.material?.dispose();
    }
    this.karts = [];
    this.bots = [];
    this.player = null;
    this.projectiles.clear();
    this.pickups.clear();
    this.ui?.hideRespawn();
  }

  shuffleSpawns() {
    const arr = [...this.arena.spawnPoints];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  pickSpawn(kart) {
    const spawns = this.arena.spawnPoints;
    let best = spawns[0];
    let bestScore = -Infinity;
    for (const sp of spawns) {
      let minD = Infinity;
      for (const k of this.karts) {
        if (!k.alive || k === kart) continue;
        const d = Math.hypot(k.pos.x - sp.x, k.pos.z - sp.z);
        if (d < minD) minD = d;
      }
      const score = minD + Math.random() * 6;
      if (score > bestScore) { bestScore = score; best = sp; }
    }
    return best;
  }

  respawnKart(kart) {
    if (this.state !== 'playing') { kart.respawnTimer = 0.5; return; }
    const sp = this.pickSpawn(kart);
    kart.respawn(sp);
    if (kart === this.player) this.snapCamera();
  }

  /* ────────── combat events ────────── */
  onKartDeath(victim, source) {
    const killer = source && source !== victim ? source : null;
    if (killer) {
      killer.score++;
      killer.killStreak = (killer.killStreak || 0) + 1;
      if (killer.isPlayer) {
        this.ui.hitmarker(true);
        if (killer.killStreak >= 3) this.ui.streak(`${killer.killStreak}× SMASH STREAK`);
      }
      this.ui.addKillfeed(killer.name, victim.name, hex(killer.color), hex(victim.color));
      if (this.state === 'playing' && killer.score >= this.scoreLimit && !this.pendingEnd) {
        this.pendingEnd = 2.2;
        this.pendingReason = 'score';
      }
    } else {
      victim.killStreak = 0;
      this.ui.addKillfeed(null, victim.name, null, hex(victim.color));
    }

    if (victim.isPlayer) {
      this.ui.showRespawn(killer ? killer.name : null);
      this.ui.streak('');
      this.deathPos.copy(victim.pos);
      this.shake(0.8);
    }
    this.ui.updateScoreboard(this.karts);

    if (this.state === 'menu' && this.karts.some((k) => k.score >= 9)) {
      this.demoReset = 1.6;
    }
  }

  endMatch() {
    if (this.state === 'over') return;
    this.state = 'over';
    this.audio.stopEngine();
    this.audio.stopMusic();
    this.audio.sfx('win');
    const sorted = [...this.karts].sort((a, b) => b.score - a.score || a.deaths - b.deaths);
    const winner = sorted[0];
    this.ui.hideRespawn();
    this.ui.showGameOver(this.player, this.karts, { winner, reason: this.pendingReason });
    this.orbitAngle = this.elapsed * 0.12;
  }

  getLeader() {
    return [...this.karts].sort((a, b) => b.score - a.score || a.deaths - b.deaths)[0];
  }

  togglePause(force) {
    if (this.state === 'playing' && force !== false) {
      this.state = 'paused';
      this.ui.showPause(true);
      this.audio.stopEngine();
      this.audio.sfx('ui');
    } else if (this.state === 'paused' && force !== true) {
      this.state = 'playing';
      this.ui.showPause(false);
      this.audio.startEngine();
      this.audio.sfx('ui');
    }
  }

  shake(amount) {
    this.shakeAmt = Math.min(1.2, this.shakeAmt + amount);
  }

  findNearestEnemy(kart, pos, range = Infinity) {
    let best = null;
    let bestD = range;
    for (const k of this.karts) {
      if (k === kart || !k.alive) continue;
      const d = Math.hypot(k.pos.x - pos.x, k.pos.z - pos.z);
      if (d < bestD) { bestD = d; best = k; }
    }
    return best;
  }

  findAimTarget(kart, range, cone) {
    let best = null;
    let bestScore = Infinity;
    for (const k of this.karts) {
      if (k === kart || !k.alive) continue;
      const dx = k.pos.x - kart.pos.x;
      const dz = k.pos.z - kart.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > range) continue;
      const ang = Math.abs(angleDiff(Math.atan2(dx, dz), kart.yaw));
      if (ang > cone) continue;
      const score = d + ang * 18;
      if (score < bestScore) { bestScore = score; best = k; }
    }
    return best;
  }

  resolveKartCollisions() {
    const min = 2.75;
    for (let i = 0; i < this.karts.length; i++) {
      const a = this.karts[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.karts.length; j++) {
        const b = this.karts[j];
        if (!b.alive) continue;
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > min * min || d2 < 0.0001) continue;
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const nz = dz / d;
        const push = (min - d) * 0.5;
        a.pos.x -= nx * push;
        a.pos.z -= nz * push;
        b.pos.x += nx * push;
        b.pos.z += nz * push;

        const rvx = b.vel.x - a.vel.x;
        const rvz = b.vel.z - a.vel.z;
        const rvn = rvx * nx + rvz * nz;
        if (rvn < 0) {
          const j2 = -rvn * 0.5;
          a.vel.x -= nx * j2;
          a.vel.z -= nz * j2;
          b.vel.x += nx * j2;
          b.vel.z += nz * j2;
          if ((a.isPlayer || b.isPlayer) && Math.abs(rvn) > 7) {
            this.shake(clamp(-rvn / 40, 0.05, 0.3));
            this.fx.dust(new THREE.Vector3((a.pos.x + b.pos.x) / 2, a.pos.y + 0.5, (a.pos.z + b.pos.z) / 2), new THREE.Vector3(0, 0, 0), 0xffe0a0);
          }
        }
        a.mesh.position.copy(a.pos);
        b.mesh.position.copy(b.pos);
      }
    }
  }

  /* ────────── frame update ────────── */
  update(dt) {
    this.elapsed += dt;
    this.arena.update?.(dt, this.elapsed);
    this.pickups.update(dt);

    const frozen = this.state === 'countdown' || this.state === 'over';
    const player = this.player;

    if (player) {
      if (player.alive && !frozen) {
        player.aimTarget = this.findAimTarget(player, 62, 1.2);
      } else {
        player.aimTarget = null;
      }
      const input = frozen || !player.alive ? ZERO_INPUT : this.input.getPlayerInput();
      player.update(dt, input);

      if (player.boosting && !this.prevBoost) {
        this.audio.sfx('boost');
      }
      this.prevBoost = player.boosting;
    }

    for (let i = 0; i < this.bots.length; i++) {
      const bot = this.bots[i];
      const input = bot.update(dt);
      bot.kart.update(dt, frozen ? ZERO_INPUT : input);
    }

    this.resolveKartCollisions();
    this.projectiles.update(dt);
    this.fx.update(dt);

    if (this.clouds) this.clouds.rotation.y += dt * 0.004;

    if (this.state === 'countdown') {
      this.countdownTime -= dt;
      const n = Math.ceil(this.countdownTime);
      if (n !== this.lastCount && n > 0 && n <= 3) {
        this.lastCount = n;
        this.ui.countdown(String(n), n === 1 ? '#ff8a1f' : '#ffd23f');
        this.audio.sfx('countdown', { index: 4 - n });
      }
      if (this.countdownTime <= 0) {
        this.state = 'playing';
        this.ui.countdown('GO!', '#9dff3f');
        this.audio.sfx('countdown', { index: 4 });
      }
    }

    if (this.state === 'playing') {
      this.matchTime -= dt;
      if (this.matchTime <= 0) {
        this.matchTime = 0;
        if (!this.pendingEnd) {
          this.pendingEnd = 1.6;
          this.pendingReason = 'time';
        }
      }
    }

    if (this.demoReset > 0) {
      this.demoReset -= dt;
      if (this.demoReset <= 0 && this.state === 'menu') this.startDemo();
    }

    if (this.pendingEnd > 0) {
      this.pendingEnd -= dt;
      if (this.pendingEnd <= 0) this.endMatch();
    }

    // engine + hud
    if (this.state === 'playing' && player?.alive) {
      const speed = Math.min(1, player.vel.length() / 44);
      this.audio.updateEngine(speed, player.boosting);
    } else if (this.state === 'playing') {
      this.audio.updateEngine(0, false);
    }

    this.shakeAmt = Math.max(0, this.shakeAmt - dt * 2.6);

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.09;
      this.updateHUD();
    }
  }

  updateHUD() {
    const p = this.player;
    if (!p) return;
    this.ui.setHealth(p.health, p.maxHealth);
    this.ui.setBoost(p.boostMeter);
    this.ui.setTimer(Math.max(0, this.matchTime));
    this.ui.updateScoreboard(this.karts);
    this.ui.drawMinimap(this.karts, p);
    this.ui.setCrosshairTarget(!!p.aimTarget && p.aimTarget.alive);
    const def = p.weapon ? this.getWeaponCooldown(p) : 0;
    this.ui.updateCooldown(def);
    if (p.alive && this.state === 'playing') {
      this.ui.updateRespawn(p.respawnTimer);
    } else if (this.state !== 'playing') {
      this.ui.hideRespawn();
    }
  }

  getWeaponCooldown(p) {
    const map = { blaster: 0.125, shotgun: 0.72, minigun: 0.052, rocket: 0.85, mine: 0.7 };
    const cd = map[p.weapon] || 0.125;
    return clamp(p.fireTimer / cd, 0, 1);
  }

  /* ────────── camera ────────── */
  updateCamera(dt) {
    const p = this.player;
    const camera = this.camera;
    let desired;
    let look;

    if ((this.state === 'menu' || this.state === 'over') && !p) {
      this.orbitAngle += dt * 0.09;
      const r = 46;
      desired = this._camTarget.set(Math.sin(this.orbitAngle) * r, 25 + Math.sin(this.elapsed * 0.3) * 2, Math.cos(this.orbitAngle) * r);
      look = this._lookTarget.set(0, 2.5, 0);
      this.camPos.lerp(desired, Math.min(1, dt * 2));
      this.camLook.lerp(look, Math.min(1, dt * 3));
    } else if (this.state === 'over') {
      this.orbitAngle += dt * 0.12;
      const r = 40;
      desired = this._camTarget.set(Math.sin(this.orbitAngle) * r, 24, Math.cos(this.orbitAngle) * r);
      look = this._lookTarget.set(0, 2, 0);
      this.camPos.lerp(desired, Math.min(1, dt * 2));
      this.camLook.lerp(look, Math.min(1, dt * 3));
    } else if (p) {
      if (!p.alive) {
        const t = this.elapsed * 0.5;
        const r = 10;
        desired = this._camTarget.set(
          this.deathPos.x + Math.sin(t) * r,
          this.deathPos.y + 7.5,
          this.deathPos.z + Math.cos(t) * r,
        );
        look = this._lookTarget.set(this.deathPos.x, this.deathPos.y + 1, this.deathPos.z);
        this.camPos.lerp(desired, Math.min(1, dt * 3));
        this.camLook.lerp(look, Math.min(1, dt * 5));
      } else {
        const fwd = p.getForward(this._fwd);
        const speed = p.vel.length();
        const back = 8.9 + speed * 0.075;
        desired = this._camTarget.set(
          p.pos.x - fwd.x * back,
          p.pos.y + 4.7 + speed * 0.022,
          p.pos.z - fwd.z * back,
        );
        const ahead = 5.2 + speed * 0.1;
        look = this._lookTarget.set(p.pos.x + fwd.x * ahead, p.pos.y + 1.7, p.pos.z + fwd.z * ahead);
        const posLambda = 1 - Math.exp(-8 * dt);
        this.camPos.lerp(desired, posLambda);
        this.camLook.lerp(look, 1 - Math.exp(-11 * dt));
      }
    } else {
      desired = this._camTarget.set(0, 28, 48);
      look = this._lookTarget.set(0, 2, 0);
      this.camPos.lerp(desired, Math.min(1, dt * 3));
      this.camLook.lerp(look, Math.min(1, dt * 4));
    }

    camera.position.copy(this.camPos);
    // Keep the chase camera inside the arena so it never clips through the walls.
    const camLimit = this.arenaHalf - 2.0;
    camera.position.x = clamp(camera.position.x, -camLimit, camLimit);
    camera.position.z = clamp(camera.position.z, -camLimit, camLimit);
    if (this.shakeAmt > 0.001) {
      camera.position.x += (Math.random() - 0.5) * this.shakeAmt * 1.1;
      camera.position.y += (Math.random() - 0.5) * this.shakeAmt * 0.9;
      camera.position.z += (Math.random() - 0.5) * this.shakeAmt * 1.1;
    }
    camera.lookAt(this.camLook);

    let fov = 62;
    if (p?.alive && (this.state === 'playing' || this.state === 'countdown')) {
      fov += (p.boosting ? 8 : 0) + Math.min(6, p.vel.length() * 0.16);
    }
    camera.fov = lerp(camera.fov, fov, 1 - Math.exp(-5 * dt));
    camera.updateProjectionMatrix();
  }

  snapCamera() {
    const p = this.player;
    if (p) {
      const fwd = p.getForward(new THREE.Vector3());
      this.camPos.set(p.pos.x - fwd.x * 8.9, p.pos.y + 4.7, p.pos.z - fwd.z * 8.9);
      this.camLook.set(p.pos.x + fwd.x * 5.2, p.pos.y + 1.7, p.pos.z + fwd.z * 5.2);
    } else {
      this.camPos.set(0, 32, 50);
      this.camLook.set(0, 2, 0);
    }
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
  }

  /* ────────── loop ────────── */
  animate() {
    requestAnimationFrame(() => this.animate());
    const raw = Math.min(this.clock.getDelta(), 0.25);
    if (this.state !== 'paused') {
      this.accumulator = (this.accumulator || 0) + raw;
      const STEP = 1 / 60;
      let steps = 0;
      while (this.accumulator >= STEP && steps < 10) {
        this.update(STEP);
        this.accumulator -= STEP;
        steps += 1;
      }
      if (this.accumulator > STEP * 10) this.accumulator = 0;
    } else {
      this.accumulator = 0;
    }
    this.updateCamera(Math.min(raw, 0.1));
    this.renderer.render(this.scene, this.camera);
  }

  onResize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }
}

function hex(color) {
  return '#' + color.toString(16).padStart(6, '0');
}

/* boot */
try {
  new Game();
} catch (err) {
  console.error('Smashy Karts failed to start:', err);
  const load = document.getElementById('loading-screen');
  if (load) {
    load.innerHTML = `<div style="font-family:system-ui;text-align:center;padding:24px;color:#fff">
      <h2>Failed to start 😵</h2><pre style="font-size:12px;color:#ffb3c0;max-width:90vw;white-space:pre-wrap">${String(err && err.stack || err)}</pre>
    </div>`;
  }
}
