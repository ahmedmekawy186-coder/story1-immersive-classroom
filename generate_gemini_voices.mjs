import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import { AUDIO_CLIPS } from './src/storyData.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(__dirname, 'public', 'audio');
fs.mkdirSync(OUT_DIR, { recursive: true });

function loadApiKey() {
  if (process.env.GEMINI_API_KEY?.trim()) return process.env.GEMINI_API_KEY.trim();
  if (process.env.GOOGLE_API_KEY?.trim()) return process.env.GOOGLE_API_KEY.trim();

  const home = os.homedir();
  const candidates = [
    path.join(home, '.env'),
    path.join(__dirname, '.env'),
  ];
  for (const envPath of candidates) {
    if (!fs.existsSync(envPath)) continue;
    const lines = fs.readFileSync(envPath, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#') || !line.includes('=')) continue;
      const idx = line.indexOf('=');
      const k = line.slice(0, idx).trim();
      const v = line.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
      if ((k === 'GEMINI_API_KEY' || k === 'GOOGLE_API_KEY') && v) {
        return v;
      }
    }
  }

  const cfgPath = path.join(home, '.config', 'gemini-api', 'config.yaml');
  if (fs.existsSync(cfgPath)) {
    const m = fs.readFileSync(cfgPath, 'utf8').match(/^\s*api_key\s*:\s*["']?([^\s"']+)["']?/m);
    if (m?.[1]) return m[1];
  }

  throw new Error('GEMINI_API_KEY not found in environment, ~/.env, or ~/.config/gemini-api/config.yaml');
}

const args = process.argv.slice(2);
const hasFlag = (flag) => args.includes(flag);
const getOpt = (flag, fallback) => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const MODEL = getOpt('--model', 'gemini-3.8-flash-tts');
const VOICE_PROFILES = {
  hassan: {
    voice: getOpt('--hassan-voice', 'ar-eg-training-10'),
    style: 'calm, warm, experienced Egyptian male educational mentor speaking clear natural Modern Standard Arabic at a steady instructional pace',
  },
  sami: {
    voice: getOpt('--sami-voice', 'ar-eg-training-8'),
    style: 'friendly, enthusiastic young Egyptian male science teacher speaking clear natural Modern Standard Arabic with polite energy',
  },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function synthesizeClip(client, text, voice, style) {
  const interaction = await client.interactions.create({
    model: MODEL,
    input: [{
      type: 'user_input',
      content: [{
        type: 'text',
        text,
        annotations: [{
          type: 'speech_metadata',
          style,
        }],
      }],
    }],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [{ voice }],
    },
  });

  const b64 = interaction?.output_audio?.data;
  if (!b64) {
    throw new Error('No output_audio returned by Gemini 3.8 Flash TTS');
  }
  const buf = Buffer.from(b64, 'base64');
  if (buf.length < 4096) {
    throw new Error(`Audio buffer unexpectedly small (${buf.length} bytes)`);
  }
  return buf;
}

async function listArabicVoices(client) {
  const res = await client.voices.list({
    language_code: ['ar-EG', 'ar-XA', 'ar'],
    gender: ['male'],
    type: ['prebuilt'],
    page_size: 50,
  });
  const voices = res.voices ?? [];
  console.log(`Found ${voices.length} Arabic male prebuilt voices in Extended Voice Library:`);
  for (const v of voices) {
    console.log(`  ${v.id} | ${v.display_name} (${v.language_code}, ${v.accent}, pitch=${v.pitch}): ${v.description}`);
  }
}

async function main() {
  const apiKey = loadApiKey();
  const client = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1beta' } });

  if (hasFlag('--list-voices')) {
    await listArabicVoices(client);
    return;
  }

  const force = hasFlag('--force');
  const sampleOnly = hasFlag('--sample');
  const allEntries = Object.entries(AUDIO_CLIPS);
  const entries = sampleOnly
    ? allEntries.filter(([id]) => id === 's1_greet' || id === 's1_call_sami')
    : allEntries;

  console.log(`Generating ${entries.length} studio-grade Arabic clips via Google AI Studio (${MODEL})...`);
  console.log(`  أ. حسن: voice=${VOICE_PROFILES.hassan.voice} | أ. سامي: voice=${VOICE_PROFILES.sami.voice}`);

  let ok = 0;
  const failed = [];

  for (let i = 0; i < entries.length; i++) {
    const [cid, clip] = entries[i];
    const outWav = path.join(OUT_DIR, `${cid}.wav`);

    if (!force && fs.existsSync(outWav) && fs.statSync(outWav).size > 8000) {
      ok++;
      continue;
    }

    const profile = VOICE_PROFILES[clip.voice] ?? VOICE_PROFILES.hassan;
    const style = cid === 's1_call_sami'
      ? `${profile.style}, speaking clearly over a phone call with gentle urgency`
      : profile.style;

    let succeeded = false;
    for (let attempt = 1; attempt <= 4; attempt++) {
      try {
        const wavBuf = await synthesizeClip(client, clip.text, profile.voice, style);
        fs.writeFileSync(outWav, wavBuf);
        const kb = Math.round(wavBuf.length / 1024);
        console.log(`  [${i + 1}/${entries.length}] OK: ${cid}.wav (${kb} KB)`);
        ok++;
        succeeded = true;
        break;
      } catch (err) {
        const msg = String(err?.message ?? err).slice(0, 220);
        const is429 = msg.includes('429') || msg.toLowerCase().includes('rate') || msg.toLowerCase().includes('quota');
        const waitMs = (is429 ? 8000 : 3000) * attempt;
        console.log(`  [${i + 1}/${entries.length}] Attempt ${attempt} failed for ${cid}: ${msg} — retrying in ${waitMs / 1000}s...`);
        await sleep(waitMs);
      }
    }

    if (!succeeded) failed.push(cid);
    if (i < entries.length - 1) await sleep(1200);
  }

  // Clean up old robotic MP3 files once full WAV set is generated
  if (!sampleOnly) {
    let removed = 0;
    for (const name of fs.readdirSync(OUT_DIR)) {
      if (!name.endsWith('.mp3')) continue;
      const wavPair = path.join(OUT_DIR, `${path.basename(name, '.mp3')}.wav`);
      if (fs.existsSync(wavPair) && fs.statSync(wavPair).size > 8000) {
        fs.unlinkSync(path.join(OUT_DIR, name));
        removed++;
      }
    }
    if (removed > 0) console.log(`Removed ${removed} legacy MP3 clips.`);
  }

  console.log(`GEMINI_TTS_DONE: ${ok}/${entries.length} clips ready. Failed: ${JSON.stringify(failed)}`);
  if (failed.length > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error('FATAL:', err?.message ?? err);
  process.exit(1);
});
