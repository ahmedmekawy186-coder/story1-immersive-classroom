// 3D Spatial Audio Manager (Web Audio API HRTF + Pre-generated Arabic MP3s + Procedural SFX)
import * as THREE from 'three';
import { AUDIO_CLIPS } from './storyData.js';

export class SpatialAudioManager {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.speechBus = null;
    this.sfxBus = null;
    this.muted = false;
    this.paused = false;
    this.volume = 1.0;
    this.currentSource = null;
    this.bufferCache = new Map();
    this.lastClipId = null;
    this.lastPos = new THREE.Vector3(0, 1.5, -2);
    this.onSpeechEnd = null;
    this.activeCallbacks = 0;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AudioCtx();

    // Master output with broadcast-style compressor/limiter for loud, distortion-free Arabic speech
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.volume;
    this.masterGain.connect(this.ctx.destination);

    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.setValueAtTime(-14, this.ctx.currentTime);
    this.compressor.knee.setValueAtTime(12, this.ctx.currentTime);
    this.compressor.ratio.setValueAtTime(4, this.ctx.currentTime);
    this.compressor.attack.setValueAtTime(0.003, this.ctx.currentTime);
    this.compressor.release.setValueAtTime(0.16, this.ctx.currentTime);
    this.compressor.connect(this.masterGain);

    this.speechBus = this.ctx.createGain();
    this.speechBus.gain.value = 3.2; // +10 dB clarity boost (soft-limited by compressor)
    this.speechBus.connect(this.compressor);

    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = 1.15;
    this.sfxBus.connect(this.compressor);
  }

  updateListener(camera) {
    if (!this.ctx || !camera) return;
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    camera.getWorldPosition(pos);
    camera.getWorldQuaternion(quat);

    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(quat);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quat);

    const listener = this.ctx.listener;
    if (listener.positionX) {
      const now = this.ctx.currentTime;
      listener.positionX.setValueAtTime(pos.x, now);
      listener.positionY.setValueAtTime(pos.y, now);
      listener.positionZ.setValueAtTime(pos.z, now);
      listener.forwardX.setValueAtTime(forward.x, now);
      listener.forwardY.setValueAtTime(forward.y, now);
      listener.forwardZ.setValueAtTime(forward.z, now);
      listener.upX.setValueAtTime(up.x, now);
      listener.upY.setValueAtTime(up.y, now);
      listener.upZ.setValueAtTime(up.z, now);
    }
  }

  createPanner(worldPos, isSpeech = false) {
    const panner = this.ctx.createPanner();
    panner.panningModel = 'HRTF';
    if (isSpeech) {
      // Preserve clear 3D directional spatialization while keeping full loudness anywhere in the room
      panner.distanceModel = 'linear';
      panner.refDistance = 7.0;
      panner.maxDistance = 24.0;
      panner.rolloffFactor = 0.2;
    } else {
      panner.distanceModel = 'inverse';
      panner.refDistance = 3.2;
      panner.maxDistance = 20;
      panner.rolloffFactor = 0.7;
    }
    if (worldPos && panner.positionX) {
      const now = this.ctx.currentTime;
      panner.positionX.setValueAtTime(worldPos.x, now);
      panner.positionY.setValueAtTime(worldPos.y, now);
      panner.positionZ.setValueAtTime(worldPos.z, now);
    }
    panner.connect(isSpeech ? this.speechBus : this.sfxBus);
    return panner;
  }

  setMuted(flag) {
    this.muted = flag;
    if (this.masterGain) {
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
    }
    if (this.muted && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  }

  setPaused(flag) {
    this.paused = flag;
    if (!this.ctx) return;
    if (flag) {
      this.ctx.suspend();
      if (window.speechSynthesis) window.speechSynthesis.pause();
    } else {
      this.ctx.resume();
      if (window.speechSynthesis) window.speechSynthesis.resume();
    }
  }

  stopSpeech() {
    if (this.currentSource) {
      try {
        this.currentSource.onended = null;
        this.currentSource.stop();
      } catch (_) {}
      this.currentSource = null;
    }
    if (window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  }

  async loadBuffer(clipId) {
    if (this.bufferCache.has(clipId)) return this.bufferCache.get(clipId);
    // Prefer web-optimized Google AI Studio MP3 files, fall back to WAV masters
    for (const ext of ['mp3', 'wav']) {
      try {
        const url = `./audio/${clipId}.${ext}`;
        const resp = await fetch(url);
        if (!resp.ok) continue;
        const arr = await resp.arrayBuffer();
        if (arr.byteLength < 1000) continue;
        const decoded = await this.ctx.decodeAudioData(arr);
        this.bufferCache.set(clipId, decoded);
        return decoded;
      } catch (_) {}
    }
    throw new Error(`Audio missing: ${clipId}`);
  }

  async playDialogue(clipId, worldPos, captionCallback) {
    this.init();
    this.stopSpeech();
    const clip = AUDIO_CLIPS[clipId];
    if (!clip) return;

    this.lastClipId = clipId;
    this.lastPos = worldPos ? worldPos.clone() : new THREE.Vector3(0, 1.5, -2);
    if (captionCallback) captionCallback(clip.speaker, clip.text, true);

    const token = ++this.activeCallbacks;
    try {
      const buffer = await this.loadBuffer(clipId);
      if (token !== this.activeCallbacks) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      // Blend 65% HRTF 3D spatial audio + 35% direct speech clarity so turning away never muffles narration
      const spatialGain = this.ctx.createGain();
      spatialGain.gain.value = 0.75;
      const panner = this.createPanner(this.lastPos, true);
      src.connect(spatialGain);
      spatialGain.connect(panner);

      const directGain = this.ctx.createGain();
      directGain.gain.value = 0.45;
      src.connect(directGain);
      directGain.connect(this.speechBus);
      this.currentSource = src;

      return await new Promise((resolve) => {
        src.onended = () => {
          if (this.currentSource === src) this.currentSource = null;
          if (captionCallback && token === this.activeCallbacks) {
            captionCallback(clip.speaker, clip.text, false);
          }
          resolve();
        };
        src.start(0);
      });
    } catch (_) {
      // Graceful fallback to browser Arabic SpeechSynthesis if MP3 unavailable
      if (!this.muted && 'speechSynthesis' in window) {
        return await new Promise((resolve) => {
          const u = new SpeechSynthesisUtterance(clip.text);
          u.lang = 'ar-EG';
          u.rate = 1.0;
          u.onend = () => {
            if (captionCallback && token === this.activeCallbacks) {
              captionCallback(clip.speaker, clip.text, false);
            }
            resolve();
          };
          u.onerror = () => resolve();
          window.speechSynthesis.speak(u);
        });
      }
      // Silent caption timing fallback
      await new Promise((r) => setTimeout(r, Math.min(4500, Math.max(2000, clip.text.length * 42))));
      if (captionCallback && token === this.activeCallbacks) {
        captionCallback(clip.speaker, clip.text, false);
      }
    }
  }

  replayLast(captionCallback) {
    if (this.lastClipId) {
      return this.playDialogue(this.lastClipId, this.lastPos, captionCallback);
    }
    return Promise.resolve();
  }

  // ===== PROCEDURAL SPATIAL SFX (Zero external files needed) =====
  playTone(freq, duration = 0.14, type = 'sine', vol = 0.25, worldPos = null, endFreq = null) {
    this.init();
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    if (worldPos) {
      const panner = this.createPanner(worldPos);
      gain.connect(panner);
    } else {
      gain.connect(this.masterGain);
    }
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playClick(worldPos) {
    this.playTone(900, 0.05, 'triangle', 0.22, worldPos, 420);
  }

  playSnap(worldPos) {
    this.playTone(520, 0.06, 'square', 0.18, worldPos, 1180);
    setTimeout(() => this.playTone(1320, 0.09, 'sine', 0.2, worldPos), 55);
  }

  playSuccess(worldPos) {
    this.playTone(587, 0.12, 'sine', 0.22, worldPos);
    setTimeout(() => this.playTone(880, 0.22, 'sine', 0.24, worldPos), 110);
  }

  playError(worldPos) {
    this.playTone(260, 0.18, 'sawtooth', 0.16, worldPos, 170);
  }

  playPhoneRing(worldPos) {
    for (let i = 0; i < 2; i++) {
      setTimeout(() => {
        this.playTone(820, 0.18, 'sine', 0.22, worldPos);
        setTimeout(() => this.playTone(1040, 0.22, 'sine', 0.22, worldPos), 180);
      }, i * 620);
    }
  }

  playMessageChime(worldPos) {
    this.playTone(740, 0.1, 'sine', 0.22, worldPos);
    setTimeout(() => this.playTone(988, 0.18, 'sine', 0.22, worldPos), 95);
  }

  playSparks(worldPos) {
    this.init();
    const dur = 0.65;
    const bufferSize = this.ctx.sampleRate * dur;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const burst = (i % 1800 < 260) ? 1.0 : 0.18;
      data[i] = (Math.random() * 2 - 1) * burst * Math.exp(-i / (bufferSize * 0.6));
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 2800;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.35;
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(worldPos ? this.createPanner(worldPos) : this.masterGain);
    noise.start();
    this.playTone(150, 0.45, 'sawtooth', 0.14, worldPos, 95);
  }

  playBuzzSmoke(worldPos) {
    this.playTone(115, 0.9, 'sawtooth', 0.14, worldPos, 130);
    this.init();
    const dur = 1.0;
    const buffer = this.ctx.createBuffer(1, this.ctx.sampleRate * dur, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * 0.16;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3500;
    src.connect(hp);
    hp.connect(worldPos ? this.createPanner(worldPos) : this.masterGain);
    src.start();
  }

  playDoorOpen(worldPos) {
    this.playTone(210, 0.25, 'triangle', 0.2, worldPos, 140);
  }

  playCalibHit(stepIndex) {
    const notes = [523, 659, 784, 1046];
    this.playTone(notes[stepIndex % notes.length], 0.16, 'sine', 0.24);
  }

  playClassroomMurmur(isLaugh = false) {
    this.init();
    const count = isLaugh ? 6 : 4;
    for (let i = 0; i < count; i++) {
      setTimeout(() => {
        const base = isLaugh ? 380 + Math.random() * 240 : 210 + Math.random() * 120;
        this.playTone(base, 0.12, 'triangle', 0.09, new THREE.Vector3((Math.random() - 0.5) * 4, 1.2, 2.5), base * (isLaugh ? 0.78 : 1.08));
      }, i * (isLaugh ? 140 : 220));
    }
  }
}
