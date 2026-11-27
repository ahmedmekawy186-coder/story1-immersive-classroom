import * as THREE from 'three';

// Unified 3-Level Immersion & WebXR Controller
// Level 1 (low): Mouse Look + WASD/Arrows + Click
// Level 2 (medium): Fullscreen + Direct Touch Drag & Tap + Enlarged Touch UI
// Level 3 (high): WebXR immersive-vr (6DoF Head + Virtual Hands + Left Thumbstick + Haptic Pulse + Wrist Panel)
export class ImmersionController {
  constructor(renderer, camera, scene, onInteract, onHover) {
    this.renderer = renderer;
    this.camera = camera;
    this.scene = scene;
    this.onInteract = onInteract;
    this.onHover = onHover;

    this.level = 'low';
    this.enabled = false;
    this.xrSupported = false;
    this.xrSession = null;

    // Player Rig (so WebXR camera sits inside rig while rig translates in room)
    this.rig = new THREE.Group();
    this.rig.position.set(0, 0, 2.2);
    this.camera.position.set(0, 1.58, 0);
    this.rig.add(this.camera);
    this.scene.add(this.rig);

    this.yaw = 0;
    this.pitch = -0.05;
    this.keys = {};
    this.dragging = false;
    this.dragMoved = false;
    this.lastPtr = { x: 0, y: 0 };
    this.targetRigPos = null;
    this.bounds = { minX: -3.0, maxX: 3.0, minZ: -3.0, maxZ: 3.0 };

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.interactables = [];

    // VR Virtual Hands + Left Wrist Panel (shown in WebXR OR VR Preview Mode)
    this._setupVirtualHands();
    this._bindEvents();
    this._checkXRSupport();
  }

  async _checkXRSupport() {
    if (navigator.xr) {
      try {
        this.xrSupported = await navigator.xr.isSessionSupported('immersive-vr');
      } catch (_) {
        this.xrSupported = false;
      }
    }
    return this.xrSupported;
  }

  _setupVirtualHands() {
    // Stylized virtual hands + ray pointers for Level 3
    const handMat = new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.45, transparent: true, opacity: 0.88 });
    const makeHand = (isLeft) => {
      const g = new THREE.Group();
      const palm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.03, 0.11), handMat);
      const indexFinger = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.08, 8), handMat);
      indexFinger.rotation.x = Math.PI / 2;
      indexFinger.position.set(isLeft ? 0.025 : -0.025, 0, -0.085);
      const rayGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, -0.08), new THREE.Vector3(0, 0, -4.5)]);
      const ray = new THREE.Line(rayGeo, new THREE.LineBasicMaterial({ color: 0x14b8a6 }));
      g.add(palm, indexFinger, ray);
      if (isLeft) {
        // Left wrist menu badge
        const wrist = new THREE.Mesh(
          new THREE.BoxGeometry(0.11, 0.015, 0.07),
          new THREE.MeshBasicMaterial({ color: 0x1b365d })
        );
        wrist.position.set(0, 0.03, 0.07);
        g.add(wrist);
      }
      return g;
    };

    // WebXR Controllers
    this.xrControllers = [this.renderer.xr.getController(0), this.renderer.xr.getController(1)];
    this.xrControllers.forEach((ctrl, idx) => {
      ctrl.add(makeHand(idx === 0));
      ctrl.addEventListener('selectstart', () => this._onXRSelect(ctrl));
      this.rig.add(ctrl);
    });

    // Desktop VR Preview Hands (attached to camera only when testing High Immersion on non-XR PC)
    this.previewHands = new THREE.Group();
    const lPrev = makeHand(true);
    lPrev.position.set(-0.28, -0.24, -0.45);
    const rPrev = makeHand(false);
    rPrev.position.set(0.28, -0.24, -0.45);
    this.previewHands.add(lPrev, rPrev);
    this.previewHands.visible = false;
    this.camera.add(this.previewHands);
  }

  setInteractables(list) {
    this.interactables = list;
  }

  setBounds(b) {
    this.bounds = b;
  }

  setLevel(level) {
    this.level = level;
    document.body.classList.remove('mode-low', 'mode-medium', 'mode-high');
    document.body.classList.add(`mode-${level}`);
    this.previewHands.visible = (level === 'high' && !this.renderer.xr.isPresenting);

    if (level === 'medium') {
      this._requestFullscreenSafe();
    } else if (document.fullscreenElement && level === 'low') {
      document.exitFullscreen().catch(() => {});
    }
  }

  _requestFullscreenSafe() {
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen) {
      el.requestFullscreen().catch(() => {});
    }
  }

  async enterVR() {
    if (!navigator.xr) return false;
    try {
      const session = await navigator.xr.requestSession('immersive-vr', {
        optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking']
      });
      this.xrSession = session;
      this.renderer.xr.enabled = true;
      await this.renderer.xr.setSession(session);
      this.previewHands.visible = false;
      session.addEventListener('end', () => {
        this.xrSession = null;
        this.previewHands.visible = (this.level === 'high');
      });
      return true;
    } catch (_) {
      return false;
    }
  }

  triggerHaptic(intensity = 0.55, durationMs = 70) {
    // High Immersion ONLY per experimental design!
    if (this.level !== 'high') return;
    const session = this.renderer.xr.getSession();
    if (!session) return;
    for (const src of session.inputSources) {
      const act = src.gamepad?.hapticActuators?.[0];
      if (act && act.pulse) {
        act.pulse(intensity, durationMs).catch(() => {});
      }
    }
  }

  teleportTo(x, z, yawRad = null, smooth = false) {
    if (smooth) {
      this.targetRigPos = new THREE.Vector3(x, 0, z);
    } else {
      this.targetRigPos = null;
      this.rig.position.set(x, 0, z);
    }
    if (yawRad !== null && !this.renderer.xr.isPresenting) {
      this.yaw = yawRad;
      this.pitch = -0.05;
    }
  }

  lookAtWorldPoint(worldVec) {
    if (this.renderer.xr.isPresenting) return;
    const camPos = new THREE.Vector3();
    this.camera.getWorldPosition(camPos);
    const dir = worldVec.clone().sub(camPos).normalize();
    this.yaw = Math.atan2(-dir.x, -dir.z);
    this.pitch = Math.max(-0.75, Math.min(0.65, Math.asin(dir.y)));
  }

  _bindEvents() {
    const dom = this.renderer.domElement;

    window.addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      this.keys[e.code] = true;
    });
    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
    });

    dom.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      this.dragging = true;
      this.dragMoved = false;
      this.lastPtr = { x: e.clientX, y: e.clientY };
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.enabled) return;
      if (this.dragging) {
        const dx = e.clientX - this.lastPtr.x;
        const dy = e.clientY - this.lastPtr.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) this.dragMoved = true;
        const sens = this.level === 'medium' ? 0.0046 : 0.0034;
        this.yaw -= dx * sens;
        this.pitch = Math.max(-0.85, Math.min(0.75, this.pitch - dy * sens));
        this.lastPtr = { x: e.clientX, y: e.clientY };
      } else {
        this._checkPointerHover(e.clientX, e.clientY);
      }
    });

    window.addEventListener('pointerup', (e) => {
      if (!this.enabled) return;
      const wasDragging = this.dragging;
      const moved = this.dragMoved;
      this.dragging = false;
      if (wasDragging && !moved) {
        this._raycastPointer(e.clientX, e.clientY);
      }
    });
  }

  _visibleInteractables() {
    return this.interactables.filter((o) => {
      let cur = o;
      while (cur) {
        if (!cur.visible) return false;
        cur = cur.parent;
      }
      return true;
    });
  }

  _checkPointerHover(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this._visibleInteractables(), true);
    if (hits.length > 0 && hits[0].object.userData.interactId) {
      this.renderer.domElement.style.cursor = 'pointer';
      if (this.onHover) this.onHover(hits[0].object.userData.label || '');
    } else {
      this.renderer.domElement.style.cursor = 'grab';
      if (this.onHover) this.onHover('');
    }
  }

  _raycastPointer(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this._visibleInteractables(), true);
    if (hits.length > 0 && hits[0].object.userData.interactId) {
      this.onInteract(hits[0].object.userData.interactId, hits[0]);
    }
  }

  _onXRSelect(ctrl) {
    if (!this.enabled) return;
    const tempMatrix = new THREE.Matrix4().identity().extractRotation(ctrl.matrixWorld);
    this.raycaster.ray.origin.setFromMatrixPosition(ctrl.matrixWorld);
    this.raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tempMatrix);
    const hits = this.raycaster.intersectObjects(this._visibleInteractables(), true);
    if (hits.length > 0 && hits[0].object.userData.interactId) {
      this.triggerHaptic(0.6, 65);
      this.onInteract(hits[0].object.userData.interactId, hits[0]);
    }
  }

  update(dt) {
    if (!this.enabled) return;

    // Smooth glide to waypoint (Medium & Quick Nav)
    if (this.targetRigPos) {
      const dist = this.rig.position.distanceTo(this.targetRigPos);
      if (dist < 0.06) {
        this.rig.position.copy(this.targetRigPos);
        this.targetRigPos = null;
      } else {
        this.rig.position.lerp(this.targetRigPos, Math.min(1, dt * 5.2));
      }
    }

    if (this.renderer.xr.isPresenting) {
      // WebXR Left Thumbstick Locomotion
      const session = this.renderer.xr.getSession();
      if (session) {
        for (const src of session.inputSources) {
          if (src.handedness === 'left' && src.gamepad && src.gamepad.axes.length >= 4) {
            const axX = src.gamepad.axes[2];
            const axY = src.gamepad.axes[3];
            if (Math.abs(axX) > 0.15 || Math.abs(axY) > 0.15) {
              const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
              fwd.y = 0; fwd.normalize();
              const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
              const speed = 2.1 * dt;
              this.rig.position.addScaledVector(fwd, -axY * speed);
              this.rig.position.addScaledVector(right, axX * speed);
              this._clampBounds();
            }
          }
        }
      }
      return;
    }

    // Non-XR Camera Rotation
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;

    // Keyboard WASD / Arrow movement (Low & VR Preview)
    const speed = 2.6 * dt;
    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    let moved = false;
    if (this.keys['KeyW'] || this.keys['ArrowUp']) { this.rig.position.addScaledVector(forward, speed); moved = true; }
    if (this.keys['KeyS'] || this.keys['ArrowDown']) { this.rig.position.addScaledVector(forward, -speed); moved = true; }
    if (this.keys['KeyD'] || this.keys['ArrowRight']) { this.rig.position.addScaledVector(right, speed); moved = true; }
    if (this.keys['KeyA'] || this.keys['ArrowLeft']) { this.rig.position.addScaledVector(right, -speed); moved = true; }
    if (moved) {
      this.targetRigPos = null;
      this._clampBounds();
    }
  }

  _clampBounds() {
    this.rig.position.x = Math.max(this.bounds.minX, Math.min(this.bounds.maxX, this.rig.position.x));
    this.rig.position.z = Math.max(this.bounds.minZ, Math.min(this.bounds.maxZ, this.rig.position.z));
  }
}
