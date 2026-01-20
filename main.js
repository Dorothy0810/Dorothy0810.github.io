const canvas = document.getElementById("game-canvas");
const ctx = canvas.getContext("2d");

const scoreValueEl = document.getElementById("score-value");
const bestValueEl = document.getElementById("best-value");
const startButton = document.getElementById("start-button");
const hintText = document.getElementById("hint-text");
const toastEl = document.getElementById("toast");
const musicToggleButton = document.getElementById("music-toggle");

let pixelRatio = window.devicePixelRatio || 1;
let width = 0;
let height = 0;

const GAME_STATE = {
  Idle: "idle",
  Running: "running",
  Over: "over",
};

const BUBBLE_TYPE = {
  Good: "good",
  Bad: "bad",
  Noise: "noise",
};

let gameState = GAME_STATE.Idle;
let bird;
let bubbles = [];
let particles = [];
let floatingTexts = [];
let bgParticles = [];
let soulBird = null;
let score = 0;

const MAX_HP = 3;
let hp = MAX_HP;
let calmStreak = 0;
let filterStreak = 0;

let bestScore = Number(localStorage.getItem("bird_best_score") || "0");
bestValueEl.textContent = String(bestScore);

const SPAWN_BASE_INTERVAL = 1000;
const SPAWN_MIN_INTERVAL = 550;

let slowMotionTimer = 0;
let megaShieldTimer = 0;

let bgm;
let bgmEnabled = true;
let bgmStarted = false;

let lastTime = 0;
let spawnTimer = 0;

const birdImage = new Image();
let birdImageLoaded = false;
birdImage.src = "./bird.png";
birdImage.onload = function () {
  birdImageLoaded = true;
};

const soulBirdImage = new Image();
let soulBirdImageLoaded = false;
soulBirdImage.src = "./only_bird.png";
soulBirdImage.onload = function () {
  soulBirdImageLoaded = true;
};

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  pixelRatio = window.devicePixelRatio || 1;
  width = rect.width;
  height = rect.height;
  canvas.width = width * pixelRatio;
  canvas.height = height * pixelRatio;
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  initBgParticles();
}

window.addEventListener("resize", resizeCanvas);

const manboAudio = new Audio("./manbo.mp3");
let lastManboTime = 0;
const MANBO_COOLDOWN = 100; // ms

function playManbo() {
  if (!bgmEnabled) {
    return;
  }
  const now = performance.now();
  if (now - lastManboTime < MANBO_COOLDOWN) {
    return;
  }
  
  // Try to play without cloning if possible, or limit cloning frequency
  // Using cloneNode can be heavy if called too frequently
  // For safety, we use a try-catch block
  try {
    const sound = manboAudio.cloneNode();
    sound.volume = 0.8;
    sound.play().catch(() => {});
    lastManboTime = now;
  } catch (e) {
    console.error("Audio play failed", e);
  }
}

function initBgm() {
  if (bgm) {
    return;
  }
  bgm = new Audio("./bgm.mp3");
  bgm.loop = true;
  bgm.volume = 0.3;
}

function updateMusicButtonUi() {
  if (!musicToggleButton) {
    return;
  }
  if (bgmEnabled) {
    musicToggleButton.classList.remove("off");
    musicToggleButton.textContent = "♫";
  } else {
    musicToggleButton.classList.add("off");
    musicToggleButton.textContent = "✕";
  }
}

async function ensureBgmPlaying() {
  if (!bgmEnabled) {
    return;
  }
  if (!bgm) {
    initBgm();
  }
  if (!bgm) {
    return;
  }
  try {
    await bgm.play();
    bgmStarted = true;
  } catch (e) {}
}

function initBgParticles() {
  bgParticles = [];
  const count = 12;
  for (let i = 0; i < count; i++) {
    bgParticles.push({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 20 + Math.random() * 60,
      vx: (Math.random() - 0.5) * 10,
      vy: (Math.random() - 0.5) * 10,
      alpha: 0.1 + Math.random() * 0.15,
    });
  }
}

class Bird {
  constructor() {
    this.reset();
  }

  reset() {
    this.x = width * 0.5;
    this.y = height * 0.5;
    this.radius = Math.min(width, height) * 0.14;
    this.time = 0;
    this.shieldActive = false;
    this.shieldTimer = 0;
    this.shieldCooldownTimer = 0;
    this.lastRenderY = this.y;
  }

  activateShield() {
    if (this.shieldCooldownTimer <= 0) {
      this.shieldActive = true;
      this.shieldTimer = 0.6;
      this.shieldCooldownTimer = 0.6;
      spawnShieldBurst(this.x, this.lastRenderY, this.radius);
    }
  }

  update(dt) {
    this.time += dt;
    const bob = Math.sin(this.time * 2) * this.radius * 0.06;
    this.lastRenderY = this.y + bob;

    if (this.shieldActive) {
      this.shieldTimer -= dt;
      if (this.shieldTimer <= 0) {
        this.shieldActive = false;
      }
    }

    if (this.shieldCooldownTimer > 0) {
      this.shieldCooldownTimer -= dt;
      if (this.shieldCooldownTimer < 0) {
        this.shieldCooldownTimer = 0;
      }
    }
  }

  draw(ctx) {
    const r = this.radius;
    ctx.save();
    ctx.translate(this.x, this.lastRenderY);
    const scale = 0.96 + Math.sin(this.time * 2) * 0.03;
    ctx.scale(scale, scale);

    ctx.fillStyle = "rgba(255,255,255,0.96)";
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "rgba(0,0,0,0.06)";
    ctx.lineWidth = r * 0.07;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2);
    ctx.stroke();

    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.8, 0, Math.PI * 2);
    ctx.clip();

    // Only draw bird inside if game is not over (or soul hasn't left)
    // Actually user says: "death -> hide bird.png from center, show only_bird.png moving away"
    // So if gameState is Over, we hide the internal image.
    if (gameState !== GAME_STATE.Over) {
      if (birdImageLoaded && birdImage.width > 0 && birdImage.height > 0) {
        const aspect = birdImage.width / birdImage.height;
        const targetHeight = r * 1.5;
        const targetWidth = targetHeight * aspect;
        ctx.drawImage(
          birdImage,
          -targetWidth / 2,
          -targetHeight / 2,
          targetWidth,
          targetHeight
        );
      } else {
        ctx.fillStyle = "#5ec5ff";
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();

    if (this.shieldActive || megaShieldTimer > 0) {
      drawShield(ctx, r, 1);
    }

    ctx.restore();
  }
}

class Bubble {
  constructor(x, y, vx, vy, type, text) {
    this.x = x;
    this.y = y;
    this.vx = vx;
    this.vy = vy;
    this.type = type;
    this.text = text;
    this.radius = Math.min(width, height) * 0.06;
  }

  update(dt) {
    this.x += this.vx * dt;
    this.y += this.vy * dt;
  }

  isFarAway() {
    const dx = this.x - width * 0.5;
    const dy = this.y - height * 0.5;
    const limit = Math.max(width, height) + 120;
    return Math.hypot(dx, dy) > limit;
  }

  draw(ctx) {
    ctx.save();
    ctx.translate(this.x, this.y);
    const r = this.radius;

    let fill;
    let stroke;
    let textColor;

    if (this.isItem) {
      fill = "rgba(255, 248, 225, 0.98)";
      stroke = "#ffb300";
      textColor = "#ff6f00";
    } else if (this.type === BUBBLE_TYPE.Good) {
      fill = "rgba(255,255,255,0.96)";
      stroke = "#4caf50";
      textColor = "#2e7d32";
    } else if (this.type === BUBBLE_TYPE.Bad) {
      fill = "rgba(20,20,20,0.9)";
      stroke = "#ff5252";
      textColor = "#ffffff";
    } else {
      fill = "rgba(255,255,255,0.9)";
      stroke = "#90a4ae";
      textColor = "#37474f";
    }

    const baseWidth = r * 3.2;
    const baseHeight = r * 1.9;
    let bubbleWidth = baseWidth;
    let bubbleHeight = baseHeight;
    let lines = null;
    let lineHeight = 0;
    const paddingX = r * 0.6;
    const paddingY = r * 0.4;

    if (!this.isItem) {
      const fontSize = Math.floor(r * 0.9);
      ctx.font = fontSize + "px system-ui";
      const maxTextWidth = Math.min(width * 0.6, r * 6);
      const wrapped = wrapTextLines(ctx, this.text, maxTextWidth);
      lines = wrapped.lines;
      lineHeight = fontSize * 1.05;
      const contentWidth = wrapped.maxLineWidth;
      const contentHeight = lineHeight * lines.length;
      bubbleWidth = Math.max(baseWidth, contentWidth + paddingX * 2);
      bubbleHeight = Math.max(baseHeight, contentHeight + paddingY * 2);
    }

    ctx.fillStyle = fill;
    const radius = Math.min(r * 0.6, bubbleHeight / 2, bubbleWidth / 2);
    roundRect(
      ctx,
      -bubbleWidth / 2,
      -bubbleHeight / 2,
      bubbleWidth,
      bubbleHeight,
      radius
    );
    ctx.fill();

    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.stroke();

    if (this.isItem) {
      if (this.text === "♥") {
        const hr = r * 0.6;
        ctx.fillStyle = "#ff6b81";
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(-hr * 0.4, -hr * 0.1, hr * 0.4, Math.PI, 0);
        ctx.arc(hr * 0.4, -hr * 0.1, hr * 0.4, Math.PI, 0);
        ctx.lineTo(0, hr * 0.9);
        ctx.fill();
      } else if (this.text === "慢一点") {
        ctx.strokeStyle = textColor;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-r * 0.7, 0);
        ctx.lineTo(r * 0.2, 0);
        ctx.moveTo(-r * 0.2, -r * 0.4);
        ctx.lineTo(r * 0.7, -r * 0.4);
        ctx.moveTo(-r * 0.2, r * 0.4);
        ctx.lineTo(r * 0.7, r * 0.4);
        ctx.stroke();
      } else if (this.text === "全屏护盾") {
        ctx.strokeStyle = textColor;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.45, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = textColor;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const startY = -bubbleHeight / 2 + paddingY + lineHeight * 0.5;
      for (let i = 0; i < lines.length; i++) {
        const y = startY + i * lineHeight;
        ctx.fillText(lines[i], 0, y);
      }
    }

    ctx.restore();
  }
}

class Particle {
  constructor(x, y, vx, vy, color, life, size) {
    this.x = x;
    this.y = y;
    this.vx = vx;
    this.vy = vy;
    this.color = color;
    this.life = life;
    this.maxLife = life;
    this.size = size;
  }

  update(dt) {
    this.life -= dt * 1000;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
  }

  isDead() {
    return this.life <= 0;
  }

  draw(ctx) {
    const t = Math.max(this.life / this.maxLife, 0);
    ctx.globalAlpha = t;
    ctx.fillStyle = this.color;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

class Shockwave {
  constructor(x, y) {
    this.x = x;
    this.y = y;
    this.life = 0.5; // seconds
    this.maxLife = 0.5;
    this.r = 10;
  }

  update(dt) {
    this.life -= dt;
    this.r += dt * 400;
  }

  isDead() {
    return this.life <= 0;
  }

  draw(ctx) {
    const t = Math.max(this.life / this.maxLife, 0);
    ctx.save();
    ctx.globalAlpha = t;
    ctx.strokeStyle = "rgba(144, 202, 249, 0.8)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

class FloatingText {
  constructor(x, y, text) {
    this.x = x;
    this.y = y;
    this.text = text;
    this.life = 0.8;
    this.maxLife = 0.8;
    this.vy = -60;
  }

  update(dt) {
    this.life -= dt;
    this.y += this.vy * dt;
  }

  isDead() {
    return this.life <= 0;
  }

  draw(ctx) {
    const t = Math.max(this.life / this.maxLife, 0);
    ctx.save();
    ctx.globalAlpha = t;
    ctx.fillStyle = "#ffeb3b";
    ctx.font = "bold 24px system-ui";
    ctx.strokeStyle = "#f57f17";
    ctx.lineWidth = 3;
    ctx.strokeText(this.text, this.x, this.y);
    ctx.fillText(this.text, this.x, this.y);
    ctx.restore();
  }
}

function drawShield(ctx, r, intensity) {
  const radius = r * (1.15 + 0.1 * intensity);
  const gradient = ctx.createRadialGradient(0, 0, radius * 0.3, 0, 0, radius);
  gradient.addColorStop(0, "rgba(135,206,250,0.3)");
  gradient.addColorStop(1, "rgba(135,206,250,0)");
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "rgba(64,158,255,0.9)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();
}

function spawnShieldBurst(x, y, r) {
  particles.push(new Shockwave(x, y));

  for (let i = 0; i < 20; i++) {
    const angle = (Math.PI * 2 * i) / 20;
    const speed = 220 + Math.random() * 80;
    const vx = Math.cos(angle) * speed;
    const vy = Math.sin(angle) * speed;
    particles.push(
      new Particle(
        x,
        y,
        vx,
        vy,
        "rgba(144,202,249,1)",
        350 + Math.random() * 250,
        2 + Math.random() * 2
      )
    );
  }
}

function spawnFloatingText(text) {
  const angle = Math.random() * Math.PI * 2;
  const dist = bird.radius * 1.5;
  const x = bird.x + Math.cos(angle) * dist;
  const y = bird.lastRenderY + Math.sin(angle) * dist;
  floatingTexts.push(new FloatingText(x, y, text));
}

const GOOD_TEXTS = [
  "今天能撑住就很厉害了",
  "领导不夸我我夸你",
  "工资不高但你真的尽力了",
  "这个活没你真干不完",
  "比昨天的你又强一点",
  "别急慢慢来已经在进步",
  "你不是一个人在加班",
  "为了生活能坚持就很牛",
  "下班还能笑算赢一半",
  "情绪稳定已经是顶级能力",
];
const BAD_TEXTS = [
  "ddl快到了人还在摸鱼",
  "领导在群里@的就是你",
  "朝九晚九还想躺平",
  "绩效问心无愧吗",
  "加班不多话倒挺多",
  "嘴上想辞职手上没动作",
  "恋爱想要稳定钱包不稳定",
  "再这样项目黄了先黄你",
  "工作不行抱怨倒一套一套",
  "996还卷不过别人",
];
const NOISE_TEXTS = [
  "房租下周又要扣",
  "信用卡账单在路上",
  "外卖今天又点贵了",
  "工位待的比家久",
  "地铁晚点心情先加班",
  "周一上班在盼周五",
  "月初立的flag月中忘",
  "保温杯里继续泡枸杞",
  "朋友圈都在晒offer",
  "假期一眨眼就没了",
];
const ITEM_TEXTS = ["♥", "慢一点", "全屏护盾"];

function randomChoice(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function spawnBubble() {
  const difficulty = Math.min(score / 40, 1);
  const edge = Math.floor(Math.random() * 4);
  let x;
  let y;
  const margin = 40;

  if (edge === 0) {
    x = Math.random() * width;
    y = -margin;
  } else if (edge === 1) {
    x = width + margin;
    y = Math.random() * height;
  } else if (edge === 2) {
    x = Math.random() * width;
    y = height + margin;
  } else {
    x = -margin;
    y = Math.random() * height;
  }

  const targetX = bird.x;
  const targetY = bird.lastRenderY;
  const dx = targetX - x;
  const dy = targetY - y;
  const distance = Math.hypot(dx, dy) || 1;
  const baseSpeed = 140 + difficulty * 220;
  const vx = (dx / distance) * baseSpeed;
  const vy = (dy / distance) * baseSpeed;

  let type;
  const r = Math.random();

  let text;
  let isItem = false;

  if (difficulty > 0.2 && Math.random() < 0.08) {
    type = "item";
    isItem = true;
    text = randomChoice(ITEM_TEXTS);
  } else {
    if (difficulty < 0.3) {
      type = r < 0.65 ? BUBBLE_TYPE.Bad : BUBBLE_TYPE.Good;
    } else if (difficulty < 0.7) {
      if (r < 0.45) type = BUBBLE_TYPE.Bad;
      else if (r < 0.8) type = BUBBLE_TYPE.Good;
      else type = BUBBLE_TYPE.Noise;
    } else {
      if (r < 0.6) type = BUBBLE_TYPE.Bad;
      else if (r < 0.9) type = BUBBLE_TYPE.Good;
      else type = BUBBLE_TYPE.Noise;
    }

    if (type === BUBBLE_TYPE.Good) text = randomChoice(GOOD_TEXTS);
    else if (type === BUBBLE_TYPE.Bad) text = randomChoice(BAD_TEXTS);
    else text = randomChoice(NOISE_TEXTS);
  }

  const bubble = new Bubble(x, y, vx, vy, type, text);
  bubble.isItem = isItem;
  bubbles.push(bubble);
}

function resetGame() {
  bird = new Bird();
  bubbles = [];
  particles = [];
  floatingTexts = [];
  soulBird = null;
  score = 0;
  hp = MAX_HP;
  calmStreak = 0;
  filterStreak = 0;
  slowMotionTimer = 0;
  megaShieldTimer = 0;
  scoreValueEl.textContent = "0";
  lastTime = performance.now();
  spawnTimer = 0;

  if (!bgmStarted && bgmEnabled) {
    ensureBgmPlaying();
  }
}

function startGame() {
  resetGame();
  gameState = GAME_STATE.Running;
  hintText.classList.add("hidden");
  startButton.classList.add("hidden");
}

function endGame() {
  if (gameState !== GAME_STATE.Running) {
    return;
  }

  gameState = GAME_STATE.Over;
  startButton.textContent = "再来一局";
  startButton.classList.remove("hidden");
  hintText.classList.remove("hidden");
  hintText.textContent = "被情绪卷走了，再试一次，学会只不鸟该不鸟的。";

  // Spawn soul bird
  const angle = Math.random() * Math.PI * 2;
  const speed = 300;
  soulBird = {
    x: bird.x,
    y: bird.lastRenderY,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    rotation: 0,
    rotSpeed: (Math.random() - 0.5) * 4,
  };

  if (score > bestScore) {
    bestScore = score;
    bestValueEl.textContent = String(bestScore);
    localStorage.setItem("bird_best_score", String(bestScore));
    showToast("新纪录");
  } else {
    showToast("游戏结束");
  }
}

function showToast(text) {
  toastEl.textContent = text;
  toastEl.classList.add("visible");
  setTimeout(function () {
    toastEl.classList.remove("visible");
  }, 900);
}

function handleBubbleHit(bubble) {
  if (bubble.isItem) {
    if (bubble.text === "♥") {
      if (hp < MAX_HP) {
        hp += 1;
        showToast("恢复了一点心情值");
      } else {
        score += 5;
        scoreValueEl.textContent = String(score);
        showToast("心情满满，额外+5分");
        spawnFloatingText("+5");
      }
    } else if (bubble.text === "慢一点") {
      slowMotionTimer = 3;
      showToast("全场弹幕减速");
    } else if (bubble.text === "全屏护盾") {
      megaShieldTimer = 3;
      showToast("进入佛系时间");
    }
    return;
  }

  if (bird.shieldActive || megaShieldTimer > 0) {
    if (bubble.type === BUBBLE_TYPE.Bad) {
      playManbo();
      filterStreak += 1;
      calmStreak = 0;
      const gain = 1 + Math.min(filterStreak, 3);
      score += gain;
      scoreValueEl.textContent = String(score);
      showToast("屏蔽嘴臭 x" + filterStreak + " +" + gain);
      spawnShieldBurst(bubble.x, bubble.y, bubble.radius);
    } else if (bubble.type === BUBBLE_TYPE.Good) {
      filterStreak = 0;
      calmStreak = 0;
      showToast("把好话也屏蔽了");
    } else {
      showToast("屏蔽了一条无聊弹幕");
      filterStreak = 0;
      calmStreak = 0;
    }
  } else {
    if (bubble.type === BUBBLE_TYPE.Good) {
      calmStreak += 1;
      filterStreak = 0;
      const gain = 2 + Math.min(calmStreak, 3);
      score += gain;
      scoreValueEl.textContent = String(score);
      showToast("收纳好话 x" + calmStreak + " +" + gain);
      spawnShieldBurst(bubble.x, bubble.y, bubble.radius);
      spawnFloatingText("+" + gain);
    } else if (bubble.type === BUBBLE_TYPE.Bad) {
      calmStreak = 0;
      filterStreak = 0;
      hp -= 1;
      spawnShieldBurst(bubble.x, bubble.y, bubble.radius);
      showToast("被嘴臭击中 -1♥");
      if (hp <= 0) {
        endGame();
      }
    } else {
      showToast("一条无聊弹幕飘过去了");
    }
  }
}

function applyInstantShieldDefense() {
  if (gameState !== GAME_STATE.Running || !bird) {
    return;
  }

  const remaining = [];
  for (let i = 0; i < bubbles.length; i++) {
    const b = bubbles[i];
    const dx = b.x - bird.x;
    const dy = b.y - bird.lastRenderY;
    const dist = Math.hypot(dx, dy);
    if (dist < bird.radius + b.radius) {
      handleBubbleHit(b);
    } else {
      remaining.push(b);
    }
  }
  bubbles = remaining;
}

function drawBackground(ctx) {
  const gradient = ctx.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, "#89d4ff");
  gradient.addColorStop(0.7, "#e0f6ff");
  gradient.addColorStop(1, "#ffffff");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  // Draw background particles
  bgParticles.forEach((p) => {
    ctx.fillStyle = `rgba(255, 255, 255, ${p.alpha})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.fillStyle = "rgba(255,255,255,0.9)";
  const cloudCount = 6;
  for (let i = 0; i < cloudCount; i++) {
    const x =
      ((i * 173 + performance.now() * 0.01) % (width + 120)) - 60;
    const y = 40 + ((i * 91) % (height * 0.4));
    const w = 60 + (i % 3) * 20;
    const h = 24 + (i % 2) * 8;
    ctx.beginPath();
    ctx.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawHp(ctx) {
  const r = 10;
  for (let i = 0; i < MAX_HP; i++) {
    const x = width - 24 - i * 26;
    const y = 24;
    ctx.beginPath();
    if (i < hp) {
      ctx.fillStyle = "#ff6b81";
    } else {
      ctx.fillStyle = "rgba(255,255,255,0.4)";
    }
    ctx.moveTo(x, y + r * 0.3);
    ctx.arc(x - r * 0.5, y, r * 0.5, Math.PI, 0);
    ctx.arc(x + r * 0.5, y, r * 0.5, Math.PI, 0);
    ctx.lineTo(x, y + r);
    ctx.fill();
  }
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, h / 2, w / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.arcTo(x + w, y, x + w, y + radius, radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  ctx.lineTo(x + radius, y + h);
  ctx.arcTo(x, y + h, x, y + h - radius, radius);
  ctx.lineTo(x, y + radius);
  ctx.arcTo(x, y, x + radius, y, radius);
}

function wrapTextLines(ctx, text, maxWidth) {
  const lines = [];
  let current = "";
  let maxLineWidth = 0;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\n") {
      if (current) {
        const w = ctx.measureText(current).width;
        if (w > maxLineWidth) {
          maxLineWidth = w;
        }
        lines.push(current);
        current = "";
      }
      continue;
    }
    const testLine = current + ch;
    const w = ctx.measureText(testLine).width;
    if (w > maxWidth && current) {
      const cw = ctx.measureText(current).width;
      if (cw > maxLineWidth) {
        maxLineWidth = cw;
      }
      lines.push(current);
      current = ch;
    } else {
      current = testLine;
    }
  }

  if (current || lines.length === 0) {
    const w = ctx.measureText(current || text).width;
    if (w > maxLineWidth) {
      maxLineWidth = w;
    }
    lines.push(current || text);
  }

  return {
    lines,
    maxLineWidth,
  };
}

function update(dt) {
  // Update background particles always
  bgParticles.forEach((p) => {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.x < -p.r) p.x = width + p.r;
    if (p.x > width + p.r) p.x = -p.r;
    if (p.y < -p.r) p.y = height + p.r;
    if (p.y > height + p.r) p.y = -p.r;
  });

  // Update soul bird if exists
  if (soulBird) {
    soulBird.x += soulBird.vx * dt;
    soulBird.y += soulBird.vy * dt;
    soulBird.rotation += soulBird.rotSpeed * dt;
  }

  if (gameState !== GAME_STATE.Running) {
    // Still update particles for death effect
    particles.forEach(function (p) {
      p.update(dt);
    });
    particles = particles.filter(function (p) {
      return !p.isDead();
    });
    return;
  }

  bird.update(dt);

  spawnTimer += dt * 1000;
  const difficulty = Math.min(score / 40, 1);
  const interval =
    SPAWN_BASE_INTERVAL -
    (SPAWN_BASE_INTERVAL - SPAWN_MIN_INTERVAL) * difficulty;
  if (spawnTimer >= interval) {
    spawnTimer -= interval;
    spawnBubble();
  }

  let speedFactor = 1;
  if (slowMotionTimer > 0) {
    slowMotionTimer -= dt;
    speedFactor = 0.55;
    if (slowMotionTimer < 0) slowMotionTimer = 0;
  }

  if (megaShieldTimer > 0) {
    megaShieldTimer -= dt;
    if (megaShieldTimer < 0) megaShieldTimer = 0;
  }

  bubbles.forEach(function (b) {
    b.update(dt * speedFactor);
  });

  const remaining = [];
  for (let i = 0; i < bubbles.length; i++) {
    const b = bubbles[i];
    const dx = b.x - bird.x;
    const dy = b.y - bird.lastRenderY;
    const dist = Math.hypot(dx, dy);
    if (dist < bird.radius + b.radius) {
      handleBubbleHit(b);
    } else if (!b.isFarAway()) {
      remaining.push(b);
    }
  }
  bubbles = remaining;

  particles.forEach(function (p) {
    p.update(dt * speedFactor);
  });
  particles = particles.filter(function (p) {
    return !p.isDead();
  });

  floatingTexts.forEach(function (t) {
    t.update(dt);
  });
  floatingTexts = floatingTexts.filter(function (t) {
    return !t.isDead();
  });
}

function render() {
  ctx.clearRect(0, 0, width, height);
  drawBackground(ctx);

  bubbles.forEach(function (b) {
    b.draw(ctx);
  });

  bird.draw(ctx);

  // Draw Soul Bird if active
  if (soulBird && soulBirdImageLoaded) {
    ctx.save();
    ctx.translate(soulBird.x, soulBird.y);
    ctx.rotate(soulBird.rotation);
    const r = bird.radius;
    const aspect = soulBirdImage.width / soulBirdImage.height;
    const targetHeight = r * 1.5;
    const targetWidth = targetHeight * aspect;
    ctx.drawImage(
      soulBirdImage,
      -targetWidth / 2,
      -targetHeight / 2,
      targetWidth,
      targetHeight
    );
    ctx.restore();
  }

  particles.forEach(function (p) {
    p.draw(ctx);
  });

  floatingTexts.forEach(function (t) {
    t.draw(ctx);
  });

  drawHp(ctx);
}

function loop(timestamp) {
  if (!lastTime) {
    lastTime = timestamp;
  }
  const dt = Math.min((timestamp - lastTime) / 1000, 0.03);
  lastTime = timestamp;

  update(dt);
  render();

  requestAnimationFrame(loop);
}

function handleTap() {
  if (gameState === GAME_STATE.Idle) {
    ensureBgmPlaying();
    startGame();
    bird.activateShield();
    applyInstantShieldDefense();
  } else if (gameState === GAME_STATE.Running) {
    ensureBgmPlaying();
    bird.activateShield();
    applyInstantShieldDefense();
  } else if (gameState === GAME_STATE.Over) {
    startGame();
  }
}

startButton.addEventListener("click", function (e) {
  e.stopPropagation();
  handleTap();
});

if (musicToggleButton) {
  updateMusicButtonUi();
  musicToggleButton.addEventListener("click", function (e) {
    e.stopPropagation();
    if (!bgm) {
      initBgm();
    }
    if (!bgm) {
      return;
    }
    if (bgmEnabled) {
      bgmEnabled = false;
      bgm.pause();
    } else {
      bgmEnabled = true;
      ensureBgmPlaying();
    }
    updateMusicButtonUi();
  });
}

canvas.addEventListener("pointerdown", function (e) {
  e.preventDefault();
  handleTap();
});

canvas.addEventListener(
  "touchstart",
  function (e) {
    e.preventDefault();
    handleTap();
  },
  { passive: false }
);

resizeCanvas();
resetGame();
initBgParticles();
requestAnimationFrame(loop);
window.addEventListener("load", function () {
  ensureBgmPlaying();
});
