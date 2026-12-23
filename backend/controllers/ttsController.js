import { spawn } from "child_process";
import crypto from "crypto";
import path from "path";
import fs from "fs";
import os from "os";
import { fileURLToPath } from "url";

const SCRIPT_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "services", "chatterbox_service.py");
const MAX_CHARS = 3000;
const TIMEOUT_MS = 45000;

const VOICES = {
  onwK4e9ZLuTAKqWW03F9: "male", // Daniel
  nPczCjzI2devNBz1zQrb: "male", // Brian
  JBFqnCBsd6RMkjVDRZzb: "male", // George
  N2lVS1w4EtoT3dr4eOWO: "male", // Callum
  EXAVITQu4vr4xnSDxMaL: "female", // Sarah
  qDuRKMlYmrm8trt5QyBn: "male" // Taksh
};
const DEFAULT_VOICE = "onwK4e9ZLuTAKqWW03F9";

const readText = (req) => (typeof req.body?.text === "string" ? req.body.text.trim().slice(0, MAX_CHARS) : "");

/** Speech from the free neural voices. Resolves to a WAV buffer. */
async function synthesizeNeural(text, gender) {
  const output = path.join(os.tmpdir(), `neural_${crypto.randomUUID()}.wav`);
  try {
    await new Promise((resolve, reject) => {
      const child = spawn("python3", [SCRIPT_PATH, text, output, gender === "male" ? "male" : "female"], { timeout: TIMEOUT_MS });
      let log = "";
      child.stdout.on("data", (chunk) => (log += chunk));
      child.stderr.on("data", (chunk) => (log += chunk));
      // Without this handler a missing python3 takes the whole server down
      child.on("error", reject);
      child.on("close", () => (fs.existsSync(output) ? resolve() : reject(new Error(log.trim().slice(-500) || "No audio was produced"))));
    });
    return await fs.promises.readFile(output);
  } finally {
    await Promise.all([output, `${output}.mp3`].map((file) => fs.promises.rm(file, { force: true })));
  }
}

async function synthesizeElevenLabs(text, voiceId, apiKey) {
  const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
    method: "POST",
    headers: { "xi-api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      model_id: "eleven_flash_v2_5",
      voice_settings: { stability: 0.5, similarity_boost: 0.75 }
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  if (!response.ok) throw new Error(`ElevenLabs answered ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

const sendAudio = (res, buffer, type) => res.setHeader("Content-Type", type).send(buffer);

export const generateTTS = async (req, res) => {
  const text = readText(req);
  if (!text) return res.status(400).json({ error: "Text is required for TTS synthesis." });
  try {
    return sendAudio(res, await synthesizeNeural(text, req.body.gender), "audio/wav");
  } catch (error) {
    console.error("Neural speech failed:", error.message);
    return res.status(503).json({ error: "Speech is not available right now." });
  }
};

/** Voice Studio speech. ElevenLabs when a key is set, otherwise the free neural voices. */
export const generateStudioSpeech = async (req, res) => {
  const text = readText(req);
  if (!text) return res.status(400).json({ error: "Text is required for TTS synthesis." });
  const voiceId = VOICES[req.body.voiceId] ? req.body.voiceId : DEFAULT_VOICE;
  const apiKey = process.env.ELEVENLABS_API_KEY;

  if (apiKey) {
    try {
      return sendAudio(res, await synthesizeElevenLabs(text, voiceId, apiKey), "audio/mpeg");
    } catch (error) {
      console.warn("ElevenLabs speech failed, using the neural voice:", error.message);
    }
  }
  try {
    return sendAudio(res, await synthesizeNeural(text, VOICES[voiceId]), "audio/wav");
  } catch (error) {
    console.error("Neural speech failed:", error.message);
    return res.status(503).json({ error: "Speech is not available right now." });
  }
};
