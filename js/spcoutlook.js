(function (global) {
  const SPC_DAY1_CAT_URL =
    "https://www.spc.noaa.gov/products/outlook/day1otlk_cat.nolyr.geojson";
  const SPC_DAY1_TORN_URL =
    "https://www.spc.noaa.gov/products/outlook/day1otlk_torn.nolyr.geojson";
  const SPC_DAY2_CAT_URL =
    "https://www.spc.noaa.gov/products/outlook/day2otlk_cat.nolyr.geojson";
  const SPC_DAY3_CAT_URL =
    "https://www.spc.noaa.gov/products/outlook/day3otlk_cat.nolyr.geojson";

  const DN = {
    GENERAL: 2,
    MRGL: 3,
    SLGT: 4,
    ENH: 5,
    MDT: 6,
    HIGH: 8,
  };

  const OUTLOOK_COLORS = {
    [DN.GENERAL]: { fill: "rgba(201, 204, 212, 0.35)", line: "#c9ccd4", label: "TSTM" },
    [DN.MRGL]: { fill: "rgba(115, 177, 114, 0.45)", line: "#5fa35e", label: "Marginal" },
    [DN.SLGT]: { fill: "rgba(255, 221, 0, 0.45)", line: "#ccb100", label: "Slight" },
    [DN.ENH]: { fill: "rgba(255, 170, 0, 0.5)", line: "#cc8800", label: "Enhanced" },
    [DN.MDT]: { fill: "rgba(255, 0, 0, 0.45)", line: "#cc0000", label: "Moderate" },
    [DN.HIGH]: { fill: "rgba(255, 0, 255, 0.45)", line: "#aa00aa", label: "High" },
  };

  /** SPC tornado probability DN → fill (when GeoJSON fill is empty). */
  const TORN_DN_FILL = {
    0: "rgba(0,0,0,0)",
    2: "rgba(255, 255, 120, 0.28)",
    5: "rgba(255, 235, 80, 0.34)",
    10: "rgba(255, 200, 60, 0.4)",
    15: "rgba(255, 160, 40, 0.42)",
    30: "rgba(255, 100, 30, 0.45)",
    45: "rgba(255, 50, 20, 0.48)",
    60: "rgba(220, 0, 40, 0.5)",
  };

  const TORN_DN_LINE = {
    2: "#b8b840",
    5: "#ccaa00",
    10: "#cc7700",
    15: "#cc5500",
    30: "#cc2200",
    45: "#aa0000",
    60: "#880018",
  };

  function flattenSpcPolygons(fc) {
    const features = [];
    for (const f of fc.features || []) {
      const g = f.geometry;
      if (!g) continue;
      if (g.type === "Polygon" || g.type === "MultiPolygon") {
        features.push(f);
      } else if (g.type === "GeometryCollection") {
        for (const sub of g.geometries || []) {
          if (sub && (sub.type === "Polygon" || sub.type === "MultiPolygon")) {
            features.push({ type: "Feature", properties: { ...f.properties }, geometry: sub });
          }
        }
      }
    }
    return { type: "FeatureCollection", features };
  }

  function enrichTornadoFeatures(fc) {
    const flat = flattenSpcPolygons(fc);
    for (const f of flat.features) {
      const fill = f.properties.fill;
      const stroke = f.properties.stroke;
      if (typeof fill === "string" && fill.length > 3 && fill[0] === "#") {
        f.properties.torFill = fill;
        f.properties.torLine =
          typeof stroke === "string" && stroke.length > 3 && stroke[0] === "#" ? stroke : "#666666";
      } else {
        const dn = Number(f.properties.DN);
        f.properties.torFill = TORN_DN_FILL[dn] || "rgba(180, 180, 180, 0.2)";
        f.properties.torLine = TORN_DN_LINE[dn] || "#777777";
      }
    }
    return flat;
  }

  async function fetchDay1Categorical() {
    const res = await fetch(SPC_DAY1_CAT_URL, { mode: "cors" });
    if (!res.ok) throw new Error(`SPC Day1 cat ${res.status}`);
    return res.json();
  }

  async function fetchDay1Tornado() {
    const res = await fetch(SPC_DAY1_TORN_URL, { mode: "cors" });
    if (!res.ok) throw new Error(`SPC Day1 tor ${res.status}`);
    return res.json();
  }

  async function fetchDay2Categorical() {
    const res = await fetch(SPC_DAY2_CAT_URL, { mode: "cors" });
    if (!res.ok) throw new Error(`SPC Day2 cat ${res.status}`);
    return res.json();
  }

  async function fetchDay3Categorical() {
    const res = await fetch(SPC_DAY3_CAT_URL, { mode: "cors" });
    if (!res.ok) throw new Error(`SPC Day3 cat ${res.status}`);
    return res.json();
  }

  function fillColorMatchExpr() {
    return [
      "match",
      ["to-number", ["coalesce", ["get", "DN"], -1]],
      DN.GENERAL,
      OUTLOOK_COLORS[DN.GENERAL].fill,
      DN.MRGL,
      OUTLOOK_COLORS[DN.MRGL].fill,
      DN.SLGT,
      OUTLOOK_COLORS[DN.SLGT].fill,
      DN.ENH,
      OUTLOOK_COLORS[DN.ENH].fill,
      DN.MDT,
      OUTLOOK_COLORS[DN.MDT].fill,
      DN.HIGH,
      OUTLOOK_COLORS[DN.HIGH].fill,
      "rgba(0,0,0,0)",
    ];
  }

  function lineColorMatchExpr() {
    return [
      "match",
      ["to-number", ["coalesce", ["get", "DN"], -1]],
      DN.GENERAL,
      OUTLOOK_COLORS[DN.GENERAL].line,
      DN.MRGL,
      OUTLOOK_COLORS[DN.MRGL].line,
      DN.SLGT,
      OUTLOOK_COLORS[DN.SLGT].line,
      DN.ENH,
      OUTLOOK_COLORS[DN.ENH].line,
      DN.MDT,
      OUTLOOK_COLORS[DN.MDT].line,
      DN.HIGH,
      OUTLOOK_COLORS[DN.HIGH].line,
      "rgba(0,0,0,0)",
    ];
  }

  function legendItems() {
    return [
      OUTLOOK_COLORS[DN.MRGL],
      OUTLOOK_COLORS[DN.SLGT],
      OUTLOOK_COLORS[DN.ENH],
      OUTLOOK_COLORS[DN.MDT],
      OUTLOOK_COLORS[DN.HIGH],
      OUTLOOK_COLORS[DN.GENERAL],
    ];
  }

  global.ChaseRadar = global.ChaseRadar || {};
  global.ChaseRadar.spcOutlook = {
    SPC_DAY1_CAT_URL,
    SPC_DAY1_TORN_URL,
    SPC_DAY2_CAT_URL,
    SPC_DAY3_CAT_URL,
    fetchDay1Categorical,
    fetchDay1Tornado,
    fetchDay2Categorical,
    fetchDay3Categorical,
    flattenSpcPolygons,
    enrichTornadoFeatures,
    fillColorMatchExpr,
    lineColorMatchExpr,
    legendItems,
  };
})(typeof window !== "undefined" ? window : globalThis);
