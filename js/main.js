/**
 * ChaseRadar — requires: maplibre-gl (global), ChaseRadar.* scripts loaded before this file.
 */
(function () {
  const CR = window.ChaseRadar;
  if (!CR || !CR.radarTiles || !CR.nwsAlerts || !CR.spcOutlook || !CR.createWindOverlay) {
    const el = document.getElementById("statusLine");
    if (el) el.textContent = "Script load error: check js/ order in index.html";
    return;
  }

  const radar = CR.radarTiles;
  const nws = CR.nwsAlerts;
  const spc = CR.spcOutlook;
  const createWindOverlay = CR.createWindOverlay;

  /** Raster dark basemap — avoids vector glyph/CDN failures from third-party GL styles. */
  const CHASE_BASE_STYLE = {
    version: 8,
    name: "chase-base",
    sources: {
      carto: {
        type: "raster",
        tiles: [
          "https://a.basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}.png",
          "https://b.basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}.png",
          "https://c.basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}.png",
        ],
        tileSize: 256,
        attribution:
          '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> © CARTO',
        maxzoom: 19,
      },
    },
    layers: [{ id: "basemap", type: "raster", source: "carto", minzoom: 0, maxzoom: 22 }],
  };

  const statusLine = document.getElementById("statusLine");
  const btnRadar = document.getElementById("btnRadar");
  const btnAlerts = document.getElementById("btnAlerts");
  const btnOutlook = document.getElementById("btnOutlook");
  const btnTorProb = document.getElementById("btnTorProb");
  const btnDay2 = document.getElementById("btnDay2");
  const btnDay3 = document.getElementById("btnDay3");
  const btnWind = document.getElementById("btnWind");
  const btnChaser = document.getElementById("btnChaser");
  const btnLocate = document.getElementById("btnLocate");
  const radarOpacity = document.getElementById("radarOpacity");
  const opacityVal = document.getElementById("opacityVal");
  const btnLoop = document.getElementById("btnLoop");
  const radarTimeLabel = document.getElementById("radarTimeLabel");
  const radarTimeSlider = document.getElementById("radarTimeSlider");
  const radarTimelineHint = document.getElementById("radarTimelineHint");
  const radarFrameIdx = document.getElementById("radarFrameIdx");
  const riskLegend = document.getElementById("riskLegend");
  const alertList = document.getElementById("alertList");
  const sheet = document.getElementById("bottomSheet");
  const sheetBackdrop = document.getElementById("sheetBackdrop");
  const sheetTitle = document.getElementById("sheetTitle");
  const sheetBody = document.getElementById("sheetBody");
  const sheetClose = document.getElementById("sheetClose");
  const btnProfile = document.getElementById("btnProfile");
  const profileModal = document.getElementById("profileModal");
  const profileBackdrop = document.getElementById("profileBackdrop");
  const profileClose = document.getElementById("profileClose");
  const profileForm = document.getElementById("profileForm");
  const profileName = document.getElementById("profileName");
  const profileCallsign = document.getElementById("profileCallsign");
  const profileVehicle = document.getElementById("profileVehicle");
  const profileClear = document.getElementById("profileClear");
  const chaserBadge = document.getElementById("chaserBadge");

  const PROFILE_KEY = "chaseRadar.chaserProfile";
  const RADAR_POS_KEY = "chaseRadar.radarPanel";

  let map = null;
  let wind = null;
  let loopTimer = null;
  let loopIndex = 0;
  let rawAlertsFc = { type: "FeatureCollection", features: [] };
  let chaserOnly = false;
  let outlookLoaded = false;
  let torLoaded = false;
  let day2Loaded = false;
  let day3Loaded = false;

  function setStatus(msg) {
    if (statusLine) statusLine.textContent = msg;
  }

  function openSheet(title, html) {
    sheetTitle.textContent = title;
    sheetBody.innerHTML = html;
    sheet.classList.add("is-open");
    sheetBackdrop.classList.add("is-open");
    sheet.setAttribute("aria-hidden", "false");
    sheetBackdrop.setAttribute("aria-hidden", "false");
  }

  function closeSheet() {
    sheet.classList.remove("is-open");
    sheetBackdrop.classList.remove("is-open");
    sheet.setAttribute("aria-hidden", "true");
    sheetBackdrop.setAttribute("aria-hidden", "true");
    if (document.activeElement && sheet.contains(document.activeElement)) {
      document.activeElement.blur();
    }
  }

  function sheetIsOpen() {
    return sheet && sheet.classList.contains("is-open");
  }

  function openProfileModal() {
    const p = loadProfile();
    profileName.value = (p && p.displayName) || "";
    profileCallsign.value = (p && p.callsign) || "";
    profileVehicle.value = (p && p.vehicle) || "";
    profileModal.classList.add("is-open");
    profileBackdrop.classList.add("is-open");
    profileModal.setAttribute("aria-hidden", "false");
    profileBackdrop.setAttribute("aria-hidden", "false");
    profileName.focus();
  }

  function closeProfileModal() {
    profileModal.classList.remove("is-open");
    profileBackdrop.classList.remove("is-open");
    profileModal.setAttribute("aria-hidden", "true");
    profileBackdrop.setAttribute("aria-hidden", "true");
  }

  function loadProfile() {
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  function saveProfileRecord(rec) {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(rec));
    applyProfileUi();
  }

  function clearProfileRecord() {
    localStorage.removeItem(PROFILE_KEY);
    applyProfileUi();
  }

  function applyProfileUi() {
    const p = loadProfile();
    if (p && p.displayName) {
      const cs = p.callsign ? ` · ${p.callsign}` : "";
      chaserBadge.textContent = ` · ${p.displayName}${cs}`;
      chaserBadge.hidden = false;
      btnProfile.textContent = "Chaser ✓";
      btnProfile.setAttribute("title", "Edit chaser profile");
    } else {
      chaserBadge.textContent = "";
      chaserBadge.hidden = true;
      btnProfile.textContent = "Chaser";
      btnProfile.setAttribute("title", "Register as a chaser");
    }
  }

  function propsFromMapFeature(props) {
    if (!props) return {};
    const out = {};
    for (const key of Object.keys(props)) {
      let v = props[key];
      if (v === "true") v = true;
      if (v === "false") v = false;
      out[key] = v;
    }
    return out;
  }

  function spcPopupHtml(p) {
    const parts = [];
    if (p.LABEL2) parts.push(`<div class="label">Summary</div>${escapeHtml(p.LABEL2)}`);
    else if (p.LABEL) parts.push(`<div class="label">Summary</div>${escapeHtml(p.LABEL)}`);
    if (p.VALID_ISO) parts.push(`<div class="label">Valid</div>${escapeHtml(p.VALID_ISO)}`);
    if (p.EXPIRE_ISO) parts.push(`<div class="label">Expires</div>${escapeHtml(p.EXPIRE_ISO)}`);
    if (p.FORECASTER) parts.push(`<div class="label">Forecaster</div>${escapeHtml(p.FORECASTER)}`);
    return parts.join("") || "<p>No details.</p>";
  }

  function initRadarPanelDrag() {
    const panel = document.getElementById("radarPanel");
    const topBar = panel && panel.querySelector(".radar-panel-top");
    if (!panel || !topBar) return;

    try {
      const raw = localStorage.getItem(RADAR_POS_KEY);
      if (raw) {
        const pos = JSON.parse(raw);
        if (typeof pos.left === "number" && typeof pos.top === "number") {
          panel.style.left = `${pos.left}px`;
          panel.style.top = `${pos.top}px`;
          panel.style.bottom = "auto";
          panel.style.right = "auto";
        }
      }
    } catch {
      /* ignore */
    }

    let dragging = false;
    let startX = 0;
    let startY = 0;
    let startLeft = 0;
    let startTop = 0;

    function clampPanel(left, top) {
      const pad = 8;
      const w = panel.offsetWidth || 320;
      const h = panel.offsetHeight || 120;
      const maxL = window.innerWidth - w - pad;
      const maxT = window.innerHeight - h - pad;
      return {
        left: Math.max(pad, Math.min(left, maxL)),
        top: Math.max(pad, Math.min(top, maxT)),
      };
    }

    function onWindowMove(e) {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      const next = clampPanel(startLeft + dx, startTop + dy);
      panel.style.left = `${next.left}px`;
      panel.style.top = `${next.top}px`;
    }

    function endDrag() {
      if (!dragging) return;
      dragging = false;
      window.removeEventListener("pointermove", onWindowMove);
      window.removeEventListener("pointerup", onWindowUp);
      window.removeEventListener("pointercancel", onWindowUp);
      try {
        const r = panel.getBoundingClientRect();
        localStorage.setItem(RADAR_POS_KEY, JSON.stringify({ left: r.left, top: r.top }));
      } catch {
        /* ignore */
      }
    }

    function onWindowUp() {
      endDrag();
    }

    function onPointerDown(e) {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      dragging = true;
      const r = panel.getBoundingClientRect();
      startX = e.clientX;
      startY = e.clientY;
      startLeft = r.left;
      startTop = r.top;
      panel.style.bottom = "auto";
      panel.style.right = "auto";
      window.addEventListener("pointermove", onWindowMove);
      window.addEventListener("pointerup", onWindowUp);
      window.addEventListener("pointercancel", onWindowUp);
      e.preventDefault();
    }

    topBar.addEventListener("pointerdown", onPointerDown);
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function propsToHtml(p) {
    const parts = [];
    parts.push(`<div class="label">Event</div>${escapeHtml(p.event || "")}`);
    if (p.pds) parts.push(`<div class="label">Tag</div>Particularly dangerous situation`);
    if (p.headline) parts.push(`<div class="label">Headline</div>${escapeHtml(p.headline)}`);
    if (p.senderName) parts.push(`<div class="label">Office</div>${escapeHtml(p.senderName)}`);
    if (p.effective) parts.push(`<div class="label">Effective</div>${escapeHtml(p.effective)}`);
    if (p.expires) parts.push(`<div class="label">Expires</div>${escapeHtml(p.expires)}`);
    if (p.description) parts.push(`<div class="label">Description</div>${escapeHtml(p.description)}`);
    if (p.instruction) parts.push(`<div class="label">Instructions</div>${escapeHtml(p.instruction)}`);
    return parts.join("");
  }

  function fillRiskLegend() {
    riskLegend.innerHTML = "";
    for (const item of spc.legendItems()) {
      const li = document.createElement("li");
      li.innerHTML = `<span class="swatch" style="background:${item.line}"></span>${item.label}`;
      riskLegend.appendChild(li);
    }
  }

  async function fetchSpcOutlookFile(path) {
    const url = `https://www.spc.noaa.gov/products/outlook/${path}`;
    try {
      const res = await fetch(url, { mode: "cors" });
      if (!res.ok) throw new Error(String(res.status));
      return res.json();
    } catch (e) {
      const r = await fetch(new URL(`proxy/spc/${path}`, window.location.origin));
      if (!r.ok) throw e;
      return r.json();
    }
  }

  async function fetchOutlookGeoJSON() {
    return fetchSpcOutlookFile("day1otlk_cat.nolyr.geojson");
  }

  function applyAlertsToMap() {
    if (!map || !map.getSource("alerts")) return;
    const filtered = nws.filterAlertsGeoJSON(rawAlertsFc, { chaserOnly });
    map.getSource("alerts").setData(filtered);

    const center = map.getCenter().toArray();
    const sorted = nws.sortFeaturesByDistance(filtered, center);
    alertList.innerHTML = "";
    if (!sorted.length) {
      const li = document.createElement("li");
      li.style.cursor = "default";
      li.textContent = chaserOnly
        ? "No tornado/severe watches or warnings with polygon geometry right now."
        : "No active alerts with polygon geometry matched the current filter.";
      alertList.appendChild(li);
      return;
    }
    for (const f of sorted) {
      const p = f.properties;
      const li = document.createElement("li");
      li.innerHTML = `<span class="ev">${escapeHtml(p.event)}${p.pds ? " (PDS)" : ""}</span><span class="meta">${escapeHtml(
        p.headline || p.expires || ""
      )}</span>`;
      li.addEventListener("click", () => {
        openSheet(p.event || "Alert", propsToHtml(p));
      });
      alertList.appendChild(li);
    }
  }

  async function refreshAlerts() {
    try {
      rawAlertsFc = await nws.fetchActiveAlertsGeoJSON();
      applyAlertsToMap();
      setStatus(`Alerts updated · ${new Date().toLocaleTimeString()}`);
    } catch (e) {
      setStatus(`Alerts failed: ${e.message}`);
    }
  }

  function syncRadarTimelineUi() {
    if (!radarTimelineHint || !radarFrameIdx) return;
    const n = radar.frameCount();
    const span = radar.timelineSpanMinutes();
    const nc = radar.nowcastCount();
    radarFrameIdx.textContent = n ? `${n} frames` : "—";
    if (!n) {
      radarTimelineHint.textContent = "";
      return;
    }
    radarTimelineHint.textContent = nc
      ? `RainViewer timeline ≈ ${span} min total (past + short nowcast). This is not a full 12‑hour radar model—length depends on what RainViewer is publishing right now.`
      : `RainViewer timeline ≈ ${span} min (recent scans only). No nowcast frames right now—slide through history. For multi‑day tornado potential use Tor % / D2 / D3.`;
  }

  function setRadarFrame(index, opts) {
    if (!map || !map.getSource("radar")) return;
    const meta = radar.getFrameByIndex(index);
    if (!meta || !meta.frame) return;
    const url = radar.tileUrlTemplate(radar.getHost(), meta.frame.path, 4);
    map.getSource("radar").setTiles([url]);
    radarTimeLabel.textContent = radar.formatFrameLabel(meta.frame, meta.index);
    loopIndex = meta.index;
    if (!opts || !opts.skipSlider) {
      if (radarTimeSlider) radarTimeSlider.value = String(meta.index);
    }
  }

  function stopLoop() {
    if (loopTimer) {
      clearInterval(loopTimer);
      loopTimer = null;
    }
    btnLoop.classList.remove("active");
  }

  function startLoop() {
    stopLoop();
    const n = radar.frameCount();
    if (n < 2) return;
    let i = 0;
    setRadarFrame(i);
    btnLoop.classList.add("active");
    loopTimer = setInterval(() => {
      i += 1;
      if (i >= n) i = 0;
      setRadarFrame(i);
    }, 800);
  }

  async function initRadarLayer() {
    await radar.fetchRadarMeta();
    const latest = radar.getLatestFrame();
    if (!latest || !latest.path) throw new Error("RainViewer returned no radar frames");
    const template = radar.tileUrlTemplate(radar.getHost(), latest.path, 4);

    map.addSource("radar", {
      type: "raster",
      tiles: [template],
      tileSize: 256,
      maxzoom: 7,
      attribution: 'Radar © <a href="https://www.rainviewer.com/">RainViewer</a>',
    });

    map.addLayer(
      {
        id: "radar-layer",
        type: "raster",
        source: "radar",
        paint: {
          "raster-opacity": Number(radarOpacity.value) / 100,
          "raster-fade-duration": 0,
        },
      },
      "alerts-fill"
    );

    radarTimeLabel.textContent = radar.formatFrameLabel(latest, radar.frameCount() - 1);
    if (radarTimeSlider) {
      const n = radar.frameCount();
      radarTimeSlider.min = "0";
      radarTimeSlider.max = String(Math.max(0, n - 1));
      radarTimeSlider.value = String(Math.max(0, n - 1));
      radarTimeSlider.disabled = n <= 1;
    }
    syncRadarTimelineUi();
  }

  async function initOutlookLayer() {
    const raw = await fetchOutlookGeoJSON();
    const data = spc.flattenSpcPolygons(raw);
    const beforeId = map.getLayer("radar-layer") ? "radar-layer" : "alerts-fill";

    if (!map.getSource("outlook")) {
      map.addSource("outlook", { type: "geojson", data });
      map.addLayer(
        {
          id: "outlook-fill",
          type: "fill",
          source: "outlook",
          paint: {
            "fill-color": spc.fillColorMatchExpr(),
            "fill-outline-color": "rgba(0,0,0,0)",
          },
        },
        beforeId
      );
      map.addLayer(
        {
          id: "outlook-line",
          type: "line",
          source: "outlook",
          paint: {
            "line-color": spc.lineColorMatchExpr(),
            "line-width": 1.5,
          },
        },
        beforeId
      );
      map.setLayoutProperty("outlook-fill", "visibility", "none");
      map.setLayoutProperty("outlook-line", "visibility", "none");
    } else {
      map.getSource("outlook").setData(data);
    }
    outlookLoaded = true;
  }

  async function initTorProbLayer() {
    const raw = await fetchSpcOutlookFile("day1otlk_torn.nolyr.geojson");
    const data = spc.enrichTornadoFeatures(raw);
    const beforeId = "radar-layer";

    if (!map.getSource("tor")) {
      map.addSource("tor", { type: "geojson", data });
      map.addLayer(
        {
          id: "tor-fill",
          type: "fill",
          source: "tor",
          paint: {
            "fill-color": ["coalesce", ["get", "torFill"], "rgba(0,0,0,0)"],
            "fill-opacity": 0.45,
          },
        },
        beforeId
      );
      map.addLayer(
        {
          id: "tor-line",
          type: "line",
          source: "tor",
          paint: {
            "line-color": ["coalesce", ["get", "torLine"], "#888888"],
            "line-width": 1.2,
          },
        },
        beforeId
      );
      map.setLayoutProperty("tor-fill", "visibility", "none");
      map.setLayoutProperty("tor-line", "visibility", "none");
    } else {
      map.getSource("tor").setData(data);
    }
    torLoaded = true;
  }

  async function initDay2Layer() {
    const raw = await fetchSpcOutlookFile("day2otlk_cat.nolyr.geojson");
    const data = spc.flattenSpcPolygons(raw);
    const beforeId = "radar-layer";

    if (!map.getSource("day2")) {
      map.addSource("day2", { type: "geojson", data });
      map.addLayer(
        {
          id: "day2-fill",
          type: "fill",
          source: "day2",
          paint: {
            "fill-color": spc.fillColorMatchExpr(),
            "fill-outline-color": "rgba(0,0,0,0)",
          },
        },
        beforeId
      );
      map.addLayer(
        {
          id: "day2-line",
          type: "line",
          source: "day2",
          paint: {
            "line-color": spc.lineColorMatchExpr(),
            "line-width": 1.35,
          },
        },
        beforeId
      );
      map.setLayoutProperty("day2-fill", "visibility", "none");
      map.setLayoutProperty("day2-line", "visibility", "none");
    } else {
      map.getSource("day2").setData(data);
    }
    day2Loaded = true;
  }

  async function initDay3Layer() {
    const raw = await fetchSpcOutlookFile("day3otlk_cat.nolyr.geojson");
    const data = spc.flattenSpcPolygons(raw);
    const beforeId = "radar-layer";

    if (!map.getSource("day3")) {
      map.addSource("day3", { type: "geojson", data });
      map.addLayer(
        {
          id: "day3-fill",
          type: "fill",
          source: "day3",
          paint: {
            "fill-color": spc.fillColorMatchExpr(),
            "fill-outline-color": "rgba(0,0,0,0)",
          },
        },
        beforeId
      );
      map.addLayer(
        {
          id: "day3-line",
          type: "line",
          source: "day3",
          paint: {
            "line-color": spc.lineColorMatchExpr(),
            "line-width": 1.35,
          },
        },
        beforeId
      );
      map.setLayoutProperty("day3-fill", "visibility", "none");
      map.setLayoutProperty("day3-line", "visibility", "none");
    } else {
      map.getSource("day3").setData(data);
    }
    day3Loaded = true;
  }

  function mapReady() {
    if (!map) return false;
    if (typeof map.loaded === "function" && map.loaded()) return true;
    if (typeof map.isStyleLoaded === "function" && map.isStyleLoaded()) return true;
    return false;
  }

  function initMap() {
    if (typeof maplibregl === "undefined") {
      setStatus("MapLibre failed to load (check CDN / network).");
      return;
    }

    map = new maplibregl.Map({
      container: "map",
      style: CHASE_BASE_STYLE,
      center: [-98, 39],
      zoom: 4,
      maxZoom: 14,
      attributionControl: true,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

    map.on("error", (e) => {
      const msg = (e && e.error && e.error.message) || String(e && e.message) || "Map error";
      setStatus(msg);
    });

    map.on("load", async () => {
      try {
        fillRiskLegend();

        map.addSource("alerts", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });

        map.addLayer({
          id: "alerts-fill",
          type: "fill",
          source: "alerts",
          paint: {
            "fill-color": ["coalesce", ["get", "color"], "#888888"],
            "fill-opacity": 0.22,
          },
        });

        map.addLayer({
          id: "alerts-line",
          type: "line",
          source: "alerts",
          paint: {
            "line-color": ["coalesce", ["get", "color"], "#888888"],
            "line-width": 2.2,
          },
        });

        try {
          await initRadarLayer();
        } catch (e) {
          setStatus(`Radar failed: ${e.message}`);
        }

        await refreshAlerts();
        setInterval(refreshAlerts, 120000);

        map.on("click", (e) => {
          if (sheetIsOpen()) return;
          let hits = map.queryRenderedFeatures(e.point, { layers: ["alerts-fill", "alerts-line"] });
          if (hits.length) {
            const p = propsFromMapFeature(hits[0].properties);
            openSheet(p.event || "Alert", propsToHtml(p));
            return;
          }
          hits = map.queryRenderedFeatures(e.point, { layers: ["tor-fill", "tor-line"] });
          if (hits.length) {
            const p = propsFromMapFeature(hits[0].properties);
            openSheet("SPC tornado probability (Day 1)", spcPopupHtml(p));
            return;
          }
          hits = map.queryRenderedFeatures(e.point, { layers: ["day2-fill", "day2-line"] });
          if (hits.length) {
            const p = propsFromMapFeature(hits[0].properties);
            openSheet("SPC Day 2 outlook", spcPopupHtml(p));
            return;
          }
          hits = map.queryRenderedFeatures(e.point, { layers: ["day3-fill", "day3-line"] });
          if (hits.length) {
            const p = propsFromMapFeature(hits[0].properties);
            openSheet("SPC Day 3 outlook", spcPopupHtml(p));
            return;
          }
          hits = map.queryRenderedFeatures(e.point, { layers: ["outlook-fill", "outlook-line"] });
          if (hits.length) {
            const p = propsFromMapFeature(hits[0].properties);
            openSheet("SPC Day 1 outlook", spcPopupHtml(p));
            return;
          }
        });

        setStatus("Ready");
      } catch (e) {
        setStatus(`Init failed: ${e.message}`);
      }
    });

    const mapContainer = document.getElementById("map");
    wind = createWindOverlay(map, mapContainer);
    wind.setVisible(false);
  }

  function syncToggle(btn, on) {
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
  }

  function wireUi() {
    btnRadar.addEventListener("click", () => {
      if (!mapReady()) return;
      const on = !btnRadar.classList.contains("active");
      syncToggle(btnRadar, on);
      if (!on) stopLoop();
      if (map.getLayer("radar-layer")) {
        map.setLayoutProperty("radar-layer", "visibility", on ? "visible" : "none");
      }
      document.getElementById("radarPanel").style.display = on ? "block" : "none";
    });

    btnAlerts.addEventListener("click", () => {
      if (!mapReady()) return;
      const on = !btnAlerts.classList.contains("active");
      syncToggle(btnAlerts, on);
      if (map.getLayer("alerts-fill")) {
        map.setLayoutProperty("alerts-fill", "visibility", on ? "visible" : "none");
        map.setLayoutProperty("alerts-line", "visibility", on ? "visible" : "none");
      }
      alertList.classList.toggle("visible", on);
    });

    btnOutlook.addEventListener("click", async () => {
      if (!mapReady()) return;
      const on = !btnOutlook.classList.contains("active");
      syncToggle(btnOutlook, on);
      if (on && !outlookLoaded) {
        setStatus("Loading Day 1 outlook…");
        try {
          await initOutlookLayer();
          setStatus("Ready");
        } catch (e) {
          syncToggle(btnOutlook, false);
          setStatus(`D1 outlook failed: ${e.message}. Use node dev-server.mjs if CORS blocks.`);
          return;
        }
      }
      if (map.getLayer("outlook-fill")) {
        map.setLayoutProperty("outlook-fill", "visibility", on ? "visible" : "none");
        map.setLayoutProperty("outlook-line", "visibility", on ? "visible" : "none");
      }
    });

    btnWind.addEventListener("click", () => {
      if (!mapReady()) return;
      const on = !btnWind.classList.contains("active");
      syncToggle(btnWind, on);
      wind.setVisible(on);
    });

    btnChaser.addEventListener("click", () => {
      if (!mapReady()) return;
      chaserOnly = !chaserOnly;
      syncToggle(btnChaser, chaserOnly);
      applyAlertsToMap();
    });

    btnLocate.addEventListener("click", () => {
      if (!mapReady()) return;
      if (!navigator.geolocation) {
        setStatus("Geolocation not available");
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          map.flyTo({
            center: [pos.coords.longitude, pos.coords.latitude],
            zoom: Math.max(map.getZoom(), 7),
          });
        },
        () => setStatus("Location permission denied"),
        { enableHighAccuracy: true, timeout: 10000 }
      );
    });

    radarOpacity.addEventListener("input", () => {
      if (!mapReady()) return;
      opacityVal.textContent = `${radarOpacity.value}%`;
      if (map.getLayer("radar-layer")) {
        map.setPaintProperty("radar-layer", "raster-opacity", Number(radarOpacity.value) / 100);
      }
    });

    btnLoop.addEventListener("click", () => {
      if (!mapReady()) return;
      if (loopTimer) {
        stopLoop();
        setRadarFrame(radar.frameCount() - 1);
      } else {
        startLoop();
      }
    });

    if (radarTimeSlider) {
      radarTimeSlider.addEventListener("input", () => {
        if (!mapReady()) return;
        stopLoop();
        setRadarFrame(Number(radarTimeSlider.value), { skipSlider: true });
      });
    }

    btnTorProb.addEventListener("click", async () => {
      if (!mapReady()) return;
      const on = !btnTorProb.classList.contains("active");
      syncToggle(btnTorProb, on);
      if (on && !torLoaded) {
        setStatus("Loading tornado probabilities…");
        try {
          await initTorProbLayer();
          setStatus("Ready");
        } catch (e) {
          syncToggle(btnTorProb, false);
          setStatus(`Tor % failed: ${e.message}`);
          return;
        }
      }
      if (map.getLayer("tor-fill")) {
        map.setLayoutProperty("tor-fill", "visibility", on ? "visible" : "none");
        map.setLayoutProperty("tor-line", "visibility", on ? "visible" : "none");
      }
    });

    btnDay2.addEventListener("click", async () => {
      if (!mapReady()) return;
      const on = !btnDay2.classList.contains("active");
      syncToggle(btnDay2, on);
      if (on && !day2Loaded) {
        setStatus("Loading Day 2 outlook…");
        try {
          await initDay2Layer();
          setStatus("Ready");
        } catch (e) {
          syncToggle(btnDay2, false);
          setStatus(`Day 2 failed: ${e.message}`);
          return;
        }
      }
      if (map.getLayer("day2-fill")) {
        map.setLayoutProperty("day2-fill", "visibility", on ? "visible" : "none");
        map.setLayoutProperty("day2-line", "visibility", on ? "visible" : "none");
      }
    });

    btnDay3.addEventListener("click", async () => {
      if (!mapReady()) return;
      const on = !btnDay3.classList.contains("active");
      syncToggle(btnDay3, on);
      if (on && !day3Loaded) {
        setStatus("Loading Day 3 outlook…");
        try {
          await initDay3Layer();
          setStatus("Ready");
        } catch (e) {
          syncToggle(btnDay3, false);
          setStatus(`Day 3 failed: ${e.message}`);
          return;
        }
      }
      if (map.getLayer("day3-fill")) {
        map.setLayoutProperty("day3-fill", "visibility", on ? "visible" : "none");
        map.setLayoutProperty("day3-line", "visibility", on ? "visible" : "none");
      }
    });

    function onCloseSheet(ev) {
      ev.preventDefault();
      ev.stopPropagation();
      closeSheet();
    }

    sheetClose.addEventListener("click", onCloseSheet);
    sheetClose.addEventListener("pointerup", (e) => e.stopPropagation());
    sheetBackdrop.addEventListener("click", onCloseSheet);
    sheetBackdrop.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      closeSheet();
    });

    btnProfile.addEventListener("click", () => openProfileModal());
    profileClose.addEventListener("click", (e) => {
      e.preventDefault();
      closeProfileModal();
    });
    profileBackdrop.addEventListener("click", () => closeProfileModal());
    profileModal.addEventListener("click", (e) => {
      if (e.target === profileModal) closeProfileModal();
    });
    profileForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const displayName = profileName.value.trim();
      if (!displayName) return;
      saveProfileRecord({
        displayName,
        callsign: profileCallsign.value.trim(),
        vehicle: profileVehicle.value.trim(),
      });
      closeProfileModal();
    });
    profileClear.addEventListener("click", () => {
      clearProfileRecord();
      profileName.value = "";
      profileCallsign.value = "";
      profileVehicle.value = "";
      closeProfileModal();
    });

    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (profileModal.classList.contains("is-open")) {
        closeProfileModal();
        return;
      }
      if (sheetIsOpen()) closeSheet();
    });

    initRadarPanelDrag();
    applyProfileUi();
  }

  window.addEventListener("unhandledrejection", (ev) => {
    const m = ev.reason && ev.reason.message ? ev.reason.message : String(ev.reason);
    setStatus(`Error: ${m}`);
  });

  initMap();
  wireUi();
})();
