import { clamp, angleDiff } from './utils.js';

export const DIFFICULTY = {
  easy: {
    label: 'CHILL', reaction: 0.55, aimJitter: 0.1, range: 30, throttle: 0.82,
    fireChance: 0.8, boostChance: 0.25, retarget: 0.55,
  },
  normal: {
    label: 'NORMAL', reaction: 0.3, aimJitter: 0.07, range: 38, throttle: 0.93,
    fireChance: 0.9, boostChance: 0.6, retarget: 0.4,
  },
  hard: {
    label: 'INSANE', reaction: 0.12, aimJitter: 0.022, range: 48, throttle: 1,
    fireChance: 1, boostChance: 1, retarget: 0.28,
  },
};

export class Bot {
  constructor(game, kart, difficulty = 'normal') {
    this.game = game;
    this.kart = kart;
    this.profile = DIFFICULTY[difficulty] || DIFFICULTY.normal;
    kart.aimJitter = this.profile.aimJitter;

    this.input = { throttle: 0, steer: 0, boost: false, fire: false };
    this.target = null;
    this.retarget = Math.random() * 0.4;
    this.seek = null;
    this.seekTimer = Math.random() * 2;
    this.reaction = this.profile.reaction;
    this.stuck = 0;
    this.reverseTimer = 0;
    this.reverseSteer = 1;
    this.boostTimer = 0;
    this.orbitDir = Math.random() < 0.5 ? 1 : -1;
    this.orbitSwitch = 2 + Math.random() * 4;
    this.aggression = 0.75 + Math.random() * 0.3;
    this.aimPoint = { x: kart.pos.x, z: kart.pos.z };
  }

  update(dt) {
    const k = this.kart;
    const input = this.input;
    input.fire = false;
    input.boost = false;

    if (!k.alive) {
      input.throttle = 0;
      input.steer = 0;
      return input;
    }

    this.retarget -= dt;
    this.orbitSwitch -= dt;
    if (this.orbitSwitch <= 0) {
      this.orbitSwitch = 3 + Math.random() * 4;
      if (Math.random() < 0.45) this.orbitDir *= -1;
    }

    if (this.retarget <= 0 || !this.target || !this.target.alive) {
      let nextTarget = this.game.findNearestEnemy(k, k.pos, 400);
      // Spread the aggro around so one kart doesn't get mobbed every time.
      if (Math.random() < 0.3) {
        const others = this.game.karts.filter((other) => other !== k && other.alive);
        if (others.length) nextTarget = others[Math.floor(Math.random() * others.length)];
      }
      if (nextTarget !== this.target) this.reaction = this.profile.reaction;
      this.target = nextTarget;
      this.retarget = this.profile.retarget + Math.random() * 0.25;
    }
    const target = this.target;
    k.aimTarget = target;

    // decide whether to go shopping for a crate
    this.seekTimer -= dt;
    if (this.seekTimer <= 0) {
      this.seekTimer = 2.4 + Math.random() * 1.5;
      const needWeapon = k.weapon === 'blaster';
      const needHealth = k.health < 55;
      const near = this.game.pickups.nearest(k.pos.x, k.pos.z, 42);
      if (near && (needWeapon || needHealth) && (!target || k.pos.distanceTo(target.pos) > 9)) {
        this.seek = near;
      } else {
        this.seek = null;
      }
    }
    if (this.seek && (!this.seek.active)) this.seek = null;

    const dist = target ? Math.hypot(target.pos.x - k.pos.x, target.pos.z - k.pos.z) : 999;

    // pick a point to drive toward
    let ax, az;
    if (this.seek) {
      ax = this.seek.x;
      az = this.seek.z;
    } else if (target) {
      const tx = target.pos.x + target.vel.x * 0.18;
      const tz = target.pos.z + target.vel.z * 0.18;
      if (dist < 19) {
        const rel = Math.atan2(k.pos.x - tx, k.pos.z - tz);
        const orbit = rel + this.orbitDir * 0.95;
        ax = tx + Math.sin(orbit) * 15;
        az = tz + Math.cos(orbit) * 15;
      } else {
        ax = tx;
        az = tz;
      }
    } else {
      ax = Math.sin(this.game.elapsed * 0.4 + k.aimPhase) * 20;
      az = Math.cos(this.game.elapsed * 0.33 + k.aimPhase) * 20;
    }

    let desiredYaw = Math.atan2(ax - k.pos.x, az - k.pos.z);

    // keep away from the arena walls
    const edge = this.game.bounds - 9;
    if (Math.abs(k.pos.x) > edge || Math.abs(k.pos.z) > edge) {
      const centerYaw = Math.atan2(-k.pos.x, -k.pos.z);
      const w = clamp((Math.max(Math.abs(k.pos.x), Math.abs(k.pos.z)) - edge) / 9, 0, 1);
      desiredYaw += angleDiff(centerYaw, desiredYaw) * (0.35 + w * 0.6);
    }

    // steer around static props
    const fwdX = Math.sin(k.yaw);
    const fwdZ = Math.cos(k.yaw);
    for (const c of this.game.arena.colliders) {
      const dx = c.x - k.pos.x;
      const dz = c.z - k.pos.z;
      const d = Math.hypot(dx, dz);
      const ahead = dx * fwdX + dz * fwdZ;
      if (ahead > 0 && d < c.r + 7 && ahead < d + 3) {
        const side = dx * fwdZ - dz * fwdX;
        const strength = (1 - d / (c.r + 7)) * 1.1;
        desiredYaw -= Math.sign(side || 1) * strength;
      }
    }

    // avoid ramming other karts head on (unless very close)
    for (const other of this.game.karts) {
      if (other === k || !other.alive) continue;
      const dx = other.pos.x - k.pos.x;
      const dz = other.pos.z - k.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 5.5 && d > 0.1) {
        const ahead = dx * fwdX + dz * fwdZ;
        if (ahead > 0) {
          const side = dx * fwdZ - dz * fwdX;
          desiredYaw -= Math.sign(side || 1) * (1 - d / 5.5) * 0.5;
        }
      }
    }

    let err = angleDiff(desiredYaw, k.yaw);
    let steer = clamp(err * 2.4, -1, 1);
    let throttle = this.profile.throttle;

    if (Math.abs(err) > 1.25) throttle *= 0.5;
    if (this.seek && dist < 8) throttle *= 0.75;
    if (target && dist < 5 && this.kart.weapon === 'mine') throttle *= 0.8;

    // unstick
    const speed = k.vel.length();
    if (speed < 2.4 && throttle > 0.2) this.stuck += dt;
    else this.stuck = Math.max(0, this.stuck - dt * 2.2);
    if (this.stuck > 1.1) {
      this.reverseTimer = 0.9;
      this.reverseSteer = Math.random() < 0.5 ? 1 : -1;
      this.stuck = 0;
    }
    if (this.reverseTimer > 0) {
      this.reverseTimer -= dt;
      if (this.reverseTimer < 0) this.reverseTimer = 0;
      throttle = -1;
      steer = this.reverseSteer;
      err = 0;
    }

    input.throttle = throttle;
    input.steer = steer;

    // shooting
    if (target && target.alive && this.reverseTimer <= 0) {
      const aimYaw = Math.atan2(target.pos.x - k.pos.x, target.pos.z - k.pos.z);
      const aimErr = Math.abs(angleDiff(aimYaw, k.turretWorldYaw));
      const inRange = dist < this.profile.range + (this.profile.range - 30) * 0.2;
      const clear = Math.abs(angleDiff(aimYaw, k.yaw)) < 2.0;
      if (inRange && aimErr < 0.5 && clear) {
        this.reaction -= dt;
        if (this.reaction <= 0) {
          input.fire = Math.random() < this.profile.fireChance;
        }
      } else {
        this.reaction = Math.max(this.reaction, this.profile.reaction * 0.5);
      }
    }

    // boost on straights
    this.boostTimer -= dt;
    if (this.boostTimer <= 0 && k.boostMeter > 0.4 && Math.abs(err) < 0.22 && (!target || dist > 12)) {
      if (Math.random() < 0.8 * this.profile.boostChance * dt * 4) this.boostTimer = 0.7 + Math.random() * 0.6;
    }
    if (this.boostTimer > 0 && k.boostMeter > 0.04 && !this.reverseTimer) {
      input.boost = true;
    }

    return input;
  }
}
