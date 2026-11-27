import * as THREE from 'three';
import { AUDIO_CLIPS, DECISIONS, REFLECTION_QUESTION, SCENE_META } from './storyData.js';
import { SpatialAudioManager } from './audioManager.js';
import { SessionLogger } from './sessionLogger.js';
import { SmartClassroomWorld } from './worldBuilder.js';
import { ImmersionController } from './immersionController.js';
import { CalibrationUI } from './calibrationUI.js';

// =========================================================
// CORE APPLICATION — STORY 1 INTERACTIVE WEBXR EXPERIENCE
// =========================================================
class Story1App {
  constructor() {
    this.audio = new SpatialAudioManager();
    this.logger = new SessionLogger();

    this.selectedLevel = 'low';
    this.currentScene = null;
    this.paused = false;

    // Scene-specific runtime states
    this.tutStep = 0; // 0..6
    this.tutHasCable = false;
    this.inspected = { power_strip_switch: false, power_cable_frayed: false, hdmi_cable: false, usb_cable: true };
    this.hdmiFixed = false;
    this.powerStripOn = true; // Starts ON (Red Illuminated) per revised script!
    this.s5Phase = 0; // 0: turn off switch, 1: remove frayed, 2: open cabinet, 3: grab spare & connect, 4: turn on switch
    this.s6Phase = 0; // 0: Q3 modal, 1: remote, 2: pc power, 3: open whiteboard app
    this.decisionDisabled = { Q1: new Set(), Q2: new Set(), Q3: new Set(), Q4: new Set() };
    this.decisionErrors = { Q1: 0, Q2: 0, Q3: 0, Q4: 0 };
    this.helpAwaitedInTut = false;

    this._initDOM();
    this._initThree();
    this.world = new SmartClassroomWorld(this.scene);
    this.controls = new ImmersionController(
      this.renderer,
      this.camera,
      this.scene,
      (id, hit) => this.handleWorldInteract(id, hit),
      (lbl) => this.handleWorldHover(lbl)
    );
    this.controls.setInteractables(this.world.interactables);

    this.calibUI = new CalibrationUI(
      this.audio,
      this.logger,
      (i, d) => this.controls.triggerHaptic(i, d),
      (snapshot) => this._onCalibrationFinished(snapshot)
    );

    this._bindUI();
    this._updateXRStatusBanner();
    this._startRenderLoop();
  }

  _initDOM() {
    this.el = {
      startScreen: document.getElementById('start-screen'),
      studentId: document.getElementById('student-id'),
      startMode: document.getElementById('start-mode'),
      levelsGrid: document.getElementById('levels-grid'),
      vrStatus: document.getElementById('vr-status-banner'),
      btnLaunch: document.getElementById('btn-launch'),

      hudTop: document.getElementById('hud-top'),
      hudLevel: document.getElementById('hud-level-badge'),
      hudScene: document.getElementById('hud-scene-label'),
      hudClock: document.getElementById('hud-clock'),
      hudProgress: document.getElementById('hud-progress-fill'),
      hudStepCounter: document.getElementById('hud-step-counter'),
      btnHelp: document.getElementById('btn-help'),
      btnReplay: document.getElementById('btn-replay'),
      btnPause: document.getElementById('btn-pause'),
      btnMute: document.getElementById('btn-mute'),
      btnVrEnter: document.getElementById('btn-vr-enter'),
      btnMenu: document.getElementById('btn-menu'),

      taskBanner: document.getElementById('task-banner'),
      taskText: document.getElementById('task-banner-text'),
      reticle: document.getElementById('reticle'),
      hoverLabel: document.getElementById('hover-label'),
      controlsHint: document.getElementById('controls-hint'),
      waypointBar: document.getElementById('waypoint-bar'),
      waypointBtns: document.getElementById('waypoint-buttons'),

      captionsBox: document.getElementById('captions-box'),
      capSpeaker: document.getElementById('caption-speaker'),
      capWave: document.getElementById('caption-audio-indicator'),
      capText: document.getElementById('caption-text'),
      capActions: document.getElementById('caption-actions'),

      modalBackdrop: document.getElementById('modal-backdrop'),
      modalTag: document.getElementById('modal-tag'),
      modalTitle: document.getElementById('modal-title'),
      modalBody: document.getElementById('modal-body'),
      modalFooter: document.getElementById('modal-footer'),

      cinematic: document.getElementById('cinematic-overlay'),
      cinKicker: document.getElementById('cinematic-kicker'),
      cinTitle: document.getElementById('cinematic-title'),
      cinSub: document.getElementById('cinematic-sub'),

      pauseOverlay: document.getElementById('pause-overlay'),
      btnResume: document.getElementById('btn-resume'),
      btnRestartScene: document.getElementById('btn-restart-scene')
    };
  }

  _initThree() {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.08, 60);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.xr.enabled = true;
    document.getElementById('canvas-container').appendChild(this.renderer.domElement);

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  async _updateXRStatusBanner() {
    const supported = await this.controls._checkXRSupport();
    this.xrSupported = supported;
    this._refreshLevelStatusText();
  }

  _refreshLevelStatusText() {
    if (this.selectedLevel === 'high') {
      this.el.vrStatus.classList.remove('hidden');
      if (this.xrSupported) {
        this.el.vrStatus.textContent = '✓ نظارة الواقع الافتراضي متصلة ومدعومة عبر WebXR! بعد البدء اضغط زر «Enter VR» للدخول الفوري بإحاطة 360° واليدين الافتراضيتين والاهتزاز اللمسي.';
      } else {
        this.el.vrStatus.textContent = 'ℹ لم يُكتشف جهاز نظارة VR متصل بهذا المتصفح حالياً — سيعمل التطبيق في «وضع معاينة النظارة (VR Preview)» بيدين افتراضيتين ظاهرتين لعرضه على المشرفين، وعند فتح نفس الرابط داخل متصفح Meta Quest يظهر زر «Enter VR» تلقائياً.';
      }
    } else {
      this.el.vrStatus.classList.add('hidden');
    }
  }

  _bindUI() {
    // Level Cards
    this.el.levelsGrid.querySelectorAll('.level-card').forEach((card) => {
      card.addEventListener('click', () => {
        this.el.levelsGrid.querySelectorAll('.level-card').forEach((c) => c.classList.remove('active'));
        card.classList.add('active');
        this.selectedLevel = card.dataset.level;
        this._refreshLevelStatusText();
      });
    });

    // Launch
    this.el.btnLaunch.addEventListener('click', () => this.startExperience());

    // HUD Controls
    this.el.btnHelp.addEventListener('click', () => this.showHelpModal());
    this.el.btnReplay.addEventListener('click', () => {
      this.logger.data.replayClicks += 1;
      this.logger.logEvent('replay_audio');
      this.audio.replayLast((sp, tx, playing) => this.setCaption(sp, tx, playing));
    });
    this.el.btnPause.addEventListener('click', () => this.setPaused(true));
    this.el.btnResume.addEventListener('click', () => this.setPaused(false));
    this.el.btnRestartScene.addEventListener('click', () => {
      this.setPaused(false);
      this.enterScene(this.currentScene);
    });
    this.el.btnMute.addEventListener('click', () => {
      const next = !this.audio.muted;
      this.audio.setMuted(next);
      this.el.btnMute.textContent = next ? '🔇' : '🔈';
    });
    this.el.btnVrEnter.addEventListener('click', () => this.controls.enterVR());
    this.el.btnMenu.addEventListener('click', () => this.returnToMenu());
  }

  startExperience() {
    this.audio.init();
    const sid = (this.el.studentId.value || 'S-001').trim();
    const startMode = this.el.startMode.value;
    this.logger.reset(sid, this.selectedLevel);

    // Reset story runtime flags
    this.tutStep = 0;
    this.tutHasCable = false;
    this.inspected = { power_strip_switch: false, power_cable_frayed: false, hdmi_cable: false, usb_cable: true };
    this.hdmiFixed = false;
    this.powerStripOn = true;
    this.s5Phase = 0;
    this.s6Phase = 0;
    this.decisionDisabled = { Q1: new Set(), Q2: new Set(), Q3: new Set(), Q4: new Set() };
    this.decisionErrors = { Q1: 0, Q2: 0, Q3: 0, Q4: 0 };

    // Reset 3D world defaults
    this.world.setTutLamp(false);
    this.world.setPowerStripOn(true);
    this.world.setPcPowerOn(false);
    this.world.setProjectorOn(false);
    this.world.setCabinetOpen(false);
    this.world.setCableReplaced(false);
    this.world.setMonitorState('off');
    this.world.setBoardState('off');
    this.world.setClassroomCrowd(false, false);
    this.world.triggerSparks(false);
    this.world.triggerSmoke(false);
    this.world.setSafetySpotlight(false);
    this.world.setHassanPose('idle');

    // Configure Immersion Level
    this.controls.setLevel(this.selectedLevel);
    this.controls.enabled = true;

    const levelNames = { low: 'المستوى المنخفض (حاسب)', medium: 'المستوى المتوسط (لمس)', high: 'المستوى المرتفع (VR)' };
    const hints = {
      low: 'الفأرة: اسحب لتدوير الرؤية وانقر للتفاعل  |  WASD / الأسهم: التنقل في الفصل',
      medium: 'شاشة لمس بوضع ملء الشاشة: اسحب بإصبعك للنظر والمس العناصر أو نقاط التنقل مباشرةً',
      high: 'وضع الواقع الافتراضي: حركة الرأس 360° • اليدان الافتراضيتان للتفاعل • عصا التحكم للتنقل • اهتزاز لمسي'
    };
    this.el.hudLevel.textContent = levelNames[this.selectedLevel];
    this.el.controlsHint.textContent = hints[this.selectedLevel];
    this.el.btnVrEnter.classList.toggle('hidden', this.selectedLevel !== 'high');

    this.el.startScreen.classList.add('hidden');
    this.el.hudTop.classList.remove('hidden');
    this.el.taskBanner.classList.remove('hidden');
    this.el.captionsBox.classList.remove('hidden');
    this.el.controlsHint.classList.remove('hidden');
    this.el.reticle.classList.remove('hidden');

    if (startMode === 'tutorial') {
      this.enterScene('tutorial');
    } else {
      this.enterScene('scene1');
    }
  }

  returnToMenu() {
    this.audio.stopSpeech();
    this.calibUI.close();
    this.closeModal();
    this.controls.enabled = false;
    this.el.hudTop.classList.add('hidden');
    this.el.taskBanner.classList.add('hidden');
    this.el.captionsBox.classList.add('hidden');
    this.el.controlsHint.classList.add('hidden');
    this.el.waypointBar.classList.add('hidden');
    this.el.reticle.classList.add('hidden');
    this.el.hoverLabel.classList.add('hidden');
    this.el.startScreen.classList.remove('hidden');
  }

  setPaused(flag) {
    this.paused = flag;
    this.audio.setPaused(flag);
    this.logger.setPaused(flag);
    this.el.pauseOverlay.classList.toggle('hidden', !flag);
  }

  // ===== UI HELPERS =====
  setHudMeta(sceneKey, taskText) {
    const meta = SCENE_META[sceneKey];
    if (meta) {
      this.el.hudScene.textContent = meta.label;
      this.el.hudClock.textContent = `🕒 ${meta.clock}`;
      this.el.hudProgress.style.width = `${meta.progress}%`;
      this.el.hudStepCounter.textContent = sceneKey === 'tutorial' ? 'التمهيدي' : `${sceneKey.replace('scene', 'مشهد ')} / 10`;
      this.world.updateClock(meta.clock.replace(' ص', ''));
    }
    if (taskText) this.el.taskText.textContent = taskText;
  }

  setCaption(speaker, text, speaking = false, actionBtn = null) {
    this.el.capSpeaker.textContent = speaker;
    this.el.capText.textContent = text;
    this.el.capWave.classList.toggle('hidden', !speaking);
    this.el.capActions.innerHTML = '';
    if (actionBtn) {
      this.el.capActions.classList.remove('hidden');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-teal';
      btn.textContent = actionBtn.label;
      btn.addEventListener('click', actionBtn.onClick);
      this.el.capActions.appendChild(btn);
    } else {
      this.el.capActions.classList.add('hidden');
    }
  }

  async speak(clipId, speakerPos = null) {
    const pos = speakerPos || this.world.getHassanPosition();
    return this.audio.playDialogue(clipId, pos, (sp, tx, playing) => {
      this.setCaption(sp, tx, playing);
    });
  }

  handleWorldHover(label) {
    if (!label || !this.el.modalBackdrop.classList.contains('hidden')) {
      this.el.hoverLabel.classList.add('hidden');
      return;
    }
    this.el.hoverLabel.textContent = label;
    this.el.hoverLabel.classList.remove('hidden');
  }

  setWaypoints(items) {
    if (!items || items.length === 0) {
      this.el.waypointBar.classList.add('hidden');
      return;
    }
    this.el.waypointBar.classList.remove('hidden');
    this.el.waypointBtns.innerHTML = '';
    items.forEach((wp) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'wp-btn';
      btn.textContent = wp.label;
      btn.addEventListener('click', () => {
        this.audio.playClick();
        this.controls.teleportTo(wp.x, wp.z, wp.yaw ?? null, true);
        if (wp.lookAt) this.controls.lookAtWorldPoint(wp.lookAt);
        if (wp.onArrive) setTimeout(wp.onArrive, 450);
      });
      this.el.waypointBtns.appendChild(btn);
    });
  }

  showCinematic(kicker, title, sub, durationMs = 2400, flashWhite = false) {
    this.el.cinematic.classList.toggle('flash-white', flashWhite);
    this.el.cinKicker.textContent = kicker;
    this.el.cinTitle.textContent = title;
    this.el.cinSub.textContent = sub;
    this.el.cinematic.classList.remove('hidden');
    return new Promise((resolve) => {
      setTimeout(() => {
        this.el.cinematic.classList.add('hidden');
        resolve();
      }, durationMs);
    });
  }

  openModal({ tag, title, bodyHTML, footerButtons = [] }) {
    this.el.modalTag.textContent = tag;
    this.el.modalTitle.textContent = title;
    this.el.modalBody.innerHTML = bodyHTML;
    this.el.modalFooter.innerHTML = '';
    footerButtons.forEach((b) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = b.className || 'btn-primary';
      btn.textContent = b.label;
      btn.addEventListener('click', b.onClick);
      this.el.modalFooter.appendChild(btn);
    });
    this.el.modalBackdrop.classList.remove('hidden');
  }

  closeModal() {
    this.el.modalBackdrop.classList.add('hidden');
  }

  showHelpModal() {
    this.logger.data.helpClicks += 1;
    this.logger.logEvent('help_clicked', { scene: this.currentScene });
    const meta = SCENE_META[this.currentScene] || { help: 'اتبع الإشارات المضيئة وتوجيهات أ. حسن.' };
    this.openModal({
      tag: 'زر المساعدة — المهمة الحالية',
      title: 'تذكير بالمهمة الحالية (دون كشف الحل)',
      bodyHTML: `<p>${meta.help}</p>`,
      footerButtons: [{
        label: 'فهمت، العودة للمشهد',
        className: 'btn-teal',
        onClick: () => {
          this.closeModal();
          if (this.currentScene === 'tutorial' && this.tutStep === 5) {
            this.tutStep = 6;
            this.world.clearAllHighlights();
            this.world.setHighlight('tut_door', true);
            this.el.taskText.textContent = 'الخطوة 7/7: اضغط على «باب الفصل الذكي» لبدء القصة الأولى.';
            this.speak('tut_door');
          }
        }
      }]
    });
  }

  // =========================================================
  // SCENE ROUTER (Tutorial + Scenes 1..10)
  // =========================================================
  async enterScene(sceneKey) {
    this.currentScene = sceneKey;
    this.audio.stopSpeech();
    this.closeModal();
    this.world.clearAllHighlights();
    this.logger.logEvent('enter_scene', { scene: sceneKey });

    if (sceneKey === 'tutorial') return this._runTutorial();
    if (sceneKey === 'scene1') return this._runScene1();
    if (sceneKey === 'scene2') return this._runScene2();
    if (sceneKey === 'scene3') return this._runScene3();
    if (sceneKey === 'scene4') return this._runScene4();
    if (sceneKey === 'scene5') return this._runScene5();
    if (sceneKey === 'scene6') return this._runScene6();
    if (sceneKey === 'scene7') return this._runScene7();
    if (sceneKey === 'scene8') return this._runScene8();
    if (sceneKey === 'scene9') return this._runScene9();
    if (sceneKey === 'scene10') return this._runScene10();
  }

  // ----- TUTORIAL (PREP CORNER — 7 STEPS) -----
  async _runTutorial() {
    this.tutStep = 0;
    this.tutHasCable = false;
    this.world.setZone('prep');
    this.controls.setBounds({ minX: -2.6, maxX: 2.6, minZ: -2.4, maxZ: 2.5 });
    this.controls.teleportTo(0.2, 1.8, 0.15, false);
    this.setHudMeta('tutorial', 'الخطوة 1/7: التفت نحو اليسار وانقر/المس «لوحة الترحيب» المضيئة.');
    this.setWaypoints([
      { label: '📍 أمام طاولة التهيئة', x: -0.4, z: -0.75, yaw: 0 },
      { label: '🚪 أمام باب الفصل الذكي', x: 1.4, z: -1.6, yaw: 0 }
    ]);
    this.world.setHighlight('tut_sign', true);
    await this.showCinematic('المشهد التمهيدي الموحد (5 دقائق)', 'ركن التهيئة التدريبي', 'تدريب سريع على أدوات النظر والتنقل والتفاعل قبل دخول القصة الأولى', 2200);
    this.speak('tut_welcome');
  }

  // ----- SCENE 1: OPENING (7:15) -----
  async _runScene1() {
    this.world.setZone('classroom');
    this.controls.setBounds({ minX: -3.8, maxX: 3.8, minZ: -3.6, maxZ: 3.4 });
    this.controls.teleportTo(-0.4, 2.5, -0.15, false);
    this.world.setHassanPose('idle');
    this.world.setClassroomCrowd(false, false);
    this.setHudMeta('scene1', 'استمع إلى توجيه أ. حسن، ثم توجّه إلى العلامة المضيئة أمام مكتب المعلم.');
    this.setWaypoints([
      { label: '🖥 مكتب المعلم', x: 2.1, z: -1.9, yaw: -0.15 },
      { label: '⚡ لوحة التوصيلات', x: 3.1, z: -2.8, yaw: -1.25 },
      { label: '🗄 خزانة الأدوات', x: 2.9, z: -1.5, yaw: -1.5 },
      { label: '📺 أمام السبورة', x: -0.3, z: -1.7, yaw: 0 }
    ]);

    await this.showCinematic('الأحد • الساعة 7:15 صباحاً', 'مدرسة النور الإعدادية — الفصل الذكي', 'القصة الأولى: جاهزية المعمل وتشغيل منظومة العرض', 2600);
    await this.speak('s1_greet');
    this.audio.playPhoneRing(this.world.getHassanPosition());
    await new Promise((r) => setTimeout(r, 1250));
    await this.speak('s1_call_sami', this.world.getHassanPosition());
    await this.speak('s1_hassan_brief');

    this.world.setHighlight('desk_waypoint', true);
    this.setCaption(
      'توجيه المهمة',
      'انقر على العلامة المضيئة أمام مكتب المعلم (أو تحرك إليها عبر مفاتيح الحركة / زر التنقل السريع).',
      false,
      { label: 'التوجه إلى مكتب المعلم ←', onClick: () => this._arriveAtDeskScene1() }
    );
  }

  _arriveAtDeskScene1() {
    if (this.currentScene !== 'scene1') return;
    this.audio.playClick();
    this.controls.teleportTo(2.15, -1.95, -0.1, true);
    this.world.setHighlight('desk_waypoint', false);
    setTimeout(() => this.enterScene('scene2'), 550);
  }

  // ----- SCENE 2: DECISION Q1 (7:18) -----
  _runScene2() {
    this.setHudMeta('scene2', 'اتخذ القرار الأول: ما الخطوة الأولى بعد دخول الفصل الذكي؟');
    this.controls.teleportTo(2.15, -1.95, -0.25, true);
    this._presentDecision('Q1', () => this.enterScene('scene3'));
  }

  // ----- SCENE 3: SHORT MODELING (20s) + 4-SPOT INSPECTION (7:20) -----
  async _runScene3() {
    this.setHudMeta('scene3', 'شاهد النمذجة القصيرة من أ. حسن لفحص الوصلة الأولى...');
    this.controls.teleportTo(2.95, -2.65, -1.15, true);
    this.world.setHassanPose('modeling');
    this.world.setHighlight('usb_cable', true);

    await this.speak('s3_model');
    this.world.setHassanPose('seated');
    this.world.setHighlight('usb_cable', false);

    this._refreshScene3Highlights();
  }

  _refreshScene3Highlights() {
    this.world.clearAllHighlights();
    const pending = [];
    if (!this.inspected.power_strip_switch) { this.world.setHighlight('power_strip_switch', true); pending.push('مشترك الكهرباء'); }
    if (!this.inspected.power_cable_frayed) { this.world.setHighlight('power_cable_frayed', true); pending.push('كابل طاقة جهاز العرض'); }
    if (!this.inspected.hdmi_cable || !this.hdmiFixed) { this.world.setHighlight('hdmi_cable', true); pending.push('كابل الإشارة HDMI/VGA'); }

    if (pending.length === 0) {
      this.audio.playSuccess();
      this.setCaption('أ. حسن عبد الرحمن', 'أحسنت! أتممت فحص المواضع الأربعة وثبّت كابل الإشارة. الآن ننتقل لاتخاذ القرار بشأن الكابل المتآكل.', false);
      setTimeout(() => this.enterScene('scene4'), 1600);
    } else {
      this.el.taskText.textContent = `افحص المواضع المضيئة على لوحة التوصيلات (${pending.join('، ')}).`;
      this.setCaption('مهمة الفحص الإجرائي', `المواضع المتبقية للفحص: ${pending.join(' • ')}. انقر أو المس كل عنصر مضيء لفحصه والحكم عليه.`, false);
    }
  }

  _openInspectionModal(itemId) {
    if (itemId === 'power_strip_switch') {
      this.openModal({
        tag: 'فحص الموضع (1): مشترك الكهرباء ومفتاحه',
        title: 'تحديد حالة مشترك الكهرباء',
        bodyHTML: `<span class="inspect-status inspect-warn">ملاحظة بصرية: جسم المشترك سليم لكن مفتاحه الأحمر مضاء (مفتوح) حالياً.</span>
          <p>ما حكمك على حالة مشترك الكهرباء؟</p>`,
        footerButtons: [
          {
            label: 'سليم (لكنه مفتوح ويجب إغلاقه قبل أي صيانة) ✓',
            className: 'btn-teal',
            onClick: () => {
              this.closeModal();
              this.inspected.power_strip_switch = true;
              this.audio.playSuccess();
              this.controls.triggerHaptic(0.5, 60);
              this.speak('s3_strip_ok').then(() => this._refreshScene3Highlights());
            }
          },
          {
            label: 'تالف ويحتاج إلى استبدال كامل',
            className: 'btn-secondary',
            onClick: () => {
              this.audio.playError();
              this.logger.data.inspectionErrors += 1;
              this.setCaption('أ. حسن عبد الرحمن', 'دقّق النظر؛ جسم المشترك ومخارجه سليمة، والملاحظة عليه فقط أن مفتاحه مفتوح ومضاء.', false);
            }
          }
        ]
      });
    } else if (itemId === 'power_cable_frayed') {
      this.openModal({
        tag: 'فحص الموضع (2): كابل طاقة جهاز العرض',
        title: 'تحديد حالة كابل طاقة جهاز العرض',
        bodyHTML: `<span class="inspect-status inspect-warn">ملاحظة بصرية: غلاف العازل متآكل عند موضع الثني خلف المكتب وتكاد الأسلاك النحاسية تظهر!</span>
          <p>ما حكمك على حالة هذا الكابل؟</p>`,
        footerButtons: [
          {
            label: 'سليم ولا مشكلة فيه',
            className: 'btn-secondary',
            onClick: () => {
              this.audio.playError();
              this.logger.data.inspectionErrors += 1;
              this.speak('s3_power_warn');
            }
          },
          {
            label: 'يحتاج إلى معالجة (غلافه متآكل) ✓',
            className: 'btn-danger',
            onClick: () => {
              this.closeModal();
              this.inspected.power_cable_frayed = true;
              this.audio.playSuccess();
              this.controls.triggerHaptic(0.6, 70);
              this.speak('s3_power_ok').then(() => this._refreshScene3Highlights());
            }
          }
        ]
      });
    } else if (itemId === 'hdmi_cable') {
      this.openModal({
        tag: 'فحص الموضع (3): كابل الإشارة (HDMI/VGA)',
        title: 'تحديد حالة كابل الإشارة وتثبيته',
        bodyHTML: `<span class="inspect-status inspect-warn">ملاحظة بصرية: الكابل سليم العازل لكنه مرتخٍ وغير مثبت جيداً في منفذ الحاسب.</span>
          <p>اختر الإجراء المباشر المناسب لهذا الموضع:</p>`,
        footerButtons: [
          {
            label: 'يحتاج إلى معالجة ← سحب وتثبيت الكابل في منفذ الحاسب الآن ✓',
            className: 'btn-teal',
            onClick: () => {
              this.closeModal();
              this.inspected.hdmi_cable = true;
              this.hdmiFixed = true;
              this.world.snapHdmiCable();
              this.audio.playSnap(new THREE.Vector3(3.03, 1.06, -3.45));
              this.controls.triggerHaptic(0.7, 80);
              this.speak('s3_hdmi_ok').then(() => this._refreshScene3Highlights());
            }
          },
          {
            label: 'سليم ومثبت جيداً',
            className: 'btn-secondary',
            onClick: () => {
              this.audio.playError();
              this.logger.data.inspectionErrors += 1;
              this.setCaption('أ. حسن عبد الرحمن', 'انظر لطرف كابل الإشارة؛ إنه مرتخٍ خارج منفذ الحاسب ويحتاج إلى تثبيت.', false);
            }
          }
        ]
      });
    } else if (itemId === 'usb_cable') {
      this.audio.playClick();
      this.speak('s3_usb_ok');
    }
  }

  // ----- SCENE 4: DECISION Q2 (7:25) -----
  _runScene4() {
    this.setHudMeta('scene4', 'اتخذ القرار الثاني: ما التصرف الآمن مع كابل الطاقة المتآكل؟');
    this.controls.teleportTo(2.95, -2.65, -1.15, true);
    this._presentDecision('Q2', () => this.enterScene('scene5'));
  }

  // ----- SCENE 5: SAFE CABLE REPLACEMENT (7:27) -----
  _runScene5() {
    this.s5Phase = 0; // 0=turn off switch, 1=remove frayed, 2=open cabinet, 3=take spare & connect, 4=turn on switch
    this.powerStripOn = true;
    this.world.setPowerStripOn(true);
    this.world.setCabinetOpen(false);
    this.world.setCableReplaced(false);
    this.setHudMeta('scene5', 'نفّذ الاستبدال بالتسلسل الآمن: أغلق مصدر الكهرباء أولاً، ثم استبدل الكابل التالف بالسليم من الرف الثاني.');
    this.controls.teleportTo(3.05, -2.65, -1.25, true);
    this._refreshScene5Visuals();
  }

  _refreshScene5Visuals() {
    this.world.clearAllHighlights();
    if (this.s5Phase === 0) {
      this.world.setHighlight('power_strip_switch', true);
      this.world.setHighlight('power_cable_frayed', true);
      this.el.taskText.textContent = 'الخطوة 1/5: أغلق مفتاح المشترك المضاء أولاً قبل لمس الكابل التالف.';
      this.setCaption('استبدال الكابل الآمن', 'تذكّر قاعدة السلامة قبل لمس الكابل التالف! اضغط على العنصر الذي يجب البدء به.', false);
    } else if (this.s5Phase === 1) {
      this.world.setHighlight('power_cable_frayed', true);
      this.el.taskText.textContent = 'الخطوة 2/5: انزع الكابل التالف من المقبس الجداري ومن المشترك.';
    } else if (this.s5Phase === 2) {
      this.world.setHighlight('tools_cabinet', true);
      this.el.taskText.textContent = 'الخطوة 3/5: افتح خزانة الأدوات الجانبية لإحضار كابل سليم من الرف الثاني.';
      this.setCaption('استبدال الكابل الآمن', 'توجّه نحو خزانة الأدوات المضيئة على الجدار الأيمن واضغط عليها لفتحها.', false);
    } else if (this.s5Phase === 3) {
      this.world.setHighlight('spare_cable', true);
      this.el.taskText.textContent = 'الخطوة 4/5: التقط الكابل السليم من الرف الثاني لتوصيله بين المقبس الجداري والمشترك.';
    } else if (this.s5Phase === 4) {
      this.world.setHighlight('power_strip_switch', true);
      this.el.taskText.textContent = 'الخطوة 5/5: أعد فتح مفتاح المشترك بعد التأكد من سلامة التوصيل.';
      this.setCaption('استبدال الكابل الآمن', 'تم توصيل الكابل السليم بنجاح! اضغط الآن على مفتاح المشترك لإعادة تشغيل الطاقة بأمان.', false);
    }
  }

  // ----- SCENE 6: DECISION Q3 + HANDS-ON SYSTEM BOOT (7:32) -----
  _runScene6() {
    this.s6Phase = 0;
    this.world.setProjectorOn(false);
    this.world.setPcPowerOn(false);
    this.world.setMonitorState('off');
    this.world.setBoardState('off');
    this.setHudMeta('scene6', 'اتخذ القرار الثالث حول تسلسل التشغيل، ثم نفّذ التشغيل بيدك.');
    this.controls.teleportTo(1.9, -1.9, 0.25, true);
    this._presentDecision('Q3', () => {
      this.s6Phase = 1;
      this._refreshScene6Boot();
    });
  }

  _refreshScene6Boot() {
    this.world.clearAllHighlights();
    if (this.s6Phase === 1) {
      this.world.setHighlight('projector_remote', true);
      this.el.taskText.textContent = 'التنفيذ العملي (1/3): اضغط على «جهاز التحكم عن بعد» على المكتب لتشغيل جهاز العرض وتأكيد مصدر الإدخال.';
    } else if (this.s6Phase === 2) {
      this.world.setHighlight('pc_power_btn', true);
      this.el.taskText.textContent = 'التنفيذ العملي (2/3): اضغط على «زر تشغيل حاسب المعلم» لتشغيل النظام.';
    } else if (this.s6Phase === 3) {
      this.world.setHighlight('pc_monitor', true);
      this.el.taskText.textContent = 'التنفيذ العملي (3/3): اضغط على «شاشة الحاسب» لفتح برنامج السبورة بعد ظهور الصورة.';
    }
  }

  // ----- SCENE 7: DISPLAY RESOLUTION CHECK (7:42) -----
  async _runScene7() {
    this.world.setProjectorOn(true);
    this.world.setPcPowerOn(true);
    this.world.setBoardState('cropped');
    this.world.setMonitorState('settings');
    this.setHudMeta('scene7', 'لاحظ قص الصورة على السبورة، ثم انقر على «شاشة الحاسب» لضبط دقة العرض المناسبة.');
    this.controls.teleportTo(1.2, -1.8, 0.4, true);
    this.world.setHighlight('pc_monitor', true);

    await this.speak('s7_prompt');
    this.setCaption(
      'توجيه المهمة',
      'انظر إلى السبورة: الأطراف وشريط المهام مقصوصان! انقر على شاشة الحاسب المضيئة لفتح «إعدادات العرض».',
      false,
      { label: 'فتح إعدادات العرض على الحاسب 🖥', onClick: () => this._openDisplaySettingsModal() }
    );
  }

  _openDisplaySettingsModal() {
    this.openModal({
      tag: 'شاشة محاكاة — إعدادات العرض (Windows Display Settings)',
      title: 'اختر دقة العرض المناسبة للسبورة التفاعلية',
      bodyHTML: `
        <div class="sim-screen-box">
          <div class="sim-screen-header">⚙ دقة العرض الحالية: 1024 × 768 (الصورة مقصوصة الأطراف)</div>
          <button type="button" class="sim-btn" id="res-1024">
            <span>1024 × 768 (تُبقي الأطراف مقصوصة)</span>
          </button>
          <button type="button" class="sim-btn" id="res-1920">
            <span>1920 × 1080 (دقة كاملة مطابقة للسبورة)</span>
            <span class="sim-rec-tag">موصى به لهذه الشاشة</span>
          </button>
          <button type="button" class="sim-btn" id="res-1280">
            <span>1280 × 720 (تُظهر الصورة ممددة أفقياً)</span>
          </button>
        </div>
      `
    });
    document.getElementById('res-1024').addEventListener('click', () => {
      this.audio.playError();
      this.logger.data.resolutionErrors += 1;
      this.world.setBoardState('cropped');
      this.speak('s7_wrong_res');
    });
    document.getElementById('res-1280').addEventListener('click', () => {
      this.audio.playError();
      this.logger.data.resolutionErrors += 1;
      this.world.setBoardState('stretched');
      this.speak('s7_wrong_res');
    });
    document.getElementById('res-1920').addEventListener('click', async () => {
      this.closeModal();
      this.world.setBoardState('fitted');
      this.world.setHighlight('pc_monitor', false);
      this.audio.playSuccess();
      this.controls.triggerHaptic(0.6, 70);
      this.controls.lookAtWorldPoint(new THREE.Vector3(-0.3, 1.78, -4.38));
      await this.speak('s7_ok');
      this.audio.playMessageChime();
      setTimeout(() => this.enterScene('scene8'), 950);
    });
  }

  // ----- SCENE 8: DECISION Q4 — SAMI'S VOICE MESSAGE (7:54) -----
  async _runScene8() {
    this.setHudMeta('scene8', 'استمع لرسالة أ. سامي الصوتية واتخذ القرار الرابع بشأن المعايرة.');
    this.controls.teleportTo(-0.2, -1.6, 0, true);
    await this.speak('s8_sami_msg', new THREE.Vector3(0, 1.5, -1.2));
    this._presentDecision('Q4', () => this.enterScene('scene9'));
  }

  // ----- SCENE 9: CALIBRATION + TEST DRAWING (7:56) -----
  async _runScene9() {
    this.world.setBoardState('fitted');
    this.world.setMonitorState('calibrate');
    this.setHudMeta('scene9', 'اضغط على شاشة الحاسب أو السبورة لفتح أمر «معايرة السبورة» ولمس النقاط الأربع.');
    this.controls.teleportTo(-0.2, -1.65, 0, true);
    this.world.setHighlight('whiteboard', true);
    this.world.setHighlight('pc_monitor', true);

    await this.speak('s9_start');
    this.setCaption(
      'معايرة السبورة التفاعلية',
      'اضغط على السبورة التفاعلية (أو الزر أدناه) لبدء المعايرة ذات النقاط الأربع والكتابة التجريبية.',
      false,
      { label: 'بدء معايرة السبورة الآن ⌖', onClick: () => this.calibUI.start() }
    );
  }

  async _onCalibrationFinished(snapshotCanvas) {
    this.world.clearAllHighlights();
    this.world.setBoardState('calibrated_done', snapshotCanvas);
    await this.speak('s9_done');
    setTimeout(() => this.enterScene('scene10'), 900);
  }

  // ----- SCENE 10: FINALE + REFLECTION (ك 4/3) + SESSION LOG EXPORT (8:00) -----
  async _runScene10() {
    this.setHudMeta('scene10', 'بدأت الحصة في موعدها! أجب عن سؤال التأمل الختامي لحفظ سجل أدائك.');
    this.world.setClassroomCrowd(true, true);
    this.world.setHassanPose('idle');
    this.controls.teleportTo(-0.5, 1.9, -0.05, true);
    this.audio.playClassroomMurmur(false);

    await this.showCinematic('الساعة 8:00 صباحاً تماماً', 'دخول أ. سامي والتلاميذ وبداية الحصة الأولى', 'الفصل الذكي جاهز ومعاير في موعده بالضبط', 2200);
    await this.speak('s10_sami_thanks', this.world.getSamiPosition());
    this.world.setClassroomCrowd(true, false);
    await this.speak('s10_hassan_reflect');
    this._openReflectionModal();
  }

  _openReflectionModal() {
    const rq = REFLECTION_QUESTION;
    const btnsHtml = rq.options
      .map((opt, idx) => `<button type="button" class="choice-btn" data-ridx="${idx}">${opt}</button>`)
      .join('');
    this.openModal({
      tag: rq.tag,
      title: rq.title,
      bodyHTML: `<p>اختر التبرير الإجرائي الأدق مما يلي:</p><div class="choice-list">${btnsHtml}</div>`
    });
    this.el.modalBody.querySelectorAll('.choice-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.dataset.ridx);
        const isCorrect = idx === rq.correctIndex;
        this.logger.recordReflection(idx, isCorrect);
        this.logger.finish();
        this.closeModal();
        if (isCorrect) this.audio.playSuccess();
        await this.speak(isCorrect ? 's10_reflect_ok' : 's10_reflect_fb');
        this._showCompletionSummary();
      });
    });
  }

  _showCompletionSummary() {
    const d = this.logger.data;
    const totalErr = this.logger.getTotalDecisionErrors();
    const mins = Math.floor(d.activeDurationSec / 60);
    const secs = Math.round(d.activeDurationSec % 60);
    const timeFormatted = `${mins} د ${secs} ث`;
    const lvlMap = { low: 'منخفض (حاسب)', medium: 'متوسط (لمس)', high: 'مرتفع (VR)' };

    this.openModal({
      tag: 'تمت القصة الأولى بنجاح ✓ — حفظ سجل الأداء (Session Log)',
      title: 'ملخص أداء الطالب وتصدير بيانات التجربة',
      bodyHTML: `
        <p style="margin-bottom:8px;">رمز الطالب: <strong>${d.studentId}</strong> &nbsp;|&nbsp; مستوى الانغماس: <strong>${lvlMap[d.immersionLevel]}</strong></p>
        <div class="metrics-grid">
          <div class="metric-tile"><div class="metric-val">${timeFormatted}</div><div class="metric-lbl">الزمن الفعلي للجلسة</div></div>
          <div class="metric-tile"><div class="metric-val">${totalErr}</div><div class="metric-lbl">أخطاء نقاط القرار (ق1–ق4)</div></div>
          <div class="metric-tile"><div class="metric-val">${d.safetyInterlockWarnings}</div><div class="metric-lbl">تنبيهات السلامة (المشترك)</div></div>
          <div class="metric-tile"><div class="metric-val">${d.calibrationMisses}</div><div class="metric-lbl">محاولات المعايرة غير الدقيقة</div></div>
          <div class="metric-tile"><div class="metric-val">${d.helpClicks}</div><div class="metric-lbl">نقرات زر المساعدة</div></div>
          <div class="metric-tile"><div class="metric-val">${d.reflectionCorrect ? 'صحيح ✓' : 'تم التوجيه'}</div><div class="metric-lbl">سؤال التأمل (ك 4/3)</div></div>
        </div>
        <div class="phone-chat" style="text-align:center;margin-top:12px;">
          <strong>اللقطة الختامية:</strong> غداً — الإثنين: زيارة موجهة العلوم للفصل الذكي (القصة الثانية)
        </div>
      `,
      footerButtons: [
        { label: '📥 تحميل السجل Excel (CSV)', className: 'btn-teal', onClick: () => this.logger.downloadCSV() },
        { label: '📥 تحميل السجل (JSON)', className: 'btn-primary', onClick: () => this.logger.downloadJSON() },
        { label: '🏠 القائمة الرئيسة / تجربة مستوى آخر', className: 'btn-secondary', onClick: () => this.returnToMenu() }
      ]
    });
  }

  // =========================================================
  // SPIRAL-BRANCHING DECISION ENGINE (Q1–Q4, ع1–ع8)
  // =========================================================
  _presentDecision(qId, onPass) {
    const dec = DECISIONS[qId];
    const disabledSet = this.decisionDisabled[qId];
    const errCount = this.decisionErrors[qId];
    const highlightCorrect = errCount >= 2;

    const optionsHtml = dec.options
      .map((opt, idx) => {
        const isDis = disabledSet.has(idx);
        const glow = highlightCorrect && idx === dec.correctIndex ? 'hint-glow' : '';
        return `<button type="button" class="choice-btn ${glow}" data-oidx="${idx}" ${isDis ? 'disabled' : ''}>${opt.label}</button>`;
      })
      .join('');

    const hintBanner = highlightCorrect
      ? `<div class="inspect-status inspect-ok" style="display:block;margin-bottom:8px;">💡 بعد خطأين، تم إبراز الخيار الصحيح بإطار مضيء — راجع المنطق الإجرائي ثم اختره للمتابعة.</div>`
      : '';

    this.openModal({
      tag: dec.tag,
      title: dec.title,
      bodyHTML: `${hintBanner}<p>${dec.prompt}</p><div class="choice-list">${optionsHtml}</div>`
    });

    if (highlightCorrect) {
      this.speak(dec.hintAudio);
    }

    this.el.modalBody.querySelectorAll('.choice-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.dataset.oidx);
        const opt = dec.options[idx];
        const isCorrect = idx === dec.correctIndex;
        this.closeModal();

        if (isCorrect) {
          this.logger.recordDecisionAttempt(qId, idx, true, null);
          this.audio.playSuccess();
          this.controls.triggerHaptic(0.65, 80);

          if (qId === 'Q4' && opt.studentReplyText) {
            // Show text-only protagonist reply in simulated phone chat (NO protagonist audio!)
            this.openModal({
              tag: 'رد البطل (نصي فقط — محايد جندرياً)',
              title: 'تم إرسال الرد النصي إلى أ. سامي',
              bodyHTML: `
                <div class="phone-chat">
                  <strong>رسالتك النصية إلى أ. سامي:</strong>
                  <div class="phone-msg">«${opt.studentReplyText}»</div>
                </div>
              `
            });
            await this.speak(opt.correctAudio, new THREE.Vector3(0, 1.5, -1.5));
            this.closeModal();
          } else {
            await this.speak(opt.correctAudio);
          }
          onPass();
        } else {
          // Wrong option -> Play dedicated Consequence Scene (ع1..ع8) -> Return to Decision!
          this.decisionErrors[qId] += 1;
          disabledSet.add(idx);
          this.logger.recordDecisionAttempt(qId, idx, false, opt.consequenceCode);
          this.audio.playError();
          this.controls.triggerHaptic(0.85, 110);
          await this._playConsequence(opt.consequenceCode, opt.consequenceTitle, opt.consequenceAudio);
          this._presentDecision(qId, onPass);
        }
      });
    });
  }

  async _playConsequence(code, title, feedbackAudioId) {
    this.setCaption(title, 'جاري عرض عاقبة الاختيار داخل الموقف...', true);

    if (code === 'ع1') {
      // Sparks at frayed cable because power strip switch is ON!
      this.controls.lookAtWorldPoint(new THREE.Vector3(4.32, 1.13, -3.35));
      this.world.triggerSparks(true);
      this.audio.playSparks(new THREE.Vector3(4.32, 1.13, -3.35));
      await new Promise((r) => setTimeout(r, 1700));
      this.world.triggerSparks(false);
    } else if (code === 'ع2') {
      // Dark whiteboard cannot calibrate
      this.controls.lookAtWorldPoint(new THREE.Vector3(-0.3, 1.78, -4.38));
      await new Promise((r) => setTimeout(r, 1100));
    } else if (code === 'ع3') {
      // Tape wrapped + buzz + smoke rising
      this.controls.lookAtWorldPoint(new THREE.Vector3(4.32, 1.13, -3.35));
      this.world.triggerSmoke(true);
      this.audio.playBuzzSmoke(new THREE.Vector3(4.32, 1.13, -3.35));
      await new Promise((r) => setTimeout(r, 2000));
      this.world.triggerSmoke(false);
    } else if (code === 'ع4') {
      // Mr. Hassan stands at back desk pointing to spotlighted Safety Poster
      this.world.setHassanPose('pointing_safety');
      this.world.setSafetySpotlight(true);
      this.controls.lookAtWorldPoint(new THREE.Vector3(4.45, 2.0, -0.2));
      await new Promise((r) => setTimeout(r, 1400));
    } else if (code === 'ع5') {
      // PC opens app while whiteboard stays dark
      this.world.setPcPowerOn(true);
      this.world.setMonitorState('app_only');
      this.world.setBoardState('off');
      this.controls.lookAtWorldPoint(new THREE.Vector3(-0.3, 1.78, -4.38));
      await new Promise((r) => setTimeout(r, 1400));
    } else if (code === 'ع6') {
      // Projector blue screen, no PC / touch
      this.world.setProjectorOn(true);
      this.world.setBoardState('blue');
      this.controls.lookAtWorldPoint(new THREE.Vector3(-0.3, 1.78, -4.38));
      await new Promise((r) => setTimeout(r, 1400));
    } else if (code === 'ع7') {
      // Flash-Forward with Fade to White + Mr. Sami + 6 students + misaligned "القلب" + laughter
      await this.showCinematic('مشهد استباقي (ع7) — بعد 20 دقيقة', 'أثناء الحصة الأولى أمام التلاميذ', 'أ. سامي يحاول الكتابة على السبورة دون معايرة...', 1900, true);
      this.world.setClassroomCrowd(true, true);
      this.world.setBoardState('flash_error');
      this.controls.lookAtWorldPoint(new THREE.Vector3(-0.3, 1.78, -4.38));
      this.audio.playClassroomMurmur(true);
      await new Promise((r) => setTimeout(r, 2400));
      await this.showCinematic('العودة للوقت الحقيقي', 'الساعة 7:54 صباحاً', 'لا يزال لديك وقت لتنفيذ المعايرة قبل دخول التلاميذ', 1400, true);
      this.world.setClassroomCrowd(false, false);
      this.world.setBoardState('fitted');
    } else if (code === 'ع8') {
      // Zoomed image still misaligned
      this.world.setBoardState('flash_error');
      this.controls.lookAtWorldPoint(new THREE.Vector3(-0.3, 1.78, -4.38));
      await new Promise((r) => setTimeout(r, 1500));
      this.world.setBoardState('fitted');
    }

    await this.speak(feedbackAudioId);

    // Clean up temporary consequence states
    if (code === 'ع4') {
      this.world.setSafetySpotlight(false);
      this.world.setHassanPose('seated');
    }
    if (code === 'ع5' || code === 'ع6') {
      this.world.setPcPowerOn(false);
      this.world.setProjectorOn(false);
      this.world.setMonitorState('off');
      this.world.setBoardState('off');
    }
  }

  // =========================================================
  // 3D WORLD CLICK / TOUCH / VR RAY INTERACTION HANDLER
  // =========================================================
  async handleWorldInteract(id) {
    if (!this.el.modalBackdrop.classList.contains('hidden') || this.paused) return;

    // --- TUTORIAL INTERACTIONS ---
    if (this.currentScene === 'tutorial') {
      if (id === 'tut_sign' && this.tutStep === 0) {
        this.audio.playSuccess();
        this.tutStep = 1;
        this.world.clearAllHighlights();
        this.world.setHighlight('tut_waypoint', true);
        this.el.taskText.textContent = 'الخطوة 2/7: انقر/المس العلامة المضيئة على الأرض أمام طاولة التهيئة للتنقل إليها.';
        this.speak('tut_move');
      } else if (id === 'tut_waypoint' && this.tutStep === 1) {
        this.audio.playClick();
        this.controls.teleportTo(-0.4, -0.75, 0, true);
        this.tutStep = 2;
        this.world.clearAllHighlights();
        this.world.setHighlight('tut_lamp', true);
        this.el.taskText.textContent = 'الخطوة 3/7: اضغط على «مصباح الطاولة» المضيء لتشغيله.';
        this.speak('tut_lamp');
      } else if (id === 'tut_lamp' && this.tutStep === 2) {
        this.world.setTutLamp(true);
        this.audio.playSnap();
        this.controls.triggerHaptic(0.55, 60);
        this.tutStep = 3;
        this.world.clearAllHighlights();
        this.world.setHighlight('tut_cable', true);
        this.el.taskText.textContent = 'الخطوة 4/7: اضغط على «الكابل التجريبي» لالتقاطه ثم اضغط على «سلة الأدوات».';
        this.speak('tut_cable');
      } else if (id === 'tut_cable' && this.tutStep === 3 && !this.tutHasCable) {
        this.tutHasCable = true;
        this.audio.playClick();
        this.world.clearAllHighlights();
        this.world.setHighlight('tut_basket', true);
        this.el.taskText.textContent = 'الخطوة 4/7: ممتاز! الآن اضغط على «سلة الأدوات» لوضع الكابل داخلها.';
      } else if (id === 'tut_basket' && this.tutStep === 3 && this.tutHasCable) {
        this.world.moveTutCableToBasket();
        this.audio.playSnap();
        this.controls.triggerHaptic(0.55, 60);
        this.tutStep = 4;
        this.world.clearAllHighlights();
        this.world.setHighlight('tut_screen', true);
        this.el.taskText.textContent = 'الخطوة 5/7: اضغط على «الشاشة المحاكاة» التجريبية لتأكيد جاهزيتك.';
        this.speak('tut_screen');
      } else if (id === 'tut_screen' && this.tutStep === 4) {
        this.world.setTutScreenReady();
        this.audio.playSuccess();
        this.tutStep = 5;
        this.world.clearAllHighlights();
        this.el.taskText.textContent = 'الخطوة 6/7: اضغط على زر «؟ مساعدة» الأخضر في الشريط العلوي لتجربته.';
        this.speak('tut_help');
      } else if (id === 'tut_door' && this.tutStep === 6) {
        this.audio.playDoorOpen();
        this.logger.data.tutorialCompleted = true;
        this.logger.logEvent('tutorial_completed');
        this.enterScene('scene1');
      }
      return;
    }

    // --- SCENE 1 ---
    if (this.currentScene === 'scene1' && id === 'desk_waypoint') {
      this._arriveAtDeskScene1();
      return;
    }

    // --- SCENE 3: 4-SPOT INSPECTION ---
    if (this.currentScene === 'scene3') {
      if (['power_strip_switch', 'power_cable_frayed', 'hdmi_cable', 'usb_cable'].includes(id)) {
        this.audio.playClick();
        this._openInspectionModal(id);
      }
      return;
    }

    // --- SCENE 5: SAFE CABLE REPLACEMENT ---
    if (this.currentScene === 'scene5') {
      if (id === 'power_cable_frayed' && this.s5Phase === 0 && this.powerStripOn) {
        // SAFETY INTERLOCK TRIGGERED!
        this.logger.data.safetyInterlockWarnings += 1;
        this.logger.logEvent('safety_interlock_triggered');
        this.audio.playError();
        this.controls.triggerHaptic(0.9, 120);
        this.speak('s5_safety_stop');
        return;
      }
      if (id === 'power_strip_switch' && this.s5Phase === 0) {
        this.powerStripOn = false;
        this.world.setPowerStripOn(false);
        this.audio.playClick();
        this.controls.triggerHaptic(0.5, 55);
        this.s5Phase = 1;
        this._refreshScene5Visuals();
        this.speak('s5_switch_off');
      } else if (id === 'power_cable_frayed' && this.s5Phase === 1) {
        this.world.frayedCableGroup.visible = false;
        this.audio.playSnap();
        this.controls.triggerHaptic(0.6, 65);
        this.s5Phase = 2;
        this._refreshScene5Visuals();
      } else if (id === 'tools_cabinet' && this.s5Phase === 2) {
        this.world.setCabinetOpen(true);
        this.audio.playDoorOpen();
        this.controls.teleportTo(2.95, -1.65, -1.5, true);
        this.s5Phase = 3;
        this._refreshScene5Visuals();
      } else if ((id === 'spare_cable' || id === 'tools_cabinet') && this.s5Phase === 3) {
        this.world.setCableReplaced(true);
        this.audio.playSnap();
        this.controls.triggerHaptic(0.7, 75);
        this.controls.teleportTo(3.05, -2.65, -1.25, true);
        this.s5Phase = 4;
        this._refreshScene5Visuals();
      } else if (id === 'power_strip_switch' && this.s5Phase === 4) {
        this.powerStripOn = true;
        this.world.setPowerStripOn(true);
        this.audio.playSuccess();
        this.controls.triggerHaptic(0.6, 70);
        this.world.clearAllHighlights();
        await this.speak('s5_done');
        this.enterScene('scene6');
      }
      return;
    }

    // --- SCENE 6: HANDS-ON BOOT ---
    if (this.currentScene === 'scene6') {
      if (id === 'projector_remote' && this.s6Phase === 1) {
        this.world.setProjectorOn(true);
        this.world.setBoardState('blue');
        this.audio.playSnap();
        this.controls.triggerHaptic(0.55, 60);
        this.s6Phase = 2;
        this._refreshScene6Boot();
      } else if (id === 'pc_power_btn' && this.s6Phase === 2) {
        this.world.setPcPowerOn(true);
        this.world.setMonitorState('desktop');
        this.world.setBoardState('cropped');
        this.audio.playSnap();
        this.controls.triggerHaptic(0.55, 60);
        this.s6Phase = 3;
        this._refreshScene6Boot();
      } else if (id === 'pc_monitor' && this.s6Phase === 3) {
        this.audio.playSuccess();
        this.world.clearAllHighlights();
        await this.speak('s6_boot_done');
        this.enterScene('scene7');
      }
      return;
    }

    // --- SCENE 7: DISPLAY SETTINGS ---
    if (this.currentScene === 'scene7' && (id === 'pc_monitor' || id === 'whiteboard')) {
      this.audio.playClick();
      this._openDisplaySettingsModal();
      return;
    }

    // --- SCENE 9: CALIBRATION ---
    if (this.currentScene === 'scene9' && (id === 'pc_monitor' || id === 'whiteboard')) {
      this.audio.playClick();
      this.calibUI.start();
    }
  }

  _startRenderLoop() {
    const clock = new THREE.Clock();
    this.renderer.setAnimationLoop(() => {
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.elapsedTime;
      if (!this.paused) {
        this.controls.update(dt);
        this.world.update(dt, elapsed);
        this.audio.updateListener(this.camera);
      }
      this.renderer.render(this.scene, this.camera);
    });
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__story1App = new Story1App();
});
