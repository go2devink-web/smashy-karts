import * as THREE from '../vendor/three.module.js';
import { clamp, damp, dampAngle, angleDiff, makeCanvasTexture, roundRect, shade } from './utils.js';

/* ═══════════ WEAPONS ═══════════ */
export const WEAPON_DEFS = {
  blaster: {
    name: 'BLASTER', icon: '🔫', ammo: Infinity, cooldown: 0.125, damage: 9,
    speed: 105, spread: 0.028, color: 0x9be9ff, kind: 'bullet', sfx: 'shoot', pellets: 1,
  },
  shotgun: {
    name: 'BOOMSTICK', icon: '💥', ammo: 8, cooldown: 0.72, damage: 10,
    speed: 92, spread: 0.115, color: 0xffc46b, kind: 'bullet', sfx: 'shotgun', pellets: 7,
  },
  minigun: {
    name: 'MINIGUN', icon: '🌀', ammo: 90, cooldown: 0.06, damage: 5,
    speed: 118, spread: 0.055, color: 0xc9ff6a, kind: 'bullet', sfx: 'shoot', pellets: 1,
  },
  rocket: {
    name: 'ROCKETS', icon: '🚀', ammo: 3, cooldown: 0.85, damage: 55,
    speed: 55, splash: 7, color: 0xff7a3a, kind: 'rocket', sfx: 'rocket',
  },
  mine: {
    name: 'MINES', icon: '💣', ammo: 3, cooldown: 0.7, damage: 50,
    speed: 0, splash: 6.5, color: 0xff3d6e, kind: 'mine', sfx: 'mine',
  },
};

export const WEAPON_POOL = [
  { type: 'shotgun', weight: 22 },
  { type: 'minigun', weight: 22 },
  { type: 'rocket', weight: 20 },
  { type: 'mine', weight: 16 },
];

export const KART_DEFS = [
  { color: 0xff4d4d, name: 'You' },
  { color: 0x2ee6ff, name: 'Turbo' },
  { color: 0x9dff3f, name: 'Nitro' },
  { color: 0xffd23f, name: 'Boomer' },
  { color: 0xff4dd2, name: 'Pixel' },
  { color: 0xa563ff, name: 'Wrecker' },
  { color: 0xff8a1f, name: 'Bandit' },
  { color: 0x4d7cff, name: 'Vortex' },
  { color: 0x3dffb0, name: 'Zippy' },
  { color: 0xff6b9d, name: 'Mayhem' },
];

const wheelGeo = new THREE.CylinderGeometry(0.47, 0.47, 0.36, 14);
wheelGeo.rotateZ(Math.PI / 2);
const rimGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.39, 10);
rimGeo.rotateZ(Math.PI / 2);
const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const sphereGeo = new THREE.SphereGeometry(1, 14, 10);
const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 10);
const hubGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.42, 8);
hubGeo.rotateZ(Math.PI / 2);
const wheelRingGeo = new THREE.TorusGeometry(1, 0.22, 6, 14);
const muzzleGeo = new THREE.TorusGeometry(1, 0.36, 7, 14);

const tireMat = new THREE.MeshStandardMaterial({ color: 0x191922, roughness: 0.9 });

function box(parent, mat, sx, sy, sz, x, y, z, cast = true) {
  const m = new THREE.Mesh(boxGeo, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  m.castShadow = cast;
  m.receiveShadow = false;
  parent.add(m);
  return m;
}

function cyl(parent, mat, rTop, rBot, h, x, y, z, rotX = 0, rotZ = 0) {
  const m = new THREE.Mesh(cylGeo, mat);
  m.scale.set(rTop, h, rBot);
  m.position.set(x, y, z);
  m.rotation.x = rotX;
  m.rotation.z = rotZ;
  m.castShadow = true;
  parent.add(m);
  return m;
}

/* ═══════════ KART ═══════════ */
export class Kart {
  constructor(game, { name, colorIndex = 0, isPlayer = false, spawn, skill = 1 }) {
    this.game = game;
    this.name = name;
    this.colorIndex = colorIndex;
    this.color = KART_DEFS[colorIndex % KART_DEFS.length].color;
    this.isPlayer = isPlayer;
    this.skill = skill;
    this.isBot = !isPlayer;

    this.pos = new THREE.Vector3(spawn.x, 0, spawn.z);
    this.pos.y = game.getGroundHeight(spawn.x, spawn.z);
    this.yaw = spawn.yaw;
    this.vel = new THREE.Vector3();
    this.vy = 0;
    this.onGround = true;

    this.health = 100;
    this.maxHealth = 100;
    this.alive = true;
    this.invuln = 0;
    this.respawnTimer = 0;
    this.flash = 0;

    this.weapon = 'blaster';
    this.ammo = Infinity;
    this.fireTimer = 0;
    this.recoil = 0;
    this.aimTarget = null;
    this.turretWorldYaw = this.yaw;
    this.aimJitter = 0;
    this.aimPhase = Math.random() * 100;

    this.boostMeter = 1;
    this.boosting = false;
    this.drifting = false;
    this.wheelSpin = 0;
    this.trailTimer = 0;
    this.dustTimer = 0;
    this.stuckTime = 0;

    this.score = 0;
    this.deaths = 0;
    this.damageDealt = 0;
    this.killStreak = 0;

    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._tmp = new THREE.Vector3();
    this._spawn = { x: spawn.x, z: spawn.z, yaw: spawn.yaw };

    this.buildModel();
    this.game.scene.add(this.mesh);
    this.updateTag();
  }

  /* ─────────────── MODEL ─────────────── */
  buildModel() {
    const color = this.color;
    const dark = shade(color, -0.55);
    const accent = shade(color, 0.28);

    const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.38, metalness: 0.2, emissive: 0x000000 });
    const darkMat = new THREE.MeshStandardMaterial({ color: dark, roughness: 0.62, metalness: 0.22, emissive: 0x000000 });
    const accentMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.32, metalness: 0.3, emissive: 0x000000 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xc8d4e2, roughness: 0.22, metalness: 0.85 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xffd2a3, roughness: 0.7 });
    const visorMat = new THREE.MeshStandardMaterial({ color: 0x1a2440, roughness: 0.12, metalness: 0.7, emissive: 0x2244aa, emissiveIntensity: 0.28 });
    const plateMat = new THREE.MeshStandardMaterial({ color: 0xeef1f6, roughness: 0.55, metalness: 0.05 });
    const headMat = new THREE.MeshBasicMaterial({ color: 0xfff4c8 });
    const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2a4a });
    this.flashMats = [bodyMat, darkMat, accentMat, chromeMat];
    this._baseEmissive = new Map(this.flashMats.map((m) => [m, m.emissive.clone()]));

    const root = new THREE.Group();
    const tilt = new THREE.Group();
    root.add(tilt);

    // ── floor pan + side skirts: low, wide stance
    box(tilt, darkMat, 1.44, 0.14, 2.12, 0, 0.3, 0.02);
    box(tilt, darkMat, 0.1, 0.1, 1.5, 0.8, 0.33, 0.02);
    box(tilt, darkMat, 0.1, 0.1, 1.5, -0.8, 0.33, 0.02);
    box(tilt, accentMat, 0.13, 0.16, 1.44, 0.87, 0.42, 0.02);
    box(tilt, accentMat, 0.13, 0.16, 1.44, -0.87, 0.42, 0.02);

    // ── main tub + side pods
    box(tilt, bodyMat, 1.58, 0.34, 1.6, 0, 0.54, -0.04);
    box(tilt, accentMat, 0.24, 0.3, 0.9, 0.9, 0.6, -0.02);
    box(tilt, accentMat, 0.24, 0.3, 0.9, -0.9, 0.6, -0.02);
    box(tilt, darkMat, 0.03, 0.1, 0.62, 1.025, 0.63, 0);
    box(tilt, darkMat, 0.03, 0.1, 0.62, -1.025, 0.63, 0);

    // ── wedge nose
    box(tilt, bodyMat, 1.3, 0.26, 0.78, 0, 0.56, 1.02);
    const noseTop = box(tilt, bodyMat, 1.24, 0.12, 0.86, 0, 0.72, 0.99);
    noseTop.rotation.x = 0.26;
    const noseStripe = box(tilt, accentMat, 0.26, 0.06, 0.86, 0, 0.792, 0.99);
    noseStripe.rotation.x = 0.26;

    // ── front bumper, splitter, grille + headlights
    box(tilt, darkMat, 1.5, 0.2, 0.24, 0, 0.44, 1.3);
    box(tilt, accentMat, 1.72, 0.07, 0.34, 0, 0.32, 1.28);
    box(tilt, darkMat, 0.5, 0.12, 0.08, 0, 0.57, 1.385);
    box(tilt, headMat, 0.2, 0.1, 0.06, 0.42, 0.625, 1.405, false);
    box(tilt, headMat, 0.2, 0.1, 0.06, -0.42, 0.625, 1.405, false);

    // ── cockpit cowl + turret pedestal
    box(tilt, accentMat, 1.36, 0.18, 0.8, 0, 0.79, 0.3);
    box(tilt, darkMat, 1.4, 0.08, 0.18, 0, 0.72, 0.69);
    box(tilt, darkMat, 0.54, 0.26, 0.54, 0, 0.95, 0.22);

    // ── seat + driver (helmet + visor)
    box(tilt, darkMat, 0.66, 0.14, 0.58, 0, 0.82, -0.24);
    const seatBack = box(tilt, darkMat, 0.62, 0.56, 0.16, 0, 1.06, -0.48);
    seatBack.rotation.x = -0.14;
    const torso = box(tilt, accentMat, 0.58, 0.44, 0.38, 0, 1.14, -0.26);
    torso.rotation.x = -0.12;
    box(tilt, darkMat, 0.64, 0.1, 0.3, 0, 1.33, -0.32);
    const armL = box(tilt, accentMat, 0.13, 0.13, 0.42, 0.3, 1.16, -0.02);
    armL.rotation.x = 0.3;
    const armR = box(tilt, accentMat, 0.13, 0.13, 0.42, -0.3, 1.16, -0.02);
    armR.rotation.x = 0.3;
    const column = box(tilt, darkMat, 0.07, 0.07, 0.3, 0, 0.97, 0.21);
    column.rotation.x = 0.8;
    const steering = new THREE.Mesh(wheelRingGeo, darkMat);
    steering.scale.setScalar(0.19);
    steering.position.set(0, 1.06, 0.12);
    steering.rotation.x = -0.8;
    steering.castShadow = true;
    tilt.add(steering);

    const head = new THREE.Mesh(sphereGeo, skinMat);
    head.scale.setScalar(0.26);
    head.position.set(0, 1.64, -0.2);
    head.castShadow = true;
    tilt.add(head);
    const helmet = new THREE.Mesh(sphereGeo, accentMat);
    helmet.scale.set(0.34, 0.33, 0.34);
    helmet.position.set(0, 1.7, -0.22);
    helmet.castShadow = true;
    tilt.add(helmet);
    const visor = new THREE.Mesh(sphereGeo, visorMat);
    visor.scale.set(0.27, 0.16, 0.2);
    visor.position.set(0, 1.67, 0.03);
    visor.castShadow = true;
    tilt.add(visor);

    // ── rear engine block, stacks + exhausts
    box(tilt, darkMat, 1.2, 0.34, 0.72, 0, 0.78, -0.82);
    box(tilt, chromeMat, 0.7, 0.14, 0.48, 0, 0.98, -0.84);
    box(tilt, accentMat, 0.86, 0.08, 0.6, 0, 1.07, -0.84);
    cyl(tilt, chromeMat, 0.08, 0.08, 0.24, 0.26, 1.14, -0.95);
    cyl(tilt, chromeMat, 0.08, 0.08, 0.24, -0.26, 1.14, -0.95);
    for (const sx of [-0.52, 0.52]) {
      cyl(tilt, chromeMat, 0.085, 0.085, 0.52, sx, 0.9, -1.18, Math.PI / 2);
      cyl(tilt, darkMat, 0.11, 0.11, 0.1, sx, 0.9, -1.43, Math.PI / 2);
    }

    // ── rear bulkhead, bumper, tail lights + plate
    box(tilt, darkMat, 1.36, 0.46, 0.26, 0, 0.62, -1.06);
    box(tilt, darkMat, 1.5, 0.2, 0.22, 0, 0.4, -1.3);
    box(tilt, accentMat, 1.3, 0.08, 0.26, 0, 0.3, -1.26);
    box(tilt, tailMat, 0.26, 0.12, 0.06, 0.42, 0.74, -1.2, false);
    box(tilt, tailMat, 0.26, 0.12, 0.06, -0.42, 0.74, -1.2, false);
    box(tilt, plateMat, 0.44, 0.24, 0.05, 0, 0.55, -1.2);
    box(tilt, darkMat, 0.34, 0.14, 0.03, 0, 0.55, -1.232);

    // ── rear wing
    box(tilt, darkMat, 0.1, 0.42, 0.12, 0.5, 1.12, -1.02);
    box(tilt, darkMat, 0.1, 0.42, 0.12, -0.5, 1.12, -1.02);
    const wing = box(tilt, accentMat, 1.5, 0.09, 0.36, 0, 1.32, -1.04);
    wing.rotation.x = -0.12;
    box(tilt, darkMat, 0.05, 0.2, 0.36, 0.74, 1.33, -1.04);
    box(tilt, darkMat, 0.05, 0.2, 0.36, -0.74, 1.33, -1.04);

    // wheels
    this.wheels = [];
    this.steerPivots = [];
    const wheelPositions = [
      [1.02, 0.47, 1.0, true],
      [-1.02, 0.47, 1.0, true],
      [1.02, 0.47, -0.98, false],
      [-1.02, 0.47, -0.98, false],
    ];
    for (const [x, y, z, front] of wheelPositions) {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, z);
      tilt.add(pivot);
      const wheel = new THREE.Mesh(wheelGeo, tireMat);
      wheel.castShadow = true;
      pivot.add(wheel);
      const rim = new THREE.Mesh(rimGeo, accentMat);
      rim.position.x = x > 0 ? 0.02 : -0.02;
      wheel.add(rim);
      const hub = new THREE.Mesh(hubGeo, chromeMat);
      hub.position.x = x > 0 ? 0.03 : -0.03;
      hub.castShadow = true;
      wheel.add(hub);
      this.wheels.push(wheel);
      if (front) this.steerPivots.push(pivot);
    }

    // ── boost flames (exhaust tips)
    this.flames = new THREE.Group();
    this.flames.position.set(0, 0.9, 0);
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffa63a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    const flameMat2 = new THREE.MeshBasicMaterial({ color: 0x8fe9ff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
    const flameGeo = new THREE.ConeGeometry(0.19, 0.95, 8);
    for (const sx of [-0.52, 0.52]) {
      const f = new THREE.Mesh(flameGeo, flameMat);
      f.position.set(sx, 0, -1.92);
      f.rotation.x = -Math.PI / 2;
      this.flames.add(f);
      const f2 = new THREE.Mesh(flameGeo, flameMat2);
      f2.position.set(sx, 0, -1.73);
      f2.rotation.x = -Math.PI / 2;
      f2.scale.set(0.55, 0.55, 0.55);
      this.flames.add(f2);
    }
    this.flames.visible = false;
    tilt.add(this.flames);

    // ── turret (local +Z is the muzzle direction)
    const turret = new THREE.Group();
    turret.position.set(0, 1.1, 0.22);
    tilt.add(turret);
    const turretBase = new THREE.Mesh(cylGeo, darkMat);
    turretBase.scale.set(0.32, 0.14, 0.32);
    turretBase.castShadow = true;
    turret.add(turretBase);
    const turretRing = new THREE.Mesh(cylGeo, accentMat);
    turretRing.scale.set(0.36, 0.06, 0.36);
    turretRing.position.y = 0.09;
    turretRing.castShadow = true;
    turret.add(turretRing);
    box(turret, darkMat, 0.48, 0.24, 0.5, 0, 0.23, 0.1);
    box(turret, accentMat, 0.4, 0.07, 0.42, 0, 0.38, 0.12);
    cyl(turret, chromeMat, 0.13, 0.13, 0.34, 0, 0.34, 0.5, Math.PI / 2);
    cyl(turret, chromeMat, 0.07, 0.07, 0.9, 0, 0.34, 1.0, Math.PI / 2);
    const muzzleRing = new THREE.Mesh(muzzleGeo, new THREE.MeshBasicMaterial({ color }));
    muzzleRing.scale.setScalar(0.11);
    muzzleRing.position.set(0, 0.34, 1.46);
    turret.add(muzzleRing);
    this.turret = turret;

    // underglow
    const ringGeo = new THREE.CircleGeometry(1.45, 24);
    const glowMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false });
    const glow = new THREE.Mesh(ringGeo, glowMat);
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.045;
    root.add(glow);

    root.position.copy(this.pos);
    root.rotation.y = this.yaw;
    this.mesh = root;
    this.tilt = tilt;

    // name tag
    this.tagCanvas = document.createElement('canvas');
    this.tagCanvas.width = 256;
    this.tagCanvas.height = 76;
    this.tagCtx = this.tagCanvas.getContext('2d');
    this.tagTexture = new THREE.CanvasTexture(this.tagCanvas);
    this.tagTexture.colorSpace = THREE.SRGBColorSpace;
    this.tagTexture.minFilter = THREE.LinearFilter;
    this.tagTexture.generateMipmaps = false;
    this.tagSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.tagTexture, transparent: true, depthWrite: false, depthTest: true,
    }));
    this.tagSprite.scale.set(3.7, 1.1, 1);
    this.tagSprite.position.set(0, 3.55, 0);
    this.tagSprite.renderOrder = 4;
    root.add(this.tagSprite);
  }

  updateTag() {
    const ctx = this.tagCtx;
    const w = 256, h = 76;
    ctx.clearRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 23px Bahnschrift, "Segoe UI", Arial, sans-serif';
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(8,3,20,0.9)';
    ctx.strokeText(this.name.toUpperCase(), w / 2, 20);
    ctx.fillStyle = this.isPlayer ? '#ffe066' : '#ffffff';
    ctx.fillText(this.name.toUpperCase(), w / 2, 20);

    const bx = 26, by = 42, bw = 204, bh = 16;
    ctx.fillStyle = 'rgba(5,2,14,0.75)';
    roundRect(ctx, bx - 2, by - 2, bw + 4, bh + 4, 7);
    ctx.fill();
    const pct = clamp(this.health / this.maxHealth, 0, 1);
    const grad = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    if (pct > 0.55) { grad.addColorStop(0, '#9dff3f'); grad.addColorStop(1, '#39d353'); }
    else if (pct > 0.28) { grad.addColorStop(0, '#ffe066'); grad.addColorStop(1, '#ffa53a'); }
    else { grad.addColorStop(0, '#ff8a8a'); grad.addColorStop(1, '#ff2e4d'); }
    ctx.fillStyle = grad;
    if (pct > 0) {
      roundRect(ctx, bx, by, Math.max(3, bw * pct), bh, 5);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1.5;
    roundRect(ctx, bx, by, bw, bh, 5);
    ctx.stroke();
    this.tagTexture.needsUpdate = true;
  }

  /* ─────────────── STATE ─────────────── */
  getForward(out = this._fwd) {
    return out.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
  }

  getMuzzleWorld(out = new THREE.Vector3()) {
    out.set(
      this.pos.x + Math.sin(this.turretWorldYaw) * 1.95,
      this.pos.y + 1.48,
      this.pos.z + Math.cos(this.turretWorldYaw) * 1.95,
    );
    return out;
  }

  equip(type) {
    this.weapon = type;
    this.ammo = WEAPON_DEFS[type].ammo;
    this.fireTimer = 0.15;
    if (this.isPlayer) this.game.ui.setWeapon(type, this.ammo);
    this.updateTag();
  }

  takeDamage(amount, source = null) {
    if (!this.alive || this.invuln > 0) return;
    if (this.isPlayer && source && source !== this) {
      const diff = this.game.settings?.difficulty;
      const reduction = diff === 'easy' ? 0.5 : diff === 'hard' ? 1 : 0.72;
      amount *= reduction;
    }
    this.health -= amount;
    this.flash = 0.16;
    if (source && source !== this) {
      source.damageDealt += Math.min(amount, Math.max(0, this.health + amount));
    }
    if (this.isPlayer) {
      this.game.ui.damageFlash(clamp(amount / 30, 0.25, 1));
      this.game.shake(clamp(amount / 35, 0.1, 0.6));
      this.game.audio.sfx('hit');
    }
    if (this.health <= 0) {
      this.health = 0;
      this.die(source);
    } else {
      this.updateTag();
      if (this.isPlayer) this.game.ui.setHealth(this.health, this.maxHealth);
    }
  }

  die(source) {
    if (!this.alive) return;
    this.alive = false;
    this.deaths++;
    this.respawnTimer = 2.7;
    this.killStreak = 0;
    this.health = 0;
    this.mesh.visible = false;
    this.tagSprite.visible = false;
    this.game.fx.explosion(new THREE.Vector3(this.pos.x, this.pos.y + 1.1, this.pos.z), this.color, 1.5);
    this.game.fx.ring(new THREE.Vector3(this.pos.x, this.pos.y + 0.2, this.pos.z), this.color, 1.6);
    this.game.audio.sfx('death');
    this.game.onKartDeath(this, source);
  }

  respawn(spawn) {
    this.pos.set(spawn.x, this.game.getGroundHeight(spawn.x, spawn.z), spawn.z);
    this.yaw = spawn.yaw;
    this.vel.set(0, 0, 0);
    this.vy = 0;
    this.health = this.maxHealth;
    this.alive = true;
    this.invuln = 2.2;
    this.respawnTimer = 0;
    this.boostMeter = 1;
    this.boosting = false;
    this.aimTarget = null;
    this.turretWorldYaw = this.yaw;
    this.weapon = 'blaster';
    this.ammo = Infinity;
    this.fireTimer = 0.35;
    this.mesh.visible = true;
    this.mesh.position.copy(this.pos);
    this.mesh.rotation.set(0, this.yaw, 0);
    this.tagSprite.visible = true;
    this.flames.visible = false;
    this.updateTag();
    this.game.fx.ring(new THREE.Vector3(this.pos.x, this.pos.y + 0.15, this.pos.z), this.color, 1.2);
    if (this.isPlayer) {
      this.game.ui.setHealth(this.health, this.maxHealth);
      this.game.ui.setWeapon('blaster', Infinity);
      this.game.ui.hideRespawn();
      this.game.audio.sfx('respawn');
    }
  }

  /* ─────────────── UPDATE ─────────────── */
  update(dt, input) {
    if (!this.alive) {
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) this.game.respawnKart(this);
      return;
    }

    if (this.invuln > 0) {
      this.invuln -= dt;
      this.mesh.visible = this.invuln <= 0 || Math.floor(this.invuln * 14) % 2 === 0;
      if (this.invuln <= 0) this.mesh.visible = true;
    }

    if (this.flash > 0) {
      this.flash -= dt;
      const f = clamp(this.flash / 0.16, 0, 1);
      for (const m of this.flashMats) m.emissive.setRGB(f * 0.9, f * 0.08, f * 0.06);
    } else {
      for (const m of this.flashMats) m.emissive.copy(this._baseEmissive.get(m));
    }

    const fwd = this.getForward(this._fwd);
    this._right.set(fwd.z, 0, -fwd.x);
    if (this._right.lengthSq() < 0.0001) this._right.set(1, 0, 0);

    const speedAlong = this.vel.dot(fwd);
    const grounded = this.onGround ? 1 : 0.45;

    // steering
    const speedFactor = clamp(Math.abs(speedAlong) / 13, 0.15, 1);
    const turnRate = 3.0 * speedFactor;
    this.yaw += input.steer * turnRate * dt * grounded;

    // boost
    const wantsBoost = !!input.boost && input.throttle > 0.1 && this.boostMeter > 0.01 && this.onGround;
    this.boosting = wantsBoost;
    if (this.boosting) {
      this.boostMeter = Math.max(0, this.boostMeter - 0.42 * dt);
    } else {
      this.boostMeter = Math.min(1, this.boostMeter + 0.135 * dt);
    }

    const accel = (this.boosting ? 72 : 34) * grounded;
    if (input.throttle > 0.05) {
      this.vel.addScaledVector(fwd, accel * input.throttle * dt);
    } else if (input.throttle < -0.05) {
      if (speedAlong > 0.5) {
        this.vel.addScaledVector(fwd, -Math.min(speedAlong, 55 * dt));
      } else {
        this.vel.addScaledVector(fwd, 22 * input.throttle * dt * grounded);
      }
    } else {
      this.vel.multiplyScalar(Math.max(0, 1 - 1.15 * dt));
    }

    // lateral grip / slip
    const lat = this.vel.dot(this._right);
    const grip = this.boosting ? 5.5 : 9.5;
    this.vel.addScaledVector(this._right, -lat * Math.min(1, grip * dt));
    this.drifting = Math.abs(lat) > 5 && Math.abs(speedAlong) > 10;

    // speed cap
    const cap = this.boosting ? 47 : 31;
    const sp = this.vel.length();
    if (sp > cap) {
      this.vel.multiplyScalar(1 - ((sp - cap) / sp) * Math.min(1, 5 * dt));
    }

    // integrate
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;

    // arena bounds
    const limit = this.game.bounds;
    if (this.pos.x > limit) { this.pos.x = limit; this.vel.x *= -0.35; }
    if (this.pos.x < -limit) { this.pos.x = -limit; this.vel.x *= -0.35; }
    if (this.pos.z > limit) { this.pos.z = limit; this.vel.z *= -0.35; }
    if (this.pos.z < -limit) { this.pos.z = -limit; this.vel.z *= -0.35; }

    // static obstacles
    for (const c of this.game.arena.colliders) {
      const dx = this.pos.x - c.x;
      const dz = this.pos.z - c.z;
      const min = c.r + 1.25;
      const d2 = dx * dx + dz * dz;
      if (d2 < min * min && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        const nx = dx / d, nz = dz / d;
        this.pos.x += nx * (min - d);
        this.pos.z += nz * (min - d);
        const vn = this.vel.x * nx + this.vel.z * nz;
        if (vn < 0) {
          this.vel.x -= nx * vn * 1.4;
          this.vel.z -= nz * vn * 1.4;
        }
      }
    }

    // ground / air
    const gy = this.game.getGroundHeight(this.pos.x, this.pos.z);
    if (this.pos.y > gy + 0.08) {
      this.vy -= 62 * dt;
      this.pos.y += this.vy * dt;
      this.onGround = false;
      if (this.pos.y <= gy) {
        this.pos.y = gy;
        if (this.vy < -9) {
          this.game.fx.dust(new THREE.Vector3(this.pos.x, gy + 0.2, this.pos.z), new THREE.Vector3(this.vel.x * 0.25, 0, this.vel.z * 0.25), 0xb9a58a);
          this.game.shake(0.12);
          this.vel.multiplyScalar(0.82);
        }
        this.vy = 0;
        this.onGround = true;
      }
    } else {
      this.pos.y = gy;
      this.vy = 0;
      this.onGround = true;
    }

    // ── visuals
    this.mesh.position.copy(this.pos);
    this.mesh.rotation.y = this.yaw;

    this.wheelSpin += (speedAlong * dt) / 0.47;
    for (const w of this.wheels) w.rotation.x = this.wheelSpin;
    for (const p of this.steerPivots) p.rotation.y = input.steer * 0.42;

    const targetRoll = -input.steer * 0.1 * speedFactor;
    const targetPitch = this.boosting ? -0.055 : 0;
    this.tilt.rotation.z = damp(this.tilt.rotation.z, targetRoll, 9, dt);
    this.tilt.rotation.x = damp(this.tilt.rotation.x, targetPitch, 6, dt);

    this.flames.visible = this.boosting;
    if (this.boosting) {
      const s = 0.85 + Math.random() * 0.4;
      this.flames.scale.set(1, s, 1);
    }

    // boost trail + drift dust
    this.trailTimer -= dt;
    if (this.boosting && this.trailTimer <= 0) {
      this.trailTimer = 0.035;
      const ex = this.pos.x - Math.sin(this.yaw) * 1.55;
      const ez = this.pos.z - Math.cos(this.yaw) * 1.55;
      this.game.fx.boostTrail(new THREE.Vector3(ex, this.pos.y + 1.05, ez), this.color);
    }
    this.dustTimer -= dt;
    if (this.drifting && this.onGround && this.dustTimer <= 0) {
      this.dustTimer = 0.09;
      this.game.fx.dust(new THREE.Vector3(this.pos.x, this.pos.y + 0.18, this.pos.z), new THREE.Vector3(randVel(), 0, randVel()), 0xc4b49a);
    }

    // aiming + weapon
    this.updateAim(dt);
    this.fireTimer -= dt;
    if (this.recoil > 0) {
      this.recoil = Math.max(0, this.recoil - dt * 3);
      this.turret.position.z = 0.22 - this.recoil * 0.5;
    }
    if (input.fire) this.tryFire();
  }

  updateAim(dt) {
    let desired = this.yaw;
    const t = this.aimTarget;
    if (t && t.alive && t !== this) {
      const dx = t.pos.x - this.pos.x;
      const dz = t.pos.z - this.pos.z;
      desired = Math.atan2(dx, dz);
      if (this.isBot && this.aimJitter > 0) {
        desired += Math.sin(this.game.elapsed * 2.3 + this.aimPhase) * this.aimJitter;
      }
    }
    this.turretWorldYaw = dampAngle(this.turretWorldYaw, desired, 10, dt);
    this.turret.rotation.y = angleDiff(this.turretWorldYaw, this.yaw);
  }

  tryFire() {
    if (this.fireTimer > 0 || !this.alive) return;
    if (this.game.state !== 'playing' && this.game.state !== 'menu') return;
    if (this.ammo <= 0) { this.equip('blaster'); return; }
    const def = WEAPON_DEFS[this.weapon];
    this.fireTimer = def.cooldown;
    this.recoil = 1;
    this.game.projectiles.fire(this, def);
    if (Number.isFinite(this.ammo)) {
      this.ammo--;
      if (this.isPlayer) this.game.ui.setWeapon(this.weapon, this.ammo);
      if (this.ammo <= 0) {
        this.weapon = 'blaster';
        this.ammo = Infinity;
        if (this.isPlayer) {
          this.game.ui.setWeapon('blaster', Infinity);
          this.game.ui.toast('OUT OF AMMO!');
        }
      }
    }
  }
}

function randVel() {
  return (Math.random() - 0.5) * 4;
}
