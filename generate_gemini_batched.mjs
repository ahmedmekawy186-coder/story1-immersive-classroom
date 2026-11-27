import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import { AUDIO_CLIPS } from './src/storyData.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(__dirname, 'public', 'audio');
const RAW_DIR = path.join(__dirname, '.batch_raw');
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(RAW_DIR, { recursive: true });

function loadApiKey() {
  if (process.env.GEMINI_API_KEY?.trim()) return process.env.GEMINI_API_KEY.trim();
  const envPath = path.join(os.homedir(), '.env');
  const raw = fs.readFileSync(envPath, 'utf8').replace(/^\uFEFF/, '');
  const m = raw.match(/^\s*GEMINI_API_KEY\s*=\s*(.+)$/m);
  if (m?.[1]) return m[1].trim().replace(/^["']|["']$/g, '');
  throw new Error('GEMINI_API_KEY not found');
}

const MODEL = 'gemini-3.8-flash-lite-tts';
const VOICE_PROFILES = {
  hassan: {
    voice: 'ar-eg-training-10',
    style: 'calm, warm, experienced Egyptian male educational mentor speaking clear natural Modern Standard Arabic at a steady instructional pace, pausing cleanly between distinct lines',
  },
  sami: {
    voice: 'ar-eg-training-8',
    style: 'friendly, enthusiastic young Egyptian male science teacher speaking clear natural Modern Standard Arabic with polite energy, pausing cleanly between distinct lines',
  },
};

function parseWavPcm(buf) {
  if (buf.subarray(0, 4).toString('ascii') !== 'RIFF') {
    throw new Error('Not a valid RIFF WAV buffer');
  }
  let offset = 12;
  let sampleRate = 24000;
  let channels = 1;
  let bitsPerSample = 16;
  let dataStart = 44;
  let dataLen = buf.length - 44;
  while (offset + 8 <= buf.length) {
    const id = buf.subarray(offset, offset + 4).toString('ascii');
    const size = buf.readUInt32LE(offset + 4);
    if (id === 'fmt ') {
      channels = buf.readUInt16LE(offset + 10);
      sampleRate = buf.readUInt32LE(offset + 12);
      bitsPerSample = buf.readUInt16LE(offset + 22);
    } else if (id === 'data') {
      dataStart = offset + 8;
      dataLen = Math.min(size, buf.length - dataStart);
      break;
    }
    offset += 8 + size + (size % 2);
  }
  const pcm = new Int16Array(buf.buffer, buf.byteOffset + dataStart, Math.floor(dataLen / 2));
  return { pcm, sampleRate, channels, bitsPerSample };
}

function encodeWav(int16Samples, sampleRate = 24000) {
  const dataLen = int16Samples.length * 2;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataLen, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataLen, 40);
  const body = Buffer.from(int16Samples.buffer, int16Samples.byteOffset, dataLen);
  return Buffer.concat([header, body]);
}

function findSilenceGaps(pcm, sampleRate, winMs = 20, rmsThresh = 0.009) {
  const win = Math.floor((sampleRate * winMs) / 1000);
  const numWins = Math.floor(pcm.length / win);
  const isSilent = new Uint8Array(numWins);
  for (let w = 0; w < numWins; w++) {
    let sumSq = 0;
    const base = w * win;
    for (let i = 0; i < win; i++) {
      const s = pcm[base + i] / 32768;
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / win);
    if (rms < rmsThresh) isSilent[w] = 1;
  }

  // Extract contiguous silent intervals
  const gaps = [];
  let start = -1;
  for (let w = 0; w <= numWins; w++) {
    if (w < numWins && isSilent[w]) {
      if (start < 0) start = w;
    } else if (start >= 0) {
      const end = w;
      const startSample = start * win;
      const endSample = Math.min(end * win, pcm.length);
      const durSec = (endSample - startSample) / sampleRate;
      const midSample = Math.floor((startSample + endSample) / 2);
      gaps.push({ startSample, endSample, midSample, durSec });
      start = -1;
    }
  }
  return gaps;
}

function trimAndFade(pcm, sampleRate, padMs = 70, fadeMs = 12, rmsThresh = 0.009) {
  const win = Math.floor((sampleRate * 10) / 1000);
  const numWins = Math.floor(pcm.length / win);
  let firstActive = 0;
  let lastActive = numWins - 1;
  const winActive = (w) => {
    let sumSq = 0;
    const base = w * win;
    for (let i = 0; i < win; i++) {
      const s = pcm[base + i] / 32768;
      sumSq += s * s;
    }
    return Math.sqrt(sumSq / win) >= rmsThresh;
  };
  while (firstActive < numWins && !winActive(firstActive)) firstActive++;
  while (lastActive > firstActive && !winActive(lastActive)) lastActive--;
  const pad = Math.floor((sampleRate * padMs) / 1000);
  const s0 = Math.max(0, firstActive * win - pad);
  const s1 = Math.min(pcm.length, (lastActive + 1) * win + pad);
  const out = new Int16Array(pcm.subarray(s0, s1));
  const fade = Math.min(Math.floor((sampleRate * fadeMs) / 1000), Math.floor(out.length / 4));
  for (let i = 0; i < fade; i++) {
    const g = i / fade;
    out[i] = Math.round(out[i] * g);
    out[out.length - 1 - i] = Math.round(out[out.length - 1 - i] * g);
  }
  return out;
}

/**
 * Pick K-1 interior silence gaps that jointly maximize gap duration
 * and match expected character-length proportions of the K clips.
 */
function chooseBestSplits(pcm, sampleRate, clips) {
  const K = clips.length;
  if (K === 1) return [{ start: 0, end: pcm.length, gapAfter: 0 }];

  const allGaps = findSilenceGaps(pcm, sampleRate);
  // Ignore tiny leading/trailing margins
  const margin = Math.floor(sampleRate * 0.6);
  const interior = allGaps
    .filter((g) => g.midSample > margin && g.midSample < pcm.length - margin && g.durSec >= 0.35);

  console.log(`    Interior gaps >=0.35s (${interior.length}):`,
    interior.map((g) => `@${(g.midSample / sampleRate).toFixed(2)}s(${g.durSec.toFixed(2)}s)`).join(', '));

  if (interior.length < K - 1) {
    throw new Error(`Found only ${interior.length} interior silence gaps, need at least ${K - 1}`);
  }

  // Estimate active speech start/end so proportions align tightly
  const firstSpeech = allGaps[0]?.startSample === 0 ? allGaps[0].endSample : 0;
  const lastGap = allGaps[allGaps.length - 1];
  const lastSpeech = lastGap && lastGap.endSample >= pcm.length - sampleRate * 0.05 ? lastGap.startSample : pcm.length;

  // Compute expected cumulative speech fractions
  const weights = clips.map((c) => c.text.length + 14); // +14 base overhead per turn
  const totalW = weights.reduce((a, b) => a + b, 0);
  const cumTarget = [];
  let acc = 0;
  for (let i = 0; i < K - 1; i++) {
    acc += weights[i];
    cumTarget.push(acc / totalW);
  }

  // Keep up to top 22 longest gaps (sorted chronologically) for exact search
  const candidates = [...interior]
    .sort((a, b) => b.durSec - a.durSec)
    .slice(0, Math.min(interior.length, 22))
    .sort((a, b) => a.midSample - b.midSample);

  // Dynamic programming / recursive search for best K-1 indices in candidates
  const totalSpan = Math.max(1, lastSpeech - firstSpeech);
  let bestScore = -Infinity;
  let bestCombo = null;

  const chosen = [];
  function search(startIdx, depth) {
    if (depth === K - 1) {
      // Score this combination of K-1 split gaps
      let score = 0;
      let prevEnd = firstSpeech;
      const segDurs = [];
      for (let i = 0; i < K; i++) {
        const segStart = i === 0 ? firstSpeech : chosen[i - 1].endSample;
        const segEnd = i === K - 1 ? lastSpeech : chosen[i].startSample;
        const dur = (segEnd - segStart) / sampleRate;
        if (dur < 1.2) return; // impossible for a real Arabic line
        segDurs.push(dur);
        const cps = clips[i].text.length / dur;
        // Natural Arabic TTS rate is ~10-20 chars/sec
        if (cps < 6.0 || cps > 28.0) return;
      }
      const totalSpeechDur = segDurs.reduce((a, b) => a + b, 0);
      for (let i = 0; i < K; i++) {
        const fracActual = segDurs[i] / totalSpeechDur;
        const fracExp = weights[i] / totalW;
        const relErr = Math.abs(fracActual - fracExp) / fracExp;
        score -= relErr * 4.5;
      }
      for (let i = 0; i < K - 1; i++) {
        const g = chosen[i];
        const posFrac = (g.midSample - firstSpeech) / totalSpan;
        score -= Math.abs(posFrac - cumTarget[i]) * 2.5;
        // Strong reward for longer explicit pause gaps (capped at 3.5s)
        score += Math.min(g.durSec, 3.5) * 3.0;
      }
      if (score > bestScore) {
        bestScore = score;
        bestCombo = [...chosen];
      }
      return;
    }
    const remaining = (K - 1) - depth;
    for (let idx = startIdx; idx <= candidates.length - remaining; idx++) {
      chosen.push(candidates[idx]);
      search(idx + 1, depth + 1);
      chosen.pop();
    }
  }
  search(0, 0);

  if (!bestCombo) {
    throw new Error('Could not find valid split combination matching expected speech rates');
  }

  const segments = [];
  for (let i = 0; i < K; i++) {
    const start = i === 0 ? 0 : bestCombo[i - 1].midSample;
    const end = i === K - 1 ? pcm.length : bestCombo[i].midSample;
    const gapAfter = i === K - 1 ? 0 : bestCombo[i].durSec;
    segments.push({ start, end, gapAfter });
  }
  return segments;
}

async function generateBatch(client, batchName, voiceKey, clips) {
  const profile = VOICE_PROFILES[voiceKey];
  const rawPath = path.join(RAW_DIR, `${batchName}.wav`);

  let wavBuf;
  if (fs.existsSync(rawPath) && fs.statSync(rawPath).size > 20000 && !process.argv.includes('--regen')) {
    console.log(`  Reusing cached raw batch: ${batchName}.wav`);
    wavBuf = fs.readFileSync(rawPath);
  } else {
    // Combine clips with double <long pause> markers for clean ~2s silence boundaries
    const joinedText = clips.map((c) => c.text.trim()).join(' <long pause> <long pause> ');
    console.log(`  Requesting ${MODEL} for ${batchName} (${clips.length} clips, ${joinedText.length} chars, voice=${profile.voice})...`);
    const inter = await client.interactions.create({
      model: MODEL,
      input: [{
        type: 'user_input',
        content: [{
          type: 'text',
          text: joinedText,
          annotations: [{
            type: 'speech_metadata',
            style: profile.style,
          }],
        }],
      }],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [{ voice: profile.voice }],
      },
    });
    const b64 = inter?.output_audio?.data;
    if (!b64) throw new Error(`No audio returned for ${batchName}`);
    wavBuf = Buffer.from(b64, 'base64');
    fs.writeFileSync(rawPath, wavBuf);
    console.log(`  Saved raw ${batchName}.wav (${Math.round(wavBuf.length / 1024)} KB)`);
  }

  const { pcm, sampleRate } = parseWavPcm(wavBuf);
  console.log(`  Total batch duration: ${(pcm.length / sampleRate).toFixed(2)}s @ ${sampleRate}Hz`);

  const segments = chooseBestSplits(pcm, sampleRate, clips);
  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    const seg = segments[i];
    const trimmed = trimAndFade(pcm.subarray(seg.start, seg.end), sampleRate);
    const outBuf = encodeWav(trimmed, sampleRate);
    const outPath = path.join(OUT_DIR, `${clip.id}.wav`);
    fs.writeFileSync(outPath, outBuf);
    const dur = trimmed.length / sampleRate;
    const cps = clip.text.length / dur;
    console.log(`    -> ${clip.id}.wav | ${clip.text.length}ch | ${dur.toFixed(2)}s | ${cps.toFixed(1)} ch/s | gapAfter=${seg.gapAfter.toFixed(2)}s`);
  }
}

async function main() {
  const onlySami = process.argv.includes('--only-sami');
  const onlyHassan = process.argv.includes('--only-hassan');
  const apiKey = loadApiKey();
  const client = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1beta' } });

  const missing = Object.entries(AUDIO_CLIPS)
    .filter(([id]) => {
      const p = path.join(OUT_DIR, `${id}.wav`);
      return !fs.existsSync(p) || fs.statSync(p).size < 8000;
    })
    .map(([id, c]) => ({ id, ...c }));

  const samiMissing = missing.filter((c) => c.voice === 'sami');
  const hassanMissing = missing.filter((c) => c.voice === 'hassan');

  console.log(`Missing clips -> hassan: ${hassanMissing.length}, sami: ${samiMissing.length}`);

  if (!onlyHassan && samiMissing.length > 0) {
    await generateBatch(client, 'batch_sami_1', 'sami', samiMissing);
  }

  if (!onlySami && hassanMissing.length > 0) {
    // Split Hassan's remaining clips into 5 balanced batches (~5-6 clips each)
    const numBatches = Math.min(5, Math.ceil(hassanMissing.length / 5));
    const perBatch = Math.ceil(hassanMissing.length / numBatches);
    for (let b = 0; b < numBatches; b++) {
      const slice = hassanMissing.slice(b * perBatch, (b + 1) * perBatch);
      if (slice.length === 0) continue;
      await generateBatch(client, `batch_hassan_${b + 1}`, 'hassan', slice);
      if (b < numBatches - 1) await new Promise((r) => setTimeout(r, 2500));
    }
  }

  // Cleanup legacy MP3s where WAV exists
  let removed = 0;
  for (const name of fs.readdirSync(OUT_DIR)) {
    if (!name.endsWith('.mp3')) continue;
    const wavPair = path.join(OUT_DIR, `${path.basename(name, '.mp3')}.wav`);
    if (fs.existsSync(wavPair) && fs.statSync(wavPair).size > 8000) {
      fs.unlinkSync(path.join(OUT_DIR, name));
      removed++;
    }
  }
  const totalWav = fs.readdirSync(OUT_DIR).filter((n) => n.endsWith('.wav')).length;
  console.log(`BATCH_DONE: ${totalWav}/${Object.keys(AUDIO_CLIPS).length} WAV clips ready. Legacy MP3s removed: ${removed}`);
}

main().catch((err) => {
  console.error('FATAL:', err?.message ?? err);
  process.exit(1);
});
