// Scene 9: Interactive 4-Point Whiteboard Calibration + Live Test Drawing
// Order per revised script: (1) Top-Right -> (2) Top-Left -> (3) Bottom-Left -> (4) Bottom-Right -> Live Drawing
export class CalibrationUI {
  constructor(audio, logger, onTriggerHaptic, onComplete) {
    this.audio = audio;
    this.logger = logger;
    this.onTriggerHaptic = onTriggerHaptic;
    this.onComplete = onComplete;

    this.overlay = document.getElementById('calibration-overlay');
    this.canvas = document.getElementById('calib-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.titleEl = document.getElementById('calib-title');
    this.progEl = document.getElementById('calib-progress');
    this.fbEl = document.getElementById('calib-feedback');

    this.targets = [
      { x: 830, y: 95,  name: 'الركن العلوي الأيمن' },
      { x: 130, y: 95,  name: 'الركن العلوي الأيسر' },
      { x: 130, y: 445, name: 'الركن السفلي الأيسر' },
      { x: 830, y: 445, name: 'الركن السفلي الأيمن' }
    ];

    this.step = 0;
    this.mode = 'targets'; // 'targets' | 'draw'
    this.drawing = false;
    this.drawnDist = 0;
    this.lastDrawPt = null;
    this.animId = null;

    this._bindCanvas();
  }

  start() {
    this.step = 0;
    this.mode = 'targets';
    this.drawing = false;
    this.drawnDist = 0;
    this.overlay.classList.remove('hidden');
    this.titleEl.textContent = 'معايرة السبورة التفاعلية — المس مركز العلامات الأربع بالترتيب';
    this.progEl.textContent = '0 / 4';
    this.fbEl.textContent = `انقر أو المس مركز العلامة الوامضة في ${this.targets[0].name}.`;
    this._loop();
  }

  close() {
    this.overlay.classList.add('hidden');
    if (this.animId) cancelAnimationFrame(this.animId);
    this.animId = null;
  }

  _getCanvasCoords(e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) * (this.canvas.width / rect.width),
      y: (e.clientY - rect.top) * (this.canvas.height / rect.height)
    };
  }

  _bindCanvas() {
    this.canvas.addEventListener('pointerdown', (e) => {
      const pt = this._getCanvasCoords(e);
      if (this.mode === 'targets') {
        this._handleTargetTap(pt);
      } else if (this.mode === 'draw') {
        this.drawing = true;
        this.lastDrawPt = pt;
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.mode !== 'draw' || !this.drawing) return;
      const pt = this._getCanvasCoords(e);
      if (this.lastDrawPt) {
        const d = Math.hypot(pt.x - this.lastDrawPt.x, pt.y - this.lastDrawPt.y);
        this.drawnDist += d;
        this.ctx.strokeStyle = '#0284c7';
        this.ctx.lineWidth = 7;
        this.ctx.lineCap = 'round';
        this.ctx.beginPath();
        this.ctx.moveTo(this.lastDrawPt.x, this.lastDrawPt.y);
        this.ctx.lineTo(pt.x, pt.y);
        this.ctx.stroke();
        this.lastDrawPt = pt;
      }
    });

    window.addEventListener('pointerup', () => {
      if (this.mode === 'draw' && this.drawing) {
        this.drawing = false;
        this.lastDrawPt = null;
        if (this.drawnDist >= 95) {
          this.audio.playSuccess();
          this.onTriggerHaptic(0.6, 80);
          this.fbEl.textContent = '✓ ممتاز! الخط يظهر تحت موضع اللمس تماماً — جاري الانتقال للمشهد الختامي...';
          const snapshot = document.createElement('canvas');
          snapshot.width = this.canvas.width;
          snapshot.height = this.canvas.height;
          snapshot.getContext('2d').drawImage(this.canvas, 0, 0);
          setTimeout(() => {
            this.close();
            this.onComplete(snapshot);
          }, 950);
        } else {
          this.fbEl.textContent = 'ارسم خطاً تجريبياً أطول قليلاً على السبورة للتحقق من دقة اللمس.';
        }
      }
    });
  }

  _handleTargetTap(pt) {
    const tgt = this.targets[this.step];
    const dist = Math.hypot(pt.x - tgt.x, pt.y - tgt.y);
    if (dist <= 36) {
      this.audio.playCalibHit(this.step);
      this.onTriggerHaptic(0.5, 55);
      this.step++;
      this.progEl.textContent = `${this.step} / 4`;
      if (this.step >= this.targets.length) {
        this._enterDrawMode();
      } else {
        this.fbEl.textContent = `أحسنت! الآن المس مركز العلامة في ${this.targets[this.step].name}.`;
      }
    } else {
      this.audio.playError();
      this.logger.data.calibrationMisses += 1;
      this.logger.logEvent('calibration_miss', { step: this.step + 1, dist: Math.round(dist) });
      this.fbEl.textContent = '⚠ المس مركز العلامة تماماً! (أُعيدت نفس العلامة)';
    }
  }

  _enterDrawMode() {
    this.mode = 'draw';
    if (this.animId) cancelAnimationFrame(this.animId);
    this.animId = null;

    this.titleEl.textContent = '✓ تمت المعايرة بنجاح — ارسم خطاً تجريبياً على السبورة للتحقق';
    this.progEl.textContent = 'كتابة تجريبية';
    this.fbEl.textContent = 'اسحب بالفأرة أو الإصبع على السبورة لرسم خط تجريبي والتأكد من تطابق القلم مع موضع اللمس.';

    const ctx = this.ctx, w = this.canvas.width, h = this.canvas.height;
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1b365d';
    ctx.fillRect(0, 0, w, 58);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px Cairo, Tahoma';
    ctx.textAlign = 'center';
    ctx.fillText('✓ تمت معايرة السبورة — اسحب هنا لرسم خط تجريبي', w / 2, 38);
    ctx.strokeStyle = '#cbd5e1';
    ctx.setLineDash([12, 8]);
    ctx.lineWidth = 3;
    ctx.strokeRect(180, 140, w - 360, h - 220);
    ctx.setLineDash([]);
  }

  _loop() {
    if (this.mode !== 'targets') return;
    const ctx = this.ctx, w = this.canvas.width, h = this.canvas.height;
    const t = performance.now() / 1000;

    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 24px Cairo, Tahoma';
    ctx.textAlign = 'center';
    ctx.fillText('نظام معايرة السبورة التفاعلية (4 نقاط)', w / 2, h / 2 - 14);
    ctx.fillStyle = '#64748b';
    ctx.font = '20px Cairo, Tahoma';
    ctx.fillText(`العلامة الحالية (${this.step + 1} من 4): ${this.targets[this.step].name}`, w / 2, h / 2 + 24);

    // Draw completed targets in green
    for (let i = 0; i < this.step; i++) {
      const p = this.targets[i];
      ctx.strokeStyle = '#16a34a';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(p.x, p.y, 18, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#16a34a';
      ctx.font = 'bold 20px Tahoma';
      ctx.fillText('✓', p.x, p.y + 7);
    }

    // Draw active blinking crosshair
    const cur = this.targets[this.step];
    const pulseR = 26 + Math.sin(t * 7) * 7;
    ctx.strokeStyle = 'rgba(220, 38, 38, 0.35)';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(cur.x, cur.y, pulseR, 0, Math.PI * 2); ctx.stroke();

    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cur.x - 24, cur.y); ctx.lineTo(cur.x + 24, cur.y);
    ctx.moveTo(cur.x, cur.y - 24); ctx.lineTo(cur.x, cur.y + 24);
    ctx.stroke();

    ctx.fillStyle = '#dc2626';
    ctx.beginPath(); ctx.arc(cur.x, cur.y, 6, 0, Math.PI * 2); ctx.fill();

    this.animId = requestAnimationFrame(() => this._loop());
  }
}
