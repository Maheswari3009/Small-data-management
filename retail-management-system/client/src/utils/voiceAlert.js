// Dual-Engine Multilingual TTS Engine (Browser SpeechSynthesis + Optional Server TTS API)
// Design:
//  1. Dynamically detects voices via window.speechSynthesis.getVoices() and refreshes on voiceschanged.
//  2. Selects voices purely by BCP 47 locale priority (no hardcoded voice or vendor names):
//     - English: en-IN > other en-* > en
//     - Hindi:   hi-IN > other hi-* > hi
//     - Telugu:  te-IN > other te-* > te
//  3. Never silently falls back to English when a requested language voice is unavailable.
//  4. Calls speechSynthesis.speak() synchronously inside user gesture when voices are loaded.
//  5. Holds strong reference to SpeechSynthesisUtterance (prevents Chromium GC drop mid-speech).
//  6. Never calls cancel() unconditionally right before speak() (fixes Chromium cancel/speak race).
//  7. Calls speechSynthesis.resume() if engine is stuck paused, with a 4s onstart watchdog.
//  8. Supports optional server-side MP3 TTS fallback (/api/tts) when configured in server/.env.

const LANG_CONFIG = {
  en: {
    code: 'en-IN',
    matchOrder: ['en-in', 'en'],
    label: 'English',
    native: 'English'
  },
  hi: {
    code: 'hi-IN',
    matchOrder: ['hi-in', 'hi'],
    label: 'Hindi',
    native: 'हिन्दी'
  },
  te: {
    code: 'te-IN',
    matchOrder: ['te-in', 'te'],
    label: 'Telugu',
    native: 'తెలుగు'
  }
};

export const VOICE_LANGUAGES = [
  { id: 'en', label: 'English', native: 'English', bcp47: 'en-IN' },
  { id: 'hi', label: 'Hindi', native: 'हिन्दी', bcp47: 'hi-IN' },
  { id: 'te', label: 'Telugu', native: 'తెలుగు', bcp47: 'te-IN' }
];

const normalizeLang = (lang = '') => String(lang).toLowerCase().replace(/_/g, '-').trim();

/**
 * Pure dynamic voice selector using ONLY BCP 47 language tags and standard voice flags.
 * No voice names or vendor names are hardcoded.
 */
export const selectBestVoice = (voices = [], lang = 'en') => {
  if (!Array.isArray(voices) || voices.length === 0) return null;
  const cfg = LANG_CONFIG[lang] || LANG_CONFIG.en;

  for (const target of cfg.matchOrder) {
    const exactMatches = [];
    const regionalMatches = [];

    for (const v of voices) {
      const vLang = normalizeLang(v?.lang);
      if (!vLang) continue;
      if (vLang === target) {
        exactMatches.push(v);
      } else if (vLang.startsWith(`${target}-`)) {
        regionalMatches.push(v);
      }
    }

    const pickFrom = exactMatches.length > 0 ? exactMatches : regionalMatches;
    if (pickFrom.length > 0) {
      // Tie-break only with standard SpeechSynthesisVoice.default flag (preserving browser order otherwise)
      const preferred = pickFrom.find((v) => v.default) || pickFrom[0];
      return preferred;
    }
  }

  return null;
};

const buildUnavailableMessage = (lang, voiceCount) => {
  const cfg = LANG_CONFIG[lang] || LANG_CONFIG.en;
  if (lang === 'te') {
    if (voiceCount === 0) {
      return `ఈ బ్రౌజర్ 0 స్పీచ్ వాయిస్‌లను నివేదించింది కాబట్టి తెలుగు (te-IN) వాయిస్ అందుబాటులో లేదు. కాసేపు వేచి ఉండి "వాయిస్‌లను రిఫ్రెష్ చేయండి" నొక్కండి.`;
    }
    return `ఈ బ్రౌజర్‌లో తెలుగు (te-IN) వాయిస్ అందుబాటులో లేదు (${voiceCount} ఇతర వాయిస్‌లు గుర్తించబడ్డాయి). వాయిస్ అలర్ట్‌లు ఇంగ్లీష్‌లో మాట్లాడవు. తెలుగు (te-IN) వాయిస్ పొందడానికి: ఈ యాప్‌ను Microsoft Edgeలో తెరవండి (తెలుగు ఆన్‌లైన్ వాయిస్‌లు ఉంటాయి), లేదా Windows Settings → Time & Language → Speech → Manage voices → Add voicesలో తెలుగు స్పీచ్ ప్యాక్ ఇన్‌స్టాల్ చేసి "వాయిస్‌లను రిఫ్రెష్ చేయండి" నొక్కండి.`;
  }
  if (lang === 'hi') {
    if (voiceCount === 0) {
      return `इस ब्राउज़र ने 0 स्पीच वॉइस रिपोर्ट की हैं इसलिए हिन्दी (hi-IN) वॉइस अनुपलब्ध है। थोड़ी देर प्रतीक्षा करें और "वॉइस रीफ़्रेश करें" क्लिक करें।`;
    }
    return `इस ब्राउज़र में हिन्दी (hi-IN) वॉइस उपलब्ध नहीं है (${voiceCount} अन्य वॉइस मिलीं)। वॉइस अलर्ट अंग्रेज़ी में नहीं चलेंगे। हिन्दी (hi-IN) वॉइस सक्षम करने के लिए: इस ऐप को Microsoft Edge में खोलें (जिसमें हिन्दी ऑनलाइन वॉइस उपलब्ध हैं), या Windows Settings → Time & Language → Speech → Manage voices → Add voices में हिन्दी स्पीच पैक इंस्टॉल करें और "वॉइस रीफ़्रेश करें" क्लिक करें।`;
  }
  if (voiceCount === 0) {
    return `${cfg.label} (${cfg.code}) voice is unavailable because this browser reported 0 speech voices. Wait a moment, click "Refresh Voices", or check browser speech permissions and audio settings.`;
  }
  return `${cfg.label} (${cfg.code}) voice is not available in this browser (${voiceCount} other voice${voiceCount === 1 ? '' : 's'} detected). Install an English (en-IN) speech voice in Windows Settings → Time & Language → Speech → Add voices, then click "Refresh Voices".`;
};

export const detectBrowserInfo = () => {
  if (typeof navigator === 'undefined') {
    return { name: 'Unknown', version: '', label: 'Unknown browser' };
  }
  const ua = navigator.userAgent || '';
  let name = 'Unknown';
  let version = '';
  if (/Edg\/(\d+(?:\.\d+)?)/.test(ua)) {
    name = 'Microsoft Edge';
    version = RegExp.$1;
  } else if (/OPR\/(\d+(?:\.\d+)?)/.test(ua)) {
    name = 'Opera';
    version = RegExp.$1;
  } else if (/Chrome\/(\d+(?:\.\d+)?)/.test(ua) && !/Chromium/i.test(ua)) {
    name = 'Google Chrome';
    version = RegExp.$1;
  } else if (/Firefox\/(\d+(?:\.\d+)?)/.test(ua)) {
    name = 'Mozilla Firefox';
    version = RegExp.$1;
  } else if (/Version\/(\d+(?:\.\d+)?).*Safari/.test(ua)) {
    name = 'Safari';
    version = RegExp.$1;
  }
  return {
    name,
    version,
    label: version ? `${name} ${version}` : name,
    userAgent: ua
  };
};

/**
 * Return all matching voices for a language in strict BCP-47 priority order
 * (exact locale like hi-IN / te-IN / en-IN before generic prefix like hi / te / en).
 * No voice or vendor names are hardcoded.
 */
export const getCandidateVoices = (voices = [], lang = 'en') => {
  if (!Array.isArray(voices) || voices.length === 0) return [];
  const cfg = LANG_CONFIG[lang] || LANG_CONFIG.en;
  const ordered = [];
  const seen = new Set();

  for (const target of cfg.matchOrder) {
    const exactMatches = [];
    const regionalMatches = [];

    for (const v of voices) {
      const vLang = normalizeLang(v?.lang);
      if (!vLang) continue;
      if (vLang === target) exactMatches.push(v);
      else if (vLang.startsWith(`${target}-`)) regionalMatches.push(v);
    }

    const tier = [...exactMatches, ...regionalMatches];
    // Move standard default voice to front within the same tier
    tier.sort((a, b) => Number(Boolean(b.default)) - Number(Boolean(a.default)));
    for (const v of tier) {
      const key = `${v.name}|${v.lang}|${v.voiceURI || ''}`;
      if (!seen.has(key)) {
        seen.add(key);
        ordered.push(v);
      }
    }
  }

  return ordered;
};

class VoiceAlertEngine {
  constructor() {
    this.audioCtx = null;
    this.currentAudio = null;
    this.currentAudioUrl = null;
    this.currentUtterance = null; // Prevent GC collection mid-speech in Chromium
    this.watchdogTimer = null;
    this.pendingTimer = null;
    this.nudgeTimer = null;
    this.activeSessionId = 0; // Guards against stale onend/onerror killing newer utterances
    this.speechSynth = typeof window !== 'undefined' && 'speechSynthesis' in window
      ? window.speechSynthesis
      : null;
    this.voices = [];
    this.voicesChangedCount = 0;
    this.lastVoicesRefreshAt = null;
    this.browserInfo = detectBrowserInfo();
    this.language = 'en';
    this.enabled = true;
    this.isSpeaking = false;
    this.lastError = '';
    this.lastPlayedInfo = null;
    this.lastSpokenKey = '';
    this.lastSpokenAt = 0;
    this.serverTtsConfigured = false;
    this.serverTtsProvider = 'none';
    this.listeners = new Set();

    if (typeof window !== 'undefined') {
      this.initVoices();
      this.checkServerTtsStatus();
      window.addEventListener('beforeunload', () => this.stop());
    }
  }

  refreshVoices() {
    if (!this.speechSynth) return [];
    const list = this.speechSynth.getVoices() || [];
    this.voices = list;
    this.lastVoicesRefreshAt = Date.now();
    return this.voices;
  }

  initVoices() {
    if (!this.speechSynth) return;
    this.voicesChangedHandler = () => {
      const list = this.speechSynth.getVoices() || [];
      this.voices = list;
      this.voicesChangedCount += 1;
      this.lastVoicesRefreshAt = Date.now();
      this.notifyState();
    };
    const initial = this.speechSynth.getVoices() || [];
    this.voices = initial;
    this.lastVoicesRefreshAt = Date.now();
    if (this.speechSynth.addEventListener) {
      this.speechSynth.addEventListener('voiceschanged', this.voicesChangedHandler);
    } else if (this.speechSynth.onvoiceschanged !== undefined) {
      this.speechSynth.onvoiceschanged = this.voicesChangedHandler;
    }
    // Some Chromium builds populate voices shortly after load without firing voiceschanged
    setTimeout(() => {
      const latest = this.refreshVoices();
      if (latest.length > 0) this.notifyState();
    }, 250);
    setTimeout(() => {
      const latest = this.refreshVoices();
      if (latest.length > 0) this.notifyState();
    }, 1000);
  }

  waitForVoices(timeoutMs = 1500) {
    if (!this.speechSynth) return Promise.resolve([]);
    const immediate = this.refreshVoices();
    if (immediate.length > 0) return Promise.resolve(immediate);

    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        this.refreshVoices();
        this.notifyState();
        resolve(this.voices);
      };
      const timer = setTimeout(finish, timeoutMs);
      const handler = () => {
        clearTimeout(timer);
        if (this.speechSynth.removeEventListener) {
          this.speechSynth.removeEventListener('voiceschanged', handler);
        }
        finish();
      };
      if (this.speechSynth.addEventListener) {
        this.speechSynth.addEventListener('voiceschanged', handler);
      } else {
        this.speechSynth.onvoiceschanged = handler;
      }
    });
  }

  async checkServerTtsStatus() {
    try {
      const res = await fetch('/api/tts/status');
      if (res.ok) {
        const data = await res.json();
        this.serverTtsConfigured = Boolean(data.server_tts_configured);
        this.serverTtsProvider = data.provider || 'none';
        this.notifyState();
      }
    } catch {
      // Ignore while unauthenticated
    }
  }

  getBestVoice(lang = this.language) {
    return selectBestVoice(this.refreshVoices(), lang);
  }

  getAvailableLanguages() {
    const voiceCount = this.refreshVoices().length;
    return VOICE_LANGUAGES.map(l => {
      const voice = this.getBestVoice(l.id);
      const unavailableMessage = !voice && !this.serverTtsConfigured
        ? buildUnavailableMessage(l.id, voiceCount)
        : null;
      return {
        ...l,
        hasSystemVoice: Boolean(voice),
        voiceName: voice ? `${voice.name} (${voice.lang})` : null,
        voiceLang: voice ? voice.lang : null,
        voiceLocal: voice ? Boolean(voice.localService) : null,
        hasServerFallback: this.serverTtsConfigured,
        ready: Boolean(voice) || this.serverTtsConfigured,
        unavailableMessage
      };
    });
  }

  getDetectedVoicesList() {
    return this.refreshVoices().map(v => ({
      name: v.name,
      lang: v.lang,
      localService: Boolean(v.localService),
      default: Boolean(v.default)
    }));
  }

  setConfig({ language, enabled }) {
    if (language && ['en', 'te', 'hi'].includes(language)) {
      this.language = language;
    }
    if (typeof enabled === 'boolean') {
      this.enabled = enabled;
      if (!enabled) this.stop();
    }
    this.notifyState();
  }

  subscribe(callback) {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  notifyState() {
    this.listeners.forEach(cb => cb({
      isSpeaking: this.isSpeaking,
      enabled: this.enabled,
      language: this.language,
      lastError: this.lastError,
      lastPlayedInfo: this.lastPlayedInfo,
      availableLanguages: this.getAvailableLanguages(),
      detectedVoices: this.getDetectedVoicesList(),
      speechSupported: Boolean(this.speechSynth),
      serverTtsConfigured: this.serverTtsConfigured,
      serverTtsProvider: this.serverTtsProvider,
      browserInfo: this.browserInfo,
      voicesChangedCount: this.voicesChangedCount,
      lastVoicesRefreshAt: this.lastVoicesRefreshAt
    }));
  }

  clearTimers() {
    if (this.watchdogTimer) {
      clearTimeout(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    if (this.pendingTimer) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }
    if (this.nudgeTimer) {
      clearTimeout(this.nudgeTimer);
      this.nudgeTimer = null;
    }
  }

  // Non-blocking subtle chime (never delays or blocks speechSynthesis.speak()!)
  playChimeNonBlocking() {
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      if (!this.audioCtx) {
        this.audioCtx = new AudioContext();
      }
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
      const ctx = this.audioCtx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, now);
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.14);
    } catch {
      // Never block speech if AudioContext fails
    }
  }

  stopAudioOnly() {
    if (this.currentAudio) {
      try {
        this.currentAudio.pause();
        this.currentAudio.src = '';
      } catch { /* ignore */ }
      this.currentAudio = null;
    }
    if (this.currentAudioUrl) {
      try { URL.revokeObjectURL(this.currentAudioUrl); } catch { /* ignore */ }
      this.currentAudioUrl = null;
    }
  }

  stop() {
    this.activeSessionId += 1;
    this.clearTimers();
    this.stopAudioOnly();
    this.currentUtterance = null;
    if (this.speechSynth && (this.speechSynth.speaking || this.speechSynth.pending)) {
      try { this.speechSynth.cancel(); } catch { /* ignore */ }
    }
    this.isSpeaking = false;
    this.notifyState();
  }

  async speakViaServer(text, language) {
    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lang: language, text })
      });

      if (!res.ok) {
        let errMsg = `Server TTS failed (HTTP ${res.status}).`;
        try {
          const j = await res.json();
          if (j.error) errMsg = j.error;
        } catch { /* ignore */ }
        return { ok: false, error: errMsg };
      }

      const blob = await res.blob();
      if (blob.size < 100) {
        return { ok: false, error: 'Server TTS returned empty audio.' };
      }

      const url = URL.createObjectURL(blob);
      this.currentAudioUrl = url;
      const audio = new Audio(url);
      this.currentAudio = audio;

      return await new Promise((resolve) => {
        audio.onplay = () => {
          this.isSpeaking = true;
          this.lastError = '';
          this.lastPlayedInfo = { engine: 'server_tts', provider: this.serverTtsProvider, language, at: Date.now() };
          this.notifyState();
        };
        audio.onended = () => {
          this.stopAudioOnly();
          this.isSpeaking = false;
          this.notifyState();
          resolve({ ok: true, engine: 'server_tts', provider: this.serverTtsProvider, language });
        };
        audio.onerror = () => {
          this.stopAudioOnly();
          this.isSpeaking = false;
          this.notifyState();
          resolve({ ok: false, error: 'Browser failed to play synthesized MP3 audio.' });
        };
        audio.play().catch((err) => {
          this.stopAudioOnly();
          this.isSpeaking = false;
          this.notifyState();
          const isAutoplay = err?.name === 'NotAllowedError';
          resolve({
            ok: false,
            error: isAutoplay
              ? 'Browser blocked automatic audio playback. Click "Test Voice" or interact with the page first.'
              : `Audio playback error: ${err?.message || 'Unknown error'}`
          });
        });
      });
    } catch (err) {
      return { ok: false, error: `Server TTS network error: ${err?.message || 'Unknown error'}` };
    }
  }

  // Dispatch SpeechSynthesisUtterance with session isolation so a canceled previous
  // utterance can NEVER clear the timers or GC-guard of a newer utterance (fixes Edge/Chrome
  // silent drop when switching English -> Hindi -> Telugu).
  runBrowserSpeech(text, language, candidateVoices, withChime, sessionId) {
    const cfg = LANG_CONFIG[language] || LANG_CONFIG.en;
    const candidates = Array.isArray(candidateVoices) ? candidateVoices.filter(Boolean) : [candidateVoices].filter(Boolean);
    if (candidates.length === 0) {
      const msg = buildUnavailableMessage(language, this.refreshVoices().length);
      if (sessionId === this.activeSessionId) {
        this.lastError = msg;
        this.notifyState();
      }
      return Promise.resolve({ ok: false, error: msg, code: 'VOICE_UNAVAILABLE' });
    }

    const isCurrent = () => sessionId === this.activeSessionId;

    const tryCandidate = (index) => new Promise((resolve) => {
      if (!isCurrent()) {
        return resolve({ ok: false, skipped: true });
      }

      const matchedVoice = candidates[index];
      const hasNextSameLang = index + 1 < candidates.length;
      const attemptStartedAt = Date.now();
      let settled = false;
      let started = false;

      const finish = (result) => {
        if (settled) return;
        settled = true;
        // CRITICAL: Only clean up global timers/utterance if this is still the active session!
        if (isCurrent()) {
          this.clearTimers();
          this.currentUtterance = null;
          this.isSpeaking = false;
          this.notifyState();
        }
        resolve(result);
      };

      const startSpeak = () => {
        if (!isCurrent() || settled) {
          return resolve({ ok: false, skipped: true });
        }
        if (withChime && index === 0) this.playChimeNonBlocking();

        const utterance = new SpeechSynthesisUtterance(text);
        utterance.voice = matchedVoice;
        utterance.lang = matchedVoice.lang || cfg.code;
        utterance.volume = 1.0;
        utterance.rate = language === 'en' ? 0.96 : 0.9;
        utterance.pitch = 1.0;

        // Strong reference prevents Chromium garbage-collection bug
        this.currentUtterance = utterance;

        utterance.onstart = () => {
          if (!isCurrent() || settled) return;
          started = true;
          if (this.watchdogTimer) {
            clearTimeout(this.watchdogTimer);
            this.watchdogTimer = null;
          }
          this.isSpeaking = true;
          this.lastError = '';
          this.lastPlayedInfo = {
            engine: 'browser',
            voice: `${matchedVoice.name} (${matchedVoice.lang})`,
            voiceName: matchedVoice.name,
            voiceLang: matchedVoice.lang,
            localService: Boolean(matchedVoice.localService),
            language,
            status: 'speaking',
            startDelayMs: Date.now() - attemptStartedAt,
            at: Date.now()
          };
          this.notifyState();
        };

        utterance.onend = () => {
          if (!isCurrent()) return finish({ ok: false, skipped: true });
          const elapsedMs = Date.now() - attemptStartedAt;
          this.lastPlayedInfo = {
            engine: 'browser',
            voice: `${matchedVoice.name} (${matchedVoice.lang})`,
            voiceName: matchedVoice.name,
            voiceLang: matchedVoice.lang,
            localService: Boolean(matchedVoice.localService),
            language,
            status: 'ended',
            elapsedMs,
            at: Date.now()
          };
          finish({
            ok: true,
            engine: 'browser',
            voice: `${matchedVoice.name} (${matchedVoice.lang})`,
            language,
            elapsedMs
          });
        };

        utterance.onerror = async (e) => {
          if (!isCurrent()) return finish({ ok: false, skipped: true });
          console.error(`SpeechSynthesis error (${language}, voice=${matchedVoice.name}):`, e);
          if (e.error === 'canceled' || e.error === 'interrupted') {
            return finish({ ok: false, skipped: true });
          }
          // Try another voice of the EXACT same language before reporting failure (never cross languages!)
          if (hasNextSameLang && e.error !== 'not-allowed') {
            if (this.watchdogTimer) {
              clearTimeout(this.watchdogTimer);
              this.watchdogTimer = null;
            }
            settled = true;
            const retryResult = await tryCandidate(index + 1);
            return resolve(retryResult);
          }
          if (this.serverTtsConfigured) {
            this.clearTimers();
            const fallback = await this.speakViaServer(text, language);
            if (!fallback.ok && isCurrent()) this.lastError = fallback.error;
            return finish(fallback);
          }
          const msg = e.error === 'not-allowed'
            ? 'Browser blocked speech playback. Click anywhere on the page or press a "Test" button to allow audio.'
            : `${cfg.label} voice "${matchedVoice.name}" (${matchedVoice.lang}) failed (${e.error || 'synthesis-failed'}). Check your internet connection for online voices and browser sound permissions.`;
          if (isCurrent()) {
            this.lastError = msg;
            this.lastPlayedInfo = {
              engine: 'browser',
              voice: `${matchedVoice.name} (${matchedVoice.lang})`,
              language,
              status: 'error',
              error: e.error || 'synthesis-failed',
              at: Date.now()
            };
          }
          finish({ ok: false, error: msg, code: e.error || 'SYNTHESIS_FAILED' });
        };

        // Longer watchdog for online/remote voices (e.g. Edge Online Natural voices buffering on first call)
        const watchdogMs = matchedVoice.localService ? 4500 : 8000;
        this.watchdogTimer = setTimeout(async () => {
          if (!started && !settled && isCurrent()) {
            try { this.speechSynth.cancel(); } catch { /* ignore */ }
            if (hasNextSameLang) {
              settled = true;
              const retryResult = await tryCandidate(index + 1);
              return resolve(retryResult);
            }
            if (this.serverTtsConfigured) {
              const fallback = await this.speakViaServer(text, language);
              if (!fallback.ok && isCurrent()) this.lastError = fallback.error;
              return finish(fallback);
            }
            const errText = `${cfg.label} browser voice "${matchedVoice.name}" (${matchedVoice.lang}) did not start speaking within ${watchdogMs / 1000}s. ${matchedVoice.localService ? 'Check that browser and system volume are unmuted.' : 'Online voices require an active internet connection and unmuted browser audio.'}`;
            this.lastError = errText;
            this.lastPlayedInfo = {
              engine: 'browser',
              voice: `${matchedVoice.name} (${matchedVoice.lang})`,
              language,
              status: 'timeout',
              error: 'VOICE_STALLED',
              at: Date.now()
            };
            finish({ ok: false, error: errText, code: 'VOICE_STALLED' });
          }
        }, watchdogMs);

        try {
          if (this.speechSynth.paused) {
            this.speechSynth.resume();
          }
          this.speechSynth.speak(utterance);
          // Nudge remote Chromium voices that occasionally enter paused state immediately after speak()
          this.nudgeTimer = setTimeout(() => {
            if (isCurrent() && this.speechSynth && this.speechSynth.paused) {
              try { this.speechSynth.resume(); } catch { /* ignore */ }
            }
          }, 120);
        } catch (err) {
          this.lastError = `${cfg.label} speech error: ${err?.message || 'Unknown error'}`;
          finish({ ok: false, error: this.lastError });
        }
      };

      // Only cancel if something is actively speaking/pending, with a short delay so Chromium
      // does NOT cancel the newly queued utterance right after cancel().
      const busy = this.speechSynth.speaking || this.speechSynth.pending;
      if (busy) {
        try { this.speechSynth.cancel(); } catch { /* ignore */ }
        this.pendingTimer = setTimeout(startSpeak, 80);
      } else {
        startSpeak();
      }
    });

    return tryCandidate(0);
  }

  speak(text, { withChime = true, language = this.language, force = false } = {}) {
    if (!text) return Promise.resolve({ ok: false, error: 'Empty alert text.' });
    if (!this.enabled && !force) return Promise.resolve({ ok: false, skipped: true });

    // Prevent duplicate rapid playback within 2.5s (unless forced by Test button)
    const dedupKey = `${language}:${text}`;
    const now = Date.now();
    if (!force && dedupKey === this.lastSpokenKey && (now - this.lastSpokenAt) < 2500) {
      return Promise.resolve({ ok: false, skipped: true });
    }
    this.lastSpokenKey = dedupKey;
    this.lastSpokenAt = now;

    // Advance session ID BEFORE canceling/clearing timers so old utterance callbacks become no-ops
    const sessionId = ++this.activeSessionId;
    this.clearTimers();
    this.stopAudioOnly();

    if (this.lastError) {
      this.lastError = '';
      this.notifyState();
    }

    // FAST SYNCHRONOUS PATH: Voices already loaded — call speechSynth.speak() inside click gesture!
    if (this.speechSynth && this.refreshVoices().length > 0) {
      const candidates = getCandidateVoices(this.voices, language);
      if (candidates.length > 0) {
        return this.runBrowserSpeech(text, language, candidates, withChime, sessionId);
      }
      // Browser has voices loaded, but NONE match the requested language (never fall back to English!)
      if (this.serverTtsConfigured) {
        return this.speakViaServer(text, language).then(res => {
          if (!res.ok && sessionId === this.activeSessionId) {
            this.lastError = res.error;
            this.notifyState();
          }
          return res;
        });
      }
      const missingMsg = buildUnavailableMessage(language, this.voices.length);
      this.lastError = missingMsg;
      this.notifyState();
      return Promise.resolve({ ok: false, error: missingMsg, code: 'VOICE_UNAVAILABLE' });
    }

    // ASYNC PATH: Voices not yet populated on first load — wait briefly for voiceschanged
    if (this.speechSynth) {
      return this.waitForVoices(2000).then((loaded) => {
        if (sessionId !== this.activeSessionId) return { ok: false, skipped: true };
        const candidates = getCandidateVoices(loaded, language);
        if (candidates.length > 0) {
          return this.runBrowserSpeech(text, language, candidates, withChime, sessionId);
        }
        if (this.serverTtsConfigured) {
          return this.speakViaServer(text, language).then(res => {
            if (!res.ok && sessionId === this.activeSessionId) {
              this.lastError = res.error;
              this.notifyState();
            }
            return res;
          });
        }
        const msg = buildUnavailableMessage(language, loaded.length);
        this.lastError = msg;
        this.notifyState();
        return { ok: false, error: msg, code: 'VOICE_UNAVAILABLE' };
      });
    }

    // Browser does not support SpeechSynthesis at all
    if (this.serverTtsConfigured) {
      return this.speakViaServer(text, language);
    }
    const unsupportedMsg = 'This browser does not support Web Speech API (SpeechSynthesis), and no server TTS provider is configured.';
    this.lastError = unsupportedMsg;
    this.notifyState();
    return Promise.resolve({ ok: false, error: unsupportedMsg, code: 'SPEECH_UNSUPPORTED' });
  }

  testVoice(branchName = '', language = this.language) {
    const label = branchName ? ` (${branchName})` : '';
    const msgs = {
      en: `Voice alert test successful${label}. English voice notifications are active.`,
      te: `వాయిస్ అలర్ట్ పరీక్ష విజయవంతమైంది${label}. తెలుగు వాయిస్ నోటిఫికేషన్‌లు సిద్ధంగా ఉన్నాయి.`,
      hi: `वॉइस अलर्ट परीक्षण सफल रहा${label}। हिन्दी वॉइस सूचनाएं सक्रिय हैं।`
    };
    return this.speak(msgs[language] || msgs.en, { withChime: true, language, force: true });
  }

  speakProductAlert(product, branchName = '', language = this.language) {
    const qty = product.quantity_in_stock;
    const unit = product.unit || 'units';
    const name = product.name || product.product_name;
    const branch = branchName || product.branch_name || '';
    const msgs = {
      en: `${name} stock is running low${branch ? ` at ${branch}` : ''}. Only ${qty} ${unit} remaining. Please reorder.`,
      te: `${name} స్టాక్ తక్కువగా ఉంది${branch ? ` (${branch})` : ''}. కేవలం ${qty} ${unit} మాత్రమే మిగిలి ఉన్నాయి. దయచేసి మళ్లీ ఆర్డర్ చేయండి.`,
      hi: `${name} का स्टॉक कम हो रहा है${branch ? ` (${branch})` : ''}। केवल ${qty} ${unit} बचे हैं। कृपया दोबारा ऑर्डर करें।`
    };
    return this.speak(msgs[language] || msgs.en, { withChime: true, language });
  }

  speakNotification(notification, branchName = '', language = this.language) {
    return this.speakProductAlert({
      name: notification.product_name,
      quantity_in_stock: notification.quantity_in_stock,
      unit: notification.unit || 'units',
      branch_name: notification.branch_name || branchName
    }, notification.branch_name || branchName, language);
  }

  speakSaleAlert({ productName, quantity, unit = 'units', totalAmount }, language = this.language) {
    const amt = totalAmount !== undefined ? Math.round(totalAmount) : null;
    const msgs = {
      en: `A new sale has been completed. ${quantity} ${unit} of ${productName}${amt !== null ? ` for ${amt} rupees` : ''}.`,
      te: `కొత్త అమ్మకం పూర్తయింది. ${productName} ${quantity} ${unit}${amt !== null ? `, మొత్తం ${amt} రూపాయలు` : ''}.`,
      hi: `नई बिक्री पूरी हो गई है। ${productName} की ${quantity} ${unit}${amt !== null ? `, कुल ${amt} रुपये` : ''}।`
    };
    return this.speak(msgs[language] || msgs.en, { withChime: false, language });
  }

  speakOrderReminder({ productName, merchantName, quantity, unit = 'units' }, language = this.language) {
    const msgs = {
      en: `Order reminder: Please approve reorder of ${quantity} ${unit} of ${productName}${merchantName ? ` from ${merchantName}` : ''}.`,
      te: `ఆర్డర్ రిమైండర్: ${productName} ${quantity} ${unit}${merchantName ? ` ${merchantName} నుండి` : ''} ఆర్డర్‌ను దయచేసి ఆమోదించండి.`,
      hi: `ऑर्डर अनुस्मारक: कृपया ${productName} की ${quantity} ${unit}${merchantName ? ` ${merchantName} से` : ''} ऑर्डर की अनुमति दें।`
    };
    return this.speak(msgs[language] || msgs.en, { withChime: true, language });
  }

  speakAllAlerts(alerts, branchName = '', isAllBranches = false, language = this.language) {
    if (!alerts || alerts.length === 0) {
      const okMsgs = {
        en: `All stock levels are healthy${branchName ? ` at ${branchName}` : ''}. No low stock alerts.`,
        te: `అన్ని వస్తువుల స్టాక్ సరిగ్గా ఉంది${branchName ? ` (${branchName})` : ''}. తక్కువ స్టాక్ హెచ్చరికలు లేవు.`,
        hi: `सभी वस्तुओं का स्टॉक पर्याप्त है${branchName ? ` (${branchName})` : ''}। कोई कम स्टॉक चेतावनी नहीं है।`
      };
      return this.speak(okMsgs[language] || okMsgs.en, { withChime: true, language });
    }

    const count = alerts.length;
    const top = alerts.slice(0, 4);
    const itemsText = top.map(i => {
      const n = i.product_name || i.name;
      const q = i.quantity_in_stock;
      const u = i.unit || 'units';
      return language === 'en' ? `${n} has ${q} ${u} left` : `${n} ${q} ${u}`;
    }).join(', ');

    const scopeLabel = isAllBranches ? '' : (branchName || '');
    const msgs = {
      en: `Attention. ${count} items are low on stock${scopeLabel ? ` at ${scopeLabel}` : ' across your branches'}. ${itemsText}${count > 4 ? `, and ${count - 4} more.` : '.'} Please reorder.`,
      te: `గమనిక. ${scopeLabel ? `${scopeLabel} లో ` : 'మీ అన్ని బ్రాంచీలలో '}${count} వస్తువులు తక్కువ స్టాక్‌లో ఉన్నాయి. ${itemsText}${count > 4 ? `, మరియు మరో ${count - 4} వస్తువులు.` : '.'} దయచేసి మళ్లీ ఆర్డర్ చేయండి.`,
      hi: `ध्यान दें। ${scopeLabel ? `${scopeLabel} में ` : 'आपकी सभी शाखाओं में '}${count} वस्तुएं कम स्टॉक में हैं। ${itemsText}${count > 4 ? `, और ${count - 4} अन्य वस्तुएं।` : '।'} कृपया दोबारा ऑर्डर करें।`
    };
    return this.speak(msgs[language] || msgs.en, { withChime: true, language });
  }
}

export const voiceAlertEngine = new VoiceAlertEngine();
