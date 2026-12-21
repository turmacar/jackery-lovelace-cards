/**
 * Jackery Energy Stats Card - Daily energy totals (solar, home, grid,
 * discharge), proportional source balance bar, carbon reduction metrics,
 * and grid outage/cutoff summary for the Smart Transfer Switch.
 *
 * Complements the REST statistics endpoints added in
 * turmacar/jackery-homeassistant#6 (/v1/device/stat/today,
 * /v1/device/stat/carbon, and /v1/device/stat/cutoff).
 */

class JackeryEnergyStatsCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config = {};
    this._hass = null;
    this._hasRendered = false;
  }

  setConfig(config) {
    this._config = config || {};
    this._hasRendered = false;
    if (this._hass) this._render();
  }

  set hass(hass) {
    const prev = this._hass;
    this._hass = hass;
    if (!this._hasRendered || this._watchedStatesChanged(prev, hass)) {
      this._render();
    }
  }

  static getStubConfig() {
    return {};
  }

  // -- Entity discovery -----------------------------------------------------

  _findEntity(suffix, domain = "sensor") {
    if (!this._hass) return null;
    const prefix = `${domain}.`;
    return (
      Object.keys(this._hass.states).find(
        (k) => k.startsWith(prefix) && k.endsWith(suffix)
      ) || null
    );
  }

  _getDevicePrefix() {
    if (this._config.device_prefix) return this._config.device_prefix;
    for (const suffix of [
      "_home_consumption_today",
      "_solar_generation_today",
      "_grid_consumption_today",
      "_discharging_today",
    ]) {
      const match = this._findEntity(suffix, "sensor");
      if (match) {
        return match.slice("sensor.".length, -suffix.length);
      }
    }
    return null;
  }

  _resolve(configKey, suffix) {
    if (this._config[configKey]) return this._config[configKey];
    const prefix = this._getDevicePrefix();
    if (prefix) {
      const candidate = `sensor.${prefix}${suffix}`;
      if (this._hass?.states[candidate]) return candidate;
    }
    return this._findEntity(suffix, "sensor");
  }

  _entityMap() {
    return {
      solar: this._resolve("solar_entity", "_solar_generation_today"),
      home: this._resolve("home_entity", "_home_consumption_today"),
      grid: this._resolve("grid_entity", "_grid_consumption_today"),
      discharge: this._resolve("discharge_entity", "_discharging_today"),
      co2: this._resolve("co2_entity", "_co2_reduction"),
      coal: this._resolve("coal_entity", "_coal_saved"),
      trees: this._resolve("trees_entity", "_trees_equivalent"),
      carbonSolar: this._resolve("carbon_solar_entity", "_carbon_solar_generation"),
      cutoffCount: this._resolve("cutoff_count_entity", "_grid_outages_today"),
      cutoffDuration: this._resolve(
        "cutoff_duration_entity",
        "_grid_outage_duration_today"
      ),
    };
  }

  // -- State helpers --------------------------------------------------------

  _state(entityId) {
    if (!entityId) return null;
    const s = this._hass?.states[entityId];
    if (!s || s.state === "unavailable" || s.state === "unknown") return null;
    return s;
  }

  _num(entityId) {
    const s = this._state(entityId);
    if (!s) return null;
    const n = parseFloat(s.state);
    return Number.isNaN(n) ? null : n;
  }

  _watchedStatesChanged(prev, curr) {
    if (!prev) return true;
    const map = this._entityMap();
    return Object.values(map).some(
      (id) => id && prev.states[id] !== curr.states[id]
    );
  }

  // -- Formatting helpers ---------------------------------------------------

  _fmtEnergy(val, entityId) {
    if (val === null) return "\u2014";
    const unit = this._state(entityId)?.attributes?.unit_of_measurement || "Wh";
    if (unit === "Wh" && val >= 1000) {
      return `${(val / 1000).toFixed(2)} kWh`;
    }
    if (unit === "kWh") {
      return `${val.toFixed(2)} kWh`;
    }
    return `${Math.round(val)} ${unit}`;
  }

  _toWh(val, entityId) {
    if (val === null || val < 0) return 0;
    const unit = this._state(entityId)?.attributes?.unit_of_measurement || "Wh";
    return unit === "kWh" ? val * 1000 : val;
  }

  _fmtDuration(seconds) {
    if (seconds === null) return null;
    const total = Math.max(0, Math.round(seconds));
    if (total === 0) return "0m";
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) return `${h}h ${m}m`;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
  }

  _fmtNumber(val, decimals = 1, unit = "") {
    if (val === null) return "\u2014";
    const formatted = Number.isInteger(val) ? String(val) : val.toFixed(decimals);
    return unit ? `${formatted} ${unit}` : formatted;
  }

  // -- Render ---------------------------------------------------------------

  _renderTile(icon, label, value, accent) {
    return `
      <div class="tile">
        <div class="tile-header">
          <ha-icon icon="${icon}" style="color: ${accent};"></ha-icon>
          <span>${label}</span>
        </div>
        <div class="tile-value">${value}</div>
      </div>
    `;
  }

  _render() {
    this._hasRendered = true;
    const title = this._config.title || "Energy Summary";
    const periodLabel = this._config.period_label || "Today";
    const map = this._entityMap();

    const solar = this._num(map.solar);
    const home = this._num(map.home);
    const grid = this._num(map.grid);
    const discharge = this._num(map.discharge);

    const co2 = this._num(map.co2);
    const coal = this._num(map.coal);
    const trees = this._num(map.trees);
    const carbonSolar = this._num(map.carbonSolar);

    const cutoffCount = this._num(map.cutoffCount);
    const cutoffDur = this._num(map.cutoffDuration);

    const hasToday =
      solar !== null || home !== null || grid !== null || discharge !== null;
    const hasCarbon =
      co2 !== null || coal !== null || trees !== null || carbonSolar !== null;
    const hasCutoff = cutoffCount !== null || cutoffDur !== null;

    const solarWh = this._toWh(solar, map.solar);
    const dischargeWh = this._toWh(discharge, map.discharge);
    const gridWh = this._toWh(grid, map.grid);
    const supplyTotal = solarWh + dischargeWh + gridWh;

    const solarPct = supplyTotal > 0 ? (solarWh / supplyTotal) * 100 : 0;
    const dischargePct = supplyTotal > 0 ? (dischargeWh / supplyTotal) * 100 : 0;
    const gridPct = supplyTotal > 0 ? (gridWh / supplyTotal) * 100 : 0;

    const outageClass = cutoffCount && cutoffCount > 0 ? "outage-warn" : "outage-ok";
    const outageLabel =
      cutoffCount === null
        ? "Outages"
        : `${Math.round(cutoffCount)} outage${Math.round(cutoffCount) === 1 ? "" : "s"}`;
    const outageDurStr = this._fmtDuration(cutoffDur);

    const emptyNotice =
      !hasToday && !hasCarbon && !hasCutoff
        ? `<div class="empty">No Jackery energy statistics entities found. Configure <code>device_prefix</code> or individual entity IDs.</div>`
        : "";

    const todaySection = hasToday
      ? `
        <div class="grid">
          ${this._renderTile("mdi:solar-power", `Solar ${periodLabel}`, this._fmtEnergy(solar, map.solar), "#f59e0b")}
          ${this._renderTile("mdi:home-lightning-bolt", `Home ${periodLabel}`, this._fmtEnergy(home, map.home), "#3b82f6")}
          ${this._renderTile("mdi:transmission-tower", `Grid ${periodLabel}`, this._fmtEnergy(grid, map.grid), "#8b5cf6")}
          ${this._renderTile("mdi:battery-arrow-down", "Discharging", this._fmtEnergy(discharge, map.discharge), "#10b981")}
        </div>
        ${
          supplyTotal > 0
            ? `
          <div class="balance-wrap">
            <div class="balance-label">Source Mix (${periodLabel})</div>
            <div class="balance-bar">
              <div class="seg-solar" style="width:${solarPct.toFixed(1)}%" title="Solar ${solarPct.toFixed(1)}%"></div>
              <div class="seg-discharge" style="width:${dischargePct.toFixed(1)}%" title="Battery ${dischargePct.toFixed(1)}%"></div>
              <div class="seg-grid" style="width:${gridPct.toFixed(1)}%" title="Grid ${gridPct.toFixed(1)}%"></div>
            </div>
            <div class="legend">
              <span><i class="dot seg-solar"></i>Solar ${solarPct.toFixed(0)}%</span>
              <span><i class="dot seg-discharge"></i>Battery ${dischargePct.toFixed(0)}%</span>
              <span><i class="dot seg-grid"></i>Grid ${gridPct.toFixed(0)}%</span>
            </div>
          </div>
        `
            : ""
        }
      `
      : "";

    const carbonSection = hasCarbon
      ? `
        <div class="section">
          <div class="section-title">
            <ha-icon icon="mdi:leaf"></ha-icon>
            Carbon Reduction
          </div>
          <div class="chips">
            ${co2 !== null ? `<div class="chip"><ha-icon icon="mdi:molecule-co2"></ha-icon>${this._fmtNumber(co2, 1, "kg")}</div>` : ""}
            ${coal !== null ? `<div class="chip"><ha-icon icon="mdi:fire"></ha-icon>${this._fmtNumber(coal, 1, "kg")} coal</div>` : ""}
            ${trees !== null ? `<div class="chip"><ha-icon icon="mdi:tree"></ha-icon>${this._fmtNumber(trees, 2)} trees</div>` : ""}
            ${carbonSolar !== null ? `<div class="chip"><ha-icon icon="mdi:solar-power"></ha-icon>${this._fmtNumber(carbonSolar, 1, "kWh")}</div>` : ""}
          </div>
        </div>
      `
      : "";

    const cutoffBadge = hasCutoff
      ? `
        <div class="outage-chip ${outageClass}">
          <ha-icon icon="${cutoffCount && cutoffCount > 0 ? "mdi:transmission-tower-off" : "mdi:check-circle-outline"}"></ha-icon>
          <span>${outageLabel}${outageDurStr ? ` · ${outageDurStr}` : ""}</span>
        </div>
      `
      : "";

    this.shadowRoot.innerHTML = `
      <style>
        ha-card {
          padding: 16px;
        }
        .header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          margin-bottom: 12px;
        }
        .header h2 {
          margin: 0;
          font-size: 16px;
          font-weight: 500;
          color: var(--primary-text-color);
        }
        .grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
        }
        .tile {
          background: var(--secondary-background-color, rgba(127, 127, 127, 0.08));
          border-radius: 10px;
          padding: 10px 12px;
        }
        .tile-header {
          display: flex;
          align-items: center;
          gap: 6px;
          font-size: 12px;
          color: var(--secondary-text-color);
          margin-bottom: 4px;
        }
        .tile-header ha-icon {
          --mdc-icon-size: 16px;
        }
        .tile-value {
          font-size: 18px;
          font-weight: 600;
          color: var(--primary-text-color);
        }
        .balance-wrap {
          margin-top: 12px;
        }
        .balance-label {
          font-size: 11px;
          color: var(--secondary-text-color);
          margin-bottom: 4px;
        }
        .balance-bar {
          display: flex;
          height: 8px;
          border-radius: 999px;
          overflow: hidden;
          background: var(--divider-color, rgba(127, 127, 127, 0.2));
        }
        .seg-solar { background: #f59e0b; }
        .seg-discharge { background: #10b981; }
        .seg-grid { background: #8b5cf6; }
        .legend {
          display: flex;
          flex-wrap: wrap;
          gap: 12px;
          margin-top: 6px;
          font-size: 11px;
          color: var(--secondary-text-color);
        }
        .legend span {
          display: inline-flex;
          align-items: center;
          gap: 4px;
        }
        .dot {
          display: inline-block;
          width: 8px;
          height: 8px;
          border-radius: 50%;
        }
        .section {
          margin-top: 14px;
          padding-top: 12px;
          border-top: 1px solid var(--divider-color, rgba(127, 127, 127, 0.2));
        }
        .section-title {
          display: flex;
          align-items: center;
          gap: 6px;
          font-size: 12px;
          font-weight: 500;
          color: var(--secondary-text-color);
          margin-bottom: 8px;
        }
        .section-title ha-icon {
          --mdc-icon-size: 15px;
          color: #10b981;
        }
        .chips {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }
        .chip {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          font-size: 12px;
          padding: 4px 10px;
          border-radius: 999px;
          background: var(--secondary-background-color, rgba(127, 127, 127, 0.08));
          color: var(--primary-text-color);
        }
        .chip ha-icon {
          --mdc-icon-size: 14px;
          color: var(--secondary-text-color);
        }
        .outage-chip {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          font-size: 11px;
          font-weight: 500;
          padding: 3px 9px;
          border-radius: 999px;
        }
        .outage-chip ha-icon {
          --mdc-icon-size: 14px;
        }
        .outage-ok {
          background: rgba(16, 185, 129, 0.14);
          color: #10b981;
        }
        .outage-warn {
          background: rgba(245, 158, 11, 0.18);
          color: #f59e0b;
        }
        .empty {
          font-size: 13px;
          color: var(--secondary-text-color);
          line-height: 1.4;
        }
      </style>
      <ha-card>
        <div class="header">
          <h2>${title}</h2>
          ${cutoffBadge}
        </div>
        ${emptyNotice}
        ${todaySection}
        ${carbonSection}
      </ha-card>
    `;
  }

  getCardSize() {
    return 4;
  }

  getGridOptions() {
    return {
      columns: "full",
      min_columns: 6,
    };
  }
}

if (!customElements.get("jackery-energy-stats-card")) {
  customElements.define("jackery-energy-stats-card", JackeryEnergyStatsCard);
}

window.customCards = window.customCards || [];
window.customCards.push({
  type: "jackery-energy-stats-card",
  name: "Jackery Energy Stats",
  description:
    "Daily energy totals, source mix, carbon reduction, and grid outage summary",
});
