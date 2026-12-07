/**
 * 3D Surface Chess Engine on the 8x8x8 Rubik's Cube.
 *
 * White starts on Top (+Y, gy=7) face; Black starts on Opposite Bottom (-Y, gy=0) face.
 * Both armies advance toward +Z (Battlefront), with full 360-degree surface wrapping
 * across all 6 faces of the 8x8x8 cube.
 */
class ChessEngine {
  constructor() {
    this.PIECE_VALUES = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 20000 };
    this.UNICODE = {
      white: { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘', P: '♙' },
      black: { K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞', P: '♟' },
    };
    this.reset();
  }

  reset() {
    this.pieces = [];
    this.capturedByWhite = [];
    this.capturedByBlack = [];
    let nextId = 1;

    const backRank = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];

    // White on +Y (gy = 7), gz = 0..1, facing +Z
    for (let gx = 0; gx < 8; gx++) {
      this.pieces.push({
        id: nextId++,
        type: backRank[gx],
        color: 'white',
        gx,
        gy: 7,
        gz: 0,
        normal: { x: 0, y: 1, z: 0 },
        forward: { x: 0, y: 0, z: 1 },
        hasMoved: false,
      });
      this.pieces.push({
        id: nextId++,
        type: 'P',
        color: 'white',
        gx,
        gy: 7,
        gz: 1,
        normal: { x: 0, y: 1, z: 0 },
        forward: { x: 0, y: 0, z: 1 },
        hasMoved: false,
      });
    }

    // Black on -Y (gy = 0, OPPOSITE face), gz = 0..1, facing +Z
    for (let gx = 0; gx < 8; gx++) {
      this.pieces.push({
        id: nextId++,
        type: backRank[gx],
        color: 'black',
        gx,
        gy: 0,
        gz: 0,
        normal: { x: 0, y: -1, z: 0 },
        forward: { x: 0, y: 0, z: 1 },
        hasMoved: false,
      });
      this.pieces.push({
        id: nextId++,
        type: 'P',
        color: 'black',
        gx,
        gy: 0,
        gz: 1,
        normal: { x: 0, y: -1, z: 0 },
        forward: { x: 0, y: 0, z: 1 },
        hasMoved: false,
      });
    }
  }

  cloneState() {
    return {
      pieces: this.pieces.map((p) => ({
        ...p,
        normal: { ...p.normal },
        forward: { ...p.forward },
      })),
    };
  }

  restoreState(snap) {
    this.pieces = snap.pieces.map((p) => ({
      ...p,
      normal: { ...p.normal },
      forward: { ...p.forward },
    }));
  }

  getPieceAt(gx, gy, gz, normal) {
    for (const p of this.pieces) {
      if (
        p.gx === gx &&
        p.gy === gy &&
        p.gz === gz &&
        p.normal.x === normal.x &&
        p.normal.y === normal.y &&
        p.normal.z === normal.z
      ) {
        return p;
      }
    }
    return null;
  }

  getKing(color) {
    return this.pieces.find((p) => p.color === color && p.type === 'K') || null;
  }

  /**
   * Transform all pieces riding on the rotated 8x8x8 Rubik slice.
   */
  applyRubikRotation(axis, layer, dir) {
    for (const p of this.pieces) {
      const val = axis === 'x' ? p.gx : axis === 'y' ? p.gy : p.gz;
      if (val === layer) {
        const next = CubeEngine.rotateGridPos(p, axis, dir);
        p.gx = next.gx;
        p.gy = next.gy;
        p.gz = next.gz;
        p.normal = CubeEngine.rotateVec(p.normal, axis, dir);
        p.forward = CubeEngine.rotateVec(p.forward, axis, dir);
      }
    }
  }

  /**
   * Generate pseudo-legal moves for a piece across the 3D cube surface.
   */
  getPseudoMoves(piece, includeCastling = true) {
    const moves = [];
    const startKey = CubeEngine.sqKey(piece.gx, piece.gy, piece.gz, piece.normal);
    const enemyColor = piece.color === 'white' ? 'black' : 'white';

    const isPromoSquare = (sq) => {
      if (piece.type !== 'P') return false;
      return piece.color === 'white'
        ? sq.normal.y === -1 && sq.gz === 0
        : sq.normal.y === 1 && sq.gz === 0;
    };

    if (piece.type === 'P') {
      // 1 step forward
      const s1 = CubeEngine.stepOrtho(piece.gx, piece.gy, piece.gz, piece.normal, piece.forward);
      if (!this.getPieceAt(s1.gx, s1.gy, s1.gz, s1.normal)) {
        moves.push({
          pieceId: piece.id,
          to: { gx: s1.gx, gy: s1.gy, gz: s1.gz, normal: s1.normal },
          newForward: s1.dir,
          captureId: null,
          isPromotion: isPromoSquare(s1),
        });

        // Optional 2-step initial push
        if (!piece.hasMoved) {
          const s2 = CubeEngine.stepOrtho(s1.gx, s1.gy, s1.gz, s1.normal, s1.dir);
          if (!this.getPieceAt(s2.gx, s2.gy, s2.gz, s2.normal)) {
            moves.push({
              pieceId: piece.id,
              to: { gx: s2.gx, gy: s2.gy, gz: s2.gz, normal: s2.normal },
              newForward: s2.dir,
              captureId: null,
              isPromotion: isPromoSquare(s2),
            });
          }
        }
      }

      // Forward-diagonal captures
      const p1 = CubeEngine.cross(piece.normal, piece.forward);
      const p2 = CubeEngine.negVec(p1);
      for (const perp of [p1, p2]) {
        const diag = CubeEngine.stepDiag(
          piece.gx,
          piece.gy,
          piece.gz,
          piece.normal,
          piece.forward,
          perp
        );
        if (!diag) continue;
        const occ = this.getPieceAt(diag.gx, diag.gy, diag.gz, diag.normal);
        if (occ && occ.color === enemyColor) {
          moves.push({
            pieceId: piece.id,
            to: { gx: diag.gx, gy: diag.gy, gz: diag.gz, normal: diag.normal },
            newForward: diag.d1,
            captureId: occ.id,
            isPromotion: isPromoSquare(diag),
          });
        }
      }
      return moves;
    }

    if (piece.type === 'R' || piece.type === 'Q') {
      const dirs = CubeEngine.getOrthoDirs(piece.normal);
      for (const initDir of dirs) {
        let cur = { gx: piece.gx, gy: piece.gy, gz: piece.gz, normal: piece.normal, dir: initDir };
        for (let step = 0; step < 7; step++) {
          cur = CubeEngine.stepOrtho(cur.gx, cur.gy, cur.gz, cur.normal, cur.dir);
          const key = CubeEngine.sqKey(cur.gx, cur.gy, cur.gz, cur.normal);
          if (key === startKey) break;
          const occ = this.getPieceAt(cur.gx, cur.gy, cur.gz, cur.normal);
          if (!occ) {
            moves.push({
              pieceId: piece.id,
              to: { gx: cur.gx, gy: cur.gy, gz: cur.gz, normal: cur.normal },
              captureId: null,
            });
          } else {
            if (occ.color === enemyColor) {
              moves.push({
                pieceId: piece.id,
                to: { gx: cur.gx, gy: cur.gy, gz: cur.gz, normal: cur.normal },
                captureId: occ.id,
              });
            }
            break;
          }
        }
      }
    }

    if (piece.type === 'B' || piece.type === 'Q') {
      const ortho = CubeEngine.getOrthoDirs(piece.normal);
      // 4 diagonal pairs: ortho[0]+ortho[2], ortho[0]+ortho[3], ortho[1]+ortho[2], ortho[1]+ortho[3]
      const diagPairs = [
        [ortho[0], ortho[2]],
        [ortho[0], ortho[3]],
        [ortho[1], ortho[2]],
        [ortho[1], ortho[3]],
      ];
      for (const [initD1, initD2] of diagPairs) {
        let cur = {
          gx: piece.gx,
          gy: piece.gy,
          gz: piece.gz,
          normal: piece.normal,
          d1: initD1,
          d2: initD2,
        };
        for (let step = 0; step < 7; step++) {
          const next = CubeEngine.stepDiag(cur.gx, cur.gy, cur.gz, cur.normal, cur.d1, cur.d2);
          if (!next) break;
          cur = next;
          const key = CubeEngine.sqKey(cur.gx, cur.gy, cur.gz, cur.normal);
          if (key === startKey) break;
          const occ = this.getPieceAt(cur.gx, cur.gy, cur.gz, cur.normal);
          if (!occ) {
            moves.push({
              pieceId: piece.id,
              to: { gx: cur.gx, gy: cur.gy, gz: cur.gz, normal: cur.normal },
              captureId: null,
            });
          } else {
            if (occ.color === enemyColor) {
              moves.push({
                pieceId: piece.id,
                to: { gx: cur.gx, gy: cur.gy, gz: cur.gz, normal: cur.normal },
                captureId: occ.id,
              });
            }
            break;
          }
        }
      }
    }

    if (piece.type === 'N') {
      const ortho = CubeEngine.getOrthoDirs(piece.normal);
      const seen = new Set();
      const pairs = [
        [ortho[0], ortho[2]], [ortho[0], ortho[3]],
        [ortho[1], ortho[2]], [ortho[1], ortho[3]],
        [ortho[2], ortho[0]], [ortho[2], ortho[1]],
        [ortho[3], ortho[0]], [ortho[3], ortho[1]],
      ];

      for (const [dLong, dSide] of pairs) {
        // Path: 2 along dLong, 1 along dSide (keeping dSide parallel across edges crossed by dLong)
        let st = { gx: piece.gx, gy: piece.gy, gz: piece.gz, normal: piece.normal, dir: dLong };
        st = CubeEngine.stepOrtho(st.gx, st.gy, st.gz, st.normal, st.dir);
        st = CubeEngine.stepOrtho(st.gx, st.gy, st.gz, st.normal, st.dir);
        const final = CubeEngine.stepOrtho(st.gx, st.gy, st.gz, st.normal, dSide);
        const key = CubeEngine.sqKey(final.gx, final.gy, final.gz, final.normal);
        if (key === startKey || seen.has(key)) continue;
        seen.add(key);
        const occ = this.getPieceAt(final.gx, final.gy, final.gz, final.normal);
        if (!occ || occ.color === enemyColor) {
          moves.push({
            pieceId: piece.id,
            to: { gx: final.gx, gy: final.gy, gz: final.gz, normal: final.normal },
            captureId: occ ? occ.id : null,
          });
        }
      }
    }

    if (piece.type === 'K') {
      const ortho = CubeEngine.getOrthoDirs(piece.normal);
      for (const d of ortho) {
        const s = CubeEngine.stepOrtho(piece.gx, piece.gy, piece.gz, piece.normal, d);
        const occ = this.getPieceAt(s.gx, s.gy, s.gz, s.normal);
        if (!occ || occ.color === enemyColor) {
          moves.push({
            pieceId: piece.id,
            to: { gx: s.gx, gy: s.gy, gz: s.gz, normal: s.normal },
            captureId: occ ? occ.id : null,
          });
        }
      }
      const diagPairs = [
        [ortho[0], ortho[2]],
        [ortho[0], ortho[3]],
        [ortho[1], ortho[2]],
        [ortho[1], ortho[3]],
      ];
      for (const [d1, d2] of diagPairs) {
        const s = CubeEngine.stepDiag(piece.gx, piece.gy, piece.gz, piece.normal, d1, d2);
        if (!s) continue;
        const occ = this.getPieceAt(s.gx, s.gy, s.gz, s.normal);
        if (!occ || occ.color === enemyColor) {
          moves.push({
            pieceId: piece.id,
            to: { gx: s.gx, gy: s.gy, gz: s.gz, normal: s.normal },
            captureId: occ ? occ.id : null,
          });
        }
      }

      // Castling on home rank if King hasn't moved and stands on home face
      const homeY = piece.color === 'white' ? 7 : 0;
      const homeNy = piece.color === 'white' ? 1 : -1;
      if (
        includeCastling &&
        !piece.hasMoved &&
        piece.gy === homeY &&
        piece.gz === 0 &&
        piece.gx === 4 &&
        piece.normal.y === homeNy &&
        !this.isSquareAttacked(piece.gx, piece.gy, piece.gz, piece.normal, enemyColor)
      ) {
        // Kingside (gx = 7 -> King to 6, Rook to 5)
        const kRook = this.getPieceAt(7, homeY, 0, piece.normal);
        if (
          kRook &&
          kRook.type === 'R' &&
          kRook.color === piece.color &&
          !kRook.hasMoved &&
          !this.getPieceAt(5, homeY, 0, piece.normal) &&
          !this.getPieceAt(6, homeY, 0, piece.normal) &&
          !this.isSquareAttacked(5, homeY, 0, piece.normal, enemyColor)
        ) {
          moves.push({
            pieceId: piece.id,
            to: { gx: 6, gy: homeY, gz: 0, normal: { ...piece.normal } },
            captureId: null,
            castleRookId: kRook.id,
            castleRookTo: { gx: 5, gy: homeY, gz: 0, normal: { ...piece.normal } },
          });
        }

        // Queenside (gx = 0 -> King to 2, Rook to 3)
        const qRook = this.getPieceAt(0, homeY, 0, piece.normal);
        if (
          qRook &&
          qRook.type === 'R' &&
          qRook.color === piece.color &&
          !qRook.hasMoved &&
          !this.getPieceAt(1, homeY, 0, piece.normal) &&
          !this.getPieceAt(2, homeY, 0, piece.normal) &&
          !this.getPieceAt(3, homeY, 0, piece.normal) &&
          !this.isSquareAttacked(3, homeY, 0, piece.normal, enemyColor)
        ) {
          moves.push({
            pieceId: piece.id,
            to: { gx: 2, gy: homeY, gz: 0, normal: { ...piece.normal } },
            captureId: null,
            castleRookId: qRook.id,
            castleRookTo: { gx: 3, gy: homeY, gz: 0, normal: { ...piece.normal } },
          });
        }
      }
    }

    return moves;
  }

  isSquareAttacked(gx, gy, gz, normal, byColor) {
    for (const p of this.pieces) {
      if (p.color !== byColor) continue;
      if (p.type === 'P') {
        const p1 = CubeEngine.cross(p.normal, p.forward);
        const p2 = CubeEngine.negVec(p1);
        for (const perp of [p1, p2]) {
          const diag = CubeEngine.stepDiag(p.gx, p.gy, p.gz, p.normal, p.forward, perp);
          if (
            diag &&
            diag.gx === gx &&
            diag.gy === gy &&
            diag.gz === gz &&
            CubeEngine.sameVec(diag.normal, normal)
          ) {
            return true;
          }
        }
        continue;
      }
      const pseudo = this.getPseudoMoves(p, false);
      for (const m of pseudo) {
        if (
          m.to.gx === gx &&
          m.to.gy === gy &&
          m.to.gz === gz &&
          CubeEngine.sameVec(m.to.normal, normal)
        ) {
          return true;
        }
      }
    }
    return false;
  }

  isInCheck(color) {
    const king = this.getKing(color);
    if (!king) return false;
    const enemy = color === 'white' ? 'black' : 'white';
    return this.isSquareAttacked(king.gx, king.gy, king.gz, king.normal, enemy);
  }

  /**
   * Apply move without recording UI captured lists (used for simulation too).
   */
  _applyMoveInternal(move, promoChoice = 'Q') {
    const piece = this.pieces.find((p) => p.id === move.pieceId);
    let captured = null;
    if (move.captureId) {
      const idx = this.pieces.findIndex((p) => p.id === move.captureId);
      if (idx !== -1) {
        captured = this.pieces.splice(idx, 1)[0];
      }
    }

    piece.gx = move.to.gx;
    piece.gy = move.to.gy;
    piece.gz = move.to.gz;
    piece.normal = { ...move.to.normal };
    if (move.newForward) {
      piece.forward = { ...move.newForward };
    }
    piece.hasMoved = true;

    if (move.isPromotion) {
      piece.type = promoChoice;
    }

    if (move.castleRookId && move.castleRookTo) {
      const rook = this.pieces.find((p) => p.id === move.castleRookId);
      if (rook) {
        rook.gx = move.castleRookTo.gx;
        rook.gy = move.castleRookTo.gy;
        rook.gz = move.castleRookTo.gz;
        rook.normal = { ...move.castleRookTo.normal };
        rook.hasMoved = true;
      }
    }

    return captured;
  }

  getLegalMovesForPiece(piece) {
    const pseudo = this.getPseudoMoves(piece, true);
    const legal = [];
    const snap = this.cloneState();

    for (const m of pseudo) {
      this._applyMoveInternal(m, 'Q');
      const king = this.getKing(piece.color);
      // Allow capturing enemy King directly if somehow exposed, otherwise ensure own King isn't in check
      const capturedEnemyKing = m.captureId && !this.getKing(piece.color === 'white' ? 'black' : 'white');
      if (capturedEnemyKing || (king && !this.isInCheck(piece.color))) {
        legal.push(m);
      }
      this.restoreState(snap);
    }
    return legal;
  }

  getAllLegalMoves(color) {
    const all = [];
    for (const p of this.pieces) {
      if (p.color === color) {
        const moves = this.getLegalMovesForPiece(p);
        for (const m of moves) all.push(m);
      }
    }
    return all;
  }

  executeMove(move, promoChoice = 'Q') {
    const movingPiece = this.pieces.find((p) => p.id === move.pieceId);
    const fromLabel = CubeEngine.squareLabel(
      movingPiece.gx,
      movingPiece.gy,
      movingPiece.gz,
      movingPiece.normal
    );
    const toLabel = CubeEngine.squareLabel(move.to.gx, move.to.gy, move.to.gz, move.to.normal);

    const captured = this._applyMoveInternal(move, promoChoice);
    if (captured) {
      if (movingPiece.color === 'white') this.capturedByWhite.push(captured);
      else this.capturedByBlack.push(captured);
    }

    return {
      pieceType: move.isPromotion ? `${movingPiece.type}` : movingPiece.type,
      color: movingPiece.color,
      fromLabel,
      toLabel,
      captured,
      isCastle: Boolean(move.castleRookId),
      isPromotion: Boolean(move.isPromotion),
    };
  }

  /**
   * Evaluate board from `color` perspective (for AI).
   */
  evaluateBoard(color) {
    const enemy = color === 'white' ? 'black' : 'white';
    let score = 0;

    for (const p of this.pieces) {
      const base = this.PIECE_VALUES[p.type] || 0;
      // Positional bonus: reward advancing onto Battlefront (+Z) and enemy half
      let posBonus = 0;
      if (p.type !== 'K') {
        if (p.normal.z === 1) posBonus += 24;
        if (p.normal.x === 1 || p.normal.x === -1) posBonus += 12;
        if (p.color === 'black' && p.normal.y === 1) posBonus += 42;
        if (p.color === 'white' && p.normal.y === -1) posBonus += 42;
        // Center files preference
        const centerDist = Math.abs(p.gx - 3.5);
        posBonus += (4 - centerDist) * 3;
      }

      if (p.color === color) score += base + posBonus;
      else score -= base + posBonus;
    }

    if (this.isInCheck(enemy)) score += 75;
    if (this.isInCheck(color)) score -= 95;
    return score;
  }

  chooseBestChessMove(color) {
    const moves = this.getAllLegalMoves(color);
    if (moves.length === 0) return null;

    const enemy = color === 'white' ? 'black' : 'white';
    const snap = this.cloneState();
    let bestScore = -Infinity;
    let bestMoves = [];

    for (const m of moves) {
      const mover = this.pieces.find((p) => p.id === m.pieceId);
      const captured = this._applyMoveInternal(m, 'Q');

      let score = this.evaluateBoard(color);
      if (captured) {
        score += (this.PIECE_VALUES[captured.type] || 0) * 0.25;
      }
      // Penalty if destination is attacked by enemy
      if (this.isSquareAttacked(m.to.gx, m.to.gy, m.to.gz, m.to.normal, enemy)) {
        score -= (this.PIECE_VALUES[mover.type] || 0) * 0.45;
      }
      score += Math.random() * 4;

      if (score > bestScore) {
        bestScore = score;
        bestMoves = [m];
      } else if (Math.abs(score - bestScore) < 1) {
        bestMoves.push(m);
      }

      this.restoreState(snap);
    }

    return bestMoves[Math.floor(Math.random() * bestMoves.length)];
  }

  chooseBestRubikTwist(color) {
    const snap = this.cloneState();
    const axes = ['x', 'y', 'z'];
    let bestScore = -Infinity;
    let bestTwist = { axis: 'y', layer: 3, dir: 1 };

    for (const axis of axes) {
      for (let layer = 0; layer < 8; layer++) {
        for (const dir of [1, -1]) {
          this.applyRubikRotation(axis, layer, dir);
          let score = this.evaluateBoard(color) + Math.random() * 6;
          // Prefer twists that actually relocate pieces!
          let movedPieces = 0;
          for (const p of this.pieces) {
            const val = axis === 'x' ? p.gx : axis === 'y' ? p.gy : p.gz;
            if (val === layer) movedPieces++;
          }
          if (movedPieces === 0) score -= 50;

          if (score > bestScore) {
            bestScore = score;
            bestTwist = { axis, layer, dir };
          }
          this.restoreState(snap);
        }
      }
    }

    return bestTwist;
  }
}

window.ChessEngine = ChessEngine;
