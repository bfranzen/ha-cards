import type {
  HassEntity,
  HassEntityRegistryDisplayEntry,
  HomeAssistant,
} from "../../shared/ha-types";
import type {
  AudioEqCardConfig,
  DiscoveredZone,
  EqBandConfig,
  InputGainConfig,
  ResolvedAudioEqModel,
  ResolvedButtonControl,
  ResolvedNumberControl,
  ResolvedSelectControl,
  ResolvedSwitchControl,
} from "./types";

const UNAVAILABLE_STATES = new Set(["unavailable", "unknown", ""]);

export function clamp(value: number, min: number, max: number): number {
  if (min > max) return min;
  return Math.min(max, Math.max(min, value));
}

export function snapToStep(value: number, min: number, max: number, step: number): number {
  const safeStep = step > 0 && Number.isFinite(step) ? step : 0.5;
  const snapped = Math.round((value - min) / safeStep) * safeStep + min;
  const decimals = countDecimals(safeStep);
  const rounded = Number(snapped.toFixed(decimals));
  return clamp(rounded === 0 ? 0 : rounded, min, max);
}

function countDecimals(step: number): number {
  const str = String(step);
  const dot = str.indexOf(".");
  return dot === -1 ? 0 : Math.min(4, str.length - dot - 1);
}

export function formatNumberValue(value: number | null, unit: string, signed = true): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const rounded = Math.abs(value) < 1e-9 ? 0 : value;
  const formatted = Number.isInteger(rounded) ? `${rounded}` : rounded.toFixed(1);
  const prefix = signed && rounded > 0 ? "+" : "";
  return unit ? `${prefix}${formatted} ${unit}` : `${prefix}${formatted}`;
}

export function formatBalanceValue(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  if (Math.abs(value) < 0.05) return "Center";
  const mag = Math.abs(value);
  const formatted = Number.isInteger(mag) ? `${mag}` : mag.toFixed(1);
  return value < 0 ? `L ${formatted}` : `R ${formatted}`;
}

/**
 * Extracts a concise frequency label like "63 Hz" or "1 kHz" from a Triad/generic
 * entity name or entity_id (e.g. "Triad AMS Kitchen EQ 1 · 63 Hz").
 */
export function extractBandLabel(friendlyName: string, entityId: string, fallbackIndex: number): string {
  const freqMatch = friendlyName.match(/(\d+(?:\.\d+)?)\s*(k?Hz)\b/i);
  if (freqMatch) {
    const num = freqMatch[1];
    const unit = freqMatch[2].toLowerCase() === "khz" ? "kHz" : "Hz";
    return `${num} ${unit}`;
  }
  const idFreq = entityId.match(/(\d+(?:_\d+)?)\s*(k?hz)\b/i);
  if (idFreq) {
    const num = idFreq[1].replace("_", ".");
    const unit = idFreq[2].toLowerCase() === "khz" ? "kHz" : "Hz";
    return `${num} ${unit}`;
  }
  const eqBandMatch = friendlyName.match(/\bEQ\s*(\d+)\b/i);
  if (eqBandMatch) {
    return `Band ${eqBandMatch[1]}`;
  }
  return `Band ${fallbackIndex}`;
}

export function extractBandIndex(friendlyName: string, entityId: string): number | null {
  const nameMatch = friendlyName.match(/\bEQ\s*(?:Band\s*)?(\d+)\b/i);
  if (nameMatch) return Number(nameMatch[1]);
  const idMatch = entityId.match(/_eq_(?:band_)?(\d+)\b/i);
  if (idMatch) return Number(idMatch[1]);
  return null;
}

export function parseNumericState(entity: HassEntity | undefined): number | null {
  if (!entity || UNAVAILABLE_STATES.has(entity.state)) return null;
  const num = Number(entity.state);
  return Number.isFinite(num) ? num : null;
}

export function isEntityAvailable(entity: HassEntity | undefined): boolean {
  return Boolean(entity && entity.state !== "unavailable");
}

function asFiniteNumber(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string" && val.trim() !== "") {
    const parsed = Number(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function stripDevicePrefix(name: string, deviceName: string | null): string {
  if (!deviceName) return name.trim();
  const escaped = deviceName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const stripped = name.replace(new RegExp(`^${escaped}\\s+`, "i"), "").trim();
  return stripped || name.trim();
}

function getDeviceName(hass: HomeAssistant, deviceId: string | null): string | null {
  if (!deviceId || !hass.devices) return null;
  const dev = hass.devices[deviceId];
  return (dev?.name_by_user || dev?.name || null) ?? null;
}

function toNumberControl(
  hass: HomeAssistant,
  entityId: string,
  labelOverride?: string,
  defaults: { min: number; max: number; step: number; unit: string } = {
    min: -12,
    max: 12,
    step: 0.5,
    unit: "dB",
  },
  extra?: { bandIndex?: number; inputChannel?: number }
): ResolvedNumberControl | null {
  const entity = hass.states[entityId];
  if (!entity) return null;
  const attrs = entity.attributes || {};
  const min = asFiniteNumber(attrs.min) ?? defaults.min;
  const max = asFiniteNumber(attrs.max) ?? defaults.max;
  const step = asFiniteNumber(attrs.step) ?? defaults.step;
  const unit =
    typeof attrs.unit_of_measurement === "string" ? attrs.unit_of_measurement : defaults.unit;
  const friendly =
    typeof attrs.friendly_name === "string" ? attrs.friendly_name : entityId;

  return {
    entityId,
    label: labelOverride || friendly,
    value: parseNumericState(entity),
    min,
    max,
    step,
    unit,
    available: isEntityAvailable(entity),
    bandIndex: extra?.bandIndex,
    inputChannel: extra?.inputChannel,
  };
}

function toSwitchControl(
  hass: HomeAssistant,
  entityId: string,
  labelOverride?: string
): ResolvedSwitchControl | null {
  const entity = hass.states[entityId];
  if (!entity) return null;
  const friendly =
    typeof entity.attributes?.friendly_name === "string"
      ? entity.attributes.friendly_name
      : entityId;
  let isOn: boolean | null = null;
  if (entity.state === "on") isOn = true;
  else if (entity.state === "off") isOn = false;
  return {
    entityId,
    label: labelOverride || friendly,
    isOn,
    available: isEntityAvailable(entity),
  };
}

function toSelectControl(
  hass: HomeAssistant,
  entityId: string,
  labelOverride?: string
): ResolvedSelectControl | null {
  const entity = hass.states[entityId];
  if (!entity) return null;
  const attrs = entity.attributes || {};
  const friendly =
    typeof attrs.friendly_name === "string" ? attrs.friendly_name : entityId;
  const options = Array.isArray(attrs.options)
    ? attrs.options.filter((o): o is string => typeof o === "string")
    : [];
  const currentOption = UNAVAILABLE_STATES.has(entity.state) ? null : entity.state;
  return {
    entityId,
    label: labelOverride || friendly,
    currentOption,
    options,
    available: isEntityAvailable(entity),
  };
}

function toButtonControl(
  hass: HomeAssistant,
  entityId: string,
  labelOverride?: string
): ResolvedButtonControl | null {
  const entity = hass.states[entityId];
  if (!entity) return null;
  const friendly =
    typeof entity.attributes?.friendly_name === "string"
      ? entity.attributes.friendly_name
      : entityId;
  return {
    entityId,
    label: labelOverride || friendly,
    available: isEntityAvailable(entity),
  };
}

type EntityKind =
  | "eq_band"
  | "bass"
  | "treble"
  | "balance"
  | "loudness"
  | "output_mode"
  | "max_volume"
  | "reset_eq"
  | "input_gain";

function classifyEntity(
  entityId: string,
  state: HassEntity,
  regEntry?: HassEntityRegistryDisplayEntry
): EntityKind | null {
  const domain = entityId.split(".")[0];
  const tkey = regEntry?.translation_key ?? null;
  const friendly = String(state.attributes?.friendly_name ?? "");

  if (domain === "number") {
    if (tkey === "eq_band") return "eq_band";
    if (tkey === "bass") return "bass";
    if (tkey === "treble") return "treble";
    if (tkey === "balance") return "balance";
    if (tkey === "max_volume") return "max_volume";
    if (tkey === "input_gain") return "input_gain";

    if (asFiniteNumber(state.attributes?.input_channel) !== null) return "input_gain";
    if (/_eq_(?:band_)?\d+\b/i.test(entityId) || /\bEQ\s*\d+\b/i.test(friendly)) return "eq_band";
    if (/_bass$/i.test(entityId) || /\bbass$/i.test(friendly)) return "bass";
    if (/_treble$/i.test(entityId) || /\btreble$/i.test(friendly)) return "treble";
    if (/_balance$/i.test(entityId) || /\bbalance$/i.test(friendly)) return "balance";
    if (/_(?:hardware_)?max_volume$/i.test(entityId) || /\bmax\s+volume$/i.test(friendly)) {
      return "max_volume";
    }
    if (/_input_.*_gain$/i.test(entityId) || /\binput\b.*\bgain$/i.test(friendly)) {
      return "input_gain";
    }
  }

  if (domain === "switch") {
    if (tkey === "loudness" || /_loudness$/i.test(entityId) || /\bloudness$/i.test(friendly)) {
      return "loudness";
    }
  }

  if (domain === "select") {
    if (
      tkey === "output_mode" ||
      /_output_mode$/i.test(entityId) ||
      /\boutput\s+mode$/i.test(friendly)
    ) {
      return "output_mode";
    }
  }

  if (domain === "button") {
    if (tkey === "reset_eq" || /_reset_eq$/i.test(entityId) || /\breset\s+eq$/i.test(friendly)) {
      return "reset_eq";
    }
  }

  return null;
}

function getDeviceEntityIds(hass: HomeAssistant, deviceId: string | null): string[] {
  if (!deviceId) return [];
  const ids = new Set<string>();
  if (hass.entities) {
    for (const [eid, entry] of Object.entries(hass.entities)) {
      if (entry.device_id === deviceId && hass.states[eid]) {
        ids.add(eid);
      }
    }
  }
  return Array.from(ids);
}

/**
 * Fallback discovery when `hass.entities` registry metadata is unavailable (e.g.
 * minimal mocks or older HA frontends): match all entities sharing `output_channel`
 * or `input_channel` attributes alongside the selected entity.
 */
function getFallbackCandidateIds(hass: HomeAssistant, anchorEntityId: string | undefined): string[] {
  if (!anchorEntityId) return [];
  const anchor = hass.states[anchorEntityId];
  if (!anchor) return [];
  const hasChannelAttr = asFiniteNumber(anchor.attributes?.output_channel) !== null;
  if (!hasChannelAttr) return [anchorEntityId];

  return Object.entries(hass.states)
    .filter(([, st]) => {
      const outCh = asFiniteNumber(st.attributes?.output_channel);
      const inCh = asFiniteNumber(st.attributes?.input_channel);
      return outCh !== null || inCh !== null;
    })
    .map(([eid]) => eid);
}

function normalizeBandConfigs(
  raw: Array<string | EqBandConfig> | undefined
): EqBandConfig[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => (typeof item === "string" ? { entity: item } : item))
    .filter((item): item is EqBandConfig => Boolean(item && item.entity));
}

function normalizeInputGainConfigs(
  raw: Array<string | InputGainConfig> | undefined
): InputGainConfig[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => (typeof item === "string" ? { entity: item } : item))
    .filter((item): item is InputGainConfig => Boolean(item && item.entity));
}

/**
 * Resolves the complete Audio EQ view model for a given Home Assistant state,
 * card config, and optional user-selected output channel (from the zone switcher).
 */
export function resolveAudioEqModel(
  hass: HomeAssistant,
  config: AudioEqCardConfig,
  selectedChannelOverride: number | null = null
): ResolvedAudioEqModel {
  const anchorId = config.entity;
  const anchorState = anchorId ? hass.states[anchorId] : undefined;
  const anchorReg = anchorId ? hass.entities?.[anchorId] : undefined;

  const deviceId = config.device_id ?? anchorReg?.device_id ?? null;
  const deviceName = getDeviceName(hass, deviceId);

  let candidateIds = getDeviceEntityIds(hass, deviceId);
  if (candidateIds.length === 0) {
    candidateIds = getFallbackCandidateIds(hass, anchorId);
  }

  const isTriadDevice = Boolean(
    (anchorReg?.platform === "triad_ams") ||
      (deviceId &&
        hass.devices?.[deviceId]?.manufacturer?.toLowerCase().includes("triad")) ||
      candidateIds.some((eid) => hass.entities?.[eid]?.platform === "triad_ams") ||
      (anchorState && asFiniteNumber(anchorState.attributes?.output_channel) !== null)
  );

  // Discover zones on the device from media_player entities (and DSP output_channels).
  const zoneMap = new Map<number, DiscoveredZone>();
  for (const eid of candidateIds) {
    const st = hass.states[eid];
    if (!st) continue;
    const outCh = asFiniteNumber(st.attributes?.output_channel);
    if (outCh === null) continue;

    if (eid.startsWith("media_player.")) {
      const friendly = String(st.attributes?.friendly_name ?? `Output ${outCh}`);
      const label = stripDevicePrefix(friendly, deviceName);
      const sourceName =
        typeof st.attributes?.source === "string" ? st.attributes.source : null;
      const inputChannel = asFiniteNumber(st.attributes?.input_channel);
      const isActive = st.state !== "off" && st.state !== "unavailable" && st.state !== "unknown";
      zoneMap.set(outCh, {
        outputChannel: outCh,
        label,
        mediaPlayerId: eid,
        sourceName,
        inputChannel,
        isActive,
      });
    } else if (!zoneMap.has(outCh)) {
      zoneMap.set(outCh, {
        outputChannel: outCh,
        label: `Output ${outCh}`,
      });
    }
  }

  const zones = Array.from(zoneMap.values()).sort(
    (a, b) => a.outputChannel - b.outputChannel
  );

  const anchorChannel =
    asFiniteNumber(anchorState?.attributes?.output_channel) ??
    config.output_channel ??
    null;

  const targetChannel =
    selectedChannelOverride ?? anchorChannel ?? zones[0]?.outputChannel ?? null;

  const activeZone =
    targetChannel !== null
      ? zones.find((z) => z.outputChannel === targetChannel) ?? null
      : null;

  // Auto-discover DSP entities for targetChannel and input gains for the device.
  const autoBands: ResolvedNumberControl[] = [];
  let autoBass: ResolvedNumberControl | null = null;
  let autoTreble: ResolvedNumberControl | null = null;
  let autoBalance: ResolvedNumberControl | null = null;
  let autoLoudness: ResolvedSwitchControl | null = null;
  let autoOutputMode: ResolvedSelectControl | null = null;
  let autoMaxVolume: ResolvedNumberControl | null = null;
  let autoResetEq: ResolvedButtonControl | null = null;
  const autoInputGains: ResolvedNumberControl[] = [];

  for (const eid of candidateIds) {
    const st = hass.states[eid];
    if (!st) continue;
    const reg = hass.entities?.[eid];
    const kind = classifyEntity(eid, st, reg);
    if (!kind) continue;

    if (kind === "input_gain") {
      const inCh = asFiniteNumber(st.attributes?.input_channel) ?? undefined;
      const friendly = String(st.attributes?.friendly_name ?? eid);
      const cleanLabel = stripDevicePrefix(friendly, deviceName)
        .replace(/\s+Gain$/i, "")
        .trim();
      const ctrl = toNumberControl(hass, eid, cleanLabel || `Input ${inCh ?? ""}`.trim(), undefined, {
        inputChannel: inCh,
      });
      if (ctrl) autoInputGains.push(ctrl);
      continue;
    }

    const outCh = asFiniteNumber(st.attributes?.output_channel);
    if (targetChannel !== null && outCh !== null && outCh !== targetChannel) {
      continue;
    }

    const friendly = String(st.attributes?.friendly_name ?? eid);
    switch (kind) {
      case "eq_band": {
        const bandIndex = extractBandIndex(friendly, eid) ?? autoBands.length + 1;
        const label = extractBandLabel(friendly, eid, bandIndex);
        const ctrl = toNumberControl(hass, eid, label, undefined, { bandIndex });
        if (ctrl) autoBands.push(ctrl);
        break;
      }
      case "bass":
        autoBass = toNumberControl(hass, eid, "Bass");
        break;
      case "treble":
        autoTreble = toNumberControl(hass, eid, "Treble");
        break;
      case "balance":
        autoBalance = toNumberControl(hass, eid, "Balance");
        break;
      case "loudness":
        autoLoudness = toSwitchControl(hass, eid, "Loudness");
        break;
      case "output_mode":
        autoOutputMode = toSelectControl(hass, eid, "Output Mode");
        break;
      case "max_volume":
        autoMaxVolume = toNumberControl(hass, eid, "Max Volume", {
          min: 1,
          max: 100,
          step: 1,
          unit: "%",
        });
        break;
      case "reset_eq":
        autoResetEq = toButtonControl(hass, eid, "Reset EQ");
        break;
    }
  }

  autoBands.sort((a, b) => (a.bandIndex ?? 99) - (b.bandIndex ?? 99));
  autoInputGains.sort((a, b) => (a.inputChannel ?? 99) - (b.inputChannel ?? 99));

  // Merge explicit user overrides over auto-discovered entities.
  const manualBands = normalizeBandConfigs(config.bands);
  const bands: ResolvedNumberControl[] =
    manualBands.length > 0
      ? manualBands
          .map((b, idx) => {
            const st = hass.states[b.entity];
            const friendly = String(st?.attributes?.friendly_name ?? b.entity);
            const label = b.label || extractBandLabel(friendly, b.entity, idx + 1);
            return toNumberControl(hass, b.entity, label, undefined, { bandIndex: idx + 1 });
          })
          .filter((c): c is ResolvedNumberControl => c !== null)
      : autoBands;

  const bass = config.bass ? toNumberControl(hass, config.bass, "Bass") : autoBass;
  const treble = config.treble ? toNumberControl(hass, config.treble, "Treble") : autoTreble;
  const balance = config.balance ? toNumberControl(hass, config.balance, "Balance") : autoBalance;
  const loudness = config.loudness
    ? toSwitchControl(hass, config.loudness, "Loudness")
    : autoLoudness;
  const outputMode = config.output_mode
    ? toSelectControl(hass, config.output_mode, "Output Mode")
    : autoOutputMode;
  const maxVolume = config.max_volume
    ? toNumberControl(hass, config.max_volume, "Max Volume", {
        min: 1,
        max: 100,
        step: 1,
        unit: "%",
      })
    : autoMaxVolume;
  const resetEq = config.reset_eq
    ? toButtonControl(hass, config.reset_eq, "Reset EQ")
    : autoResetEq;

  const manualInputGains = normalizeInputGainConfigs(config.input_gains);
  const inputGains: ResolvedNumberControl[] =
    manualInputGains.length > 0
      ? manualInputGains
          .map((g, idx) =>
            toNumberControl(hass, g.entity, g.label || `Input ${idx + 1}`, undefined, {
              inputChannel: idx + 1,
            })
          )
          .filter((c): c is ResolvedNumberControl => c !== null)
      : autoInputGains;

  let activeInputGain: ResolvedNumberControl | null = null;
  if (config.input_gain) {
    activeInputGain = toNumberControl(hass, config.input_gain, "Input Gain");
  } else if (activeZone?.inputChannel != null) {
    activeInputGain =
      inputGains.find((g) => g.inputChannel === activeZone.inputChannel) ?? null;
  }

  // Title & subtitle.
  let title = config.title || "";
  if (!title) {
    if (activeZone) {
      title = activeZone.label;
    } else if (anchorState && typeof anchorState.attributes?.friendly_name === "string") {
      title = anchorState.attributes.friendly_name;
    } else if (deviceName) {
      title = deviceName;
    } else {
      title = "Audio EQ";
    }
  }

  let subtitle: string | null = null;
  if (activeZone?.sourceName) {
    subtitle = activeZone.sourceName;
  } else if (activeZone?.isActive === false) {
    subtitle = "Off";
  }

  const hasMissingOptionalDsp =
    isTriadDevice && bands.length === 0 && manualBands.length === 0;

  return {
    title,
    subtitle,
    deviceId,
    zones,
    activeZone,
    bands,
    bass,
    treble,
    balance,
    loudness,
    outputMode,
    maxVolume,
    activeInputGain,
    inputGains,
    resetEq,
    isTriadDevice,
    hasMissingOptionalDsp,
  };
}

export interface CurvePoint {
  x: number;
  y: number;
}

/**
 * Generates a smooth monotone cubic SVG path (Fritsch-Carlson) for EQ band values
 * so the frequency response curve passes through every band point with zero overshoot.
 */
export function buildEqCurve(
  bands: ResolvedNumberControl[],
  width: number,
  height: number,
  padX = 16,
  padY = 12
): { linePath: string; fillPath: string; points: CurvePoint[]; zeroY: number } {
  const usableW = Math.max(1, width - padX * 2);
  const usableH = Math.max(1, height - padY * 2);

  const minVal = bands.length > 0 ? Math.min(...bands.map((b) => b.min)) : -12;
  const maxVal = bands.length > 0 ? Math.max(...bands.map((b) => b.max)) : 12;
  const span = maxVal - minVal || 24;

  const yFor = (val: number): number => {
    const ratio = clamp((val - minVal) / span, 0, 1);
    return padY + (1 - ratio) * usableH;
  };
  const zeroY = yFor(0);

  if (bands.length === 0) {
    return { linePath: "", fillPath: "", points: [], zeroY };
  }

  const count = bands.length;
  const points: CurvePoint[] = bands.map((b, i) => {
    const x =
      count === 1 ? padX + usableW / 2 : padX + (i / (count - 1)) * usableW;
    const y = yFor(b.value ?? 0);
    return { x, y };
  });

  if (points.length === 1) {
    const p = points[0];
    return {
      linePath: `M ${padX.toFixed(1)} ${p.y.toFixed(1)} L ${(width - padX).toFixed(1)} ${p.y.toFixed(1)}`,
      fillPath: "",
      points,
      zeroY,
    };
  }

  // Compute monotone slopes (Fritsch-Carlson).
  const n = points.length;
  const dx: number[] = [];
  const dy: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(points[i + 1].x - points[i].x);
    dy.push(points[i + 1].y - points[i].y);
    m.push(dy[i] / (dx[i] || 1));
  }

  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = m[0];
  tangents[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (m[i - 1] + m[i]) / 2;
    }
  }

  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(m[i]) < 1e-6) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / m[i];
      const b = tangents[i + 1] / m[i];
      const h = Math.hypot(a, b);
      if (h > 3) {
        const t = 3 / h;
        tangents[i] = t * a * m[i];
        tangents[i + 1] = t * b * m[i];
      }
    }
  }

  let linePath = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const segDx = dx[i] / 3;
    const cp1x = p0.x + segDx;
    const cp1y = clamp(p0.y + tangents[i] * segDx, padY, height - padY);
    const cp2x = p1.x - segDx;
    const cp2y = clamp(p1.y - tangents[i + 1] * segDx, padY, height - padY);
    linePath += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }

  const first = points[0];
  const last = points[n - 1];
  const fillPath = `${linePath} L ${last.x.toFixed(1)} ${zeroY.toFixed(1)} L ${first.x.toFixed(1)} ${zeroY.toFixed(1)} Z`;

  return { linePath, fillPath, points, zeroY };
}
