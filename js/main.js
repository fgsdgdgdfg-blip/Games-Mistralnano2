/* ============================================================
   Хроніки Згаслого Ліхтаря — js/main.js
   Ігровий цикл, фізика польоту феї, система частинок,
   логіка ворогів і переходи між секторами.
   ============================================================ */

(() => {
  "use strict";

  /* ===== Налаштування ===== */
  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;

  const FAIRY_SPEED = 4.2;
  const FAIRY_R = 14;
  const MAX_HEARTS = 3;
  const MAX_DUST = 100;
  const FLASH_COST = 25;
  const FLASH_RADIUS = 170;
  const FLASH_DURATION = 0.55; // секунд
  const INVULN_TIME = 1.6;      // секунд неуразливості після удару
  const KNOCKBACK_FORCE = 14;
  const MARGIN = 30;            // відстань за екран для переходу сектору

  /* ===== DOM ===== */
  const heartsEl = document.getElementById("hearts-display");
  const dustFillEl = document.getElementById("dust-fill");
  const dustPercentEl = document.getElementById("dust-percent");
  const crystalsEl = document.getElementById("crystals-display");
  const sectorNameEl = document.getElementById("sector-name");
  const dialogBox = document.getElementById("dialog-box");
  const dialogSpeaker = document.getElementById("dialog-speaker");
  const dialogText = document.getElementById("dialog-text");
  const gameOverEl = document.getElementById("game-over");
  const gameOverTitle = document.getElementById("game-over-title");
  const gameOverText = document.getElementById("game-over-text");
  const restartBtn = document.getElementById("restart-btn");
  const victoryEl = document.getElementById("victory");
  const victoryRestartBtn = document.getElementById("victory-restart-btn");

  /* ===== Стан гри ===== */
  const game = {
    sector: "0,0",
    fairy: { x: W / 2, y: H / 2 + 140, vx: 0, vy: 0, angle: -Math.PI / 2 },
    hearts: MAX_HEARTS,
    dust: MAX_DUST,
    crystalsCollected: 0,
    crystalsOnAltar: 0,
    invuln: 0,
    flash: { active: false, t: 0, x: 0, y: 0 },
    particles: [],
    fireworks: [],
    keys: {},
    dialogQueue: [],
    dialogActive: false,
    paused: false,
    gameOver: false,
    victory: false,
    time: 0,
    transition: null, // { dir, t }
    visitedSectors: new Set(["0,0"]),
  };

  /* Глибока копія секторів, щоб стан кристалів не зберігався між перезапусками */
  function freshSectors() {
    return JSON.parse(JSON.stringify(WORLD.SECTORS));
  }
  let sectors = freshSectors();

  /* ===== Введення ===== */
  const KEY_MAP = {
    ArrowUp: "up", KeyW: "up",
    ArrowDown: "down", KeyS: "down",
    ArrowLeft: "left", KeyA: "left",
    ArrowRight: "right", KeyD: "right",
    Space: "flash",
  };

  window.addEventListener("keydown", (e) => {
    const action = KEY_MAP[e.code];
    if (action) {
      e.preventDefault(); // блокуємо прокрутку сторінки стрілками та пробілом
      if (action === "flash" && !e.repeat) tryFlash();
      else game.keys[action] = true;
    }
    if ((e.code === "Space" || e.code === "Enter") && game.dialogActive) {
      e.preventDefault();
      advanceDialog();
    }
    GameAudio.resume();
  });

  window.addEventListener("keyup", (e) => {
    const action = KEY_MAP[e.code];
    if (action && action !== "flash") game.keys[action] = false;
  });

  dialogBox.addEventListener("click", () => { if (game.dialogActive) advanceDialog(); });

  /* ===== Діалоги ===== */
  function showDialog(lines, onDone) {
    game.dialogQueue = lines.slice();
    game.dialogActive = true;
    game.paused = true;
    game._dialogDone = onDone || null;
    nextDialogLine();
  }

  function nextDialogLine() {
    const line = game.dialogQueue.shift();
    if (!line) {
      dialogBox.classList.add("hidden");
      game.dialogActive = false;
      game.paused = false;
      const cb = game._dialogDone;
      game._dialogDone = null;
      if (cb) cb();
      return;
    }
    dialogSpeaker.textContent = line.speaker;
    dialogText.textContent = line.text;
    dialogBox.classList.remove("hidden");
    GameAudio.blip();
  }

  function advanceDialog() {
    nextDialogLine();
  }

  /* ===== Спалах Світла ===== */
  function tryFlash() {
    if (game.paused || game.gameOver || game.victory) return;
    if (game.flash.active) return;
    if (game.dust < FLASH_COST) return;
    game.dust -= FLASH_COST;
    game.flash.active = true;
    game.flash.t = 0;
    game.flash.x = game.fairy.x;
    game.flash.y = game.fairy.y;
    GameAudio.lightFlash();
    updateHUD();

    /* Відштовхування та оглушення Тіней поруч */
    const sec = sectors[game.sector];
    sec.shadows.forEach((s) => {
      const pos = shadowPos(s);
      const d = Math.hypot(pos.x - game.flash.x, pos.y - game.flash.y);
      if (d < FLASH_RADIUS) {
        s.stunned = 2.2;
        const ang = Math.atan2(pos.y - game.flash.y, pos.x - game.flash.x);
        s.knockVx = Math.cos(ang) * 260;
        s.knockVy = Math.sin(ang) * 260;
      }
    });

    /* Частинки спалаху */
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 2 + Math.random() * 5;
      spawnParticle(game.flash.x, game.flash.y,
        Math.cos(a) * sp, Math.sin(a) * sp,
        "#fff6c8", 0.6 + Math.random() * 0.5, 3);
    }
  }

  /* ===== Частинки ===== */
  function spawnParticle(x, y, vx, vy, color, life, size) {
    game.particles.push({ x, y, vx, vy, color, life, maxLife: life, size });
  }

  function updateParticles(dt) {
    for (let i = game.particles.length - 1; i >= 0; i--) {
      const p = game.particles[i];
      p.x += p.vx * dt * 60;
      p.y += p.vy * dt * 60;
      p.vx *= 0.96;
      p.vy *= 0.96;
      p.life -= dt;
      if (p.life <= 0) game.particles.splice(i, 1);
    }
  }

  function drawParticles() {
    game.particles.forEach((p) => {
      const alpha = Math.max(p.life / p.maxLife, 0);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * alpha + 0.5, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
  }

  /* Феєрверк-салют */
  function launchFirework() {
    const x = 100 + Math.random() * (W - 200);
    const y = 80 + Math.random() * (H * 0.4);
    const hue = Math.floor(Math.random() * 360);
    for (let i = 0; i < 50; i++) {
      const a = (i / 50) * Math.PI * 2;
      const sp = 1.5 + Math.random() * 3.5;
      game.fireworks.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        color: `hsl(${hue}, 90%, 65%)`,
        life: 1.4 + Math.random() * 0.8,
        maxLife: 2.2,
        size: 2.5,
      });
    }
  }

  function updateFireworks(dt) {
    for (let i = game.fireworks.length - 1; i >= 0; i--) {
      const p = game.fireworks[i];
      p.x += p.vx * dt * 60;
      p.y += p.vy * dt * 60;
      p.vy += 0.03 * dt * 60; // гравітація
      p.vx *= 0.98;
      p.vy *= 0.98;
      p.life -= dt;
      if (p.life <= 0) game.fireworks.splice(i, 1);
    }
  }

  function drawFireworks() {
    game.fireworks.forEach((p) => {
      const alpha = Math.max(p.life / p.maxLife, 0);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
  }

  /* ===== Тіні ===== */
  function shadowPos(s) {
    const t = game.time * s.speed + s.phase;
    const off = Math.sin(t) * s.range;
    if (s.axis === "x") return { x: s.x + off, y: s.y };
    return { x: s.x, y: s.y + off };
  }

  function updateShadows(dt) {
    const sec = sectors[game.sector];
    sec.shadows.forEach((s) => {
      if (s.stunned > 0) {
        s.stunned -= dt;
        s.x += (s.knockVx || 0) * dt;
        s.y += (s.knockVy || 0) * dt;
        s.knockVx *= 0.9;
        s.knockVy *= 0.9;
        return;
      }
      /* Перевірка зіткнення з феєю */
      if (game.invuln <= 0 && !game.paused) {
        const pos = shadowPos(s);
        const d = Math.hypot(pos.x - game.fairy.x, pos.y - game.fairy.y);
        if (d < s.r + FAIRY_R) hitFairy(pos.x, pos.y);
      }
    });
  }

  /* ===== Пошкодження феї ===== */
  function hitFairy(fromX, fromY) {
    game.hearts -= 1;
    game.invuln = INVULN_TIME;
    GameAudio.hurt();
    updateHUD();

    /* Відкидання назад */
    const ang = Math.atan2(game.fairy.y - fromY, game.fairy.x - fromX);
    game.fairy.vx = Math.cos(ang) * KNOCKBACK_FORCE;
    game.fairy.vy = Math.sin(ang) * KNOCKBACK_FORCE;

    /* Червоні частинки */
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      spawnParticle(game.fairy.x, game.fairy.y,
        Math.cos(a) * 3, Math.sin(a) * 3, "#ff5577", 0.5, 3);
    }

    if (game.hearts <= 0) triggerGameOver();
  }

  function triggerGameOver() {
    game.gameOver = true;
    game.paused = true;
    gameOverTitle.textContent = "Світло згасло…";
    gameOverText.textContent = `Тіні забрали останнє тепло Іскри. Кристалів зібрано: ${game.crystalsCollected} з 5.`;
    gameOverEl.classList.remove("hidden");
  }

  /* ===== Збір кристалів ===== */
  function checkCrystals() {
    const sec = sectors[game.sector];
    sec.crystals.forEach((c) => {
      if (c.taken) return;
      const d = Math.hypot(c.x - game.fairy.x, c.y - game.fairy.y);
      if (d < FAIRY_R + 16) {
        c.taken = true;
        game.crystalsCollected += 1;
        GameAudio.crystalChime();
        updateHUD();
        for (let i = 0; i < 24; i++) {
          const a = Math.random() * Math.PI * 2;
          spawnParticle(c.x, c.y,
            Math.cos(a) * 2.5, Math.sin(a) * 2.5, "#7df9ff", 0.9, 3);
        }
        if (game.crystalsCollected === 5) {
          showDialog(WORLD.DIALOGS.allCrystals);
        } else if (game.dialogQueue.length === 0 && !game.dialogActive) {
          showDialog([WORLD.DIALOGS.crystalGet[0]]);
        }
      }
    });
  }

  /* ===== Світлячки ===== */
  function checkFireflies(dt) {
    const sec = sectors[game.sector];
    sec.fireflies.forEach((f) => {
      f.phase += dt;
      const fx = f.x + Math.sin(f.phase * 0.7) * 30;
      const fy = f.y + Math.cos(f.phase * 0.5) * 20;
      f.cx = fx; f.cy = fy;
      if (game.dust < MAX_DUST) {
        const d = Math.hypot(fx - game.fairy.x, fy - game.fairy.y);
        if (d < FAIRY_R + f.r + 6) {
          game.dust = Math.min(MAX_DUST, game.dust + 12 * dt * 60 / 60);
          if (Math.random() < 0.08) GameAudio.firefly();
          updateHUD();
        }
      }
    });
  }

  /* ===== Пастки з лози ===== */
  function checkVines() {
    if (game.invuln > 0 || game.paused) return;
    const sec = sectors[game.sector];
    sec.vines.forEach((v) => {
      const pulse = (Math.sin(game.time * (Math.PI * 2 / v.period) + v.phase) + 1) / 2;
      const active = pulse > 0.55;
      v.active = active;
      v.pulse = pulse;
      if (active) {
        const d = Math.hypot(v.x - game.fairy.x, v.y - game.fairy.y);
        if (d < v.r + FAIRY_R - 6) hitFairy(v.x, v.y);
      }
    });
  }

  /* ===== Перешкоди (стіни, колони) ===== */
  function collideObstacles() {
    const sec = sectors[game.sector];
    const f = game.fairy;

    sec.walls.forEach((w) => {
      const nx = Math.max(w.x, Math.min(f.x, w.x + w.w));
      const ny = Math.max(w.y, Math.min(f.y, w.y + w.h));
      const d = Math.hypot(f.x - nx, f.y - ny);
      if (d < FAIRY_R) {
        const ang = Math.atan2(f.y - ny, f.x - nx);
        f.x = nx + Math.cos(ang) * FAIRY_R;
        f.y = ny + Math.sin(ang) * FAIRY_R;
      }
    });

    sec.columns.forEach((c) => {
      const d = Math.hypot(f.x - c.x, f.y - c.y);
      const minD = c.r + FAIRY_R;
      if (d < minD && d > 0.01) {
        const ang = Math.atan2(f.y - c.y, f.x - c.x);
        f.x = c.x + Math.cos(ang) * minD;
        f.y = c.y + Math.sin(ang) * minD;
      }
    });

    /* Дерево в безпечній зоні */
    if (sec.tree) {
      const t = sec.tree;
      const d = Math.hypot(f.x - t.x, f.y - t.y);
      const minD = t.r * 0.55 + FAIRY_R;
      if (d < minD && d > 0.01) {
        const ang = Math.atan2(f.y - t.y, f.x - t.x);
        f.x = t.x + Math.cos(ang) * minD;
        f.y = t.y + Math.sin(ang) * minD;
      }
    }
  }

  /* ===== Вівтар: повернення кристалів ===== */
  function checkAltar() {
    const sec = sectors["0,0"];
    if (game.sector !== "0,0" || !sec.tree) return;
    if (game.crystalsCollected > game.crystalsOnAltar && game.crystalsCollected > 0) {
      const t = sec.tree;
      const d = Math.hypot(game.fairy.x - t.x, game.fairy.y - t.y);
      if (d < t.r + 60) {
        game.crystalsOnAltar = game.crystalsCollected;
        GameAudio.crystalChime();
        updateHUD();
        for (let i = 0; i < 30; i++) {
          const a = Math.random() * Math.PI * 2;
          spawnParticle(t.x, t.y - 60,
            Math.cos(a) * 3, Math.sin(a) * 3 - 1, "#ffd76a", 1.2, 3);
        }
        if (game.crystalsOnAltar === 5) triggerVictory();
      }
    }
  }

  function triggerVictory() {
    game.victory = true;
    game.paused = true;
    GameAudio.fanfare();
    victoryEl.classList.remove("hidden");
    /* Початковий салют */
    for (let i = 0; i < 6; i++) setTimeout(launchFirework, i * 350);
    game.fireworkInterval = setInterval(launchFirework, 600);
  }

  /* ===== Переходи між секторами ===== */
  function checkSectorTransition() {
    if (game.transition) return;
    const f = game.fairy;
    let next = null;
    let entrySide = null;

    if (f.x < -MARGIN)      { next = shiftSector(-1, 0); entrySide = "right"; }
    else if (f.x > W + MARGIN) { next = shiftSector(1, 0); entrySide = "left"; }
    else if (f.y < -MARGIN) { next = shiftSector(0, -1); entrySide = "bottom"; }
    else if (f.y > H + MARGIN) { next = shiftSector(0, 1); entrySide = "top"; }

    if (next) {
      const [dx, dy] = next;
      const cur = game.sector.split(",").map(Number);
      const nx = cur[0] + dx;
      const ny = cur[1] + dy;
      const key = `${nx},${ny}`;
      if (sectors[key]) {
        game.transition = { t: 0, phase: "out", nextKey: key, entrySide };
        GameAudio.whoosh();
      } else {
        /* Повернення до меж екрана, якщо сектора немає */
        if (f.x < 0) f.x = 0;
        if (f.x > W) f.x = W;
        if (f.y < 0) f.y = 0;
        if (f.y > H) f.y = H;
      }
    }
  }

  function shiftSector(dx, dy) { return [dx, dy]; }

  function applyTransition(dt) {
    const tr = game.transition;
    if (!tr) return;
    tr.t += dt;
    if (tr.phase === "out" && tr.t >= 0.35) {
      /* Перемикаємо сектор */
      game.sector = tr.nextKey;
      game.visitedSectors.add(tr.nextKey);
      const f = game.fairy;
      const side = tr.entrySide;
      if (side === "left")  { f.x = -FAIRY_R - 4; f.y = Math.max(60, Math.min(H - 60, f.y)); }
      if (side === "right") { f.x = W + FAIRY_R + 4; f.y = Math.max(60, Math.min(H - 60, f.y)); }
      if (side === "top")   { f.y = -FAIRY_R - 4; f.x = Math.max(60, Math.min(W - 60, f.x)); }
      if (side === "bottom"){ f.y = H + FAIRY_R + 4; f.x = Math.max(60, Math.min(W - 60, f.x)); }
      f.vx = 0; f.vy = 0;
      sectorNameEl.textContent = sectors[game.sector].name;
      tr.phase = "in";
      tr.t = 0;
      /* Діалог при першому відвідуванні */
      const sec = sectors[game.sector];
      if (!game.visitedSectors.has("dlg-" + game.sector) && sec.entryDialog && WORLD.DIALOGS[sec.entryDialog]) {
        game.visitedSectors.add("dlg-" + game.sector);
        showDialog(WORLD.DIALOGS[sec.entryDialog]);
      }
    } else if (tr.phase === "in" && tr.t >= 0.35) {
      game.transition = null;
    }
  }

  function transitionAlpha() {
    const tr = game.transition;
    if (!tr) return 0;
    return tr.phase === "out" ? tr.t / 0.35 : 1 - tr.t / 0.35;
  }

  /* ===== Рух феї ===== */
  function updateFairy(dt) {
    const f = game.fairy;
    const k = game.keys;
    let ax = 0, ay = 0;
    if (k.left) ax -= 1;
    if (k.right) ax += 1;
    if (k.up) ay -= 1;
    if (k.down) ay += 1;

    if (ax !== 0 || ay !== 0) {
      const len = Math.hypot(ax, ay);
      ax /= len; ay /= len;
      f.vx += ax * 0.55;
      f.vy += ay * 0.55;
      f.angle = Math.atan2(ay, ax);
    }

    /* Тертя */
    f.vx *= 0.88;
    f.vy *= 0.88;

    /* Обмеження швидкості */
    const sp = Math.hypot(f.vx, f.vy);
    const maxSp = FAIRY_SPEED * 1.6;
    if (sp > maxSp) {
      f.vx = (f.vx / sp) * maxSp;
      f.vy = (f.vy / sp) * maxSp;
    }

    f.x += f.vx * dt * 60;
    f.y += f.vy * dt * 60;

    /* Шлейф блискучих частинок */
    if (sp > 0.6 && Math.random() < 0.55) {
      spawnParticle(
        f.x - Math.cos(f.angle) * 10 + (Math.random() - 0.5) * 6,
        f.y - Math.sin(f.angle) * 10 + (Math.random() - 0.5) * 6,
        -f.vx * 0.15 + (Math.random() - 0.5),
        -f.vy * 0.15 + (Math.random() - 0.5),
        Math.random() < 0.5 ? "#ffe9a8" : "#c9a8ff",
        0.5 + Math.random() * 0.4, 2.2
      );
    }

    collideObstacles();
  }

  /* ===== Малювання ===== */
  function drawBackground() {
    const sec = sectors[game.sector];
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, sec.bgTop);
    grad.addColorStop(1, sec.bgBottom);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    /* Амбиентне світіння */
    const rg = ctx.createRadialGradient(W / 2, H / 2, 50, W / 2, H / 2, W * 0.7);
    rg.addColorStop(0, sec.ambient);
    rg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, H);

    /* Зорі/спори на тлі */
    ctx.fillStyle = "rgba(200, 180, 255, 0.25)";
    for (let i = 0; i < 40; i++) {
      const sx = (i * 197.3) % W;
      const sy = (i * 313.7) % H;
      const tw = 0.5 + 0.5 * Math.sin(game.time * 2 + i);
      ctx.globalAlpha = 0.12 + tw * 0.18;
      ctx.beginPath();
      ctx.arc(sx, sy, 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawLilypads() {
    const sec = sectors[game.sector];
    sec.lilypads.forEach((p) => {
      ctx.fillStyle = "rgba(40, 90, 60, 0.85)";
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, p.r, p.r * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(60, 120, 80, 0.9)";
      ctx.beginPath();
      ctx.ellipse(p.x - 3, p.y - 3, p.r * 0.7, p.r * 0.4, 0, 0, Math.PI * 2);
      ctx.fill();
      /* Розріз латаття */
      ctx.strokeStyle = "rgba(10, 30, 20, 0.9)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + p.r, p.y);
      ctx.stroke();
    });
  }

  function drawWalls() {
    const sec = sectors[game.sector];
    sec.walls.forEach((w) => {
      const grad = ctx.createLinearGradient(w.x, w.y, w.x + w.w, w.y + w.h);
      grad.addColorStop(0, "#3d2466");
      grad.addColorStop(1, "#1e1038");
      ctx.fillStyle = grad;
      ctx.fillRect(w.x, w.y, w.w, w.h);
      ctx.strokeStyle = "rgba(170, 120, 255, 0.5)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(w.x, w.y, w.w, w.h);
      /* Кришталеві вкраплення */
      ctx.fillStyle = "rgba(200, 160, 255, 0.35)";
      const count = Math.max(2, Math.floor((w.w * w.h) / 9000));
      for (let i = 0; i < count; i++) {
        const cx = w.x + ((i * 73) % w.w);
        const cy = w.y + ((i * 41) % w.h);
        ctx.beginPath();
        ctx.arc(cx, cy, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  function drawColumns() {
    const sec = sectors[game.sector];
    sec.columns.forEach((c) => {
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.beginPath();
      ctx.ellipse(c.x + 6, c.y + 8, c.r, c.r * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
      const grad = ctx.createRadialGradient(c.x - c.r * 0.3, c.y - c.r * 0.3, 4, c.x, c.y, c.r);
      grad.addColorStop(0, "#8a7a68");
      grad.addColorStop(1, "#4a3f34");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(30, 22, 16, 0.8)";
      ctx.lineWidth = 2;
      ctx.stroke();
    });
  }

  function drawVines() {
    const sec = sectors[game.sector];
    sec.vines.forEach((v) => {
      const pulse = v.pulse !== undefined ? v.pulse : 0.5;
      const active = v.active;
      const r = v.r * (0.7 + pulse * 0.5);
      const grad = ctx.createRadialGradient(v.x, v.y, 4, v.x, v.y, r);
      if (active) {
        grad.addColorStop(0, "rgba(90, 20, 60, 0.9)");
        grad.addColorStop(0.7, "rgba(50, 10, 40, 0.6)");
        grad.addColorStop(1, "rgba(30, 5, 25, 0)");
      } else {
        grad.addColorStop(0, "rgba(40, 30, 20, 0.5)");
        grad.addColorStop(1, "rgba(20, 15, 10, 0)");
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(v.x, v.y, r, 0, Math.PI * 2);
      ctx.fill();
      /* Лозяні «щупальця» */
      ctx.strokeStyle = active ? "rgba(160, 40, 100, 0.8)" : "rgba(70, 50, 35, 0.5)";
      ctx.lineWidth = 2.5;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + game.time * 0.4;
        ctx.beginPath();
        ctx.moveTo(v.x, v.y);
        ctx.quadraticCurveTo(
          v.x + Math.cos(a) * r * 0.6, v.y + Math.sin(a) * r * 0.6,
          v.x + Math.cos(a + 0.4) * r, v.y + Math.sin(a + 0.4) * r
        );
        ctx.stroke();
      }
    });
  }

  function drawTree() {
    const sec = sectors["0,0"];
    if (game.sector !== "0,0" || !sec.tree) return;
    const t = sec.tree;

    /* Світіння дерева залежить від кристалів на вівтарі */
    const glow = 0.25 + (game.crystalsOnAltar / 5) * 0.75;
    const rg = ctx.createRadialGradient(t.x, t.y, 10, t.x, t.y, t.r * 2.4);
    rg.addColorStop(0, `rgba(255, 240, 180, ${0.5 * glow})`);
    rg.addColorStop(0.5, `rgba(200, 255, 200, ${0.18 * glow})`);
    rg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(t.x, t.y, t.r * 2.4, 0, Math.PI * 2);
    ctx.fill();

    /* Стовбур */
    ctx.fillStyle = "#4a3526";
    ctx.beginPath();
    ctx.ellipse(t.x, t.y + 30, t.r * 0.32, t.r * 0.75, 0, 0, Math.PI * 2);
    ctx.fill();

    /* Крона */
    const crownGrad = ctx.createRadialGradient(t.x - 20, t.y - 40, 10, t.x, t.y - 30, t.r);
    crownGrad.addColorStop(0, `rgba(140, 255, 170, ${0.5 + glow * 0.4})`);
    crownGrad.addColorStop(0.6, `rgba(60, 160, 100, ${0.4 + glow * 0.3})`);
    crownGrad.addColorStop(1, "rgba(20, 60, 40, 0.85)");
    ctx.fillStyle = crownGrad;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(t.x + Math.cos(a) * t.r * 0.42, t.y - 30 + Math.sin(a) * t.r * 0.32, t.r * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(t.x, t.y - 30, t.r * 0.7, 0, Math.PI * 2);
    ctx.fill();

    /* Слоти для кристалів */
    sec.crystalSlots.forEach((slot, i) => {
      const filled = i < game.crystalsOnAltar;
      ctx.beginPath();
      ctx.arc(slot.x, slot.y, 11, 0, Math.PI * 2);
      ctx.fillStyle = filled ? "rgba(125, 249, 255, 0.95)" : "rgba(20, 30, 25, 0.8)";
      if (filled) {
        ctx.shadowColor = "#7df9ff";
        ctx.shadowBlur = 16;
      }
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = filled ? "#bffcff" : "rgba(120, 150, 130, 0.5)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      if (filled) {
        /* Міні-кristал усередині слота */
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.moveTo(slot.x, slot.y - 6);
        ctx.lineTo(slot.x + 4, slot.y);
        ctx.lineTo(slot.x, slot.y + 6);
        ctx.lineTo(slot.x - 4, slot.y);
        ctx.closePath();
        ctx.fill();
      }
    });
  }

  function drawCrystals() {
    const sec = sectors[game.sector];
    sec.crystals.forEach((c) => {
      if (c.taken) return;
      const bob = Math.sin(game.time * 2.5 + c.x) * 6;
      const y = c.y + bob;
      /* Світіння */
      const rg = ctx.createRadialGradient(c.x, y, 2, c.x, y, 34);
      rg.addColorStop(0, "rgba(125, 249, 255, 0.65)");
      rg.addColorStop(1, "rgba(125, 249, 255, 0)");
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(c.x, y, 34, 0, Math.PI * 2);
      ctx.fill();
      /* Кристал */
      ctx.save();
      ctx.translate(c.x, y);
      ctx.rotate(Math.sin(game.time * 1.5 + c.x) * 0.2);
      ctx.fillStyle = "#7df9ff";
      ctx.shadowColor = "#7df9ff";
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.moveTo(0, -14);
      ctx.lineTo(9, -4);
      ctx.lineTo(6, 12);
      ctx.lineTo(-6, 12);
      ctx.lineTo(-9, -4);
      ctx.closePath();
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "rgba(255,255,255,0.7)";
      ctx.beginPath();
      ctx.moveTo(0, -14);
      ctx.lineTo(9, -4);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    });
  }

  function drawFireflies() {
    const sec = sectors[game.sector];
    sec.fireflies.forEach((f) => {
      const fx = f.cx !== undefined ? f.cx : f.x;
      const fy = f.cy !== undefined ? f.cy : f.y;
      const blink = 0.5 + 0.5 * Math.sin(f.phase * 3);
      const rg = ctx.createRadialGradient(fx, fy, 1, fx, fy, f.r * 3);
      rg.addColorStop(0, `rgba(230, 255, 140, ${0.7 * blink})`);
      rg.addColorStop(1, "rgba(230, 255, 140, 0)");
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(fx, fy, f.r * 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(255, 255, 200, ${0.4 + blink * 0.6})`;
      ctx.beginPath();
      ctx.arc(fx, fy, f.r * 0.55, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  function drawShadows() {
    const sec = sectors[game.sector];
    sec.shadows.forEach((s) => {
      const pos = shadowPos(s);
      const stunned = s.stunned > 0;
      /* Тіло тіні */
      const rg = ctx.createRadialGradient(pos.x, pos.y, 2, pos.x, pos.y, s.r * 1.8);
      if (stunned) {
        rg.addColorStop(0, "rgba(120, 120, 160, 0.7)");
        rg.addColorStop(1, "rgba(60, 60, 100, 0)");
      } else {
        rg.addColorStop(0, "rgba(20, 5, 35, 0.95)");
        rg.addColorStop(0.6, "rgba(40, 10, 70, 0.7)");
        rg.addColorStop(1, "rgba(20, 5, 35, 0)");
      }
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, s.r * 1.8, 0, Math.PI * 2);
      ctx.fill();
      /* Тіло */
      ctx.fillStyle = stunned ? "#4a4a6a" : "#160a26";
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, s.r * 0.7, 0, Math.PI * 2);
      ctx.fill();
      /* Очі */
      if (!stunned) {
        ctx.fillStyle = "#c86bff";
        ctx.shadowColor = "#c86bff";
        ctx.shadowBlur = 6;
        ctx.beginPath();
        ctx.arc(pos.x - 5, pos.y - 3, 2.4, 0, Math.PI * 2);
        ctx.arc(pos.x + 5, pos.y - 3, 2.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      } else {
        /* Зірочки оглушення */
        ctx.fillStyle = "#ffe9a8";
        for (let i = 0; i < 3; i++) {
          const a = game.time * 4 + (i / 3) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(pos.x + Math.cos(a) * 14, pos.y - s.r - 8 + Math.sin(a) * 4, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    });
  }

  function drawFairy() {
    const f = game.fairy;
    const blink = game.invuln > 0 && Math.floor(game.invuln * 10) % 2 === 0;

    /* М'яке радіальне світіння */
    const rg = ctx.createRadialGradient(f.x, f.y, 2, f.x, f.y, 46);
    rg.addColorStop(0, "rgba(255, 240, 180, 0.5)");
    rg.addColorStop(0.5, "rgba(255, 220, 130, 0.18)");
    rg.addColorStop(1, "rgba(255, 220, 130, 0)");
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(f.x, f.y, 46, 0, Math.PI * 2);
    ctx.fill();

    if (blink) return;

    ctx.save();
    ctx.translate(f.x, f.y);
    ctx.rotate(f.angle + Math.PI / 2);

    /* Крила */
    const wingFlap = Math.sin(game.time * 30) * 0.5 + 0.5;
    ctx.fillStyle = `rgba(200, 230, 255, ${0.35 + wingFlap * 0.35})`;
    ctx.beginPath();
    ctx.ellipse(-9, -4, 10, 5, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(9, -4, 10, 5, 0.5, 0, Math.PI * 2);
    ctx.fill();

    /* Тіло */
    const bodyGrad = ctx.createLinearGradient(0, -12, 0, 12);
    bodyGrad.addColorStop(0, "#ffe9a8");
    bodyGrad.addColorStop(1, "#ffb347");
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, 6, 11, 0, 0, Math.PI * 2);
    ctx.fill();

    /* Голова */
    ctx.fillStyle = "#ffe9c8";
    ctx.beginPath();
    ctx.arc(0, -10, 5.5, 0, Math.PI * 2);
    ctx.fill();

    /* Волосся-світлячок */
    ctx.fillStyle = "#ffd76a";
    ctx.beginPath();
    ctx.arc(0, -13, 4, Math.PI, 0);
    ctx.fill();

    ctx.restore();
  }

  function drawFlash() {
    if (!game.flash.active) return;
    const p = game.flash.t / FLASH_DURATION;
    const r = p * FLASH_RADIUS;
    const alpha = 1 - p;
    const rg = ctx.createRadialGradient(game.flash.x, game.flash.y, r * 0.6, game.flash.x, game.flash.y, r);
    rg.addColorStop(0, `rgba(255, 250, 220, 0)`);
    rg.addColorStop(0.8, `rgba(255, 240, 170, ${alpha * 0.5})`);
    rg.addColorStop(1, `rgba(255, 255, 230, ${alpha * 0.85})`);
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(game.flash.x, game.flash.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `rgba(255, 255, 220, ${alpha})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(game.flash.x, game.flash.y, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  function drawTransitionOverlay() {
    const a = transitionAlpha();
    if (a <= 0) return;
    ctx.fillStyle = `rgba(5, 3, 10, ${a})`;
    ctx.fillRect(0, 0, W, H);
  }

  /* ===== HUD ===== */
  function updateHUD() {
    let heartsHtml = "";
    for (let i = 0; i < MAX_HEARTS; i++) {
      heartsHtml += i < game.hearts
        ? '<span class="heart-full">♥</span>'
        : '<span class="heart-empty">♥</span>';
    }
    heartsEl.innerHTML = heartsHtml;

    const pct = Math.round(game.dust);
    dustFillEl.style.width = pct + "%";
    dustPercentEl.textContent = pct + "%";

    let crystalsHtml = "";
    for (let i = 0; i < 5; i++) {
      crystalsHtml += i < game.crystalsOnAltar
        ? '<span class="crystal-got">◆</span>'
        : '<span class="crystal-missing">◆</span>';
    }
    crystalsEl.innerHTML = crystalsHtml;
    crystalsEl.title = `Зібрано: ${game.crystalsCollected}/5, на вівтарі: ${game.crystalsOnAltar}/5`;
  }

  /* ===== Перезапуск ===== */
  function resetGame() {
    sectors = freshSectors();
    game.sector = "0,0";
    game.fairy = { x: W / 2, y: H / 2 + 140, vx: 0, vy: 0, angle: -Math.PI / 2 };
    game.hearts = MAX_HEARTS;
    game.dust = MAX_DUST;
    game.crystalsCollected = 0;
    game.crystalsOnAltar = 0;
    game.invuln = 0;
    game.flash = { active: false, t: 0, x: 0, y: 0 };
    game.particles = [];
    game.fireworks = [];
    game.keys = {};
    game.dialogQueue = [];
    game.dialogActive = false;
    game.paused = false;
    game.gameOver = false;
    game.victory = false;
    game.time = 0;
    game.transition = null;
    game.visitedSectors = new Set(["0,0"]);
    if (game.fireworkInterval) clearInterval(game.fireworkInterval);
    gameOverEl.classList.add("hidden");
    victoryEl.classList.add("hidden");
    dialogBox.classList.add("hidden");
    sectorNameEl.textContent = sectors["0,0"].name;
    updateHUD();
    showDialog(WORLD.DIALOGS.intro);
  }

  restartBtn.addEventListener("click", resetGame);
  victoryRestartBtn.addEventListener("click", resetGame);

  /* ===== Головний цикл ===== */
  let lastTime = performance.now();

  function loop(now) {
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    game.time += dt;

    if (!game.paused && !game.gameOver && !game.victory) {
      updateFairy(dt);
      updateShadows(dt);
      checkVines();
      checkCrystals();
      checkFireflies(dt);
      checkAltar();
      checkSectorTransition();
      applyTransition(dt);

      if (game.invuln > 0) game.invuln -= dt;
      if (game.flash.active) {
        game.flash.t += dt;
        if (game.flash.t >= FLASH_DURATION) game.flash.active = false;
      }
    }

    updateParticles(dt);
    updateFireworks(dt);
    if (game.victory && Math.random() < dt * 0.8) launchFirework();

    /* ===== Рендер ===== */
    drawBackground();
    drawLilypads();
    drawWalls();
    drawColumns();
    drawVines();
    drawTree();
    drawCrystals();
    drawFireflies();
    drawShadows();
    drawParticles();
    drawFireworks();
    drawFairy();
    drawFlash();
    drawTransitionOverlay();

    requestAnimationFrame(loop);
  }

  /* ===== Старт ===== */
  updateHUD();
  sectorNameEl.textContent = sectors["0,0"].name;
  showDialog(WORLD.DIALOGS.intro);
  requestAnimationFrame(loop);
})();
