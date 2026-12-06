# Smokedetector Card

A Home Assistant dashboard card that shows **many smoke and CO detectors** neatly stacked:
location, state icon, battery icon and a mute button per detector, plus a **"Mute all"** button at the top.
It can also set up an automation that sends **critical notifications** to your phones when an alarm goes off.

Built for the [X-Sense integration](https://github.com/Jarnsen/ha-xsense-component_test) (auto-discovery of
smoke, CO and combo alarms), but works with any smoke / CO `binary_sensor`.

![Smokedetector Card – light theme](https://raw.githubusercontent.com/benkrebs/smokedetector-card/main/docs/screenshot-light.png)
![Smokedetector Card – dark theme](https://raw.githubusercontent.com/benkrebs/smokedetector-card/main/docs/screenshot-dark.png)

## Features

- One row per detector: **location** (area, device name or your own), **state icon**, **signal bars** (1–4), **battery icon** (+ %), **LED switch** (icon color = LED on / off), **mute button**.
- States: ready, smoke alarm, CO alarm, alarm silenced, fault (malfunction / end of life), unreachable, unknown.
- **Configurable color per state** and per battery level (theme color names or any CSS color), optional custom icons.
- **Mute all** button in the header – pulses red while an alarm is active.
- Alarms are pulled to the top, the alarming row pulses.
- **Critical notifications** (iOS critical alert / Android alarm stream) with a "Mute all" action button – sent by a
  Home Assistant automation, so they work even when no dashboard is open.
- Zero configuration with X-Sense: all smoke / CO / combo alarms are discovered automatically.
- **Short names**: "Rauchmelder Küche" becomes "Küche" (optional, own words configurable).
- Every icon (state, signal, battery, LED, mute) can be shown or hidden.
- Visual editor, German and English.

<!-- ha-marketplace:exclude-start -->
## Installation

### Marketplace (Home Assistant 2026.11+) / HACS

[![Open your Home Assistant instance and open a repository in the Marketplace.](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=benkrebs&repository=smokedetector-card&category=plugin)

Or open **Settings → Marketplace**, add `https://github.com/benkrebs/smokedetector-card` as a custom repository
of type **Dashboard**, install it and reload the browser. The Marketplace adds the dashboard resource for you.

On Home Assistant before 2026.11 use the
[HACS link](https://my.home-assistant.io/redirect/hacs_repository/?owner=benkrebs&repository=smokedetector-card&category=plugin) instead.

### Manual

Download `smokedetector-card.js` from the [latest release](https://github.com/benkrebs/smokedetector-card/releases/latest),
copy it to `config/www/`, and add `/local/smokedetector-card.js` as a dashboard resource of type **JavaScript module**.
<!-- ha-marketplace:exclude-end -->

## Quick start

```yaml
type: custom:smokedetector-card
```

Without `devices` / `detectors` the card discovers every X-Sense smoke, CO and combo alarm (base stations are skipped).
Without X-Sense it falls back to every `binary_sensor` with device class `smoke` or `carbon_monoxide`.

A typical configuration:

```yaml
type: custom:smokedetector-card
title: Rauchmelder
devices:              # pick devices in the visual editor; order = display order
  - 1a2b3c…           # device ids
detectors:            # optional fine tuning per detector (YAML)
  - device_id: 4d5e6f…
    name: Kinderzimmer
colors:
  alarm: red
  muted: amber
  ok: green
battery_colors:
  low: orange
notifications:
  targets:
    - notify.mobile_app_bens_iphone
    - notify.mobile_app_pixel_8
```

## Options

| Option               | Default        | Description                                                                         |
| -------------------- | -------------- | ----------------------------------------------------------------------------------- |
| `title`              | `Rauchmelder`  | Card title (localized default).                                                     |
| `devices`            | –              | List of device ids. Entities are discovered per device.                             |
| `detectors`          | –              | List of detector objects (see below) or plain device / entity ids.                  |
| `show_header`        | `true`         | Show title, summary and "Mute all".                                                 |
| `show_mute_all`      | `true`         | Show the "Mute all" button.                                                         |
| `mute_all_mode`      | `all`          | `all`: press mute on every detector. `alarming`: only detectors that alarm (falls back to all when none does). |
| `show_state_icon`    | `true`         | Show the state icon at the start of each row.                                       |
| `show_battery`       | `true`         | Show the battery icon.                                                              |
| `show_battery_level` | `true`         | Show the battery percentage.                                                        |
| `show_signal`        | `true`         | Show the signal strength (4 bars = very good, 1 bar = very weak).                   |
| `show_led`           | `true`         | Show the LED on / off switch (amber icon = on, grey = off).                         |
| `show_mute`          | `true`         | Show the mute button in each row.                                                   |
| `mute_only_when_alarming` | –         | `true`: enable the mute buttons (per row and "Mute all") only while an alarm is active. `false`: always enabled. Not set: only X-Sense MQTT mute buttons are limited to alarms, everything else behaves as before. |
| `show_self_test`     | `false`        | Show a self-test button in each row (tap twice to start). Disabled during an alarm. |
| `local_first`        | `false`        | **Experimental.** Merge the X-Sense cloud and MQTT device of the same detector into one row: MQTT entities win, the cloud fills the gaps. See "Local first" below. |
| `show_self_test_all` | `false`        | Show a "Test all detectors" button in the header that starts the self-test of every detector that has one (tap twice). Disabled during an alarm. |
| `show_fire_drill`    | `false`        | Show a fire drill button in the header (tap twice to start). Disabled during an alarm. |
| `fire_drill_entities`| discovered     | Fire drill entities (`button`, `siren` or `script`). Default: the MQTT siren `siren.*_fire_drill` of an X-Sense base station (device manufacturer X-Sense or model `SBS*`), otherwise the X-Sense cloud `button.*_fire_drill`. Sirens of other devices are only used when listed here. |
| `fire_drill_duration`| –              | Optional. Not set: the drill uses the duration currently set on the base station (`select.*_fire_drill_duration`). Set, e.g. `"60 sec"`: the card selects this option on the base station before every drill (it stays saved there). The visual editor offers the base station's options as a dropdown and shows the current setting. X-Sense MQTT only; cloud drills always last 30 seconds. |
|                      |                | **Untested:** while an MQTT drill siren is on, the drill button turns into a **Stop** button (`siren.turn_off`, no confirmation). Not verified on real hardware yet. |
| `shorten_names`      | `true`         | Remove words like "Rauchmelder", "Feuermelder", "CO-Melder", "smoke detector", "X-Sense" from discovered names ("Rauchmelder Küche" → "Küche"). Names you set yourself are never changed; if two detectors would end up with the same name, the full name is kept. |
| `name_strip_words`   | –              | Additional words to remove, e.g. `[XS01-M, Etage]`.                                 |
| `sort`               | `alarm_first`  | `alarm_first`, `config` or `name`.                                                  |
| `co_threshold`       | `50`           | CO ppm from which an alarm of a combo detector is shown as CO alarm.                |
| `battery_low`        | `35`           | Battery % below which the battery counts as low (X-Sense reports 0 / 33 / 67 / 100). |
| `battery_critical`   | `10`           | Battery % below which the battery counts as critical.                               |
| `colors`             | see below      | Color per state: `ok`, `alarm`, `co_alarm`, `muted`, `fault`, `offline`, `unknown`. |
| `battery_colors`     | see below      | Color per battery level: `high`, `medium`, `low`, `critical`, `unknown`.            |
| `icons`              | see below      | Icon per state, e.g. `alarm: mdi:fire-alert`.                                       |
| `notifications`      | –              | Critical notifications, see below.                                                  |

Colors accept Home Assistant theme color names (`red`, `deep-orange`, `amber`, `green`, `primary`, …) or any CSS color
(`#e53935`, `rgb(…)`, `var(--my-color)`). Defaults follow your theme: `--success-color`, `--error-color`,
`--warning-color`, `--disabled-color`.

### Detector options

| Option                | Description                                                                                     |
| --------------------- | ----------------------------------------------------------------------------------------------- |
| `device_id`           | Device to discover entities from.                                                               |
| `name`                | Location shown in the row. Default: area of the device, then device name.                       |
| `alarm_entity`        | `binary_sensor` that is `on` during an alarm.                                                   |
| `mute_entity`         | Entity that mutes the detector: `button`, `input_button`, `script`, `scene`, `switch`, `input_boolean`, `automation`. |
| `mute_action`         | Instead of `mute_entity`: `{ action: script.mute_kitchen, data: {…}, target: {…} }`.            |
| `mute_state_entity`   | `binary_sensor` that is `on` while the alarm is silenced.                                       |
| `battery_entity`      | Battery `sensor` (%) or battery `binary_sensor` (`on` = low).                                   |
| `status_entity`       | Status `sensor` (`normal`, `low_battery`, `malfunction`, `end_of_life`).                        |
| `co_entity`           | CO `sensor` in ppm (combo detectors).                                                           |
| `connectivity_entity` | `binary_sensor` that is `off` when the detector is offline.                                     |
| `life_end_entity`     | `binary_sensor` that is `on` at end of life.                                                    |
| `signal_entity`       | Signal `sensor`: X-Sense `rf_level` (`good` / `moderate` / `weak` / `no_signal`), dBm, `%` or a 0–3 level. |
| `led_entity`          | `switch` (or `light` / `input_boolean`) that turns the detector LED on / off.                   |
| `co_alarm_entity`     | Separate CO alarm `binary_sensor` of combo detectors (X-Sense MQTT: `*_coalarm`).               |
| `fault_entity`        | `binary_sensor` (or list) that is `on` on a fault (X-Sense MQTT: `*_smokefault`, `*_cofault`).  |
| `cloud_device_id`     | **Experimental.** Cloud device of the same detector, for `local_first` when automatic matching is not possible. |
| `test_entity`         | Button that starts the self-test (X-Sense: `button.*_device_test`, MQTT: `button.*_self_test`). |

Every entity you leave out is discovered from `device_id` (or from the device of `alarm_entity`).

## Critical notifications

```yaml
notifications:
  targets:                       # notify actions; "mobile_app_x" is short for "notify.mobile_app_x"
    - notify.mobile_app_bens_iphone
    - notify.mobile_app_pixel_8
  critical: true                 # default
  mute_action: true              # "Mute all" button in the notification (default)
  notify_clear: false            # send "all clear" when every detector is quiet again
  url: /lovelace/safety          # open this dashboard when the notification is tapped
  automation_id: smokedetector_card
  title: "🔥 {{ location }}"     # optional Jinja templates, variables: location, is_co
  message: "Alarm in {{ location }}!"
```

A card only runs while a dashboard is open, so notifications are sent by an **automation in Home Assistant**.
The card generates it from your configuration: when you are an administrator, the card shows
**"Create"** (or **"Update"** after you changed detectors or notification options). One click saves the automation
`automation.<automation_id>` through Home Assistant's automation editor API; it then runs on the server.

What the automation does:

1. Triggers when any detector's alarm entity turns `on`.
2. Sends the notification to every target in parallel:
   - **iOS**: `push.sound.critical: 1`, `volume: 1.0`, `interruption-level: critical` – plays even in silent / focus mode.
     Allow *Critical Alerts* for the Home Assistant app in the iOS settings.
   - **Android**: `ttl: 0`, `priority: high`, `channel: alarm_stream` – delivered immediately on the alarm stream,
     bypassing Do Not Disturb.
   - Other notify services (Telegram, e-mail, …) get title and message only.
3. If someone taps **"Mute all"** in the notification within 30 minutes, every detector's mute button is pressed.

The automation is overwritten on every update from the card – change the card, not the automation.
Use different `automation_id`s when you use several cards with notifications.

## X-Sense notes

The card uses these entities of the X-Sense integration (matched by their translation key, so renamed entity ids keep working):

| Entity                                         | Used for                  |
| ---------------------------------------------- | ------------------------- |
| `binary_sensor.*_alarm_status`                 | Alarm state               |
| `binary_sensor.*` *Device silenced*            | Alarm silenced            |
| `button.*_mute`                                | Mute button               |
| `sensor.*_battery`                             | Battery                   |
| `sensor.*_device_status`                       | Low battery / malfunction / end of life |
| `binary_sensor.*_end_of_life`                  | End of life               |
| `sensor.*_co`                                  | CO ppm (combo detectors)  |

The state entities of X-Sense are pushed through MQTT and are read-only – they cannot mute anything. Muting therefore
always goes through the **`button.*_mute`** entities, which X-Sense creates for models whose app offers a mute action.
For a model without a mute button, point `mute_entity` / `mute_action` at a script of your own.

Interconnected detectors sound together, but `alarm_status` may only be reported by the detector that actually detected
smoke. That's why `mute_all_mode` defaults to `all`: "Mute all" presses mute on every detector. Failures of detectors
that are not alarming are ignored during an alarm.

> **Safety:** this card is a convenience. It does not replace the detectors themselves, their own app notifications,
> or an emergency call. Test your setup with the detectors' test button.

## X-Sense via local MQTT (SBS50)

With base station firmware 1.8.7 the SBS50 can publish its detectors to your own MQTT broker using
Home Assistant MQTT discovery, without the X-Sense cloud. The card discovers these detectors automatically
(every MQTT `binary_sensor.*_smoke_status`, `*_co_status` or `*_heat_status`) and uses:

| Entity                                        | Used for                    |
| --------------------------------------------- | --------------------------- |
| `binary_sensor.*_smoke_status`                | Alarm state                 |
| `binary_sensor.*_co_status`                   | CO alarm (combo detectors)  |
| `binary_sensor.*_mute_status`                 | Alarm silenced              |
| `binary_sensor.*_battery_status`              | Battery low                 |
| `binary_sensor.*_smoke_fault_status` / `*_co_fault_status` | Fault          |
| `binary_sensor.*_end_of_life`                 | End of life                 |
| `binary_sensor.*_online_status`               | Reachable                   |
| `button.*_mute` / `button.*_self_test`        | Mute / self-test            |
| `siren.*_fire_drill`, `select.*_fire_drill_duration` | Fire drill (base station) |

The MQTT mute button is available all the time, so the card itself decides when muting makes sense
(`mute_only_when_alarming`). Fire drill durations are the options of the base station's select, e.g.
`fire_drill_duration: "60 sec"`. The CO entities of combo detectors are not verified on real hardware yet;
if your entity ids differ, set the entities per detector in YAML.

### Local first (cloud + MQTT) – experimental

> **Experimental:** off by default (`local_first: true` turns it on) and not tested with real devices yet.

If a detector is set up through the X-Sense cloud integration **and** through MQTT, the card shows it once:
every entity that MQTT provides is used (alarm, mute, battery low, fault, online, self-test), and only what MQTT
does not provide (signal, LED, device status, CO ppm) comes from the cloud. The location name comes from the
area, otherwise from the cloud device's name.

The cloud integration does not expose serial numbers, so the card pairs a MQTT and a cloud device automatically
only when they are the only detectors of the same model in the same area. Otherwise pair them yourself:

```yaml
detectors:
  - device_id: <MQTT device id>
    cloud_device_id: <cloud device id>
```

## Development

```bash
npm install
npm run check        # typecheck, unit tests, build to dist/
npm run demo && python3 -m http.server   # open http://localhost:8000/demo/
```

Releases: publish a GitHub release `vX.Y.Z`; the release workflow builds the card and attaches
`smokedetector-card.js`, which the Marketplace installs.

## License

MIT
