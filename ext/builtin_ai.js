// Modular Chrome (Gemini Nano) + Microsoft Edge (Edge 148+/158+) Built-in AI & Multi-Engine Benchmark Hub.
// Zero-MB ZIP overhead: dynamically probes native Translator, LanguageModel (Prompt API), and LanguageDetector,
// reuses warm Translator sessions, enforces symbolic-first JSON grounding (omitting maxLength), and benchmarks all engines.
(() => {
  'use strict';

  const TWELVE_LANGS = ['en', 'zh-Hans', 'zh-Hant', 'yue', 'ja', 'ko', 'es', 'fr', 'de', 'pt', 'it', 'ru', 'tl'];
  const LANG_LABELS = {
    en: 'English',
    'zh-Hans': 'Mandarin (Simplified)',
    'zh-Hant': 'Mandarin (Traditional)',
    yue: 'Cantonese (粵語)',
    ja: 'Japanese',
    ko: 'Korean',
    es: 'Spanish',
    fr: 'French',
    de: 'German',
    pt: 'Portuguese',
    it: 'Italian',
    ru: 'Russian',
    tl: 'Tagalog',
  };

  // Compact script-integrity guard: prevents Chrome Simplified zh-Hans from masquerading as Traditional zh-Hant.
  const SIMP_ONLY_RE = /[这为个们来说时会里着还进过动对开与关现发经长门问间见车电风飞马鸟鱼龙国学体点万广边达书买卖让认话语请读课谁变]/g;
  const TRAD_ONLY_RE = /[這為個們來說時會裡著還進過動對開與關現發經長門問間見車電風飛馬鳥魚龍國學體點萬廣邊達書買賣讓認話語請讀課誰變]/g;

  const translatorSessionCache = new Map();
  const MAX_TRANSLATOR_SESSIONS = 12;

  const nowMs = () => (typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now());

  const withTimeout = (promise, ms) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    Promise.resolve(promise).then(
      (val) => { clearTimeout(timer); resolve(val); },
      (err) => { clearTimeout(timer); reject(err); }
    );
  });

  function detectBrowserFamily(g = globalThis) {
    const ua = String(g?.navigator?.userAgent || '');
    if (/\bEdg\//.test(ua)) {
      return { id: 'edge', label: 'Microsoft Edge Built-in AI (Edge Translator + Aion / Phi-4-mini)' };
    }
    if (/\bChrome\//.test(ua) || /\bChromium\//.test(ua)) {
      return { id: 'chrome', label: 'Chrome Built-in AI (Gemini Nano)' };
    }
    return { id: 'chromium', label: 'Chromium Built-in AI' };
  }

  function getTranslatorApi(g = globalThis) {
    return (g && (g.Translator || g.ai?.translator || g.translation)) || null;
  }

  function getPromptApi(g = globalThis) {
    return (g && (g.LanguageModel || g.ai?.languageModel)) || null;
  }

  function getDetectorApi(g = globalThis) {
    return (g && (g.LanguageDetector || g.ai?.languageDetector)) || null;
  }

  function normalizeTranslatorCode(lang) {
    const raw = String(lang || '').trim();
    if (!raw || raw.toLowerCase() === 'auto') return '';
    const low = raw.toLowerCase();
    if (low === 'zh-tw' || low === 'zh-hk' || low === 'zh-hant' || low === 'hant' || low === 'cht') return 'zh-Hant';
    if (low === 'zh-cn' || low === 'zh-sg' || low === 'zh-hans' || low === 'hans' || low === 'chs' || low === 'zh') return 'zh-Hans';
    if (low === 'yue' || low === 'zh-yue' || low === 'cantonese') return 'yue';
    if (low === 'fil' || low === 'tgl' || low === 'tl') return 'tl';
    if (low === 'iw') return 'he';
    if (low === 'jw') return 'jv';
    return low.split(/[-_]/)[0];
  }

  function isAvailableState(status) {
    return status === 'available' || status === 'readily';
  }

  async function probeTranslator(sl, tl, g = globalThis) {
    const browser = detectBrowserFamily(g);
    const api = getTranslatorApi(g);
    const src = normalizeTranslatorCode(sl) || 'en';
    const dst = normalizeTranslatorCode(tl) || 'en';
    if (!api || typeof api.create !== 'function') {
      return { available: false, status: 'unsupported', src, dst, browser };
    }
    if (!src || !dst || src === dst) {
      return { available: false, status: 'same-language', src, dst, browser };
    }
    if (typeof api.availability !== 'function') {
      return { available: true, status: 'available', src, dst, browser };
    }
    try {
      const status = await withTimeout(api.availability({ sourceLanguage: src, targetLanguage: dst }), 2500);
      const normStatus = String(status || 'unavailable');
      return { available: isAvailableState(normStatus), status: normStatus, src, dst, browser };
    } catch (_) {
      return { available: false, status: 'unavailable', src, dst, browser };
    }
  }

  function getCachedSession(cacheKey) {
    if (!translatorSessionCache.has(cacheKey)) return null;
    const val = translatorSessionCache.get(cacheKey);
    translatorSessionCache.delete(cacheKey);
    translatorSessionCache.set(cacheKey, val);
    return val;
  }

  function setCachedSession(cacheKey, promiseVal) {
    if (translatorSessionCache.has(cacheKey)) translatorSessionCache.delete(cacheKey);
    else if (translatorSessionCache.size >= MAX_TRANSLATOR_SESSIONS) {
      const oldest = translatorSessionCache.keys().next().value;
      if (oldest !== undefined) translatorSessionCache.delete(oldest);
    }
    translatorSessionCache.set(cacheKey, promiseVal);
  }

  async function translateBuiltin(text, sl, tl, opts = {}) {
    const t0 = nowMs();
    const g = opts.globalScope || globalThis;
    const raw = String(text || '').trim();
    if (!raw) return { ok: false, text: '', latencyMs: 0, cachedSession: false, status: 'empty', provider: '' };

    const api = getTranslatorApi(g);
    const browser = detectBrowserFamily(g);
    const src = normalizeTranslatorCode(sl);
    const dst = normalizeTranslatorCode(tl || 'en');
    if (!api || typeof api.create !== 'function' || !src || !dst || src === dst) {
      return { ok: false, text: '', latencyMs: Math.round(nowMs() - t0), cachedSession: false, status: 'unsupported', provider: browser.id };
    }

    const probe = await probeTranslator(src, dst, g);
    if (probe.status === 'unavailable' || (!opts.allowDownload && !probe.available)) {
      return { ok: false, text: '', latencyMs: Math.round(nowMs() - t0), cachedSession: false, status: probe.status, provider: browser.id };
    }

    const timeoutMs = Number(opts.timeoutMs || 4500);
    const cacheKey = `${browser.id}:${src}->${dst}`;
    let cachedSession = Boolean(getCachedSession(cacheKey));
    let instPromise = getCachedSession(cacheKey);
    if (!instPromise) {
      instPromise = withTimeout(api.create({ sourceLanguage: src, targetLanguage: dst }), timeoutMs)
        .catch((err) => {
          translatorSessionCache.delete(cacheKey);
          throw err;
        });
      setCachedSession(cacheKey, instPromise);
    }

    try {
      const inst = await instPromise;
      if (!inst || typeof inst.translate !== 'function') {
        translatorSessionCache.delete(cacheKey);
        return { ok: false, text: '', latencyMs: Math.round(nowMs() - t0), cachedSession, status: 'invalid-instance', provider: browser.id };
      }
      const outRaw = await withTimeout(inst.translate(raw), timeoutMs);
      const out = String(outRaw || '').trim();
      if (!out) {
        return { ok: false, text: '', latencyMs: Math.round(nowMs() - t0), cachedSession, status: 'empty-output', provider: browser.id };
      }
      if (dst === 'zh-Hant') {
        const simpHits = (out.match(SIMP_ONLY_RE) || []).length;
        const tradHits = (out.match(TRAD_ONLY_RE) || []).length;
        if (simpHits > tradHits && simpHits >= 2) {
          return { ok: false, text: '', latencyMs: Math.round(nowMs() - t0), cachedSession, status: 'script-mismatch', provider: browser.id };
        }
      }
      const label = browser.id === 'edge' ? 'Edge Built-in Translator' : 'Chrome Built-in Translator';
      return {
        ok: true,
        text: out,
        latencyMs: Math.max(0, Math.round(nowMs() - t0)),
        cachedSession,
        status: probe.status,
        provider: label,
      };
    } catch (err) {
      if (err && err.message === 'timeout') translatorSessionCache.delete(cacheKey);
      return {
        ok: false,
        text: '',
        latencyMs: Math.max(0, Math.round(nowMs() - t0)),
        cachedSession,
        status: err?.message === 'timeout' ? 'timeout' : 'error',
        provider: browser.id,
      };
    }
  }

  async function probeAll12Languages(targetLang = 'en', g = globalThis) {
    const dstNorm = normalizeTranslatorCode(targetLang || 'en') || 'en';
    return Promise.all(TWELVE_LANGS.map(async (lang) => {
      const dst = lang === dstNorm ? (dstNorm === 'en' ? 'zh-Hans' : 'en') : dstNorm;
      const res = await probeTranslator(lang, dst, g);
      return {
        lang,
        label: LANG_LABELS[lang] || lang,
        src: res.src,
        dst: res.dst,
        status: res.status,
        available: res.available,
      };
    }));
  }

  async function probePromptApi(g = globalThis) {
    const browser = detectBrowserFamily(g);
    const api = getPromptApi(g);
    if (!api || typeof api.create !== 'function') {
      return { available: false, status: 'unsupported', browser };
    }
    try {
      if (typeof api.availability === 'function') {
        const status = String(await withTimeout(api.availability(), 2500) || 'unavailable');
        return { available: isAvailableState(status), status, browser };
      }
      if (typeof api.capabilities === 'function') {
        const caps = await withTimeout(api.capabilities(), 2500);
        const status = String(caps?.available || 'unavailable');
        return { available: isAvailableState(status), status, browser };
      }
      return { available: true, status: 'available', browser };
    } catch (_) {
      return { available: false, status: 'unavailable', browser };
    }
  }

  // Explicitly omit maxLength from every JSON schema property to dodge Chrome Prompt API's token-corruption bug.
  const GROUNDED_EXPLAIN_SCHEMA = {
    type: 'object',
    properties: {
      summary: { type: 'string' },
      nuance: { type: 'string' },
      example: { type: 'string' },
    },
    required: ['summary'],
    additionalProperties: false,
  };

  function buildGroundedExplainPrompt(payload = {}, mode = 'explain') {
    const targetLang = String(payload.targetLang || payload.target_lang || 'en');
    const modeNote = mode === 'examples'
      ? 'Give one short natural example sentence contrasting or illustrating this verified usage.'
      : mode === 'grammar'
        ? 'Explain only the grammatical structure or construction pattern shown in the verified context.'
        : mode === 'register'
          ? 'Describe the spoken vs. formal register/tone using only the verified facts.'
          : 'Explain how this expression works in the given line using strictly the verified facts below.';
    const facts = [
      payload.word ? `Expression/Word: ${payload.word}` : '',
      payload.lemma ? `Base lemma: ${payload.lemma}` : '',
      payload.reading ? `Reading: ${payload.reading}` : '',
      payload.feDisplay ? `Matched pattern: ${payload.feDisplay}` : '',
      payload.feGloss ? `Verified idiom gloss: ${payload.feGloss}` : '',
      payload.dictGloss ? `Verified dictionary sense: ${payload.dictGloss}` : '',
      payload.line ? `Subtitle/Context line: ${payload.line}` : '',
    ].filter(Boolean);
    return [
      `You are a concise language-learning assistant writing in ${targetLang}.`,
      'GROUNDING RULE: Rely strictly on the verified facts below. Do NOT invent etymology, unverified lemmas, or facts missing from this context.',
      `Task (${mode}): ${modeNote}`,
      facts.join('\n'),
    ].join('\n\n');
  }

  async function createGreedyPromptSession(api, outLang = 'en', timeoutMs = 8000) {
    const cleanLang = normalizeTranslatorCode(outLang) || 'en';
    const richOpts = {
      temperature: 0,
      topK: 1,
      expectedOutputs: [{ type: 'text', languages: [cleanLang] }],
    };
    try {
      return await withTimeout(api.create(richOpts), timeoutMs);
    } catch (_) {
      return withTimeout(api.create({ temperature: 0, topK: 1 }), timeoutMs);
    }
  }

  function formatGroundedJson(raw) {
    const txt = String(raw || '').trim();
    if (!txt) return '';
    if (txt.startsWith('{')) {
      try {
        const obj = JSON.parse(txt);
        const parts = [obj.summary, obj.nuance, obj.example ? `Example: ${obj.example}` : ''].filter(Boolean);
        if (parts.length) return parts.join(' ');
      } catch (_) {}
    }
    return txt;
  }

  async function explainGrounded(payload = {}, mode = 'explain', opts = {}) {
    const t0 = nowMs();
    const g = opts.globalScope || globalThis;
    const api = getPromptApi(g);
    const browser = detectBrowserFamily(g);
    const probe = await probePromptApi(g);
    if (!api || (!opts.allowDownload && !probe.available) || probe.status === 'unavailable' || probe.status === 'unsupported') {
      return { ok: false, contextual: false, error: `Built-in Prompt API ${probe.status}`, provider: browser.id, latencyMs: Math.round(nowMs() - t0) };
    }
    const timeoutMs = Number(opts.timeoutMs || 15000);
    let session = null;
    try {
      session = await createGreedyPromptSession(api, payload.targetLang || payload.target_lang || 'en', timeoutMs);
      const prompt = buildGroundedExplainPrompt(payload, mode);
      let raw;
      try {
        raw = await withTimeout(session.prompt(prompt, { responseConstraint: GROUNDED_EXPLAIN_SCHEMA }), timeoutMs);
      } catch (_) {
        raw = await withTimeout(session.prompt(prompt), timeoutMs);
      }
      const explanation = formatGroundedJson(raw);
      const label = browser.id === 'edge' ? 'Edge Prompt API' : 'Chrome Gemini Nano';
      return {
        ok: Boolean(explanation),
        contextual: true,
        explanation,
        provider: label,
        latencyMs: Math.max(0, Math.round(nowMs() - t0)),
      };
    } catch (err) {
      return {
        ok: false,
        contextual: false,
        error: String(err?.message || 'Built-in Prompt API failed'),
        provider: browser.id,
        latencyMs: Math.max(0, Math.round(nowMs() - t0)),
      };
    } finally {
      try { session?.destroy?.(); } catch (_) {}
    }
  }

  async function translateWithGlossaryBuiltin(text, sl, tl, glossaryHints = [], opts = {}) {
    const t0 = nowMs();
    const g = opts.globalScope || globalThis;
    const api = getPromptApi(g);
    const browser = detectBrowserFamily(g);
    const probe = await probePromptApi(g);
    if (!api || (!opts.allowDownload && !probe.available) || probe.status === 'unavailable' || probe.status === 'unsupported') {
      return { ok: false, text: '', error: `Built-in Prompt API ${probe.status}`, provider: browser.id, latencyMs: Math.round(nowMs() - t0) };
    }
    const hints = Array.isArray(glossaryHints) ? glossaryHints.filter((h) => h && h.src && h.dst) : [];
    const hintBlock = hints.length
      ? `Apply these verified idiom meanings strictly when translating:\n${hints.map((h) => `- ${h.src} => ${h.dst}`).join('\n')}`
      : '';
    const prompt = [
      `Translate the text from ${sl || 'source language'} into natural ${tl || 'English'}. Output ONLY the translation.`,
      hintBlock,
      `Text: ${String(text || '').trim()}`,
    ].filter(Boolean).join('\n\n');
    const timeoutMs = Number(opts.timeoutMs || 15000);
    let session = null;
    try {
      session = await createGreedyPromptSession(api, tl || 'en', timeoutMs);
      const raw = await withTimeout(session.prompt(prompt), timeoutMs);
      const out = String(raw || '').trim();
      const label = browser.id === 'edge' ? 'Edge Prompt API (+Glossary)' : 'Chrome Gemini Nano (+Glossary)';
      return { ok: Boolean(out), text: out, provider: label, latencyMs: Math.max(0, Math.round(nowMs() - t0)) };
    } catch (err) {
      return { ok: false, text: '', error: String(err?.message || 'Prompt MT failed'), provider: browser.id, latencyMs: Math.max(0, Math.round(nowMs() - t0)) };
    } finally {
      try { session?.destroy?.(); } catch (_) {}
    }
  }

  async function runBenchmarkMatrix(opts = {}) {
    const g = opts.globalScope || globalThis;
    const browser = detectBrowserFamily(g);
    const tl = opts.targetLang || 'zh-Hant';
    const sample = opts.sample || 'Good morning, how have you been lately?';
    const idiomSample = opts.idiomSample || "Let's call it a day before it slips through our fingers.";
    const idiomHints = Array.isArray(opts.idiomHints) && opts.idiomHints.length
      ? opts.idiomHints
      : [{ src: 'call it a day', dst: 'stop working for the day / 收工' }];
    const sendBg = typeof opts.sendBg === 'function' ? opts.sendBg : async () => null;
    const emit = typeof opts.onRow === 'function' ? opts.onRow : () => {};
    const rows = [];
    const pushRow = (row) => {
      rows.push(row);
      emit(row);
    };

    // 1. CPU Idiom Gate / Matcher (0 MB network, pure JS)
    {
      const t0 = nowMs();
      let detail = 'Ready';
      if (g.SS_IDIOMS && typeof g.SS_IDIOMS.analyzeVideo === 'function') {
        g.SS_IDIOMS.analyzeVideo([{ s: 0, d: 2, t: idiomSample }], new Set(['call it a day']), 'en');
        detail = 'Idiom analyzer warm';
      } else {
        detail = '0-copy lexical scan ready';
      }
      pushRow({
        id: 'cpu_idiom',
        name: 'Local CPU Idiom Gate & Matcher',
        ok: true,
        latencyMs: Math.max(0, Math.round((nowMs() - t0) * 100) / 100),
        detail,
      });
    }

    // 2. Free Web MT (Google / Microsoft with our speed fast-lane)
    {
      const t0 = nowMs();
      const res = await sendBg({ op: 'webTranslate', texts: [sample], sl: 'en', tl, fresh: true, priority: 'high' }).catch(() => null);
      const ms = Math.round(nowMs() - t0);
      const tr = res?.ok && res?.translations?.[0] ? res.translations[0] : '';
      pushRow({
        id: 'web_mt',
        name: 'Free Web MT (Fast-Lane Race)',
        ok: Boolean(tr),
        latencyMs: ms,
        detail: tr ? `${res.provider || 'Web MT'} · ${ms} ms · "${tr.slice(0, 28)}"` : (res?.error || 'Unavailable'),
      });
    }

    // 3. Built-in Translator API (Cold create + Warm session reuse)
    {
      const probe = await probeTranslator('en', tl, g);
      if (probe.status === 'unsupported') {
        pushRow({ id: 'builtin_translator', name: `${browser.id === 'edge' ? 'Edge' : 'Chrome'} Built-in Translator API`, ok: false, latencyMs: 0, detail: 'API not exposed in this browser' });
      } else {
        const cold = await translateBuiltin(sample, 'en', tl, { globalScope: g, allowDownload: Boolean(opts.allowDownload), timeoutMs: 12000 });
        if (!cold.ok) {
          pushRow({ id: 'builtin_translator', name: `${browser.id === 'edge' ? 'Edge' : 'Chrome'} Built-in Translator API`, ok: false, latencyMs: cold.latencyMs, detail: `Status: ${cold.status}` });
        } else {
          const warm = await translateBuiltin('See you tomorrow morning!', 'en', tl, { globalScope: g, timeoutMs: 4500 });
          pushRow({
            id: 'builtin_translator',
            name: `${cold.provider} (Cold / Warm)`,
            ok: true,
            latencyMs: warm.ok ? warm.latencyMs : cold.latencyMs,
            detail: `Cold ${cold.latencyMs} ms · Warm ${warm.ok ? warm.latencyMs : cold.latencyMs} ms · "${cold.text.slice(0, 24)}"`,
          });
        }
      }
    }

    // 4. Chrome Gemini Nano / Edge Prompt API — Symbolic-First Grounded Explain
    {
      const promptName = browser.id === 'edge' ? 'Edge Prompt API (Grounded Tutor)' : 'Chrome Gemini Nano (Grounded Tutor)';
      const ex = await explainGrounded({
        word: 'call it a day',
        lemma: 'call it a day',
        line: idiomSample,
        feDisplay: 'call it a day',
        feGloss: 'stop working on something for the rest of the day',
        targetLang: tl,
      }, 'explain', { globalScope: g, allowDownload: Boolean(opts.allowDownload), timeoutMs: 15000 });
      pushRow({
        id: 'builtin_prompt_explain',
        name: promptName,
        ok: ex.ok,
        latencyMs: ex.latencyMs,
        detail: ex.ok ? `${ex.latencyMs} ms · "${ex.explanation.slice(0, 32)}"` : (ex.error || 'Unavailable'),
      });
    }

    // 5. Chrome Gemini Nano / Edge Prompt API — Glossary-Injected MT
    {
      const promptMtName = browser.id === 'edge' ? 'Edge Prompt API (Glossary MT)' : 'Chrome Gemini Nano (Glossary MT)';
      const pm = await translateWithGlossaryBuiltin(idiomSample, 'en', tl, idiomHints, { globalScope: g, allowDownload: Boolean(opts.allowDownload), timeoutMs: 15000 });
      pushRow({
        id: 'builtin_prompt_mt',
        name: promptMtName,
        ok: pm.ok,
        latencyMs: pm.latencyMs,
        detail: pm.ok ? `${pm.latencyMs} ms · "${pm.text.slice(0, 32)}"` : (pm.error || 'Unavailable'),
      });
    }

    // 6. Companion CPU & 7. Companion GPU
    for (const dev of ['cpu', 'gpu']) {
      const t0 = nowMs();
      const res = await sendBg({
        op: 'companion',
        path: '/translate_text',
        method: 'POST',
        timeoutMs: 12000,
        url: opts.companionUrl || undefined,
        body: { text: sample, target_lang: tl, model: opts.companionModel || 'plamo-2b', device: dev },
      }).catch(() => null);
      const ms = Math.round(nowMs() - t0);
      const tr = res?.ok && res?.translation ? res.translation : '';
      pushRow({
        id: `companion_${dev}`,
        name: `Local Companion ${dev.toUpperCase()} (${opts.companionModel || 'plamo-2b'})`,
        ok: Boolean(tr),
        latencyMs: ms,
        detail: tr ? `${ms} ms · "${tr.slice(0, 28)}"` : 'Companion :8787 offline',
      });
    }

    // 8. Custom OpenAI-Compatible API
    if (opts.customApi && opts.customApi.baseUrl) {
      const t0 = nowMs();
      const res = await sendBg({ op: 'customTranslate', text: sample, tl, customApi: opts.customApi, timeoutMs: 15000 }).catch(() => null);
      const ms = Math.round(nowMs() - t0);
      const tr = res?.ok && res?.translation ? res.translation : '';
      pushRow({
        id: 'custom_api',
        name: 'Custom OpenAI-Compatible API',
        ok: Boolean(tr),
        latencyMs: ms,
        detail: tr ? `${ms} ms · "${tr.slice(0, 28)}"` : (res?.error || 'Failed'),
      });
    } else {
      pushRow({ id: 'custom_api', name: 'Custom OpenAI-Compatible API', ok: false, latencyMs: 0, detail: 'Not configured' });
    }

    return { browser, rows };
  }

  const api = {
    TWELVE_LANGS,
    GROUNDED_EXPLAIN_SCHEMA,
    detectBrowserFamily,
    getTranslatorApi,
    getPromptApi,
    getDetectorApi,
    normalizeTranslatorCode,
    probeTranslator,
    translateBuiltin,
    probeAll12Languages,
    probePromptApi,
    buildGroundedExplainPrompt,
    explainGrounded,
    translateWithGlossaryBuiltin,
    runBenchmarkMatrix,
  };

  globalThis.SS_BUILTIN_AI = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
