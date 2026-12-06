import { mergeLocalFirst, pairLocalCloud } from "./local-first";
import { shortenName } from "./names";
import type {
  CardConfig,
  DetectorConfig,
  FireDrill,
  HassEntityRegistryEntry,
  HomeAssistant,
  ResolvedDetector,
} from "./types";

const XSENSE_PLATFORM = "xsense";
const MQTT_PLATFORM = "mqtt";
/**
 * Entity id suffixes of the X-Sense SBS50 base station's local MQTT discovery (firmware 1.8.7), e.g.
 * `binary_sensor.smoke_alarm_sbs50…_00000001_smoke_status`. The object ids of the discovery topics
 * (`…_smokealarm`, `…_smokefault`, `…_lifeend`) are matched as well, in case HA uses those.
 */
export const MQTT_ALARM_ID = /_(smoke|co|heat)_?(alarm|status)$/;
const MQTT_CO_ALARM_ID = /_co_?(alarm|status)$/;
const MQTT_FAULT_ID = /_(smoke|co|heat)_?fault(_status)?$/;
export const ALARM_DEVICE_CLASSES = ["smoke", "carbon_monoxide", "heat", "gas"];

const domainOf = (entityId: string): string => entityId.split(".", 1)[0];

/**
 * An entity the X-Sense base station published through MQTT discovery: platform `mqtt` and a device whose
 * manufacturer is X-Sense or whose model is a base station (`SBS50`). Other MQTT devices are never matched.
 */
export function isXsenseMqttEntity(hass: HomeAssistant, entityId?: string): boolean {
  const entry = entityId ? hass.entities?.[entityId] : undefined;
  if (entry?.platform !== MQTT_PLATFORM || !entry.device_id) return false;
  const device = hass.devices?.[entry.device_id];
  return /x-?sense/i.test(device?.manufacturer ?? "") || /^SBS/i.test(device?.model ?? "");
}

export function deviceClass(hass: HomeAssistant, entityId: string): string | undefined {
  return hass.states[entityId]?.attributes.device_class;
}

function entitiesOfDevice(hass: HomeAssistant, deviceId: string): HassEntityRegistryEntry[] {
  return Object.values(hass.entities ?? {}).filter((e) => e.device_id === deviceId);
}

type Matcher = (e: HassEntityRegistryEntry) => boolean;

/** Return the first entity that satisfies the earliest matcher (matchers are ordered by preference). */
function pick(entries: HassEntityRegistryEntry[], ...matchers: Matcher[]): string | undefined {
  for (const matcher of matchers) {
    const hit = entries.find(matcher);
    if (hit) return hit.entity_id;
  }
  return undefined;
}

/** Find the relevant entities of one device (X-Sense first, generic device classes as fallback). */
export function discoverDeviceEntities(hass: HomeAssistant, deviceId: string): Partial<ResolvedDetector> {
  const entries = entitiesOfDevice(hass, deviceId);
  const is = (domain: string) => (e: HassEntityRegistryEntry) => domainOf(e.entity_id) === domain;
  const tk = (domain: string, ...keys: string[]): Matcher => (e) =>
    is(domain)(e) && !!e.translation_key && keys.includes(e.translation_key);
  const dc = (domain: string, ...classes: string[]): Matcher => (e) =>
    is(domain)(e) && classes.includes(deviceClass(hass, e.entity_id) ?? "");
  const id = (domain: string, re: RegExp): Matcher => (e) => is(domain)(e) && re.test(e.entity_id);

  // MQTT-only matchers come last, so the cloud integration and other devices resolve exactly as before.
  // These match any MQTT device, not only X-Sense; they only add to what the original matchers find.
  const mq = (domain: string, re: RegExp): Matcher => (e) => e.platform === MQTT_PLATFORM && id(domain, re)(e);

  const alarmEntity = pick(
    entries,
    tk("binary_sensor", "alarm_status"),
    dc("binary_sensor", "smoke"),
    dc("binary_sensor", "carbon_monoxide"),
    dc("binary_sensor", ...ALARM_DEVICE_CLASSES),
    tk("binary_sensor", "alarm_active"),
    mq("binary_sensor", MQTT_ALARM_ID),
  );
  const coAlarmEntity = pick(entries, mq("binary_sensor", MQTT_CO_ALARM_ID));
  return {
    alarmEntity,
    coAlarmEntity: coAlarmEntity !== alarmEntity ? coAlarmEntity : undefined,
    muteEntity: pick(entries, tk("button", "mute"), id("button", /_(mute|stumm|silence|hush)$/)),
    muteStateEntity: pick(
      entries,
      tk("binary_sensor", "mute_status", "mute"),
      id("binary_sensor", /(silenced|stummgeschaltet|mute_status|_muted?$)/),
    ),
    batteryEntity: pick(entries, dc("sensor", "battery"), dc("binary_sensor", "battery"), mq("binary_sensor", /_battery(_status)?$/)),
    statusEntity: pick(entries, tk("sensor", "device_status")),
    coEntity: pick(
      entries,
      tk("sensor", "co_reading"),
      (e) => dc("sensor", "carbon_monoxide")(e) && !/peak/i.test(`${e.translation_key ?? ""}${e.entity_id}`),
      mq("sensor", /_co_?ppm$/),
    ),
    connectivityEntity: pick(
      entries,
      tk("binary_sensor", "connected"),
      dc("binary_sensor", "connectivity"),
      mq("binary_sensor", /_online(_status)?$/),
    ),
    lifeEndEntity: pick(entries, tk("binary_sensor", "is_life_end"), mq("binary_sensor", /_(life_?end|end_of_life)$/)),
    signalEntity: pick(
      entries,
      tk("sensor", "rf_level"),
      tk("sensor", "wifi_rssi_level"),
      tk("sensor", "wifi_rssi"),
      dc("sensor", "signal_strength"),
    ),
    ledEntity: pick(entries, tk("switch", "led_light"), id("switch", /_led(_light)?$/)),
    faultEntities: entries.filter(mq("binary_sensor", MQTT_FAULT_ID)).map((e) => e.entity_id),
    testEntity: pick(entries, tk("button", "test"), mq("button", /_self_?test$/)),
  };
}

function deviceDisplayName(hass: HomeAssistant, deviceId?: string | null): string | undefined {
  if (!deviceId) return undefined;
  const device = hass.devices?.[deviceId];
  return device?.name_by_user || device?.name || undefined;
}

function areaName(hass: HomeAssistant, entityId?: string, deviceId?: string | null): string | undefined {
  const entityArea = entityId ? hass.entities?.[entityId]?.area_id : undefined;
  const areaId = entityArea || (deviceId ? hass.devices?.[deviceId]?.area_id : undefined);
  return areaId ? hass.areas?.[areaId]?.name : undefined;
}

/** Devices of the X-Sense cloud integration that are detectors (base stations skipped). */
export function cloudDetectorDevices(hass: HomeAssistant): Set<string> {
  const entries = Object.values(hass.entities ?? {});
  const xsenseDevices = new Set<string>();
  for (const e of entries) {
    if (e.platform !== XSENSE_PLATFORM || !e.device_id) continue;
    if (domainOf(e.entity_id) !== "binary_sensor" || e.translation_key !== "alarm_status") continue;
    const model = hass.devices?.[e.device_id]?.model ?? "";
    if (/^SBS/i.test(model)) continue; // base station
    const siblings = entitiesOfDevice(hass, e.device_id);
    const isDetector = siblings.some(
      (s) =>
        s.translation_key === "device_status" ||
        s.translation_key === "is_life_end" ||
        (domainOf(s.entity_id) === "button" && s.translation_key === "mute") ||
        ALARM_DEVICE_CLASSES.includes(deviceClass(hass, s.entity_id) ?? ""),
    );
    if (isDetector) xsenseDevices.add(e.device_id);
  }
  return xsenseDevices;
}

/** Auto-discovery: every X-Sense smoke / CO / heat alarm, or – without X-Sense – every smoke / CO binary sensor. */
export function autoDiscover(hass: HomeAssistant): DetectorConfig[] {
  const xsenseDevices = cloudDetectorDevices(hass);
  if (xsenseDevices.size) return [...xsenseDevices].map((device_id) => ({ device_id }));

  const result: DetectorConfig[] = [];
  const seenDevices = new Set<string>();
  for (const state of Object.values(hass.states ?? {})) {
    if (domainOf(state.entity_id) !== "binary_sensor") continue;
    if (!["smoke", "carbon_monoxide"].includes(state.attributes.device_class ?? "")) continue;
    const deviceId = hass.entities?.[state.entity_id]?.device_id;
    if (deviceId) {
      if (seenDevices.has(deviceId)) continue;
      seenDevices.add(deviceId);
      result.push({ device_id: deviceId });
    } else {
      result.push({ alarm_entity: state.entity_id });
    }
  }
  return result;
}

function normalize(entry: DetectorConfig | string, hass: HomeAssistant): DetectorConfig {
  if (typeof entry !== "string") return entry;
  if (entry.includes(".")) return { alarm_entity: entry };
  return hass.devices?.[entry] ? { device_id: entry } : { alarm_entity: entry };
}

/** Turn the card configuration into a list of detectors with concrete entity ids. */
export function resolveDetectors(hass: HomeAssistant, config: CardConfig): ResolvedDetector[] {
  let entries: DetectorConfig[] = [
    ...(config.devices ?? []).map((device_id) => ({ device_id })),
    ...(config.detectors ?? []).map((d) => normalize(d, hass)),
  ];
  const auto = entries.length === 0;
  const pairs = pairLocalCloud(hass, config);
  const cloudToMqtt = new Map([...pairs].map(([mqtt, cloud]) => [cloud, mqtt]));
  if (auto) {
    entries = autoDiscover(hass);
    // With cloud detectors present, auto-discovery lists only those; add the paired MQTT twins (local first).
    if (pairs.size) entries = entries.map((e) => (e.device_id && cloudToMqtt.has(e.device_id) ? { device_id: cloudToMqtt.get(e.device_id) } : e));
  }

  const shorten = config.shorten_names !== false;
  /** Full (unshortened) name per detector key, only for names that were shortened. */
  const fullNames = new Map<string, string>();

  const seen = new Set<string>();
  const detectors: ResolvedDetector[] = [];
  for (const entry of entries) {
    let deviceId = entry.device_id ?? (entry.alarm_entity ? hass.entities?.[entry.alarm_entity]?.device_id : undefined) ?? undefined;
    // Local first: a cloud device with an MQTT twin is shown as the MQTT device, the cloud fills the gaps.
    if (deviceId && !entry.alarm_entity && cloudToMqtt.has(deviceId)) deviceId = cloudToMqtt.get(deviceId);
    const cloudId = deviceId ? pairs.get(deviceId) : undefined;
    const found = deviceId ? mergeLocalFirst(discoverDeviceEntities(hass, deviceId), cloudId && discoverDeviceEntities(hass, cloudId)) : {};
    const alarmEntity = entry.alarm_entity ?? found.alarmEntity;
    const key = deviceId ?? alarmEntity ?? "";
    if (!key) continue;
    // A device listed in `devices` and again in `detectors` is shown once, with the detailed YAML winning.
    if (seen.has(key)) {
      const idx = detectors.findIndex((d) => d.key === key);
      if (idx >= 0) detectors.splice(idx, 1);
    }
    seen.add(key);

    // The MQTT device is named like "Smoke Alarm(SBS50…_00000001)"; the cloud device carries the app's name.
    const deviceName =
      (deviceId && hass.devices?.[deviceId]?.name_by_user) || deviceDisplayName(hass, cloudId) || deviceDisplayName(hass, deviceId);
    const friendly = alarmEntity ? hass.states[alarmEntity]?.attributes.friendly_name : undefined;
    let name = entry.name;
    if (!name) {
      const full =
        areaName(hass, alarmEntity, deviceId) || areaName(hass, undefined, cloudId) || deviceName || friendly || alarmEntity || key;
      name = shorten ? shortenName(full, config.name_strip_words ?? []) : full;
      if (name !== full) fullNames.set(key, full);
      else fullNames.delete(key);
    }
    detectors.push({
      key,
      name,
      deviceName,
      alarmEntity,
      coAlarmEntity: entry.co_alarm_entity ?? (entry.alarm_entity ? undefined : found.coAlarmEntity),
      muteEntity: entry.mute_entity ?? found.muteEntity,
      muteStateEntity: entry.mute_state_entity ?? found.muteStateEntity,
      batteryEntity: entry.battery_entity ?? found.batteryEntity,
      statusEntity: entry.status_entity ?? found.statusEntity,
      coEntity: entry.co_entity ?? found.coEntity,
      connectivityEntity: entry.connectivity_entity ?? found.connectivityEntity,
      lifeEndEntity: entry.life_end_entity ?? found.lifeEndEntity,
      signalEntity: entry.signal_entity ?? found.signalEntity,
      ledEntity: entry.led_entity ?? found.ledEntity,
      faultEntities: entry.fault_entity !== undefined ? [entry.fault_entity].flat() : found.faultEntities,
      testEntity: entry.test_entity ?? found.testEntity,
      muteAction: entry.mute_action,
    });
  }
  // Shortening must not make two detectors look the same: keep the full name for those.
  if (fullNames.size) {
    const count = new Map<string, number>();
    for (const det of detectors) count.set(det.name, (count.get(det.name) ?? 0) + 1);
    for (const det of detectors) {
      const full = fullNames.get(det.key);
      if (full && (count.get(det.name) ?? 0) > 1) det.name = full;
    }
  }
  if (auto) detectors.sort((a, b) => a.name.localeCompare(b.name));
  return detectors;
}

/**
 * Fire drill of the base station(s). Configured entities win. Otherwise the X-Sense base station's MQTT siren
 * (`siren.*_fire_drill`, with its `select.*_fire_drill_duration`) is preferred over the cloud button,
 * so a base station that is set up both ways does not start two drills.
 */
export function resolveFireDrills(hass: HomeAssistant, config: CardConfig): FireDrill[] {
  const entries = Object.values(hass.entities ?? {});
  const durationOf = (deviceId?: string | null): string | undefined =>
    deviceId
      ? entries.find(
          (e) =>
            e.device_id === deviceId &&
            domainOf(e.entity_id) === "select" &&
            /fire_?drill_?duration$/.test(e.entity_id) &&
            isXsenseMqttEntity(hass, e.entity_id),
        )?.entity_id
      : undefined;
  const drill = (entity: string): FireDrill => ({ entity, durationEntity: durationOf(hass.entities?.[entity]?.device_id) });

  if (config.fire_drill_entities?.length) return config.fire_drill_entities.map(drill);
  const mqtt = entries.filter(
    (e) => domainOf(e.entity_id) === "siren" && /fire_?drill$/.test(e.entity_id) && isXsenseMqttEntity(hass, e.entity_id),
  );
  if (mqtt.length) return mqtt.map((e) => drill(e.entity_id));
  // The cloud integration has a drill button on every detector; linked detectors sound together, so one is enough.
  const cloud = entries.find(
    (e) => e.platform === XSENSE_PLATFORM && domainOf(e.entity_id) === "button" && e.translation_key === "fire_drill",
  );
  return cloud ? [drill(cloud.entity_id)] : [];
}
