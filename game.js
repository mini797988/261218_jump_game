(() => {
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  // ==========================================
  // 게임 설정 변수 (쉽게 수정 가능)
  // ==========================================
  const CONFIG = {
    // 물리 및 비행 설정 (프레임 독립 단위: px/s, px/s²)
    gravity: 1050,
    thrust: -2250,
    turnaroundMultiplier: 1.35, // 하강 중 상승 전환 시 둔하지 않도록 보정
    damping: 0.96, // 60fps 기준 부드러운 감속 계수
    maxRiseSpeed: -360,
    maxFallSpeed: 420,

    // 캐릭터 설정
    corgiXRatio: 0.25, // 화면 왼쪽 약 25% 위치
    corgiScale: 1,

    // 장애물(파이프) 기본 설정
    pipeWidth: 74,
    pipeCapHeight: 26,
    pipeCapOverhang: 7,
    pipeMinMargin: 80,

    // 시간 기반 난이도 설정
    introGraceMs: 10000, // 초반 10초 초보자 적응 구간
    speedStepIntervalMs: 20000, // 20초마다 속도 증가
    basePipeSpeed: 2.4, // 시작 시 느린 속도
    speedStepAmount: 0.45,
    maxPipeSpeed: 5.1, // 최대 속도 제한
    basePipeGap: 235, // 초반 충분한 공간
    minPipeGap: 145,
    baseSpawnIntervalMs: 2250,
    minSpawnIntervalMs: 1250,

    // 코인 설정
    coinRadius: 12,

    // 배경 및 구름 설정
    skyColor: "#AEE2FF",
    cloudCount: 6,
    cloudSpeedMin: 0.35,
    cloudSpeedMax: 0.75,
  };

  const BEST_SCORE_KEY = "skyPetBestScore";
  const GAME_STATE = {
    READY: "READY",
    PLAYING: "PLAYING",
    GAMEOVER: "GAMEOVER",
  };

  const startScreen = document.getElementById("startScreen");
  const gameOverScreen = document.getElementById("gameOverScreen");
  const startBestScoreEl = document.getElementById("startBestScore");
  const finalScoreEl = document.getElementById("finalScore");
  const finalBestScoreEl = document.getElementById("finalBestScore");
  const startButton = document.getElementById("startButton");
  const restartButton = document.getElementById("restartButton");
  const homeButton = document.getElementById("homeButton");

  let viewWidth = window.innerWidth;
  let viewHeight = window.innerHeight;
  let gameState = GAME_STATE.READY;
  let score = 0;
  let bestScore = loadBestScore();
  let readyBobTime = 0;
  let isThrusting = false;

  const corgi = {
    x: viewWidth * CONFIG.corgiXRatio,
    y: viewHeight * 0.45,
    vy: 0,
    radius: 26,
    jetpackFlameTimer: 0,
  };

  const pipes = [];
  const coins = [];
  const clouds = [];

  let lastTime = 0;
  let pipeSpawnTimer = 0;
  let elapsedTimeMs = 0;
  let animTime = 0;
  let rafId = null;

  const corgiBox = {
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
  };

  // ==========================================
  // 캔버스 크기 및 초기화
  // ==========================================
  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    viewWidth = window.innerWidth;
    viewHeight = window.innerHeight;

    canvas.width = Math.floor(viewWidth * dpr);
    canvas.height = Math.floor(viewHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    corgi.x = viewWidth * CONFIG.corgiXRatio;
    corgi.y = Math.min(Math.max(corgi.y, corgi.radius), viewHeight - corgi.radius);

    if (gameState === GAME_STATE.GAMEOVER) {
      render();
    }
  }

  function createCloud(startX) {
    const scale = 0.75 + Math.random() * 0.65;
    return {
      x: startX,
      y: 50 + Math.random() * Math.max(120, viewHeight * 0.55),
      scale,
      speed:
        CONFIG.cloudSpeedMin +
        Math.random() * (CONFIG.cloudSpeedMax - CONFIG.cloudSpeedMin),
    };
  }

  function initClouds() {
    clouds.length = 0;
    for (let i = 0; i < CONFIG.cloudCount; i++) {
      const startX = (viewWidth / CONFIG.cloudCount) * i + Math.random() * 80;
      clouds.push(createCloud(startX));
    }
  }

  function loadBestScore() {
    try {
      const saved = parseInt(localStorage.getItem(BEST_SCORE_KEY), 10);
      return Number.isFinite(saved) && saved > 0 ? saved : 0;
    } catch {
      return 0;
    }
  }

  function saveBestScore(value) {
    try {
      localStorage.setItem(BEST_SCORE_KEY, String(value));
    } catch {
      // localStorage 사용 불가 환경 무시
    }
  }

  // ==========================================
  // 화면 상태 및 게임 초기화 관리
  // ==========================================
  function setGameState(nextState) {
    gameState = nextState;

    if (startScreen) {
      startScreen.classList.toggle("hidden", gameState !== GAME_STATE.READY);
    }
    if (gameOverScreen) {
      gameOverScreen.classList.toggle("hidden", gameState !== GAME_STATE.GAMEOVER);
    }

    if (gameState === GAME_STATE.READY && startBestScoreEl) {
      startBestScoreEl.textContent = String(bestScore);
    }
    if (gameState === GAME_STATE.GAMEOVER) {
      if (finalScoreEl) finalScoreEl.textContent = String(score);
      if (finalBestScoreEl) finalBestScoreEl.textContent = String(bestScore);
    }
  }

  function resetGameState() {
    corgi.x = viewWidth * CONFIG.corgiXRatio;
    corgi.y = viewHeight * 0.45;
    corgi.vy = 0;
    corgi.jetpackFlameTimer = 0;
    isThrusting = false;

    pipes.length = 0;
    coins.length = 0;
    pipeSpawnTimer = 0;
    elapsedTimeMs = 0;
    score = 0;
    lastTime = 0;
  }

  function startLoop() {
    if (rafId === null) {
      rafId = requestAnimationFrame(gameLoop);
    }
  }

  function stopLoop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function startGame() {
    if (gameState === GAME_STATE.PLAYING) return;
    if (startButton) startButton.blur();
    if (restartButton) restartButton.blur();
    resetGameState();
    spawnPipe();
    setGameState(GAME_STATE.PLAYING);
    startLoop();
  }

  function goToHome() {
    if (gameState === GAME_STATE.READY) return;
    if (homeButton) homeButton.blur();
    resetGameState();
    setGameState(GAME_STATE.READY);
    startLoop();
  }

  // ==========================================
  // 비행 입력 처리 (누르면 상승, 놓으면 하강)
  // ==========================================
  function startThrust() {
    if (gameState !== GAME_STATE.PLAYING) return;
    isThrusting = true;
    corgi.jetpackFlameTimer = 14;
  }

  function stopThrust() {
    isThrusting = false;
  }

  window.addEventListener("keydown", (e) => {
    if (e.code === "Space") {
      e.preventDefault();
      if (!e.repeat) {
        startThrust();
      }
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.code === "Space") {
      stopThrust();
    }
  });

  canvas.addEventListener("mousedown", (e) => {
    if (e.button === 0) {
      startThrust();
    }
  });

  window.addEventListener("mouseup", (e) => {
    if (e.button === 0) {
      stopThrust();
    }
  });

  canvas.addEventListener(
    "touchstart",
    (e) => {
      e.preventDefault();
      startThrust();
    },
    { passive: false }
  );

  canvas.addEventListener("touchend", stopThrust);
  canvas.addEventListener("touchcancel", stopThrust);
  window.addEventListener("blur", stopThrust);

  // ==========================================
  // 장애물 생성 및 업데이트
  // ==========================================
  function getCurrentDifficulty() {
    const speedTier = Math.floor(elapsedTimeMs / CONFIG.speedStepIntervalMs);
    const pipeSpeed = Math.min(
      CONFIG.maxPipeSpeed,
      CONFIG.basePipeSpeed + speedTier * CONFIG.speedStepAmount
    );

    const isIntro = elapsedTimeMs < CONFIG.introGraceMs;
    const afterIntroSec = isIntro
      ? 0
      : (elapsedTimeMs - CONFIG.introGraceMs) / 1000;

    const pipeGap = Math.max(
      CONFIG.minPipeGap,
      CONFIG.basePipeGap - afterIntroSec * 1.1
    );
    const pipeSpawnIntervalMs = Math.max(
      CONFIG.minSpawnIntervalMs,
      CONFIG.baseSpawnIntervalMs - afterIntroSec * 12.5
    );

    const level = speedTier + 1;
    let label = `LV.${level}`;
    if (isIntro) {
      label = "LV.1 INTRO";
    } else if (pipeSpeed >= CONFIG.maxPipeSpeed) {
      label = `LV.${level} MAX`;
    }

    return {
      level,
      label,
      isIntro,
      elapsedSec: elapsedTimeMs / 1000,
      pipeSpeed,
      pipeGap,
      pipeSpawnIntervalMs,
    };
  }

  function pickPipePattern(difficulty) {
    if (difficulty.isIntro) return "STATIC";
    const r = Math.random();
    if (difficulty.elapsedSec < 30) {
      return r < 0.55 ? "STATIC" : "WAVE";
    }
    if (r < 0.35) return "STATIC";
    if (r < 0.7) return "WAVE";
    return "BOUNCE";
  }

  function spawnCoinForPipe(pipe, difficulty) {
    const gapCenter = pipe.gapTop + pipe.gapHeight / 2;
    const safeOffset = Math.max(12, pipe.gapHeight / 2 - CONFIG.coinRadius - 18);
    let coinX = pipe.x + pipe.width / 2;
    let coinY = gapCenter;

    if (difficulty.elapsedSec >= 40) {
      // 후반: 갭 상/하단 가장자리 또는 파이프 사이 비행 경로에 배치
      const mode = Math.random();
      if (mode < 0.5) {
        const dir = Math.random() < 0.5 ? -1 : 1;
        coinY = gapCenter + dir * safeOffset * 0.85;
      } else {
        coinX = pipe.x + pipe.width + 95;
        coinY = Math.max(
          CONFIG.pipeMinMargin + 20,
          Math.min(
            viewHeight - CONFIG.pipeMinMargin - 20,
            gapCenter + (Math.random() < 0.5 ? -75 : 75)
          )
        );
      }
    } else if (difficulty.elapsedSec >= 20) {
      // 중반: 갭 중심에서 약간 위/아래로 오프셋
      const dir = Math.random() < 0.5 ? -1 : 1;
      coinY = gapCenter + dir * safeOffset * 0.55;
    }

    coins.push({
      x: coinX,
      y: coinY,
      radius: CONFIG.coinRadius,
      collected: false,
      phase: Math.random() * Math.PI * 2,
    });
  }

  function spawnPipe() {
    const difficulty = getCurrentDifficulty();
    const effectiveGap = Math.min(difficulty.pipeGap, Math.max(135, viewHeight * 0.38));
    const minTop = CONFIG.pipeMinMargin;
    const maxTop = Math.max(minTop + 20, viewHeight - CONFIG.pipeMinMargin - effectiveGap);
    const gapTop = minTop + Math.random() * (maxTop - minTop);
    const pattern = pickPipePattern(difficulty);

    const pipe = {
      x: viewWidth + CONFIG.pipeCapOverhang,
      width: CONFIG.pipeWidth,
      gapTop,
      gapHeight: effectiveGap,
      gapBottom: gapTop + effectiveGap,
      baseGapTop: gapTop,
      pattern,
      phase: Math.random() * Math.PI * 2,
      vy: (Math.random() < 0.5 ? -1 : 1) * (1.1 + Math.min(1.0, difficulty.level * 0.15)),
      passed: false,
    };

    pipes.push(pipe);
    spawnCoinForPipe(pipe, difficulty);
  }

  function getCorgiHitbox() {
    const s = CONFIG.corgiScale;
    corgiBox.left = corgi.x - 26 * s;
    corgiBox.right = corgi.x + 31 * s;
    corgiBox.top = corgi.y - 24 * s;
    corgiBox.bottom = corgi.y + 22 * s;
    return corgiBox;
  }

  function overlapRect(box, left, right, top, bottom) {
    return (
      box.left < right &&
      box.right > left &&
      box.top < bottom &&
      box.bottom > top
    );
  }

  function checkCollision(box) {
    // 위쪽 / 아래쪽 파이프 장애물 충돌 (본체 + 캡 실제 크기 기준)
    const overhang = CONFIG.pipeCapOverhang;
    for (let i = 0; i < pipes.length; i++) {
      const pipe = pipes[i];
      const pipeRight = pipe.x + pipe.width;
      const capLeft = pipe.x - overhang;
      const capRight = pipeRight + overhang;

      const topCapH = Math.min(CONFIG.pipeCapHeight, pipe.gapTop);
      const topCapTop = pipe.gapTop - topCapH;

      const bottomHeight = viewHeight - pipe.gapBottom;
      const bottomCapH = Math.min(CONFIG.pipeCapHeight, bottomHeight);
      const bottomCapBottom = pipe.gapBottom + bottomCapH;

      if (
        overlapRect(box, pipe.x, pipeRight, 0, topCapTop) ||
        overlapRect(box, capLeft, capRight, topCapTop, pipe.gapTop) ||
        overlapRect(box, capLeft, capRight, pipe.gapBottom, bottomCapBottom) ||
        overlapRect(box, pipe.x, pipeRight, bottomCapBottom, viewHeight)
      ) {
        return true;
      }
    }

    return false;
  }

  function triggerGameOver() {
    isThrusting = false;
    corgi.vy = 0;
    corgi.jetpackFlameTimer = 0;
    setGameState(GAME_STATE.GAMEOVER);
  }

  function updateClouds(frameScale) {
    for (const cloud of clouds) {
      cloud.x -= cloud.speed * frameScale;
      if (cloud.x < -140 * cloud.scale) {
        cloud.x = viewWidth + 120 * cloud.scale;
        cloud.y = 50 + Math.random() * Math.max(120, viewHeight * 0.55);
      }
    }
  }

  function update(dtMs) {
    const dtSec = dtMs / 1000;
    const frameScale = dtMs / (1000 / 60);

    if (gameState === GAME_STATE.READY) {
      readyBobTime += dtMs * 0.004;
      corgi.y = viewHeight * 0.45 + Math.sin(readyBobTime) * 8;
      updateClouds(frameScale);
      return;
    }

    if (gameState !== GAME_STATE.PLAYING) return;

    // 1. 프레임 독립 비행 물리 (부드러운 가속/감속 및 최대 속도 제한)
    let accel = CONFIG.gravity;
    if (isThrusting) {
      const effectiveThrust =
        corgi.vy > 0 ? CONFIG.thrust * CONFIG.turnaroundMultiplier : CONFIG.thrust;
      accel += effectiveThrust;
      corgi.jetpackFlameTimer = 14;
    } else if (corgi.jetpackFlameTimer > 0) {
      corgi.jetpackFlameTimer = Math.max(0, corgi.jetpackFlameTimer - frameScale);
    }

    corgi.vy += accel * dtSec;
    corgi.vy *= Math.pow(CONFIG.damping, dtSec * 60);
    corgi.vy = Math.max(CONFIG.maxRiseSpeed, Math.min(CONFIG.maxFallSpeed, corgi.vy));
    corgi.y += corgi.vy * dtSec;

    // 캐릭터가 화면 위쪽/아래쪽으로 이탈하지 않도록 제한
    const s = CONFIG.corgiScale;
    const minY = 24 * s + 4;
    const maxY = viewHeight - 22 * s - 4;
    if (corgi.y < minY) {
      corgi.y = minY;
      if (corgi.vy < 0) corgi.vy = 0;
    } else if (corgi.y > maxY) {
      corgi.y = maxY;
      if (corgi.vy > 0) corgi.vy = 0;
    }

    // 2. 구름 이동
    updateClouds(frameScale);

    // 3. 경과 시간 및 난이도 업데이트
    elapsedTimeMs += dtMs;
    const difficulty = getCurrentDifficulty();

    pipeSpawnTimer += dtMs;
    if (pipeSpawnTimer >= difficulty.pipeSpawnIntervalMs) {
      pipeSpawnTimer -= difficulty.pipeSpawnIntervalMs;
      spawnPipe();
    }

    const corgiBox = getCorgiHitbox();
    const minGapTop = CONFIG.pipeMinMargin;

    for (let i = pipes.length - 1; i >= 0; i--) {
      const pipe = pipes[i];
      pipe.x -= difficulty.pipeSpeed * frameScale;

      // 장애물 이동 패턴 적용 (WAVE / BOUNCE)
      const maxGapTop = Math.max(minGapTop, viewHeight - CONFIG.pipeMinMargin - pipe.gapHeight);
      if (pipe.pattern === "WAVE") {
        pipe.phase += 0.035 * frameScale;
        pipe.gapTop = Math.max(
          minGapTop,
          Math.min(maxGapTop, pipe.baseGapTop + Math.sin(pipe.phase) * 42)
        );
        pipe.gapBottom = pipe.gapTop + pipe.gapHeight;
      } else if (pipe.pattern === "BOUNCE") {
        pipe.gapTop += pipe.vy * frameScale;
        if (pipe.gapTop <= minGapTop) {
          pipe.gapTop = minGapTop;
          pipe.vy = Math.abs(pipe.vy);
        } else if (pipe.gapTop >= maxGapTop) {
          pipe.gapTop = maxGapTop;
          pipe.vy = -Math.abs(pipe.vy);
        }
        pipe.gapBottom = pipe.gapTop + pipe.gapHeight;
      }

      // 장애물 한 쌍을 완전히 통과하면 점수 +1 (중복 증가 방지)
      if (!pipe.passed && pipe.x + pipe.width + CONFIG.pipeCapOverhang < corgiBox.left) {
        pipe.passed = true;
        score += 1;
        if (score > bestScore) {
          bestScore = score;
          saveBestScore(bestScore);
        }
      }

      if (pipe.x + pipe.width + CONFIG.pipeCapOverhang < -10) {
        pipes.splice(i, 1);
      }
    }

    // 4. 코인 이동 및 획득 판정
    for (let i = coins.length - 1; i >= 0; i--) {
      const coin = coins[i];
      coin.x -= difficulty.pipeSpeed * frameScale;
      coin.phase += 0.08 * frameScale;

      if (
        !coin.collected &&
        overlapRect(
          corgiBox,
          coin.x - coin.radius,
          coin.x + coin.radius,
          coin.y - coin.radius,
          coin.y + coin.radius
        )
      ) {
        coin.collected = true;
        score += 1;
        if (score > bestScore) {
          bestScore = score;
          saveBestScore(bestScore);
        }
        coins.splice(i, 1);
        continue;
      }

      if (coin.x + coin.radius < -10) {
        coins.splice(i, 1);
      }
    }

    // 5. 충돌 판정
    if (checkCollision(corgiBox)) {
      triggerGameOver();
    }
  }

  // ==========================================
  // 도형 그리기 헬퍼
  // ==========================================
  function drawRoundedRect(x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + width - r, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + r);
    ctx.lineTo(x + width, y + height - r);
    ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    ctx.lineTo(x + r, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function drawCloud(cloud) {
    ctx.save();
    ctx.translate(cloud.x, cloud.y);
    ctx.scale(cloud.scale, cloud.scale);

    // 구름 아래쪽 연한 그림자
    ctx.fillStyle = "rgba(215, 240, 255, 0.85)";
    ctx.beginPath();
    ctx.arc(0, 6, 25, 0, Math.PI * 2);
    ctx.arc(28, -2, 29, 0, Math.PI * 2);
    ctx.arc(58, 6, 23, 0, Math.PI * 2);
    ctx.fill();
    drawRoundedRect(-23, 8, 102, 22, 11);
    ctx.fill();

    // 구름 본체 (흰색)
    ctx.fillStyle = "rgba(255, 255, 255, 0.96)";
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, Math.PI * 2);
    ctx.arc(28, -8, 30, 0, Math.PI * 2);
    ctx.arc(58, 0, 24, 0, Math.PI * 2);
    ctx.arc(28, 10, 24, 0, Math.PI * 2);
    ctx.fill();

    drawRoundedRect(-24, 2, 104, 24, 12);
    ctx.fill();
    ctx.restore();
  }

  function drawPipeSegment(x, y, width, height, isTop) {
    if (height <= 0) return;

    const capH = Math.min(CONFIG.pipeCapHeight, height);
    const overhang = CONFIG.pipeCapOverhang;
    const capX = x - overhang;
    const capW = width + overhang * 2;
    const capY = isTop ? y + height - capH : y;

    // 기둥 뒤쪽 은은한 그림자
    ctx.fillStyle = "rgba(27, 94, 32, 0.14)";
    drawRoundedRect(x + 6, y, width, height, 12);
    ctx.fill();
    drawRoundedRect(capX + 6, capY + 2, capW, capH, 12);
    ctx.fill();

    // 둥글고 귀여운 녹색 기둥 본체
    ctx.fillStyle = "#66BB6A";
    ctx.strokeStyle = "#2E7D32";
    ctx.lineWidth = 3;
    drawRoundedRect(x, y, width, height, 12);
    ctx.fill();

    // 본체 오른쪽 음영
    ctx.fillStyle = "rgba(27, 94, 32, 0.14)";
    drawRoundedRect(x + width - 16, y + 2, 13, Math.max(0, height - 4), 8);
    ctx.fill();

    // 본체 왼쪽 하이라이트
    ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
    drawRoundedRect(x + 9, y + 4, 11, Math.max(0, height - 8), 6);
    ctx.fill();

    // 본체 외곽선
    drawRoundedRect(x, y, width, height, 12);
    ctx.stroke();

    // 통일된 둥근 입구 캡
    ctx.fillStyle = "#81C784";
    drawRoundedRect(capX, capY, capW, capH, 12);
    ctx.fill();

    // 캡 오른쪽 음영
    ctx.fillStyle = "rgba(27, 94, 32, 0.14)";
    drawRoundedRect(capX + capW - 18, capY + 2, 14, Math.max(0, capH - 4), 8);
    ctx.fill();

    // 캡 하이라이트
    ctx.fillStyle = "rgba(255, 255, 255, 0.34)";
    drawRoundedRect(capX + 10, capY + 4, 16, Math.max(0, capH - 8), 6);
    ctx.fill();

    // 캡 외곽선
    drawRoundedRect(capX, capY, capW, capH, 12);
    ctx.stroke();
  }

  function drawCorgi() {
    ctx.save();
    ctx.translate(corgi.x, corgi.y);
    ctx.scale(CONFIG.corgiScale, CONFIG.corgiScale);

    // 상승/하강 속도에 따른 자연스러운 기울기
    const tilt = Math.max(-0.32, Math.min(0.4, corgi.vy * 0.0011));
    ctx.rotate(tilt);

    // 1. 제트팩 불꽃 애니메이션 (펄럭이는 효과)
    const pulse = 0.88 + Math.sin(animTime * 0.03) * 0.16;
    const flameSize = (corgi.jetpackFlameTimer > 0 ? 1.45 : 0.85) * pulse;
    ctx.save();
    ctx.translate(-22, 11);
    ctx.fillStyle = "#FF6D00";
    ctx.beginPath();
    ctx.ellipse(0, 6 * flameSize, 5.5 * flameSize, 10 * flameSize, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#FFD54F";
    ctx.beginPath();
    ctx.ellipse(0, 4 * flameSize, 3.2 * flameSize, 6 * flameSize, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#FFF8E1";
    ctx.beginPath();
    ctx.ellipse(0, 2.5 * flameSize, 1.6 * flameSize, 3 * flameSize, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 2. 꼬리 (크림색 끝이 달린 귀여운 웰시코기 꼬리)
    ctx.fillStyle = "#D8843B";
    ctx.beginPath();
    ctx.ellipse(-26, -1, 7.5, 5.2, -0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#FFF3E0";
    ctx.beginPath();
    ctx.arc(-30, -3, 3.2, 0, Math.PI * 2);
    ctx.fill();

    // 3. 짧은 다리 (크림색)
    ctx.fillStyle = "#FFF3E0";
    drawRoundedRect(-15, 13, 8, 11, 4);
    ctx.fill();
    drawRoundedRect(6, 13, 8, 11, 4);
    ctx.fill();

    // 4. 몸통 (갈색 + 크림색 배)
    ctx.fillStyle = "#D8843B";
    drawRoundedRect(-24, -10, 40, 26, 13);
    ctx.fill();

    ctx.fillStyle = "#FFF3E0";
    ctx.beginPath();
    ctx.ellipse(6, 6, 14, 10, -0.2, 0, Math.PI * 2);
    ctx.fill();

    // 5. 등 위의 작은 주황색 제트팩
    ctx.fillStyle = "#FF7A2F";
    ctx.strokeStyle = "#BF360C";
    ctx.lineWidth = 2;
    drawRoundedRect(-29, -11, 14, 21, 6);
    ctx.fill();
    ctx.stroke();

    // 제트팩 크림색 포인트 라인
    ctx.fillStyle = "#FFE0B2";
    drawRoundedRect(-26, -6, 8, 4, 2);
    ctx.fill();

    // 제트팩 노즐
    ctx.fillStyle = "#FFAB91";
    drawRoundedRect(-26, 9, 8, 5, 2.5);
    ctx.fill();

    // 제트팩 끈
    ctx.strokeStyle = "#6D4C41";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-15, -6);
    ctx.lineTo(-4, -2);
    ctx.stroke();

    // 6. 머리 (갈색)
    ctx.fillStyle = "#D8843B";
    ctx.beginPath();
    ctx.arc(16, -10, 16, 0, Math.PI * 2);
    ctx.fill();

    // 큰 귀 (왼쪽/오른쪽)
    ctx.fillStyle = "#C6722C";
    ctx.beginPath();
    ctx.ellipse(8, -27, 6, 11.5, -0.24, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#D8843B";
    ctx.beginPath();
    ctx.ellipse(21, -27, 6, 11.5, 0.24, 0, Math.PI * 2);
    ctx.fill();

    // 귀 안쪽 크림/핑크
    ctx.fillStyle = "#FFCCBC";
    ctx.beginPath();
    ctx.ellipse(21, -26, 3, 6.2, 0.24, 0, Math.PI * 2);
    ctx.fill();

    // 크림색 주둥이 및 볼 무늬
    ctx.fillStyle = "#FFF3E0";
    ctx.beginPath();
    ctx.ellipse(23, -5, 10.5, 7.8, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.ellipse(17, -2, 7.5, 5.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // 동그란 눈
    ctx.fillStyle = "#3E2723";
    ctx.beginPath();
    ctx.arc(21, -13, 3, 0, Math.PI * 2);
    ctx.fill();

    // 눈 하이라이트
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.arc(22, -14, 1.1, 0, Math.PI * 2);
    ctx.fill();

    // 볼터치
    ctx.fillStyle = "rgba(255, 138, 101, 0.5)";
    ctx.beginPath();
    ctx.ellipse(15, -7, 3.4, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // 작은 코
    ctx.fillStyle = "#3E2723";
    ctx.beginPath();
    ctx.ellipse(31, -7, 2.8, 2.1, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawScoreUI() {
    if (gameState !== GAME_STATE.PLAYING) return;

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "top";

    // 현재 점수 (상단 중앙, 크고 명확하게)
    ctx.font = "900 54px system-ui, -apple-system, sans-serif";
    ctx.lineWidth = 7;
    ctx.strokeStyle = "#E65100";
    ctx.fillStyle = "#FFF9F0";
    ctx.strokeText(String(score), viewWidth / 2, 22);
    ctx.fillText(String(score), viewWidth / 2, 22);

    // 최고 점수 및 현재 난이도 표시
    ctx.font = "800 17px system-ui, -apple-system, sans-serif";
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(78, 52, 46, 0.75)";
    ctx.fillStyle = "#FFE0B2";
    ctx.strokeText(`BEST ${bestScore}`, viewWidth / 2, 84);
    ctx.fillText(`BEST ${bestScore}`, viewWidth / 2, 84);

    const difficulty = getCurrentDifficulty();
    ctx.font = "800 13px system-ui, -apple-system, sans-serif";
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = "rgba(78, 52, 46, 0.7)";
    ctx.fillStyle = "#FFF9F0";
    ctx.strokeText(difficulty.label, viewWidth / 2, 108);
    ctx.fillText(difficulty.label, viewWidth / 2, 108);

    ctx.restore();
  }

  function drawCoin(coin) {
    ctx.save();
    ctx.translate(coin.x, coin.y);
    const spinScale = 0.65 + Math.abs(Math.cos(coin.phase)) * 0.35;
    ctx.scale(spinScale, 1);

    // 코인 외곽
    ctx.fillStyle = "#FFC107";
    ctx.strokeStyle = "#E65100";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, coin.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 코인 안쪽 광택
    ctx.fillStyle = "#FFE082";
    ctx.beginPath();
    ctx.arc(0, 0, coin.radius * 0.65, 0, Math.PI * 2);
    ctx.fill();

    // 중앙 세로 무늬
    ctx.fillStyle = "#FF8F00";
    drawRoundedRect(-2, -5, 4, 10, 2);
    ctx.fill();

    ctx.restore();
  }

  // ==========================================
  // 렌더링 및 게임 루프
  // ==========================================
  function render() {
    // 단색 하늘색 배경
    ctx.fillStyle = CONFIG.skyColor;
    ctx.fillRect(0, 0, viewWidth, viewHeight);

    // 흰색 구름
    for (const cloud of clouds) {
      drawCloud(cloud);
    }

    // 위아래 한 쌍의 장애물(파이프)
    for (const pipe of pipes) {
      drawPipeSegment(pipe.x, 0, pipe.width, pipe.gapTop, true);
      drawPipeSegment(
        pipe.x,
        pipe.gapBottom,
        pipe.width,
        viewHeight - pipe.gapBottom,
        false
      );
    }

    // 코인
    for (const coin of coins) {
      drawCoin(coin);
    }

    // 웰시코기 캐릭터
    drawCorgi();

    // 점수 및 게임 오버 UI
    drawScoreUI();
  }

  function gameLoop(timestamp) {
    rafId = null;

    if (!lastTime) {
      lastTime = timestamp;
    }
    const dtMs = Math.min(timestamp - lastTime, 50);
    lastTime = timestamp;
    animTime += dtMs;

    update(dtMs);
    render();

    if (gameState !== GAME_STATE.GAMEOVER) {
      startLoop();
    }
  }

  if (startButton) {
    startButton.addEventListener("click", startGame);
  }
  if (restartButton) {
    restartButton.addEventListener("click", startGame);
  }
  if (homeButton) {
    homeButton.addEventListener("click", goToHome);
  }

  window.addEventListener("resize", resizeCanvas);

  resizeCanvas();
  initClouds();
  setGameState(GAME_STATE.READY);
  startLoop();
})();
