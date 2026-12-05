import { LitElement, css, html } from "lit";
import { property, state } from "lit/decorators.js";
import type { HomeAssistant } from "../../shared/ha-types";
import type { AudioEqCardConfig, EqBandConfig } from "./types";

export class AudioEqCardEditor extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;
  @state() private _config: AudioEqCardConfig = { type: "custom:audio-eq-card" };

  public setConfig(config: AudioEqCardConfig): void {
    this._config = { ...config };
  }

  private _emit(next: AudioEqCardConfig): void {
    this._config = next;
    this.dispatchEvent(
      new CustomEvent("config-changed", {
        detail: { config: next },
        bubbles: true,
        composed: true,
      })
    );
  }

  private _setString(key: keyof AudioEqCardConfig, value: string): void {
    const next = { ...this._config };
    const trimmed = value.trim();
    if (trimmed) {
      next[key] = trimmed;
    } else {
      delete next[key];
    }
    this._emit(next);
  }

  private _setBool(key: keyof AudioEqCardConfig, checked: boolean): void {
    this._emit({ ...this._config, [key]: checked });
  }

  private _getEntitiesByDomain(domain: string): Array<{ id: string; label: string }> {
    if (!this.hass) return [];
    return Object.values(this.hass.states)
      .filter((st) => st.entity_id.startsWith(`${domain}.`))
      .map((st) => ({
        id: st.entity_id,
        label:
          typeof st.attributes?.friendly_name === "string"
            ? `${st.attributes.friendly_name} (${st.entity_id})`
            : st.entity_id,
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }

  private _normalizedBands(): EqBandConfig[] {
    if (!Array.isArray(this._config.bands)) return [];
    return this._config.bands.map((b) => (typeof b === "string" ? { entity: b } : { ...b }));
  }

  private _updateBand(index: number, patch: Partial<EqBandConfig>): void {
    const bands = this._normalizedBands();
    bands[index] = { ...bands[index], ...patch };
    this._emit({ ...this._config, bands });
  }

  private _addBand(): void {
    const bands = this._normalizedBands();
    bands.push({ entity: "", label: "" });
    this._emit({ ...this._config, bands });
  }

  private _removeBand(index: number): void {
    const bands = this._normalizedBands();
    bands.splice(index, 1);
    const next = { ...this._config };
    if (bands.length > 0) {
      next.bands = bands;
    } else {
      delete next.bands;
    }
    this._emit(next);
  }

  protected render() {
    const mediaPlayers = this._getEntitiesByDomain("media_player");
    const numbers = this._getEntitiesByDomain("number");
    const switches = this._getEntitiesByDomain("switch");
    const selects = this._getEntitiesByDomain("select");
    const buttons = this._getEntitiesByDomain("button");
    const bands = this._normalizedBands();

    return html`
      <div class="editor">
        <div class="field">
          <label for="eq-entity">Zone Media Player (auto-discovers Triad AMS DSP)</label>
          <select
            id="eq-entity"
            .value=${this._config.entity ?? ""}
            @change=${(e: Event) =>
              this._setString("entity", (e.target as HTMLSelectElement).value)}
          >
            <option value="">— Manual entities only —</option>
            ${mediaPlayers.map(
              (mp) =>
                html`<option value="${mp.id}" ?selected=${this._config.entity === mp.id}>
                  ${mp.label}
                </option>`
            )}
          </select>
        </div>

        <div class="field">
          <label for="eq-title">Card Title (optional)</label>
          <input
            id="eq-title"
            type="text"
            placeholder="Auto from zone name"
            .value=${this._config.title ?? ""}
            @change=${(e: Event) =>
              this._setString("title", (e.target as HTMLInputElement).value)}
          />
        </div>

        <div class="toggles">
          ${this._renderToggle("show_zone_selector", "Show zone switcher", true)}
          ${this._renderToggle("show_curve", "Show EQ curve", true)}
          ${this._renderToggle("show_tone", "Show Bass / Treble / Balance", true)}
          ${this._renderToggle("show_dsp_controls", "Show Loudness / Mode / Max Vol", true)}
          ${this._renderToggle("show_input_gain", "Show active Input Gain", true)}
          ${this._renderToggle("show_all_input_gains", "Show all Input Gains", false)}
          ${this._renderToggle("live_update", "Live updates while dragging", false)}
          ${this._renderToggle("compact", "Compact layout", false)}
          ${this._renderToggle("show_disabled_hint", "Show disabled-entities hint", true)}
        </div>

        <details class="advanced">
          <summary>Manual entity overrides (for non-Triad amps or custom layouts)</summary>
          <div class="advanced-body">
            ${this._renderEntitySelect("bass", "Bass", numbers)}
            ${this._renderEntitySelect("treble", "Treble", numbers)}
            ${this._renderEntitySelect("balance", "Balance", numbers)}
            ${this._renderEntitySelect("loudness", "Loudness", switches)}
            ${this._renderEntitySelect("output_mode", "Output Mode", selects)}
            ${this._renderEntitySelect("max_volume", "Max Volume", numbers)}
            ${this._renderEntitySelect("input_gain", "Input Gain", numbers)}
            ${this._renderEntitySelect("reset_eq", "Reset EQ", buttons)}

            <div class="bands-editor">
              <div class="bands-head">
                <span>Custom EQ Bands</span>
                <button type="button" class="small-btn" @click=${this._addBand}>+ Add Band</button>
              </div>
              ${bands.map(
                (band, idx) => html`
                  <div class="band-row">
                    <select
                      .value=${band.entity}
                      @change=${(e: Event) =>
                        this._updateBand(idx, {
                          entity: (e.target as HTMLSelectElement).value,
                        })}
                    >
                      <option value="">Select number entity…</option>
                      ${numbers.map(
                        (n) =>
                          html`<option value="${n.id}" ?selected=${band.entity === n.id}>
                            ${n.label}
                          </option>`
                      )}
                    </select>
                    <input
                      type="text"
                      placeholder="Label (e.g. 63 Hz)"
                      .value=${band.label ?? ""}
                      @change=${(e: Event) =>
                        this._updateBand(idx, {
                          label: (e.target as HTMLInputElement).value,
                        })}
                    />
                    <button
                      type="button"
                      class="small-btn danger"
                      @click=${() => this._removeBand(idx)}
                      aria-label="Remove band"
                    >
                      ×
                    </button>
                  </div>
                `
              )}
            </div>
          </div>
        </details>
      </div>
    `;
  }

  private _renderToggle(key: keyof AudioEqCardConfig, label: string, defaultVal: boolean) {
    const val = typeof this._config[key] === "boolean" ? (this._config[key] as boolean) : defaultVal;
    return html`
      <label class="toggle-item">
        <input
          type="checkbox"
          .checked=${val}
          @change=${(e: Event) =>
            this._setBool(key, (e.target as HTMLInputElement).checked)}
        />
        <span>${label}</span>
      </label>
    `;
  }

  private _renderEntitySelect(
    key: keyof AudioEqCardConfig,
    label: string,
    options: Array<{ id: string; label: string }>
  ) {
    const current = typeof this._config[key] === "string" ? (this._config[key] as string) : "";
    return html`
      <div class="field">
        <label>${label}</label>
        <select
          .value=${current}
          @change=${(e: Event) =>
            this._setString(key, (e.target as HTMLSelectElement).value)}
        >
          <option value="">Auto / None</option>
          ${options.map(
            (opt) =>
              html`<option value="${opt.id}" ?selected=${current === opt.id}>
                ${opt.label}
              </option>`
          )}
        </select>
      </div>
    `;
  }

  static styles = css`
    .editor {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 8px 0;
      color: var(--primary-text-color, #212121);
      font-size: 0.88rem;
    }

    .field {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    label {
      font-size: 0.8rem;
      font-weight: 500;
      color: var(--secondary-text-color, #727272);
    }

    input[type="text"],
    select {
      width: 100%;
      box-sizing: border-box;
      padding: 8px 10px;
      border-radius: 6px;
      border: 1px solid var(--divider-color, rgba(127, 127, 127, 0.35));
      background: var(--card-background-color, #fff);
      color: var(--primary-text-color, #212121);
      font-size: 0.86rem;
    }

    .toggles {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
      gap: 8px;
    }

    .toggle-item {
      display: flex;
      align-items: center;
      gap: 8px;
      color: var(--primary-text-color);
      font-size: 0.84rem;
      cursor: pointer;
    }

    .advanced {
      border: 1px solid var(--divider-color, rgba(127, 127, 127, 0.25));
      border-radius: 8px;
      padding: 8px 10px;
    }

    .advanced summary {
      cursor: pointer;
      font-weight: 500;
      font-size: 0.84rem;
    }

    .advanced-body {
      margin-top: 10px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .bands-editor {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .bands-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 0.8rem;
      font-weight: 600;
    }

    .band-row {
      display: grid;
      grid-template-columns: 1fr 120px auto;
      gap: 6px;
      align-items: center;
    }

    .small-btn {
      border: 1px solid var(--divider-color, rgba(127, 127, 127, 0.35));
      background: transparent;
      color: var(--primary-text-color);
      border-radius: 6px;
      padding: 5px 10px;
      font-size: 0.8rem;
      cursor: pointer;
    }

    .small-btn.danger {
      color: var(--error-color, #db4437);
    }
  `;
}
