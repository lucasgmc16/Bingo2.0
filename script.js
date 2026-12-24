/* =========================================================
   Bingo de Natal — Lógica, Animações, Sons e Persistência
   Faixas: B (1-18), I (19-36), N (37-54), G (55-72), O (73-90)
   ========================================================= */

(() => {
  "use strict";

  const STORAGE_KEY = "bingo_natal_estado_v1";

  const COLUMNS = [
    { letter: "B", start: 1, end: 18 },
    { letter: "I", start: 19, end: 36 },
    { letter: "N", start: 37, end: 54 },
    { letter: "G", start: 55, end: 72 },
    { letter: "O", start: 73, end: 90 },
  ];

  // Gera todas as 90 bolas no formato { code: "B1", letter: "B", number: 1 }
  function buildAllBalls() {
    const balls = [];
    for (const col of COLUMNS) {
      for (let num = col.start; num <= col.end; num += 1) {
        balls.push({
          code: `${col.letter}${num}`,
          letter: col.letter,
          number: num,
        });
      }
    }
    return balls;
  }

  const ALL_BALLS = buildAllBalls();
  const BALL_BY_CODE = new Map(ALL_BALLS.map((b) => [b.code, b]));

  // Estado da aplicação
  const state = {
    drawnCodes: [],
    isDrawing: false,
    soundEnabled: true,
    rollTimer: null,
  };

  // Referências do DOM
  const els = {
    lights: document.getElementById("christmas-lights"),
    snowCanvas: document.getElementById("snow-canvas"),
    confettiCanvas: document.getElementById("confetti-canvas"),
    progressText: document.getElementById("progress-text"),
    remainingBadge: document.getElementById("remaining-badge"),
    ball: document.getElementById("bingo-ball"),
    ballLetter: document.getElementById("ball-letter"),
    ballNumber: document.getElementById("ball-number"),
    ballHint: document.getElementById("ball-hint"),
    burstRing: document.getElementById("burst-ring"),
    burstRing2: document.getElementById("burst-ring-2"),
    drawnCode: document.getElementById("drawn-code"),
    btnDraw: document.getElementById("btn-draw"),
    btnDrawText: document.getElementById("btn-draw-text"),
    btnReset: document.getElementById("btn-reset"),
    btnSound: document.getElementById("btn-sound"),
    soundIcon: document.getElementById("sound-icon"),
    btnFullscreen: document.getElementById("btn-fullscreen"),
    fsIcon: document.getElementById("fs-icon"),
    historyList: document.getElementById("history-list"),
    historyEmpty: document.getElementById("history-empty"),
    board: document.getElementById("bingo-board"),
    resetModal: document.getElementById("reset-modal"),
    btnCancelReset: document.getElementById("btn-cancel-reset"),
    btnConfirmReset: document.getElementById("btn-confirm-reset"),
    completeModal: document.getElementById("complete-modal"),
    btnCloseComplete: document.getElementById("btn-close-complete"),
    btnNewGame: document.getElementById("btn-new-game"),
  };

  const cellMap = new Map();

  // =========================================================
  // Sintetizador Web Audio (efeitos natalinos sem arquivos externos)
  // =========================================================
  let audioCtx = null;

  function ensureAudio() {
    if (!state.soundEnabled) return null;
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, duration, type = "sine", volume = 0.08, delay = 0) {
    const ctx = ensureAudio();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playRollTick(step) {
    const base = 360 + (step % 6) * 55;
    playTone(base, 0.055, "triangle", 0.045);
  }

  function playRevealChime() {
    // Acorde de sinos natalinos (C6 - E6 - G6)
    playTone(1046.5, 0.42, "sine", 0.09, 0);
    playTone(1318.5, 0.46, "sine", 0.08, 0.07);
    playTone(1568.0, 0.65, "triangle", 0.075, 0.14);
  }

  function playVictoryFanfare() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5, 1318.5];
    const times = [0, 0.12, 0.24, 0.38, 0.56, 0.68, 0.84];
    notes.forEach((n, idx) => {
      playTone(n, idx === notes.length - 1 ? 0.9 : 0.22, "triangle", 0.09, times[idx]);
    });
  }

  function playResetSound() {
    playTone(587.33, 0.16, "sine", 0.06, 0);
    playTone(440.0, 0.22, "sine", 0.06, 0.09);
    playTone(329.63, 0.3, "triangle", 0.05, 0.18);
  }

  // =========================================================
  // Persistência local
  // =========================================================
  function saveState() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          drawnCodes: state.drawnCodes,
          soundEnabled: state.soundEnabled,
        })
      );
    } catch {
      // Ignora erro caso localStorage não esteja disponível
    }
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.drawnCodes)) {
        const seen = new Set();
        state.drawnCodes = parsed.drawnCodes.filter((code) => {
          if (typeof code !== "string" || !BALL_BY_CODE.has(code) || seen.has(code)) {
            return false;
          }
          seen.add(code);
          return true;
        });
      }
      if (typeof parsed.soundEnabled === "boolean") {
        state.soundEnabled = parsed.soundEnabled;
      }
    } catch {
      // Ignora estado corrompido
    }
  }

  // =========================================================
  // Construção do pisca-pisca e da grade B-I-N-G-O
  // =========================================================
  function buildChristmasLights() {
    const colors = ["bulb-red", "bulb-gold", "bulb-green", "bulb-white"];
    const count = Math.max(14, Math.min(36, Math.floor(window.innerWidth / 46)));
    els.lights.innerHTML = "";
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i += 1) {
      const bulb = document.createElement("span");
      bulb.className = `bulb ${colors[i % colors.length]}`;
      bulb.style.animationDelay = `${(i * 0.23).toFixed(2)}s`;
      bulb.style.animationDuration = `${(1.5 + (i % 4) * 0.35).toFixed(2)}s`;
      frag.appendChild(bulb);
    }
    els.lights.appendChild(frag);
  }

  function buildBoard() {
    els.board.innerHTML = "";
    cellMap.clear();
    const frag = document.createDocumentFragment();

    for (const col of COLUMNS) {
      const row = document.createElement("div");
      row.className = "board-row";
      row.setAttribute("role", "row");

      const badge = document.createElement("div");
      badge.className = "row-letter-badge";
      badge.dataset.letter = col.letter;
      badge.innerHTML = `
        <span class="row-letter-char">${col.letter}</span>
        <span class="row-letter-range">${col.start}–${col.end}</span>
      `;

      const cellsWrap = document.createElement("div");
      cellsWrap.className = "row-cells";

      for (let num = col.start; num <= col.end; num += 1) {
        const code = `${col.letter}${num}`;
        const cell = document.createElement("div");
        cell.className = "board-cell";
        cell.dataset.code = code;
        cell.dataset.letter = col.letter;
        cell.setAttribute("role", "cell");
        cell.setAttribute("aria-label", `Número ${code}`);
        cell.title = code;
        cell.innerHTML = `
          <span class="cell-prefix">${col.letter}</span>
          <span class="cell-num">${num}</span>
        `;
        cellMap.set(code, cell);
        cellsWrap.appendChild(cell);
      }

      row.appendChild(badge);
      row.appendChild(cellsWrap);
      frag.appendChild(row);
    }

    els.board.appendChild(frag);
  }

  // =========================================================
  // Renderização sincronizada da interface
  // =========================================================
  function updateCounters() {
    const drawn = state.drawnCodes.length;
    const total = ALL_BALLS.length;
    const remaining = total - drawn;

    els.progressText.textContent = `${drawn} / ${total} sorteados`;
    els.remainingBadge.textContent = `${remaining} ${remaining === 1 ? "restante" : "restantes"}`;

    if (remaining === 0) {
      els.btnDraw.disabled = true;
      els.btnDrawText.textContent = "Todos sorteados!";
    } else if (!state.isDrawing) {
      els.btnDraw.disabled = false;
      els.btnDrawText.textContent = "Sortear Número";
    }
  }

  function updateSoundButton() {
    els.btnSound.setAttribute("aria-pressed", String(state.soundEnabled));
    els.btnSound.classList.toggle("muted", !state.soundEnabled);
    els.soundIcon.textContent = state.soundEnabled ? "🔔" : "🔕";
  }

  function renderBallIdle() {
    els.ball.className = "bingo-ball idle";
    els.ball.dataset.letter = "none";
    els.ballLetter.textContent = "🎁";
    els.ballNumber.textContent = "BINGO";
    els.ballHint.textContent = "Pronto!";
    els.drawnCode.textContent = "Aguardando...";
  }

  function renderBallValue(ball, hintText = "") {
    els.ball.dataset.letter = ball.letter;
    els.ballLetter.textContent = ball.letter;
    els.ballNumber.textContent = String(ball.number);
    els.ballHint.textContent = hintText || ball.code;
  }

  function syncBoardMarks(justDrawnCode = null) {
    const lastCode = state.drawnCodes[state.drawnCodes.length - 1] || null;
    const drawnSet = new Set(state.drawnCodes);

    cellMap.forEach((cell, code) => {
      const isDrawn = drawnSet.has(code);
      const isLast = code === lastCode;

      cell.classList.toggle("drawn", isDrawn);
      cell.classList.toggle("last", isLast);

      if (code === justDrawnCode) {
        cell.classList.remove("just-drawn");
        void cell.offsetWidth;
        cell.classList.add("just-drawn");
      }
    });
  }

  function createHistoryChip(ball, isLatest, animateEnter) {
    const chip = document.createElement("span");
    chip.className = "history-chip";
    chip.dataset.code = ball.code;
    chip.dataset.letter = ball.letter;
    chip.setAttribute("role", "listitem");
    chip.textContent = ball.code;
    chip.title = `Destacar ${ball.code} na grade`;

    if (isLatest) chip.classList.add("latest");
    if (animateEnter) chip.classList.add("pop-in");

    chip.addEventListener("mouseenter", () => {
      const cell = cellMap.get(ball.code);
      if (cell) cell.classList.add("highlighted");
    });
    chip.addEventListener("mouseleave", () => {
      const cell = cellMap.get(ball.code);
      if (cell) cell.classList.remove("highlighted");
    });

    return chip;
  }

  function renderFullHistory() {
    // Limpa chips antigos preservando elemento vazio
    els.historyList.innerHTML = "";

    if (state.drawnCodes.length === 0) {
      els.historyList.appendChild(els.historyEmpty);
      els.historyEmpty.hidden = false;
      return;
    }

    const frag = document.createDocumentFragment();
    // Mais recente primeiro para facilitar visualização durante o sorteio
    for (let i = state.drawnCodes.length - 1; i >= 0; i -= 1) {
      const ball = BALL_BY_CODE.get(state.drawnCodes[i]);
      if (!ball) continue;
      const isLatest = i === state.drawnCodes.length - 1;
      frag.appendChild(createHistoryChip(ball, isLatest, false));
    }
    els.historyList.appendChild(frag);
  }

  function prependHistoryChip(ball) {
    if (els.historyEmpty.parentElement === els.historyList) {
      els.historyEmpty.remove();
    }

    const prevLatest = els.historyList.querySelector(".history-chip.latest");
    if (prevLatest) {
      prevLatest.classList.remove("latest");
    }

    const chip = createHistoryChip(ball, true, true);
    els.historyList.prepend(chip);
    els.historyList.scrollTop = 0;
  }

  // =========================================================
  // Efeitos visuais: Ripple, Burst Rings, Confete e Neve
  // =========================================================
  function spawnRipple(event, button) {
    const rect = button.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height);
    const ripple = document.createElement("span");
    ripple.className = "ripple";
    ripple.style.width = `${size}px`;
    ripple.style.height = `${size}px`;
    const x = (event.clientX || rect.left + rect.width / 2) - rect.left - size / 2;
    const y = (event.clientY || rect.top + rect.height / 2) - rect.top - size / 2;
    ripple.style.left = `${x}px`;
    ripple.style.top = `${y}px`;
    button.appendChild(ripple);
    setTimeout(() => ripple.remove(), 650);
  }

  function triggerBurstRings() {
    [els.burstRing, els.burstRing2].forEach((ring) => {
      ring.classList.remove("active");
      void ring.offsetWidth;
      ring.classList.add("active");
    });
  }

  // Sistema de confetes natalinos
  const confettiParticles = [];
  let confettiCtx = els.confettiCanvas.getContext("2d");
  let confettiRAF = null;

  function resizeCanvases() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    [els.snowCanvas, els.confettiCanvas].forEach((canvas) => {
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      const ctx = canvas.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    });
  }

  function launchConfetti(originX, originY, count = 42, power = 1) {
    const palette = ["#ef4444", "#fbbf24", "#22c55e", "#fef3c7", "#f43f5e", "#14b8a6", "#ffffff"];

    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = (3 + Math.random() * 6.5) * power;
      confettiParticles.push({
        x: originX,
        y: originY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 3.5 * power,
        size: 5 + Math.random() * 6,
        color: palette[Math.floor(Math.random() * palette.length)],
        rotation: Math.random() * 360,
        vRot: (Math.random() - 0.5) * 14,
        life: 1,
        decay: 0.012 + Math.random() * 0.012,
        shape: Math.random() > 0.35 ? "rect" : "circle",
      });
    }

    if (!confettiRAF) {
      confettiRAF = requestAnimationFrame(stepConfetti);
    }
  }

  function stepConfetti() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    confettiCtx.clearRect(0, 0, w, h);

    for (let i = confettiParticles.length - 1; i >= 0; i -= 1) {
      const p = confettiParticles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.18;
      p.vx *= 0.99;
      p.rotation += p.vRot;
      p.life -= p.decay;

      if (p.life <= 0 || p.y > h + 30) {
        confettiParticles.splice(i, 1);
        continue;
      }

      confettiCtx.save();
      confettiCtx.globalAlpha = Math.max(0, p.life);
      confettiCtx.translate(p.x, p.y);
      confettiCtx.rotate((p.rotation * Math.PI) / 180);
      confettiCtx.fillStyle = p.color;

      if (p.shape === "rect") {
        confettiCtx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.65);
      } else {
        confettiCtx.beginPath();
        confettiCtx.arc(0, 0, p.size / 2.2, 0, Math.PI * 2);
        confettiCtx.fill();
      }
      confettiCtx.restore();
    }

    if (confettiParticles.length > 0) {
      confettiRAF = requestAnimationFrame(stepConfetti);
    } else {
      confettiRAF = null;
      confettiCtx.clearRect(0, 0, w, h);
    }
  }

  // Sistema de neve suave no fundo
  const snowCtx = els.snowCanvas.getContext("2d");
  const snowflakes = [];

  function initSnow() {
    snowflakes.length = 0;
    const count = Math.min(75, Math.max(30, Math.floor(window.innerWidth / 22)));
    for (let i = 0; i < count; i += 1) {
      snowflakes.push({
        x: Math.random() * window.innerWidth,
        y: Math.random() * window.innerHeight,
        r: 1.2 + Math.random() * 2.8,
        speedY: 0.45 + Math.random() * 1.15,
        drift: (Math.random() - 0.5) * 0.55,
        wobble: Math.random() * Math.PI * 2,
        opacity: 0.28 + Math.random() * 0.52,
      });
    }
  }

  function stepSnow() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    snowCtx.clearRect(0, 0, w, h);

    for (const f of snowflakes) {
      f.wobble += 0.015;
      f.y += f.speedY;
      f.x += f.drift + Math.sin(f.wobble) * 0.35;

      if (f.y > h + 8) {
        f.y = -8;
        f.x = Math.random() * w;
      }
      if (f.x > w + 8) f.x = -8;
      if (f.x < -8) f.x = w + 8;

      snowCtx.beginPath();
      snowCtx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      snowCtx.fillStyle = `rgba(254, 252, 247, ${f.opacity})`;
      snowCtx.fill();
    }

    requestAnimationFrame(stepSnow);
  }

  // =========================================================
  // Lógica de Sorteio com Animação de Roleta
  // =========================================================
  function getRemainingBalls() {
    const drawnSet = new Set(state.drawnCodes);
    return ALL_BALLS.filter((b) => !drawnSet.has(b.code));
  }

  function drawNextNumber() {
    if (state.isDrawing) return;

    const remaining = getRemainingBalls();
    if (remaining.length === 0) {
      openCompleteModal();
      return;
    }

    state.isDrawing = true;
    els.btnDraw.disabled = true;
    els.btnDrawText.textContent = "Sorteando...";
    els.drawnCode.textContent = "Girando o globo...";
    els.ball.classList.remove("idle", "revealed", "resetting");
    els.ball.classList.add("rolling");

    // Escolha aleatória imparcial usando crypto quando disponível
    let winnerIndex;
    if (window.crypto && window.crypto.getRandomValues) {
      const buf = new Uint32Array(1);
      window.crypto.getRandomValues(buf);
      winnerIndex = buf[0] % remaining.length;
    } else {
      winnerIndex = Math.floor(Math.random() * remaining.length);
    }
    const winner = remaining[winnerIndex];

    // Delays progressivos simulando desaceleração da roleta
    const rollDelays = [55, 55, 60, 65, 70, 75, 85, 95, 110, 130, 155, 190];
    let step = 0;

    function tick() {
      if (step < rollDelays.length) {
        const previewBall = remaining[Math.floor(Math.random() * remaining.length)];
        renderBallValue(previewBall, "Sorteando...");
        playRollTick(step);
        const wait = rollDelays[step];
        step += 1;
        state.rollTimer = setTimeout(tick, wait);
      } else {
        finalizeDraw(winner);
      }
    }

    tick();
  }

  function finalizeDraw(winner) {
    state.rollTimer = null;
    state.drawnCodes.push(winner.code);
    state.isDrawing = false;

    renderBallValue(winner, `Nº ${state.drawnCodes.length} de 90`);
    els.ball.classList.remove("rolling", "idle");
    void els.ball.offsetWidth;
    els.ball.classList.add("revealed");

    els.drawnCode.textContent = winner.code;
    els.drawnCode.classList.remove("pulse-text");
    void els.drawnCode.offsetWidth;
    els.drawnCode.classList.add("pulse-text");

    triggerBurstRings();
    playRevealChime();

    // Confetes saindo do centro da bola
    const ballRect = els.ball.getBoundingClientRect();
    launchConfetti(
      ballRect.left + ballRect.width / 2,
      ballRect.top + ballRect.height / 2,
      36,
      1.0
    );

    syncBoardMarks(winner.code);
    prependHistoryChip(winner);
    updateCounters();
    saveState();

    // Celebração quando todos os 90 números forem sorteados
    if (state.drawnCodes.length === ALL_BALLS.length) {
      setTimeout(() => {
        playVictoryFanfare();
        launchConfetti(window.innerWidth * 0.25, window.innerHeight * 0.35, 65, 1.35);
        launchConfetti(window.innerWidth * 0.75, window.innerHeight * 0.35, 65, 1.35);
        openCompleteModal();
      }, 650);
    }
  }

  // =========================================================
  // Reinício & Modais
  // =========================================================
  function openResetModal() {
    if (state.isDrawing) return;
    if (state.drawnCodes.length === 0) {
      // Nada para apagar, faz só uma pequena animação divertida na bola
      els.ball.classList.remove("resetting");
      void els.ball.offsetWidth;
      els.ball.classList.add("resetting");
      playResetSound();
      setTimeout(() => {
        if (!state.isDrawing && state.drawnCodes.length === 0) {
          renderBallIdle();
        }
      }, 450);
      return;
    }
    els.resetModal.hidden = false;
    els.btnConfirmReset.focus();
  }

  function closeResetModal() {
    els.resetModal.hidden = true;
  }

  function openCompleteModal() {
    els.completeModal.hidden = false;
    els.btnNewGame.focus();
  }

  function closeCompleteModal() {
    els.completeModal.hidden = true;
  }

  function resetGame() {
    if (state.rollTimer) {
      clearTimeout(state.rollTimer);
      state.rollTimer = null;
    }
    state.isDrawing = false;
    state.drawnCodes = [];
    saveState();

    closeResetModal();
    closeCompleteModal();
    playResetSound();

    els.ball.classList.remove("idle", "rolling", "revealed");
    void els.ball.offsetWidth;
    els.ball.classList.add("resetting");

    syncBoardMarks(null);
    renderFullHistory();
    updateCounters();

    setTimeout(() => {
      if (!state.isDrawing && state.drawnCodes.length === 0) {
        renderBallIdle();
      }
    }, 440);
  }

  // =========================================================
  // Eventos e Inicialização
  // =========================================================
  function attachButtonRipples() {
    document.querySelectorAll(".btn").forEach((button) => {
      button.addEventListener("click", (e) => {
        if (!button.disabled) spawnRipple(e, button);
      });
    });
  }

  function bindEvents() {
    els.btnDraw.addEventListener("click", drawNextNumber);
    els.btnReset.addEventListener("click", openResetModal);

    els.btnCancelReset.addEventListener("click", closeResetModal);
    els.btnConfirmReset.addEventListener("click", resetGame);
    els.resetModal.addEventListener("click", (e) => {
      if (e.target === els.resetModal) closeResetModal();
    });

    els.btnCloseComplete.addEventListener("click", closeCompleteModal);
    els.btnNewGame.addEventListener("click", resetGame);
    els.completeModal.addEventListener("click", (e) => {
      if (e.target === els.completeModal) closeCompleteModal();
    });

    els.btnSound.addEventListener("click", () => {
      state.soundEnabled = !state.soundEnabled;
      updateSoundButton();
      saveState();
      if (state.soundEnabled) playTone(880, 0.16, "sine", 0.06);
    });

    els.btnFullscreen.addEventListener("click", () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    });

    document.addEventListener("fullscreenchange", () => {
      els.fsIcon.textContent = document.fullscreenElement ? "🗗" : "⛶";
    });

    // Atalhos de teclado práticos para projeção na TV
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeResetModal();
        closeCompleteModal();
        return;
      }

      if (!els.resetModal.hidden || !els.completeModal.hidden) return;

      const tag = document.activeElement?.tagName;
      if (e.code === "Space" && tag !== "BUTTON" && tag !== "INPUT") {
        e.preventDefault();
        drawNextNumber();
      }
    });

    window.addEventListener("resize", () => {
      resizeCanvases();
      buildChristmasLights();
    });
  }

  function init() {
    loadState();
    resizeCanvases();
    buildChristmasLights();
    buildBoard();
    updateSoundButton();
    syncBoardMarks(null);
    renderFullHistory();
    updateCounters();

    if (state.drawnCodes.length > 0) {
      const lastBall = BALL_BY_CODE.get(state.drawnCodes[state.drawnCodes.length - 1]);
      if (lastBall) {
        els.ball.classList.remove("idle");
        renderBallValue(lastBall, `Nº ${state.drawnCodes.length} de 90`);
        els.drawnCode.textContent = lastBall.code;
      }
    } else {
      renderBallIdle();
    }

    attachButtonRipples();
    bindEvents();

    const prefersReduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!prefersReduced) {
      initSnow();
      requestAnimationFrame(stepSnow);
    }
  }

  init();
})();
