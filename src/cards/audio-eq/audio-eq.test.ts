import { describe, expect, it, vi } from "vitest";
import "../../index";
import type { HomeAssistant } from "../../shared/ha-types";
import {
  buildEqCurve,
  extractBandLabel,
  formatBalanceValue,
  formatNumberValue,
  resolveAudioEqModel,
  snapToStep,
} from "./discovery";
import type { AudioEqCard } from "./audio-eq-card";

function makeTriadHass(opts: { includeOptional?: boolean } = {}): {
  hass: HomeAssistant;
  callService: ReturnType<typeof vi.fn>;
} {
  const includeOptional = opts.includeOptional ?? true;
  const callService = vi.fn();

  const states: HomeAssistant["states"] = {
    "media_player.triad_ams_kitchen": {
      entity_id: "media_player.triad_ams_kitchen",
      state: "playing",
      attributes: {
        friendly_name: "Triad AMS Kitchen",
        output_channel: 1,
        input_channel: 2,
        source: "Sonos Port",
      },
    },
    "media_player.triad_ams_patio": {
      entity_id: "media_player.triad_ams_patio",
      state: "off",
      attributes: {
        friendly_name: "Triad AMS Patio",
        output_channel: 2,
        input_channel: 1,
      },
    },
    "number.triad_ams_kitchen_bass": {
      entity_id: "number.triad_ams_kitchen_bass",
      state: "2.5",
      attributes: {
        friendly_name: "Triad AMS Kitchen Bass",
        output_channel: 1,
        min: -12,
        max: 12,
        step: 0.5,
        unit_of_measurement: "dB",
      },
    },
    "number.triad_ams_kitchen_treble": {
      entity_id: "number.triad_ams_kitchen_treble",
      state: "-1.0",
      attributes: {
        friendly_name: "Triad AMS Kitchen Treble",
        output_channel: 1,
        min: -12,
        max: 12,
        step: 0.5,
        unit_of_measurement: "dB",
      },
    },
    "number.triad_ams_kitchen_balance": {
      entity_id: "number.triad_ams_kitchen_balance",
      state: "-3.5",
      attributes: {
        friendly_name: "Triad AMS Kitchen Balance",
        output_channel: 1,
        min: -12,
        max: 12,
        step: 0.5,
        unit_of_measurement: "dB",
      },
    },
    "switch.triad_ams_kitchen_loudness": {
      entity_id: "switch.triad_ams_kitchen_loudness",
      state: "on",
      attributes: {
        friendly_name: "Triad AMS Kitchen Loudness",
        output_channel: 1,
      },
    },
    "number.triad_ams_patio_bass": {
      entity_id: "number.triad_ams_patio_bass",
      state: "4.0",
      attributes: {
        friendly_name: "Triad AMS Patio Bass",
        output_channel: 2,
        min: -12,
        max: 12,
        step: 0.5,
        unit_of_measurement: "dB",
      },
    },
  };

  const entities: NonNullable<HomeAssistant["entities"]> = {
    "media_player.triad_ams_kitchen": {
      entity_id: "media_player.triad_ams_kitchen",
      device_id: "triad_dev_1",
      platform: "triad_ams",
    },
    "media_player.triad_ams_patio": {
      entity_id: "media_player.triad_ams_patio",
      device_id: "triad_dev_1",
      platform: "triad_ams",
    },
    "number.triad_ams_kitchen_bass": {
      entity_id: "number.triad_ams_kitchen_bass",
      device_id: "triad_dev_1",
      platform: "triad_ams",
      translation_key: "bass",
    },
    "number.triad_ams_kitchen_treble": {
      entity_id: "number.triad_ams_kitchen_treble",
      device_id: "triad_dev_1",
      platform: "triad_ams",
      translation_key: "treble",
    },
    "number.triad_ams_kitchen_balance": {
      entity_id: "number.triad_ams_kitchen_balance",
      device_id: "triad_dev_1",
      platform: "triad_ams",
      translation_key: "balance",
    },
    "switch.triad_ams_kitchen_loudness": {
      entity_id: "switch.triad_ams_kitchen_loudness",
      device_id: "triad_dev_1",
      platform: "triad_ams",
      translation_key: "loudness",
    },
    "number.triad_ams_patio_bass": {
      entity_id: "number.triad_ams_patio_bass",
      device_id: "triad_dev_1",
      platform: "triad_ams",
      translation_key: "bass",
    },
  };

  if (includeOptional) {
    const freqs = ["63 Hz", "250 Hz", "1 kHz", "4 kHz", "16 kHz"];
    const vals = ["3.0", "1.5", "-2.0", "0.5", "2.0"];
    freqs.forEach((freq, idx) => {
      const band = idx + 1;
      const eid = `number.triad_ams_kitchen_eq_${band}`;
      states[eid] = {
        entity_id: eid,
        state: vals[idx],
        attributes: {
          friendly_name: `Triad AMS Kitchen EQ ${band} · ${freq}`,
          output_channel: 1,
          min: -12,
          max: 12,
          step: 0.5,
          unit_of_measurement: "dB",
        },
      };
      entities[eid] = {
        entity_id: eid,
        device_id: "triad_dev_1",
        platform: "triad_ams",
        translation_key: "eq_band",
      };
    });

    states["select.triad_ams_kitchen_output_mode"] = {
      entity_id: "select.triad_ams_kitchen_output_mode",
      state: "stereo",
      attributes: {
        friendly_name: "Triad AMS Kitchen Output Mode",
        output_channel: 1,
        options: ["stereo", "mono"],
      },
    };
    entities["select.triad_ams_kitchen_output_mode"] = {
      entity_id: "select.triad_ams_kitchen_output_mode",
      device_id: "triad_dev_1",
      platform: "triad_ams",
      translation_key: "output_mode",
    };

    states["number.triad_ams_kitchen_hardware_max_volume"] = {
      entity_id: "number.triad_ams_kitchen_hardware_max_volume",
      state: "85",
      attributes: {
        friendly_name: "Triad AMS Kitchen Hardware Max Volume",
        output_channel: 1,
        min: 1,
        max: 100,
        step: 1,
        unit_of_measurement: "%",
      },
    };
    entities["number.triad_ams_kitchen_hardware_max_volume"] = {
      entity_id: "number.triad_ams_kitchen_hardware_max_volume",
      device_id: "triad_dev_1",
      platform: "triad_ams",
      translation_key: "max_volume",
    };

    states["button.triad_ams_kitchen_reset_eq"] = {
      entity_id: "button.triad_ams_kitchen_reset_eq",
      state: "unknown",
      attributes: {
        friendly_name: "Triad AMS Kitchen Reset EQ",
        output_channel: 1,
      },
    };
    entities["button.triad_ams_kitchen_reset_eq"] = {
      entity_id: "button.triad_ams_kitchen_reset_eq",
      device_id: "triad_dev_1",
      platform: "triad_ams",
      translation_key: "reset_eq",
    };

    states["number.triad_ams_sonos_port_input_gain"] = {
      entity_id: "number.triad_ams_sonos_port_input_gain",
      state: "-1.5",
      attributes: {
        friendly_name: "Triad AMS Sonos Port Input Gain",
        input_channel: 2,
        min: -12,
        max: 12,
        step: 0.5,
        unit_of_measurement: "dB",
      },
    };
    entities["number.triad_ams_sonos_port_input_gain"] = {
      entity_id: "number.triad_ams_sonos_port_input_gain",
      device_id: "triad_dev_1",
      platform: "triad_ams",
      translation_key: "input_gain",
    };
  }

  return {
    callService,
    hass: {
      states,
      entities,
      devices: {
        triad_dev_1: {
          id: "triad_dev_1",
          name: "Triad AMS",
          manufacturer: "Triad",
          model: "AMS-8",
        },
      },
      callService,
    },
  };
}

describe("audio-eq discovery and math helpers", () => {
  it("snaps values to step and formats dB and balance cleanly", () => {
    expect(snapToStep(2.3, -12, 12, 0.5)).toBe(2.5);
    expect(snapToStep(-15, -12, 12, 0.5)).toBe(-12);
    expect(snapToStep(-0.01, -12, 12, 0.5)).toBe(0);
    expect(formatNumberValue(3.5, "dB")).toBe("+3.5 dB");
    expect(formatNumberValue(0, "dB")).toBe("0 dB");
    expect(formatNumberValue(-2, "dB")).toBe("-2 dB");
    expect(formatBalanceValue(0)).toBe("Center");
    expect(formatBalanceValue(-3.5)).toBe("L 3.5");
    expect(formatBalanceValue(4)).toBe("R 4");
    expect(extractBandLabel("Triad AMS Kitchen EQ 3 · 1 kHz", "number.x", 3)).toBe("1 kHz");
  });

  it("auto-discovers all Triad AMS DSP entities for a zone and its routed input gain", () => {
    const { hass } = makeTriadHass({ includeOptional: true });
    const model = resolveAudioEqModel(hass, {
      type: "custom:audio-eq-card",
      entity: "media_player.triad_ams_kitchen",
    });

    expect(model.title).toBe("Kitchen");
    expect(model.subtitle).toBe("Sonos Port");
    expect(model.zones.map((z) => z.label)).toEqual(["Kitchen", "Patio"]);
    expect(model.bands.map((b) => [b.label, b.value])).toEqual([
      ["63 Hz", 3],
      ["250 Hz", 1.5],
      ["1 kHz", -2],
      ["4 kHz", 0.5],
      ["16 kHz", 2],
    ]);
    expect(model.bass?.value).toBe(2.5);
    expect(model.treble?.value).toBe(-1);
    expect(model.balance?.value).toBe(-3.5);
    expect(model.loudness?.isOn).toBe(true);
    expect(model.outputMode?.currentOption).toBe("stereo");
    expect(model.maxVolume?.value).toBe(85);
    expect(model.activeInputGain?.entityId).toBe("number.triad_ams_sonos_port_input_gain");
    expect(model.resetEq?.entityId).toBe("button.triad_ams_kitchen_reset_eq");
    expect(model.hasMissingOptionalDsp).toBe(false);
  });

  it("flags disabled-entities hint on Triad devices when optional EQ bands are not enabled", () => {
    const { hass } = makeTriadHass({ includeOptional: false });
    const model = resolveAudioEqModel(hass, {
      type: "custom:audio-eq-card",
      entity: "media_player.triad_ams_kitchen",
    });

    expect(model.bands).toHaveLength(0);
    expect(model.bass?.value).toBe(2.5);
    expect(model.loudness?.isOn).toBe(true);
    expect(model.hasMissingOptionalDsp).toBe(true);
  });

  it("supports switching zones and manual generic entity configs", () => {
    const { hass } = makeTriadHass({ includeOptional: true });
    const patio = resolveAudioEqModel(
      hass,
      { type: "custom:audio-eq-card", entity: "media_player.triad_ams_kitchen" },
      2
    );
    expect(patio.title).toBe("Patio");
    expect(patio.bass?.entityId).toBe("number.triad_ams_patio_bass");
    expect(patio.bands).toHaveLength(0);

    const generic = resolveAudioEqModel(hass, {
      type: "custom:audio-eq-card",
      title: "Custom Amp",
      bands: [{ entity: "number.triad_ams_kitchen_eq_1", label: "Sub" }],
      bass: "number.triad_ams_patio_bass",
    });
    expect(generic.title).toBe("Custom Amp");
    expect(generic.bands).toHaveLength(1);
    expect(generic.bands[0].label).toBe("Sub");
    expect(generic.bass?.value).toBe(4);
  });

  it("generates bounded monotone SVG curve paths for EQ bands", () => {
    const { hass } = makeTriadHass({ includeOptional: true });
    const model = resolveAudioEqModel(hass, {
      type: "custom:audio-eq-card",
      entity: "media_player.triad_ams_kitchen",
    });
    const curve = buildEqCurve(model.bands, 320, 88);
    expect(curve.points).toHaveLength(5);
    expect(curve.linePath.startsWith("M ")).toBe(true);
    expect(curve.fillPath.endsWith(" Z")).toBe(true);
    for (const pt of curve.points) {
      expect(pt.y).toBeGreaterThanOrEqual(12);
      expect(pt.y).toBeLessThanOrEqual(76);
    }
  });
});

describe("audio-eq-card Web Component", () => {
  it("registers custom element and window.customCards entry", () => {
    expect(customElements.get("audio-eq-card")).toBeDefined();
    expect(customElements.get("audio-eq-card-editor")).toBeDefined();
    expect(window.customCards?.some((c) => c.type === "audio-eq-card")).toBe(true);
  });

  it("renders faders, toggles Loudness, switches Output Mode, and requires 2-step Reset EQ", async () => {
    const { hass, callService } = makeTriadHass({ includeOptional: true });
    const el = document.createElement("audio-eq-card") as AudioEqCard;
    el.setConfig({
      type: "custom:audio-eq-card",
      entity: "media_player.triad_ams_kitchen",
    });
    el.hass = hass;
    document.body.appendChild(el);
    await el.updateComplete;

    const root = el.shadowRoot!;
    expect(root.querySelectorAll(".fader-col").length).toBe(5);
    expect(root.querySelector(".curve-svg")).not.toBeNull();

    // Toggle Loudness (currently on -> calls switch.turn_off)
    const loudnessBtn = root.querySelector<HTMLButtonElement>(".toggle-pill")!;
    loudnessBtn.click();
    expect(callService).toHaveBeenCalledWith("switch", "turn_off", {
      entity_id: "switch.triad_ams_kitchen_loudness",
    });

    // Switch Output Mode to mono
    const segBtns = Array.from(root.querySelectorAll<HTMLButtonElement>(".seg-btn"));
    segBtns.find((b) => b.textContent?.trim() === "Mono")!.click();
    expect(callService).toHaveBeenCalledWith("select", "select_option", {
      entity_id: "select.triad_ams_kitchen_output_mode",
      option: "mono",
    });

    // Reset EQ requires 2 clicks (arm then confirm)
    const resetBtn = root.querySelector<HTMLButtonElement>(".reset-btn")!;
    resetBtn.click();
    await el.updateComplete;
    expect(resetBtn.textContent?.trim()).toBe("Confirm Reset?");
    expect(callService).not.toHaveBeenCalledWith(
      "button",
      "press",
      expect.anything()
    );

    resetBtn.click();
    await el.updateComplete;
    expect(callService).toHaveBeenCalledWith("button", "press", {
      entity_id: "button.triad_ams_kitchen_reset_eq",
    });

    // Keyboard adjustment on Band 1 (currently 3.0 dB -> ArrowUp -> 3.5 dB)
    const firstFader = root.querySelector<HTMLElement>(".v-track-hit")!;
    firstFader.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    expect(callService).toHaveBeenCalledWith("number", "set_value", {
      entity_id: "number.triad_ams_kitchen_eq_1",
      value: 3.5,
    });

    el.remove();
  });
});
