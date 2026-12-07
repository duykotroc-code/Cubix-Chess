/**
 * 8x8x8 Rubik's Cube Engine & 384-Square Surface Topology.
 *
 * Face color assignment:
 *   U (+Y): White (White chess army home face)
 *   D (-Y): Black (Black chess army home face — directly opposite White)
 *   F (+Z): Crimson Red
 *   B (-Z): Amber Orange
 *   R (+X): Cobalt Blue
 *   L (-X): Emerald Green
 */
class CubeEngine {
  constructor() {
    this.N = 8;
    this.FACES = [
      { key: 'U', label: 'White',  normal: { x: 0, y: 1, z: 0 },  boundaryAxis: 'y', boundaryVal: 7 },
      { key: 'D', label: 'Black',  normal: { x: 0, y: -1, z: 0 }, boundaryAxis: 'y', boundaryVal: 0 },
      { key: 'F', label: 'Red',    normal: { x: 0, y: 0, z: 1 },  boundaryAxis: 'z', boundaryVal: 7 },
      { key: 'B', label: 'Orange', normal: { x: 0, y: 0, z: -1 }, boundaryAxis: 'z', boundaryVal: 0 },
      { key: 'R', label: 'Blue',   normal: { x: 1, y: 0, z: 0 },  boundaryAxis: 'x', boundaryVal: 7 },
      { key: 'L', label: 'Green',  normal: { x: -1, y: 0, z: 0 }, boundaryAxis: 'x', boundaryVal: 0 },
    ];
    this.reset();
  }

  reset() {
    this.cubies = [];
    this.faceletMap = new Map();
    let cubieId = 0;
    let stickerId = 0;

    for (let gx = 0; gx < this.N; gx++) {
      for (let gy = 0; gy < this.N; gy++) {
        for (let gz = 0; gz < this.N; gz++) {
          const isSurface =
            gx === 0 || gx === this.N - 1 ||
            gy === 0 || gy === this.N - 1 ||
            gz === 0 || gz === this.N - 1;
          if (!isSurface) continue;

          const stickers = [];
          for (const face of this.FACES) {
            const coord = face.boundaryAxis === 'x' ? gx : face.boundaryAxis === 'y' ? gy : gz;
            if (coord === face.boundaryVal) {
              // Checkerboard parity: (gx + gy + gz) even = light, odd = dark
              // On U (+Y, gy=7): (0,7,0)=odd (dark a1), (3,7,0)=even (light d1 White Q)
              // On D (-Y, gy=0): (3,0,0)=odd (dark d8 Black Q)
              const isLight = (gx + gy + gz) % 2 === 0;
              stickers.push({
                id: stickerId++,
                faceKey: face.key,
                isLight,
                isHomeBackRank:
                  (face.key === 'U' && gz === 0) ||
                  (face.key === 'D' && gz === 0),
                homeSide: face.key === 'U' ? 'white' : face.key === 'D' ? 'black' : null,
                localNormal: { ...face.normal },
                worldNormal: { ...face.normal },
              });
            }
          }

          this.cubies.push({
            id: cubieId++,
            gx,
            gy,
            gz,
            stickers,
          });
        }
      }
    }

    this._rebuildFaceletMap();
  }

  static vecKey(v) {
    return `${v.x},${v.y},${v.z}`;
  }

  static sqKey(gx, gy, gz, normal) {
    return `${gx},${gy},${gz}|${normal.x},${normal.y},${normal.z}`;
  }

  static sameVec(a, b) {
    return a.x === b.x && a.y === b.y && a.z === b.z;
  }

  static negVec(v) {
    return { x: -v.x, y: -v.y, z: -v.z };
  }

  static addVec(a, b) {
    return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
  }

  /**
   * Rotate an integer grid position (0..7) 90 degrees around axis ('x'|'y'|'z')
   * by dir (+1 = +90 deg right-hand rule, -1 = -90 deg).
   */
  static rotateGridPos(pos, axis, dir) {
    const N1 = 7;
    const { gx, gy, gz } = pos;
    if (axis === 'x') {
      return dir === 1
        ? { gx, gy: N1 - gz, gz: gy }
        : { gx, gy: gz, gz: N1 - gy };
    }
    if (axis === 'y') {
      return dir === 1
        ? { gx: gz, gy, gz: N1 - gx }
        : { gx: N1 - gz, gy, gz: gx };
    }
    // axis === 'z'
    return dir === 1
      ? { gx: N1 - gy, gy: gx, gz }
      : { gx: gy, gy: N1 - gx, gz };
  }

  /**
   * Rotate a unit integer normal/direction vector 90 degrees around axis by dir (+1|-1).
   */
  static rotateVec(v, axis, dir) {
    const { x, y, z } = v;
    if (axis === 'x') {
      return dir === 1 ? { x, y: -z, z: y } : { x, y: z, z: -y };
    }
    if (axis === 'y') {
      return dir === 1 ? { x: z, y, z: -x } : { x: -z, y, z: x };
    }
    return dir === 1 ? { x: -y, y: x, z } : { x: y, y: -x, z };
  }

  _rebuildFaceletMap() {
    this.faceletMap.clear();
    for (const cubie of this.cubies) {
      for (const sticker of cubie.stickers) {
        const key = CubeEngine.sqKey(cubie.gx, cubie.gy, cubie.gz, sticker.worldNormal);
        this.faceletMap.set(key, { cubie, sticker });
      }
    }
  }

  getFacelet(gx, gy, gz, normal) {
    return this.faceletMap.get(CubeEngine.sqKey(gx, gy, gz, normal)) || null;
  }

  getCubiesInSlice(axis, layer) {
    return this.cubies.filter((c) => {
      const val = axis === 'x' ? c.gx : axis === 'y' ? c.gy : c.gz;
      return val === layer;
    });
  }

  /**
   * Execute an instant logical slice rotation (called when animation finishes or for AI simulation).
   */
  rotateSlice(axis, layer, dir) {
    const slice = this.getCubiesInSlice(axis, layer);
    for (const cubie of slice) {
      const next = CubeEngine.rotateGridPos(cubie, axis, dir);
      cubie.gx = next.gx;
      cubie.gy = next.gy;
      cubie.gz = next.gz;
      for (const sticker of cubie.stickers) {
        sticker.worldNormal = CubeEngine.rotateVec(sticker.worldNormal, axis, dir);
      }
    }
    this._rebuildFaceletMap();
  }

  /**
   * Return the 4 orthogonal tangent unit vectors on a face with given normal.
   */
  static getOrthoDirs(normal) {
    const dirs = [];
    if (normal.x === 0) dirs.push({ x: 1, y: 0, z: 0 }, { x: -1, y: 0, z: 0 });
    if (normal.y === 0) dirs.push({ x: 0, y: 1, z: 0 }, { x: 0, y: -1, z: 0 });
    if (normal.z === 0) dirs.push({ x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: -1 });
    return dirs;
  }

  /**
   * Return perpendicular tangent vector in the plane of `normal` (right-hand cross normal x dir).
   */
  static cross(a, b) {
    return {
      x: a.y * b.z - a.z * b.y,
      y: a.z * b.x - a.x * b.z,
      z: a.x * b.y - a.y * b.x,
    };
  }

  static inBounds(p) {
    return p.gx >= 0 && p.gx <= 7 && p.gy >= 0 && p.gy <= 7 && p.gz >= 0 && p.gz <= 7;
  }

  /**
   * Step 1 orthogonal square along the 3D cube surface, wrapping 90° around edges seamlessly.
   * Returns { gx, gy, gz, normal, dir } where `dir` is the updated forward vector on the new face.
   */
  static stepOrtho(gx, gy, gz, normal, dir) {
    const nx = gx + dir.x;
    const ny = gy + dir.y;
    const nz = gz + dir.z;
    if (nx >= 0 && nx <= 7 && ny >= 0 && ny <= 7 && nz >= 0 && nz <= 7) {
      return { gx: nx, gy: ny, gz: nz, normal: { ...normal }, dir: { ...dir } };
    }
    // Crossed a 90° edge onto adjacent face of the same edge/corner cubie
    return {
      gx,
      gy,
      gz,
      normal: { ...dir },
      dir: CubeEngine.negVec(normal),
    };
  }

  /**
   * Step 1 diagonal square along the 3D cube surface.
   * Returns null if hitting a 3-way cube corner vertex diagonally.
   */
  static stepDiag(gx, gy, gz, normal, d1, d2) {
    const p1 = { gx: gx + d1.x, gy: gy + d1.y, gz: gz + d1.z };
    const p2 = { gx: gx + d2.x, gy: gy + d2.y, gz: gz + d2.z };
    const b1 = CubeEngine.inBounds(p1);
    const b2 = CubeEngine.inBounds(p2);

    if (b1 && b2) {
      return {
        gx: gx + d1.x + d2.x,
        gy: gy + d1.y + d2.y,
        gz: gz + d1.z + d2.z,
        normal: { ...normal },
        d1: { ...d1 },
        d2: { ...d2 },
      };
    }

    if (!b1 && b2) {
      // Crossed edge along d1 while shifting along d2
      return {
        gx: p2.gx,
        gy: p2.gy,
        gz: p2.gz,
        normal: { ...d1 },
        d1: CubeEngine.negVec(normal),
        d2: { ...d2 },
      };
    }

    if (b1 && !b2) {
      // Crossed edge along d2 while shifting along d1
      return {
        gx: p1.gx,
        gy: p1.gy,
        gz: p1.gz,
        normal: { ...d2 },
        d1: { ...d1 },
        d2: CubeEngine.negVec(normal),
      };
    }

    // Both out of bounds -> 3-way cube corner singularity
    return null;
  }

  /**
   * Determine face letter & chess-like coordinate string (e.g. "U:e4", "F:d5").
   */
  static squareLabel(gx, gy, gz, normal) {
    const files = 'abcdefgh';
    let face = '?';
    let f = 0;
    let r = 0;

    if (normal.y === 1) {
      face = 'U'; f = gx; r = gz + 1;
    } else if (normal.y === -1) {
      face = 'D'; f = gx; r = gz + 1;
    } else if (normal.z === 1) {
      face = 'F'; f = gx; r = gy + 1;
    } else if (normal.z === -1) {
      face = 'B'; f = 7 - gx; r = gy + 1;
    } else if (normal.x === 1) {
      face = 'R'; f = 7 - gz; r = gy + 1;
    } else if (normal.x === -1) {
      face = 'L'; f = gz; r = gy + 1;
    }
    return `${face}:${files[f]}${r}`;
  }
}

window.CubeEngine = CubeEngine;
