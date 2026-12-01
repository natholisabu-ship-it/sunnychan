(() => {
  const LANE_COUNT = 4;
  const BEST_KEY = "turbo_lane_best_score";

  const DIFFICULTIES = {
    cruise: { minSpeed: 190, cruiseSpeed: 310, maxSpeed: 540, spawnInterval: 1.05, trafficSpeed: [145, 235] },
    arcade: { minSpeed: 210, cruiseSpeed: 370, maxSpeed: 640, spawnInterval: 0.8, trafficSpeed: [175, 275] },
    turbo:  { minSpeed: 240, cruiseSpeed: 440, maxSpeed: 740, spawnInterval: 0.62, trafficSpeed: [205, 325] }
  };

  const ENEMY_TYPES = [
    { cls: "enemy-sedan",  width: 46, height: 86,  speedBias: 0 },
    { cls: "enemy-taxi",   width: 46, height: 86,  speedBias: 5 },
    { cls: "enemy-sport",  width: 46, height: 86,  speedBias: 40 },
    { cls: "enemy-suv",    width: 50, height: 94,  speedBias: -15 },
    { cls: "enemy-truck",  width: 56, height: 118, speedBias: -50 },
    { cls: "enemy-police", width: 46, height: 86,  speedBias: 35 }
  ];

  const dom = {
    stage: document.getElementById("game-stage"),
    road: document.getElementById("road"),
    lightLayer: document.getElementById("light-layer"),
    fxLayer: document.getElementById("fx-layer"),
    calloutLayer: document.getElementById("callout-layer"),
    trafficLayer: document.getElementById("traffic-layer"),
    pickupLayer: document.getElementById("pickup-layer"),
    playerCar: document.getElementById("player-car"),
    sceneryLeft: document.getElementById("scenery-left"),
    sceneryRight: document.getElementById("scenery-right"),
    scoreValue: document.getElementById("score-value"),
    bestValue: document.getElementById("best-value"),
    speedValue: document.getElementById("speed-value"),
    gearValue: document.getElementById("gear-value"),
    rpmFill: document.getElementById("rpm-fill"),
    nitroFill: document.getElementById("nitro-fill"),
    nitroPercent: document.getElementById("nitro-percent"),
    soundBtn: document.getElementById("sound-btn"),
    startScreen: document.getElementById("start-screen"),
    pauseScreen: document.getElementById("pause-screen"),
    gameoverScreen: document.getElementById("gameover-screen"),
    pauseBtn: document.getElementById("pause-btn"),
    startBtn: document.getElementById("start-btn"),
    resumeBtn: document.getElementById("resume-btn"),
    quitBtn: document.getElementById("quit-btn"),
    restartBtn: document.getElementById("restart-btn"),
    menuBtn: document.getElementById("menu-btn"),
    finalScore: document.getElementById("final-score"),
    finalBest: document.getElementById("final-best"),
    finalCars: document.getElementById("final-cars"),
    finalTopSpeed: document.getElementById("final-top-speed"),
    newRecordBadge: document.getElementById("new-record-badge"),
    colorPicker: document.getElementById("color-picker"),
    timePicker: document.getElementById("time-picker"),
    difficultyPicker: document.getElementById("difficulty-picker"),
    btnLeft: document.getElementById("btn-left"),
    btnBrake: document.getElementById("btn-brake"),
    btnRight: document.getElementById("btn-right"),
    btnNitro: document.getElementById("btn-nitro")
  };

  const keys = {
    left: false,
    right: false,
    up: false,
    down: false,
    nitro: false
  };

  const state = {
    mode: "menu", // menu | playing | paused | gameover
    difficulty: "arcade",
    carColor: "car-red",
    theme: "theme-sunset",
    soundEnabled: true,
    bestScore: loadBestScore(),
    score: 0,
    carsPassed: 0,
    topSpeedKmh: 0,
    speed: 370,
    nitro: 100,
    scrollOffset: 0,
    playerX: 0,
    playerY: 0,
    playerVx: 0,
    playerYaw: 0,
    playerW: 46,
    playerH: 86,
    enemies: [],
    coins: [],
    trees: [],
    lamps: [],
    fx: [],
    spawnTimer: 0,
    coinTimer: 1.8,
    skidTimer: 0,
    slipstreamTimer: 0,
    lastTime: 0,
    rafId: null
  };

  // --- Procedural Web Audio Engine & SFX ---
  const audio = {
    ctx: null,
    master: null,
    engineOsc1: null,
    engineOsc2: null,
    engineFilter: null,
    engineGain: null,
    screechGain: null,
    initialized: false
  };

  function initAudio() {
    if (audio.initialized) {
      if (audio.ctx && audio.ctx.state === "suspended") {
        audio.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      const master = ctx.createGain();
      master.gain.value = state.soundEnabled ? 0.25 : 0;
      master.connect(ctx.destination);

      // Engine synth
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const engineGain = ctx.createGain();

      osc1.type = "sawtooth";
      osc2.type = "triangle";
      osc1.frequency.value = 55;
      osc2.frequency.value = 110;

      filter.type = "lowpass";
      filter.frequency.value = 260;

      engineGain.gain.value = 0.0;
      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(engineGain);
      engineGain.connect(master);

      osc1.start();
      osc2.start();

      // Tire screech noise buffer
      const bufSize = ctx.sampleRate;
      const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;

      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuf;
      noise.loop = true;

      const bandpass = ctx.createBiquadFilter();
      bandpass.type = "bandpass";
      bandpass.frequency.value = 1350;
      bandpass.Q.value = 3.5;

      const screechGain = ctx.createGain();
      screechGain.gain.value = 0;

      noise.connect(bandpass);
      bandpass.connect(screechGain);
      screechGain.connect(master);
      noise.start();

      audio.ctx = ctx;
      audio.master = master;
      audio.engineOsc1 = osc1;
      audio.engineOsc2 = osc2;
      audio.engineFilter = filter;
      audio.engineGain = engineGain;
      audio.screechGain = screechGain;
      audio.initialized = true;
    } catch {
      // Ignore audio failures on locked environments
    }
  }

  function updateEngineAudio(rpmRatio, boosting, skidding) {
    if (!audio.initialized || !audio.ctx) return;
    const now = audio.ctx.currentTime;
    const active = state.mode === "playing" && state.soundEnabled;

    audio.master.gain.setTargetAtTime(state.soundEnabled ? 0.25 : 0, now, 0.04);
    audio.engineGain.gain.setTargetAtTime(active ? (boosting ? 0.42 : 0.28) : 0, now, 0.06);
    audio.screechGain.gain.setTargetAtTime(active && skidding ? 0.16 : 0, now, 0.04);

    if (active) {
      const baseFreq = 46 + rpmRatio * 96 + (boosting ? 28 : 0);
      audio.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.04);
      audio.engineOsc2.frequency.setTargetAtTime(baseFreq * 1.98, now, 0.04);
      audio.engineFilter.frequency.setTargetAtTime(220 + rpmRatio * 680 + (boosting ? 340 : 0), now, 0.05);
    }
  }

  function playTone(freq, endFreq, duration, type = "sine", vol = 0.28) {
    if (!audio.initialized || !audio.ctx || !state.soundEnabled) return;
    const now = audio.ctx.currentTime;
    const osc = audio.ctx.createOscillator();
    const g = audio.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(g);
    g.connect(audio.master);
    osc.start(now);
    osc.stop(now + duration);
  }

  function playCrashSound() {
    if (!audio.initialized || !audio.ctx || !state.soundEnabled) return;
    playTone(130, 32, 0.35, "sawtooth", 0.55);
    const now = audio.ctx.currentTime;
    const buf = audio.ctx.createBuffer(1, audio.ctx.sampleRate * 0.35, audio.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (d.length * 0.32));
    }
    const src = audio.ctx.createBufferSource();
    src.buffer = buf;
    const lp = audio.ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 650;
    const g = audio.ctx.createGain();
    g.gain.setValueAtTime(0.65, now);
    g.gain.exponentialRampToValueAtTime(0.01, now + 0.35);
    src.connect(lp);
    lp.connect(g);
    g.connect(audio.master);
    src.start(now);
  }

  // --- Storage ---
  function loadBestScore() {
    try {
      return Number(localStorage.getItem(BEST_KEY)) || 0;
    } catch {
      return 0;
    }
  }

  function saveBestScore(value) {
    try {
      localStorage.setItem(BEST_KEY, String(value));
    } catch {
      // Ignore storage errors
    }
  }

  // --- Environment & Scenery ---
  function initScenery() {
    dom.sceneryLeft.innerHTML = "";
    dom.sceneryRight.innerHTML = "";
    dom.lightLayer.innerHTML = "";
    state.trees = [];
    state.lamps = [];

    const stageH = dom.stage.clientHeight || 600;
    const treeCount = 6;
    const treeSpacing = stageH / treeCount;

    [dom.sceneryLeft, dom.sceneryRight].forEach((track, idx) => {
      for (let i = 0; i < treeCount; i++) {
        const tree = document.createElement("div");
        tree.className = "tree";
        const y = i * treeSpacing + (i % 2) * 18 + (idx === 1 ? 30 : 0);
        tree.style.top = `${y}px`;
        track.appendChild(tree);
        state.trees.push({ el: tree, y, maxH: stageH + 40 });
      }
    });

    // Streetlight poles + road light pools
    const lampCount = 3;
    const lampSpacing = stageH / lampCount;
    for (let i = 0; i < lampCount; i++) {
      const side = i % 2 === 0 ? "left" : "right";
      const track = side === "left" ? dom.sceneryLeft : dom.sceneryRight;
      const y = i * lampSpacing + 60;

      const post = document.createElement("div");
      post.className = "lamp-post";
      post.style.top = `${y}px`;
      track.appendChild(post);

      const pool = document.createElement("div");
      pool.className = `street-lamp-pool ${side}`;
      pool.style.top = `${y}px`;
      dom.lightLayer.appendChild(pool);

      state.lamps.push({ post, pool, y, maxH: stageH + 90 });
    }
  }

  function laneCenterX(lane, width) {
    const roadW = dom.road.clientWidth;
    const laneW = roadW / LANE_COUNT;
    return lane * laneW + (laneW - width) / 2;
  }

  function resetPlayerPosition() {
    const roadW = dom.road.clientWidth;
    const roadH = dom.road.clientHeight;
    state.playerX = (roadW - state.playerW) / 2;
    state.playerY = roadH - state.playerH - 22;
    state.playerVx = 0;
    state.playerYaw = 0;
    renderPlayer();
  }

  function renderPlayer() {
    dom.playerCar.style.left = `${state.playerX}px`;
    dom.playerCar.style.top = `${state.playerY}px`;
    dom.playerCar.style.transform = `rotate(${state.playerYaw.toFixed(2)}deg)`;
  }

  function clearEntities() {
    state.enemies.forEach((e) => e.el.remove());
    state.coins.forEach((c) => c.el.remove());
    state.fx.forEach((f) => f.el.remove());
    dom.calloutLayer.innerHTML = "";
    state.enemies = [];
    state.coins = [];
    state.fx = [];
  }

  function spawnCallout(text, x, y, extraClass = "") {
    const el = document.createElement("div");
    el.className = `callout ${extraClass}`.trim();
    el.textContent = text;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    dom.calloutLayer.appendChild(el);
    setTimeout(() => el.remove(), 860);
  }

  function spawnSkidPair(x, y, w, h) {
    [x + 6, x + w - 11].forEach((sx) => {
      const el = document.createElement("div");
      el.className = "skid-mark";
      el.style.left = `${sx}px`;
      el.style.top = `${y + h - 10}px`;
      dom.fxLayer.appendChild(el);
      state.fx.push({ el, y: y + h - 10, vx: 0, vy: 0, life: 0.48, maxLife: 0.48, scrollWithRoad: true });
    });
  }

  function spawnSparks(x, y, count = 10) {
    for (let i = 0; i < count; i++) {
      const el = document.createElement("div");
      el.className = "spark";
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      dom.fxLayer.appendChild(el);
      const angle = Math.random() * Math.PI * 2;
      const spd = 80 + Math.random() * 190;
      state.fx.push({
        el,
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        life: 0.35 + Math.random() * 0.25,
        maxLife: 0.6,
        scrollWithRoad: false
      });
    }
  }

  // --- Game Lifecycle ---
  function resetKeys() {
    keys.left = false;
    keys.right = false;
    keys.up = false;
    keys.down = false;
    keys.nitro = false;
    [dom.btnLeft, dom.btnBrake, dom.btnRight, dom.btnNitro].forEach((b) => b.classList.remove("pressed"));
  }

  function startGame() {
    initAudio();
    resetKeys();
    clearEntities();
    initScenery();

    const cfg = DIFFICULTIES[state.difficulty];
    state.mode = "playing";
    state.score = 0;
    state.carsPassed = 0;
    state.topSpeedKmh = 0;
    state.speed = cfg.cruiseSpeed;
    state.nitro = 100;
    state.spawnTimer = 0.35;
    state.coinTimer = 2.0;
    state.skidTimer = 0;
    state.slipstreamTimer = 0;

    dom.stage.classList.remove("crashed", "nitro-active");
    dom.playerCar.classList.remove("boosting", "braking");
    dom.startScreen.hidden = true;
    dom.pauseScreen.hidden = true;
    dom.gameoverScreen.hidden = true;
    dom.pauseBtn.hidden = false;

    resetPlayerPosition();
    updateHud(1, 0.2);

    if (state.rafId) cancelAnimationFrame(state.rafId);
    state.lastTime = performance.now();
    state.rafId = requestAnimationFrame(loop);
  }

  function pauseGame() {
    if (state.mode !== "playing") return;
    resetKeys();
    state.mode = "paused";
    dom.pauseScreen.hidden = false;
    updateEngineAudio(0, false, false);
  }

  function resumeGame() {
    if (state.mode !== "paused") return;
    initAudio();
    state.mode = "playing";
    dom.pauseScreen.hidden = true;
    state.lastTime = performance.now();
    state.rafId = requestAnimationFrame(loop);
  }

  function returnToMenu() {
    resetKeys();
    state.mode = "menu";
    if (state.rafId) cancelAnimationFrame(state.rafId);
    updateEngineAudio(0, false, false);
    clearEntities();
    dom.pauseBtn.hidden = true;
    dom.pauseScreen.hidden = true;
    dom.gameoverScreen.hidden = true;
    dom.startScreen.hidden = false;
    dom.stage.classList.remove("nitro-active", "crashed");
    dom.playerCar.classList.remove("boosting", "braking");
    resetPlayerPosition();
  }

  function updateFx(dt, roadSpeed) {
    for (let i = state.fx.length - 1; i >= 0; i--) {
      const f = state.fx[i];
      f.life -= dt;
      if (f.life <= 0) {
        f.el.remove();
        state.fx.splice(i, 1);
        continue;
      }
      if (f.scrollWithRoad) {
        f.y += roadSpeed * dt;
        f.el.style.top = `${f.y}px`;
      } else {
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.el.style.left = `${f.x}px`;
        f.el.style.top = `${f.y}px`;
      }
      f.el.style.opacity = String(Math.max(0, f.life / f.maxLife));
    }
  }

  function animateCrashFx(prevTime) {
    if (state.mode !== "gameover" || state.fx.length === 0) return;
    const now = performance.now();
    const dt = Math.min((now - prevTime) / 1000, 0.05);
    updateFx(dt, 0);
    if (state.fx.length > 0) {
      state.rafId = requestAnimationFrame(() => animateCrashFx(now));
    }
  }

  function endGame(impactX, impactY) {
    resetKeys();
    state.mode = "gameover";
    if (state.rafId) cancelAnimationFrame(state.rafId);
    updateEngineAudio(0, false, false);
    playCrashSound();

    spawnSparks(impactX, impactY, 18);
    state.playerYaw = state.playerVx >= 0 ? 22 : -22;
    renderPlayer();
    state.rafId = requestAnimationFrame(() => animateCrashFx(performance.now()));

    dom.pauseBtn.hidden = true;
    dom.stage.classList.remove("nitro-active");
    dom.stage.classList.add("crashed");
    dom.playerCar.classList.remove("boosting", "braking");

    const finalScore = Math.floor(state.score);
    const isNewRecord = finalScore > state.bestScore;
    if (isNewRecord) {
      state.bestScore = finalScore;
      saveBestScore(finalScore);
    }

    dom.finalScore.textContent = finalScore;
    dom.finalBest.textContent = state.bestScore;
    dom.finalCars.textContent = state.carsPassed;
    dom.finalTopSpeed.textContent = `${state.topSpeedKmh} km/h`;
    dom.newRecordBadge.hidden = !isNewRecord;
    dom.bestValue.textContent = state.bestScore;
    dom.gameoverScreen.hidden = false;
  }

  // --- Traffic AI & Spawning ---
  function isLaneSafeToSpawn(lane, spawnHeight) {
    for (const e of state.enemies) {
      if (e.lane === lane && e.y < spawnHeight + 96) {
        return false;
      }
    }
    const blockedLanes = new Set([lane]);
    for (const e of state.enemies) {
      if (e.y < 160) blockedLanes.add(e.lane);
    }
    return blockedLanes.size < LANE_COUNT;
  }

  function spawnEnemy() {
    const candidates = [0, 1, 2, 3].sort(() => Math.random() - 0.5);
    const type = ENEMY_TYPES[Math.floor(Math.random() * ENEMY_TYPES.length)];
    const lane = candidates.find((l) => isLaneSafeToSpawn(l, type.height));
    if (lane === undefined) return;

    const cfg = DIFFICULTIES[state.difficulty];
    const [minS, maxS] = cfg.trafficSpeed;
    const baseForward = Math.max(110, minS + Math.random() * (maxS - minS) + type.speedBias);

    const el = document.createElement("div");
    el.className = `car enemy-car ${type.cls}`;
    el.innerHTML = `
      <div class="car-shadow"></div>
      <div class="headlight-cone headlight-cone-left"></div>
      <div class="headlight-cone headlight-cone-right"></div>
      <div class="mirror mirror-left"></div>
      <div class="mirror mirror-right"></div>
      <div class="wheel wheel-fl"></div>
      <div class="wheel wheel-fr"></div>
      <div class="wheel wheel-rl"></div>
      <div class="wheel wheel-rr"></div>
      <div class="car-body">
        <div class="windshield"></div>
        <div class="roof"></div>
        <div class="rear-window"></div>
        <div class="headlight headlight-left"></div>
        <div class="headlight headlight-right"></div>
        <div class="taillight taillight-left"></div>
        <div class="taillight taillight-right"></div>
      </div>
    `;

    const x = laneCenterX(lane, type.width);
    const y = -type.height - 20;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    dom.trafficLayer.appendChild(el);

    state.enemies.push({
      el,
      lane,
      targetLane: lane,
      x,
      targetX: x,
      y,
      w: type.width,
      h: type.height,
      targetSpeed: baseForward,
      forwardSpeed: baseForward,
      changingLane: false,
      signalTimer: 0,
      closeCallAwarded: false
    });
  }

  function spawnCoin() {
    const lane = Math.floor(Math.random() * LANE_COUNT);
    if (state.enemies.some((e) => e.lane === lane && e.y < 130)) return;

    const size = 26;
    const x = laneCenterX(lane, size);
    const y = -40;

    const el = document.createElement("div");
    el.className = "coin";
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    dom.pickupLayer.appendChild(el);

    state.coins.push({ el, x, y, w: size, h: size });
  }

  function isAdjacentLaneClear(enemy, candidateLane) {
    if (candidateLane < 0 || candidateLane >= LANE_COUNT) return false;
    return !state.enemies.some(
      (other) =>
        other !== enemy &&
        (other.lane === candidateLane || other.targetLane === candidateLane) &&
        Math.abs(other.y - enemy.y) < Math.max(enemy.h, other.h) + 55
    );
  }

  function updateTrafficAI(e, dt) {
    // Check for slower traffic directly ahead in the same lane
    let leadCar = null;
    let minDist = Infinity;
    for (const other of state.enemies) {
      if (other === e || other.lane !== e.lane) continue;
      // Smaller y is higher up the road (ahead)
      const gap = e.y - (other.y + other.h);
      if (gap > -10 && gap < 130 && gap < minDist) {
        minDist = gap;
        leadCar = other;
      }
    }

    let braking = false;
    if (leadCar && leadCar.forwardSpeed < e.forwardSpeed) {
      // Try lane change if not already changing
      if (!e.changingLane && e.signalTimer <= 0 && e.y > 40 && Math.random() < 0.04) {
        const dirs = Math.random() < 0.5 ? [-1, 1] : [1, -1];
        for (const d of dirs) {
          const cand = e.lane + d;
          if (isAdjacentLaneClear(e, cand)) {
            e.targetLane = cand;
            e.targetX = laneCenterX(cand, e.w);
            e.changingLane = true;
            e.signalTimer = 0.35;
            e.el.classList.add(d < 0 ? "blink-left" : "blink-right");
            break;
          }
        }
      }
      // Match lead car speed while braking
      e.forwardSpeed += (leadCar.forwardSpeed - 12 - e.forwardSpeed) * Math.min(1, dt * 5);
      braking = true;
    } else {
      e.forwardSpeed += (e.targetSpeed - e.forwardSpeed) * Math.min(1, dt * 2.5);
    }

    e.el.classList.toggle("braking", braking);

    // Execute smooth lane change after short blinker preview
    if (e.changingLane) {
      if (e.signalTimer > 0) {
        e.signalTimer -= dt;
      } else {
        const diffX = e.targetX - e.x;
        const step = Math.sign(diffX) * Math.min(Math.abs(diffX), 115 * dt);
        e.x += step;
        e.el.style.left = `${e.x}px`;
        const tilt = Math.sign(diffX) * Math.min(8, Math.abs(diffX) * 0.12);
        e.el.style.transform = `rotate(${tilt.toFixed(1)}deg)`;

        if (Math.abs(diffX) < 1.5) {
          e.x = e.targetX;
          e.lane = e.targetLane;
          e.changingLane = false;
          e.el.style.left = `${e.x}px`;
          e.el.style.transform = "rotate(0deg)";
          e.el.classList.remove("blink-left", "blink-right");
        }
      }
    }
  }

  function boxesOverlap(a, b, pad = 6) {
    return (
      a.x + pad < b.x + b.w - pad &&
      a.x + a.w - pad > b.x + pad &&
      a.y + pad < b.y + b.h - pad &&
      a.y + a.h - pad > b.y + pad
    );
  }

  // --- HUD & Gear/RPM Calculation ---
  function computeGearAndRpm(speed, boosting) {
    const kmh = Math.round(speed * 0.42);
    const bands = [0, 55, 100, 145, 190, 235, 360];
    let gear = 1;
    for (let g = 1; g <= 6; g++) {
      if (kmh >= bands[g - 1]) gear = g;
    }
    const low = bands[gear - 1];
    const high = bands[gear];
    const ratio = Math.min(1, Math.max(0.18, (kmh - low) / (high - low) + (boosting ? 0.12 : 0)));
    return { kmh, gear, ratio };
  }

  function updateHud(gear, rpmRatio) {
    const kmh = Math.round(state.speed * 0.42);
    if (kmh > state.topSpeedKmh) state.topSpeedKmh = kmh;

    dom.scoreValue.textContent = Math.floor(state.score);
    dom.bestValue.textContent = Math.max(state.bestScore, Math.floor(state.score));
    dom.speedValue.textContent = kmh;
    dom.gearValue.textContent = gear;
    dom.rpmFill.style.width = `${Math.round(rpmRatio * 100)}%`;

    const nitroInt = Math.round(state.nitro);
    dom.nitroFill.style.width = `${nitroInt}%`;
    dom.nitroPercent.textContent = `${nitroInt}%`;
  }

  // --- Main Simulation Loop ---
  function loop(now) {
    if (state.mode !== "playing") return;

    const dt = Math.min((now - state.lastTime) / 1000, 0.05);
    state.lastTime = now;

    const cfg = DIFFICULTIES[state.difficulty];
    const roadW = dom.road.clientWidth;
    const roadH = dom.road.clientHeight;

    // Check Slipstream (drafting directly behind a traffic car)
    const draftingCar = state.enemies.find((e) => {
      const dx = Math.abs((e.x + e.w / 2) - (state.playerX + state.playerW / 2));
      const gapY = state.playerY - (e.y + e.h);
      return dx < 28 && gapY > 6 && gapY < 95;
    });

    const boosting = keys.nitro && state.nitro > 1;
    const braking = keys.down && !boosting;

    // Longitudinal acceleration & drag
    const ramp = Math.min(state.score * 0.025, 130);
    const naturalCruise = cfg.cruiseSpeed + ramp;
    let targetSpeed = naturalCruise;

    if (keys.up) targetSpeed = cfg.maxSpeed;
    if (braking) targetSpeed = cfg.minSpeed;
    if (draftingCar && !braking) targetSpeed += 65;
    if (boosting) targetSpeed += 195;

    const accelRate = braking ? 7.5 : boosting ? 5.2 : keys.up ? 2.8 : 1.9;
    state.speed += (targetSpeed - state.speed) * Math.min(1, dt * accelRate);

    if (boosting) {
      state.nitro = Math.max(0, state.nitro - 34 * dt);
    } else {
      state.nitro = Math.min(100, state.nitro + (draftingCar ? 15 : 8) * dt);
    }

    if (draftingCar && !braking) {
      state.slipstreamTimer -= dt;
      if (state.slipstreamTimer <= 0) {
        spawnCallout("SLIPSTREAM", state.playerX + state.playerW / 2, state.playerY - 12, "slipstream");
        state.slipstreamTimer = 1.4;
      }
    } else {
      state.slipstreamTimer = 0;
    }

    dom.playerCar.classList.toggle("boosting", boosting);
    dom.playerCar.classList.toggle("braking", braking);
    dom.stage.classList.toggle("nitro-active", boosting);

    // Lateral momentum steering physics
    const steerInput = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    const maxLateral = 315 + state.speed * 0.14;
    const steerAccel = 1950;
    const gripDecay = 9.2;

    if (steerInput !== 0) {
      state.playerVx += steerInput * steerAccel * dt;
      state.playerVx = Math.max(-maxLateral, Math.min(maxLateral, state.playerVx));
    } else {
      state.playerVx *= Math.exp(-gripDecay * dt);
      if (Math.abs(state.playerVx) < 4) state.playerVx = 0;
    }

    state.playerX += state.playerVx * dt;

    // Guardrail contact physics (scrape & bounce instead of hard clip)
    const minX = 12;
    const maxX = roadW - state.playerW - 12;
    if (state.playerX < minX) {
      state.playerX = minX;
      if (state.playerVx < -60) spawnSparks(minX, state.playerY + 25, 5);
      state.playerVx = Math.abs(state.playerVx) * 0.35;
      state.speed = Math.max(cfg.minSpeed, state.speed - 90 * dt);
    } else if (state.playerX > maxX) {
      state.playerX = maxX;
      if (state.playerVx > 60) spawnSparks(roadW - 12, state.playerY + 25, 5);
      state.playerVx = -Math.abs(state.playerVx) * 0.35;
      state.speed = Math.max(cfg.minSpeed, state.speed - 90 * dt);
    }

    // Dynamic body yaw proportional to lateral speed
    const targetYaw = (state.playerVx / maxLateral) * 10.5;
    state.playerYaw += (targetYaw - state.playerYaw) * Math.min(1, dt * 14);
    renderPlayer();

    // Tire skid marks & screech during hard braking or aggressive swerve
    const hardCorner = Math.abs(state.playerVx) > maxLateral * 0.72;
    const skidding = (braking && state.speed > 260) || (hardCorner && state.speed > 430);
    if (skidding) {
      state.skidTimer -= dt;
      if (state.skidTimer <= 0) {
        spawnSkidPair(state.playerX, state.playerY, state.playerW, state.playerH);
        state.skidTimer = 0.045;
      }
    }

    // Road, guardrails, grain, trees & streetlights scrolling
    state.scrollOffset = (state.scrollOffset + state.speed * dt) % 100000;
    dom.stage.style.setProperty("--scroll-y", `${state.scrollOffset % 84}px`);
    dom.stage.style.setProperty("--rail-y", `${state.scrollOffset % 36}px`);
    dom.stage.style.setProperty("--grain-y", `${state.scrollOffset % 18}px`);
    dom.stage.style.setProperty("--dash-y", `${state.scrollOffset % 64}px`);
    dom.stage.style.setProperty("--nitro-y", `${(state.scrollOffset * 1.65) % 64}px`);

    for (const t of state.trees) {
      t.y += state.speed * dt;
      if (t.y > t.maxH) t.y = -34;
      t.el.style.top = `${t.y}px`;
    }

    for (const l of state.lamps) {
      l.y += state.speed * dt;
      if (l.y > l.maxH) l.y = -85;
      l.post.style.top = `${l.y}px`;
      l.pool.style.top = `${l.y}px`;
    }

    // Update transient FX (skids & sparks)
    updateFx(dt, state.speed);

    // Spawning traffic & coins
    state.spawnTimer -= dt;
    if (state.spawnTimer <= 0) {
      spawnEnemy();
      const speedFactor = cfg.cruiseSpeed / Math.max(220, state.speed);
      state.spawnTimer = cfg.spawnInterval * speedFactor * (0.82 + Math.random() * 0.42);
    }

    state.coinTimer -= dt;
    if (state.coinTimer <= 0) {
      spawnCoin();
      state.coinTimer = 2.1 + Math.random() * 1.9;
    }

    const playerBox = {
      x: state.playerX,
      y: state.playerY,
      w: state.playerW,
      h: state.playerH
    };

    // Update coins
    for (let i = state.coins.length - 1; i >= 0; i--) {
      const c = state.coins[i];
      c.y += state.speed * 0.88 * dt;
      c.el.style.top = `${c.y}px`;

      if (boxesOverlap(playerBox, c, 2)) {
        state.score += 50;
        state.nitro = Math.min(100, state.nitro + 22);
        playTone(660, 1180, 0.14, "sine", 0.24);
        spawnCallout("+$50", c.x + c.w / 2, c.y);
        c.el.remove();
        state.coins.splice(i, 1);
        continue;
      }

      if (c.y > roadH + 40) {
        c.el.remove();
        state.coins.splice(i, 1);
      }
    }

    // Update traffic & check collisions / close calls
    for (let i = state.enemies.length - 1; i >= 0; i--) {
      const e = state.enemies[i];
      updateTrafficAI(e, dt);

      const relativeSpeed = state.speed - e.forwardSpeed;
      e.y += relativeSpeed * dt;
      e.el.style.top = `${e.y}px`;

      if (boxesOverlap(playerBox, e, 6)) {
        const ix = (Math.max(playerBox.x, e.x) + Math.min(playerBox.x + playerBox.w, e.x + e.w)) / 2;
        const iy = (Math.max(playerBox.y, e.y) + Math.min(playerBox.y + playerBox.h, e.y + e.h)) / 2;
        endGame(ix, iy);
        return;
      }

      // Close-call detection when passing alongside tightly
      if (!e.closeCallAwarded && e.y + e.h > playerBox.y && e.y < playerBox.y + playerBox.h) {
        const horizGap = Math.max(playerBox.x - (e.x + e.w), e.x - (playerBox.x + playerBox.w));
        if (horizGap >= 0 && horizGap < 15 && state.speed > 320) {
          e.closeCallAwarded = true;
          state.score += 25;
          playTone(440, 680, 0.11, "triangle", 0.18);
          spawnCallout("CLOSE CALL +25", playerBox.x + playerBox.w / 2, playerBox.y - 10);
        }
      }

      if (e.y > roadH + 40 || e.y < -260) {
        e.el.remove();
        state.enemies.splice(i, 1);
        if (e.y > roadH + 40) {
          state.carsPassed += 1;
          state.score += 15;
        }
      }
    }

    // Distance score & audio/HUD sync
    state.score += (state.speed * 0.045) * (boosting ? 2 : 1) * dt;
    const { gear, ratio } = computeGearAndRpm(state.speed, boosting);
    updateHud(gear, ratio);
    updateEngineAudio(ratio, boosting, skidding);

    state.rafId = requestAnimationFrame(loop);
  }

  // --- Input & UI Bindings ---
  function setKey(code, pressed) {
    switch (code) {
      case "ArrowLeft":
      case "KeyA":
        keys.left = pressed;
        break;
      case "ArrowRight":
      case "KeyD":
        keys.right = pressed;
        break;
      case "ArrowUp":
      case "KeyW":
        keys.up = pressed;
        break;
      case "ArrowDown":
      case "KeyS":
        keys.down = pressed;
        break;
      case "Space":
        keys.nitro = pressed;
        break;
      default:
        break;
    }
  }

  function toggleSound() {
    initAudio();
    state.soundEnabled = !state.soundEnabled;
    dom.soundBtn.textContent = state.soundEnabled ? "SFX ON" : "SFX OFF";
    dom.soundBtn.classList.toggle("muted", !state.soundEnabled);
    dom.soundBtn.setAttribute("aria-pressed", String(state.soundEnabled));
    if (!state.soundEnabled) updateEngineAudio(0, false, false);
  }

  window.addEventListener("blur", resetKeys);

  window.addEventListener("keydown", (e) => {
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"].includes(e.code)) {
      e.preventDefault();
    }
    if (e.code === "KeyM" && !e.repeat) {
      toggleSound();
      return;
    }
    if ((e.code === "KeyP" || e.code === "Escape") && !e.repeat) {
      if (state.mode === "playing") pauseGame();
      else if (state.mode === "paused") resumeGame();
      return;
    }
    if (e.code === "Enter" && !e.repeat) {
      if (state.mode === "menu" || state.mode === "gameover") startGame();
      return;
    }
    setKey(e.code, true);
  });

  window.addEventListener("keyup", (e) => {
    setKey(e.code, false);
  });

  function bindHoldButton(btn, keyName) {
    const start = (e) => {
      e.preventDefault();
      initAudio();
      keys[keyName] = true;
      btn.classList.add("pressed");
    };
    const end = () => {
      keys[keyName] = false;
      btn.classList.remove("pressed");
    };
    btn.addEventListener("pointerdown", start);
    btn.addEventListener("pointerup", end);
    btn.addEventListener("pointerleave", end);
    btn.addEventListener("pointercancel", end);
  }

  bindHoldButton(dom.btnLeft, "left");
  bindHoldButton(dom.btnBrake, "down");
  bindHoldButton(dom.btnNitro, "nitro");
  bindHoldButton(dom.btnRight, "right");

  dom.colorPicker.addEventListener("click", (e) => {
    const btn = e.target.closest(".color-swatch");
    if (!btn) return;
    dom.colorPicker.querySelectorAll(".color-swatch").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    dom.playerCar.classList.remove("car-red", "car-cyan", "car-gold", "car-emerald");
    state.carColor = btn.dataset.color;
    dom.playerCar.classList.add(state.carColor);
  });

  dom.timePicker.addEventListener("click", (e) => {
    const btn = e.target.closest(".seg-btn");
    if (!btn) return;
    dom.timePicker.querySelectorAll(".seg-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    dom.stage.classList.remove("theme-day", "theme-sunset", "theme-night");
    state.theme = btn.dataset.theme;
    dom.stage.classList.add(state.theme);
  });

  dom.difficultyPicker.addEventListener("click", (e) => {
    const btn = e.target.closest(".seg-btn");
    if (!btn) return;
    dom.difficultyPicker.querySelectorAll(".seg-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.difficulty = btn.dataset.diff;
  });

  dom.soundBtn.addEventListener("click", toggleSound);
  dom.startBtn.addEventListener("click", startGame);
  dom.restartBtn.addEventListener("click", startGame);
  dom.pauseBtn.addEventListener("click", pauseGame);
  dom.resumeBtn.addEventListener("click", resumeGame);
  dom.quitBtn.addEventListener("click", returnToMenu);
  dom.menuBtn.addEventListener("click", returnToMenu);

  window.addEventListener("resize", () => {
    if (state.mode === "playing") {
      const roadW = dom.road.clientWidth;
      const roadH = dom.road.clientHeight;
      state.playerX = Math.max(12, Math.min(roadW - state.playerW - 12, state.playerX));
      state.playerY = roadH - state.playerH - 22;
      renderPlayer();
    } else if (state.mode === "menu") {
      resetPlayerPosition();
    }
  });

  // Initial Setup
  dom.bestValue.textContent = state.bestScore;
  initScenery();
  resetPlayerPosition();
})();
