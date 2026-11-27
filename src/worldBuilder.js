import * as THREE from 'three';

// Helper: draw crisp Arabic text onto a CanvasTexture
function makeSignTexture(width, height, drawFn) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  drawFn(ctx, width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { canvas, ctx, tex };
}

function createCharacterAvatar({ shirtColor, pantsColor, jacketColor = null, hairColor = 0x2a211b, glasses = false, scale = 1.0 }) {
  const g = new THREE.Group();
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xe3b48c, roughness: 0.65 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.7 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: pantsColor, roughness: 0.8 });
  const hairMat = new THREE.MeshStandardMaterial({ color: hairColor, roughness: 0.85 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6 });

  // Legs
  const legGeo = new THREE.CylinderGeometry(0.075, 0.065, 0.78, 12);
  const leftLeg = new THREE.Mesh(legGeo, pantsMat);
  leftLeg.position.set(-0.11, 0.41, 0);
  const rightLeg = new THREE.Mesh(legGeo, pantsMat);
  rightLeg.position.set(0.11, 0.41, 0);
  g.add(leftLeg, rightLeg);

  // Shoes
  const shoeGeo = new THREE.BoxGeometry(0.13, 0.08, 0.24);
  const lShoe = new THREE.Mesh(shoeGeo, shoeMat);
  lShoe.position.set(-0.11, 0.04, 0.04);
  const rShoe = new THREE.Mesh(shoeGeo, shoeMat);
  rShoe.position.set(0.11, 0.04, 0.04);
  g.add(lShoe, rShoe);

  // Torso
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.58, 0.22), jacketColor ? new THREE.MeshStandardMaterial({ color: jacketColor, roughness: 0.65 }) : shirtMat);
  torso.position.set(0, 1.08, 0);
  torso.castShadow = true;
  g.add(torso);

  if (jacketColor) {
    // Shirt V-front & tie
    const front = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.44, 0.23), shirtMat);
    front.position.set(0, 1.12, 0.005);
    g.add(front);
  }

  // Arms (pivoted at shoulder for pointing/gestures)
  const armGeo = new THREE.CylinderGeometry(0.055, 0.048, 0.56, 10);
  armGeo.translate(0, -0.24, 0);
  const armMat = jacketColor ? new THREE.MeshStandardMaterial({ color: jacketColor, roughness: 0.65 }) : shirtMat;

  const leftArm = new THREE.Group();
  leftArm.position.set(-0.27, 1.32, 0);
  const lArmMesh = new THREE.Mesh(armGeo, armMat);
  const lHand = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), skinMat);
  lHand.position.set(0, -0.53, 0);
  leftArm.add(lArmMesh, lHand);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.27, 1.32, 0);
  const rArmMesh = new THREE.Mesh(armGeo, armMat);
  const rHand = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), skinMat);
  rHand.position.set(0, -0.53, 0);
  rightArm.add(rArmMesh, rHand);
  g.add(leftArm, rightArm);

  // Head group
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.53, 0);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.145, 18, 18), skinMat);
  headGroup.add(head);

  // Hair cap
  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.152, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
    hairMat
  );
  hair.position.y = 0.015;
  headGroup.add(hair);

  // Eyes
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x111827 });
  const lEye = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 8), eyeMat);
  lEye.position.set(-0.048, 0.015, 0.132);
  const rEye = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 8), eyeMat);
  rEye.position.set(0.048, 0.015, 0.132);
  headGroup.add(lEye, rEye);

  if (glasses) {
    const rimMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.6, roughness: 0.3 });
    const lRim = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.005, 8, 18), rimMat);
    lRim.position.set(-0.048, 0.015, 0.142);
    const rRim = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.005, 8, 18), rimMat);
    rRim.position.set(0.048, 0.015, 0.142);
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.006, 0.006), rimMat);
    bridge.position.set(0, 0.015, 0.142);
    headGroup.add(lRim, rRim, bridge);
  }

  g.add(headGroup);
  g.scale.setScalar(scale);

  g.userData.parts = { headGroup, leftArm, rightArm, leftLeg, rightLeg, torso };
  return g;
}

export class SmartClassroomWorld {
  constructor(scene) {
    this.scene = scene;
    this.interactables = [];
    this.highlights = new Map();
    this.particles = { sparks: null, smoke: null };
    this.sparkActive = false;
    this.smokeActive = false;
    this.clockTime = '07:15';
    this.boardState = 'off';
    this.monitorState = 'off';
    this.cabinetOpen = false;
    this.hassanPose = 'idle'; // 'idle' | 'modeling' | 'seated' | 'pointing_safety'
    this.samiWriting = false;

    this._setupLighting();
    this.prepGroup = this._buildPrepCorner();
    this.classGroup = this._buildSmartClassroom();
    this.scene.add(this.prepGroup);
    this.scene.add(this.classGroup);
  }

  _setupLighting() {
    this.scene.background = new THREE.Color(0xdbe7f3);
    const hemi = new THREE.HemisphereLight(0xfffaf0, 0x7c8ea6, 0.95);
    this.scene.add(hemi);

    const dir = new THREE.DirectionalLight(0xfff6e5, 0.85);
    dir.position.set(-4, 7, 4);
    this.scene.add(dir);

    const fill = new THREE.PointLight(0xe0f2fe, 0.45, 16);
    fill.position.set(2.5, 2.8, 0);
    this.scene.add(fill);
  }

  _registerInteractable(obj, id, label) {
    obj.userData.interactId = id;
    obj.userData.label = label;
    obj.traverse((child) => {
      if (child.isMesh) {
        child.userData.interactId = id;
        child.userData.label = label;
      }
    });
    this.interactables.push(obj);
  }

  _addHighlightRing(parent, id, radius = 0.26, pos = new THREE.Vector3(), rotX = -Math.PI / 2, color = 0x14b8a6) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(radius * 0.72, radius, 32),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    ring.position.copy(pos);
    ring.rotation.x = rotX;
    ring.visible = false;
    parent.add(ring);
    this.highlights.set(id, ring);
    return ring;
  }

  setHighlight(id, visible) {
    const r = this.highlights.get(id);
    if (r) r.visible = visible;
  }

  clearAllHighlights() {
    for (const r of this.highlights.values()) r.visible = false;
  }

  setZone(zone) {
    const isPrep = zone === 'prep';
    this.prepGroup.visible = isPrep;
    this.classGroup.visible = !isPrep;
  }

  // ========================================================
  // ZONE 1: ENTRY PREP CORNER (Tutorial Scene — 7 Steps)
  // ========================================================
  _buildPrepCorner() {
    const g = new THREE.Group();

    // Floor
    const floorTex = makeSignTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 0, w, h);
      ctx.beginPath();
      ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h);
      ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2);
      ctx.stroke();
    }).tex;
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
    floorTex.repeat.set(6, 6);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.6 }));
    floor.rotation.x = -Math.PI / 2;
    g.add(floor);

    // Walls
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xf6f3ea, roughness: 0.9 });
    const dadoMat = new THREE.MeshStandardMaterial({ color: 0x3b6e8c, roughness: 0.8 });
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(7, 3.3, 0.15), wallMat);
    backWall.position.set(0, 1.65, -3.4);
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.15, 3.3, 7), wallMat);
    leftWall.position.set(-3.4, 1.65, 0);
    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.15, 3.3, 7), wallMat);
    rightWall.position.set(3.4, 1.65, 0);
    const frontWall = new THREE.Mesh(new THREE.BoxGeometry(7, 3.3, 0.15), wallMat);
    frontWall.position.set(0, 1.65, 3.4);
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), new THREE.MeshStandardMaterial({ color: 0xffffff }));
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = 3.3;
    g.add(backWall, leftWall, rightWall, frontWall, ceiling);

    // Lower dado trim
    const dado = new THREE.Mesh(new THREE.BoxGeometry(6.9, 1.0, 0.18), dadoMat);
    dado.position.set(0, 0.5, -3.38);
    g.add(dado);

    // Welcome Sign on Left Wall (Step 1 target)
    const signTex = makeSignTexture(640, 300, (ctx, w, h) => {
      ctx.fillStyle = '#1b365d';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#14b8a6';
      ctx.lineWidth = 10;
      ctx.strokeRect(12, 12, w - 24, h - 24);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 42px Cairo, Tahoma, Arial';
      ctx.textAlign = 'center';
      ctx.fillText('مدرسة النور الإعدادية', w / 2, 105);
      ctx.fillStyle = '#5eead4';
      ctx.font = 'bold 30px Cairo, Tahoma, Arial';
      ctx.fillText('ركن التهيئة التدريبي الموحّد', w / 2, 168);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '24px Cairo, Tahoma, Arial';
      ctx.fillText('التدريب القبلي على أدوات التفاعل والتنقل', w / 2, 225);
    }).tex;
    const welcomeSign = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.78, 1.6), new THREE.MeshStandardMaterial({ map: signTex }));
    welcomeSign.position.set(-3.28, 1.8, -0.6);
    g.add(welcomeSign);
    this._registerInteractable(welcomeSign, 'tut_sign', 'لوحة الترحيب — انقر لتأكيد الرؤية');
    this._addHighlightRing(g, 'tut_sign', 0.55, new THREE.Vector3(-3.22, 1.8, -0.6), 0, 0xf59e0b).rotation.y = Math.PI / 2;

    // Smart Classroom Door on Back Wall (Step 7 target)
    const doorGroup = new THREE.Group();
    doorGroup.position.set(1.5, 0, -3.3);
    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.25, 2.35, 0.14), new THREE.MeshStandardMaterial({ color: 0x334155 }));
    doorFrame.position.y = 1.175;
    const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(1.08, 2.22, 0.08), new THREE.MeshStandardMaterial({ color: 0x7c4a2d, roughness: 0.65 }));
    doorPanel.position.set(0, 1.11, 0.03);
    const handle = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 10), new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.8 }));
    handle.position.set(-0.38, 1.05, 0.09);
    const plaqueTex = makeSignTexture(360, 110, (ctx, w, h) => {
      ctx.fillStyle = '#0f766e';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 34px Cairo, Tahoma, Arial';
      ctx.textAlign = 'center';
      ctx.fillText('الفصل الذكي', w / 2, 68);
    }).tex;
    const plaque = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.22, 0.03), new THREE.MeshStandardMaterial({ map: plaqueTex }));
    plaque.position.set(0, 1.72, 0.08);
    doorGroup.add(doorFrame, doorPanel, handle, plaque);
    g.add(doorGroup);
    this._registerInteractable(doorGroup, 'tut_door', 'باب الفصل الذكي — اضغط للدخول للقصة الأولى');
    this._addHighlightRing(g, 'tut_door', 0.45, new THREE.Vector3(1.5, 1.1, -3.18), 0, 0x22c55e);

    // Practice Table in center-front (Step 2-5)
    const tableGroup = new THREE.Group();
    tableGroup.position.set(-0.4, 0, -2.0);
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x9c6b43, roughness: 0.65 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.5, roughness: 0.4 });
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.07, 0.85), woodMat);
    top.position.y = 0.82;
    tableGroup.add(top);
    [[-0.75, -0.34], [0.75, -0.34], [-0.75, 0.34], [0.75, 0.34]].forEach(([x, z]) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.82, 0.06), metalMat);
      leg.position.set(x, 0.41, z);
      tableGroup.add(leg);
    });
    g.add(tableGroup);

    // Floor Waypoint in front of practice table (Step 2)
    const wpMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.42, 0.03, 28),
      new THREE.MeshBasicMaterial({ color: 0x14b8a6, transparent: true, opacity: 0.72 })
    );
    wpMesh.position.set(-0.4, 0.02, -0.8);
    g.add(wpMesh);
    this._registerInteractable(wpMesh, 'tut_waypoint', 'علامة الوقوف أمام طاولة التهيئة — انقر للانتقال');
    this._addHighlightRing(g, 'tut_waypoint', 0.52, new THREE.Vector3(-0.4, 0.04, -0.8), -Math.PI / 2, 0xfef08a);

    // Practice Desk Lamp (Step 3)
    const lampGroup = new THREE.Group();
    lampGroup.position.set(-1.0, 0.86, -2.0);
    const lBase = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.05, 16), metalMat);
    const lStem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.34, 10), metalMat);
    lStem.position.y = 0.18;
    const lShade = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.16, 16, 1, true), new THREE.MeshStandardMaterial({ color: 0x1e40af, side: THREE.DoubleSide }));
    lShade.position.set(0.06, 0.35, 0);
    lShade.rotation.z = -0.35;
    this.tutLampBulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 12, 12),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, emissive: 0x000000, emissiveIntensity: 0 })
    );
    this.tutLampBulb.position.set(0.07, 0.31, 0);
    this.tutLampLight = new THREE.PointLight(0xfef08a, 0, 4);
    this.tutLampLight.position.set(0.08, 0.25, 0);
    lampGroup.add(lBase, lStem, lShade, this.tutLampBulb, this.tutLampLight);
    g.add(lampGroup);
    this._registerInteractable(lampGroup, 'tut_lamp', 'مصباح الطاولة — اضغط للتشغيل');
    this._addHighlightRing(g, 'tut_lamp', 0.24, new THREE.Vector3(-1.0, 0.87, -2.0), -Math.PI / 2, 0xf59e0b);

    // Practice Cable + Basket (Step 4)
    this.tutCable = new THREE.Mesh(
      new THREE.TorusGeometry(0.11, 0.022, 10, 22),
      new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.4 })
    );
    this.tutCable.rotation.x = Math.PI / 2;
    this.tutCable.position.set(-0.42, 0.88, -1.85);
    g.add(this.tutCable);
    this._registerInteractable(this.tutCable, 'tut_cable', 'كابل تجريبي — التقطه لوضعه في السلة');
    this._addHighlightRing(g, 'tut_cable', 0.22, new THREE.Vector3(-0.42, 0.87, -1.85), -Math.PI / 2, 0x38bdf8);

    const basket = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.16, 0.32),
      new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.7 })
    );
    basket.position.set(0.15, 0.93, -2.0);
    g.add(basket);
    this._registerInteractable(basket, 'tut_basket', 'سلة الأدوات — ضع الكابل التجريبي هنا');
    this._addHighlightRing(g, 'tut_basket', 0.28, new THREE.Vector3(0.15, 1.03, -2.0), -Math.PI / 2, 0x22c55e);

    // Practice Simulated Screen (Step 5)
    this.tutScreenCanvas = makeSignTexture(420, 260, (ctx, w, h) => {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 28px Cairo, Tahoma, Arial';
      ctx.textAlign = 'center';
      ctx.fillText('شاشة محاكاة تدريبية', w / 2, 70);
      ctx.fillStyle = '#0f766e';
      ctx.fillRect(110, 120, 200, 74);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 34px Cairo, Tahoma, Arial';
      ctx.fillText('جاهز ✓', w / 2, 168);
    });
    const screenStand = new THREE.Group();
    screenStand.position.set(-0.4, 1.18, -2.28);
    const scrBody = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.42, 0.04), new THREE.MeshStandardMaterial({ color: 0x1e293b }));
    const scrFace = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.36), new THREE.MeshBasicMaterial({ map: this.tutScreenCanvas.tex }));
    scrFace.position.z = 0.022;
    screenStand.add(scrBody, scrFace);
    g.add(screenStand);
    this._registerInteractable(screenStand, 'tut_screen', 'شاشة المحاكاة التجريبية — اضغط «جاهز»');
    this._addHighlightRing(g, 'tut_screen', 0.38, new THREE.Vector3(-0.4, 1.18, -2.23), 0, 0x14b8a6);

    // Mr. Hassan greeting in Prep Corner
    this.tutHassan = createCharacterAvatar({ shirtColor: 0xe2e8f0, pantsColor: 0x1e293b, jacketColor: 0x1b365d, hairColor: 0x64748b, glasses: true });
    this.tutHassan.position.set(0.65, 0, -2.35);
    this.tutHassan.rotation.y = -0.35;
    g.add(this.tutHassan);

    return g;
  }

  setTutLamp(on) {
    this.tutLampBulb.material.color.setHex(on ? 0xfef08a : 0x94a3b8);
    this.tutLampBulb.material.emissive.setHex(on ? 0xfacc15 : 0x000000);
    this.tutLampBulb.material.emissiveIntensity = on ? 2.2 : 0;
    this.tutLampLight.intensity = on ? 1.8 : 0;
  }

  moveTutCableToBasket() {
    this.tutCable.position.set(0.15, 1.03, -2.0);
  }

  setTutScreenReady() {
    const { ctx, canvas, tex } = this.tutScreenCanvas;
    ctx.fillStyle = '#064e3b';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#6ee7b7';
    ctx.font = 'bold 34px Cairo, Tahoma, Arial';
    ctx.textAlign = 'center';
    ctx.fillText('تمت التجربة بنجاح ✓', canvas.width / 2, 145);
    tex.needsUpdate = true;
  }

  // ========================================================
  // ZONE 2: SMART CLASSROOM (Story 1 — 10 Scenes)
  // ========================================================
  _buildSmartClassroom() {
    const g = new THREE.Group();

    // Tiled Classroom Floor (9m wide x 9m deep)
    const tileTex = makeSignTexture(256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#e5e7eb';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 3;
      ctx.strokeRect(0, 0, w, h);
    }).tex;
    tileTex.wrapS = tileTex.wrapT = THREE.RepeatWrapping;
    tileTex.repeat.set(10, 10);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 9.6), new THREE.MeshStandardMaterial({ map: tileTex, roughness: 0.55 }));
    floor.rotation.x = -Math.PI / 2;
    g.add(floor);

    const wallMat = new THREE.MeshStandardMaterial({ color: 0xf8f5ec, roughness: 0.9 });
    const dadoMat = new THREE.MeshStandardMaterial({ color: 0x2c5282, roughness: 0.8 });
    const ceilMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 });

    // Front wall (z = -4.5), Back wall (z = +4.5), Left wall (x = -4.6), Right wall (x = +4.6)
    const frontWall = new THREE.Mesh(new THREE.BoxGeometry(9.6, 3.6, 0.16), wallMat);
    frontWall.position.set(0, 1.8, -4.5);
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(9.6, 3.6, 0.16), wallMat);
    backWall.position.set(0, 1.8, 4.5);
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.6, 9.6), wallMat);
    leftWall.position.set(-4.6, 1.8, 0);
    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.6, 9.6), wallMat);
    rightWall.position.set(4.6, 1.8, 0);
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 9.6), ceilMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = 3.6;
    g.add(frontWall, backWall, leftWall, rightWall, ceiling);

    // Ceiling LED light panels
    for (const zPos of [-2.0, 1.5]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.05, 0.45), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      panel.position.set(0, 3.57, zPos);
      g.add(panel);
    }

    // Dado trim along walls
    const fDado = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.95, 0.19), dadoMat);
    fDado.position.set(0, 0.475, -4.48);
    const rDado = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.95, 9.4), dadoMat);
    rDado.position.set(4.58, 0.475, 0);
    const lDado = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.95, 9.4), dadoMat);
    lDado.position.set(-4.58, 0.475, 0);
    g.add(fDado, rDado, lDado);

    // Sunlit Windows on Left Wall
    for (const wz of [-1.6, 1.4]) {
      const winFrame = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.45, 1.8), new THREE.MeshStandardMaterial({ color: 0xe2e8f0 }));
      winFrame.position.set(-4.52, 2.05, wz);
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(1.65, 1.3), new THREE.MeshBasicMaterial({ color: 0xbae6fd }));
      glass.rotation.y = Math.PI / 2;
      glass.position.set(-4.45, 2.05, wz);
      g.add(winFrame, glass);
    }

    // ===== INTERACTIVE WHITEBOARD (Front Wall Center) =====
    const boardGroup = new THREE.Group();
    boardGroup.position.set(-0.3, 1.78, -4.38);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(3.25, 1.82, 0.08), new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.65, roughness: 0.3 }));
    const tray = new THREE.Mesh(new THREE.BoxGeometry(3.25, 0.06, 0.18), new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.5 }));
    tray.position.set(0, -0.92, 0.06);

    this.boardCanvasObj = makeSignTexture(1024, 576, () => {});
    this.boardScreen = new THREE.Mesh(new THREE.PlaneGeometry(3.08, 1.68), new THREE.MeshBasicMaterial({ map: this.boardCanvasObj.tex }));
    this.boardScreen.position.z = 0.045;
    boardGroup.add(frame, tray, this.boardScreen);
    g.add(boardGroup);
    this._registerInteractable(boardGroup, 'whiteboard', 'السبورة التفاعلية');
    this._addHighlightRing(g, 'whiteboard', 0.9, new THREE.Vector3(-0.3, 1.78, -4.28), 0, 0xf59e0b);
    this.setBoardState('off');

    // ===== WALL CLOCK (Front Wall Upper Left — updates live!) =====
    this.clockCanvasObj = makeSignTexture(256, 256, () => {});
    const clockMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.28, 0.05, 32),
      [
        new THREE.MeshStandardMaterial({ color: 0x1e293b }),
        new THREE.MeshBasicMaterial({ map: this.clockCanvasObj.tex }),
        new THREE.MeshStandardMaterial({ color: 0x1e293b })
      ]
    );
    clockMesh.rotation.x = Math.PI / 2;
    clockMesh.position.set(-3.1, 2.75, -4.38);
    g.add(clockMesh);
    this.updateClock('07:15');

    // ===== SAFETY GUIDELINES POSTER (Right Wall — highlighted in ع4!) =====
    const safetyTex = makeSignTexture(512, 640, (ctx, w, h) => {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(0, 0, w, 108);
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 10;
      ctx.strokeRect(8, 8, w - 16, h - 16);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 34px Cairo, Tahoma, Arial';
      ctx.textAlign = 'center';
      ctx.fillText('⚠ إرشادات السلامة الكهربائية', w / 2, 68);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 26px Cairo, Tahoma, Arial';
      ctx.textAlign = 'right';
      const rules = [
        '1. افحص جميع التوصيلات قبل التشغيل.',
        '2. أغلق مصدر الكهرباء قبل أي صيانة.',
        '3. استبدل الكابل التالف فوراً بكابل سليم.',
        '4. يُمنع ترقيع الكابلات بالشريط العازل.',
        '5. تأكد من جفاف اليدين وسلامة المخارج.'
      ];
      rules.forEach((r, idx) => ctx.fillText(r, w - 34, 185 + idx * 82));
    }).tex;
    const poster = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.25, 1.0), new THREE.MeshStandardMaterial({ map: safetyTex }));
    poster.position.set(4.48, 2.05, -0.2);
    g.add(poster);
    this.safetySpotLight = new THREE.PointLight(0xfef08a, 0, 4.5);
    this.safetySpotLight.position.set(3.8, 2.1, -0.2);
    g.add(this.safetySpotLight);
    this._addHighlightRing(g, 'safety_poster', 0.65, new THREE.Vector3(4.44, 2.05, -0.2), 0, 0xef4444).rotation.y = -Math.PI / 2;

    // ===== CEILING PROJECTOR + LIGHT BEAM CONE =====
    const projGroup = new THREE.Group();
    projGroup.position.set(-0.3, 3.25, -1.6);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.35, 10), new THREE.MeshStandardMaterial({ color: 0x475569 }));
    pole.position.y = 0.2;
    const projBody = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.36), new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.4 }));
    this.projLens = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.05, 16), new THREE.MeshStandardMaterial({ color: 0x0f172a, emissive: 0x000000 }));
    this.projLens.rotation.x = Math.PI / 2;
    this.projLens.position.set(0, -0.01, -0.19);
    // Beam cone toward whiteboard
    this.projBeam = new THREE.Mesh(
      new THREE.ConeGeometry(1.15, 2.8, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false })
    );
    this.projBeam.position.set(0, -0.72, -1.4);
    this.projBeam.rotation.x = Math.PI * 0.64;
    this.projBeam.visible = false;
    projGroup.add(pole, projBody, this.projLens, this.projBeam);
    g.add(projGroup);

    // ===== TEACHER DESK + PC + MONITOR + PROJECTOR REMOTE (Front-Right x=+2.2, z=-3.2) =====
    const deskGroup = new THREE.Group();
    deskGroup.position.set(2.35, 0, -3.25);
    const deskWood = new THREE.MeshStandardMaterial({ color: 0x8d5b34, roughness: 0.65 });
    const deskTop = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.07, 0.85), deskWood);
    deskTop.position.y = 0.82;
    const deskPanelL = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.82, 0.82), deskWood);
    deskPanelL.position.set(-0.72, 0.41, 0);
    const deskPanelR = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.82, 0.82), deskWood);
    deskPanelR.position.set(0.72, 0.41, 0);
    const deskBack = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.55, 0.05), deskWood);
    deskBack.position.set(0, 0.52, -0.38);
    deskGroup.add(deskTop, deskPanelL, deskPanelR, deskBack);
    g.add(deskGroup);

    // Desk Waypoint (Scene 1 target)
    const deskWp = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.42, 0.03, 28),
      new THREE.MeshBasicMaterial({ color: 0x14b8a6, transparent: true, opacity: 0.72 })
    );
    deskWp.position.set(2.2, 0.02, -2.0);
    g.add(deskWp);
    this._registerInteractable(deskWp, 'desk_waypoint', 'الوقوف أمام مكتب المعلم — انقر للتوجه');
    this._addHighlightRing(g, 'desk_waypoint', 0.52, new THREE.Vector3(2.2, 0.04, -2.0), -Math.PI / 2, 0xfef08a);

    // PC Tower + Interactive Power Button
    const pcTower = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.46, 0.44), new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 }));
    pcTower.position.set(2.85, 1.09, -3.25);
    g.add(pcTower);

    this.pcPowerBtn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.028, 0.02, 16),
      new THREE.MeshStandardMaterial({ color: 0x64748b, emissive: 0x000000 })
    );
    this.pcPowerBtn.rotation.x = Math.PI / 2;
    this.pcPowerBtn.position.set(2.85, 1.24, -3.02);
    g.add(this.pcPowerBtn);
    this._registerInteractable(this.pcPowerBtn, 'pc_power_btn', 'زر تشغيل حاسب المعلم');
    this._addHighlightRing(g, 'pc_power_btn', 0.09, new THREE.Vector3(2.85, 1.24, -3.00), 0, 0x38bdf8);

    // PC Monitor (Interactive in Scene 6, 7, 9)
    this.monitorCanvasObj = makeSignTexture(512, 320, () => {});
    const monGroup = new THREE.Group();
    monGroup.position.set(2.2, 1.16, -3.35);
    const monStand = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.14), new THREE.MeshStandardMaterial({ color: 0x334155 }));
    monStand.position.y = -0.24;
    const monBody = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.44, 0.04), new THREE.MeshStandardMaterial({ color: 0x0f172a }));
    const monFace = new THREE.Mesh(new THREE.PlaneGeometry(0.63, 0.39), new THREE.MeshBasicMaterial({ map: this.monitorCanvasObj.tex }));
    monFace.position.z = 0.022;
    monGroup.add(monStand, monBody, monFace);
    g.add(monGroup);
    this._registerInteractable(monGroup, 'pc_monitor', 'شاشة حاسب المعلم — انقر للتفاعل');
    this._addHighlightRing(g, 'pc_monitor', 0.38, new THREE.Vector3(2.2, 1.16, -3.30), 0, 0x14b8a6);
    this.setMonitorState('off');

    // Keyboard & Mouse props
    const kb = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.025, 0.16), new THREE.MeshStandardMaterial({ color: 0x1e293b }));
    kb.position.set(2.2, 0.87, -3.02);
    const mouse = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.028, 0.11), new THREE.MeshStandardMaterial({ color: 0x334155 }));
    mouse.position.set(2.55, 0.87, -3.02);
    g.add(kb, mouse);

    // Projector Remote Control on Desk (Scene 6 interactive)
    const remote = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.024, 0.19), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 }));
    const remBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.012, 12), new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0x7f1d1d }));
    remBtn.position.set(0, 0.014, -0.055);
    remote.add(remBtn);
    remote.position.set(1.82, 0.87, -3.02);
    g.add(remote);
    this._registerInteractable(remote, 'projector_remote', 'جهاز التحكم عن بعد لجهاز العرض — اضغط للتشغيل');
    this._addHighlightRing(g, 'projector_remote', 0.15, new THREE.Vector3(1.82, 0.88, -3.02), -Math.PI / 2, 0xf59e0b);

    // ===== COMFORTABLE 90cm SIDE CONNECTIONS PANEL (Right Wall near Desk: x=4.42, y=0.95..1.35, z=-3.25) =====
    // Per revised script: elevated to ~90-115cm so VR/Desktop students never crouch awkwardly!
    const panelBack = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.72, 1.35),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.6 })
    );
    panelBack.position.set(4.46, 1.15, -3.25);
    g.add(panelBack);

    const panelTitleTex = makeSignTexture(440, 80, (ctx, w, h) => {
      ctx.fillStyle = '#1b365d';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 28px Cairo, Tahoma, Arial';
      ctx.textAlign = 'center';
      ctx.fillText('لوحة التوصيلات ومخارج الطاقة', w / 2, 50);
    }).tex;
    const panelLabel = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.18), new THREE.MeshBasicMaterial({ map: panelTitleTex }));
    panelLabel.rotation.y = -Math.PI / 2;
    panelLabel.position.set(4.41, 1.44, -3.25);
    g.add(panelLabel);

    // (1) Power Strip + Illuminated Red Switch (starts ON/Red!)
    const stripGroup = new THREE.Group();
    stripGroup.position.set(4.40, 1.02, -2.85);
    const stripBody = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.13, 0.44), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 }));
    this.powerSwitchMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.065, 0.08),
      new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xdc2626, emissiveIntensity: 1.8 })
    );
    this.powerSwitchMesh.position.set(-0.03, 0, 0.15);
    stripGroup.add(stripBody, this.powerSwitchMesh);
    g.add(stripGroup);
    this._registerInteractable(stripGroup, 'power_strip_switch', 'مشترك الكهرباء ومفتاحه الأحمر المضاء');
    this._addHighlightRing(g, 'power_strip_switch', 0.22, new THREE.Vector3(4.34, 1.02, -2.85), 0, 0xf59e0b).rotation.y = -Math.PI / 2;

    // Wall Projector Junction Socket (Wall Socket)
    const wallSocket = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.15, 0.15), new THREE.MeshStandardMaterial({ color: 0xcbd5e1 }));
    wallSocket.position.set(4.42, 1.24, -3.55);
    g.add(wallSocket);

    // (2) Frayed Projector Power Cable (between Wall Socket and Power Strip)
    this.frayedCableGroup = new THREE.Group();
    const cableCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(4.38, 1.24, -3.55),
      new THREE.Vector3(4.32, 1.13, -3.35),
      new THREE.Vector3(4.34, 1.02, -3.02)
    ]);
    const cableMain = new THREE.Mesh(
      new THREE.TubeGeometry(cableCurve, 20, 0.018, 8, false),
      new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.7 })
    );
    // Visible copper frayed damage patch!
    this.frayedSpot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 0.09, 10),
      new THREE.MeshStandardMaterial({ color: 0xd97706, emissive: 0x92400e, emissiveIntensity: 0.5, roughness: 0.4 })
    );
    this.frayedSpot.position.set(4.32, 1.13, -3.35);
    this.frayedSpot.rotation.x = Math.PI / 3;
    // Electrical tape mesh (visible only in ع3)
    this.tapeWrap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.032, 0.12, 12),
      new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.3 })
    );
    this.tapeWrap.position.copy(this.frayedSpot.position);
    this.tapeWrap.rotation.copy(this.frayedSpot.rotation);
    this.tapeWrap.visible = false;
    this.frayedCableGroup.add(cableMain, this.frayedSpot, this.tapeWrap);
    g.add(this.frayedCableGroup);
    this._registerInteractable(this.frayedCableGroup, 'power_cable_frayed', 'كابل طاقة جهاز العرض (غلافه متآكل)');
    this._addHighlightRing(g, 'power_cable_frayed', 0.2, new THREE.Vector3(4.28, 1.13, -3.35), 0, 0xef4444).rotation.y = -Math.PI / 2;

    // Healthy Replacement Cable (shown after Scene 5 swap)
    this.healthyCable = new THREE.Mesh(
      new THREE.TubeGeometry(cableCurve, 20, 0.02, 10, false),
      new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.35 })
    );
    this.healthyCable.visible = false;
    g.add(this.healthyCable);

    // (3) HDMI/VGA Signal Cable (visibly loose near PC / panel — snaps in Scene 3!)
    this.hdmiGroup = new THREE.Group();
    const hdmiMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.4 });
    const hdmiHead = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.045, 0.09), hdmiMat);
    const hdmiTail = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.36, 8), new THREE.MeshStandardMaterial({ color: 0x1e3a8a }));
    hdmiTail.rotation.z = Math.PI / 2;
    hdmiTail.position.x = 0.2;
    this.hdmiGroup.add(hdmiHead, hdmiTail);
    this.hdmiGroup.position.set(3.25, 1.06, -3.52); // loose & tilted
    this.hdmiGroup.rotation.y = 0.28;
    g.add(this.hdmiGroup);
    this._registerInteractable(this.hdmiGroup, 'hdmi_cable', 'كابل الإشارة (HDMI/VGA) — غير مثبت جيداً');
    this._addHighlightRing(g, 'hdmi_cable', 0.2, new THREE.Vector3(3.25, 1.06, -3.44), 0, 0x38bdf8);

    // (4) Interactive Whiteboard USB Cable (Healthy — modeled by Mr. Hassan in Scene 3)
    const usbGroup = new THREE.Group();
    const usbPlug = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.035, 0.08), new THREE.MeshStandardMaterial({ color: 0x64748b }));
    const usbWire = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.45, 8), new THREE.MeshStandardMaterial({ color: 0x475569 }));
    usbWire.rotation.x = Math.PI / 2;
    usbWire.position.z = -0.22;
    usbGroup.add(usbPlug, usbWire);
    usbGroup.position.set(3.65, 1.18, -3.55);
    g.add(usbGroup);
    this._registerInteractable(usbGroup, 'usb_cable', 'كابل تفاعل السبورة (USB) — سليم وثابت');
    this._addHighlightRing(g, 'usb_cable', 0.18, new THREE.Vector3(3.65, 1.18, -3.45), 0, 0x22c55e);

    // ===== TOOLS & SPARE CABLES CABINET (Right Wall z=-1.75) =====
    const cabGroup = new THREE.Group();
    cabGroup.position.set(4.15, 0, -1.65);
    const cabMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.65 });
    const cabBack = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.55, 0.88), cabMat);
    cabBack.position.set(0.06, 0.775, 0);
    // Shelf 2 (Glowing in Scene 5)
    const shelf2 = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.04, 0.8), new THREE.MeshStandardMaterial({ color: 0x94a3b8 }));
    shelf2.position.set(0.02, 0.96, 0);
    // Cabinet Door (pivots open)
    this.cabDoorPivot = new THREE.Group();
    this.cabDoorPivot.position.set(-0.22, 0.775, -0.43);
    const cabDoor = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.5, 0.86), new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.5 }));
    cabDoor.position.set(0, 0, 0.43);
    const cabHandle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.03), new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.7 }));
    cabHandle.position.set(-0.04, 0.05, 0.76);
    this.cabDoorPivot.add(cabDoor, cabHandle);
    cabGroup.add(cabBack, shelf2, this.cabDoorPivot);
    g.add(cabGroup);
    this._registerInteractable(cabGroup, 'tools_cabinet', 'خزانة الأدوات والكابلات الاحتياطية');
    this._addHighlightRing(g, 'tools_cabinet', 0.45, new THREE.Vector3(3.85, 0.98, -1.65), 0, 0x14b8a6).rotation.y = -Math.PI / 2;

    // Spare Healthy Cable on Shelf 2
    this.spareCable = new THREE.Mesh(
      new THREE.TorusGeometry(0.12, 0.022, 10, 20),
      new THREE.MeshStandardMaterial({ color: 0x14b8a6, emissive: 0x0f766e, emissiveIntensity: 0.45 })
    );
    this.spareCable.rotation.x = Math.PI / 2;
    this.spareCable.position.set(4.02, 1.02, -1.65);
    g.add(this.spareCable);
    this._registerInteractable(this.spareCable, 'spare_cable', 'كابل طاقة احتياطي سليم (الرف الثاني)');
    this._addHighlightRing(g, 'spare_cable', 0.24, new THREE.Vector3(3.88, 1.02, -1.65), 0, 0x22c55e).rotation.y = -Math.PI / 2;

    // ===== STUDENT DESKS + 6 SEATED STUDENTS (Front 2 Rows for ع7 & Scene 10) =====
    const stuWood = new THREE.MeshStandardMaterial({ color: 0xb68a5c, roughness: 0.7 });
    const stuMetal = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.4 });
    this.studentsGroup = new THREE.Group();
    const stuColors = [0x2563eb, 0x0d9488, 0x7c3aed, 0x0284c7, 0x059669, 0x4f46e5];
    let sIdx = 0;
    for (const rowZ of [0.2, 1.75]) {
      for (const colX of [-2.4, -0.5, 1.4]) {
        const d = new THREE.Group();
        d.position.set(colX, 0, rowZ);
        const dt = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.05, 0.56), stuWood);
        dt.position.y = 0.74;
        const dl1 = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.74, 0.5), stuMetal);
        dl1.position.set(-0.52, 0.37, 0);
        const dl2 = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.74, 0.5), stuMetal);
        dl2.position.set(0.52, 0.37, 0);
        const bench = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.05, 0.32), stuWood);
        bench.position.set(0, 0.44, 0.42);
        d.add(dt, dl1, dl2, bench);
        g.add(d);

        // Seated Student Avatar (shown only in ع7 and Scene 10)
        const stu = createCharacterAvatar({ shirtColor: stuColors[sIdx % stuColors.length], pantsColor: 0x1e293b, scale: 0.82 });
        stu.position.set(colX, -0.18, rowZ + 0.42);
        stu.rotation.y = Math.PI; // facing whiteboard
        this.studentsGroup.add(stu);
        sIdx++;
      }
    }
    this.studentsGroup.visible = false;
    g.add(this.studentsGroup);

    // ===== BACK DESK FOR MR. HASSAN =====
    const backDesk = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.78, 0.65), deskWood);
    backDesk.position.set(3.2, 0.39, 2.3);
    g.add(backDesk);

    // ===== CHARACTERS: MR. HASSAN & MR. SAMI =====
    this.hassan = createCharacterAvatar({ shirtColor: 0xf1f5f9, pantsColor: 0x1e293b, jacketColor: 0x1b365d, hairColor: 0x64748b, glasses: true });
    this.hassan.position.set(0.9, 0, -2.5);
    this.hassan.rotation.y = -0.35;
    g.add(this.hassan);

    this.sami = createCharacterAvatar({ shirtColor: 0x0284c7, pantsColor: 0x1e293b, jacketColor: 0x334155, hairColor: 0x1e1b18 });
    this.sami.position.set(0.65, 0, -3.65);
    this.sami.rotation.y = Math.PI + 0.35;
    this.sami.visible = false;
    g.add(this.sami);

    // ===== PARTICLE SYSTEMS (Sparks for ع1, Smoke for ع3) =====
    this._createParticles(g);

    return g;
  }

  _createParticles(parent) {
    // Sparks around frayed cable spot (4.32, 1.13, -3.35)
    const sparkCount = 45;
    const spGeo = new THREE.BufferGeometry();
    const spPos = new Float32Array(sparkCount * 3);
    this.sparkVels = [];
    for (let i = 0; i < sparkCount; i++) {
      spPos[i * 3] = 4.32;
      spPos[i * 3 + 1] = 1.13;
      spPos[i * 3 + 2] = -3.35;
      this.sparkVels.push(new THREE.Vector3(
        -0.3 - Math.random() * 0.9,
        (Math.random() - 0.3) * 1.2,
        (Math.random() - 0.5) * 0.9
      ));
    }
    spGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
    const sparks = new THREE.Points(spGeo, new THREE.PointsMaterial({ color: 0xfef08a, size: 0.065, transparent: true, opacity: 0.95 }));
    sparks.visible = false;
    parent.add(sparks);
    this.particles.sparks = sparks;

    // Smoke rising from taped cable in ع3
    const smokeCount = 35;
    const smGeo = new THREE.BufferGeometry();
    const smPos = new Float32Array(smokeCount * 3);
    for (let i = 0; i < smokeCount; i++) {
      smPos[i * 3] = 4.30 + (Math.random() - 0.5) * 0.14;
      smPos[i * 3 + 1] = 1.15 + Math.random() * 0.7;
      smPos[i * 3 + 2] = -3.35 + (Math.random() - 0.5) * 0.14;
    }
    smGeo.setAttribute('position', new THREE.BufferAttribute(smPos, 3));
    const smoke = new THREE.Points(smGeo, new THREE.PointsMaterial({ color: 0x94a3b8, size: 0.18, transparent: true, opacity: 0.55 }));
    smoke.visible = false;
    parent.add(smoke);
    this.particles.smoke = smoke;
  }

  // ===== DYNAMIC VISUAL STATE SETTERS =====
  updateClock(timeStr) {
    this.clockTime = timeStr;
    const [hh, mm] = timeStr.split(':').map(Number);
    const { ctx, canvas, tex } = this.clockCanvasObj;
    const cx = canvas.width / 2, cy = canvas.height / 2, r = 112;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#1b365d'; ctx.lineWidth = 10; ctx.stroke();

    // Ticks
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r - 20), cy + Math.sin(a) * (r - 20));
      ctx.lineTo(cx + Math.cos(a) * (r - 8), cy + Math.sin(a) * (r - 8));
      ctx.strokeStyle = '#334155'; ctx.lineWidth = i % 3 === 0 ? 5 : 2; ctx.stroke();
    }
    // Hands
    const mAng = ((mm / 60) * Math.PI * 2) - Math.PI / 2;
    const hAng = (((hh % 12) + mm / 60) / 12 * Math.PI * 2) - Math.PI / 2;
    ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 7; ctx.beginPath();
    ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(hAng) * 58, cy + Math.sin(hAng) * 58); ctx.stroke();
    ctx.strokeStyle = '#0f766e'; ctx.lineWidth = 5; ctx.beginPath();
    ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(mAng) * 82, cy + Math.sin(mAng) * 82); ctx.stroke();
    // Digital label
    ctx.fillStyle = '#1b365d'; ctx.font = 'bold 26px Tahoma'; ctx.textAlign = 'center';
    ctx.fillText(timeStr, cx, cy + 56);
    tex.needsUpdate = true;
  }

  setPowerStripOn(isOn) {
    this.powerSwitchMesh.material.color.setHex(isOn ? 0xef4444 : 0x475569);
    this.powerSwitchMesh.material.emissive.setHex(isOn ? 0xdc2626 : 0x000000);
    this.powerSwitchMesh.material.emissiveIntensity = isOn ? 1.8 : 0;
  }

  setPcPowerOn(isOn) {
    this.pcPowerBtn.material.color.setHex(isOn ? 0x38bdf8 : 0x64748b);
    this.pcPowerBtn.material.emissive.setHex(isOn ? 0x0ea5e9 : 0x000000);
    this.pcPowerBtn.material.emissiveIntensity = isOn ? 2.0 : 0;
  }

  setProjectorOn(isOn) {
    this.projBeam.visible = isOn;
    this.projLens.material.emissive.setHex(isOn ? 0x7dd3fc : 0x000000);
    this.projLens.material.emissiveIntensity = isOn ? 2.0 : 0;
  }

  snapHdmiCable() {
    this.hdmiGroup.position.set(3.03, 1.06, -3.45);
    this.hdmiGroup.rotation.y = 0;
    this.hdmiGroup.userData.label = 'كابل الإشارة (HDMI/VGA) — مثبت بإحكام ✓';
  }

  setCabinetOpen(open) {
    this.cabinetOpen = open;
    this.cabDoorPivot.rotation.y = open ? -Math.PI * 0.62 : 0;
  }

  setCableReplaced(replaced) {
    this.frayedCableGroup.visible = !replaced;
    this.healthyCable.visible = replaced;
    this.spareCable.visible = !replaced;
  }

  setMonitorState(mode) {
    this.monitorState = mode;
    const { ctx, canvas, tex } = this.monitorCanvasObj;
    const w = canvas.width, h = canvas.height;
    if (mode === 'off') {
      ctx.fillStyle = '#090d16';
      ctx.fillRect(0, 0, w, h);
    } else if (mode === 'desktop') {
      ctx.fillStyle = '#0c4a6e';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, h - 38, w, 38);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(w - 150, 40, 110, 90);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 20px Cairo, Tahoma';
      ctx.textAlign = 'center';
      ctx.fillText('برنامج السبورة', w - 95, 92);
      ctx.fillStyle = '#fef08a';
      ctx.font = 'bold 22px Cairo, Tahoma';
      ctx.fillText('سطح مكتب المعلم — اضغط لفتح البرنامج', w / 2, 220);
    } else if (mode === 'app_only') {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#1b365d';
      ctx.fillRect(0, 0, w, 54);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 22px Cairo, Tahoma';
      ctx.textAlign = 'center';
      ctx.fillText('برنامج السبورة يعمل هنا — السبورة مظلمة!', w / 2, 34);
    } else if (mode === 'settings') {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#14b8a6';
      ctx.fillRect(36, 36, w - 72, 62);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 26px Cairo, Tahoma';
      ctx.textAlign = 'center';
      ctx.fillText('إعدادات العرض — انقر للضبط', w / 2, 76);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '20px Cairo, Tahoma';
      ctx.fillText('الدقة الحالية غير مطابقة للسبورة', w / 2, 170);
    } else if (mode === 'calibrate') {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(50, 95, w - 100, 110);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 30px Cairo, Tahoma';
      ctx.textAlign = 'center';
      ctx.fillText('أمر: معايرة السبورة ⌖', w / 2, 162);
    }
    tex.needsUpdate = true;
  }

  setBoardState(mode, customCanvas = null) {
    this.boardState = mode;
    const { ctx, canvas, tex } = this.boardCanvasObj;
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    if (mode === 'off') {
      ctx.fillStyle = '#eef2f6';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 4;
      ctx.strokeRect(10, 10, w - 20, h - 20);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '28px Cairo, Tahoma';
      ctx.textAlign = 'center';
      ctx.fillText('السبورة التفاعلية (مطفأة)', w / 2, h / 2);
    } else if (mode === 'blue') {
      ctx.fillStyle = '#1d4ed8';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 42px Cairo, Tahoma';
      ctx.textAlign = 'center';
      ctx.fillText('جهاز العرض نشط — مصدر الإدخال: HDMI 1', w / 2, h / 2 - 24);
      ctx.fillStyle = '#bfdbfe';
      ctx.font = '30px Cairo, Tahoma';
      ctx.fillText('في انتظار إشارة الحاسب...', w / 2, h / 2 + 36);
    } else if (mode === 'cropped' || mode === 'stretched' || mode === 'fitted' || mode === 'flash_error' || mode === 'calibrated_done') {
      ctx.save();
      if (mode === 'cropped') {
        ctx.translate(-145, -75);
        ctx.scale(1.30, 1.30);
      } else if (mode === 'stretched') {
        ctx.scale(1.26, 0.85);
        ctx.translate(-90, 42);
      }
      // Science Lesson Desktop: Circulatory System
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#1b365d';
      ctx.fillRect(0, 0, w, 74);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 34px Cairo, Tahoma';
      ctx.textAlign = 'center';
      ctx.fillText('برنامج السبورة التفاعلية — درس: الدورة الدموية (الصف الثاني الإعدادي)', w / 2, 49);

      // Stylized Heart / Circulation Diagram
      ctx.fillStyle = '#fee2e2';
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(w * 0.68, h * 0.50, 125, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#b91c1c';
      ctx.font = 'bold 46px Cairo, Tahoma';
      ctx.fillText('❤ القلب', w * 0.68, h * 0.52);

      // Text info panel left side
      ctx.fillStyle = '#e0f2fe';
      ctx.fillRect(54, 125, 420, 310);
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 3;
      ctx.strokeRect(54, 125, 420, 310);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 30px Cairo, Tahoma';
      ctx.textAlign = 'right';
      ctx.fillText('• الأذين الأيمن والأيسر', 444, 195);
      ctx.fillText('• البطين الأيمن والأيسر', 444, 265);
      ctx.fillText('• الشرايين والأوردة', 444, 335);
      ctx.fillText('• دورة الدم الكبرى والصغرى', 444, 405);

      // Bottom Taskbar (cut off when cropped!)
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, h - 54, w, 54);
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 22px Cairo, Tahoma';
      ctx.textAlign = 'right';
      ctx.fillText('ابدأ  |  القلم الرقمي  |  المعايرة  |  الشبكة متصلة', w - 24, h - 18);
      ctx.restore();

      if (mode === 'cropped') {
        // Flashing dashed edge warning frame
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 12;
        ctx.setLineDash([28, 16]);
        ctx.strokeRect(10, 10, w - 20, h - 20);
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(220, 38, 38, 0.9)';
        ctx.fillRect(w / 2 - 220, h - 72, 440, 48);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 26px Cairo, Tahoma';
        ctx.textAlign = 'center';
        ctx.fillText('⚠ أطراف الصورة وشريط المهام مقصوصة!', w / 2, h - 38);
      } else if (mode === 'flash_error') {
        // Misaligned ink far from pen!
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = 8;
        ctx.font = 'bold 64px Cairo, Tahoma';
        ctx.fillStyle = '#dc2626';
        ctx.textAlign = 'center';
        ctx.fillText('القلب (إزاحة خاطئة!)', w * 0.28, h * 0.44);
        ctx.beginPath();
        ctx.arc(w * 0.68, h * 0.44, 18, 0, Math.PI * 2);
        ctx.stroke();
      } else if (mode === 'calibrated_done') {
        ctx.fillStyle = 'rgba(21, 128, 61, 0.92)';
        ctx.fillRect(w / 2 - 210, 86, 420, 50);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 28px Cairo, Tahoma';
        ctx.textAlign = 'center';
        ctx.fillText('✓ السبورة معايرة — القلم في موضعه تماماً', w / 2, 120);
        if (customCanvas) {
          ctx.drawImage(customCanvas, 0, 0, w, h);
        }
      }
    }
    tex.needsUpdate = true;
  }

  setHassanPose(pose) {
    this.hassanPose = pose;
    const p = this.hassan.userData.parts;
    if (pose === 'idle') {
      this.hassan.position.set(0.9, 0, -2.5);
      this.hassan.rotation.y = -0.35;
      p.rightArm.rotation.set(0, 0, 0);
    } else if (pose === 'modeling') {
      // Standing near the 90cm connections panel pointing at USB cable
      this.hassan.position.set(3.2, 0, -2.35);
      this.hassan.rotation.y = 0.55;
      p.rightArm.rotation.set(-1.15, 0, 0.15);
    } else if (pose === 'seated') {
      this.hassan.position.set(3.2, -0.22, 2.72);
      this.hassan.rotation.y = Math.PI - 0.25;
      p.rightArm.rotation.set(-0.4, 0, 0);
    } else if (pose === 'pointing_safety') {
      // Standing at back desk pointing at wall safety poster (ع4)
      this.hassan.position.set(3.15, 0, 1.85);
      this.hassan.rotation.y = Math.PI * 0.72;
      p.rightArm.rotation.set(-1.35, 0, -0.25);
    }
  }

  setClassroomCrowd(visible, samiWriting = false) {
    this.studentsGroup.visible = visible;
    this.sami.visible = visible;
    this.samiWriting = samiWriting;
  }

  triggerSparks(active) {
    this.sparkActive = active;
    this.particles.sparks.visible = active;
  }

  triggerSmoke(active) {
    this.smokeActive = active;
    this.tapeWrap.visible = active;
    this.particles.smoke.visible = active;
  }

  setSafetySpotlight(on) {
    this.safetySpotLight.intensity = on ? 2.6 : 0;
    this.setHighlight('safety_poster', on);
  }

  getHassanPosition() {
    const pos = new THREE.Vector3();
    const target = this.prepGroup.visible ? this.tutHassan : this.hassan;
    target.getWorldPosition(pos);
    pos.y += 1.5;
    return pos;
  }

  getSamiPosition() {
    const pos = new THREE.Vector3();
    if (this.sami.visible) {
      this.sami.getWorldPosition(pos);
      pos.y += 1.5;
    } else {
      pos.set(0.9, 1.5, -2.5);
    }
    return pos;
  }

  update(dt, elapsed) {
    // Animate pulsing highlights
    const pulse = 1 + Math.sin(elapsed * 4.5) * 0.12;
    for (const r of this.highlights.values()) {
      if (r.visible) r.scale.setScalar(pulse);
    }

    // Subtle idle animation for Mr. Hassan
    const activeHassan = this.prepGroup.visible ? this.tutHassan : this.hassan;
    if (activeHassan?.userData?.parts) {
      activeHassan.userData.parts.headGroup.rotation.y = Math.sin(elapsed * 1.1) * 0.08;
    }

    // Mr. Sami writing animation in ع7 / Scene 10
    if (this.sami.visible && this.samiWriting) {
      this.sami.userData.parts.rightArm.rotation.x = -1.35 + Math.sin(elapsed * 7) * 0.12;
      this.sami.userData.parts.rightArm.rotation.z = Math.cos(elapsed * 5) * 0.14;
    }

    // Sparks particle update
    if (this.sparkActive && this.particles.sparks) {
      const attr = this.particles.sparks.geometry.attributes.position;
      for (let i = 0; i < this.sparkVels.length; i++) {
        let x = attr.getX(i) + this.sparkVels[i].x * dt * 2.2;
        let y = attr.getY(i) + this.sparkVels[i].y * dt * 2.2;
        let z = attr.getZ(i) + this.sparkVels[i].z * dt * 2.2;
        if (Math.hypot(x - 4.32, y - 1.13, z + 3.35) > 0.75) {
          x = 4.32; y = 1.13; z = -3.35;
        }
        attr.setXYZ(i, x, y, z);
      }
      attr.needsUpdate = true;
    }

    // Smoke particle update
    if (this.smokeActive && this.particles.smoke) {
      const attr = this.particles.smoke.geometry.attributes.position;
      for (let i = 0; i < attr.count; i++) {
        let y = attr.getY(i) + dt * 0.45;
        if (y > 2.05) y = 1.15;
        attr.setY(i, y);
      }
      attr.needsUpdate = true;
    }
  }
}
