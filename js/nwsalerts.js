(function (global) {
  const ALERTS_URL = "https://api.weather.gov/alerts/active?status=actual";

  const CHASER_EVENTS = new Set([
    "Tornado Warning",
    "Severe Thunderstorm Warning",
    "Flash Flood Warning",
    "Tornado Watch",
    "Severe Thunderstorm Watch",
  ]);

  const EVENT_PRIORITY = {
    "Tornado Warning": 0,
    "Severe Thunderstorm Warning": 1,
    "Flash Flood Warning": 2,
    "Tornado Watch": 3,
    "Severe Thunderstorm Watch": 4,
  };

  function priority(ev) {
    return EVENT_PRIORITY[ev] ?? 50;
  }

  function normalizeGeometry(f) {
    const g = f.geometry;
    if (!g) return null;
    if (g.type === "Polygon" || g.type === "MultiPolygon") return g;
    return null;
  }

  function isPds(props) {
    const p = (props && (props.parameters || {})) || {};
    const list = p.Phenomenon || [];
    return Array.isArray(list) && list.some((x) => String(x).includes("Particularly Dangerous"));
  }

  function alertColor(event, pds) {
    if (pds && event === "Tornado Warning") return "#ff00ff";
    if (event === "Tornado Warning") return "#ff0000";
    if (event === "Severe Thunderstorm Warning") return "#ffaa00";
    if (event === "Flash Flood Warning") return "#00aa66";
    if (event === "Tornado Watch") return "#ff6666";
    if (event === "Severe Thunderstorm Watch") return "#ffff66";
    return "#888888";
  }

  function filterAlertsGeoJSON(fc, opts) {
    const features = [];
    for (const f of fc.features || []) {
      const ev = f.properties && f.properties.event;
      if (!ev) continue;
      if (opts.chaserOnly && !CHASER_EVENTS.has(ev)) continue;
      const geom = normalizeGeometry(f);
      if (!geom) continue;
      const pds = isPds(f.properties);
      features.push({
        type: "Feature",
        geometry: geom,
        properties: {
          id: f.properties.id,
          event: ev,
          headline: f.properties.headline || "",
          description: f.properties.description || "",
          instruction: f.properties.instruction || "",
          severity: f.properties.severity || "",
          urgency: f.properties.urgency || "",
          certainty: f.properties.certainty || "",
          sent: f.properties.sent,
          effective: f.properties.effective,
          expires: f.properties.expires,
          senderName: f.properties.senderName,
          pds,
          color: alertColor(ev, pds),
        },
      });
    }
    return { type: "FeatureCollection", features };
  }

  async function fetchActiveAlertsGeoJSON() {
    const res = await fetch(ALERTS_URL, {
      headers: {
        Accept: "application/geo+json",
      },
    });
    if (!res.ok) throw new Error(`NWS alerts ${res.status}`);
    return res.json();
  }

  function sortFeaturesByDistance(fc, lngLat) {
    const [lng, lat] = lngLat;
    const scored = (fc.features || []).map((f) => {
      const c = centroid(f.geometry);
      const d = c ? haversine(lat, lng, c[1], c[0]) : Infinity;
      return { f, d };
    });
    scored.sort((a, b) => {
      const pa = priority(a.f.properties.event);
      const pb = priority(b.f.properties.event);
      if (pa !== pb) return pa - pb;
      return a.d - b.d;
    });
    return scored.map((s) => s.f);
  }

  function centroid(geom) {
    if (!geom) return null;
    if (geom.type === "Polygon") {
      const ring = geom.coordinates[0];
      return averageRing(ring);
    }
    if (geom.type === "MultiPolygon") {
      let best = null;
      let bestA = -1;
      for (const poly of geom.coordinates) {
        const ring = poly[0];
        const a = ringArea(ring);
        if (a > bestA) {
          bestA = a;
          best = averageRing(ring);
        }
      }
      return best;
    }
    return null;
  }

  function averageRing(ring) {
    let sx = 0;
    let sy = 0;
    const n = ring.length;
    if (!n) return null;
    for (const p of ring) {
      sx += p[0];
      sy += p[1];
    }
    return [sx / n, sy / n];
  }

  function ringArea(ring) {
    let a = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    }
    return Math.abs(a / 2);
  }

  function haversine(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const toR = (d) => (d * Math.PI) / 180;
    const dLat = toR(lat2 - lat1);
    const dLon = toR(lon2 - lon1);
    const s =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toR(lat1)) * Math.cos(toR(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
  }

  global.ChaseRadar = global.ChaseRadar || {};
  global.ChaseRadar.nwsAlerts = {
    filterAlertsGeoJSON,
    fetchActiveAlertsGeoJSON,
    sortFeaturesByDistance,
    alertColor,
  };
})(typeof window !== "undefined" ? window : globalThis);
