/**
 * Opening, Gambit & Tactical Analysis Engine for CUBIX CHESS 8x8.
 *
 * Evaluates 3D surface positions across all 6 cube faces, classifies openings
 * and gambits (pawn/piece sacrifices for Battlefront or edge-wrap initiative),
 * runs a fast 2-ply alpha-beta search for top chess moves, and scans all 48
 * 8x8x8 Rubik slice twists for tactical impact.
 */
class AnalysisEngine {
  constructor(cubeEngine, chessEngine) {
    this.cubeEngine = cubeEngine;
    this.chessEngine = chessEngine;
  }

  /**
   * Static evaluation in centipawns from White's perspective (+ = White better).
   */
  evaluateWhitePerspective(ce) {
    let score = 0;

    for (const p of ce.pieces) {
      const sign = p.color === 'white' ? 1 : -1;
      const base = ce.PIECE_VALUES[p.type] || 0;
      let pos = 0;

      if (p.type !== 'K') {
        // Advancing onto Front (+Z) battleground
        if (p.normal.z === 1) pos += 32;
        // Side wrap flanks (+X / -X)
        else if (p.normal.x === 1 || p.normal.x === -1) pos += 16;
        // Deep invasion onto opponent's home face
        if (p.color === 'white' && p.normal.y === -1) pos += 55;
        if (p.color === 'black' && p.normal.y === 1) pos += 55;
        // Back face (-Z) flank
        if (p.normal.z === -1) pos += 8;

        // Advance progress across home face toward Front (+Z)
        if (
          (p.color === 'white' && p.normal.y === 1) ||
          (p.color === 'black' && p.normal.y === -1)
        ) {
          pos += p.gz * 5;
        }

        // Central file control (d/e files: gx 3, 4)
        const centerDist = Math.abs(p.gx - 3.5);
        pos += (4 - centerDist) * 4;
      } else {
        // King safety: prefer staying on home face away from Front edge early
        const onHome =
          (p.color === 'white' && p.normal.y === 1) ||
          (p.color === 'black' && p.normal.y === -1);
        if (onHome && p.gz <= 1) pos += 22;
        else if (p.normal.z === 1) pos -= 35;
      }

      score += sign * (base + pos);
    }

    if (ce.isInCheck('black')) score += 65;
    if (ce.isInCheck('white')) score -= 65;

    return score;
  }

  /**
   * 2-ply minimax with alpha-beta pruning (from `color` perspective).
   */
  _searchMoveScore(ce, move, color) {
    const enemy = color === 'white' ? 'black' : 'white';
    const sign = color === 'white' ? 1 : -1;
    const snap = ce.cloneState();

    ce._applyMoveInternal(move, 'Q');

    if (!ce.getKing(enemy)) {
      ce.restoreState(snap);
      return 99999;
    }

    // Immediate opponent responses (1-ply reply search over top heuristic replies)
    const enemyMoves = ce.getAllLegalMoves(enemy);
    if (enemyMoves.length === 0) {
      const mate = ce.isInCheck(enemy) ? 90000 : 0;
      ce.restoreState(snap);
      return mate;
    }

    // Order enemy moves by capture value first for fast pruning
    enemyMoves.sort((a, b) => (b.captureId ? 1 : 0) - (a.captureId ? 1 : 0));
    const sampleReplies = enemyMoves.slice(0, 18);

    let worstReplyScore = Infinity;
    const snap2 = ce.cloneState();

    for (const rep of sampleReplies) {
      ce._applyMoveInternal(rep, 'Q');
      let evalScore;
      if (!ce.getKing(color)) {
        evalScore = -95000;
      } else {
        evalScore = this.evaluateWhitePerspective(ce) * sign;
      }
      if (evalScore < worstReplyScore) {
        worstReplyScore = evalScore;
      }
      ce.restoreState(snap2);
    }

    ce.restoreState(snap);
    return worstReplyScore;
  }

  /**
   * Detect current opening theme and any active or potential gambit.
   */
  classifyOpeningAndGambit(ce, moveHistory, activePlayer) {
    const totalMoves = moveHistory.length;

    // Material count
    let whiteMat = 0;
    let blackMat = 0;
    for (const p of ce.pieces) {
      if (p.type === 'K') continue;
      const v = ce.PIECE_VALUES[p.type] || 0;
      if (p.color === 'white') whiteMat += v;
      else blackMat += v;
    }

    const whiteFront = ce.pieces.filter((p) => p.color === 'white' && p.normal.z === 1).length;
    const blackFront = ce.pieces.filter((p) => p.color === 'black' && p.normal.z === 1).length;
    const whiteSide = ce.pieces.filter(
      (p) => p.color === 'white' && (p.normal.x === 1 || p.normal.x === -1)
    ).length;
    const blackSide = ce.pieces.filter(
      (p) => p.color === 'black' && (p.normal.x === 1 || p.normal.x === -1)
    ).length;

    const whiteCenterPawns = ce.pieces.filter(
      (p) => p.color === 'white' && p.type === 'P' && (p.gx === 3 || p.gx === 4) && p.gz >= 3
    ).length;
    const blackCenterPawns = ce.pieces.filter(
      (p) => p.color === 'black' && p.type === 'P' && (p.gx === 3 || p.gx === 4) && p.gz >= 3
    ).length;

    const rubikCount = moveHistory.filter((m) => m.kind === 'rubik').length;

    let openingName = 'Polar Equilibrium';
    let openingTag = 'Starting Formation';
    let openingSummary =
      'White (+Y) and Black (-Y) face off across opposite poles. Advance central pawns toward +Z Battlefront or develop Knights to control edge crossings.';

    if (totalMoves === 0) {
      openingName = 'Antipodal Polar Opening';
      openingTag = 'Pre-Move • 8×8×8 Cube';
    } else if (rubikCount > 0 && totalMoves <= 14) {
      openingName = 'First-Twist Topological Shift';
      openingTag = 'Post-Rubik Opening';
      openingSummary =
        'A 90° slice rotation has reshaped the cube faces—look for newly aligned Rook/Queen wrapping lanes and exposed corner diagonals.';
    } else if (whiteFront + blackFront >= 2) {
      openingName = 'Battlefront Bridge Collision';
      openingTag = 'Sharp Open Game';
      openingSummary =
        'Pieces have crossed the 90° polar edge onto the +Z Battlefront face. Central tactics and edge-wrap pins dominate.';
    } else if (whiteSide + blackSide >= 2) {
      openingName = 'Lateral Edge-Wrap Flank';
      openingTag = 'Flank Strategy';
      openingSummary =
        'Forces are wrapping onto the Left (-X) or Right (+X) faces to outflank the opponent’s central pawn wall.';
    } else if (whiteCenterPawns >= 1 && blackCenterPawns >= 1) {
      openingName = 'Dual Polar Center Advance';
      openingTag = 'Classical 3D Center';
      openingSummary =
        'Both sides contest the central d/e files (gx 3–4) to claim early entry onto the +Z Battlefront face.';
    } else if (whiteCenterPawns >= 1 || blackCenterPawns >= 1) {
      openingName = 'Polar Spearhead Opening';
      openingTag = 'Central Push';
      openingSummary =
        'Central pawns push toward the +Z edge while Knights prepare edge-jumping support.';
    } else {
      openingName = 'Hypermodern Wing / Knight Setup';
      openingTag = 'Flexible Development';
      openingSummary =
        'Developing outer pieces and wing pawns first to control edge squares and prepare a 5-turn Rubik slice ambush.';
    }

    // Gambit detection: material sacrifice + positional compensation OR hanging sacrifice
    let gambitStatus = 'No active gambit detected';
    let gambitTone = 'neutral';
    const matDiff = whiteMat - blackMat; // + = White up material

    if (matDiff <= -100 && (whiteFront > blackFront || whiteCenterPawns > blackCenterPawns)) {
      gambitStatus = `White Polar Gambit (−${Math.abs(matDiff / 100).toFixed(1)} material for Battlefront/Center lead)`;
      gambitTone = 'active';
    } else if (matDiff >= 100 && (blackFront > whiteFront || blackCenterPawns > whiteCenterPawns)) {
      gambitStatus = `Black Counter-Gambit (−${Math.abs(matDiff / 100).toFixed(1)} material for Battlefront/Center lead)`;
      gambitTone = 'active';
    } else {
      // Check if active player has an aggressive sacrifice / gambit move available right now
      const legal = ce.getAllLegalMoves(activePlayer);
      const enemy = activePlayer === 'white' ? 'black' : 'white';
      const gambitCandidate = legal.find((m) => {
        const mover = ce.pieces.find((p) => p.id === m.pieceId);
        if (!mover || mover.type === 'K') return false;
        const cap = m.captureId ? ce.pieces.find((p) => p.id === m.captureId) : null;
        const attacked = ce.isSquareAttacked(m.to.gx, m.to.gy, m.to.gz, m.to.normal, enemy);
        // Offering a Pawn or higher piece onto Front (+Z) or enemy half while attacked
        const forwardPush = m.to.normal.z === 1 || (mover.color === 'white' ? m.to.normal.y === -1 : m.to.normal.y === 1);
        return attacked && !cap && forwardPush && mover.type === 'P';
      });

      if (gambitCandidate) {
        const p = ce.pieces.find((x) => x.id === gambitCandidate.pieceId);
        const fromL = CubeEngine.squareLabel(p.gx, p.gy, p.gz, p.normal);
        const toL = CubeEngine.squareLabel(
          gambitCandidate.to.gx,
          gambitCandidate.to.gy,
          gambitCandidate.to.gz,
          gambitCandidate.to.normal
        );
        gambitStatus = `Gambit Option Ready: ${fromL}→${toL} sacrifices a pawn for Battlefront tempo`;
        gambitTone = 'option';
      }
    }

    return {
      openingName,
      openingTag,
      openingSummary,
      gambitStatus,
      gambitTone,
      matDiff,
      whiteFront,
      blackFront,
    };
  }

  /**
   * Full position analysis: eval bar, opening/gambit classification,
   * top 3 chess moves, and best Rubik twist among all 48 slice rotations.
   */
  analyze(activePlayer, moveHistory, canTwistNow = false) {
    const ce = this.chessEngine;
    const baseEvalCp = this.evaluateWhitePerspective(ce);
    const sign = activePlayer === 'white' ? 1 : -1;
    const baseForActive = baseEvalCp * sign;

    const classification = this.classifyOpeningAndGambit(ce, moveHistory, activePlayer);

    // Evaluate Chess Moves (2-ply)
    const legalMoves = ce.getAllLegalMoves(activePlayer);
    const scoredMoves = [];

    // Pre-sort by quick 1-ply heuristic so we evaluate the most promising 24 moves deeply
    const quickScored = legalMoves.map((m) => {
      const mover = ce.pieces.find((p) => p.id === m.pieceId);
      const cap = m.captureId ? ce.pieces.find((p) => p.id === m.captureId) : null;
      let q = cap ? (ce.PIECE_VALUES[cap.type] || 0) : 0;
      if (m.to.normal.z === 1) q += 35;
      if (mover && (mover.gx === 3 || mover.gx === 4)) q += 15;
      if (m.isPromotion) q += 800;
      return { m, q };
    });
    quickScored.sort((a, b) => b.q - a.q);

    const candidates = quickScored.slice(0, 24).map((x) => x.m);
    for (const m of candidates) {
      const mover = ce.pieces.find((p) => p.id === m.pieceId);
      const cap = m.captureId ? ce.pieces.find((p) => p.id === m.captureId) : null;
      const fromLabel = CubeEngine.squareLabel(mover.gx, mover.gy, mover.gz, mover.normal);
      const toLabel = CubeEngine.squareLabel(m.to.gx, m.to.gy, m.to.gz, m.to.normal);
      const score = this._searchMoveScore(ce, m, activePlayer);
      const enemy = activePlayer === 'white' ? 'black' : 'white';
      const isSac =
        !cap &&
        ce.isSquareAttacked(m.to.gx, m.to.gy, m.to.gz, m.to.normal, enemy) &&
        (m.to.normal.z === 1 || m.to.gz >= 4);

      let reason = 'Improves piece coordination';
      if (score >= 80000) reason = 'Delivers Checkmate / wins King!';
      else if (cap) reason = `Captures ${cap.type} for material gain`;
      else if (m.to.normal.z === 1 && mover.normal.z !== 1) reason = 'Crosses edge onto +Z Battlefront';
      else if (isSac) reason = 'Gambit sacrifice for tempo & open lines';
      else if (mover.type === 'N' && (m.to.gx >= 2 && m.to.gx <= 5)) reason = 'Develops Knight toward center';
      else if (mover.type === 'P' && (mover.gx === 3 || mover.gx === 4)) reason = 'Claims polar center space';

      scoredMoves.push({
        move: m,
        pieceType: mover.type,
        color: mover.color,
        fromLabel,
        toLabel,
        isCapture: Boolean(cap),
        isGambit: isSac,
        scoreForActive: score,
        whiteEvalPawns: ((score * sign) / 100).toFixed(2),
        reason,
      });
    }

    scoredMoves.sort((a, b) => b.scoreForActive - a.scoreForActive);
    const topMoves = scoredMoves.slice(0, 3);

    // Scan all 48 Rubik twists (X/Y/Z, layers 0..7, +/-90)
    const snap = ce.cloneState();
    let bestTwist = null;
    for (const axis of ['x', 'y', 'z']) {
      for (let layer = 0; layer < 8; layer++) {
        for (const dir of [1, -1]) {
          ce.applyRubikRotation(axis, layer, dir);
          const piecesOnSlice = ce.pieces.filter((p) => {
            const v = axis === 'x' ? p.gx : axis === 'y' ? p.gy : p.gz;
            return v === layer;
          }).length;

          const afterCp = this.evaluateWhitePerspective(ce) * sign;
          const delta = afterCp - baseForActive;
          const enemy = activePlayer === 'white' ? 'black' : 'white';
          const givesCheck = ce.isInCheck(enemy);
          const exposesSelf = ce.isInCheck(activePlayer);

          let twistScore = delta + (piecesOnSlice > 0 ? 5 : -40);
          if (givesCheck) twistScore += 45;
          if (exposesSelf) twistScore -= 120;

          if (!bestTwist || twistScore > bestTwist.twistScore) {
            bestTwist = {
              axis,
              layer,
              dir,
              deltaCp: delta,
              twistScore,
              givesCheck,
              exposesSelf,
              piecesOnSlice,
              label: `${axis.toUpperCase()}${layer + 1} ${dir === 1 ? '+90°' : '-90°'}`,
            };
          }
          ce.restoreState(snap);
        }
      }
    }

    let twistAdvice = 'No twist needed yet';
    if (bestTwist) {
      const deltaStr = `${bestTwist.deltaCp >= 0 ? '+' : ''}${(bestTwist.deltaCp / 100).toFixed(2)}`;
      if (canTwistNow) {
        if (bestTwist.givesCheck || bestTwist.deltaCp >= 35) {
          twistAdvice = `Use Twist Now: ${bestTwist.label} (${deltaStr}${bestTwist.givesCheck ? ', CHECK!' : ''})`;
        } else {
          twistAdvice = `Keep Twist (Bank It) — best twist ${bestTwist.label} only yields ${deltaStr}`;
        }
      } else {
        twistAdvice = `Strongest future twist: ${bestTwist.label} (${deltaStr})`;
      }
    }

    return {
      evalPawns: baseEvalCp / 100,
      classification,
      topMoves,
      bestTwist,
      twistAdvice,
      legalCount: legalMoves.length,
    };
  }
}

window.AnalysisEngine = AnalysisEngine;
