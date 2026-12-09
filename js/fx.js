import * as THREE from '../vendor/three.module.js';

const TAU = Math.PI * 2;
const MAX_PARTICLES = 800;
const RING_POOL = 16;
const FLASH_POOL = 8;
const LIGHT_POOL = 2;

const PARTICLE_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;

  uniform float uViewportHeight;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = aColor;
    vAlpha = aAlpha;

    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    float depth = max(-mvPosition.z, 0.001);
    gl_PointSize = clamp(
      aSize * uViewportHeight * 0.5 * projectionMatrix[1][1] / depth,
      0.0,
      220.0
    );
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const PARTICLE_FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    if (vAlpha <= 0.002) discard;

    float mask = texture2D(uMap, gl_PointCoord).a;
    float alpha = mask * vAlpha;
    if (alpha <= 0.002) discard;

    gl_FragColor = vec4(vColor, alpha);
  }
`;

function makeGlowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0.0, 'rgba(255,255,255,1)');
  g.addColorStop(0.22, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.38)');
  g.addColorStop(0.78, 'rgba(255,255,255,0.08)');
  g.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function makeFlareTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  ctx.translate(64, 64);
  ctx.globalCompositeOperation = 'lighter';

  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 64);
  g.addColorStop(0.0, 'rgba(255,255,255,1)');
  g.addColorStop(0.12, 'rgba(255,255,255,0.98)');
  g.addColorStop(0.32, 'rgba(255,255,255,0.42)');
  g.addColorStop(0.68, 'rgba(255,255,255,0.08)');
  g.addColorStop(1.0, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(-64, -64, 128, 128);

  for (let i = 0; i < 2; i++) {
    ctx.save();
    ctx.rotate(i * Math.PI * 0.5);
    const lg = ctx.createLinearGradient(-64, 0, 64, 0);
    lg.addColorStop(0.0, 'rgba(255,255,255,0)');
    lg.addColorStop(0.34, 'rgba(255,255,255,0.04)');
    lg.addColorStop(0.5, 'rgba(255,255,255,0.9)');
    lg.addColorStop(0.66, 'rgba(255,255,255,0.04)');
    lg.addColorStop(1.0, 'rgba(255,255,255,0)');
    ctx.fillStyle = lg;
    ctx.fillRect(-64, -1.4, 128, 2.8);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Pooled visual effects for the kart game.
 *
 * Particle motion is simulated on the CPU into a single THREE.Points buffer.
 * Rings, muzzle flashes and explosion lights are also pool-backed, so calling
 * the public effect methods does not allocate scene objects or geometry.
 */
export class FX {
  constructor(scene) {
    if (!scene) throw new Error('FX requires a THREE.Scene');

    this.scene = scene;

    this._group = new THREE.Group();
    this._group.name = 'FX';
    scene.add(this._group);

    this._white = new THREE.Color(0xffffff);
    this._baseR = 1;
    this._baseG = 1;
    this._baseB = 1;

    this._viewportHeight = 720;

    this._initParticles();
    this._initRings();
    this._initFlashes();
    this._initLights();
    this._updateViewport();
  }

  /* ------------------------------------------------------------------ */
  /* Public API                                                          */
  /* ------------------------------------------------------------------ */

  update(dt) {
    const delta = Number(dt);
    if (!Number.isFinite(delta) || delta <= 0) return;

    const step = delta > 0.05 ? 0.05 : delta;
    this._updateViewport();
    this._updateParticles(step);
    this._updateRings(step);
    this._updateFlashes(step);
    this._updateLights(step);
  }

  explosion(position, color = 0xffa53a, scale = 1) {
    const sc = clamp(Number(scale) || 1, 0.25, 5);
    const px = coord(position, 'x');
    const py = coord(position, 'y');
    const pz = coord(position, 'z');

    this._setColor(color);

    // 25-particle fireball: 4 hot core puffs, 15 outward flame balls,
    // 6 fast embers. All use the same pooled points buffer.
    for (let i = 0; i < 25; i++) {
      const u = Math.random() * 2 - 1;
      const theta = Math.random() * TAU;
      const radial = Math.sqrt(Math.max(0, 1 - u * u));
      const dx = radial * Math.cos(theta);
      const dy = u;
      const dz = radial * Math.sin(theta);

      const core = i < 4;
      const ember = i >= 19;

      let speed = core
        ? 2 + Math.random() * 4
        : ember
          ? 9 + Math.random() * 9
          : 5 + Math.random() * 8;
      speed *= Math.sqrt(sc);

      const life = core
        ? 0.55 + Math.random() * 0.4
        : ember
          ? 0.35 + Math.random() * 0.45
          : 0.4 + Math.random() * 0.35;

      const size0 = (core
        ? 1.1 + Math.random() * 0.65
        : ember
          ? 0.15 + Math.random() * 0.12
          : 0.55 + Math.random() * 0.45) * sc;
      const size1 = core ? size0 * 1.45 : ember ? size0 * 0.2 : size0 * 0.22;

      const heat = core
        ? 0.72 + Math.random() * 0.25
        : ember
          ? 0.5 + Math.random() * 0.45
          : Math.random() * 0.55;

      const r = this._baseR + (1.0 - this._baseR) * heat;
      const g = this._baseG + (0.93 - this._baseG) * heat;
      const b = this._baseB + (0.52 - this._baseB) * heat;

      const jitter = (0.08 + Math.random() * 0.26) * sc;
      this._spawn(
        px + dx * jitter,
        py + dy * jitter + Math.random() * 0.12 * sc,
        pz + dz * jitter,
        dx * speed,
        dy * speed + 0.8 * sc,
        dz * speed,
        life,
        size0,
        size1,
        r,
        g,
        b,
        0.95,
        ember ? -8 : core ? -0.4 : -2.4,
        core ? 1.7 : ember ? 1.0 : 2.2
      );
    }

    this._smokeBurst(px, py, pz, 8, 0x555566, sc * 1.2);
    this.ring(position, color, sc * 1.35);
    this._flashLight(px, py, pz, color, sc);
    this._commitParticles();
  }

  sparks(position, color = 0xffcc55, count = 10, speed = 10) {
    const px = coord(position, 'x');
    const py = coord(position, 'y');
    const pz = coord(position, 'z');
    const n = clamp(Math.floor(Number(count) || 0), 0, 64);
    const maxSpeed = clamp(Number(speed) || 10, 0.1, 50);

    this._setColor(color);

    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1;
      const theta = Math.random() * TAU;
      const radial = Math.sqrt(Math.max(0, 1 - u * u));
      const dx = radial * Math.cos(theta);
      const dy = u;
      const dz = radial * Math.sin(theta);
      const sp = maxSpeed * (0.45 + Math.random() * 0.85);

      const heat = 0.25 + Math.random() * 0.65;
      const r = this._baseR + (1.0 - this._baseR) * heat;
      const g = this._baseG + (1.0 - this._baseG) * heat;
      const b = this._baseB + (0.8 - this._baseB) * heat;

      const size = 0.06 + Math.random() * 0.13;
      this._spawn(
        px + (Math.random() - 0.5) * 0.12,
        py + (Math.random() - 0.5) * 0.12,
        pz + (Math.random() - 0.5) * 0.12,
        dx * sp,
        dy * sp + 0.7,
        dz * sp,
        0.18 + Math.random() * 0.55,
        size,
        size * 0.25,
        r,
        g,
        b,
        0.9 + Math.random() * 0.1,
        -13,
        1.1
      );
    }

    this._commitParticles();
  }

  muzzle(position, direction, color = 0xffdd66) {
    const px = coord(position, 'x');
    const py = coord(position, 'y');
    const pz = coord(position, 'z');

    let dx = coord(direction, 'x');
    let dy = coord(direction, 'y');
    let dz = coord(direction, 'z');
    let len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (len < 0.00001) {
      dx = 0;
      dy = 0;
      dz = -1;
      len = 1;
    }
    dx /= len;
    dy /= len;
    dz /= len;

    this._spawnFlash(
      px + dx * 0.26,
      py + dy * 0.26,
      pz + dz * 0.26,
      color,
      0.58 + Math.random() * 0.22,
      0.07
    );

    this._setColor(color);

    for (let i = 0; i < 7; i++) {
      let sx = dx + (Math.random() - 0.5) * 0.9;
      let sy = dy + (Math.random() - 0.5) * 0.9;
      let sz = dz + (Math.random() - 0.5) * 0.9;
      const sl = Math.sqrt(sx * sx + sy * sy + sz * sz) || 1;
      sx /= sl;
      sy /= sl;
      sz /= sl;

      const sp = 10 + Math.random() * 10;
      const heat = 0.45 + Math.random() * 0.55;
      const r = this._baseR + (1.0 - this._baseR) * heat;
      const g = this._baseG + (1.0 - this._baseG) * heat;
      const b = this._baseB + (0.85 - this._baseB) * heat;

      const size = 0.07 + Math.random() * 0.1;
      this._spawn(
        px + dx * 0.2 + (Math.random() - 0.5) * 0.08,
        py + dy * 0.2 + (Math.random() - 0.5) * 0.08,
        pz + dz * 0.2 + (Math.random() - 0.5) * 0.08,
        sx * sp,
        sy * sp,
        sz * sp,
        0.12 + Math.random() * 0.28,
        size,
        size * 0.18,
        r,
        g,
        b,
        1,
        -9,
        1.6
      );
    }

    this._commitParticles();
  }

  smoke(position, count = 5, color = 0x555566) {
    const px = coord(position, 'x');
    const py = coord(position, 'y');
    const pz = coord(position, 'z');
    const n = clamp(Math.floor(Number(count) || 0), 0, 64);

    this._smokeBurst(px, py, pz, n, color, 1);
    this._commitParticles();
  }

  dust(position, velocity, color = 0xaa9977) {
    const px = coord(position, 'x');
    const py = coord(position, 'y');
    const pz = coord(position, 'z');
    const vx = coord(velocity, 'x');
    const vz = coord(velocity, 'z');

    this._setColor(color);

    for (let i = 0; i < 2; i++) {
      const angle = Math.random() * TAU;
      const side = 0.2 + Math.random() * 0.55;
      const size = 0.28 + Math.random() * 0.24;
      const shade = 0.72 + Math.random() * 0.34;

      this._spawn(
        px + Math.cos(angle) * 0.16,
        py + 0.05 + Math.random() * 0.18,
        pz + Math.sin(angle) * 0.16,
        vx * 0.06 + Math.cos(angle) * side,
        0.25 + Math.random() * 0.5,
        vz * 0.06 + Math.sin(angle) * side,
        0.45 + Math.random() * 0.55,
        size,
        size * (1.8 + Math.random() * 1.1),
        this._baseR * shade,
        this._baseG * shade,
        this._baseB * shade,
        0.16 + Math.random() * 0.11,
        0.12,
        1.25
      );
    }

    this._commitParticles();
  }

  boostTrail(position, color = 0x66ccff) {
    const px = coord(position, 'x');
    const py = coord(position, 'y');
    const pz = coord(position, 'z');

    this._setColor(color);

    const size = 0.2 + Math.random() * 0.16;
    this._spawn(
      px + (Math.random() - 0.5) * 0.14,
      py + (Math.random() - 0.5) * 0.1,
      pz + (Math.random() - 0.5) * 0.14,
      (Math.random() - 0.5) * 0.35,
      0.18 + Math.random() * 0.3,
      (Math.random() - 0.5) * 0.35,
      0.18 + Math.random() * 0.14,
      size,
      size * (1.8 + Math.random() * 0.7),
      this._baseR,
      this._baseG,
      this._baseB,
      0.42 + Math.random() * 0.16,
      0.3,
      2.7
    );

    const coreSize = 0.08 + Math.random() * 0.07;
    this._spawn(
      px + (Math.random() - 0.5) * 0.08,
      py + 0.03 + Math.random() * 0.08,
      pz + (Math.random() - 0.5) * 0.08,
      (Math.random() - 0.5) * 0.22,
      0.18 + Math.random() * 0.24,
      (Math.random() - 0.5) * 0.22,
      0.1 + Math.random() * 0.08,
      coreSize,
      coreSize * 0.3,
      this._baseR + (1 - this._baseR) * 0.7,
      this._baseG + (1 - this._baseG) * 0.7,
      this._baseB + (1 - this._baseB) * 0.7,
      0.85,
      0.25,
      3.2
    );

    this._commitParticles();
  }

  hit(position, normal, color = 0xff6644) {
    const px = coord(position, 'x');
    const py = coord(position, 'y');
    const pz = coord(position, 'z');

    let nx = coord(normal, 'x');
    let ny = coord(normal, 'y');
    let nz = coord(normal, 'z');
    let len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (len < 0.00001) {
      nx = 0;
      ny = 1;
      nz = 0;
      len = 1;
    }
    nx /= len;
    ny /= len;
    nz /= len;

    this._spawnFlash(
      px + nx * 0.06,
      py + ny * 0.06,
      pz + nz * 0.06,
      color,
      0.3 + Math.random() * 0.14,
      0.055
    );

    this._setColor(color);

    for (let i = 0; i < 12; i++) {
      let dx = nx + (Math.random() - 0.5) * 1.35;
      let dy = ny + (Math.random() - 0.5) * 1.35;
      let dz = nz + (Math.random() - 0.5) * 1.35;
      const dl = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      dx /= dl;
      dy /= dl;
      dz /= dl;

      const sp = 5 + Math.random() * 9;
      const heat = 0.2 + Math.random() * 0.7;
      const r = this._baseR + (1.0 - this._baseR) * heat;
      const g = this._baseG + (1.0 - this._baseG) * heat;
      const b = this._baseB + (0.78 - this._baseB) * heat;

      const size = 0.055 + Math.random() * 0.11;
      this._spawn(
        px + nx * 0.08 + (Math.random() - 0.5) * 0.08,
        py + ny * 0.08 + (Math.random() - 0.5) * 0.08,
        pz + nz * 0.08 + (Math.random() - 0.5) * 0.08,
        dx * sp,
        dy * sp + 0.4,
        dz * sp,
        0.18 + Math.random() * 0.42,
        size,
        size * 0.2,
        r,
        g,
        b,
        1,
        -13,
        1.4
      );
    }

    this._commitParticles();
  }

  ring(position, color = 0xffffff, scale = 1) {
    const sc = clamp(Number(scale) || 1, 0.1, 8);
    const px = coord(position, 'x');
    const py = coord(position, 'y') + 0.04;
    const pz = coord(position, 'z');

    const i = this._ringCursor;
    this._ringCursor = (this._ringCursor + 1) % RING_POOL;

    const mesh = this._ringMeshes[i];
    const mat = mesh.material;

    mesh.position.set(px, py, pz);
    mesh.scale.setScalar(0.35 * sc);
    mesh.visible = true;

    mat.color.setHex(color);
    mat.color.lerp(this._white, 0.35);
    mat.opacity = 0.82;

    this._ringLife[i] = 0.55;
    this._ringMaxLife[i] = 0.55;
    this._ringStartScale[i] = 0.35 * sc;
    this._ringEndScale[i] = 5.6 * sc;
    this._ringAlpha[i] = 0.82;
  }

  /* ------------------------------------------------------------------ */
  /* Particle pool                                                       */
  /* ------------------------------------------------------------------ */

  _initParticles() {
    const geometry = new THREE.BufferGeometry();

    const positions = new Float32Array(MAX_PARTICLES * 3);
    const colors = new Float32Array(MAX_PARTICLES * 3);
    const sizes = new Float32Array(MAX_PARTICLES);
    const alphas = new Float32Array(MAX_PARTICLES);

    const positionAttr = new THREE.BufferAttribute(positions, 3);
    const colorAttr = new THREE.BufferAttribute(colors, 3);
    const sizeAttr = new THREE.BufferAttribute(sizes, 1);
    const alphaAttr = new THREE.BufferAttribute(alphas, 1);

    positionAttr.setUsage(THREE.DynamicDrawUsage);
    colorAttr.setUsage(THREE.DynamicDrawUsage);
    sizeAttr.setUsage(THREE.DynamicDrawUsage);
    alphaAttr.setUsage(THREE.DynamicDrawUsage);

    geometry.setAttribute('position', positionAttr);
    geometry.setAttribute('aColor', colorAttr);
    geometry.setAttribute('aSize', sizeAttr);
    geometry.setAttribute('aAlpha', alphaAttr);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: makeGlowTexture() },
        uViewportHeight: { value: 720 },
      },
      vertexShader: PARTICLE_VERTEX,
      fragmentShader: PARTICLE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });

    const points = new THREE.Points(geometry, material);
    points.name = 'FX particles';
    points.frustumCulled = false;
    points.renderOrder = 30;
    this._group.add(points);

    this._points = points;
    this._geometry = geometry;
    this._particleMaterial = material;
    this._positionAttr = positionAttr;
    this._colorAttr = colorAttr;
    this._sizeAttr = sizeAttr;
    this._alphaAttr = alphaAttr;

    this._positions = positions;
    this._colors = colors;
    this._sizes = sizes;
    this._alphas = alphas;

    this._velX = new Float32Array(MAX_PARTICLES);
    this._velY = new Float32Array(MAX_PARTICLES);
    this._velZ = new Float32Array(MAX_PARTICLES);
    this._life = new Float32Array(MAX_PARTICLES);
    this._maxLife = new Float32Array(MAX_PARTICLES);
    this._gravity = new Float32Array(MAX_PARTICLES);
    this._drag = new Float32Array(MAX_PARTICLES);
    this._size0 = new Float32Array(MAX_PARTICLES);
    this._size1 = new Float32Array(MAX_PARTICLES);
    this._alpha0 = new Float32Array(MAX_PARTICLES);

    this._active = new Uint16Array(MAX_PARTICLES);
    this._activeCount = 0;
    this._free = new Uint16Array(MAX_PARTICLES);
    this._freeCount = MAX_PARTICLES;

    for (let i = 0; i < MAX_PARTICLES; i++) this._free[i] = i;
  }

  _setColor(color) {
    const hex = typeof color === 'number' && Number.isFinite(color)
      ? color >>> 0
      : 0xffffff;
    this._baseR = ((hex >> 16) & 255) / 255;
    this._baseG = ((hex >> 8) & 255) / 255;
    this._baseB = (hex & 255) / 255;
  }

  /**
   * Allocate and initialize one particle. Gravity is in units/s^2, drag is a
   * linear per-second damping coefficient.
   */
  _spawn(
    x, y, z,
    vx, vy, vz,
    life,
    size0, size1,
    r, g, b,
    alpha, gravity, drag
  ) {
    let p;

    if (this._freeCount > 0) {
      p = this._free[--this._freeCount];
    } else if (this._activeCount > 0) {
      // All 800 particles are busy - recycle the oldest active one.
      p = this._active[0];
      this._active[0] = this._active[--this._activeCount];
    } else {
      return;
    }

    const i3 = p * 3;
    this._positions[i3] = x;
    this._positions[i3 + 1] = y;
    this._positions[i3 + 2] = z;

    this._velX[p] = vx;
    this._velY[p] = vy;
    this._velZ[p] = vz;

    this._life[p] = Math.max(0.01, life);
    this._maxLife[p] = Math.max(0.01, life);
    this._gravity[p] = gravity;
    this._drag[p] = drag;
    this._size0[p] = size0;
    this._size1[p] = size1;
    this._alpha0[p] = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;

    this._colors[i3] = r;
    this._colors[i3 + 1] = g;
    this._colors[i3 + 2] = b;
    this._sizes[p] = size0;
    this._alphas[p] = this._alpha0[p];

    this._active[this._activeCount++] = p;
  }

  _commitParticles() {
    this._positionAttr.needsUpdate = true;
    this._colorAttr.needsUpdate = true;
    this._sizeAttr.needsUpdate = true;
    this._alphaAttr.needsUpdate = true;
  }

  _updateParticles(dt) {
    const positions = this._positions;
    let removed = false;

    for (let i = this._activeCount - 1; i >= 0; i--) {
      const p = this._active[i];
      this._life[p] -= dt;

      if (this._life[p] <= 0) {
        // Dead particles are hidden by zero size + zero alpha in the shared
        // points buffer, then their slot is returned to the free stack.
        this._sizes[p] = 0;
        this._alphas[p] = 0;

        const last = --this._activeCount;
        this._active[i] = this._active[last];
        this._free[this._freeCount++] = p;
        removed = true;
        continue;
      }

      const i3 = p * 3;
      const damp = Math.max(0, 1 - this._drag[p] * dt);

      let vx = this._velX[p] * damp;
      let vy = this._velY[p] * damp + this._gravity[p] * dt;
      let vz = this._velZ[p] * damp;

      this._velX[p] = vx;
      this._velY[p] = vy;
      this._velZ[p] = vz;

      positions[i3] += vx * dt;
      positions[i3 + 1] += vy * dt;
      positions[i3 + 2] += vz * dt;

      const t = 1 - this._life[p] / this._maxLife[p];
      const fade = 1 - t;
      this._alphas[p] = this._alpha0[p] * fade * fade;
      this._sizes[p] = this._size0[p] + (this._size1[p] - this._size0[p]) * t;
    }

    if (this._activeCount > 0 || removed) {
      this._positionAttr.needsUpdate = true;
      this._sizeAttr.needsUpdate = true;
      this._alphaAttr.needsUpdate = true;
    }
  }

  _smokeBurst(x, y, z, count, color, scale) {
    if (count <= 0) return;

    const sc = clamp(Number(scale) || 1, 0.1, 6);
    this._setColor(color);

    for (let i = 0; i < count; i++) {
      const angle = Math.random() * TAU;
      const radius = Math.random() * 0.42 * sc;
      const size = (0.34 + Math.random() * 0.38) * sc;
      const shade = 0.72 + Math.random() * 0.42;

      this._spawn(
        x + Math.cos(angle) * radius,
        y + Math.random() * 0.28 * sc,
        z + Math.sin(angle) * radius,
        Math.cos(angle) * (0.15 + Math.random() * 0.45),
        0.5 + Math.random() * 0.9,
        Math.sin(angle) * (0.15 + Math.random() * 0.45),
        1.1 + Math.random() * 1.15,
        size,
        size * (2.0 + Math.random() * 1.35),
        this._baseR * shade,
        this._baseG * shade,
        this._baseB * shade,
        0.17 + Math.random() * 0.16,
        0.16,
        0.72
      );
    }
  }

  _updateViewport() {
    const win = typeof window !== 'undefined' ? window : null;
    const height = win
      ? (win.innerHeight || 720) * Math.min(win.devicePixelRatio || 1, 2)
      : 720;

    if (height !== this._viewportHeight) {
      this._viewportHeight = height;
      this._particleMaterial.uniforms.uViewportHeight.value = height;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Expanding shockwave rings                                           */
  /* ------------------------------------------------------------------ */

  _initRings() {
    const geometry = new THREE.RingGeometry(0.8, 1, 64, 1);
    this._ringGeometry = geometry;
    this._ringMeshes = new Array(RING_POOL);
    this._ringLife = new Float32Array(RING_POOL);
    this._ringMaxLife = new Float32Array(RING_POOL);
    this._ringStartScale = new Float32Array(RING_POOL);
    this._ringEndScale = new Float32Array(RING_POOL);
    this._ringAlpha = new Float32Array(RING_POOL);
    this._ringCursor = 0;

    for (let i = 0; i < RING_POOL; i++) {
      const material = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: true,
        side: THREE.DoubleSide,
        toneMapped: false,
        fog: false,
      });

      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `FX ring ${i}`;
      mesh.rotation.x = -Math.PI * 0.5;
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 20;
      this._group.add(mesh);
      this._ringMeshes[i] = mesh;
    }
  }

  _updateRings(dt) {
    for (let i = 0; i < RING_POOL; i++) {
      if (this._ringLife[i] <= 0) continue;

      this._ringLife[i] -= dt;
      const mesh = this._ringMeshes[i];

      if (this._ringLife[i] <= 0) {
        mesh.visible = false;
        mesh.material.opacity = 0;
        continue;
      }

      const t = 1 - this._ringLife[i] / this._ringMaxLife[i];
      const smooth = 1 - (1 - t) * (1 - t) * (1 - t);
      const radius = this._ringStartScale[i] +
        (this._ringEndScale[i] - this._ringStartScale[i]) * smooth;

      mesh.scale.setScalar(radius);
      mesh.material.opacity = this._ringAlpha[i] * (1 - t) * (1 - t);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Muzzle / impact flare sprites                                       */
  /* ------------------------------------------------------------------ */

  _initFlashes() {
    const texture = makeFlareTexture();

    this._flashSprites = new Array(FLASH_POOL);
    this._flashLife = new Float32Array(FLASH_POOL);
    this._flashMaxLife = new Float32Array(FLASH_POOL);
    this._flashSize = new Float32Array(FLASH_POOL);
    this._flashAlpha = new Float32Array(FLASH_POOL);
    this._flashCursor = 0;

    for (let i = 0; i < FLASH_POOL; i++) {
      const material = new THREE.SpriteMaterial({
        map: texture,
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: true,
        toneMapped: false,
        fog: false,
      });

      const sprite = new THREE.Sprite(material);
      sprite.name = `FX flash ${i}`;
      sprite.visible = false;
      sprite.renderOrder = 31;
      sprite.scale.setScalar(0.5);
      this._group.add(sprite);
      this._flashSprites[i] = sprite;
    }
  }

  _spawnFlash(x, y, z, color, size, life) {
    const i = this._flashCursor;
    this._flashCursor = (this._flashCursor + 1) % FLASH_POOL;

    const sprite = this._flashSprites[i];
    const material = sprite.material;

    sprite.position.set(x, y, z);
    sprite.scale.setScalar(size);
    sprite.visible = true;

    material.color.setHex(color);
    material.opacity = 0.95;
    material.rotation = Math.random() * TAU;

    this._flashLife[i] = life;
    this._flashMaxLife[i] = life;
    this._flashSize[i] = size;
    this._flashAlpha[i] = 0.95;
  }

  _updateFlashes(dt) {
    for (let i = 0; i < FLASH_POOL; i++) {
      if (this._flashLife[i] <= 0) continue;

      this._flashLife[i] -= dt;
      const sprite = this._flashSprites[i];

      if (this._flashLife[i] <= 0) {
        sprite.visible = false;
        sprite.material.opacity = 0;
        continue;
      }

      const t = 1 - this._flashLife[i] / this._flashMaxLife[i];
      const fade = 1 - t;
      sprite.scale.setScalar(this._flashSize[i] * (0.72 + t * 1.05));
      sprite.material.opacity = this._flashAlpha[i] * fade * fade;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Explosion point lights                                              */
  /* ------------------------------------------------------------------ */

  _initLights() {
    this._lights = new Array(LIGHT_POOL);
    this._lightLife = new Float32Array(LIGHT_POOL);
    this._lightMaxLife = new Float32Array(LIGHT_POOL);
    this._lightIntensity = new Float32Array(LIGHT_POOL);
    this._lightCursor = 0;

    for (let i = 0; i < LIGHT_POOL; i++) {
      // Always visible with intensity 0 so the light count stays constant and
      // materials are not recompiled when an explosion happens.
      const light = new THREE.PointLight(0xffffff, 0, 18, 2);
      light.name = `FX flash light ${i}`;
      light.visible = true;
      light.intensity = 0;
      light.castShadow = false;
      this._group.add(light);
      this._lights[i] = light;
    }
  }

  _flashLight(x, y, z, color, scale) {
    const sc = clamp(Number(scale) || 1, 0.25, 5);
    const i = this._lightCursor;
    this._lightCursor = (this._lightCursor + 1) % LIGHT_POOL;

    const light = this._lights[i];
    light.position.set(x, y, z);
    light.color.setHex(color);
    light.distance = 18 * sc;
    light.intensity = 135 * sc * sc;

    this._lightLife[i] = 0.24;
    this._lightMaxLife[i] = 0.24;
    this._lightIntensity[i] = light.intensity;
  }

  _updateLights(dt) {
    for (let i = 0; i < LIGHT_POOL; i++) {
      if (this._lightLife[i] <= 0) continue;

      this._lightLife[i] -= dt;
      if (this._lightLife[i] <= 0) {
        this._lightLife[i] = 0;
        this._lights[i].intensity = 0;
        continue;
      }

      const q = this._lightLife[i] / this._lightMaxLife[i];
      this._lights[i].intensity = this._lightIntensity[i] * q * q;
    }
  }
}

function coord(value, component) {
  if (value && Number.isFinite(value[component])) return value[component];
  return 0;
}

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}
