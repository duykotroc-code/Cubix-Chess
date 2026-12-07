/**
 * Main Game Controller for CUBIX CHESS 8x8.
 * - 1 Chess move per turn
 * - Every 5 turns grants +1 Rubik Twist (use immediately OR keep banked while playing chess)
 * - Live Opening, Gambit & 48-Slice Rubik Analysis Engine
 */
(function () {
  const sound = new SoundFX();
  const cubeEngine = new CubeEngine();
  const chessEngine = new ChessEngine();
  const analysisEngine = new AnalysisEngine(cubeEngine, chessEngine);

  const state = {
    mode: 'pvp', // 'pvp' | 'ai'
    turnNumber: 1,
    turnsSinceRubik: 0, // 0..5
    rubikBank: { white: 0, black: 0 },
    activePlayer: 'white',
    phase: 'chess', // 'chess' | 'rubik_choice' | 'gameover'
    selectedPieceId: null,
    legalMoves: [],
    selectedAxis: 'y',
    selectedLayer: 0,
    autoCam: false,
    pendingPromotion: null,
    pendingTwist: null,
    moveHistory: [],
    lastAnalysis: null,
  };

  // DOM Elements
  const canvas = document.getElementById('three-canvas');
  const turnCard = document.getElementById('turn-card');
  const turnDot = document.getElementById('turn-dot');
  const turnLabel = document.getElementById('turn-label');
  const phasePill = document.getElementById('phase-pill');
  const meterPips = Array.from(document.querySelectorAll('#meter-pips .pip'));
  const meterCount = document.getElementById('meter-count');
  const bankWhiteEl = document.getElementById('bank-white');
  const bankBlackEl = document.getElementById('bank-black');
  const centerBanner = document.getElementById('center-banner');
  const controlHint = document.getElementById('control-hint');

  const rubikPanel = document.getElementById('rubik-panel');
  const rubikLockBadge = document.getElementById('rubik-lock-badge');
  const rubikDesc = document.getElementById('rubik-desc');
  const layerHint = document.getElementById('layer-hint');
  const btnTwistCCW = document.getElementById('btn-twist-ccw');
  const btnTwistCW = document.getElementById('btn-twist-cw');
  const btnKeepTwist = document.getElementById('btn-keep-twist');

  const capturedByWhiteEl = document.getElementById('captured-by-white');
  const capturedByBlackEl = document.getElementById('captured-by-black');
  const moveLogEl = document.getElementById('move-log');
  const moveCountBadge = document.getElementById('move-count-badge');

  // Analysis DOM
  const evalOpeningMini = document.getElementById('eval-opening-mini');
  const evalScoreEl = document.getElementById('eval-score');
  const evalFillEl = document.getElementById('eval-fill');
  const analysisOpeningName = document.getElementById('analysis-opening-name');
  const analysisOpeningTag = document.getElementById('analysis-opening-tag');
  const analysisOpeningSummary = document.getElementById('analysis-opening-summary');
  const analysisGambitBanner = document.getElementById('analysis-gambit-banner');
  const metricMaterial = document.getElementById('metric-material');
  const metricFront = document.getElementById('metric-front');
  const metricLegal = document.getElementById('metric-legal');
  const metricSlice = document.getElementById('metric-slice');
  const engineLinesEl = document.getElementById('engine-lines');
  const analysisTwistAdvice = document.getElementById('analysis-twist-advice');

  const promoModal = document.getElementById('promotion-modal');
  const twistConfirmModal = document.getElementById('twist-confirm-modal');
  const twistConfirmDesc = document.getElementById('twist-confirm-desc');
  const gameoverModal = document.getElementById('gameover-modal');
  const gameoverTitle = document.getElementById('gameover-title');
  const gameoverReason = document.getElementById('gameover-reason');
  const rulesModal = document.getElementById('rules-modal');

  const scene3d = new Scene3D(canvas, cubeEngine, chessEngine, {
    onSquareClick: handleSquareClick,
    onRubikDragTwist: requestHumanRubikTwist,
  });

  function showBanner(text, kind = '', durationMs = 2600) {
    centerBanner.textContent = text;
    centerBanner.className = `center-banner ${kind}`;
    clearTimeout(showBanner._timer);
    if (durationMs > 0) {
      showBanner._timer = setTimeout(() => {
        centerBanner.classList.add('hidden');
      }, durationMs);
    }
  }

  function runAnalysis() {
    if (state.phase === 'gameover') return;
    const canTwistNow =
      state.phase === 'rubik_choice' || state.rubikBank[state.activePlayer] > 0;
    const res = analysisEngine.analyze(state.activePlayer, state.moveHistory, canTwistNow);
    state.lastAnalysis = res;

    // Update Eval Bar
    const pawns = res.evalPawns;
    const signStr = pawns > 0 ? `+${pawns.toFixed(2)}` : pawns.toFixed(2);
    evalScoreEl.textContent = signStr;
    const pct = Math.max(6, Math.min(94, 50 + pawns * 7));
    evalFillEl.style.width = `${pct}%`;
    evalOpeningMini.textContent = res.classification.openingName;

    // Opening & Gambit Card
    analysisOpeningName.textContent = res.classification.openingName;
    analysisOpeningTag.textContent = res.classification.openingTag;
    analysisOpeningSummary.textContent = res.classification.openingSummary;
    analysisGambitBanner.textContent = res.classification.gambitStatus;
    analysisGambitBanner.className = `gambit-banner ${res.classification.gambitTone}`;

    // Metrics
    const md = res.classification.matDiff;
    metricMaterial.textContent =
      md === 0 ? 'Even' : md > 0 ? `White +${(md / 100).toFixed(1)}` : `Black +${(Math.abs(md) / 100).toFixed(1)}`;
    metricFront.textContent = `${res.classification.whiteFront} vs ${res.classification.blackFront}`;
    metricLegal.textContent = String(res.legalCount);
    metricSlice.textContent = res.bestTwist ? res.bestTwist.label : '—';
    analysisTwistAdvice.textContent = res.twistAdvice;

    // Top 3 Engine Lines
    engineLinesEl.innerHTML = '';
    if (res.topMoves.length === 0) {
      engineLinesEl.innerHTML = '<div class="muted" style="font-size:11.5px;">No legal chess moves.</div>';
      return;
    }

    res.topMoves.forEach((line, idx) => {
      const btn = document.createElement('button');
      btn.className = 'engine-line-btn';
      const sym = chessEngine.UNICODE[line.color][line.pieceType];
      const badgeLabel = line.isGambit ? 'Gambit' : idx === 0 ? 'Best' : `Alt #${idx + 1}`;
      const badgeCls = line.isGambit ? 'line-badge gambit' : 'line-badge';
      btn.innerHTML = `
        <div class="line-top">
          <span>${sym} ${line.fromLabel}→${line.toLabel}${line.isCapture ? ' ×' : ''}</span>
          <span>
            <span class="${badgeCls}">${badgeLabel}</span>
            <span style="margin-left:5px;">${Number(line.whiteEvalPawns) > 0 ? '+' : ''}${line.whiteEvalPawns}</span>
          </span>
        </div>
        <div class="line-reason">${line.reason}</div>
      `;
      btn.addEventListener('click', () => {
        if (state.phase === 'chess' && !(state.mode === 'ai' && state.activePlayer === 'black')) {
          const piece = chessEngine.pieces.find((p) => p.id === line.move.pieceId);
          if (piece) {
            state.selectedPieceId = piece.id;
            state.legalMoves = [line.move];
            scene3d.updateMarkers(
              piece,
              [line.move],
              chessEngine.isInCheck(state.activePlayer) ? chessEngine.getKing(state.activePlayer) : null
            );
          }
        }
      });
      engineLinesEl.appendChild(btn);
    });
  }

  function updateHUD() {
    const playerCap = state.activePlayer === 'white' ? 'White' : 'Black';
    const banked = state.rubikBank[state.activePlayer];
    turnDot.className = `player-dot ${state.activePlayer}`;
    bankWhiteEl.textContent = String(state.rubikBank.white);
    bankBlackEl.textContent = String(state.rubikBank.black);

    const isAIThinking = state.mode === 'ai' && state.activePlayer === 'black';
    const hasTwistAvailable =
      (state.phase === 'rubik_choice' || (state.phase === 'chess' && banked > 0)) &&
      !isAIThinking &&
      !scene3d.isAnimating;

    if (state.phase === 'gameover') {
      turnLabel.textContent = 'Match Complete';
      phasePill.textContent = 'GAME OVER';
      phasePill.className = 'phase-pill chess';
    } else if (state.phase === 'rubik_choice') {
      turnLabel.textContent = `Turn ${state.turnNumber} • ${playerCap} Earned a Twist!`;
      phasePill.textContent = 'TWIST OR KEEP';
      phasePill.className = 'phase-pill rubik';
    } else {
      const aiNote = isAIThinking ? ' (AI)' : '';
      turnLabel.textContent = `Turn ${state.turnNumber} • ${playerCap}${aiNote} to Move`;
      phasePill.textContent = banked > 0 ? `CHESS / TWIST (${banked})` : 'CHESS PHASE';
      phasePill.className = banked > 0 ? 'phase-pill rubik' : 'phase-pill chess';
    }

    turnCard.classList.toggle('rubik-active', state.phase === 'rubik_choice' || banked > 0);

    // 5-segment Rubik Charge Meter
    meterPips.forEach((pip, idx) => {
      pip.classList.remove('filled', 'ready');
      if (idx < state.turnsSinceRubik) {
        pip.classList.add(state.phase === 'rubik_choice' ? 'ready' : 'filled');
      }
    });
    meterCount.textContent = `${state.turnsSinceRubik} / 5`;

    // Rubik Panel State
    rubikPanel.classList.toggle('unlocked', state.phase === 'rubik_choice' || banked > 0);
    btnTwistCCW.disabled = !hasTwistAvailable;
    btnTwistCW.disabled = !hasTwistAvailable;
    btnKeepTwist.classList.toggle('hidden', state.phase !== 'rubik_choice' || isAIThinking);

    if (state.phase === 'rubik_choice') {
      rubikLockBadge.textContent = `READY (${banked})`;
      rubikDesc.textContent =
        '5-turn milestone! Twist any 8×8 slice now (drag cube or buttons), or click Keep Twist to bank it.';
      controlHint.textContent =
        'Drag any cubie face to twist 90° • Or click Keep Twist to save for later';
      scene3d.phase = 'rubik';
      scene3d.setSlicePreview(state.selectedAxis, state.selectedLayer, true);
    } else if (banked > 0) {
      rubikLockBadge.textContent = `${banked} BANKED`;
      rubikDesc.textContent =
        'You have a banked twist! Use Twist ±90° now, OR make 1 chess move to keep it saved.';
      controlHint.textContent =
        'Click piece to make 1 chess move (keeps twist) • Or use Twist ±90°';
      scene3d.phase = 'chess';
      scene3d.setSlicePreview(state.selectedAxis, state.selectedLayer, false);
    } else {
      const rem = 5 - state.turnsSinceRubik;
      rubikLockBadge.textContent = `${rem} turn${rem === 1 ? '' : 's'} left`;
      rubikDesc.textContent =
        'Earn 1 twist every 5 turns. Use it immediately, or keep it banked while you play chess!';
      controlHint.textContent =
        'Drag background to orbit • Scroll to zoom • Click piece to move';
      scene3d.phase = state.phase;
      scene3d.setSlicePreview(state.selectedAxis, state.selectedLayer, false);
    }

    // Captured pieces
    capturedByWhiteEl.textContent = chessEngine.capturedByWhite
      .map((p) => chessEngine.UNICODE[p.color][p.type])
      .join(' ');
    capturedByBlackEl.textContent = chessEngine.capturedByBlack
      .map((p) => chessEngine.UNICODE[p.color][p.type])
      .join(' ');

    // 3D markers
    const selectedPiece = state.selectedPieceId
      ? chessEngine.pieces.find((p) => p.id === state.selectedPieceId)
      : null;
    const checkedKing = chessEngine.isInCheck(state.activePlayer)
      ? chessEngine.getKing(state.activePlayer)
      : null;
    scene3d.updateMarkers(selectedPiece, state.legalMoves, checkedKing);
  }

  function addLogEntry(text, badge = '', extraClass = '', kind = 'chess') {
    state.moveHistory.push({ text, badge, kind });
    moveCountBadge.textContent = `${state.moveHistory.length} move${state.moveHistory.length === 1 ? '' : 's'}`;
    const li = document.createElement('li');
    if (extraClass) li.className = extraClass;
    const left = document.createElement('span');
    left.textContent = text;
    const right = document.createElement('span');
    right.className = 'muted';
    right.textContent = badge;
    li.append(left, right);
    moveLogEl.prepend(li);
  }

  function checkVictoryOrCheck(nextPlayer) {
    const whiteKing = chessEngine.getKing('white');
    const blackKing = chessEngine.getKing('black');

    if (!whiteKing) {
      endGame('black', 'White King was captured on the 8×8×8 cube.');
      return true;
    }
    if (!blackKing) {
      endGame('white', 'Black King was captured on the 8×8×8 cube.');
      return true;
    }

    const inCheck = chessEngine.isInCheck(nextPlayer);
    const legal = chessEngine.getAllLegalMoves(nextPlayer);

    if (legal.length === 0) {
      if (inCheck) {
        const winner = nextPlayer === 'white' ? 'black' : 'white';
        endGame(winner, `Checkmate! ${nextPlayer === 'white' ? 'White' : 'Black'} has no escape.`);
      } else {
        endGame('draw', `Stalemate — ${nextPlayer} has no legal moves.`);
      }
      return true;
    }

    if (inCheck) {
      sound.checkAlert();
      showBanner(`CHECK on ${nextPlayer === 'white' ? 'White' : 'Black'} King!`, 'check', 2600);
    }
    return false;
  }

  function endGame(winner, reason) {
    state.phase = 'gameover';
    state.selectedPieceId = null;
    state.legalMoves = [];
    updateHUD();
    sound.victory();

    gameoverTitle.textContent =
      winner === 'draw' ? 'Draw!' : `${winner === 'white' ? 'White' : 'Black'} Wins!`;
    gameoverReason.textContent = reason;
    gameoverModal.classList.remove('hidden');
  }

  function handleSquareClick(hit) {
    if (state.phase !== 'chess' || scene3d.isAnimating || state.pendingPromotion) return;
    if (state.mode === 'ai' && state.activePlayer === 'black') return;

    if (state.selectedPieceId) {
      const chosenMove = state.legalMoves.find(
        (m) =>
          m.to.gx === hit.gx &&
          m.to.gy === hit.gy &&
          m.to.gz === hit.gz &&
          CubeEngine.sameVec(m.to.normal, hit.normal)
      );

      if (chosenMove) {
        if (chosenMove.isPromotion) {
          state.pendingPromotion = chosenMove;
          promoModal.classList.remove('hidden');
          return;
        }
        commitChessMove(chosenMove, 'Q');
        return;
      }
    }

    if (hit.piece && hit.piece.color === state.activePlayer) {
      state.selectedPieceId = hit.piece.id;
      state.legalMoves = chessEngine.getLegalMovesForPiece(hit.piece);
      updateHUD();
      return;
    }

    state.selectedPieceId = null;
    state.legalMoves = [];
    updateHUD();
  }

  function commitChessMove(move, promoChoice = 'Q') {
    const movedIds = new Set([move.pieceId]);
    if (move.castleRookId) movedIds.add(move.castleRookId);

    const info = chessEngine.executeMove(move, promoChoice);
    state.selectedPieceId = null;
    state.legalMoves = [];

    if (info.captured) sound.chessCapture();
    else sound.chessMove();

    scene3d.syncPieces(movedIds);

    const pSym = chessEngine.UNICODE[info.color][info.pieceType];
    const capTxt = info.captured ? ` ×${info.captured.type}` : '';
    const promoTxt = info.isPromotion ? `=${info.pieceType}` : '';
    const note = info.isCastle
      ? `${pSym} O-O`
      : `${pSym} ${info.fromLabel}→${info.toLabel}${capTxt}${promoTxt}`;

    state.turnsSinceRubik += 1;

    const opponent = state.activePlayer === 'white' ? 'black' : 'white';
    const enemyKingGone = !chessEngine.getKing(opponent);
    const enemyCheck = !enemyKingGone && chessEngine.isInCheck(opponent);
    addLogEntry(
      `T${state.turnNumber} ${note}`,
      info.color.toUpperCase(),
      enemyCheck ? 'check-entry' : '',
      'chess'
    );

    if (enemyKingGone) {
      endGame(info.color, `${opponent === 'white' ? 'White' : 'Black'} King was captured!`);
      return;
    }

    // Check 5-turn Rubik milestone!
    if (state.turnsSinceRubik >= 5) {
      state.rubikBank[state.activePlayer] += 1;
      state.phase = 'rubik_choice';
      updateHUD();
      runAnalysis();
      sound.rubikUnlock();
      const who = state.activePlayer === 'white' ? 'White' : 'Black';
      showBanner(`⚡ 5-Turn Twist Earned! ${who}: Use Twist Now or Keep It`, 'rubik', 3200);
      maybeRunAI();
      return;
    }

    state.turnNumber += 1;
    state.activePlayer = opponent;
    state.phase = 'chess';
    updateHUD();
    runAnalysis();

    if (state.autoCam) {
      scene3d.setCameraPreset(state.activePlayer === 'white' ? 'white' : 'black');
    }

    if (!checkVictoryOrCheck(state.activePlayer)) {
      maybeRunAI();
    }
  }

  function handleKeepTwist() {
    if (state.phase !== 'rubik_choice' || scene3d.isAnimating) return;
    const who = state.activePlayer;
    addLogEntry(
      `T${state.turnNumber} KEPT TWIST (Bank: ${state.rubikBank[who]})`,
      who.toUpperCase(),
      'bank-entry',
      'bank'
    );
    state.turnsSinceRubik = 0;
    state.turnNumber += 1;
    state.activePlayer = who === 'white' ? 'black' : 'white';
    state.phase = 'chess';
    updateHUD();
    runAnalysis();
    showBanner(`${who === 'white' ? 'White' : 'Black'} banked +1 Rubik Twist!`, '', 2000);

    if (state.autoCam) {
      scene3d.setCameraPreset(state.activePlayer === 'white' ? 'white' : 'black');
    }

    if (!checkVictoryOrCheck(state.activePlayer)) {
      maybeRunAI();
    }
  }

  function requestHumanRubikTwist(axis, layer, dir) {
    if (scene3d.isAnimating || state.pendingTwist) return;
    if (state.mode === 'ai' && state.activePlayer === 'black') return;
    const banked = state.rubikBank[state.activePlayer];
    if (state.phase !== 'rubik_choice' && !(state.phase === 'chess' && banked > 0)) return;

    state.pendingTwist = { axis, layer, dir };
    scene3d.setSlicePreview(axis, layer, true);

    const piecesOnSlice = chessEngine.pieces.filter((p) => {
      const v = axis === 'x' ? p.gx : axis === 'y' ? p.gy : p.gz;
      return v === layer;
    }).length;
    const axisName = axis === 'y' ? 'Y-Axis (Horiz)' : axis === 'x' ? 'X-Axis (L-R)' : 'Z-Axis (F-B)';
    const degTxt = dir === 1 ? '+90°' : '-90°';
    twistConfirmDesc.textContent =
      `Rotate ${axisName} • Layer ${layer + 1} by ${degTxt}? (${piecesOnSlice} chess piece${piecesOnSlice === 1 ? '' : 's'} on this slice)`;
    twistConfirmModal.classList.remove('hidden');
  }

  function handleRubikTwist(axis, layer, dir) {
    if (scene3d.isAnimating) return;
    const banked = state.rubikBank[state.activePlayer];
    if (state.phase !== 'rubik_choice' && !(state.phase === 'chess' && banked > 0)) return;

    sound.rubikTwist();
    const who = state.activePlayer;
    const degTxt = dir === 1 ? '+90°' : '-90°';

    // Spend 1 twist from bank
    state.rubikBank[who] = Math.max(0, state.rubikBank[who] - 1);
    const wasMilestone = state.phase === 'rubik_choice';

    scene3d.animateRubikTwist(axis, layer, dir, () => {
      scene3d.syncPieces();
      addLogEntry(
        `T${state.turnNumber} RUBIK ${axis.toUpperCase()}${layer + 1} ${degTxt}`,
        who.toUpperCase(),
        'rubik-entry',
        'rubik'
      );

      if (wasMilestone) {
        state.turnsSinceRubik = 0;
      }
      state.selectedPieceId = null;
      state.legalMoves = [];
      state.turnNumber += 1;
      state.activePlayer = who === 'white' ? 'black' : 'white';
      state.phase = 'chess';
      updateHUD();
      runAnalysis();

      if (state.autoCam) {
        scene3d.setCameraPreset(state.activePlayer === 'white' ? 'white' : 'black');
      }

      if (!checkVictoryOrCheck(state.activePlayer)) {
        maybeRunAI();
      }
    });

    updateHUD();
  }

  function maybeRunAI() {
    if (state.mode !== 'ai' || state.activePlayer !== 'black' || state.phase === 'gameover') {
      return;
    }

    if (state.phase === 'chess') {
      showBanner('AI (Black) is thinking…', '', 900);
      setTimeout(() => {
        if (state.mode !== 'ai' || state.activePlayer !== 'black' || state.phase !== 'chess') return;
        // If AI has a banked twist and a strong twist is available, use it!
        if (state.rubikBank.black > 0 && state.lastAnalysis?.bestTwist) {
          const bt = state.lastAnalysis.bestTwist;
          if (bt.givesCheck || bt.deltaCp >= 60) {
            handleRubikTwist(bt.axis, bt.layer, bt.dir);
            return;
          }
        }
        const move = chessEngine.chooseBestChessMove('black');
        if (!move) {
          checkVictoryOrCheck('black');
          return;
        }
        commitChessMove(move, 'Q');
      }, 520);
    } else if (state.phase === 'rubik_choice') {
      showBanner('AI (Black) evaluating Rubik twist…', 'rubik', 1000);
      setTimeout(() => {
        if (state.mode !== 'ai' || state.activePlayer !== 'black' || state.phase !== 'rubik_choice') return;
        const bt = state.lastAnalysis?.bestTwist || chessEngine.chooseBestRubikTwist('black');
        if (bt && (bt.givesCheck || bt.deltaCp >= 25)) {
          handleRubikTwist(bt.axis, bt.layer, bt.dir);
        } else {
          handleKeepTwist();
        }
      }, 620);
    }
  }

  function resetGame() {
    if (scene3d.isAnimating) return;
    cubeEngine.reset();
    chessEngine.reset();
    scene3d.rebuildCube();
    scene3d.syncPieces();

    state.turnNumber = 1;
    state.turnsSinceRubik = 0;
    state.rubikBank = { white: 0, black: 0 };
    state.activePlayer = 'white';
    state.phase = 'chess';
    state.selectedPieceId = null;
    state.legalMoves = [];
    state.pendingPromotion = null;
    state.pendingTwist = null;
    state.moveHistory = [];

    moveLogEl.innerHTML = '';
    moveCountBadge.textContent = '0 moves';
    promoModal.classList.add('hidden');
    twistConfirmModal.classList.add('hidden');
    gameoverModal.classList.add('hidden');
    centerBanner.classList.add('hidden');
    updateHUD();
    runAnalysis();
  }

  // Bind Dock Tabs
  document.querySelectorAll('.dock-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.dock-tab').forEach((t) => {
        t.classList.remove('active');
        t.setAttribute('aria-selected', 'false');
      });
      document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
      tab.classList.add('active');
      tab.setAttribute('aria-selected', 'true');
      document.getElementById(`pane-${tab.dataset.tab}`).classList.add('active');
    });
  });

  // Camera Presets
  document.querySelectorAll('.cam-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.cam-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      scene3d.setCameraPreset(btn.dataset.cam);
    });
  });

  // Mode Switch
  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.mode-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.mode = btn.dataset.mode;
      resetGame();
    });
  });

  document.getElementById('btn-auto-cam').addEventListener('click', (e) => {
    state.autoCam = !state.autoCam;
    e.currentTarget.classList.toggle('active', state.autoCam);
  });

  document.getElementById('btn-sound').addEventListener('click', (e) => {
    sound.enabled = !sound.enabled;
    e.currentTarget.textContent = sound.enabled ? 'Sound On' : 'Sound Muted';
  });

  document.getElementById('btn-new-game').addEventListener('click', resetGame);
  document.getElementById('btn-play-again').addEventListener('click', resetGame);
  document.getElementById('btn-inspect-board').addEventListener('click', () => {
    gameoverModal.classList.add('hidden');
  });

  document.getElementById('btn-rules').addEventListener('click', () => {
    rulesModal.classList.remove('hidden');
  });
  document.getElementById('btn-close-rules').addEventListener('click', () => {
    rulesModal.classList.add('hidden');
  });

  document.getElementById('btn-refresh-analysis').addEventListener('click', runAnalysis);
  document.getElementById('btn-preview-best-twist').addEventListener('click', () => {
    const bt = state.lastAnalysis?.bestTwist;
    if (!bt) return;
    state.selectedAxis = bt.axis;
    state.selectedLayer = bt.layer;
    document.querySelectorAll('.axis-btn').forEach((b) => b.classList.toggle('active', b.dataset.axis === bt.axis));
    document.querySelectorAll('.layer-btn').forEach((b) => b.classList.toggle('active', Number(b.dataset.layer) === bt.layer));
    layerHint.textContent = `Layer ${bt.layer + 1}`;
    scene3d.setSlicePreview(bt.axis, bt.layer, true);
  });

  // Axis & Layer controls
  document.querySelectorAll('.axis-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.axis-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.selectedAxis = btn.dataset.axis;
      if (state.phase === 'rubik_choice' || state.rubikBank[state.activePlayer] > 0) {
        scene3d.setSlicePreview(state.selectedAxis, state.selectedLayer, true);
      }
    });
  });

  document.querySelectorAll('.layer-btn').forEach((btn) => {
    const layerIdx = Number(btn.dataset.layer);
    btn.addEventListener('mouseenter', () => {
      if (!scene3d.isAnimating) {
        scene3d.setSlicePreview(state.selectedAxis, layerIdx, true);
      }
    });
    btn.addEventListener('mouseleave', () => {
      scene3d.setSlicePreview(state.selectedAxis, state.selectedLayer, state.phase === 'rubik_choice');
    });
    btn.addEventListener('click', () => {
      document.querySelectorAll('.layer-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.selectedLayer = layerIdx;
      layerHint.textContent = `Layer ${layerIdx + 1}`;
      if (state.phase === 'rubik_choice' || state.rubikBank[state.activePlayer] > 0) {
        scene3d.setSlicePreview(state.selectedAxis, state.selectedLayer, true);
      }
    });
  });

  btnTwistCCW.addEventListener('click', () => {
    requestHumanRubikTwist(state.selectedAxis, state.selectedLayer, -1);
  });

  btnTwistCW.addEventListener('click', () => {
    requestHumanRubikTwist(state.selectedAxis, state.selectedLayer, 1);
  });

  document.getElementById('btn-confirm-twist-yes').addEventListener('click', () => {
    if (!state.pendingTwist) return;
    const { axis, layer, dir } = state.pendingTwist;
    state.pendingTwist = null;
    twistConfirmModal.classList.add('hidden');
    handleRubikTwist(axis, layer, dir);
  });

  document.getElementById('btn-confirm-twist-no').addEventListener('click', () => {
    state.pendingTwist = null;
    twistConfirmModal.classList.add('hidden');
    updateHUD();
  });

  btnKeepTwist.addEventListener('click', handleKeepTwist);

  document.querySelectorAll('.promo-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!state.pendingPromotion) return;
      const move = state.pendingPromotion;
      state.pendingPromotion = null;
      promoModal.classList.add('hidden');
      commitChessMove(move, btn.dataset.piece);
    });
  });

  // Initial HUD & Analysis render
  updateHUD();
  runAnalysis();
})();
