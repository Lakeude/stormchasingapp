(function (global) {
  const OM = "https://api.open-meteo.com/v1/forecast";
  const MAX_POINTS = 16;
  const MIN_LEN = 14;
  const MAX_LEN = 32;

  function motionDirectionDegreesFromMetFrom(fromDeg) {
    return (Number(fromDeg) + 180) % 360;
  }

  function createWindOverlay(map, mapContainer) {
    const canvas = document.createElement("canvas");
    canvas.id = "wind-canvas";
    mapContainer.appendChild(canvas);
    const ctx = canvas.getContext("2d");

    let debounceTimer = null;
    /** @type {{ lats: number[], lons: number[], speeds: any[], dirs: any[] } | null} */
    let lastData = null;
    let visible = false;
    let rafMove = null;

    function resize() {
      const rect = mapContainer.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.floor(rect.width * dpr);
      canvas.height = Math.floor(rect.height * dpr);
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    resize();
    window.addEventListener("resize", resize);
    map.on("resize", () => {
      resize();
      draw();
    });

    function gridSize() {
      return { cols: 4, rows: 4 };
    }

    /**
     * Fixed geographic coordinates for each sample (must not be recomputed from viewport).
     */
    function buildGrid(bounds, cols, rows) {
      const w = bounds.getWest();
      const e = bounds.getEast();
      const s = bounds.getSouth();
      const n = bounds.getNorth();
      const lats = [];
      const lons = [];
      const latStr = [];
      const lonStr = [];
      for (let r = 0; r < rows; r++) {
        const lat = s + ((n - s) * (r + 0.5)) / rows;
        for (let c = 0; c < cols; c++) {
          const lon = w + ((e - w) * (c + 0.5)) / cols;
          lats.push(lat);
          lons.push(lon);
          latStr.push(lat.toFixed(4));
          lonStr.push(lon.toFixed(4));
        }
      }
      return {
        lats,
        lons,
        latsParam: latStr.join(","),
        lonsParam: lonStr.join(","),
        count: lats.length,
      };
    }

    async function fetchWind(bounds) {
      let { cols, rows } = gridSize();
      while (cols * rows > MAX_POINTS) {
        if (cols > rows) cols--;
        else rows--;
      }
      const grid = buildGrid(bounds, cols, rows);
      const url = `${OM}?latitude=${grid.latsParam}&longitude=${grid.lonsParam}&current=wind_speed_10m,wind_direction_10m&wind_speed_unit=mph&temperature_unit=fahrenheit`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
      const payload = await res.json();
      if (payload && !Array.isArray(payload) && payload.error) {
        throw new Error(String(payload.reason || payload.error));
      }
      const points = Array.isArray(payload) ? payload : [payload];
      const speeds = points.map((p) => p.current && p.current.wind_speed_10m);
      const dirs = points.map((p) => p.current && p.current.wind_direction_10m);
      const n = Math.min(grid.count, speeds.length, dirs.length);
      return {
        lats: grid.lats.slice(0, n),
        lons: grid.lons.slice(0, n),
        speeds: speeds.slice(0, n),
        dirs: dirs.slice(0, n),
      };
    }

    function drawArrowhead(x0, y0, x1, y1, size) {
      const ang = Math.atan2(y1 - y0, x1 - x0);
      const a1 = ang + Math.PI * 0.8;
      const a2 = ang - Math.PI * 0.8;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 + Math.cos(a1) * size, y1 + Math.sin(a1) * size);
      ctx.lineTo(x1 + Math.cos(a2) * size, y1 + Math.sin(a2) * size);
      ctx.closePath();
      ctx.fill();
    }

    function draw() {
      if (!visible || !lastData) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        return;
      }
      const rect = mapContainer.getBoundingClientRect();
      ctx.clearRect(0, 0, rect.width, rect.height);
      const { lats, lons, speeds, dirs } = lastData;
      if (!lats || !lons || !speeds || !dirs) return;
      const nPts = Math.min(lats.length, lons.length, speeds.length, dirs.length);

      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.lineWidth = 1.35;

      for (let k = 0; k < nPts; k++) {
        const lat = lats[k];
        const lon = lons[k];
        const spd = speeds[k];
        const dirFrom = dirs[k];
        if (spd == null || dirFrom == null) continue;

        const p = map.project([lon, lat]);
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;

        const toDeg = motionDirectionDegreesFromMetFrom(dirFrom);
        const toRad = (toDeg * Math.PI) / 180;
        const t = Math.min(1, Math.max(0, (spd - 5) / 35));
        const len = MIN_LEN + t * (MAX_LEN - MIN_LEN);
        const alpha = 0.28 + t * 0.35;

        const dx = Math.sin(toRad) * len;
        const dy = -Math.cos(toRad) * len;
        const x1 = p.x + dx;
        const y1 = p.y + dy;

        ctx.strokeStyle = `rgba(160, 210, 255, ${alpha + 0.15})`;
        ctx.fillStyle = `rgba(160, 210, 255, ${alpha + 0.2})`;

        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(x1, y1);
        ctx.stroke();

        drawArrowhead(p.x, p.y, x1, y1, 5);
      }
    }

    function scheduleDrawOnMove() {
      if (!visible) return;
      if (rafMove != null) return;
      rafMove = requestAnimationFrame(() => {
        rafMove = null;
        draw();
      });
    }

    map.on("move", scheduleDrawOnMove);
    map.on("zoom", scheduleDrawOnMove);

    function scheduleFetch() {
      if (!visible) return;
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(async () => {
        try {
          lastData = await fetchWind(map.getBounds());
          draw();
        } catch {
          lastData = null;
          draw();
        }
      }, 650);
    }

    map.on("moveend", scheduleFetch);
    map.on("zoomend", scheduleFetch);
    map.on("render", () => {
      if (visible) draw();
    });

    return {
      setVisible(v) {
        visible = v;
        canvas.style.display = v ? "block" : "none";
        if (v) scheduleFetch();
        else {
          lastData = null;
          draw();
        }
      },
      redraw: draw,
      destroy() {
        window.removeEventListener("resize", resize);
        canvas.remove();
      },
    };
  }

  global.ChaseRadar = global.ChaseRadar || {};
  global.ChaseRadar.createWindOverlay = createWindOverlay;
})(typeof window !== "undefined" ? window : globalThis);
