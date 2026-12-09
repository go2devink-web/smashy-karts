import * as THREE from '../vendor/three.module.js';
import { clamp } from './utils.js';
import { WEAPON_DEFS, WEAPON_POOL } from './kart.js';

const bulletGeo = new THREE.CylinderGeometry(0.09, 0.055, 1.7, 5);
bulletGeo.rotateX(Math.PI / 2);
const bulletCoreGeo = new THREE.SphereGeometry(0.17, 6, 5);
const rocketBodyGeo = new THREE.CylinderGeometry(0.18, 0.18, 1.1, 8);
rocketBodyGeo.rotateX(Math.PI / 2);
const rocketNoseGeo = new THREE.ConeGeometry(0.2, 0.55, 8);
rocketNoseGeo.rotateX(Math.PI / 2);
const rocketFinGeo = new THREE.BoxGeometry(0.06, 0.42, 0.3);
const mineBaseGeo = new THREE.CylinderGeometry(0.62, 0.7, 0.24, 10);
const mineDomeGeo = new THREE.SphereGeometry(0.42, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
const mineSpikeGeo = new THREE.ConeGeometry(0.09, 0.32, 5);
const pickupGeo = new THREE.BoxGeometry(1.4, 1.4, 1.4);
const pickupRingGeo = new THREE.TorusGeometry(1.05, 0.07, 6, 18);
const Z_AXIS = new THREE.Vector3(0, 0, 1);

/* ═══════════════════════════════════════════
   PROJECTILES
   ═══════════════════════════════════════════ */
export class ProjectileManager {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.mats = new Map();
    this.rocketMats = new Map();
    this.mineMat = new THREE.MeshStandardMaterial({ color: 0x2a2438, roughness: 0.55, metalness: 0.45 });
    this.mineGlowMat = new THREE.MeshBasicMaterial({ color: 0xff3d6e });
    this._v = new THREE.Vector3();
    this._prev = new THREE.Vector3();
    this._closest = new THREE.Vector3();
    this._seg = new THREE.Vector3();
  }

  bulletMat(color) {
    if (!this.mats.has(color)) {
      this.mats.set(color, new THREE.MeshBasicMaterial({
        color, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      }));
    }
    return this.mats.get(color);
  }

  rocketMat(color) {
    if (!this.rocketMats.has(color)) {
      this.rocketMats.set(color, new THREE.MeshStandardMaterial({
        color, roughness: 0.4, metalness: 0.4, emissive: color, emissiveIntensity: 0.35,
      }));
    }
    return this.rocketMats.get(color);
  }

  clear() {
    for (const p of this.list) this.game.scene.remove(p.mesh);
    this.list.length = 0;
  }

  fire(kart, def) {
    const owner = kart;
    const muzzle = kart.getMuzzleWorld(new THREE.Vector3());
    const baseYaw = kart.turretWorldYaw;

    if (def.kind === 'mine') {
      const back = kart.getForward(new THREE.Vector3()).multiplyScalar(-1.7);
      const pos = new THREE.Vector3(kart.pos.x + back.x, kart.pos.y + 0.15, kart.pos.z + back.z);
      this.spawnMine(owner, def, pos);
      this.game.fx.muzzle(muzzle, new THREE.Vector3(Math.sin(baseYaw), 0, Math.cos(baseYaw)), def.color);
      this.game.audio.sfx('mine');
      return;
    }

    const pellets = def.pellets || 1;
    for (let i = 0; i < pellets; i++) {
      const spread = (Math.random() - 0.5) * def.spread * 2;
      const yaw = baseYaw + spread;
      const pitch = (Math.random() - 0.5) * def.spread * 0.5 + 0.012;
      const dir = new THREE.Vector3(
        Math.sin(yaw) * Math.cos(pitch),
        Math.sin(pitch),
        Math.cos(yaw) * Math.cos(pitch),
      ).normalize();
      if (def.kind === 'rocket') this.spawnRocket(owner, def, posFromMuzzle(muzzle), dir);
      else this.spawnBullet(owner, def, posFromMuzzle(muzzle), dir);
    }

    this.game.fx.muzzle(muzzle, new THREE.Vector3(Math.sin(baseYaw), 0.02, Math.cos(baseYaw)), def.color);
    this.game.audio.sfx(def.sfx);
    if (owner.isPlayer) this.game.shake(def.kind === 'rocket' ? 0.35 : 0.08);
  }

  spawnBullet(owner, def, pos, dir) {
    const mesh = new THREE.Mesh(bulletGeo, this.bulletMat(def.color));
    mesh.position.copy(pos);
    mesh.quaternion.setFromUnitVectors(Z_AXIS, dir);
    const core = new THREE.Mesh(bulletCoreGeo, this.bulletMat(def.color));
    core.position.z = -0.4;
    mesh.add(core);
    this.game.scene.add(mesh);
    this.list.push({
      type: 'bullet', owner, def, damage: def.damage, splash: 0,
      pos: pos.clone(), vel: dir.clone().multiplyScalar(def.speed),
      life: def.kind === 'rocket' ? 5 : 1.4, mesh, radius: 0.32,
    });
  }

  spawnRocket(owner, def, pos, dir) {
    const group = new THREE.Group();
    const mat = this.rocketMat(def.color);
    const body = new THREE.Mesh(rocketBodyGeo, mat);
    group.add(body);
    const nose = new THREE.Mesh(rocketNoseGeo, mat);
    nose.position.z = 0.75;
    group.add(nose);
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
    const flame = new THREE.Mesh(rocketNoseGeo, flameMat);
    flame.position.z = -0.85;
    flame.rotation.x = -Math.PI / 2;
    flame.scale.set(0.8, 2.2, 0.8);
    group.add(flame);
    for (let i = 0; i < 3; i++) {
      const fin = new THREE.Mesh(rocketFinGeo, mat);
      fin.position.z = -0.42;
      fin.rotation.z = (i / 3) * Math.PI * 2;
      fin.position.x = Math.cos(fin.rotation.z) * 0.24;
      fin.position.y = Math.sin(fin.rotation.z) * 0.24;
      group.add(fin);
    }
    group.position.copy(pos);
    group.quaternion.setFromUnitVectors(Z_AXIS, dir);
    this.game.scene.add(group);
    this.list.push({
      type: 'rocket', owner, def, damage: def.damage, splash: def.splash,
      pos: pos.clone(), vel: dir.clone().multiplyScalar(def.speed),
      life: 5, mesh: group, target: null, retarget: 0, radius: 0.5,
    });
  }

  spawnMine(owner, def, pos) {
    const group = new THREE.Group();
    const base = new THREE.Mesh(mineBaseGeo, this.mineMat);
    base.position.y = 0.14;
    group.add(base);
    const dome = new THREE.Mesh(mineDomeGeo, this.mineMat);
    dome.position.y = 0.24;
    group.add(dome);
    for (let i = 0; i < 6; i++) {
      const spike = new THREE.Mesh(mineSpikeGeo, this.mineMat);
      const a = (i / 6) * Math.PI * 2;
      const px = Math.cos(a) * 0.44;
      const pz = Math.sin(a) * 0.44;
      spike.position.set(px, 0.52, pz);
      spike.rotation.z = Math.cos(a) * 0.6;
      spike.rotation.x = Math.sin(a) * 0.6;
      group.add(spike);
    }
    const light = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), this.mineGlowMat);
    light.position.y = 0.38;
    group.add(light);
    const gy = this.game.getGroundHeight(pos.x, pos.z);
    group.position.set(pos.x, gy + 0.05, pos.z);
    group.rotation.y = Math.random() * 6;
    this.game.scene.add(group);
    this.list.push({
      type: 'mine', owner, def, damage: def.damage, splash: def.splash,
      pos: new THREE.Vector3(pos.x, gy + 0.3, pos.z), vel: new THREE.Vector3(),
      life: 24, mesh: group, armed: 0.85, radius: 0.8, light,
    });
  }

  update(dt) {
    if (!this.list.length) return;
    const game = this.game;
    const karts = game.karts;

    for (const p of this.list) {
      if (p.dead) continue;
      p.life -= dt;

      if (p.type === 'mine') {
        p.armed -= dt;
        if (p.light) {
          const blink = p.armed > 0 ? 0.25 + Math.abs(Math.sin(game.elapsed * 24)) * 0.75 : 0.4 + Math.abs(Math.sin(game.elapsed * 7)) * 0.6;
          p.light.scale.setScalar(blink);
        }
        if (p.life <= 0) { this.kill(p); continue; }
        if (p.armed <= 0) {
          for (const k of karts) {
            if (!k.alive) continue;
            const dx = k.pos.x - p.pos.x;
            const dz = k.pos.z - p.pos.z;
            if (dx * dx + dz * dz < 3.1 * 3.1) {
              this.explode(p.pos.clone(), p.def, p.owner, 'mine');
              this.kill(p);
              break;
            }
          }
        }
        continue;
      }

      if (p.type === 'rocket') {
        p.retarget -= dt;
        if (p.retarget <= 0) {
          p.retarget = 0.25;
          p.target = game.findNearestEnemy(p.owner, p.pos, 70);
        }
        if (p.target && p.target.alive) {
          const desired = this._v.set(
            p.target.pos.x - p.pos.x,
            p.target.pos.y + 1.15 - p.pos.y,
            p.target.pos.z - p.pos.z,
          ).normalize();
          const cur = p.vel.clone().normalize();
          cur.lerp(desired, Math.min(1, 3.2 * dt)).normalize();
          p.vel.copy(cur.multiplyScalar(p.def.speed));
        }
        p.mesh.quaternion.setFromUnitVectors(Z_AXIS, p.vel.clone().normalize());
        const flame = p.mesh.children[2];
        if (flame) flame.scale.set(0.8 + Math.random() * 0.25, 2.0 + Math.random() * 0.7, 0.8);
      }

      // move with swept collision
      this._prev.copy(p.pos);
      p.pos.addScaledVector(p.vel, dt);

      if (p.pos.x < -game.bounds - 6 || p.pos.x > game.bounds + 6 || p.pos.z < -game.bounds - 6 || p.pos.z > game.bounds + 6 || p.pos.y < -4) {
        this.kill(p);
        continue;
      }

      // kart hits
      let hitKart = null;
      let hitPos = null;
      const seg = this._seg.subVectors(p.pos, this._prev);
      const segLen2 = seg.lengthSq();
      for (const k of karts) {
        if (!k.alive || k === p.owner) continue;
        const c = this._closest.set(k.pos.x, k.pos.y + 1.1, k.pos.z);
        let t = 0;
        if (segLen2 > 0.00001) t = clamp(this._v.subVectors(c, this._prev).dot(seg) / segLen2, 0, 1);
        const closest = this._v.copy(this._prev).addScaledVector(seg, t);
        const dxz = Math.hypot(closest.x - c.x, closest.z - c.z);
        if (dxz < 1.55 && Math.abs(closest.y - c.y) < 1.65) {
          hitKart = k;
          hitPos = closest.clone();
          break;
        }
      }

      if (hitKart) {
        const wasAlive = hitKart.alive;
        if (p.type === 'rocket') {
          this.explode(p.pos.clone(), p.def, p.owner, 'rocket');
        } else {
          hitKart.takeDamage(p.damage, p.owner);
          this.game.fx.hit(hitPos, p.vel.clone().normalize(), p.def.color);
          if (p.owner?.isPlayer) this.game.ui.hitmarker(!hitKart.alive && wasAlive);
        }
        this.kill(p);
        continue;
      }

      // static obstacle hits
      let blocked = false;
      for (const c of game.arena.colliders) {
        const dx = p.pos.x - c.x;
        const dz = p.pos.z - c.z;
        if (dx * dx + dz * dz < (c.r + 0.15) * (c.r + 0.15)) { blocked = true; break; }
      }

      // ground hits
      const gy = game.getGroundHeight(p.pos.x, p.pos.z);
      if (p.pos.y <= gy + 0.12) blocked = true;

      if (blocked) {
        if (p.type === 'rocket') {
          this.explode(new THREE.Vector3(p.pos.x, Math.max(gy + 0.2, p.pos.y), p.pos.z), p.def, p.owner, 'rocket');
        } else {
          this.game.fx.hit(p.pos.clone(), new THREE.Vector3(0, 1, 0), p.def.color);
        }
        this.kill(p);
        continue;
      }

      if (p.life <= 0) { this.kill(p); continue; }
      p.mesh.position.copy(p.pos);
    }

    // cleanup removed
    let write = 0;
    for (let i = 0; i < this.list.length; i++) {
      if (!this.list[i].dead) this.list[write++] = this.list[i];
    }
    this.list.length = write;
  }

  kill(p) {
    if (p.dead) return;
    p.dead = true;
    this.game.scene.remove(p.mesh);
  }

  explode(pos, def, owner, type = 'rocket') {
    const game = this.game;
    const radius = def.splash || 6;
    game.fx.explosion(pos, def.color, 1.35);
    game.fx.ring(new THREE.Vector3(pos.x, Math.max(game.getGroundHeight(pos.x, pos.z) + 0.12, pos.y - 0.4), pos.z), def.color, 1.5);
    game.audio.sfx('explosion');
    const distToPlayer = game.player ? pos.distanceTo(game.player.pos) : 999;
    if (distToPlayer < 30) game.shake(clamp(1 - distToPlayer / 30, 0.1, 0.75));

    for (const k of [...game.karts]) {
      if (!k.alive) continue;
      const d = Math.hypot(k.pos.x - pos.x, k.pos.y + 0.9 - pos.y, k.pos.z - pos.z);
      if (d < radius) {
        const falloff = 1 - (d / radius) * 0.6;
        const wasAlive = k.alive;
        k.takeDamage(def.damage * falloff, owner);
        if (owner?.isPlayer && k !== owner) game.ui.hitmarker(!k.alive && wasAlive);
      }
    }

    // chain reaction mines
    for (const other of [...this.list]) {
      if (other.dead || other === null || other.type !== 'mine') continue;
      if (other.pos.distanceTo(pos) < radius) {
        this.kill(other);
        this.explode(other.pos.clone(), other.def, other.owner, 'mine');
      }
    }
  }
}

function posFromMuzzle(m) {
  return m.clone();
}

/* ═══════════════════════════════════════════
   PICKUPS
   ═══════════════════════════════════════════ */
export class PickupManager {
  constructor(game) {
    this.game = game;
    this.pickups = [];
    this.group = new THREE.Group();
    game.scene.add(this.group);
    this._v = new THREE.Vector3();
    this.crateMat = new THREE.MeshStandardMaterial({
      color: 0xffb52e, roughness: 0.35, metalness: 0.25, emissive: 0xff7a00, emissiveIntensity: 0.28,
    });
    this.crateEdgeMat = new THREE.MeshStandardMaterial({ color: 0x8a4a00, roughness: 0.5, metalness: 0.4 });
    this.ringMat = new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false });
    this.qTex = makeQTexture();
    this.qMat = new THREE.SpriteMaterial({ map: this.qTex, transparent: true, depthWrite: false, depthTest: false });
    this._qMats = new Map();
  }

  reset() {
    for (const p of this.pickups) this.group.remove(p.mesh);
    this.pickups.length = 0;
    const points = this.game.arena.pickupSpawns || [];
    for (const pt of points) {
      this.create(pt.x, pt.z);
    }
  }

  clear() {
    for (const p of this.pickups) this.group.remove(p.mesh);
    this.pickups.length = 0;
  }

  create(x, z) {
    const g = new THREE.Group();
    const crate = new THREE.Mesh(pickupGeo, this.crateMat);
    crate.castShadow = true;
    g.add(crate);
    // edge frame
    for (const s of [-1, 1]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.13, 0.13), this.crateEdgeMat);
      bar.position.set(0, 0.68 * s, 0.71);
      g.add(bar);
    }
    const ring = new THREE.Mesh(pickupRingGeo, this.ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -0.95;
    g.add(ring);
    const q = new THREE.Sprite(this.qMat);
    q.scale.set(1.05, 1.05, 1);
    g.add(q);
    const y = this.game.getGroundHeight(x, z) + 1.15;
    g.position.set(x, y, z);
    this.group.add(g);
    this.pickups.push({
      x, z, baseY: y, active: true, timer: 0, mesh: g, ring,
      phase: Math.random() * Math.PI * 2,
    });
  }

  get activeCount() {
    return this.pickups.filter((p) => p.active).length;
  }

  activePickups() {
    return this.pickups.filter((p) => p.active);
  }

  nearest(x, z, maxDist = Infinity) {
    let best = null;
    let bestD2 = maxDist * maxDist;
    for (const p of this.pickups) {
      if (!p.active) continue;
      const dx = p.x - x;
      const dz = p.z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) { bestD2 = d2; best = p; }
    }
    return best;
  }

  update(dt) {
    const t = this.game.elapsed;
    for (const p of this.pickups) {
      if (p.active) {
        p.mesh.position.y = p.baseY + Math.sin(t * 2.1 + p.phase) * 0.22;
        p.mesh.rotation.y += dt * 1.6;
        const s = 1 + Math.sin(t * 3.2 + p.phase) * 0.05;
        p.mesh.scale.setScalar(s);
        p.ring.rotation.z += dt * 2;
        p.ring.scale.setScalar(1 + Math.sin(t * 4 + p.phase) * 0.12);
        for (const k of this.game.karts) {
          if (!k.alive) continue;
          const dx = k.pos.x - p.x;
          const dz = k.pos.z - p.z;
          if (dx * dx + dz * dz < 2.6 * 2.6 && Math.abs(k.pos.y - p.baseY) < 3.2) {
            this.collect(k, p);
            break;
          }
        }
      } else {
        p.timer -= dt;
        if (p.timer <= 0) {
          p.active = true;
          p.mesh.visible = true;
          this.game.fx.ring(new THREE.Vector3(p.x, p.baseY - 0.6, p.z), 0xffd23f, 0.8);
        }
      }
    }
  }

  collect(kart, p) {
    p.active = false;
    p.mesh.visible = false;
    p.timer = 8 + Math.random() * 5;
    this.game.fx.ring(new THREE.Vector3(p.x, p.baseY - 0.7, p.z), 0xffe066, 1.2);
    this.game.audio.sfx('pickup');

    const roll = Math.random();
    if (roll < 0.13) {
      kart.health = Math.min(kart.maxHealth, kart.health + 35);
      kart.updateTag();
      if (kart.isPlayer) {
        this.game.ui.setHealth(kart.health, kart.maxHealth);
        this.game.ui.toast('REPAIRED +35');
        this.game.ui.hitmarkerFlash('#9dff3f');
      }
      return;
    }

    let total = 0;
    for (const w of WEAPON_POOL) total += w.weight;
    let r = Math.random() * total;
    let type = WEAPON_POOL[0].type;
    for (const w of WEAPON_POOL) {
      r -= w.weight;
      if (r <= 0) { type = w.type; break; }
    }
    kart.equip(type);
    if (kart.isPlayer) {
      const def = WEAPON_DEFS[type];
      this.game.ui.toast(`${def.icon} ${def.name}!`);
      this.game.ui.setWeapon(type, kart.ammo);
      this.game.ui.hitmarkerFlash(def.color);
    }
  }
}

function makeQTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 104px Bahnschrift, "Arial Black", Arial, sans-serif';
  ctx.lineWidth = 12;
  ctx.strokeStyle = 'rgba(70,30,0,0.9)';
  ctx.strokeText('?', 64, 68);
  const g = ctx.createLinearGradient(0, 20, 0, 108);
  g.addColorStop(0, '#fff8d6');
  g.addColorStop(1, '#ffd23f');
  ctx.fillStyle = g;
  ctx.fillText('?', 64, 68);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
