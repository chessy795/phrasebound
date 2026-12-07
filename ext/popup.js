const COMPANION_SETUP_URL = 'https://github.com/chessy795/phrasebound-releases/releases/latest/download/PhraseboundSetup.exe';
// Unified Toolbar Action Popup Controller (ext/popup.js) — strictly zero innerHTML
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);

  let curSet = {};

  function syncModeButtons(mode) {
    const isPro = mode === 'pro';
    if ($('btnModeClean')) $('btnModeClean').classList.toggle('active', !isPro);
    if ($('btnModePro')) $('btnModePro').classList.toggle('active', isPro);
  }

  const ALL_SITES = { origins: ['https://*/*', 'http://*/*'] };
  function syncAllSitesButton() {
    const btn = $('btnAllSites');
    if (!btn) return;
    if (!chrome.permissions || typeof chrome.permissions.contains !== 'function') {
      btn.hidden = true;
      return;
    }
    try {
      chrome.permissions.contains(ALL_SITES, (has) => {
        void chrome.runtime.lastError;
        const on = !!has;
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-pressed', String(on));
        btn.textContent = on ? '✓ All websites' : 'All websites';
      });
    } catch (_) {}
  }

  function syncReadingAidButton() {
    const btn = $('btnReaderAid');
    if (!btn) return;
    const on = curSet.webReaderAid !== false && curSet.readingAid !== 'off';
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.textContent = on ? '✓ Reading aids' : 'Reading aids';
  }

  // The popup sets one service for everything except subtitles, which keep their own choice in Options.
  const POPUP_SERVICE_SCENES = ['webpage', 'hover', 'selection', 'input'];
  function syncServiceSelect() {
    const sel = $('serviceSelect');
    if (!sel) return;
    const stored = curSet.sceneServices || {};
    const values = [...new Set(POPUP_SERVICE_SCENES.map((scene) => stored[scene] || 'free_web'))];
    let value = values.length === 1 ? values[0] : 'mixed';
    if (value === 'free_web' && curSet.webMtProvider === 'microsoft') value = 'free_web_ms';
    const extra = sel.querySelector('[data-extra]');
    if (extra) extra.remove();
    if (![...sel.options].some((option) => option.value === value)) {
      const option = document.createElement('option');
      option.value = value;
      option.dataset.extra = '1';
      option.textContent = value === 'mixed' ? 'Different per use (see Options)' : 'Other (see Options)';
      sel.appendChild(option);
    }
    sel.value = value;
  }

  function saveSet(patch) {
    const stamped = Object.assign({}, patch || {}, { _updatedAt: Date.now() });
    curSet = Object.assign({}, curSet, stamped);
    if (patch.uiMode) syncModeButtons(patch.uiMode);
    try {
      if (chrome.storage.local.get) {
        chrome.storage.local.get(['ss_set'], (res) => {
          const merged = Object.assign({}, (res && res.ss_set) || {}, stamped);
          curSet = merged;
          chrome.storage.local.set({ ss_set: merged });
        });
      } else {
        chrome.storage.local.set({ ss_set: curSet });
      }
    } catch (_) {}
  }

  function sendToActiveTab(msg) {
    try {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        const tab = tabs && tabs[0];
        if (tab && tab.id != null) {
          chrome.tabs.sendMessage(tab.id, msg, { frameId: 0 }, () => { void chrome.runtime.lastError; });
        }
      });
    } catch (_) {}
  }

  function loadState() {
    try {
      const ver = typeof chrome.runtime?.getManifest === 'function' ? chrome.runtime.getManifest()?.version : '';
      if (ver && $('ppVer')) $('ppVer').textContent = 'v' + ver;
      chrome.storage.local.get(['ss_set', 'ss_items', 'ss_words', 'ss_xp', 'ss_daily_stats'], (res) => {
        curSet = (res && res.ss_set) || {};
        for (const [action, fallback] of Object.entries({ article: 'a', full: 'p', picker: 's', compare: 'd' })) {
          const hint = $('shortcut-' + action);
          if (!hint) continue;
          const saved = curSet.webKeys?.[action];
          const key = typeof saved === 'string' && /^(?:[a-np-z])?$/.test(saved) ? saved : fallback;
          hint.textContent = key ? 'Alt+' + key.toUpperCase() : '';
          hint.hidden = !key;
          if (action === 'compare' && $('compareHint')) $('compareHint').hidden = !key;
        }
        syncReadingAidButton();
        syncAllSitesButton();
        const effectiveTl = curSet.tl || 'zh-Hant';
        if ($('tlSelect')) $('tlSelect').value = effectiveTl;
        if (curSet.mtModel && $('modelSelect')) $('modelSelect').value = curSet.mtModel;
        syncServiceSelect();
        syncModeButtons(curSet.uiMode || 'clean');
        if ($('btnAutoWeb')) {
          const on = curSet.autoTranslateWeb === true;
          $('btnAutoWeb').classList.toggle('active', on);
          $('btnAutoWeb').textContent = on ? '✓ Auto Web' : 'Auto Web';
        }
        if ($('btnBlurWeb')) $('btnBlurWeb').classList.toggle('active', !!curSet.webBlurTr);
        if ($('btnBorderless')) $('btnBorderless').classList.toggle('active', !!curSet.webBorderless);

        const items = Array.isArray(res && res.ss_items) ? res.ss_items : [];
        const words = (res && res.ss_words && typeof res.ss_words === 'object') ? res.ss_words : {};
        const knownCount = Object.values(words).filter((v) => v === 'known').length;
        if ($('statSaved')) $('statSaved').textContent = String(items.length);
        if ($('statKnown')) $('statKnown').textContent = String(knownCount);
        if ($('statXp')) $('statXp').textContent = String((res && res.ss_xp) || 0);
        const daily = (res && res.ss_daily_stats && typeof res.ss_daily_stats === 'object') ? res.ss_daily_stats : null;
        const dNow = new Date();
        const todayStr = `${dNow.getFullYear()}-${String(dNow.getMonth() + 1).padStart(2, '0')}-${String(dNow.getDate()).padStart(2, '0')}`;
        const isToday = daily && daily.date === todayStr;
        const linesToday = isToday ? Number(daily.linesWatched || 0) : 0;
        const streakDays = Number(daily?.streakDays || 0);
        const bonusParts = [];
        if (isToday && daily.shadowingTakes) bonusParts.push(`${daily.shadowingTakes} spoken`);
        if (isToday && daily.dictationSolved) bonusParts.push(`${daily.dictationSolved} dictated`);
        if ($('ppStreakTxt')) {
          $('ppStreakTxt').textContent = `🔥 ${streakDays}d streak · ${linesToday}/50 lines today` + (bonusParts.length ? ` · ${bonusParts.join(' · ')}` : '');
        }
        if ($('ppImmersionFill')) {
          $('ppImmersionFill').style.width = Math.min(100, Math.round((linesToday / 50) * 100)) + '%';
        }

        chrome.runtime.sendMessage({
          op: 'companion',
          path: '/health',
          method: 'GET',
          timeoutMs: 1800,
          url: curSet.companionUrl || undefined,
        }, (r) => {
          const dot = $('compDot');
          const st = $('compStatus');
          const pw = $('compPower');
          if (pw) {
            const off = !!curSet.companionOff;
            pw.hidden = !(r && r.ok) && !off;
            pw.textContent = off ? 'AI off' : 'AI on';
            pw.classList.toggle('off', off);
            pw.onclick = () => {
              pw.disabled = true;
              pw.textContent = off ? 'Starting…' : 'Stopping…';
              chrome.runtime.sendMessage({ op: 'setCompanionPower', on: off }, () => { window.location.reload(); });
            };
          }
          if (curSet.companionOff) {
            if (dot) dot.classList.add('offline');
            if (st) st.textContent = 'ASR Companion off · Free Web AI ready';
            return;
          }
          if (r && r.ok) {
            if (dot) dot.classList.add('online');
            if ($('ppMtModelWrap')) $('ppMtModelWrap').hidden = !r.plamo;
            const dl = r.model_download;
            if (dl && dl.state === 'downloading' && dl.total) {
              if (st) st.textContent = `ASR Companion: downloading ${dl.model || 'Qwen3-ASR'} ${Math.floor(100 * dl.bytes / dl.total)}%`;
            } else if (r.qwen3_asr_small) {
              if (st) st.textContent = 'ASR Companion ready · Qwen3-ASR 0.6B';
            } else {
              if (st) st.textContent = 'ASR Companion online · install Qwen3-ASR 0.6B';
              if (st && !$('compInstallAsr')) {
                const b = document.createElement('button');
                b.type = 'button';
                b.id = 'compInstallAsr';
                b.className = 'pp-install';
                b.textContent = 'Install Qwen3-ASR 0.6B (850 MB)';
                b.addEventListener('click', () => {
                  b.disabled = true;
                  b.textContent = 'Downloading…';
                  chrome.runtime.sendMessage({
                    op: 'companion',
                    path: '/models/download',
                    method: 'POST',
                    body: { model: 'qwen3-asr-0.6b' },
                    timeoutMs: 15000,
                    url: curSet.companionUrl || undefined,
                  }, () => { void chrome.runtime.lastError; });
                });
                st.after(b);
              }
            }
          } else {
            if (dot) dot.classList.add('offline');
            if (st) st.textContent = 'Offline dicts · Free Web AI ready';
            if (/Windows/.test(navigator.userAgent) && st && !$('compInstall')) {
              const b = document.createElement('button');
              b.type = 'button';
              b.id = 'compInstall';
              b.className = 'pp-install';
              b.textContent = 'Get GPU Captions Companion (Windows)';
              b.title = 'Downloads Phrasebound ASR Companion (Qwen3-ASR 0.6B) for uncaptioned videos & live streams. Translation works without it.';
              b.addEventListener('click', () => chrome.tabs.create({ url: COMPANION_SETUP_URL }));
              st.after(b);
            }
          }
        });
      });
    } catch (_) {}
  }

  // Translation-only languages follow the 12 study languages in the list.
  if ($('tlSelect') && Array.isArray(globalThis.SS_WEB_TARGETS)) {
    const group = document.createElement('optgroup');
    group.label = 'More languages (translation only)';
    for (const [code, name] of globalThis.SS_WEB_TARGETS) {
      const option = document.createElement('option');
      option.value = code;
      option.textContent = `${name} (${code})`;
      group.appendChild(option);
    }
    $('tlSelect').appendChild(group);
    if (curSet.tl) $('tlSelect').value = curSet.tl;
  }
  if ($('tlSelect')) $('tlSelect').addEventListener('change', (e) => saveSet({ tl: e.target.value }));
  if ($('serviceSelect')) $('serviceSelect').addEventListener('change', (e) => {
    if (!e.target.value || e.target.value === 'mixed') return;
    const next = Object.assign({}, curSet.sceneServices || {});
    const web = e.target.value === 'free_web' || e.target.value === 'free_web_ms';
    for (const scene of POPUP_SERVICE_SCENES) next[scene] = web ? 'free_web' : e.target.value;
    const patch = { sceneServices: next };
    if (web) patch.webMtProvider = e.target.value === 'free_web_ms' ? 'microsoft' : 'google';
    saveSet(patch);
    // Microsoft needs the user's own key; Options is where it is entered.
    if (e.target.value === 'free_web_ms') {
      chrome.storage.local.get(['ss_ms_translator'], (r) => {
        if (!(r && r.ss_ms_translator && r.ss_ms_translator.key)) chrome.runtime.openOptionsPage();
      });
    }
    syncServiceSelect();
  });
  if ($('modelSelect')) $('modelSelect').addEventListener('change', (e) => saveSet({ mtModel: e.target.value }));
  if ($('btnModeClean')) $('btnModeClean').addEventListener('click', () => saveSet({ uiMode: 'clean' }));
  if ($('btnModePro')) $('btnModePro').addEventListener('click', () => saveSet({ uiMode: 'pro' }));

  if ($('btnArticle')) $('btnArticle').addEventListener('click', () => { sendToActiveTab({ op: 'ssToggleArticle' }); window.close(); });
  if ($('btnFullPage')) $('btnFullPage').addEventListener('click', () => { sendToActiveTab({ op: 'ssToggleFullPage' }); window.close(); });
  if ($('btnRulePicker')) $('btnRulePicker').addEventListener('click', () => { sendToActiveTab({ op: 'ssStartRulePicker' }); window.close(); });
  if ($('btnOcr')) $('btnOcr').addEventListener('click', () => { sendToActiveTab({ op: 'ssTriggerOcr' }); window.close(); });
  if ($('btnAutoWeb')) $('btnAutoWeb').addEventListener('click', () => {
    const next = !(curSet.autoTranslateWeb === true);
    saveSet({ autoTranslateWeb: next });
    $('btnAutoWeb').classList.toggle('active', next);
    $('btnAutoWeb').textContent = next ? '✓ Auto Web' : 'Auto Web';
    sendToActiveTab({ op: 'ssReevalAutoTranslate' });
  });
  if ($('btnIPlusOne')) $('btnIPlusOne').addEventListener('click', () => { sendToActiveTab({ op: 'ssToggleIPlusOneGloss' }); window.close(); });
  if ($('btnL1Weave')) $('btnL1Weave').addEventListener('click', () => { sendToActiveTab({ op: 'ssToggleL1Weave' }); window.close(); });
  if ($('btnBlurWeb')) $('btnBlurWeb').addEventListener('click', () => { saveSet({ webBlurTr: !curSet.webBlurTr }); sendToActiveTab({ op: 'ssToggleWebBlur' }); window.close(); });
  if ($('btnBorderless')) $('btnBorderless').addEventListener('click', () => { saveSet({ webBorderless: !curSet.webBorderless }); sendToActiveTab({ op: 'ssToggleBorderless' }); window.close(); });
  if ($('btnReaderAid')) $('btnReaderAid').addEventListener('click', () => {
    const curAid = curSet.webReaderAid !== false && curSet.readingAid !== 'off';
    const next = !curAid;
    const mode = curSet.readingAid && curSet.readingAid !== 'off' ? curSet.readingAid : 'romaji';
    saveSet({ webReaderAid: next, posColors: next, readingAid: next ? mode : 'off' });
    syncReadingAidButton();
  });
  if ($('btnAllSites')) $('btnAllSites').addEventListener('click', async () => {
    if (!chrome.permissions) return;
    try {
      const has = await new Promise((r) => chrome.permissions.contains(ALL_SITES, (v) => r(!!v)));
      if (has) {
        await chrome.permissions.remove(ALL_SITES);
        syncAllSitesButton();
        return;
      }
      const ok = await chrome.permissions.request(ALL_SITES);
      syncAllSitesButton();
      if (ok) {
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
          const tab = tabs && tabs[0];
          if (tab && tab.id != null) {
            chrome.runtime.sendMessage({ op: 'pbEnsureSelect', tabId: tab.id, frameId: 0 }, () => { void chrome.runtime.lastError; });
          }
        });
      }
    } catch (_) {}
  });
  if ($('btnRegionOcr')) $('btnRegionOcr').addEventListener('click', () => { 
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs && tabs[0];
      if (!tab || tab.id == null) return;
      // The lookup stack runs only on the video sites unless the user opted in; inject it here (activeTab) first.
      chrome.runtime.sendMessage({ op: 'pbEnsureSelect', tabId: tab.id, frameId: 0 }, () => {
        void chrome.runtime.lastError;
        sendToActiveTab({ op: 'ssStartRegionOcr' }); window.close();
      });
    });
  });
  if ($('btnMediaCatalogue')) $('btnMediaCatalogue').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('media-catalogue.html') });
  });
  if ($('btnTopIdioms')) $('btnTopIdioms').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('top-idioms.html') }));
  if ($('btnReview')) $('btnReview').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('review.html') }));
  if ($('btnReader')) $('btnReader').addEventListener('click', () => {
    try { chrome.tabs.create({ url: chrome.runtime.getURL('reader.html') }); } catch (_) {}
    window.close();
  });
  if ($('btnLocalPlayer')) $('btnLocalPlayer').addEventListener('click', () => {
    try { chrome.tabs.create({ url: chrome.runtime.getURL('player.html') }); } catch (_) {}
    window.close();
  });
  if ($('btnOptions')) $('btnOptions').addEventListener('click', () => {
    try {
      if (chrome.runtime && chrome.runtime.openOptionsPage) chrome.runtime.openOptionsPage();
      else chrome.tabs.create({ url: chrome.runtime.getURL('options.html') });
    } catch (_) {}
    window.close();
  });

  loadState();
})();
