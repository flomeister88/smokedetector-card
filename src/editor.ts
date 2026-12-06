import { isXsenseMqttEntity } from "./discovery";
import type { BatteryLevel, CardConfig, DetectorState, HomeAssistant } from "./types";

type Schema = Record<string, unknown>;

const LABELS: Record<"de" | "en", Record<string, string>> = {
  de: {
    title: "Titel",
    devices: "Rauchmelder (leer = automatisch alle erkennen)",
    display: "Darstellung",
    show_header: "Kopfzeile anzeigen",
    show_mute_all: "Taste „Alle stummschalten“",
    show_battery: "Batterie-Icon",
    show_battery_level: "Batterie in %",
    show_signal: "Signalstärke",
    show_led: "LED-Schalter",
    show_state_icon: "Zustands-Icon",
    show_mute: "Stummschalt-Taste pro Melder",
    local_first: "Experimentell – Lokal zuerst: Cloud- und MQTT-Gerät eines Melders zusammenführen",
    local_first_helper:
      "Experimentell, noch nicht mit echten Geräten getestet. Gibt es einen X-Sense-Melder über Cloud und MQTT, zeigt die Karte eine Zeile mit den MQTT-Entitäten und ergänzt nur Fehlendes (z. B. Signal, LED) aus der Cloud. Zugeordnet wird automatisch über gleichen Bereich und gleiches Modell, wenn das eindeutig ist; sonst per cloud_device_id im YAML.",
    mute_only_when_alarming: "Stummschalten nur während eines Alarms",
    mute_only_helper: "Nicht gesetzt: gilt nur für X-Sense-Melder über MQTT, Cloud-Melder verhalten sich wie bisher.",
    show_self_test: "Selbsttest-Taste pro Melder",
    show_fire_drill: "Taste „Alarmübung“ (Basisstation)",
    show_self_test_all: "Taste „Alle Melder testen“",
    fire_drill_entities: "Alarmübung-Entitäten (leer = X-Sense automatisch erkennen)",
    fire_drill_duration: "Dauer der Alarmübung (optional)",
    fire_drill_duration_helper:
      "Leer lassen: Es gilt die an der Basisstation eingestellte Dauer (aktuell: {current}). Mit einer Auswahl wird diese Dauer vor jeder Übung an der Basisstation eingestellt und bleibt dort gespeichert. Gilt nur für X-Sense über MQTT; über die Cloud dauert die Übung immer 30 Sekunden.",
    unknown_value: "unbekannt",
    tests_section: "Selbsttest und Alarmübung",
    fire_drill_helper:
      "Nur X-Sense: Verwendet wird die MQTT-Sirene einer X-Sense-Basisstation (Hersteller X-Sense oder Modell SBS…) oder, falls es die nicht gibt, die Übungstaste der X-Sense-Cloud-Integration. Andere Sirenen nur, wenn du sie unten unter „Alarmübung-Entitäten“ einträgst.",
    tests_helper:
      "Beide Tasten müssen zweimal angetippt werden. Die Alarmübung lässt alle verbundenen Melder laut auslösen.",
    icons_section: "Angezeigte Icons",
    shorten_names: "Namen kürzen („Rauchmelder“ o. ä. entfernen)",
    name_strip_words: "Zusätzlich entfernte Wörter",
    mute_all_mode: "„Alle stummschalten“ betrifft",
    sort: "Sortierung",
    co_threshold: "CO-Schwelle für CO-Alarm",
    colors: "Farben – Zustand",
    battery_colors: "Farben – Batterie",
    notifications: "Kritische Benachrichtigungen",
    targets: "Benachrichtigungsziele (z. B. notify.mobile_app_mein_handy)",
    critical: "Als kritische Benachrichtigung senden (umgeht Stumm/Fokus)",
    mute_action: "Taste „Alle stummschalten“ in der Benachrichtigung",
    notify_clear: "Entwarnung senden, wenn alle Melder ruhig sind",
    url: "Beim Antippen öffnen (z. B. /lovelace/sicherheit)",
    automation_id: "ID der erzeugten Automation",
    n_title: "Titel (Jinja, Variablen: location, is_co)",
    n_message: "Text (Jinja, Variablen: location, is_co)",
    ok: "Bereit",
    alarm: "Rauchalarm",
    co_alarm: "CO-Alarm",
    muted: "Stummgeschaltet",
    fault: "Störung",
    offline: "Nicht erreichbar",
    unknown: "Unbekannt",
    b_high: "Voll",
    b_medium: "Mittel",
    b_low: "Schwach",
    b_critical: "Leer / kritisch",
    b_unknown: "Unbekannt",
    mode_all: "Alle Melder",
    mode_alarming: "Nur auslösende Melder",
    sort_alarm_first: "Alarme zuerst",
    sort_config: "Wie konfiguriert",
    sort_name: "Nach Name",
    name_strip_helper:
      "Gilt nur für automatisch ermittelte Namen (Bereich / Gerätename), nicht für selbst vergebene. Würden zwei Melder dadurch gleich heißen, bleibt der volle Name.",
    notifications_helper:
      "Benachrichtigungen werden von einer Automation in Home Assistant verschickt – auch wenn kein Dashboard offen ist. Nach dem Speichern zeigt die Karte (für Admins) eine Schaltfläche zum Anlegen/Aktualisieren der Automation.",
  },
  en: {
    title: "Title",
    devices: "Smoke detectors (empty = auto-discover all)",
    display: "Display",
    show_header: "Show header",
    show_mute_all: "“Mute all” button",
    show_battery: "Battery icon",
    show_battery_level: "Battery percentage",
    show_signal: "Signal strength",
    show_led: "LED switch",
    show_state_icon: "State icon",
    show_mute: "Mute button per detector",
    local_first: "Experimental – local first: merge the cloud and MQTT device of a detector",
    local_first_helper:
      "Experimental, not tested with real devices yet. If an X-Sense detector exists via cloud and MQTT, the card shows one row with the MQTT entities and only adds what is missing (e.g. signal, LED) from the cloud. Devices are matched automatically by same area and model when that is unique; otherwise set cloud_device_id in YAML.",
    mute_only_when_alarming: "Only allow muting during an alarm",
    mute_only_helper: "Not set: only applies to X-Sense detectors via MQTT; cloud detectors keep the original behavior.",
    show_self_test: "Self-test button per detector",
    show_fire_drill: "“Fire drill” button (base station)",
    show_self_test_all: "“Test all detectors” button",
    fire_drill_entities: "Fire drill entities (empty = discover X-Sense)",
    fire_drill_duration: "Fire drill duration (optional)",
    fire_drill_duration_helper:
      "Leave empty to use the duration set on the base station (currently: {current}). If you pick one, it is set on the base station before every drill and stays saved there. Only for X-Sense via MQTT; via the cloud a drill always lasts 30 seconds.",
    unknown_value: "unknown",
    tests_section: "Self-test and fire drill",
    fire_drill_helper:
      "X-Sense only: uses the MQTT siren of an X-Sense base station (manufacturer X-Sense or model SBS…), otherwise the X-Sense cloud integration's drill button. Other sirens only if you add them under “Fire drill entities” below.",
    tests_helper: "Both buttons need two taps. The fire drill makes every linked detector sound loudly.",
    icons_section: "Visible icons",
    shorten_names: "Shorten names (remove “smoke detector” etc.)",
    name_strip_words: "Additional words to remove",
    mute_all_mode: "“Mute all” affects",
    sort: "Sort order",
    co_threshold: "CO threshold for CO alarm",
    colors: "Colors – state",
    battery_colors: "Colors – battery",
    notifications: "Critical notifications",
    targets: "Notify targets (e.g. notify.mobile_app_my_phone)",
    critical: "Send as critical notification (bypasses silent / focus)",
    mute_action: "“Mute all” button in the notification",
    notify_clear: "Send all-clear when every detector is quiet",
    url: "Open on tap (e.g. /lovelace/safety)",
    automation_id: "Id of the generated automation",
    n_title: "Title (Jinja, variables: location, is_co)",
    n_message: "Message (Jinja, variables: location, is_co)",
    ok: "Ready",
    alarm: "Smoke alarm",
    co_alarm: "CO alarm",
    muted: "Silenced",
    fault: "Fault",
    offline: "Unreachable",
    unknown: "Unknown",
    b_high: "Full",
    b_medium: "Medium",
    b_low: "Low",
    b_critical: "Empty / critical",
    b_unknown: "Unknown",
    mode_all: "All detectors",
    mode_alarming: "Only alarming detectors",
    sort_alarm_first: "Alarms first",
    sort_config: "As configured",
    sort_name: "By name",
    name_strip_helper:
      "Only applies to discovered names (area / device name), not to names you set. If two detectors would end up with the same name, the full name is kept.",
    notifications_helper:
      "Notifications are sent by an automation in Home Assistant – even when no dashboard is open. After saving, the card shows admins a button to create/update that automation.",
  },
};

function labels(): Record<string, string> {
  const lang = (document.documentElement.lang || navigator.language || "en").slice(0, 2).toLowerCase();
  return lang === "de" ? LABELS.de : LABELS.en;
}

const STATES: DetectorState[] = ["ok", "alarm", "co_alarm", "muted", "fault", "offline", "unknown"];
const BATTERY: BatteryLevel[] = ["high", "medium", "low", "critical", "unknown"];

/**
 * The base station's fire drill duration `select` (X-Sense MQTT): its options, e.g. `["30 sec", "60 sec"]`,
 * and the current setting. No options when no such entity exists, then the editor falls back to a text field.
 */
export function fireDrillDuration(hass?: HomeAssistant): { options: string[]; current?: string } {
  if (!hass) return { options: [] };
  for (const e of Object.values(hass.entities ?? {})) {
    if (!e.entity_id.startsWith("select.") || !/fire_?drill_?duration$/.test(e.entity_id)) continue;
    if (!isXsenseMqttEntity(hass, e.entity_id)) continue;
    const state = hass.states[e.entity_id];
    const options = state?.attributes.options;
    if (!Array.isArray(options) || !options.length) continue;
    const current = state && !["unknown", "unavailable", ""].includes(state.state) ? state.state : undefined;
    return { options: options.map(String), current };
  }
  return { options: [] };
}

/** Schema for Home Assistant's built-in form editor (`getConfigForm`). */
export function configForm(hass?: HomeAssistant) {
  const duration = fireDrillDuration(hass);
  const durations = duration.options;
  const l = labels();
  const colorGrid = (keys: string[], labelPrefix = ""): Schema => ({
    type: "grid",
    name: "",
    column_min_width: "140px",
    schema: keys.map((key) => ({ name: key, label: l[labelPrefix + key], selector: { ui_color: {} } })),
  });
  const schema: Schema[] = [
    { name: "title", selector: { text: {} } },
    {
      name: "devices",
      selector: {
        device: {
          multiple: true,
          entity: [
            { domain: "binary_sensor", device_class: ["smoke", "carbon_monoxide", "heat", "gas"] },
            { integration: "xsense", domain: "button" },
          ],
        },
      },
    },
    {
      type: "expandable",
      name: "",
      title: l.display,
      schema: [
        {
          type: "grid",
          name: "",
          schema: [
            { name: "show_header", selector: { boolean: {} }, default: true },
            { name: "show_mute_all", selector: { boolean: {} }, default: true },
          ],
        },
        { name: "mute_only_when_alarming", selector: { boolean: {} } },
        { name: "local_first", selector: { boolean: {} } },
        { name: "shorten_names", selector: { boolean: {} }, default: true },
        { name: "name_strip_words", selector: { text: { multiple: true } } },
        {
          name: "mute_all_mode",
          selector: {
            select: {
              mode: "dropdown",
              options: [
                { value: "all", label: l.mode_all },
                { value: "alarming", label: l.mode_alarming },
              ],
            },
          },
        },
        {
          name: "sort",
          selector: {
            select: {
              mode: "dropdown",
              options: [
                { value: "alarm_first", label: l.sort_alarm_first },
                { value: "config", label: l.sort_config },
                { value: "name", label: l.sort_name },
              ],
            },
          },
        },
        { name: "co_threshold", selector: { number: { min: 1, max: 1000, mode: "box", unit_of_measurement: "ppm" } } },
      ],
    },
    {
      type: "expandable",
      name: "",
      title: l.icons_section,
      schema: [
        {
          type: "grid",
          name: "",
          schema: [
            { name: "show_state_icon", selector: { boolean: {} }, default: true },
            { name: "show_signal", selector: { boolean: {} }, default: true },
            { name: "show_battery", selector: { boolean: {} }, default: true },
            { name: "show_battery_level", selector: { boolean: {} }, default: true },
            { name: "show_led", selector: { boolean: {} }, default: true },
            { name: "show_mute", selector: { boolean: {} }, default: true },
          ],
        },
      ],
    },
    {
      type: "expandable",
      name: "",
      title: l.tests_section,
      schema: [
        {
          type: "grid",
          name: "",
          schema: [
            { name: "show_self_test", selector: { boolean: {} } },
            { name: "show_self_test_all", selector: { boolean: {} } },
            { name: "show_fire_drill", selector: { boolean: {} } },
          ],
        },
        {
          name: "fire_drill_entities",
          selector: { entity: { multiple: true, domain: ["button", "siren", "script"] } },
        },
        {
          name: "fire_drill_duration",
          selector: durations.length
            ? { select: { mode: "dropdown", options: durations.map((value) => ({ value, label: value })) } }
            : { text: {} },
        },
      ],
    },
    { type: "expandable", name: "colors", title: l.colors, schema: [colorGrid(STATES)] },
    { type: "expandable", name: "battery_colors", title: l.battery_colors, schema: [colorGrid(BATTERY, "b_")] },
    {
      type: "expandable",
      name: "notifications",
      title: l.notifications,
      schema: [
        { name: "targets", selector: { text: { multiple: true } } },
        {
          type: "grid",
          name: "",
          schema: [
            { name: "critical", selector: { boolean: {} }, default: true },
            { name: "mute_action", selector: { boolean: {} }, default: true },
            { name: "notify_clear", selector: { boolean: {} } },
          ],
        },
        { name: "url", selector: { text: {} } },
        { name: "automation_id", selector: { text: {} } },
        { name: "title", label: l.n_title, selector: { text: {} } },
        { name: "message", label: l.n_message, selector: { text: { multiline: true } } },
      ],
    },
  ];

  return {
    schema,
    computeLabel: (field: { name: string; label?: string }) => field.label ?? l[field.name],
    computeHelper: (field: { name: string }) =>
      field.name === "targets"
        ? l.notifications_helper
        : field.name === "name_strip_words"
          ? l.name_strip_helper
          : field.name === "local_first"
            ? l.local_first_helper
          : field.name === "mute_only_when_alarming"
            ? l.mute_only_helper
            : field.name === "fire_drill_duration"
              ? l.fire_drill_duration_helper.replace("{current}", duration.current ?? l.unknown_value)
            : field.name === "show_self_test"
            ? l.tests_helper
            : field.name === "show_fire_drill"
            ? l.fire_drill_helper
            : undefined,
    assertConfig: (config: CardConfig) => {
      if (config.notifications !== undefined && typeof config.notifications !== "object") {
        throw new Error("`notifications` must be an object.");
      }
    },
  };
}
