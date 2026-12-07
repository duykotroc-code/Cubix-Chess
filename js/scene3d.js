/**
 * Three.js 3D Renderer & Interaction Layer for CUBIX CHESS 8x8.
 */
class Scene3D {
  constructor(canvas, cubeEngine, chessEngine, callbacks) {
    this.canvas = canvas;
    this.cubeEngine = cubeEngine;
    this.chessEngine = chessEngine;
    this.callbacks = callbacks; // { onSquareClick, onRubikDragTwist }

    this.phase = 'chess'; // 'chess' | 'rubik' | 'gameover'
    this.isAnimating = false;
    this.selectedPieceId = null;
    this.legalMoves = [];
    this.previewSlice = { axis: 'y', layer: 0, visible: false };

    this.cubieMeshes = new Map(); // cubie.id -> THREE.Group
    this.stickerMeshes = [];      // all sticker meshes for raycasting
    this.pieceMeshes = new Map(); // piece.id -> THREE.Group
    this.pieceHitboxes = [];      // invisible/mesh hit targets for pieces

    this._initScene();
    this._initMaterialsAndGeometries();
    this.rebuildCube();
    this.syncPieces();
    this._bindEvents();
    this._animateLoop();
  }

  _initScene() {
    this.scene = new THREE.Scene();

    const width = this.canvas.clientWidth || window.innerWidth - 332;
    const height = this.canvas.clientHeight || window.innerHeight;

    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 150);
    this.camera.position.set(11.5, 9.8, 12.6);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputEncoding = THREE.sRGBEncoding;

    this.controls = new THREE.OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.minDistance = 10;
    this.controls.maxDistance = 30;
    this.controls.minPolarAngle = 0.08;
    this.controls.maxPolarAngle = Math.PI - 0.08;

    // Studio Lighting (illuminating all 6 faces clearly including Bottom -Y Black face)
    const hemi = new THREE.HemisphereLight(0xeef6ff, 0x7c90b8, 0.9);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.05);
    keyLight.position.set(12, 18, 14);
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.55);
    fillLight.position.set(-14, 6, -12);
    this.scene.add(fillLight);

    const bottomRimLight = new THREE.DirectionalLight(0xe2e8f0, 0.72);
    bottomRimLight.position.set(-6, -16, 10);
    this.scene.add(bottomRimLight);

    const backRimLight = new THREE.DirectionalLight(0xfde68a, 0.35);
    backRimLight.position.set(10, -8, -15);
    this.scene.add(backRimLight);

    // Root groups
    this.cubeGroup = new THREE.Group();
    this.piecesGroup = new THREE.Group();
    this.markersGroup = new THREE.Group();
    this.scene.add(this.cubeGroup);
    this.scene.add(this.piecesGroup);
    this.scene.add(this.markersGroup);

    // Slice preview highlight box
    const hlGeo = new THREE.BoxGeometry(8.18, 1.04, 8.18);
    const hlMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
    });
    this.sliceHighlightMesh = new THREE.Mesh(hlGeo, hlMat);
    const edges = new THREE.EdgesGeometry(hlGeo);
    const edgeMat = new THREE.LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.9 });
    this.sliceHighlightMesh.add(new THREE.LineSegments(edges, edgeMat));
    this.sliceHighlightMesh.visible = false;
    this.scene.add(this.sliceHighlightMesh);

    this.raycaster = new THREE.Raycaster();
    this.cameraTween = null;
    this.sliceAnim = null;
    this.pieceAnims = [];
  }

  _initMaterialsAndGeometries() {
    this.cubieGeo = new THREE.BoxGeometry(0.94, 0.94, 0.94);
    this.cubieBodyMat = new THREE.MeshStandardMaterial({
      color: 0x131722,
      roughness: 0.45,
      metalness: 0.22,
    });

    this.stickerGeo = new THREE.PlaneGeometry(0.84, 0.84);
    this.promoRingGeo = new THREE.RingGeometry(0.36, 0.41, 4);
    this.promoRingGeo.rotateZ(Math.PI / 4);
    this.promoRingMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    });

    // High-contrast Rubik colors paired with subtle checkerboard light/dark variation
    const palette = {
      U: { light: 0xf8fafc, dark: 0xcbd5e1 }, // White home face (+Y)
      D: { light: 0x475569, dark: 0x1e293b }, // Black home face (-Y, opposite White)
      F: { light: 0xef4444, dark: 0xb91c1c }, // Red (+Z)
      B: { light: 0xfb923c, dark: 0xc2410c }, // Orange (-Z)
      R: { light: 0x3b82f6, dark: 0x1d4ed8 }, // Blue (+X)
      L: { light: 0x22c55e, dark: 0x15803d }, // Green (-X)
    };

    this.stickerMats = {};
    for (const [key, shades] of Object.entries(palette)) {
      this.stickerMats[`${key}_L`] = new THREE.MeshStandardMaterial({
        color: shades.light,
        roughness: key === 'D' ? 0.42 : 0.35,
        metalness: 0.08,
      });
      this.stickerMats[`${key}_D`] = new THREE.MeshStandardMaterial({
        color: shades.dark,
        roughness: key === 'D' ? 0.5 : 0.38,
        metalness: 0.08,
      });
    }

    // Chess piece materials
    this.pieceMats = {
      white: new THREE.MeshStandardMaterial({
        color: 0xf5f2eb,
        roughness: 0.24,
        metalness: 0.1,
      }),
      black: new THREE.MeshStandardMaterial({
        color: 0x1b202b,
        roughness: 0.28,
        metalness: 0.28,
      }),
      whiteRim: new THREE.MeshStandardMaterial({
        color: 0xd97706,
        roughness: 0.3,
        metalness: 0.65,
      }),
      blackRim: new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        roughness: 0.28,
        metalness: 0.72,
      }),
    };

    // Marker materials
    this.markerGeoRing = new THREE.RingGeometry(0.18, 0.29, 28);
    this.markerGeoDot = new THREE.CircleGeometry(0.14, 24);
    this.markerGeoSelect = new THREE.RingGeometry(0.36, 0.43, 4);
    this.markerGeoSelect.rotateZ(Math.PI / 4);

    this.matSelect = new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide });
    this.matMoveDot = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    this.matCapture = new THREE.MeshBasicMaterial({
      color: 0xf43f5e,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
    });
    this.matCheck = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
    });
  }

  /**
   * Build procedural 3D Staunton-inspired chess piece geometry.
   */
  _createPieceGroup(piece) {
    const group = new THREE.Group();
    const bodyMat = this.pieceMats[piece.color];
    const rimMat = this.pieceMats[piece.color === 'white' ? 'whiteRim' : 'blackRim'];

    const addLathe = (pts, scale = 1) => {
      const vecs = pts.map(([r, y]) => new THREE.Vector2(r * scale, y * scale));
      const geo = new THREE.LatheGeometry(vecs, 24);
      const mesh = new THREE.Mesh(geo, bodyMat);
      group.add(mesh);
      return mesh;
    };

    // Metallic contrast collar at base so pieces pop on any face color
    const collarGeo = new THREE.CylinderGeometry(0.31, 0.33, 0.045, 24);
    collarGeo.translate(0, 0.025, 0);
    group.add(new THREE.Mesh(collarGeo, rimMat));

    if (piece.type === 'P') {
      addLathe([
        [0.0, 0.03], [0.27, 0.03], [0.27, 0.09], [0.2, 0.14],
        [0.14, 0.34], [0.18, 0.38], [0.11, 0.42], [0.15, 0.52],
        [0.14, 0.62], [0.06, 0.68], [0.0, 0.69],
      ]);
      // Subtle forward direction chevron on Pawn base so pawn march direction is readable
      const chevGeo = new THREE.ConeGeometry(0.065, 0.11, 3);
      chevGeo.rotateX(Math.PI / 2);
      chevGeo.translate(0, 0.08, 0.27);
      group.add(new THREE.Mesh(chevGeo, rimMat));
    } else if (piece.type === 'R') {
      addLathe([
        [0.0, 0.03], [0.3, 0.03], [0.3, 0.1], [0.22, 0.16],
        [0.18, 0.5], [0.24, 0.56], [0.24, 0.66], [0.16, 0.66], [0.16, 0.58], [0.0, 0.58],
      ]);
      // 6 crenelations
      const merlonGeo = new THREE.BoxGeometry(0.09, 0.1, 0.08);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const m = new THREE.Mesh(merlonGeo, bodyMat);
        m.position.set(Math.cos(a) * 0.19, 0.71, Math.sin(a) * 0.19);
        m.rotation.y = -a;
        group.add(m);
      }
    } else if (piece.type === 'B') {
      addLathe([
        [0.0, 0.03], [0.29, 0.03], [0.29, 0.1], [0.2, 0.16],
        [0.13, 0.46], [0.2, 0.51], [0.12, 0.55], [0.18, 0.7],
        [0.14, 0.82], [0.05, 0.89], [0.0, 0.91],
      ]);
      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 16), rimMat);
      finial.position.y = 0.95;
      group.add(finial);
    } else if (piece.type === 'N') {
      // Pedestal
      addLathe([
        [0.0, 0.03], [0.3, 0.03], [0.3, 0.11], [0.21, 0.18], [0.18, 0.24], [0.0, 0.24],
      ]);
      // Sculpted Horse Head silhouette extruded along X then centered
      const shape = new THREE.Shape();
      shape.moveTo(-0.15, 0.22);
      shape.lineTo(0.16, 0.22);
      shape.lineTo(0.12, 0.44);
      shape.lineTo(0.24, 0.55); // snout bottom
      shape.lineTo(0.26, 0.65); // nose tip
      shape.lineTo(0.11, 0.76); // bridge
      shape.lineTo(0.09, 0.89); // ear tip
      shape.lineTo(0.0, 0.82);  // crown
      shape.lineTo(-0.13, 0.74); // mane top
      shape.lineTo(-0.2, 0.52); // arched neck
      shape.lineTo(-0.15, 0.22);

      const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.18,
        bevelEnabled: true,
        bevelThickness: 0.03,
        bevelSize: 0.025,
        bevelSegments: 2,
      });
      extrudeGeo.translate(0, 0, -0.09);
      // Rotate so snout (+X in 2D shape) faces +Z (piece forward)
      extrudeGeo.rotateY(-Math.PI / 2);
      group.add(new THREE.Mesh(extrudeGeo, bodyMat));
    } else if (piece.type === 'Q') {
      addLathe([
        [0.0, 0.03], [0.32, 0.03], [0.32, 0.11], [0.22, 0.18],
        [0.14, 0.58], [0.23, 0.64], [0.15, 0.69], [0.23, 0.86],
        [0.14, 0.88], [0.09, 0.94], [0.0, 0.96],
      ]);
      const orbGeo = new THREE.SphereGeometry(0.045, 12, 12);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const p = new THREE.Mesh(orbGeo, rimMat);
        p.position.set(Math.cos(a) * 0.19, 0.91, Math.sin(a) * 0.19);
        group.add(p);
      }
      const crownOrb = new THREE.Mesh(new THREE.SphereGeometry(0.065, 16, 16), rimMat);
      crownOrb.position.y = 1.02;
      group.add(crownOrb);
    } else if (piece.type === 'K') {
      addLathe([
        [0.0, 0.03], [0.33, 0.03], [0.33, 0.12], [0.22, 0.19],
        [0.15, 0.64], [0.24, 0.7], [0.16, 0.75], [0.22, 0.91],
        [0.12, 0.96], [0.0, 0.97],
      ]);
      // Cross finial
      const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.2, 0.06), rimMat);
      vBar.position.y = 1.07;
      const hBar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.055, 0.06), rimMat);
      hBar.position.y = 1.1;
      group.add(vBar, hBar);
    }

    group.userData = { pieceId: piece.id };
    return group;
  }

  rebuildCube() {
    while (this.cubeGroup.children.length > 0) {
      this.cubeGroup.remove(this.cubeGroup.children[0]);
    }
    this.cubieMeshes.clear();
    this.stickerMeshes = [];

    for (const cubie of this.cubeEngine.cubies) {
      const group = new THREE.Group();
      group.position.set(cubie.gx - 3.5, cubie.gy - 3.5, cubie.gz - 3.5);
      group.userData = { cubieId: cubie.id };

      const body = new THREE.Mesh(this.cubieGeo, this.cubieBodyMat);
      group.add(body);

      for (const st of cubie.stickers) {
        const matKey = `${st.faceKey}_${st.isLight ? 'L' : 'D'}`;
        const stickerMesh = new THREE.Mesh(this.stickerGeo, this.stickerMats[matKey]);
        const n = st.localNormal;
        stickerMesh.position.set(n.x * 0.474, n.y * 0.474, n.z * 0.474);

        const q = new THREE.Quaternion().setFromUnitVectors(
          new THREE.Vector3(0, 0, 1),
          new THREE.Vector3(n.x, n.y, n.z)
        );
        stickerMesh.quaternion.copy(q);
        stickerMesh.userData = { cubieId: cubie.id, stickerId: st.id };

        if (st.isHomeBackRank) {
          const ring = new THREE.Mesh(this.promoRingGeo, this.promoRingMat);
          ring.position.z = 0.004;
          stickerMesh.add(ring);
        }

        group.add(stickerMesh);
        this.stickerMeshes.push(stickerMesh);
      }

      this.cubeGroup.add(group);
      this.cubieMeshes.set(cubie.id, group);
    }
  }

  _computePieceTransform(piece) {
    const n = new THREE.Vector3(piece.normal.x, piece.normal.y, piece.normal.z);
    const f = new THREE.Vector3(piece.forward.x, piece.forward.y, piece.forward.z);
    const r = new THREE.Vector3().crossVectors(n, f).normalize();

    const pos = new THREE.Vector3(
      piece.gx - 3.5 + n.x * 0.476,
      piece.gy - 3.5 + n.y * 0.476,
      piece.gz - 3.5 + n.z * 0.476
    );
    const mat = new THREE.Matrix4().makeBasis(r, n, f);
    const quat = new THREE.Quaternion().setFromRotationMatrix(mat);
    return { pos, quat };
  }

  syncPieces(animateMovedIds = new Set()) {
    const activeIds = new Set(this.chessEngine.pieces.map((p) => p.id));

    // Remove captured pieces
    for (const [id, mesh] of this.pieceMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.piecesGroup.remove(mesh);
        this.pieceMeshes.delete(id);
      }
    }

    // Add or update existing pieces (recreate if promoted)
    for (const piece of this.chessEngine.pieces) {
      let mesh = this.pieceMeshes.get(piece.id);
      if (mesh && mesh.userData.pieceType !== piece.type) {
        this.piecesGroup.remove(mesh);
        mesh = null;
      }
      if (!mesh) {
        mesh = this._createPieceGroup(piece);
        mesh.userData.pieceType = piece.type;
        this.piecesGroup.add(mesh);
        this.pieceMeshes.set(piece.id, mesh);
        const tf = this._computePieceTransform(piece);
        mesh.position.copy(tf.pos);
        mesh.quaternion.copy(tf.quat);
        continue;
      }

      const targetTf = this._computePieceTransform(piece);
      if (animateMovedIds.has(piece.id)) {
        this.pieceAnims.push({
          mesh,
          startPos: mesh.position.clone(),
          endPos: targetTf.pos,
          startQuat: mesh.quaternion.clone(),
          endQuat: targetTf.quat,
          midNormal: new THREE.Vector3(piece.normal.x, piece.normal.y, piece.normal.z),
          t: 0,
          duration: 0.25,
        });
      } else {
        mesh.position.copy(targetTf.pos);
        mesh.quaternion.copy(targetTf.quat);
      }
    }
  }

  updateMarkers(selectedPiece, legalMoves, checkedKing) {
    while (this.markersGroup.children.length > 0) {
      this.markersGroup.remove(this.markersGroup.children[0]);
    }

    const placeOnSquare = (mesh, gx, gy, gz, normal, lift = 0.485) => {
      const n = new THREE.Vector3(normal.x, normal.y, normal.z);
      mesh.position.set(
        gx - 3.5 + n.x * lift,
        gy - 3.5 + n.y * lift,
        gz - 3.5 + n.z * lift
      );
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
      this.markersGroup.add(mesh);
    };

    if (checkedKing) {
      const chk = new THREE.Mesh(this.markerGeoSelect, this.matCheck);
      placeOnSquare(chk, checkedKing.gx, checkedKing.gy, checkedKing.gz, checkedKing.normal, 0.483);
    }

    if (selectedPiece) {
      const sel = new THREE.Mesh(this.markerGeoSelect, this.matSelect);
      placeOnSquare(sel, selectedPiece.gx, selectedPiece.gy, selectedPiece.gz, selectedPiece.normal, 0.484);
    }

    for (const m of legalMoves) {
      const isCap = Boolean(m.captureId);
      const marker = new THREE.Mesh(
        isCap ? this.markerGeoRing : this.markerGeoDot,
        isCap ? this.matCapture : this.matMoveDot
      );
      placeOnSquare(marker, m.to.gx, m.to.gy, m.to.gz, m.to.normal, 0.486);
    }
  }

  setSlicePreview(axis, layer, visible) {
    this.previewSlice = { axis, layer, visible };
    if (!visible || this.isAnimating) {
      this.sliceHighlightMesh.visible = false;
      return;
    }

    this.sliceHighlightMesh.visible = true;
    this.sliceHighlightMesh.rotation.set(0, 0, 0);
    this.sliceHighlightMesh.position.set(0, 0, 0);
    const offset = layer - 3.5;

    if (axis === 'y') {
      this.sliceHighlightMesh.position.y = offset;
    } else if (axis === 'x') {
      this.sliceHighlightMesh.rotation.z = Math.PI / 2;
      this.sliceHighlightMesh.position.x = offset;
    } else {
      this.sliceHighlightMesh.rotation.x = Math.PI / 2;
      this.sliceHighlightMesh.position.z = offset;
    }
  }

  /**
   * Animate a 90-degree 8x8x8 slice rotation with all attached chess pieces riding along.
   */
  animateRubikTwist(axis, layer, dir, onComplete) {
    if (this.isAnimating) return;
    this.isAnimating = true;
    this.sliceHighlightMesh.visible = false;
    this.updateMarkers(null, [], null);

    const pivot = new THREE.Group();
    this.scene.add(pivot);

    const sliceCubies = this.cubeEngine.getCubiesInSlice(axis, layer);
    const slicePieces = this.chessEngine.pieces.filter((p) => {
      const v = axis === 'x' ? p.gx : axis === 'y' ? p.gy : p.gz;
      return v === layer;
    });

    for (const c of sliceCubies) {
      const m = this.cubieMeshes.get(c.id);
      if (m) pivot.attach(m);
    }
    for (const p of slicePieces) {
      const m = this.pieceMeshes.get(p.id);
      if (m) pivot.attach(m);
    }

    const axisVec = new THREE.Vector3(
      axis === 'x' ? 1 : 0,
      axis === 'y' ? 1 : 0,
      axis === 'z' ? 1 : 0
    );

    this.sliceAnim = {
      pivot,
      axis,
      layer,
      dir,
      axisVec,
      sliceCubies,
      slicePieces,
      targetAngle: (Math.PI / 2) * dir,
      t: 0,
      duration: 0.42,
      onComplete,
    };
  }

  setCameraPreset(preset) {
    const presets = {
      iso:   new THREE.Vector3(11.5, 9.8, 12.6),
      white: new THREE.Vector3(0.01, 16.5, 3.2),
      black: new THREE.Vector3(0.01, -16.5, 3.2),
      front: new THREE.Vector3(0, 2.5, 16.8),
      back:  new THREE.Vector3(0, 2.5, -16.8),
      left:  new THREE.Vector3(-16.8, 2.5, 0),
      right: new THREE.Vector3(16.8, 2.5, 0),
    };
    const target = presets[preset];
    if (!target) return;
    this.cameraTween = {
      start: this.camera.position.clone(),
      end: target,
      t: 0,
      duration: 0.45,
    };
  }

  _bindEvents() {
    window.addEventListener('resize', () => {
      const w = this.canvas.clientWidth || window.innerWidth - 332;
      const h = this.canvas.clientHeight || window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h, false);
    });

    let pointerState = null;

    const getHitSquare = (clientX, clientY) => {
      const rect = this.canvas.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      );
      this.raycaster.setFromCamera(ndc, this.camera);

      // Raycast pieces first so clicking tall pieces selects their square
      const pieceRoots = Array.from(this.pieceMeshes.values());
      const pHits = this.raycaster.intersectObjects(pieceRoots, true);
      if (pHits.length > 0) {
        let obj = pHits[0].object;
        while (obj && obj.userData.pieceId === undefined) obj = obj.parent;
        if (obj && obj.userData.pieceId !== undefined) {
          const piece = this.chessEngine.pieces.find((p) => p.id === obj.userData.pieceId);
          if (piece) {
            return {
              gx: piece.gx,
              gy: piece.gy,
              gz: piece.gz,
              normal: { ...piece.normal },
              piece,
            };
          }
        }
      }

      // Raycast cube stickers
      const sHits = this.raycaster.intersectObjects(this.stickerMeshes, false);
      if (sHits.length > 0) {
        const hit = sHits[0];
        const cubie = this.cubeEngine.cubies.find((c) => c.id === hit.object.userData.cubieId);
        const sticker = cubie?.stickers.find((s) => s.id === hit.object.userData.stickerId);
        if (cubie && sticker) {
          return {
            gx: cubie.gx,
            gy: cubie.gy,
            gz: cubie.gz,
            normal: { ...sticker.worldNormal },
            piece: this.chessEngine.getPieceAt(cubie.gx, cubie.gy, cubie.gz, sticker.worldNormal),
          };
        }
      }

      return null;
    };

    const projectScreenDelta = (worldOrigin, worldDir) => {
      const p0 = worldOrigin.clone().project(this.camera);
      const p1 = worldOrigin.clone().add(worldDir).project(this.camera);
      const rect = this.canvas.getBoundingClientRect();
      return new THREE.Vector2(
        (p1.x - p0.x) * rect.width * 0.5,
        -(p1.y - p0.y) * rect.height * 0.5
      );
    };

    const resolveDragTwist = (hit, dx, dy) => {
      const dragVec = new THREE.Vector2(dx, dy);
      if (dragVec.length() < 18) return null;

      const worldOrigin = new THREE.Vector3(hit.gx - 3.5, hit.gy - 3.5, hit.gz - 3.5);
      const tangents = CubeEngine.getOrthoDirs(hit.normal);

      let bestDir = null;
      let bestDot = -Infinity;
      for (const t of tangents) {
        const scr = projectScreenDelta(worldOrigin, new THREE.Vector3(t.x, t.y, t.z));
        if (scr.lengthSq() < 1e-4) continue;
        scr.normalize();
        const dot = scr.dot(dragVec);
        if (dot > bestDot) {
          bestDot = dot;
          bestDir = t;
        }
      }
      if (!bestDir) return null;

      // rotVec = normal x dragDir (exact right-hand rule rotation vector)
      const rotVec = CubeEngine.cross(hit.normal, bestDir);
      let axis = 'y';
      let dir = 1;
      if (rotVec.x !== 0) { axis = 'x'; dir = rotVec.x; }
      else if (rotVec.y !== 0) { axis = 'y'; dir = rotVec.y; }
      else { axis = 'z'; dir = rotVec.z; }

      const layer = axis === 'x' ? hit.gx : axis === 'y' ? hit.gy : hit.gz;
      return { axis, layer, dir };
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || this.isAnimating) return;
      const hit = getHitSquare(e.clientX, e.clientY);
      pointerState = {
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        hit,
        dragTwist: null,
      };

      // In Rubik phase, dragging directly on a cubie twists that slice instead of orbiting
      if (this.phase === 'rubik' && hit) {
        this.controls.enabled = false;
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!pointerState) return;
      const dx = e.clientX - pointerState.startX;
      const dy = e.clientY - pointerState.startY;
      if (Math.hypot(dx, dy) > 6) pointerState.moved = true;

      if (this.phase === 'rubik' && pointerState.hit) {
        const twist = resolveDragTwist(pointerState.hit, dx, dy);
        pointerState.dragTwist = twist;
        if (twist) {
          this.setSlicePreview(twist.axis, twist.layer, true);
        }
      }
    });

    window.addEventListener('pointerup', (e) => {
      if (!pointerState) return;
      this.controls.enabled = true;

      const { moved, hit, dragTwist } = pointerState;
      pointerState = null;

      if (this.isAnimating) return;

      if (this.phase === 'rubik' && dragTwist) {
        this.callbacks.onRubikDragTwist(dragTwist.axis, dragTwist.layer, dragTwist.dir);
        return;
      }

      if (!moved && hit && this.phase === 'chess') {
        this.callbacks.onSquareClick(hit);
      }
    });
  }

  _animateLoop() {
    let lastTime = performance.now();
    const tick = (now) => {
      requestAnimationFrame(tick);
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      // Camera preset tween
      if (this.cameraTween) {
        this.cameraTween.t += dt;
        const p = Math.min(this.cameraTween.t / this.cameraTween.duration, 1);
        const ease = 1 - Math.pow(1 - p, 3);
        this.camera.position.lerpVectors(this.cameraTween.start, this.cameraTween.end, ease);
        this.camera.lookAt(0, 0, 0);
        if (p >= 1) this.cameraTween = null;
      }

      // Chess piece move animations
      if (this.pieceAnims.length > 0) {
        for (let i = this.pieceAnims.length - 1; i >= 0; i--) {
          const a = this.pieceAnims[i];
          a.t += dt;
          const p = Math.min(a.t / a.duration, 1);
          const ease = 1 - Math.pow(1 - p, 3);
          a.mesh.position.lerpVectors(a.startPos, a.endPos, ease);
          const hop = Math.sin(p * Math.PI) * 0.45;
          a.mesh.position.addScaledVector(a.midNormal, hop);
          a.mesh.quaternion.slerpQuaternions(a.startQuat, a.endQuat, ease);
          if (p >= 1) {
            a.mesh.position.copy(a.endPos);
            a.mesh.quaternion.copy(a.endQuat);
            this.pieceAnims.splice(i, 1);
          }
        }
      }

      // 8x8x8 Rubik slice animation
      if (this.sliceAnim) {
        const s = this.sliceAnim;
        s.t += dt;
        const p = Math.min(s.t / s.duration, 1);
        const ease = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
        s.pivot.setRotationFromAxisAngle(s.axisVec, s.targetAngle * ease);

        if (p >= 1) {
          s.pivot.setRotationFromAxisAngle(s.axisVec, s.targetAngle);
          s.pivot.updateMatrixWorld(true);

          // Re-attach meshes back to their root groups cleanly
          for (const c of s.sliceCubies) {
            const m = this.cubieMeshes.get(c.id);
            if (m) this.cubeGroup.attach(m);
          }
          for (const pc of s.slicePieces) {
            const m = this.pieceMeshes.get(pc.id);
            if (m) this.piecesGroup.attach(m);
          }
          this.scene.remove(s.pivot);

          // Commit logical rotation to both engines
          this.cubeEngine.rotateSlice(s.axis, s.layer, s.dir);
          this.chessEngine.applyRubikRotation(s.axis, s.layer, s.dir);

          // Snap cubie mesh positions to exact integer grid coords to prevent drift
          for (const c of s.sliceCubies) {
            const m = this.cubieMeshes.get(c.id);
            if (m) m.position.set(c.gx - 3.5, c.gy - 3.5, c.gz - 3.5);
          }

          this.sliceAnim = null;
          this.isAnimating = false;
          if (s.onComplete) s.onComplete();
        }
      }

      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    };

    requestAnimationFrame(tick);
  }
}

window.Scene3D = Scene3D;
