import * as THREE from '../vendor/three.module.js';

/**
 * Smash Karts style battle arena.
 *
 * Coordinate system: +Y is up, the playable square is centered on the origin.
 * Karts get their height by raycasting downwards against the `ground` meshes.
 */
export const ARENA = { half: 52 };

const HALF = ARENA.half;
const TAU = Math.PI * 2;

/* --------------------------------------------------------------------------
 * Procedural textures (no external assets)
 * ------------------------------------------------------------------------ */

function canvasTexture(width, height, paint, { repeatX = 1, repeatY = 1 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  paint(ctx, width, height);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = 4;
  return texture;
}

function makeCheckerTexture() {
  return canvasTexture(256, 256, (ctx, w, h) => {
    const cells = 4;
    const size = w / cells;
    const colors = ['#165a66', '#272047'];

    for (let y = 0; y < cells; y += 1) {
      for (let x = 0; x < cells; x += 1) {
        ctx.fillStyle = colors[(x + y) % 2];
        ctx.fillRect(x * size, y * size, size, size);

        // Sparse warm accents keep the checker from feeling flat.
        if ((x === 1 && y === 0) || (x === 3 && y === 2) || (x === 0 && y === 3)) {
          ctx.fillStyle = 'rgba(255, 139, 67, 0.16)';
          ctx.fillRect(x * size + 4, y * size + 4, size - 8, size - 8);
        }

        // Tiny corner brackets on a few tiles.
        if ((x + y * 3) % 5 === 0) {
          ctx.strokeStyle = 'rgba(62, 235, 215, 0.24)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x * size + size - 13, y * size + 8);
          ctx.lineTo(x * size + size - 8, y * size + 8);
          ctx.lineTo(x * size + size - 8, y * size + 13);
          ctx.stroke();
        }
      }
    }

    // Fine seams between tiles.
    ctx.strokeStyle = 'rgba(5, 16, 26, 0.55)';
    ctx.lineWidth = 3;
    for (let i = 0; i <= cells; i += 1) {
      ctx.beginPath();
      ctx.moveTo(i * size, 0);
      ctx.lineTo(i * size, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * size);
      ctx.lineTo(w, i * size);
      ctx.stroke();
    }

    // Subtle inner highlight on every tile edge.
    ctx.strokeStyle = 'rgba(132, 255, 239, 0.055)';
    ctx.lineWidth = 1;
    for (let i = 0; i < cells; i += 1) {
      for (let j = 0; j < cells; j += 1) {
        ctx.strokeRect(i * size + 4, j * size + 4, size - 8, size - 8);
      }
    }
  }, { repeatX: 13, repeatY: 13 });
}

function makeWallTexture() {
  return canvasTexture(256, 128, (ctx, w, h) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, h);
    gradient.addColorStop(0, '#3b2764');
    gradient.addColorStop(0.55, '#2a1c4d');
    gradient.addColorStop(1, '#1c1439');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);

    // Broad diagonal inlays.
    ctx.strokeStyle = 'rgba(100, 67, 166, 0.35)';
    ctx.lineWidth = 18;
    for (let x = -h; x < w + h; x += 46) {
      ctx.beginPath();
      ctx.moveTo(x, h);
      ctx.lineTo(x + h, 0);
      ctx.stroke();
    }

    // Panel seams.
    ctx.strokeStyle = 'rgba(9, 6, 22, 0.65)';
    ctx.lineWidth = 5;
    for (let x = 0; x <= w; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(8, 6, 20, 0.5)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, h * 0.64);
    ctx.lineTo(w, h * 0.64);
    ctx.stroke();

    // Rivet dots.
    ctx.fillStyle = 'rgba(64, 216, 197, 0.28)';
    for (let x = 16; x < w; x += 32) {
      ctx.beginPath();
      ctx.arc(x, 15, 2, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, h - 14, 2, 0, TAU);
      ctx.fill();
    }
  }, { repeatX: 8, repeatY: 1 });
}

function makePlatformSideTexture() {
  return canvasTexture(512, 128, (ctx, w, h) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, h);
    gradient.addColorStop(0, '#6843a8');
    gradient.addColorStop(0.5, '#4b307d');
    gradient.addColorStop(1, '#302055');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);

    // Vertical strips wrap around the frustum.
    for (let x = 0; x < w; x += 64) {
      ctx.fillStyle = 'rgba(31, 202, 185, 0.26)';
      ctx.fillRect(x + 7, 0, 11, h);
      ctx.fillStyle = 'rgba(255, 143, 68, 0.20)';
      ctx.fillRect(x + 47, 0, 4, h);
      ctx.fillStyle = 'rgba(13, 8, 34, 0.28)';
      ctx.fillRect(x, 0, 3, h);
    }

    // Horizontal racing bands.
    ctx.fillStyle = 'rgba(255, 179, 94, 0.30)';
    ctx.fillRect(0, h * 0.22, w, 5);
    ctx.fillStyle = 'rgba(42, 233, 211, 0.34)';
    ctx.fillRect(0, h * 0.76, w, 5);

    // Scuffs.
    ctx.strokeStyle = 'rgba(12, 8, 29, 0.22)';
    ctx.lineWidth = 2;
    for (let x = 20; x < w; x += 37) {
      ctx.beginPath();
      ctx.moveTo(x, h * 0.42);
      ctx.lineTo(x + 9, h * 0.58);
      ctx.stroke();
    }
  }, { repeatX: 2, repeatY: 1 });
}

function makePlatformTopTexture() {
  return canvasTexture(512, 512, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    ctx.fillStyle = '#1a7074';
    ctx.fillRect(0, 0, w, h);

    // Soft radial sheen.
    const glow = ctx.createRadialGradient(cx, cy, 10, cx, cy, w * 0.52);
    glow.addColorStop(0, 'rgba(55, 224, 201, 0.35)');
    glow.addColorStop(0.65, 'rgba(27, 123, 129, 0.06)');
    glow.addColorStop(1, 'rgba(7, 28, 43, 0.26)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    // Radial spokes.
    ctx.strokeStyle = 'rgba(8, 36, 48, 0.22)';
    ctx.lineWidth = 7;
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * TAU;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 76, cy + Math.sin(a) * 76);
      ctx.lineTo(cx + Math.cos(a) * 250, cy + Math.sin(a) * 250);
      ctx.stroke();
    }

    // Concentric landing rings.
    const rings = [
      { r: 230, width: 12, color: 'rgba(255, 147, 69, 0.75)' },
      { r: 205, width: 4, color: 'rgba(255, 225, 154, 0.50)' },
      { r: 160, width: 9, color: 'rgba(42, 235, 212, 0.55)' },
      { r: 118, width: 5, color: 'rgba(255, 151, 75, 0.48)' },
      { r: 70, width: 8, color: 'rgba(44, 219, 202, 0.5)' }
    ];
    for (const ring of rings) {
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = ring.width;
      ctx.beginPath();
      ctx.arc(cx, cy, ring.r, 0, TAU);
      ctx.stroke();
    }

    // Center mark / battle diamond.
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = 'rgba(255, 146, 70, 0.82)';
    ctx.fillRect(-31, -31, 62, 62);
    ctx.fillStyle = '#1a7074';
    ctx.fillRect(-17, -17, 34, 34);
    ctx.fillStyle = 'rgba(73, 255, 231, 0.85)';
    ctx.fillRect(-7, -7, 14, 14);
    ctx.restore();

    // Fine outer checker ring.
    for (let i = 0; i < 24; i += 1) {
      const a0 = (i / 24) * TAU;
      const a1 = ((i + 1) / 24) * TAU;
      if (i % 2 === 0) {
        ctx.fillStyle = 'rgba(8, 30, 42, 0.20)';
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, 248, a0, a1);
        ctx.closePath();
        ctx.fill();
      }
    }
  });
}

function makeRampTopTexture() {
  return canvasTexture(128, 256, (ctx, w, h) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, h);
    gradient.addColorStop(0, '#269a98');
    gradient.addColorStop(0.55, '#1d7e83');
    gradient.addColorStop(1, '#17676f');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);

    // Darker speed lanes at the edges.
    ctx.fillStyle = 'rgba(8, 46, 54, 0.22)';
    ctx.fillRect(0, 0, 11, h);
    ctx.fillRect(w - 11, 0, 11, h);

    // Orange border and launch chevrons.
    ctx.strokeStyle = 'rgba(255, 162, 84, 0.9)';
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, w - 16, h - 16);

    ctx.strokeStyle = 'rgba(255, 190, 103, 0.92)';
    ctx.lineWidth = 13;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const y of [86, 137, 188]) {
      ctx.beginPath();
      ctx.moveTo(25, y);
      ctx.lineTo(64, y + 36);
      ctx.lineTo(103, y);
      ctx.stroke();
    }

    // A light center strip helps line up the approach.
    ctx.setLineDash([14, 12]);
    ctx.strokeStyle = 'rgba(94, 255, 236, 0.36)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(w / 2, 25);
    ctx.lineTo(w / 2, h - 25);
    ctx.stroke();
    ctx.setLineDash([]);
  });
}

function makeCrateTexture() {
  return canvasTexture(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#a85d2e';
    ctx.fillRect(0, 0, w, h);

    // Planks.
    for (let y = 0; y < h; y += 32) {
      ctx.fillStyle = y % 64 === 0 ? 'rgba(255, 183, 94, 0.13)' : 'rgba(77, 31, 16, 0.12)';
      ctx.fillRect(0, y + 2, w, 28);
      ctx.strokeStyle = 'rgba(70, 27, 15, 0.6)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Diagonal brace.
    ctx.strokeStyle = '#7d3e1e';
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(10, h - 10);
    ctx.lineTo(w - 10, 10);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 186, 101, 0.25)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(14, h - 14);
    ctx.lineTo(w - 14, 14);
    ctx.stroke();

    // Steel corner plates.
    ctx.fillStyle = '#463c43';
    for (const [x, y] of [[0, 0], [w - 18, 0], [0, h - 18], [w - 18, h - 18]]) {
      ctx.fillRect(x + 4, y + 4, 14, 14);
    }

    // Nails.
    ctx.fillStyle = 'rgba(255, 218, 154, 0.7)';
    for (const [x, y] of [[9, 9], [w - 9, 9], [9, h - 9], [w - 9, h - 9]]) {
      ctx.beginPath();
      ctx.arc(x, y, 2.2, 0, TAU);
      ctx.fill();
    }

    ctx.strokeStyle = 'rgba(60, 25, 13, 0.8)';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, w - 6, h - 6);
  });
}

/* --------------------------------------------------------------------------
 * Small geometry helpers
 * ------------------------------------------------------------------------ */

function makeBunting(ax, ay, az, bx, by, bz, sag, count, palette) {
  const cordPoints = [];
  const flags = [];
  const flagColors = [];

  const pointAt = (t) => {
    const y = ay + (by - ay) * t - Math.sin(Math.PI * t) * sag;
    return new THREE.Vector3(
      ax + (bx - ax) * t,
      y,
      az + (bz - az) * t
    );
  };

  for (let i = 0; i <= 24; i += 1) {
    cordPoints.push(pointAt(i / 24));
  }

  for (let i = 0; i < count; i += 1) {
    const t = (i + 0.5) / count;
    const half = 0.34 / count;
    const p0 = pointAt(Math.max(0, t - half));
    const p1 = pointAt(Math.min(1, t + half));
    const center = pointAt(t);
    const tip = center.clone();
    tip.y -= 1.05;
    flags.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, tip.x, tip.y, tip.z);

    const color = new THREE.Color(palette[i % palette.length]);
    for (let v = 0; v < 3; v += 1) {
      flagColors.push(color.r, color.g, color.b);
    }
  }

  const group = new THREE.Group();
  group.name = 'Bunting';

  const cordGeometry = new THREE.BufferGeometry().setFromPoints(cordPoints);
  const cord = new THREE.Line(
    cordGeometry,
    new THREE.LineBasicMaterial({ color: 0xffb36b, transparent: true, opacity: 0.75 })
  );
  group.add(cord);

  const flagGeometry = new THREE.BufferGeometry();
  flagGeometry.setAttribute('position', new THREE.Float32BufferAttribute(flags, 3));
  flagGeometry.setAttribute('color', new THREE.Float32BufferAttribute(flagColors, 3));
  flagGeometry.computeVertexNormals();
  const flagMesh = new THREE.Mesh(
    flagGeometry,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      roughness: 0.72,
      metalness: 0.02
    })
  );
  flagMesh.castShadow = false;
  group.add(flagMesh);

  return group;
}

/* --------------------------------------------------------------------------
 * Arena builder
 * ------------------------------------------------------------------------ */

export function createArena(scene) {
  const root = new THREE.Group();
  root.name = 'Arena';
  scene.add(root);

  const ground = [];
  const colliders = [];
  const pickupSpawns = [];
  const spawnPoints = [];
  const balloons = [];
  const pulseMaterials = [];

  /* Shared materials ------------------------------------------------------ */

  const checkerTexture = makeCheckerTexture();
  const wallTexture = makeWallTexture();
  const platformSideTexture = makePlatformSideTexture();
  const platformTopTexture = makePlatformTopTexture();
  const rampTopTexture = makeRampTopTexture();
  const crateTexture = makeCrateTexture();

  const floorMaterial = new THREE.MeshStandardMaterial({
    map: checkerTexture,
    roughness: 0.92,
    metalness: 0.02
  });

  const wallMaterial = new THREE.MeshStandardMaterial({
    map: wallTexture,
    roughness: 0.86,
    metalness: 0.07,
    emissive: 0x140d2a,
    emissiveIntensity: 0.35
  });

  const trimOrangeMaterial = new THREE.MeshStandardMaterial({
    color: 0xff9245,
    emissive: 0xff641f,
    emissiveIntensity: 1.15,
    roughness: 0.38,
    metalness: 0.12
  });
  pulseMaterials.push({ material: trimOrangeMaterial, base: 1.15, amp: 0.35, speed: 2.2, phase: 0 });

  const trimTealMaterial = new THREE.MeshStandardMaterial({
    color: 0x2be4cd,
    emissive: 0x0fc6b3,
    emissiveIntensity: 1.05,
    roughness: 0.34,
    metalness: 0.1
  });
  pulseMaterials.push({ material: trimTealMaterial, base: 1.05, amp: 0.3, speed: 1.7, phase: 1.8 });

  const platformSideMaterial = new THREE.MeshStandardMaterial({
    map: platformSideTexture,
    roughness: 0.82,
    metalness: 0.05,
    emissive: 0x170b2c,
    emissiveIntensity: 0.3
  });

  const platformTopMaterial = new THREE.MeshStandardMaterial({
    map: platformTopTexture,
    roughness: 0.78,
    metalness: 0.04,
    emissive: 0x072a2c,
    emissiveIntensity: 0.25
  });

  const platformBottomMaterial = new THREE.MeshStandardMaterial({
    color: 0x2a1c4b,
    roughness: 0.95
  });

  const rampSideMaterial = new THREE.MeshStandardMaterial({
    color: 0x4a2f78,
    roughness: 0.84,
    metalness: 0.05,
    flatShading: true
  });

  const rampTopMaterial = new THREE.MeshStandardMaterial({
    map: rampTopTexture,
    color: 0xffffff,
    roughness: 0.76,
    metalness: 0.05,
    emissive: 0x073638,
    emissiveIntensity: 0.38
  });

  const neonStripMaterial = new THREE.MeshStandardMaterial({
    color: 0x3cf4d8,
    emissive: 0x15cdb7,
    emissiveIntensity: 1.25,
    roughness: 0.3,
    metalness: 0.08
  });

  const towerBodyMaterial = new THREE.MeshStandardMaterial({
    color: 0x573b91,
    roughness: 0.78,
    metalness: 0.08,
    flatShading: true
  });

  const towerRoofMaterial = new THREE.MeshStandardMaterial({
    color: 0xe87936,
    roughness: 0.68,
    metalness: 0.08,
    flatShading: true,
    emissive: 0x391006,
    emissiveIntensity: 0.3
  });

  const pillarMaterial = new THREE.MeshStandardMaterial({
    color: 0x3d2a66,
    roughness: 0.8,
    metalness: 0.08,
    flatShading: true
  });

  const glowOrbMaterial = new THREE.MeshStandardMaterial({
    color: 0x79fff0,
    emissive: 0x1fe3ce,
    emissiveIntensity: 1.45,
    roughness: 0.25,
    metalness: 0.05
  });

  const crateMaterial = new THREE.MeshStandardMaterial({
    map: crateTexture,
    roughness: 0.88,
    metalness: 0.02
  });

  const balloonMaterials = [
    new THREE.MeshStandardMaterial({
      color: 0xff8846,
      emissive: 0x5c1d05,
      emissiveIntensity: 0.28,
      roughness: 0.34,
      metalness: 0.08
    }),
    new THREE.MeshStandardMaterial({
      color: 0x21c9bd,
      emissive: 0x063f3b,
      emissiveIntensity: 0.28,
      roughness: 0.34,
      metalness: 0.08
    }),
    new THREE.MeshStandardMaterial({
      color: 0x9a5ad9,
      emissive: 0x2c0e52,
      emissiveIntensity: 0.28,
      roughness: 0.34,
      metalness: 0.08
    })
  ];

  /* Floor --------------------------------------------------------------- */

  const floorGeometry = new THREE.PlaneGeometry(HALF * 2, HALF * 2);
  const floor = new THREE.Mesh(floorGeometry, floorMaterial);
  floor.name = 'CheckeredFloor';
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0;
  floor.receiveShadow = true;
  root.add(floor);
  ground.push(floor);

  // Warm launch rings around the central mound's footprint.
  const baseGlowMaterial = new THREE.MeshBasicMaterial({
    color: 0x2be4cd,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  const baseGlow = new THREE.Mesh(new THREE.RingGeometry(19.7, 21.7, 64), baseGlowMaterial);
  baseGlow.name = 'PlatformBaseGlow';
  baseGlow.rotation.x = -Math.PI / 2;
  baseGlow.position.y = 0.018;
  root.add(baseGlow);

  const launchRingMaterial = new THREE.MeshBasicMaterial({
    color: 0xff9a51,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  const launchRing = new THREE.Mesh(new THREE.RingGeometry(21.95, 22.35, 64), launchRingMaterial);
  launchRing.name = 'LaunchRing';
  launchRing.rotation.x = -Math.PI / 2;
  launchRing.position.y = 0.02;
  root.add(launchRing);

  // Four short lane accents in front of the straight ramps.
  const laneAccentMaterial = new THREE.MeshBasicMaterial({
    color: 0xffb368,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  const lanePositions = [];
  const laneIndices = [];
  for (let i = 0; i < 4; i += 1) {
    const angle = i * Math.PI / 2;
    const cx = -Math.sin(angle) * 43.6;
    const cz = -Math.cos(angle) * 43.6;
    const tx = Math.cos(angle) * 0.55;
    const tz = -Math.sin(angle) * 0.55;
    const rx = -Math.sin(angle) * 3.5;
    const rz = -Math.cos(angle) * 3.5;
    const base = i * 4;

    lanePositions.push(
      cx - tx - rx, 0.016, cz - tz - rz,
      cx + tx - rx, 0.016, cz + tz - rz,
      cx + tx + rx, 0.016, cz + tz + rz,
      cx - tx + rx, 0.016, cz - tz + rz
    );
    laneIndices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  const laneAccentGeometry = new THREE.BufferGeometry();
  laneAccentGeometry.setAttribute('position', new THREE.Float32BufferAttribute(lanePositions, 3));
  laneAccentGeometry.setIndex(laneIndices);
  const laneAccents = new THREE.Mesh(laneAccentGeometry, laneAccentMaterial);
  laneAccents.name = 'RampLaneAccents';
  root.add(laneAccents);

  /* Central platform ----------------------------------------------------- */

  // A low frustum whose sloped sides are shallow enough to drive up from any
  // direction. The top cap is the flat battle deck.
  const platformGeometry = new THREE.CylinderGeometry(9.2, 19.0, 3, 32, 1, false);
  const platform = new THREE.Mesh(platformGeometry, [
    platformSideMaterial,
    platformTopMaterial,
    platformBottomMaterial
  ]);
  platform.name = 'CentralPlatform';
  platform.position.y = 1.5;
  platform.castShadow = true;
  platform.receiveShadow = true;
  root.add(platform);
  ground.push(platform);

  const platformRim = new THREE.Mesh(
    new THREE.TorusGeometry(9.13, 0.14, 5, 48),
    trimOrangeMaterial
  );
  platformRim.name = 'PlatformRim';
  platformRim.rotation.x = Math.PI / 2;
  platformRim.position.y = 3.03;
  root.add(platformRim);

  const platformBelt = new THREE.Mesh(
    new THREE.TorusGeometry(14.15, 0.12, 5, 56),
    trimTealMaterial
  );
  platformBelt.name = 'PlatformBelt';
  platformBelt.rotation.x = Math.PI / 2;
  platformBelt.position.y = 1.52;
  root.add(platformBelt);

  const platformFoot = new THREE.Mesh(
    new THREE.TorusGeometry(19.0, 0.12, 5, 56),
    trimOrangeMaterial
  );
  platformFoot.name = 'PlatformFoot';
  platformFoot.rotation.x = Math.PI / 2;
  platformFoot.position.y = 0.11;
  root.add(platformFoot);

  /* Straight ramps ------------------------------------------------------- */

  const rampWidth = 9.2;
  const rampLength = 13;
  const rampThickness = 0.6;
  const rampAngle = THREE.MathUtils.degToRad(14);
  const rampCenterRadius = 34;

  const rampGeometry = new THREE.BoxGeometry(rampWidth, rampThickness, rampLength);
  const rampDeckGeometry = new THREE.BoxGeometry(rampWidth - 0.5, 0.06, rampLength - 0.5);
  const rampEdgeGeometry = new THREE.BoxGeometry(0.24, 0.08, rampLength - 0.5);

  for (let i = 0; i < 4; i += 1) {
    const azimuth = i * Math.PI / 2; // 0 = north wall (-Z)
    const x = -Math.sin(azimuth) * rampCenterRadius;
    const z = -Math.cos(azimuth) * rampCenterRadius;

    // The high end points toward the arena center.
    const yaw = azimuth;
    const centerY = 0.08 + (rampLength / 2) * Math.sin(rampAngle)
      - (rampThickness / 2) * Math.cos(rampAngle);

    const ramp = new THREE.Mesh(rampGeometry, rampSideMaterial);
    ramp.name = 'StraightRamp';
    ramp.position.set(x, centerY, z);
    ramp.rotation.order = 'YXZ';
    ramp.rotation.y = yaw;
    ramp.rotation.x = -rampAngle;
    ramp.castShadow = false;
    ramp.receiveShadow = true;
    root.add(ramp);
    ground.push(ramp);

    const deck = new THREE.Mesh(rampDeckGeometry, rampTopMaterial);
    deck.name = 'RampDeck';
    deck.position.y = rampThickness / 2 + 0.025;
    deck.receiveShadow = true;
    ramp.add(deck);

    for (const side of [-1, 1]) {
      const edge = new THREE.Mesh(rampEdgeGeometry, neonStripMaterial);
      edge.name = 'RampEdgeStrip';
      edge.position.set(side * (rampWidth / 2 - 0.24), rampThickness / 2 + 0.085, 0);
      ramp.add(edge);
    }
  }

  /* Perimeter walls ------------------------------------------------------ */

  const wallHeight = 5.4;
  const wallDepth = 1.4;
  const wallLength = HALF * 2 + 2;
  const wallOffset = HALF + wallDepth / 2;
  const wallGeometry = new THREE.BoxGeometry(wallLength, wallHeight, wallDepth);
  const topTrimGeometry = new THREE.BoxGeometry(wallLength + 0.4, 0.24, wallDepth + 0.24);
  const lowerTrimGeometry = new THREE.BoxGeometry(wallLength - 1.2, 0.18, 0.14);

  const wallLayout = [
    { x: 0, z: -wallOffset, rotY: 0, stripeZ: -(HALF - 0.08), stripeX: 0 },
    { x: 0, z: wallOffset, rotY: 0, stripeZ: HALF - 0.08, stripeX: 0 },
    { x: -wallOffset, z: 0, rotY: Math.PI / 2, stripeX: -(HALF - 0.08), stripeZ: 0 },
    { x: wallOffset, z: 0, rotY: Math.PI / 2, stripeX: HALF - 0.08, stripeZ: 0 }
  ];

  for (const layout of wallLayout) {
    const wall = new THREE.Mesh(wallGeometry, wallMaterial);
    wall.name = 'PerimeterWall';
    wall.position.set(layout.x, wallHeight / 2 - 0.2, layout.z);
    wall.rotation.y = layout.rotY;
    wall.castShadow = false;
    wall.receiveShadow = true;
    root.add(wall);

    const topTrim = new THREE.Mesh(topTrimGeometry, trimOrangeMaterial);
    topTrim.name = 'WallTopTrim';
    topTrim.position.set(layout.x, wallHeight - 0.15, layout.z);
    topTrim.rotation.y = layout.rotY;
    root.add(topTrim);

    const lowerTrim = new THREE.Mesh(lowerTrimGeometry, trimTealMaterial);
    lowerTrim.name = 'WallLowerTrim';
    lowerTrim.position.set(layout.stripeX, 1.65, layout.stripeZ);
    lowerTrim.rotation.y = layout.rotY;
    root.add(lowerTrim);
  }

  /* Corner towers -------------------------------------------------------- */

  const towerBodyGeometry = new THREE.CylinderGeometry(1.55, 2.15, 6.2, 8, 1);
  const towerRingGeometry = new THREE.TorusGeometry(1.74, 0.15, 5, 8);
  const towerRoofGeometry = new THREE.ConeGeometry(2.5, 2.55, 8, 1);
  const towerBulbGeometry = new THREE.SphereGeometry(0.36, 8, 6);

  const towerPositions = [
    [-44, -44],
    [44, -44],
    [44, 44],
    [-44, 44]
  ];

  for (let i = 0; i < towerPositions.length; i += 1) {
    const [x, z] = towerPositions[i];
    const tower = new THREE.Group();
    tower.name = 'CornerTower';
    tower.position.set(x, 0, z);

    const body = new THREE.Mesh(towerBodyGeometry, towerBodyMaterial);
    body.position.y = 3.1;
    body.castShadow = true;
    body.receiveShadow = true;
    tower.add(body);

    const ring = new THREE.Mesh(towerRingGeometry, i % 2 === 0 ? trimTealMaterial : trimOrangeMaterial);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 6.23;
    tower.add(ring);

    const roof = new THREE.Mesh(towerRoofGeometry, towerRoofMaterial);
    roof.position.y = 7.5;
    roof.castShadow = true;
    tower.add(roof);

    const bulb = new THREE.Mesh(towerBulbGeometry, glowOrbMaterial);
    bulb.position.y = 9.0;
    tower.add(bulb);

    // Each tower has a soft colored lamp. Shadows stay off for performance.
    const lamp = new THREE.PointLight(
      i % 2 === 0 ? 0x2be4cd : 0xff9245,
      65,
      28,
      2
    );
    lamp.position.y = 7.6;
    tower.add(lamp);

    root.add(tower);
    colliders.push({ x, z, r: 2.75 });
  }

  /* Pillars -------------------------------------------------------------- */

  const pillarShaftGeometry = new THREE.CylinderGeometry(0.72, 0.94, 3.9, 6, 1);
  const pillarCapGeometry = new THREE.CylinderGeometry(1.02, 0.82, 0.35, 6, 1);
  const pillarOrbGeometry = new THREE.OctahedronGeometry(0.56, 0);

  const pillarPositions = [
    [-27, -27],
    [27, -27],
    [27, 27],
    [-27, 27]
  ];

  for (let i = 0; i < pillarPositions.length; i += 1) {
    const [x, z] = pillarPositions[i];
    const pillar = new THREE.Group();
    pillar.name = 'ArenaPillar';
    pillar.position.set(x, 0, z);

    const shaft = new THREE.Mesh(pillarShaftGeometry, pillarMaterial);
    shaft.position.y = 1.95;
    shaft.castShadow = false;
    shaft.receiveShadow = true;
    pillar.add(shaft);

    const cap = new THREE.Mesh(pillarCapGeometry, i % 2 === 0 ? trimTealMaterial : trimOrangeMaterial);
    cap.position.y = 4.0;
    pillar.add(cap);

    const orb = new THREE.Mesh(pillarOrbGeometry, glowOrbMaterial);
    orb.position.y = 4.55;
    orb.rotation.y = Math.PI / 4;
    pillar.add(orb);

    root.add(pillar);
    colliders.push({ x, z, r: 1.3 });
  }

  /* Crate clusters ------------------------------------------------------- */

  const crateGeometry = new THREE.BoxGeometry(1, 1, 1);
  const crateClusters = [
    { x: 0, z: -47.2, rot: 0.14 },
    { x: 47.2, z: 0, rot: 0.52 },
    { x: 0, z: 47.2, rot: -0.22 },
    { x: -47.2, z: 0, rot: 0.83 }
  ];

  for (const cluster of crateClusters) {
    const crateGroup = new THREE.Group();
    crateGroup.name = 'CrateCluster';
    crateGroup.position.set(cluster.x, 0, cluster.z);
    crateGroup.rotation.y = cluster.rot;

    const layout = [
      { x: 0, z: 0, s: 2.3, y: 1.15, r: 0.05 },
      { x: -1.55, z: 0.55, s: 1.45, y: 0.73, r: -0.24 },
      { x: 1.45, z: -0.35, s: 1.6, y: 0.8, r: 0.36 }
    ];

    for (const item of layout) {
      const crate = new THREE.Mesh(crateGeometry, crateMaterial);
      crate.name = 'Crate';
      crate.position.set(item.x, item.y, item.z);
      crate.scale.setScalar(item.s);
      crate.rotation.y = item.r;
      // Only the large crate in each stack casts a shadow.
      crate.castShadow = item.s > 2;
      crate.receiveShadow = true;
      crateGroup.add(crate);
    }

    root.add(crateGroup);
    colliders.push({ x: cluster.x, z: cluster.z, r: 2.5 });
  }

  /* Bunting banners ------------------------------------------------------ */

  const buntingPalette = [0xff9350, 0x2be4cd, 0xffd47a, 0x9c63de];
  root.add(makeBunting(-44, 9.2, -44, 44, 9.2, -44, 1.0, 20, buntingPalette));
  root.add(makeBunting(44, 9.2, -44, 44, 9.2, 44, 1.0, 20, buntingPalette));
  root.add(makeBunting(44, 9.2, 44, -44, 9.2, 44, 1.0, 20, buntingPalette));
  root.add(makeBunting(-44, 9.2, 44, -44, 9.2, -44, 1.0, 20, buntingPalette));

  /* Floating balloons ---------------------------------------------------- */

  const balloonGeometry = new THREE.SphereGeometry(0.82, 10, 8);

  const balloonLayout = [
    { x: 34, y: 10.1, z: -34, color: 0, phase: 0.0 },
    { x: -34, y: 11.0, z: -34, color: 1, phase: 1.4 },
    { x: -34, y: 9.8, z: 34, color: 2, phase: 2.6 },
    { x: 34, y: 10.7, z: 34, color: 1, phase: 0.8 },
    { x: 0, y: 11.9, z: -38, color: 2, phase: 3.4 },
    { x: 0, y: 10.4, z: 38, color: 0, phase: 4.2 }
  ];

  // All balloon strings share one LineSegments draw call.
  const balloonStringPositions = new Float32Array(balloonLayout.length * 6);
  const balloonStringGeometry = new THREE.BufferGeometry();
  balloonStringGeometry.setAttribute(
    'position',
    new THREE.BufferAttribute(balloonStringPositions, 3)
  );
  const balloonStrings = new THREE.LineSegments(
    balloonStringGeometry,
    new THREE.LineBasicMaterial({
      color: 0xffd39b,
      transparent: true,
      opacity: 0.45
    })
  );
  balloonStrings.name = 'BalloonStrings';
  root.add(balloonStrings);

  for (let i = 0; i < balloonLayout.length; i += 1) {
    const layout = balloonLayout[i];
    const balloon = new THREE.Group();
    balloon.name = 'Balloon';
    balloon.position.set(layout.x, layout.y, layout.z);

    const body = new THREE.Mesh(balloonGeometry, balloonMaterials[layout.color]);
    body.scale.set(1, 1.18, 1);
    body.castShadow = false;
    balloon.add(body);

    root.add(balloon);

    const stringIndex = i * 6;
    balloonStringPositions[stringIndex] = layout.x;
    balloonStringPositions[stringIndex + 1] = layout.y - 0.82;
    balloonStringPositions[stringIndex + 2] = layout.z;
    balloonStringPositions[stringIndex + 3] = layout.x;
    balloonStringPositions[stringIndex + 4] = layout.y - 3.35;
    balloonStringPositions[stringIndex + 5] = layout.z;

    balloons.push({
      object: balloon,
      baseX: layout.x,
      baseY: layout.y,
      baseZ: layout.z,
      phase: layout.phase,
      stringIndex
    });
  }
  balloonStringGeometry.attributes.position.needsUpdate = true;

  /* Central floating ornament ------------------------------------------- */

  const ornament = new THREE.Group();
  ornament.name = 'CenterOrnament';
  ornament.position.set(0, 14.2, 0);
  root.add(ornament);

  const gem = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.38, 0),
    new THREE.MeshStandardMaterial({
      color: 0xffa45d,
      emissive: 0xff5c12,
      emissiveIntensity: 1.25,
      roughness: 0.25,
      metalness: 0.28,
      flatShading: true
    })
  );
  gem.castShadow = false;
  ornament.add(gem);

  const ringPivots = [];
  const ringGeometry = new THREE.TorusGeometry(2.55, 0.1, 5, 24);
  for (let i = 0; i < 2; i += 1) {
    const pivot = new THREE.Group();
    pivot.rotation.y = i * 0.9;
    const ring = new THREE.Mesh(ringGeometry, i === 0 ? trimTealMaterial : trimOrangeMaterial);
    ring.rotation.x = Math.PI / 2 + (i === 0 ? 0.42 : -0.34);
    ring.rotation.y = i === 0 ? 0.18 : -0.22;
    pivot.add(ring);
    ornament.add(pivot);
    ringPivots.push({ pivot, speed: i === 0 ? 0.55 : -0.38 });
  }

  const centerLight = new THREE.PointLight(0xffa45d, 55, 24, 2);
  centerLight.position.y = 6.75;
  root.add(centerLight);

  /* Pickup spawn points -------------------------------------------------- */

  // Four pickups on the central deck, at y = 0 so the game can raycast their
  // actual height. Eight more spread around the outer play space.
  const centerPickupRadius = 5.0;
  for (let i = 0; i < 4; i += 1) {
    const angle = i * Math.PI / 2;
    pickupSpawns.push(new THREE.Vector3(
      Math.cos(angle) * centerPickupRadius,
      0,
      Math.sin(angle) * centerPickupRadius
    ));
  }

  const outerPickupAngles = [
    Math.PI / 8,
    Math.PI / 8 + Math.PI / 4,
    Math.PI / 8 + Math.PI / 2,
    Math.PI / 8 + 3 * Math.PI / 4,
    Math.PI / 8 + Math.PI,
    Math.PI / 8 + 5 * Math.PI / 4,
    Math.PI / 8 + 3 * Math.PI / 2,
    Math.PI / 8 + 7 * Math.PI / 4
  ];
  const outerPickupRadii = [35, 31, 34, 30, 35, 31, 34, 30];

  for (let i = 0; i < outerPickupAngles.length; i += 1) {
    const angle = outerPickupAngles[i];
    const radius = outerPickupRadii[i];
    pickupSpawns.push(new THREE.Vector3(
      Math.sin(angle) * radius,
      0,
      Math.cos(angle) * radius
    ));
  }

  /* Kart spawn points ---------------------------------------------------- */

  const spawnRadius = 44.5;
  for (let i = 0; i < 8; i += 1) {
    const angle = Math.PI / 8 + i * Math.PI / 4;
    const x = Math.sin(angle) * spawnRadius;
    const z = Math.cos(angle) * spawnRadius;
    // Forward is (sin(yaw), 0, cos(yaw)); aim back toward the center.
    const yaw = Math.atan2(-Math.sin(angle), -Math.cos(angle));
    spawnPoints.push({ x, z, yaw });
  }

  /* Animation ------------------------------------------------------------ */

  function update(dt, elapsed) {
    const delta = Math.min(Math.max(dt || 0, 0), 0.05);
    const time = elapsed || 0;

    for (const item of pulseMaterials) {
      item.material.emissiveIntensity =
        item.base + Math.sin(time * item.speed + item.phase) * item.amp;
    }

    for (const balloon of balloons) {
      const p = balloon.object.position;
      p.x = balloon.baseX + Math.sin(time * 0.38 + balloon.phase) * 0.24;
      p.y = balloon.baseY + Math.sin(time * 0.72 + balloon.phase) * 0.36;
      p.z = balloon.baseZ + Math.cos(time * 0.31 + balloon.phase) * 0.2;
      balloon.object.rotation.y += delta * 0.12;

      const s = balloon.stringIndex;
      balloonStringPositions[s] = p.x;
      balloonStringPositions[s + 1] = p.y - 0.82;
      balloonStringPositions[s + 2] = p.z;
      balloonStringPositions[s + 3] = p.x;
      balloonStringPositions[s + 4] = p.y - 3.35;
      balloonStringPositions[s + 5] = p.z;
    }
    balloonStringGeometry.attributes.position.needsUpdate = true;

    gem.rotation.x += delta * 0.45;
    gem.rotation.y += delta * 0.7;
    gem.position.y = Math.sin(time * 1.15) * 0.18;

    for (const entry of ringPivots) {
      entry.pivot.rotation.y += delta * entry.speed;
      entry.pivot.rotation.z = Math.sin(time * 0.7 + entry.speed) * 0.16;
    }
  }

  return {
    ground,
    colliders,
    pickupSpawns,
    spawnPoints,
    update
  };
}
