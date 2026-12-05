import type { LovelaceCardConfig } from "../../shared/ha-types";

export interface EqBandConfig {
  entity: string;
  label?: string;
}

export interface InputGainConfig {
  entity: string;
  label?: string;
}

export interface AudioEqCardConfig extends LovelaceCardConfig {
  type: string;
  title?: string;
  /** Primary zone media_player (or any entity on a Triad AMS / DSP device) for auto-discovery. */
  entity?: string;
  /** Optional explicit device_id for auto-discovery when not using `entity`. */
  device_id?: string;
  /** Optional explicit output channel number when auto-discovering by device_id. */
  output_channel?: number;

  /** Explicit EQ band number entities (overrides auto-discovered bands). */
  bands?: Array<string | EqBandConfig>;
  /** Explicit tone & DSP control entity overrides. */
  bass?: string;
  treble?: string;
  balance?: string;
  loudness?: string;
  output_mode?: string;
  max_volume?: string;
  input_gain?: string;
  input_gains?: Array<string | InputGainConfig>;
  reset_eq?: string;

  /** Display options. */
  show_zone_selector?: boolean;
  show_curve?: boolean;
  show_tone?: boolean;
  show_dsp_controls?: boolean;
  show_input_gain?: boolean;
  show_all_input_gains?: boolean;
  show_disabled_hint?: boolean;
  /** Send number.set_value throttled while dragging instead of only on release. */
  live_update?: boolean;
  /** Tighter vertical spacing for dense dashboards. */
  compact?: boolean;
}

export interface ResolvedNumberControl {
  entityId: string;
  label: string;
  value: number | null;
  min: number;
  max: number;
  step: number;
  unit: string;
  available: boolean;
  bandIndex?: number;
  inputChannel?: number;
}

export interface ResolvedSwitchControl {
  entityId: string;
  label: string;
  isOn: boolean | null;
  available: boolean;
}

export interface ResolvedSelectControl {
  entityId: string;
  label: string;
  currentOption: string | null;
  options: string[];
  available: boolean;
}

export interface ResolvedButtonControl {
  entityId: string;
  label: string;
  available: boolean;
}

export interface DiscoveredZone {
  outputChannel: number;
  label: string;
  mediaPlayerId?: string;
  sourceName?: string | null;
  inputChannel?: number | null;
  isActive?: boolean;
}

export interface ResolvedAudioEqModel {
  title: string;
  subtitle: string | null;
  deviceId: string | null;
  zones: DiscoveredZone[];
  activeZone: DiscoveredZone | null;
  bands: ResolvedNumberControl[];
  bass: ResolvedNumberControl | null;
  treble: ResolvedNumberControl | null;
  balance: ResolvedNumberControl | null;
  loudness: ResolvedSwitchControl | null;
  outputMode: ResolvedSelectControl | null;
  maxVolume: ResolvedNumberControl | null;
  activeInputGain: ResolvedNumberControl | null;
  inputGains: ResolvedNumberControl[];
  resetEq: ResolvedButtonControl | null;
  isTriadDevice: boolean;
  hasMissingOptionalDsp: boolean;
}
