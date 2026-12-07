// Netflix MAIN-world subtitle & player adapter (www.netflix.com/watch/*).
// Captures timedtexttracks[] & original audio language by wrapping JSON.parse at document_start,
// prefers WebVTT then IMSC1.1/TTML/DFXP, and seeks safely via Netflix's session videoPlayer API (avoiding M7375).
(() => {
  const G = typeof window !== 'undefined' ? window : globalThis;
  if (G.__ssNfPage) return;
  G.__ssNfPage = true;

  const manifests = new Map(); // movieId (string) -> { movieId, tracks, audioLang, durationSec }
  const directTracks = new Map(); // movieId || 'latest' -> Map(url -> track + _capturedText)
  let latestManifest = null;

  const currentMovieId = () => (String(location.pathname || '').match(/\/watch\/(\d+)/) || [])[1] || '';

  const FORMAT_PREF = [
    'webvtt-lssdh-ios8',
    'webvtt-lssdh-ios',
    'imsc1.1',
    'dfxp-ls-sdh',
    'simplesdh',
    'nflx-cmisc',
  ];

  const extractUrls = (dlObj) => {
    if (!dlObj || typeof dlObj !== 'object') return [];
    const urls = [];
    if (Array.isArray(dlObj.urls)) {
      for (const u of dlObj.urls) {
        if (typeof u === 'string' && /^https?:/i.test(u)) urls.push(u);
        else if (u && u.url) urls.push(u.url);
      }
    }
    if (dlObj.downloadUrls && typeof dlObj.downloadUrls === 'object') {
      for (const v of Object.values(dlObj.downloadUrls)) {
        if (typeof v === 'string' && /^https?:/i.test(v)) urls.push(v);
      }
    }
    return urls;
  };

  const inspectManifestObj = (obj) => {
    if (!obj || typeof obj !== 'object') return;
    // Support both legacy snake_case (timedtexttracks, movieId, ttDownloadables) and June 2026 camelCase (textTracks, viewableId, downloadables)
    const candRoots = [obj, obj.result, obj.value];
    const root = candRoots.find((r) => r && typeof r === 'object' && (Array.isArray(r.timedtexttracks) || Array.isArray(r.textTracks)));
    if (!root) return;

    const rawTracks = Array.isArray(root.timedtexttracks) ? root.timedtexttracks : root.textTracks;
    const movieId = String(root.movieId || root.viewableId || obj.movieId || obj.viewableId || currentMovieId() || '');
    const tracks = [];

    for (let idx = 0; idx < rawTracks.length; idx++) {
      const t = rawTracks[idx];
      if (!t || t.isNoneTrack) continue;
      const lang = t.language || t.bcp47 || t.languageCode || '';
      if (!lang) continue;
      const dls = t.ttDownloadables || t.downloadables || {};
      let chosenFmt = '';
      let urls = [];
      for (const fmt of FORMAT_PREF) {
        const u = extractUrls(dls[fmt]);
        if (u.length) { chosenFmt = fmt; urls = u; break; }
      }
      if (!urls.length) {
        for (const [fmt, val] of Object.entries(dls)) {
          const u = extractUrls(val);
          if (u.length) { chosenFmt = fmt; urls = u; break; }
        }
      }
      if (!urls.length) continue;

      const rawType = String(t.rawTrackType || t.trackType || t.type || '').toLowerCase();
      const desc = t.languageDescription || t.displayName || t.name || lang;
      const isForced = !!t.isForcedNarrative || !!t.isForced || rawType === 'forcednarrative' || rawType === 'forced';
      const isSdh = !isForced && (rawType === 'closedcaptions' || rawType === 'sdh' || /\[cc\]|\bsdh\b/i.test(desc));
      const kind = isForced ? 'forced' : (isSdh ? 'sdh' : 'human');
      const label = desc + (isForced && !/forced/i.test(desc) ? ' (Forced)' : '');
      tracks.push({
        id: String(t.new_track_id || t.id || t.trackId || `${lang}:${kind}:${idx}`),
        lang,
        label,
        name: label,
        kind,
        auto: false,
        format: chosenFmt,
        url: urls[0],
        urls,
        baseUrl: urls[0],
        translatable: false,
      });
    }

    // Detect original spoken audio language from audio_tracks / audioTracks when exposed
    let audioLang = '';
    const audioArr = root.audio_tracks || root.audioTracks || [];
    if (Array.isArray(audioArr)) {
      const orig = audioArr.find((a) => a && (a.isNative || a.isOriginal || /original/i.test(a.languageDescription || a.displayName || '') || a.rawTrackType === 'primary' || a.trackType === 'primary'))
        || audioArr[0];
      const aLang = orig && (orig.language || orig.bcp47 || orig.languageCode);
      if (aLang) audioLang = aLang;
    }

    const rec = {
      movieId,
      tracks,
      audioLang,
      durationSec: root.duration ? Math.round(Number(root.duration) / 1000) : (root.runtime ? Math.round(Number(root.runtime)) : 0),
    };
    latestManifest = rec;
    if (movieId) manifests.set(movieId, rec);
  };

  // Fallback passive capture of raw TTML/WebVTT subtitle responses in case Netflix renames manifest JSON keys again.
  const maybeCaptureDirectSubtitle = (urlStr, txt, contentType = '') => {
    try {
      const u = String(urlStr || '');
      const body = String(txt || '').trim();
      if (!body) return;
      const looksSubUrl = /[?&]o=|nflxvideo\.net|timedtext|\.(?:ttml|dfxp|vtt)(?:[?#]|$)/i.test(u);
      const looksSubType = /ttml|xml|vtt/i.test(contentType || '');
      if (!looksSubUrl && !looksSubType) return;
      const isVtt = /^WEBVTT/i.test(body);
      const isTtml = /<tt\b/i.test(body) && /<\/tt>/i.test(body);
      if (!isVtt && !isTtml) return;

      const xmlLangMatch = isTtml ? body.match(/<tt\b[^>]*xml:lang=["']([^"']+)["']/i) : null;
      const lang = (xmlLangMatch && xmlLangMatch[1]) || 'und';
      const mid = currentMovieId() || 'latest';
      let bucket = directTracks.get(mid);
      if (!bucket) { bucket = new Map(); directTracks.set(mid, bucket); }
      const key = u || `direct:${lang}:${bucket.size}`;
      bucket.set(key, {
        id: `direct:${lang}:${bucket.size}`,
        lang,
        label: lang === 'und' ? 'Captured Subtitles' : `${lang} (Captured)`,
        name: lang === 'und' ? 'Captured Subtitles' : `${lang} (Captured)`,
        kind: 'human',
        auto: false,
        format: isVtt ? 'webvtt-lssdh-ios8' : 'dfxp-ls-sdh',
        url: u,
        urls: u ? [u] : [],
        baseUrl: u,
        translatable: false,
        _capturedText: body,
      });
    } catch (e) {}
  };

  const of = G.fetch ? G.fetch.bind(G) : null;
  if (of) {
    G.fetch = async function (input, init) {
      const resp = await of(input, init);
      try {
        const u = typeof input === 'string' ? input : (input && input.url) || '';
        const ct = (resp && resp.headers && resp.headers.get && resp.headers.get('content-type')) || '';
        if (/[?&]o=|nflxvideo\.net|timedtext|\.(?:ttml|dfxp|vtt)(?:[?#]|$)/i.test(u) || /ttml|vtt/i.test(ct)) {
          resp.clone().text().then((txt) => maybeCaptureDirectSubtitle(u, txt, ct)).catch(() => {});
        }
      } catch (e) {}
      return resp;
    };
  }
  if (typeof XMLHttpRequest !== 'undefined' && XMLHttpRequest.prototype) {
    const xo = XMLHttpRequest.prototype.open;
    const xs = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (m, u) {
      this.__ssNfUrl = String(u || '');
      return xo.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function () {
      const u = this.__ssNfUrl || '';
      if (/[?&]o=|nflxvideo\.net|timedtext|\.(?:ttml|dfxp|vtt)(?:[?#]|$)/i.test(u)) {
        this.addEventListener('load', () => {
          try {
            if (typeof this.responseText === 'string') {
              const ct = (this.getResponseHeader && this.getResponseHeader('content-type')) || '';
              maybeCaptureDirectSubtitle(u, this.responseText, ct);
            }
          } catch (e) {}
        });
      }
      return xs.apply(this, arguments);
    };
  }

  // Wrap JSON.parse safely at document_start to catch encrypted/MSL manifest payloads decoded by Cadmium player
  const origJsonParse = G.JSON.parse;
  G.JSON.parse = function () {
    const val = origJsonParse.apply(this, arguments);
    try {
      if (val && typeof val === 'object') inspectManifestObj(val);
    } catch (e) {}
    return val;
  };

  const readTitleFromNetflixState = (mid) => {
    try {
      const titleNode = document.querySelector('[data-uia="video-title"]');
      if (titleNode && titleNode.textContent && titleNode.textContent.trim()) {
        return titleNode.textContent.replace(/\s+/g, ' ').trim();
      }
      const state = G.netflix && G.netflix.appContext && G.netflix.appContext.state;
      const meta = state && state.playerApp && state.playerApp.getState && state.playerApp.getState();
      const vm = meta && meta.videoPlayer && meta.videoPlayer.videoMetadata && meta.videoPlayer.videoMetadata[mid];
      if (vm && vm._video && vm._video.title) return vm._video.title;
    } catch (e) {}
    return (document.title || 'Netflix').replace(/\s*-\s*Netflix.*$/i, '').trim();
  };

  const getNetflixPlayer = () => {
    try {
      const vp = G.netflix.appContext.state.playerApp.getAPI().videoPlayer;
      const sids = (vp.getAllPlayerSessionIds && vp.getAllPlayerSessionIds()) || [];
      const watchSid = sids.find((s) => String(s).startsWith('watch')) || sids[0];
      return watchSid ? vp.getVideoPlayerBySessionId(watchSid) : null;
    } catch (e) {
      return null;
    }
  };

  const getDirectFallbackTracks = (mid) => {
    const b = (mid && directTracks.get(mid)) || directTracks.get('latest');
    return b ? [...b.values()] : [];
  };

  const getInfo = () => {
    const mid = currentMovieId();
    const rec = (mid && manifests.get(mid)) || latestManifest;
    const rawTracks = (rec && rec.tracks && rec.tracks.length) ? rec.tracks : getDirectFallbackTracks(mid);
    if (!rawTracks.length) {
      if (!mid) return null;
      const v = document.querySelector('.watch-video video, video');
      if (!v) return null;
      return {
        site: 'nf',
        videoId: mid,
        title: readTitleFromNetflixState(mid),
        durationSec: Math.round(v.duration || 0),
        lang: '',
        tracks: [],
        tlangs: [],
      };
    }
    // Order non-forced human tracks ahead of forced narratives so spoken track pick never picks a 12-line forced track
    const orderedTracks = rawTracks.slice().sort((a, b) => (a.kind === 'forced' ? 1 : 0) - (b.kind === 'forced' ? 1 : 0));
    return {
      site: 'nf',
      videoId: mid || (rec && rec.movieId) || '',
      title: readTitleFromNetflixState(mid || (rec && rec.movieId) || ''),
      durationSec: (rec && rec.durationSec) || 0,
      lang: (rec && rec.audioLang) || '',
      tracks: orderedTracks,
      tlangs: [],
    };
  };

  const handlers = {
    info: () => getInfo(),
    tracks: () => {
      const inf = getInfo();
      return (inf && inf.tracks) || [];
    },
    subs: async (m) => {
      const inf = getInfo();
      const tracks = (inf && inf.tracks) || [];
      let trk = m.track || null;
      if (!trk && m.trackId) {
        trk = tracks.find((t) => t.id === m.trackId || t.lang === m.trackId) || null;
      }
      if (!trk) return null;
      const parseSubText = (txt) => {
        if (!txt || !G.SS_PARSE) return [];
        const cues = (/webvtt/i.test(trk.format || '') || /^WEBVTT/i.test(txt.trim()))
          ? G.SS_PARSE.parseVtt(txt)
          : G.SS_PARSE.parseTtml(txt);
        return cues.map((c) => Object.assign({}, c, { d: Math.round((c.e - c.s) * 1000) / 1000 }));
      };
      if (trk._capturedText) {
        const directCues = parseSubText(trk._capturedText);
        if (directCues.length) return directCues;
      }
      if (!of) return null;
      const urls = Array.isArray(trk.urls) && trk.urls.length ? trk.urls : [trk.url || trk.baseUrl].filter(Boolean);
      for (const u of urls) {
        try {
          const r = await of(u, { credentials: 'omit' });
          if (!r.ok) continue;
          const txt = await r.text();
          if (!txt) continue;
          const cues = parseSubText(txt);
          if (cues.length) return cues;
        } catch (e) {}
      }
      return null;
    },
    nativeOff: () => {
      if (G.SS_SITES) G.SS_SITES.setNativeCaptionHidden(document, 'ss-hide-native-nf', '.player-timedtext', true);
      return true;
    },
    nativeOn: () => {
      if (G.SS_SITES) G.SS_SITES.setNativeCaptionHidden(document, 'ss-hide-native-nf', '.player-timedtext', false);
      return true;
    },
    seek: (m) => {
      const sec = Math.max(0, Number(m.sec || 0));
      const p = getNetflixPlayer();
      if (p && typeof p.seek === 'function') {
        p.seek(Math.round(sec * 1000));
        return true;
      }
      return false;
    },
  };

  if (G.SS_SITES && G.SS_SITES.servePage) G.SS_SITES.servePage('nf', handlers);
})();
