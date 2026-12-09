(() => {
  const canvas = document.getElementById('artCanvas');
  const ctx = canvas.getContext('2d');

  const PALETTES = {
    aurora: ['#22d3ee', '#34d399', '#818cf8', '#c084fc'],
    solar: ['#fbbf24', '#fb7185', '#f97316', '#f43f5e'],
    cyber: ['#a3e635', '#22d3ee', '#f43f8e', '#38bdf8'],
    biolume: ['#2dd4bf', '#38bdf8', '#e0f2fe', '#6366f1'],
  };

  // Pentatonic scale frequencies (C4..C6)
  const SCALE = [261.63, 293.66, 329.63, 392.00, 440.00, 523.25, 587.33, 659.25, 783.99, 880.00, 1046.50];

  const cfg = {
    palette: 'aurora',
    mode: 'flow',
    symmetry: 6,
    trailAlpha: 0.04,
    soundOn: false,
    frozen: false,
    uiHidden: false,
  };

  let W = 0, H = 0, DPR = Math.min(window.devicePixelRatio || 1, 2);
  function resize(preserve = false) {
    let snapshot = null;
    if (preserve && canvas.width > 0 && canvas.height > 0) {
      snapshot = document.createElement('canvas');
      snapshot.width = canvas.width;
      snapshot.height = canvas.height;
      snapshot.getContext('2d').drawImage(canvas, 0, 0);
    }
    W = window.innerWidth;
    H = window.innerHeight;
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(W * DPR);
    canvas.height = Math.floor(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = '#04060d';
    ctx.fillRect(0, 0, W, H);
    if (snapshot) {
      ctx.drawImage(snapshot, 0, 0, snapshot.width, snapshot.height, 0, 0, W, H);
    }
  }
  window.addEventListener('resize', () => resize(true));
  resize(false);

  // --- Ambient Pentatonic Synth ---
  class AmbientSynth {
    constructor() {
      this.ctx = null;
      this.lastNoteAt = 0;
    }
    ensure() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    }
    pluck(normY, energy = 1) {
      if (!cfg.soundOn) return;
      this.ensure();
      if (!this.ctx) return;
      const now = performance.now();
      if (now - this.lastNoteAt < 85) return;
      this.lastNoteAt = now;

      const idx = Math.max(0, Math.min(SCALE.length - 1, Math.floor((1 - normY) * SCALE.length)));
      const freq = SCALE[idx];
      const t = this.ctx.currentTime;

      const osc = this.ctx.createOscillator();
      const sub = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const filter = this.ctx.createBiquadFilter();

      osc.type = 'sine';
      sub.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      sub.frequency.setValueAtTime(freq * 0.5, t);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1400 + energy * 1200, t);

      const peak = Math.min(0.11, 0.04 + energy * 0.05);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);

      osc.connect(filter);
      sub.connect(filter);
      filter.connect(gain).connect(this.ctx.destination);

      osc.start(t);
      sub.start(t);
      osc.stop(t + 1.2);
      sub.stop(t + 1.2);
    }
  }
  const synth = new AmbientSynth();

  // --- Particle System ---
  const MAX_PARTICLES = 1200;
  const particles = [];
  let time = 0;
  let userInteracted = false;

  const pointer = { x: W / 2, y: H / 2, px: W / 2, py: H / 2, down: false };

  function pickColor(seed) {
    const pal = PALETTES[cfg.palette];
    return pal[Math.abs(Math.floor(seed)) % pal.length];
  }

  function emit(x, y, vx = 0, vy = 0, count = 4) {
    const cx = W / 2;
    const cy = H / 2;
    const sym = cfg.symmetry;

    for (let s = 0; s < sym; s++) {
      const ang = (Math.PI * 2 * s) / sym;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      const dx = x - cx;
      const dy = y - cy;
      const rx = cx + dx * cos - dy * sin;
      const ry = cy + dx * sin + dy * cos;
      const rvx = vx * cos - vy * sin;
      const rvy = vx * sin + vy * cos;

      for (let i = 0; i < count; i++) {
        if (particles.length >= MAX_PARTICLES) particles.shift();
        const spread = Math.random() * Math.PI * 2;
        const burst = cfg.mode === 'bloom' ? (1.2 + Math.random() * 2.8) : (0.3 + Math.random() * 1.1);
        particles.push({
          x: rx,
          y: ry,
          px: rx,
          py: ry,
          vx: rvx * 0.25 + Math.cos(spread) * burst,
          vy: rvy * 0.25 + Math.sin(spread) * burst,
          life: 1,
          decay: 0.005 + Math.random() * 0.011,
          size: 1.1 + Math.random() * 2.2,
          color: pickColor(s + time * 2 + i),
        });
      }
    }
  }

  // Smooth procedural curl-like vector field
  function fieldAngle(x, y, t) {
    const nx = x * 0.0032;
    const ny = y * 0.0032;
    return Math.sin(nx * 2.1 + t) * Math.cos(ny * 2.1 - t * 0.7) * Math.PI * 2
      + Math.cos((nx + ny) * 1.6 + t * 0.5) * 1.4;
  }

  // --- Pointer Events ---
  const hint = document.getElementById('hint');
  function markInteracted() {
    if (!userInteracted) {
      userInteracted = true;
      hint.classList.add('fade');
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    markInteracted();
    pointer.down = true;
    pointer.x = pointer.px = e.clientX;
    pointer.y = pointer.py = e.clientY;
    emit(pointer.x, pointer.y, 0, 0, 7);
    synth.pluck(pointer.y / H, 1.2);
  });

  window.addEventListener('pointermove', (e) => {
    pointer.px = pointer.x;
    pointer.py = pointer.y;
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    const vx = pointer.x - pointer.px;
    const vy = pointer.y - pointer.py;
    const speed = Math.hypot(vx, vy);
    if (pointer.down || speed > 3) {
      markInteracted();
      emit(pointer.x, pointer.y, vx, vy, pointer.down ? 5 : 2);
      if (pointer.down || speed > 14) {
        synth.pluck(pointer.y / H, Math.min(1.5, speed / 24));
      }
    }
  });

  window.addEventListener('pointerup', () => { pointer.down = false; });

  // --- Controls ---
  function wireSeg(id, key, transform = (v) => v) {
    const el = document.getElementById(id);
    el.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      el.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      cfg[key] = transform(btn.dataset[Object.keys(btn.dataset)[0]]);
    });
  }
  wireSeg('paletteSeg', 'palette');
  wireSeg('modeSeg', 'mode');
  wireSeg('symSeg', 'symmetry', Number);

  document.getElementById('trailSlider').addEventListener('input', (e) => {
    cfg.trailAlpha = Number(e.target.value) / 100;
  });

  const soundBtn = document.getElementById('soundToggle');
  soundBtn.addEventListener('click', () => {
    cfg.soundOn = !cfg.soundOn;
    soundBtn.classList.toggle('active', cfg.soundOn);
    soundBtn.textContent = cfg.soundOn ? '🔊 Sound On' : '🔇 Sound Off';
    if (cfg.soundOn) synth.pluck(0.5, 0.9);
  });

  document.getElementById('clearBtn').addEventListener('click', () => {
    particles.length = 0;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#04060d';
    ctx.fillRect(0, 0, W, H);
  });

  document.getElementById('exportBtn').addEventListener('click', () => {
    const link = document.createElement('a');
    link.download = `auralab-${cfg.palette}-${Date.now()}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  });

  const freezeBtn = document.getElementById('freezeBtn');
  function toggleFreeze() {
    cfg.frozen = !cfg.frozen;
    freezeBtn.classList.toggle('active', cfg.frozen);
    freezeBtn.textContent = cfg.frozen ? '▶ Resume' : '⏸ Freeze';
  }
  freezeBtn.addEventListener('click', toggleFreeze);

  const dock = document.getElementById('dock');
  function toggleUi() {
    cfg.uiHidden = !cfg.uiHidden;
    dock.classList.toggle('hidden-ui', cfg.uiHidden);
  }
  document.getElementById('hideBtn').addEventListener('click', toggleUi);
  window.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() === 'h') toggleUi();
    else if (e.code === 'Space') {
      e.preventDefault();
      toggleFreeze();
    }
  });

  // --- Animation Loop ---
  function tick() {
    if (cfg.frozen) {
      requestAnimationFrame(tick);
      return;
    }
    time += 0.012;

    // Gentle idle demo ribbons so the screen looks alive immediately
    if (!userInteracted) {
      const r = Math.min(W, H) * 0.24;
      const ax = W / 2 + Math.cos(time * 1.4) * r;
      const ay = H / 2 + Math.sin(time * 2.1) * r * 0.72;
      emit(ax, ay, -Math.sin(time * 1.4) * 3, Math.cos(time * 2.1) * 3, 2);
    }

    // Soft trail fade
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = `rgba(4, 6, 13, ${cfg.trailAlpha})`;
    ctx.fillRect(0, 0, W, H);

    // Luminous additive ribbons
    ctx.globalCompositeOperation = 'lighter';
    const cx = W / 2;
    const cy = H / 2;

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.px = p.x;
      p.py = p.y;

      if (cfg.mode === 'flow') {
        const a = fieldAngle(p.x, p.y, time);
        p.vx = p.vx * 0.92 + Math.cos(a) * 0.45;
        p.vy = p.vy * 0.92 + Math.sin(a) * 0.45;
      } else if (cfg.mode === 'orbit') {
        const dx = cx - p.x;
        const dy = cy - p.y;
        const dist = Math.hypot(dx, dy) + 30;
        p.vx = p.vx * 0.96 + (dx / dist) * 0.22 - (dy / dist) * 0.35;
        p.vy = p.vy * 0.96 + (dy / dist) * 0.22 + (dx / dist) * 0.35;
      } else if (cfg.mode === 'vortex') {
        const dx = pointer.x - p.x;
        const dy = pointer.y - p.y;
        const dist = Math.hypot(dx, dy) + 25;
        p.vx = p.vx * 0.94 + (-dy / dist) * 0.65 + (dx / dist) * 0.14;
        p.vy = p.vy * 0.94 + (dx / dist) * 0.65 + (dy / dist) * 0.14;
      } else if (cfg.mode === 'bloom') {
        p.vx *= 0.985;
        p.vy *= 0.985;
      }

      p.x += p.vx;
      p.y += p.vy;
      p.life -= p.decay;

      if (p.life <= 0 || p.x < -40 || p.x > W + 40 || p.y < -40 || p.y > H + 40) {
        particles.splice(i, 1);
        continue;
      }

      ctx.strokeStyle = p.color;
      ctx.globalAlpha = Math.min(1, p.life * 0.85);
      ctx.lineWidth = p.size * p.life;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p.px, p.py);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }

    ctx.globalAlpha = 1;
    requestAnimationFrame(tick);
  }

  requestAnimationFrame(tick);
})();
