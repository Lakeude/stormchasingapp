/**
 * RainViewer composite radar: https://www.rainviewer.com/api/weather-maps-api.html
 */
(function (global) {
  const MAPS_URL = "https://api.rainviewer.com/public/weather-maps.json";

  /** @type {{ host: string, past: object[], nowcast: object[], frames: object[], pastCount: number } | null} */
  let cache = null;

  async function fetchRadarMeta() {
    const res = await fetch(MAPS_URL);
    if (!res.ok) throw new Error(`RainViewer maps ${res.status}`);
    const data = await res.json();
    const host = data.host || "https://tilecache.rainviewer.com";
    const past = (data.radar && data.radar.past) || [];
    const nowcast = (data.radar && data.radar.nowcast) || [];
    const frames = [...past, ...nowcast].filter((f) => f && f.path);
    cache = {
      host,
      past,
      nowcast,
      frames,
      pastCount: past.length,
    };
    return cache;
  }

  function tileUrlTemplate(host, path, color = 4) {
    const base = `${host}${path}`;
    return `${base}/256/{z}/{x}/{y}/${color}/1_1.png`;
  }

  function getLatestFrame() {
    if (!cache || !cache.frames.length) return null;
    return cache.frames[cache.frames.length - 1];
  }

  function getFrameByIndex(i) {
    if (!cache || !cache.frames.length) return null;
    const idx = Math.max(0, Math.min(cache.frames.length - 1, i));
    return { frame: cache.frames[idx], index: idx };
  }

  function frameCount() {
    return cache ? cache.frames.length : 0;
  }

  function getHost() {
    return (cache && cache.host) || "https://tilecache.rainviewer.com";
  }

  function pastCount() {
    return cache ? cache.pastCount : 0;
  }

  function nowcastCount() {
    if (!cache) return 0;
    return cache.nowcast ? cache.nowcast.length : 0;
  }

  /**
   * Human label: observed vs short nowcast offset (RainViewer; not a full 12h model).
   */
  function formatFrameTime(frame) {
    if (!frame || frame.time == null) return "—";
    const d = new Date(frame.time * 1000);
    return d.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZoneName: "short",
    });
  }

  function formatFrameLabel(frame, index) {
    if (!frame || !cache) return "—";
    const time = formatFrameTime(frame);
    const pc = cache.pastCount;
    if (pc <= 0) return `Radar · ${time}`;
    if (index < pc) {
      return `Observed · ${time}`;
    }
    const pastLast = cache.past[pc - 1];
    if (!pastLast || pastLast.time == null) {
      return `Forecast · ${time}`;
    }
    const deltaMin = Math.round((frame.time - pastLast.time) / 60);
    return `Nowcast +${deltaMin} min · ${time}`;
  }

  /** Span from first to last frame in minutes (for UI expectations). */
  function timelineSpanMinutes() {
    if (!cache || !cache.frames.length) return 0;
    const t0 = cache.frames[0].time;
    const t1 = cache.frames[cache.frames.length - 1].time;
    if (t0 == null || t1 == null) return 0;
    return Math.max(0, Math.round((t1 - t0) / 60));
  }

  global.ChaseRadar = global.ChaseRadar || {};
  global.ChaseRadar.radarTiles = {
    fetchRadarMeta,
    tileUrlTemplate,
    getLatestFrame,
    getFrameByIndex,
    frameCount,
    getHost,
    formatFrameTime,
    formatFrameLabel,
    pastCount,
    nowcastCount,
    timelineSpanMinutes,
  };
})(typeof window !== "undefined" ? window : globalThis);
