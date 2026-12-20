import express from 'express';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

const AZURE_VOICE_MAP = {
  en: { lang: 'en-IN', voice: 'en-IN-NeerjaNeural' },
  te: { lang: 'te-IN', voice: 'te-IN-ShrutiNeural' },
  hi: { lang: 'hi-IN', voice: 'hi-IN-SwaraNeural' }
};

const GOOGLE_VOICE_MAP = {
  en: { languageCode: 'en-IN', name: 'en-IN-Wavenet-A' },
  te: { languageCode: 'te-IN', name: 'te-IN-Standard-A' },
  hi: { languageCode: 'hi-IN', name: 'hi-IN-Wavenet-A' }
};

const VOICERSS_LANG_MAP = {
  en: 'en-in',
  te: 'te-in',
  hi: 'hi-in'
};

export const getConfiguredTtsProvider = () => {
  if (process.env.AZURE_TTS_KEY && process.env.AZURE_TTS_REGION) return 'azure';
  if (process.env.GOOGLE_TTS_API_KEY) return 'google';
  if (process.env.VOICERSS_API_KEY) return 'voicerss';
  return null;
};

const escapeXml = (str) => String(str || '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;');

// @route   GET /api/tts/status
// @desc    Report whether a server-side multilingual TTS provider is configured (no secrets exposed)
// @access  Private
router.get('/status', requireAuth, (req, res) => {
  const provider = getConfiguredTtsProvider();
  return res.json({
    server_tts_configured: Boolean(provider),
    provider: provider || 'none',
    supported_languages: ['en', 'te', 'hi']
  });
});

// @route   POST /api/tts
// @desc    Synthesize speech via configured external TTS provider (Azure / Google Cloud / VoiceRSS)
//          Used automatically when the user's browser lacks a native Telugu/Hindi voice.
// @access  Private
router.post('/', requireAuth, async (req, res) => {
  const lang = ['en', 'te', 'hi'].includes(req.body.lang) ? req.body.lang : null;
  const text = String(req.body.text || '').trim().slice(0, 600);

  if (!lang || !text) {
    return res.status(400).json({ error: 'Valid language (en, te, hi) and text are required.' });
  }

  const provider = getConfiguredTtsProvider();
  if (!provider) {
    return res.status(503).json({
      code: 'TTS_PROVIDER_NOT_CONFIGURED',
      error: `No native ${lang === 'te' ? 'Telugu' : lang === 'hi' ? 'Hindi' : 'English'} voice is installed in your browser, and no server TTS provider (AZURE_TTS_KEY / GOOGLE_TTS_API_KEY / VOICERSS_API_KEY) is configured in server/.env.`
    });
  }

  try {
    if (provider === 'azure') {
      const cfg = AZURE_VOICE_MAP[lang];
      const region = String(process.env.AZURE_TTS_REGION).trim();
      const ssml = `<speak version='1.0' xml:lang='${cfg.lang}'><voice xml:lang='${cfg.lang}' name='${cfg.voice}'>${escapeXml(text)}</voice></speak>`;
      const r = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
        method: 'POST',
        headers: {
          'Ocp-Apim-Subscription-Key': String(process.env.AZURE_TTS_KEY).trim(),
          'Content-Type': 'application/ssml+xml',
          'X-Microsoft-OutputFormat': 'audio-16khz-128kbitrate-mono-mp3'
        },
        body: ssml,
        signal: AbortSignal.timeout(10000)
      });
      if (!r.ok) {
        const msg = await r.text();
        console.error('Azure TTS error:', r.status, msg.slice(0, 200));
        return res.status(502).json({ error: `Azure TTS failed (${r.status}). Please check AZURE_TTS_KEY and AZURE_TTS_REGION.` });
      }
      const audio = Buffer.from(await r.arrayBuffer());
      res.set('Content-Type', 'audio/mpeg');
      return res.send(audio);
    }

    if (provider === 'google') {
      const cfg = GOOGLE_VOICE_MAP[lang];
      const apiKey = String(process.env.GOOGLE_TTS_API_KEY).trim();
      const r = await fetch(`https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: { text },
          voice: { languageCode: cfg.languageCode, name: cfg.name },
          audioConfig: { audioEncoding: 'MP3', speakingRate: 0.95 }
        }),
        signal: AbortSignal.timeout(10000)
      });
      if (!r.ok) {
        const msg = await r.text();
        console.error('Google TTS error:', r.status, msg.slice(0, 200));
        return res.status(502).json({ error: `Google Cloud TTS failed (${r.status}). Please check GOOGLE_TTS_API_KEY.` });
      }
      const data = await r.json();
      if (!data.audioContent) {
        return res.status(502).json({ error: 'Google Cloud TTS returned empty audio.' });
      }
      const audio = Buffer.from(data.audioContent, 'base64');
      res.set('Content-Type', 'audio/mpeg');
      return res.send(audio);
    }

    if (provider === 'voicerss') {
      const params = new URLSearchParams({
        key: String(process.env.VOICERSS_API_KEY).trim(),
        hl: VOICERSS_LANG_MAP[lang],
        src: text,
        c: 'MP3',
        f: '44khz_16bit_mono'
      });
      const r = await fetch(`https://api.voicerss.org/?${params.toString()}`, {
        signal: AbortSignal.timeout(10000)
      });
      if (!r.ok) {
        return res.status(502).json({ error: `VoiceRSS TTS failed (${r.status}).` });
      }
      const ct = r.headers.get('content-type') || '';
      if (!ct.includes('audio')) {
        const errText = await r.text();
        return res.status(502).json({ error: `VoiceRSS error: ${errText.slice(0, 120)}` });
      }
      const audio = Buffer.from(await r.arrayBuffer());
      res.set('Content-Type', 'audio/mpeg');
      return res.send(audio);
    }
  } catch (err) {
    console.error('Server TTS synthesis error:', err.message);
    return res.status(502).json({ error: `TTS provider request failed: ${err.message}` });
  }
});

export default router;
