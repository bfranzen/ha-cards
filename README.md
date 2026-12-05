# HA Cards

[![HACS Custom](https://img.shields.io/badge/HACS-Custom-41BDF5.svg)](https://github.com/hacs/integration)
[![GitHub Release](https://img.shields.io/github/v/release/bfranzen/ha-cards)](https://github.com/bfranzen/ha-cards/releases)
[![CI](https://github.com/bfranzen/ha-cards/actions/workflows/ci.yml/badge.svg)](https://github.com/bfranzen/ha-cards/actions/workflows/ci.yml)
[![HACS Validation](https://github.com/bfranzen/ha-cards/actions/workflows/hacs.yml/badge.svg)](https://github.com/bfranzen/ha-cards/actions/workflows/hacs.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Custom Home Assistant Lovelace cards packaged in a single HACS-compatible bundle.

[![Open your Home Assistant instance and open a repository inside the Home Assistant Community Store.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=bfranzen&repository=ha-cards&category=plugin)

## Cards Included

### Audio EQ Card (`custom:audio-eq-card`)

A native-themed graphic equalizer and DSP control card built for multi-zone amplifiers like the **Triad AMS** (`bharat/homeassistant-triad-ams` v2026.12.4+), and compatible with **any** Home Assistant integration exposing `number`, `switch`, `select`, or `button` audio controls (Sonos, WiiM, MiniDSP, Denon/Yamaha, template entities, etc.).

#### Features
- **Zero-config Triad AMS auto-discovery:** Point the card at any Triad AMS `media_player` entity and it automatically finds that zone's 5-band EQ (with live `Hz`/`kHz` labels), Bass, Treble, Balance, Loudness, Output Mode (Stereo/Mono), Hardware Max Volume, Reset EQ, and the currently routed Input Gain.
- **Built-in Zone Switcher:** Tune every zone on your Triad AMS from a single card.
- **Live SVG EQ Curve + Bipolar Vertical Faders:** Boost/cut fills expand cleanly from `0 dB`, with double-click/double-tap to snap back to `0 dB` and full keyboard accessibility.
- **Socket-friendly commits:** Sends `number.set_value` on release by default so dragging never floods TCP amps (optional `live_update: true` throttled mode available).
- **Confirm-guarded Reset EQ:** Two-tap confirmation prevents accidental overwrites of installer room calibrations.
- **Visual GUI Editor:** Full card picker and configuration editor in Home Assistant.

> **Note for Triad AMS users:** In `homeassistant-triad-ams`, 5-band EQ, Output Mode, Hardware Max Volume, Input Gains, and Reset EQ are disabled by default to keep auto-generated dashboards tidy. Enable the ones you want under **Settings → Devices & Services → Triad AMS** and they will appear in the card automatically.
> 
<img width="389" height="920" alt="image" src="https://github.com/user-attachments/assets/fb487971-7279-44c1-81e6-6dda52d7a5e2" />
---

## Installation

### Via HACS (Custom Repository)
1. Open **HACS → Frontend** (or **HACS** → 3-dot menu → **Custom repositories**).
2. Add `https://github.com/bfranzen/ha-cards` with category **Dashboard** (Plugin).
3. Install **HA Cards** and reload your browser.

### Manual
Download `ha-cards.js` from the latest [GitHub Release](https://github.com/bfranzen/ha-cards/releases), place it in `/config/www/ha-cards.js`, and add it as a Lovelace JavaScript Module resource (`/local/ha-cards.js`).

---

## Usage Examples

### Triad AMS (Auto-Discovery)
```yaml
type: custom:audio-eq-card
entity: media_player.triad_ams_living_room
```

### Triad AMS (Pinned to One Zone, All Input Gains Visible)
```yaml
type: custom:audio-eq-card
entity: media_player.triad_ams_living_room
show_zone_selector: false
show_all_input_gains: true
```

### Generic Amp / Custom Entities
```yaml
type: custom:audio-eq-card
title: Studio Monitors
bands:
  - entity: number.amp_eq_63hz
    label: 63 Hz
  - entity: number.amp_eq_250hz
    label: 250 Hz
  - entity: number.amp_eq_1khz
    label: 1 kHz
  - entity: number.amp_eq_4khz
    label: 4 kHz
  - entity: number.amp_eq_16khz
    label: 16 kHz
bass: number.amp_bass
treble: number.amp_treble
balance: number.amp_balance
loudness: switch.amp_loudness
output_mode: select.amp_output_mode
max_volume: number.amp_max_volume
input_gain: number.amp_input_1_gain
reset_eq: button.amp_reset_eq
```

### Configuration Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `entity` | `string` | — | Anchor `media_player` (or DSP entity) for auto-discovery. |
| `device_id` | `string` | — | Optional explicit device ID for auto-discovery. |
| `output_channel` | `number` | — | Optional output channel when using `device_id`. |
| `title` | `string` | Auto | Card title override. |
| `bands` | `list` | Auto | Explicit list of EQ `number` entity IDs or `{ entity, label }` objects. |
| `bass` / `treble` / `balance` | `string` | Auto | Explicit `number` entity overrides. |
| `loudness` | `string` | Auto | Explicit `switch` entity override. |
| `output_mode` | `string` | Auto | Explicit `select` entity override. |
| `max_volume` | `string` | Auto | Explicit hardware max volume `number` entity override. |
| `input_gain` | `string` | Auto | Explicit single input gain `number` entity override. |
| `input_gains` | `list` | Auto | Explicit list of input gain entities or `{ entity, label }` objects. |
| `reset_eq` | `string` | Auto | Explicit `button` entity override. |
| `show_zone_selector` | `boolean` | `true` | Show zone switcher tabs when multiple zones exist on the device. |
| `show_curve` | `boolean` | `true` | Show the live SVG frequency-response curve above the EQ faders. |
| `show_tone` | `boolean` | `true` | Show Bass, Treble, and Balance sliders. |
| `show_dsp_controls` | `boolean` | `true` | Show Loudness, Output Mode, and Hardware Max Volume controls. |
| `show_input_gain` | `boolean` | `true` | Show the routed input's gain trim slider. |
| `show_all_input_gains` | `boolean` | `false` | Show all enabled input gain sliders on the device. |
| `show_disabled_hint` | `boolean` | `true` | Show a tip if Triad AMS optional EQ entities are not yet enabled. |
| `live_update` | `boolean` | `false` | Send throttled `number.set_value` updates while dragging instead of on release. |
| `compact` | `boolean` | `false` | Tighter vertical spacing for dense dashboards. |

## Development

```bash
npm install
npm test
npm run build
```
