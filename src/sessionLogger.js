// Experimental Research Session Logger (CSV + JSON Export — Criterion 3-5)
export class SessionLogger {
  constructor() {
    this.reset('S-001', 'low');
  }

  reset(studentId, immersionLevel) {
    this.data = {
      studentId: studentId || 'S-001',
      immersionLevel, // 'low' | 'medium' | 'high'
      storyId: 'Story1_SmartClassroomReadiness',
      startedAtIso: new Date().toISOString(),
      completedAtIso: null,
      activeDurationSec: 0,
      tutorialCompleted: false,
      decisions: {
        Q1: { errors: 0, attempts: [], guidedHintShown: false },
        Q2: { errors: 0, attempts: [], guidedHintShown: false },
        Q3: { errors: 0, attempts: [], guidedHintShown: false },
        Q4: { errors: 0, attempts: [], guidedHintShown: false }
      },
      inspectionErrors: 0,
      safetyInterlockWarnings: 0,
      resolutionErrors: 0,
      calibrationMisses: 0,
      helpClicks: 0,
      replayClicks: 0,
      reflectionChoice: null,
      reflectionCorrect: false,
      timeline: []
    };
    this._lastTick = performance.now();
    this._paused = false;
  }

  setPaused(paused) {
    if (paused && !this._paused) {
      this._accumulate();
    } else if (!paused && this._paused) {
      this._lastTick = performance.now();
    }
    this._paused = paused;
  }

  _accumulate() {
    if (this._paused) return;
    const now = performance.now();
    this.data.activeDurationSec += (now - this._lastTick) / 1000;
    this._lastTick = now;
  }

  logEvent(type, detail = {}) {
    this._accumulate();
    this.data.timeline.push({
      tSec: Math.round(this.data.activeDurationSec * 10) / 10,
      type,
      ...detail
    });
    this._persist();
  }

  recordDecisionAttempt(qId, optionIndex, isCorrect, consequenceCode = null) {
    const slot = this.data.decisions[qId];
    if (!slot) return;
    slot.attempts.push({ optionIndex, isCorrect, consequenceCode });
    if (!isCorrect) slot.errors += 1;
    if (slot.errors >= 2) slot.guidedHintShown = true;
    this.logEvent('decision', { qId, optionIndex, isCorrect, consequenceCode });
  }

  recordReflection(optionIndex, isCorrect) {
    this.data.reflectionChoice = optionIndex;
    this.data.reflectionCorrect = isCorrect;
    this.logEvent('reflection', { optionIndex, isCorrect });
  }

  finish() {
    this._accumulate();
    this.data.completedAtIso = new Date().toISOString();
    this.data.activeDurationSec = Math.round(this.data.activeDurationSec * 10) / 10;
    this._persist();
  }

  getTotalDecisionErrors() {
    return Object.values(this.data.decisions).reduce((s, d) => s + d.errors, 0);
  }

  _persist() {
    try {
      const key = 'story1_sessions_log_v1';
      const existing = JSON.parse(localStorage.getItem(key) || '[]');
      const idx = existing.findIndex(
        (x) => x.studentId === this.data.studentId && x.startedAtIso === this.data.startedAtIso
      );
      if (idx >= 0) existing[idx] = this.data;
      else existing.push(this.data);
      localStorage.setItem(key, JSON.stringify(existing));
    } catch (_) {}
  }

  toCSV() {
    const d = this.data;
    const headers = [
      'Student_ID',
      'Immersion_Level',
      'Started_At',
      'Completed_At',
      'Active_Duration_Sec',
      'Tutorial_Completed',
      'Q1_Errors',
      'Q2_Errors',
      'Q3_Errors',
      'Q4_Errors',
      'Total_Decision_Errors',
      'Inspection_Errors',
      'Safety_Interlock_Warnings',
      'Resolution_Errors',
      'Calibration_Misses',
      'Help_Clicks',
      'Replay_Clicks',
      'Reflection_Choice',
      'Reflection_Correct'
    ];
    const row = [
      d.studentId,
      d.immersionLevel,
      d.startedAtIso,
      d.completedAtIso || '',
      Math.round(d.activeDurationSec),
      d.tutorialCompleted ? 1 : 0,
      d.decisions.Q1.errors,
      d.decisions.Q2.errors,
      d.decisions.Q3.errors,
      d.decisions.Q4.errors,
      this.getTotalDecisionErrors(),
      d.inspectionErrors,
      d.safetyInterlockWarnings,
      d.resolutionErrors,
      d.calibrationMisses,
      d.helpClicks,
      d.replayClicks,
      d.reflectionChoice !== null ? ['أ', 'ب', 'ج'][d.reflectionChoice] : '',
      d.reflectionCorrect ? 1 : 0
    ];
    // UTF-8 BOM for clean Arabic display in Microsoft Excel
    return '\uFEFF' + headers.join(',') + '\n' + row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',') + '\n';
  }

  downloadCSV() {
    this._download(this.toCSV(), `SessionLog_${this.data.studentId}_${this.data.immersionLevel}.csv`, 'text/csv;charset=utf-8;');
  }

  downloadJSON() {
    this._download(JSON.stringify(this.data, null, 2), `SessionLog_${this.data.studentId}_${this.data.immersionLevel}.json`, 'application/json;charset=utf-8;');
  }

  _download(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
