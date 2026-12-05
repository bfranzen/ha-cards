import { LitElement, css, html, nothing, svg } from "lit";
import { property, state } from "lit/decorators.js";
import type {
  HomeAssistant,
  LovelaceGridOptions,
} from "../../shared/ha-types";
import {
  buildEqCurve,
  clamp,
  formatBalanceValue,
  formatNumberValue,
  resolveAudioEqModel,
  snapToStep,
} from "./discovery";
import type {
  AudioEqCardConfig,
  ResolvedAudioEqModel,
  ResolvedButtonControl,
  ResolvedNumberControl,
  ResolvedSelectControl,
  ResolvedSwitchControl,
} from "./types";

const LIVE_THROTTLE_MS = 180;
const OPTIMISTIC_HOLD_MS = 1800;
const RESET_ARM_MS = 4000;

interface DragSession {
  entityId: string;
  control: ResolvedNumberControl;
  orientation: "vertical" | "horizontal";
  trackEl: HTMLElement;
  pointerId: number;
  lastSentAt: number;
  lastSentValue: number | null;
}

export class AudioEqCard extends LitElement {
  @property({ attribute: false }) public hass?: HomeAssistant;
  @state() private _config?: AudioEqCardConfig;
  @state() private _selectedChannel: number | null = null;
  @state() private _draftValues: Record<string, number> = {};
  @state() private _resetArmed = false;

  private _drag: DragSession | null = null;
  private _optimisticTimers = new Map<string, number>();
  private _resetTimer: number | null = null;
  private _lastTapTime = new Map<string, number>();

  public static getConfigElement(): HTMLElement {
    return document.createElement("audio-eq-card-editor");
  }

  public static getStubConfig(hass?: HomeAssistant): AudioEqCardConfig {
    if (hass) {
      // Prefer a Triad AMS media_player if present in the user's HA instance.
      const states = Object.values(hass.states);
      const triadMp = states.find(
        (st) =>
          st.entity_id.startsWith("media_player.") &&
          typeof st.attributes?.output_channel === "number"
      );
      if (triadMp) {
        return {
          type: "custom:audio-eq-card",
          entity: triadMp.entity_id,
          show_zone_selector: true,
        };
      }
      const anyMp = states.find((st) => st.entity_id.startsWith("media_player."));
      if (anyMp) {
        return {
          type: "custom:audio-eq-card",
          entity: anyMp.entity_id,
        };
      }
    }
    return {
      type: "custom:audio-eq-card",
      title: "Audio EQ",
    };
  }

  public setConfig(config: AudioEqCardConfig): void {
    if (!config) {
      throw new Error("Invalid Audio EQ card configuration");
    }
    const prevEntity = this._config?.entity;
    const prevDevice = this._config?.device_id;
    const prevChannel = this._config?.output_channel;
    this._config = { ...config };
    if (
      prevEntity !== config.entity ||
      prevDevice !== config.device_id ||
      prevChannel !== config.output_channel
    ) {
      this._selectedChannel = null;
      this._clearResetArm();
    }
  }

  public getCardSize(): number {
    if (!this._config || !this.hass) return 5;
    const model = resolveAudioEqModel(this.hass, this._config, this._selectedChannel);
    let size = 2;
    if (model.bands.length > 0) size += this._config.compact ? 3 : 4;
    if (model.bass || model.treble || model.balance) size += 2;
    if (model.loudness || model.outputMode || model.maxVolume || model.activeInputGain) size += 1;
    return size;
  }

  public getGridOptions(): LovelaceGridOptions {
    return {
      columns: 12,
      min_columns: 6,
      rows: "auto",
      min_rows: 3,
    };
  }

  public disconnectedCallback(): void {
    super.disconnectedCallback();
    for (const timer of this._optimisticTimers.values()) {
      window.clearTimeout(timer);
    }
    this._optimisticTimers.clear();
    this._clearResetArm();
  }

  private _getDisplayValue(ctrl: ResolvedNumberControl): number | null {
    if (ctrl.entityId in this._draftValues) {
      return this._draftValues[ctrl.entityId];
    }
    return ctrl.value;
  }

  private _setDraftValue(entityId: string, value: number): void {
    this._draftValues = { ...this._draftValues, [entityId]: value };
  }

  private _clearDraftValue(entityId: string): void {
    if (!(entityId in this._draftValues)) return;
    const next = { ...this._draftValues };
    delete next[entityId];
    this._draftValues = next;
  }

  private _commitNumber(ctrl: ResolvedNumberControl, rawValue: number): void {
    if (!this.hass || !ctrl.available) return;
    const snapped = snapToStep(rawValue, ctrl.min, ctrl.max, ctrl.step);
    this._setDraftValue(ctrl.entityId, snapped);

    const existing = this._optimisticTimers.get(ctrl.entityId);
    if (existing !== undefined) window.clearTimeout(existing);
    const timer = window.setTimeout(() => {
      this._optimisticTimers.delete(ctrl.entityId);
      this._clearDraftValue(ctrl.entityId);
    }, OPTIMISTIC_HOLD_MS);
    this._optimisticTimers.set(ctrl.entityId, timer);

    void this.hass.callService("number", "set_value", {
      entity_id: ctrl.entityId,
      value: snapped,
    });
  }

  private _valueFromPointer(
    ev: PointerEvent,
    trackEl: HTMLElement,
    ctrl: ResolvedNumberControl,
    orientation: "vertical" | "horizontal"
  ): number {
    const rect = trackEl.getBoundingClientRect();
    let ratio: number;
    if (orientation === "vertical") {
      ratio = rect.height > 0 ? 1 - (ev.clientY - rect.top) / rect.height : 0.5;
    } else {
      ratio = rect.width > 0 ? (ev.clientX - rect.left) / rect.width : 0.5;
    }
    const clampedRatio = clamp(ratio, 0, 1);
    const raw = ctrl.min + clampedRatio * (ctrl.max - ctrl.min);
    return snapToStep(raw, ctrl.min, ctrl.max, ctrl.step);
  }

  private _onSliderPointerDown(
    ev: PointerEvent,
    ctrl: ResolvedNumberControl,
    orientation: "vertical" | "horizontal"
  ): void {
    if (!ctrl.available || ev.button > 0) return;
    const trackEl = ev.currentTarget as HTMLElement;

    // Double-tap / double-click resets bipolar controls to 0.
    const now = Date.now();
    const prevTap = this._lastTapTime.get(ctrl.entityId) ?? 0;
    this._lastTapTime.set(ctrl.entityId, now);
    if (now - prevTap < 320 && ctrl.min <= 0 && ctrl.max >= 0) {
      ev.preventDefault();
      this._lastTapTime.delete(ctrl.entityId);
      this._commitNumber(ctrl, 0);
      return;
    }

    ev.preventDefault();
    try {
      trackEl.setPointerCapture(ev.pointerId);
    } catch {
      // Ignore synthetic PointerEvents without active pointer capture support.
    }

    const val = this._valueFromPointer(ev, trackEl, ctrl, orientation);
    this._setDraftValue(ctrl.entityId, val);
    this._drag = {
      entityId: ctrl.entityId,
      control: ctrl,
      orientation,
      trackEl,
      pointerId: ev.pointerId,
      lastSentAt: 0,
      lastSentValue: null,
    };

    if (this._config?.live_update) {
      this._drag.lastSentAt = now;
      this._drag.lastSentValue = val;
      this._commitNumber(ctrl, val);
    }
  }

  private _onSliderPointerMove(ev: PointerEvent): void {
    if (!this._drag || ev.pointerId !== this._drag.pointerId) return;
    const { control, orientation, trackEl } = this._drag;
    const val = this._valueFromPointer(ev, trackEl, control, orientation);
    if (this._draftValues[control.entityId] === val) return;
    this._setDraftValue(control.entityId, val);

    if (this._config?.live_update) {
      const now = Date.now();
      if (now - this._drag.lastSentAt >= LIVE_THROTTLE_MS && val !== this._drag.lastSentValue) {
        this._drag.lastSentAt = now;
        this._drag.lastSentValue = val;
        this._commitNumber(control, val);
      }
    }
  }

  private _onSliderPointerUp(ev: PointerEvent): void {
    if (!this._drag || ev.pointerId !== this._drag.pointerId) return;
    const session = this._drag;
    this._drag = null;
    try {
      session.trackEl.releasePointerCapture(ev.pointerId);
    } catch {
      // Ignore if already released.
    }
    const finalVal =
      this._draftValues[session.entityId] ??
      this._valueFromPointer(ev, session.trackEl, session.control, session.orientation);
    if (finalVal !== session.lastSentValue) {
      this._commitNumber(session.control, finalVal);
    }
  }

  private _onSliderKeyDown(ev: KeyboardEvent, ctrl: ResolvedNumberControl): void {
    if (!ctrl.available) return;
    const current = this._getDisplayValue(ctrl) ?? 0;
    let next: number | null = null;
    const bigStep = ctrl.step * 4;

    switch (ev.key) {
      case "ArrowUp":
      case "ArrowRight":
        next = current + ctrl.step;
        break;
      case "ArrowDown":
      case "ArrowLeft":
        next = current - ctrl.step;
        break;
      case "PageUp":
        next = current + bigStep;
        break;
      case "PageDown":
        next = current - bigStep;
        break;
      case "Home":
        next = ctrl.min;
        break;
      case "End":
        next = ctrl.max;
        break;
      case "0":
        if (ctrl.min <= 0 && ctrl.max >= 0) next = 0;
        break;
      default:
        return;
    }

    if (next === null) return;
    ev.preventDefault();
    this._commitNumber(ctrl, next);
  }

  private _onToggleSwitch(ctrl: ResolvedSwitchControl): void {
    if (!this.hass || !ctrl.available) return;
    const service = ctrl.isOn ? "turn_off" : "turn_on";
    void this.hass.callService("switch", service, { entity_id: ctrl.entityId });
  }

  private _onSelectOption(ctrl: ResolvedSelectControl, option: string): void {
    if (!this.hass || !ctrl.available || ctrl.currentOption === option) return;
    void this.hass.callService("select", "select_option", {
      entity_id: ctrl.entityId,
      option,
    });
  }

  private _clearResetArm(): void {
    this._resetArmed = false;
    if (this._resetTimer !== null) {
      window.clearTimeout(this._resetTimer);
      this._resetTimer = null;
    }
  }

  private _onResetClick(ctrl: ResolvedButtonControl): void {
    if (!this.hass || !ctrl.available) return;
    if (!this._resetArmed) {
      this._resetArmed = true;
      this._resetTimer = window.setTimeout(() => {
        this._resetArmed = false;
        this._resetTimer = null;
      }, RESET_ARM_MS);
      return;
    }
    this._clearResetArm();
    for (const timer of this._optimisticTimers.values()) {
      window.clearTimeout(timer);
    }
    this._optimisticTimers.clear();
    this._draftValues = {};
    void this.hass.callService("button", "press", { entity_id: ctrl.entityId });
  }

  private _selectZone(channel: number): void {
    if (this._selectedChannel === channel) return;
    this._selectedChannel = channel;
    this._clearResetArm();
  }

  private _renderCurve(bands: ResolvedNumberControl[]) {
    if (bands.length < 2) return nothing;
    const liveBands = bands.map((b) => ({
      ...b,
      value: this._getDisplayValue(b),
    }));
    const width = 320;
    const height = this._config?.compact ? 68 : 88;
    const { linePath, fillPath, points, zeroY } = buildEqCurve(liveBands, width, height);
    const minVal = Math.min(...liveBands.map((b) => b.min));
    const maxVal = Math.max(...liveBands.map((b) => b.max));

    return html`
      <div class="curve-wrap" aria-hidden="true">
        <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" class="curve-svg">
          <defs>
            <linearGradient id="eqCurveGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="var(--primary-color, #03a9f4)" stop-opacity="0.32" />
              <stop offset="100%" stop-color="var(--primary-color, #03a9f4)" stop-opacity="0.03" />
            </linearGradient>
          </defs>
          <line x1="12" y1="12" x2="${width - 12}" y2="12" class="grid-line" />
          <line x1="12" y1="${zeroY}" x2="${width - 12}" y2="${zeroY}" class="zero-line" />
          <line x1="12" y1="${height - 12}" x2="${width - 12}" y2="${height - 12}" class="grid-line" />
          ${fillPath ? svg`<path d="${fillPath}" fill="url(#eqCurveGrad)" />` : nothing}
          ${linePath ? svg`<path d="${linePath}" class="curve-line" />` : nothing}
          ${points.map(
            (pt, idx) => svg`
              <circle
                cx="${pt.x}"
                cy="${pt.y}"
                r="3.5"
                class="curve-dot ${(liveBands[idx].value ?? 0) < 0 ? "is-cut" : ""}"
              />
            `
          )}
        </svg>
        <div class="curve-scale">
          <span>+${maxVal}</span>
          <span>0 dB</span>
          <span>${minVal}</span>
        </div>
      </div>
    `;
  }

  private _renderVerticalFader(ctrl: ResolvedNumberControl) {
    const val = this._getDisplayValue(ctrl);
    const numVal = val ?? 0;
    const span = ctrl.max - ctrl.min || 1;
    const pct = clamp(((numVal - ctrl.min) / span) * 100, 0, 100);
    const zeroPct = clamp(((0 - ctrl.min) / span) * 100, 0, 100);
    const isBipolar = ctrl.min < 0 && ctrl.max > 0;
    const isCut = isBipolar && numVal < 0;

    const fillBottom = isBipolar ? Math.min(pct, zeroPct) : 0;
    const fillHeight = isBipolar ? Math.abs(pct - zeroPct) : pct;

    return html`
      <div class="fader-col ${ctrl.available ? "" : "is-disabled"}">
        <div class="fader-value ${numVal > 0 ? "pos" : numVal < 0 ? "neg" : ""}">
          ${formatNumberValue(val, "", true)}
        </div>
        <div
          class="v-track-hit"
          role="slider"
          tabindex="${ctrl.available ? 0 : -1}"
          aria-label="${ctrl.label}"
          aria-valuemin="${ctrl.min}"
          aria-valuemax="${ctrl.max}"
          aria-valuenow="${val ?? 0}"
          aria-valuetext="${formatNumberValue(val, ctrl.unit, true)}"
          title="Drag to adjust, double-click to reset to 0"
          @pointerdown=${(e: PointerEvent) => this._onSliderPointerDown(e, ctrl, "vertical")}
          @pointermove=${this._onSliderPointerMove}
          @pointerup=${this._onSliderPointerUp}
          @pointercancel=${this._onSliderPointerUp}
          @keydown=${(e: KeyboardEvent) => this._onSliderKeyDown(e, ctrl)}
        >
          <div class="v-track">
            ${isBipolar
              ? html`<div class="v-zero-tick" style="bottom: ${zeroPct}%"></div>`
              : nothing}
            <div
              class="v-fill ${isCut ? "is-cut" : ""}"
              style="bottom: ${fillBottom}%; height: ${fillHeight}%"
            ></div>
            <div class="v-thumb ${isCut ? "is-cut" : ""}" style="bottom: ${pct}%"></div>
          </div>
        </div>
        <div class="fader-label" title="${ctrl.label}">${ctrl.label}</div>
      </div>
    `;
  }

  private _renderHorizontalSlider(
    ctrl: ResolvedNumberControl,
    opts: { bipolar?: boolean; isBalance?: boolean; labelOverride?: string } = {}
  ) {
    const val = this._getDisplayValue(ctrl);
    const numVal = val ?? 0;
    const span = ctrl.max - ctrl.min || 1;
    const pct = clamp(((numVal - ctrl.min) / span) * 100, 0, 100);
    const isBipolar = opts.bipolar ?? (ctrl.min < 0 && ctrl.max > 0);
    const zeroPct = clamp(((0 - ctrl.min) / span) * 100, 0, 100);
    const isCut = isBipolar && !opts.isBalance && numVal < 0;

    const fillLeft = isBipolar ? Math.min(pct, zeroPct) : 0;
    const fillWidth = isBipolar ? Math.abs(pct - zeroPct) : pct;

    const displayText = opts.isBalance
      ? formatBalanceValue(val)
      : formatNumberValue(val, ctrl.unit, isBipolar);
    const label = opts.labelOverride || ctrl.label;

    return html`
      <div class="h-row ${ctrl.available ? "" : "is-disabled"}">
        <div class="h-meta">
          <span class="h-label">${label}</span>
          <span class="h-value ${isBipolar && numVal !== 0 ? (isCut ? "neg" : "pos") : ""}">
            ${displayText}
          </span>
        </div>
        <div
          class="h-track-hit"
          role="slider"
          tabindex="${ctrl.available ? 0 : -1}"
          aria-label="${label}"
          aria-valuemin="${ctrl.min}"
          aria-valuemax="${ctrl.max}"
          aria-valuenow="${val ?? 0}"
          aria-valuetext="${displayText}"
          title="${isBipolar ? "Drag to adjust, double-click to reset to 0" : "Drag to adjust"}"
          @pointerdown=${(e: PointerEvent) => this._onSliderPointerDown(e, ctrl, "horizontal")}
          @pointermove=${this._onSliderPointerMove}
          @pointerup=${this._onSliderPointerUp}
          @pointercancel=${this._onSliderPointerUp}
          @keydown=${(e: KeyboardEvent) => this._onSliderKeyDown(e, ctrl)}
        >
          <div class="h-track">
            ${isBipolar
              ? html`<div class="h-zero-tick" style="left: ${zeroPct}%"></div>`
              : nothing}
            <div
              class="h-fill ${isCut ? "is-cut" : ""}"
              style="left: ${fillLeft}%; width: ${fillWidth}%"
            ></div>
            <div class="h-thumb ${isCut ? "is-cut" : ""}" style="left: ${pct}%"></div>
          </div>
        </div>
      </div>
    `;
  }

  private _renderHeader(model: ResolvedAudioEqModel) {
    const showZones =
      model.zones.length > 1 && (this._config?.show_zone_selector ?? true);

    return html`
      <div class="header">
        <div class="header-top">
          <div class="title-block">
            <div class="title">${model.title}</div>
            ${model.subtitle
              ? html`<div class="subtitle">${model.subtitle}</div>`
              : nothing}
          </div>
          ${model.resetEq
            ? html`
                <button
                  type="button"
                  class="reset-btn ${this._resetArmed ? "is-armed" : ""}"
                  ?disabled=${!model.resetEq.available}
                  @click=${() => this._onResetClick(model.resetEq!)}
                  title="Flattens EQ bands, Bass, Treble, and Balance to 0 dB"
                >
                  ${this._resetArmed ? "Confirm Reset?" : "Reset EQ"}
                </button>
              `
            : nothing}
        </div>
        ${showZones
          ? html`
              <div class="zone-strip" role="tablist" aria-label="Zones">
                ${model.zones.map(
                  (z) => html`
                    <button
                      type="button"
                      role="tab"
                      aria-selected="${model.activeZone?.outputChannel === z.outputChannel}"
                      class="zone-pill ${model.activeZone?.outputChannel === z.outputChannel
                        ? "is-selected"
                        : ""} ${z.isActive ? "is-playing" : ""}"
                      @click=${() => this._selectZone(z.outputChannel)}
                    >
                      ${z.isActive ? html`<span class="dot"></span>` : nothing}
                      <span>${z.label}</span>
                    </button>
                  `
                )}
              </div>
            `
          : nothing}
      </div>
    `;
  }

  private _renderDspControls(model: ResolvedAudioEqModel) {
    const showDsp = this._config?.show_dsp_controls ?? true;
    const showInputGain = this._config?.show_input_gain ?? true;
    const showAllInputs = this._config?.show_all_input_gains ?? false;

    const hasPills = showDsp && Boolean(model.loudness || model.outputMode);
    const hasMaxVol = showDsp && Boolean(model.maxVolume);
    const inputsToShow: ResolvedNumberControl[] = !showInputGain
      ? []
      : showAllInputs && model.inputGains.length > 0
        ? model.inputGains
        : model.activeInputGain
          ? [model.activeInputGain]
          : [];

    if (!hasPills && !hasMaxVol && inputsToShow.length === 0) return nothing;

    return html`
      <div class="section dsp-section">
        ${hasPills
          ? html`
              <div class="pill-row">
                ${model.loudness
                  ? html`
                      <button
                        type="button"
                        class="toggle-pill ${model.loudness.isOn ? "is-on" : ""}"
                        ?disabled=${!model.loudness.available}
                        aria-pressed="${Boolean(model.loudness.isOn)}"
                        @click=${() => this._onToggleSwitch(model.loudness!)}
                      >
                        <span class="pill-indicator"></span>
                        <span>Loudness</span>
                      </button>
                    `
                  : nothing}
                ${model.outputMode && model.outputMode.options.length > 0
                  ? html`
                      <div class="segmented" role="group" aria-label="Output Mode">
                        ${model.outputMode.options.map((opt) => {
                          const selected =
                            model.outputMode!.currentOption?.toLowerCase() ===
                            opt.toLowerCase();
                          const label = opt.charAt(0).toUpperCase() + opt.slice(1);
                          return html`
                            <button
                              type="button"
                              class="seg-btn ${selected ? "is-selected" : ""}"
                              ?disabled=${!model.outputMode!.available}
                              aria-pressed="${selected}"
                              @click=${() => this._onSelectOption(model.outputMode!, opt)}
                            >
                              ${label}
                            </button>
                          `;
                        })}
                      </div>
                    `
                  : nothing}
              </div>
            `
          : nothing}
        ${hasMaxVol && model.maxVolume
          ? this._renderHorizontalSlider(model.maxVolume, {
              bipolar: false,
              labelOverride: "Hardware Max Volume",
            })
          : nothing}
        ${inputsToShow.map((ig) =>
          this._renderHorizontalSlider(ig, {
            bipolar: true,
            labelOverride: showAllInputs
              ? `${ig.label} Gain`
              : `Input Gain · ${ig.label}`,
          })
        )}
      </div>
    `;
  }

  protected render() {
    if (!this._config || !this.hass) {
      return html`<ha-card><div class="empty">Waiting for Home Assistant…</div></ha-card>`;
    }

    const model = resolveAudioEqModel(this.hass, this._config, this._selectedChannel);
    const showCurve = this._config.show_curve ?? true;
    const showTone = this._config.show_tone ?? true;
    const showHint = this._config.show_disabled_hint ?? true;
    const hasTone = showTone && Boolean(model.bass || model.treble || model.balance);
    const hasAnyControl =
      model.bands.length > 0 ||
      hasTone ||
      Boolean(
        model.loudness ||
          model.outputMode ||
          model.maxVolume ||
          model.activeInputGain ||
          model.inputGains.length > 0 ||
          model.resetEq
      );

    return html`
      <ha-card class="${this._config.compact ? "compact" : ""}">
        <div class="card-body">
          ${this._renderHeader(model)}

          ${model.bands.length > 0
            ? html`
                <div class="section eq-section">
                  ${showCurve ? this._renderCurve(model.bands) : nothing}
                  <div
                    class="fader-bank"
                    style="grid-template-columns: repeat(${model.bands.length}, minmax(0, 1fr));"
                  >
                    ${model.bands.map((b) => this._renderVerticalFader(b))}
                  </div>
                </div>
              `
            : nothing}

          ${hasTone
            ? html`
                <div class="section tone-section">
                  ${model.bass
                    ? this._renderHorizontalSlider(model.bass, {
                        bipolar: true,
                        labelOverride: "Bass",
                      })
                    : nothing}
                  ${model.treble
                    ? this._renderHorizontalSlider(model.treble, {
                        bipolar: true,
                        labelOverride: "Treble",
                      })
                    : nothing}
                  ${model.balance
                    ? this._renderHorizontalSlider(model.balance, {
                        bipolar: true,
                        isBalance: true,
                        labelOverride: "Balance",
                      })
                    : nothing}
                </div>
              `
            : nothing}

          ${this._renderDspControls(model)}

          ${!hasAnyControl
            ? html`
                <div class="empty">
                  Select a Triad AMS <code>media_player</code> entity or configure EQ/tone
                  <code>number</code> entities in the card editor.
                </div>
              `
            : model.hasMissingOptionalDsp && showHint
              ? html`
                  <div class="hint">
                    5-band EQ, Output Mode, Max Volume, Input Gain, and Reset EQ entities are
                    disabled by default in Triad AMS. Enable the ones you want under
                    <strong>Settings → Devices → Triad AMS</strong> and they will appear here
                    automatically.
                  </div>
                `
              : nothing}
        </div>
      </ha-card>
    `;
  }

  static styles = css`
    :host {
      display: block;
    }

    ha-card {
      display: block;
      background: var(--ha-card-background, var(--card-background-color, #fff));
      color: var(--primary-text-color, #212121);
      border-radius: var(--ha-card-border-radius, 12px);
      overflow: hidden;
    }

    .card-body {
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    ha-card.compact .card-body {
      padding: 12px;
      gap: 10px;
    }

    /* Header */
    .header {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .header-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }

    .title-block {
      min-width: 0;
    }

    .title {
      font-size: 1.05rem;
      font-weight: 600;
      line-height: 1.25;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .subtitle {
      font-size: 0.8rem;
      color: var(--secondary-text-color, #727272);
      margin-top: 2px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .reset-btn {
      appearance: none;
      border: 1px solid var(--divider-color, rgba(127, 127, 127, 0.25));
      background: transparent;
      color: var(--secondary-text-color, #727272);
      border-radius: 999px;
      padding: 5px 12px;
      font-size: 0.78rem;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      transition: background 150ms ease, color 150ms ease, border-color 150ms ease;
    }

    .reset-btn:hover:not(:disabled) {
      color: var(--primary-text-color);
      border-color: var(--primary-text-color);
    }

    .reset-btn.is-armed {
      background: var(--error-color, #db4437);
      border-color: var(--error-color, #db4437);
      color: #fff;
    }

    .reset-btn:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }

    /* Zone Switcher */
    .zone-strip {
      display: flex;
      gap: 6px;
      overflow-x: auto;
      padding-bottom: 2px;
      scrollbar-width: thin;
    }

    .zone-pill {
      appearance: none;
      border: 1px solid var(--divider-color, rgba(127, 127, 127, 0.22));
      background: var(--secondary-background-color, rgba(127, 127, 127, 0.08));
      color: var(--secondary-text-color, #727272);
      border-radius: 999px;
      padding: 4px 11px;
      font-size: 0.78rem;
      font-weight: 500;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
      transition: background 150ms ease, color 150ms ease, border-color 150ms ease;
    }

    .zone-pill.is-selected {
      background: var(--primary-color, #03a9f4);
      border-color: var(--primary-color, #03a9f4);
      color: var(--text-primary-color, #fff);
    }

    .zone-pill .dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--success-color, #4caf50);
    }

    .zone-pill.is-selected .dot {
      background: currentColor;
    }

    /* Sections */
    .section {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .section + .section {
      padding-top: 12px;
      border-top: 1px solid var(--divider-color, rgba(127, 127, 127, 0.16));
    }

    ha-card.compact .section + .section {
      padding-top: 9px;
    }

    /* SVG Curve */
    .curve-wrap {
      display: flex;
      align-items: stretch;
      gap: 6px;
      border-radius: 10px;
      background: var(--secondary-background-color, rgba(127, 127, 127, 0.07));
      border: 1px solid var(--divider-color, rgba(127, 127, 127, 0.14));
      padding: 4px 8px 4px 4px;
      overflow: hidden;
    }

    .curve-svg {
      display: block;
      flex: 1 1 auto;
      min-width: 0;
      width: 100%;
      height: 88px;
    }

    ha-card.compact .curve-svg {
      height: 68px;
    }

    .grid-line {
      stroke: var(--divider-color, rgba(127, 127, 127, 0.2));
      stroke-width: 1;
      stroke-dasharray: 3 4;
    }

    .zero-line {
      stroke: var(--secondary-text-color, rgba(127, 127, 127, 0.45));
      stroke-opacity: 0.45;
      stroke-width: 1;
    }

    .curve-line {
      fill: none;
      stroke: var(--primary-color, #03a9f4);
      stroke-width: 2.25;
      stroke-linecap: round;
      stroke-linejoin: round;
    }

    .curve-dot {
      fill: var(--primary-color, #03a9f4);
      stroke: var(--ha-card-background, var(--card-background-color, #fff));
      stroke-width: 1.5;
    }

    .curve-dot.is-cut {
      fill: var(--audio-eq-cut-color, var(--warning-color, #ff9800));
    }

    .curve-scale {
      flex: 0 0 auto;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 4px 0;
      font-size: 0.64rem;
      color: var(--secondary-text-color, #727272);
      opacity: 0.78;
      pointer-events: none;
      text-align: right;
      white-space: nowrap;
    }

    /* Vertical EQ Fader Bank */
    .fader-bank {
      display: grid;
      gap: 6px;
      align-items: stretch;
    }

    .fader-col {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }

    .fader-col.is-disabled,
    .h-row.is-disabled {
      opacity: 0.45;
    }

    .fader-value {
      font-size: 0.74rem;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      color: var(--secondary-text-color, #727272);
    }

    .fader-value.pos,
    .h-value.pos {
      color: var(--primary-color, #03a9f4);
    }

    .fader-value.neg,
    .h-value.neg {
      color: var(--audio-eq-cut-color, var(--warning-color, #ff9800));
    }

    .v-track-hit {
      position: relative;
      width: 100%;
      max-width: 44px;
      height: 136px;
      display: flex;
      justify-content: center;
      align-items: stretch;
      padding: 8px 0;
      box-sizing: border-box;
      cursor: ns-resize;
      touch-action: none;
      user-select: none;
      outline: none;
    }

    ha-card.compact .v-track-hit {
      height: 108px;
    }

    .v-track-hit:focus-visible .v-thumb,
    .h-track-hit:focus-visible .h-thumb {
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--primary-color, #03a9f4) 40%, transparent);
    }

    .v-track {
      position: relative;
      width: 6px;
      height: 100%;
      border-radius: 999px;
      background: var(--divider-color, rgba(127, 127, 127, 0.25));
    }

    .v-zero-tick {
      position: absolute;
      left: -6px;
      right: -6px;
      height: 2px;
      transform: translateY(50%);
      background: var(--secondary-text-color, #727272);
      opacity: 0.35;
      border-radius: 1px;
    }

    .v-fill {
      position: absolute;
      left: 0;
      right: 0;
      border-radius: 999px;
      background: var(--primary-color, #03a9f4);
    }

    .v-fill.is-cut {
      background: var(--audio-eq-cut-color, var(--warning-color, #ff9800));
    }

    .v-thumb {
      position: absolute;
      left: 50%;
      width: 18px;
      height: 18px;
      border-radius: 50%;
      background: var(--ha-card-background, var(--card-background-color, #fff));
      border: 2.5px solid var(--primary-color, #03a9f4);
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.28);
      transform: translate(-50%, 50%);
      box-sizing: border-box;
    }

    .v-thumb.is-cut {
      border-color: var(--audio-eq-cut-color, var(--warning-color, #ff9800));
    }

    .fader-label {
      font-size: 0.72rem;
      color: var(--secondary-text-color, #727272);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 100%;
    }

    /* Horizontal Sliders (Bass, Treble, Balance, Max Volume, Input Gain) */
    .h-row {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .h-meta {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 8px;
      font-size: 0.82rem;
    }

    .h-label {
      font-weight: 500;
      color: var(--primary-text-color);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .h-value {
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      color: var(--secondary-text-color, #727272);
      white-space: nowrap;
    }

    .h-track-hit {
      position: relative;
      height: 28px;
      display: flex;
      align-items: center;
      padding: 0 9px;
      box-sizing: border-box;
      cursor: ew-resize;
      touch-action: none;
      user-select: none;
      outline: none;
    }

    .h-track {
      position: relative;
      width: 100%;
      height: 6px;
      border-radius: 999px;
      background: var(--divider-color, rgba(127, 127, 127, 0.25));
    }

    .h-zero-tick {
      position: absolute;
      top: -5px;
      bottom: -5px;
      width: 2px;
      transform: translateX(-50%);
      background: var(--secondary-text-color, #727272);
      opacity: 0.35;
      border-radius: 1px;
    }

    .h-fill {
      position: absolute;
      top: 0;
      bottom: 0;
      border-radius: 999px;
      background: var(--primary-color, #03a9f4);
    }

    .h-fill.is-cut {
      background: var(--audio-eq-cut-color, var(--warning-color, #ff9800));
    }

    .h-thumb {
      position: absolute;
      top: 50%;
      width: 18px;
      height: 18px;
      border-radius: 50%;
      background: var(--ha-card-background, var(--card-background-color, #fff));
      border: 2.5px solid var(--primary-color, #03a9f4);
      box-shadow: 0 1px 4px rgba(0, 0, 0, 0.28);
      transform: translate(-50%, -50%);
      box-sizing: border-box;
    }

    .h-thumb.is-cut {
      border-color: var(--audio-eq-cut-color, var(--warning-color, #ff9800));
    }

    /* DSP Pills Row */
    .pill-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .toggle-pill {
      appearance: none;
      border: 1px solid var(--divider-color, rgba(127, 127, 127, 0.28));
      background: var(--secondary-background-color, rgba(127, 127, 127, 0.08));
      color: var(--primary-text-color);
      border-radius: 999px;
      padding: 6px 13px;
      font-size: 0.82rem;
      font-weight: 500;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      cursor: pointer;
      transition: background 150ms ease, color 150ms ease, border-color 150ms ease;
    }

    .toggle-pill .pill-indicator {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--secondary-text-color, #727272);
      opacity: 0.45;
    }

    .toggle-pill.is-on {
      background: var(--primary-color, #03a9f4);
      border-color: var(--primary-color, #03a9f4);
      color: var(--text-primary-color, #fff);
    }

    .toggle-pill.is-on .pill-indicator {
      background: currentColor;
      opacity: 1;
    }

    .toggle-pill:disabled,
    .seg-btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }

    .segmented {
      display: inline-flex;
      border-radius: 999px;
      border: 1px solid var(--divider-color, rgba(127, 127, 127, 0.28));
      background: var(--secondary-background-color, rgba(127, 127, 127, 0.08));
      padding: 2px;
      gap: 2px;
    }

    .seg-btn {
      appearance: none;
      border: none;
      background: transparent;
      color: var(--secondary-text-color, #727272);
      border-radius: 999px;
      padding: 5px 12px;
      font-size: 0.8rem;
      font-weight: 500;
      cursor: pointer;
      transition: background 150ms ease, color 150ms ease;
    }

    .seg-btn.is-selected {
      background: var(--primary-color, #03a9f4);
      color: var(--text-primary-color, #fff);
    }

    /* Empty / Hint */
    .empty,
    .hint {
      font-size: 0.82rem;
      line-height: 1.45;
      color: var(--secondary-text-color, #727272);
      background: var(--secondary-background-color, rgba(127, 127, 127, 0.07));
      border-radius: 8px;
      padding: 10px 12px;
    }

    .empty code {
      font-size: 0.78rem;
      padding: 1px 4px;
      border-radius: 4px;
      background: var(--divider-color, rgba(127, 127, 127, 0.18));
    }
  `;
}
