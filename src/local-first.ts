/**
 * EXPERIMENTAL – "local first": show an X-Sense detector that exists via the cloud integration and via MQTT
 * as one row. Opt-in with `local_first: true`. Kept in this module so it can be removed in one piece.
 */
import { ALARM_DEVICE_CLASSES, cloudDetectorDevices, deviceClass, isXsenseMqttEntity, MQTT_ALARM_ID } from "./discovery";
import type { CardConfig, DetectorConfig, HomeAssistant, ResolvedDetector } from "./types";

const domainOf = (entityId: string): string => entityId.split(".", 1)[0];

/** Detectors the X-Sense base station publishes through MQTT (an alarm `binary_sensor` on an X-Sense MQTT device). */
function mqttDetectorDevices(hass: HomeAssistant): Set<string> {
  const devices = new Set<string>();
  for (const e of Object.values(hass.entities ?? {})) {
    if (!e.device_id || domainOf(e.entity_id) !== "binary_sensor" || !isXsenseMqttEntity(hass, e.entity_id)) continue;
    if (ALARM_DEVICE_CLASSES.includes(deviceClass(hass, e.entity_id) ?? "") || MQTT_ALARM_ID.test(e.entity_id)) {
      devices.add(e.device_id);
    }
  }
  return devices;
}

/**
 * "Local first": pairs of MQTT device → cloud device that are the same physical detector. The cloud integration
 * exposes no serial number, so pairs come from `cloud_device_id` in the YAML or, automatically, from the only
 * MQTT and the only cloud detector of the same model in the same area.
 */
export function pairLocalCloud(hass: HomeAssistant, config: CardConfig): Map<string, string> {
  const pairs = new Map<string, string>();
  if (config.local_first !== true) return pairs;
  const cloud = cloudDetectorDevices(hass);
  const mqtt = mqttDetectorDevices(hass);
  if (!cloud.size || !mqtt.size) return pairs;

  const manual = (config.detectors ?? []).filter(
    (d): d is DetectorConfig & { device_id: string; cloud_device_id: string } =>
      typeof d !== "string" && !!d.device_id && !!d.cloud_device_id,
  );
  for (const d of manual) pairs.set(d.device_id, d.cloud_device_id);
  const taken = new Set(pairs.values());

  const groupKey = (deviceId: string): string | undefined => {
    const device = hass.devices?.[deviceId];
    return device?.area_id && device.model ? `${device.area_id}|${device.model.toLowerCase()}` : undefined;
  };
  const groups = new Map<string, { mqtt: string[]; cloud: string[] }>();
  const add = (deviceId: string, side: "mqtt" | "cloud") => {
    const key = groupKey(deviceId);
    if (!key) return;
    const group = groups.get(key) ?? { mqtt: [], cloud: [] };
    group[side].push(deviceId);
    groups.set(key, group);
  };
  for (const id of mqtt) if (!pairs.has(id)) add(id, "mqtt");
  for (const id of cloud) if (!taken.has(id)) add(id, "cloud");
  for (const group of groups.values()) {
    if (group.mqtt.length === 1 && group.cloud.length === 1) pairs.set(group.mqtt[0], group.cloud[0]);
  }
  return pairs;
}

/** Entities of the MQTT device win; the paired cloud device only fills what MQTT does not expose. */
export function mergeLocalFirst(local: Partial<ResolvedDetector>, cloud?: Partial<ResolvedDetector> | ""): Partial<ResolvedDetector> {
  if (!cloud) return local;
  const merged: Partial<ResolvedDetector> = { ...cloud };
  for (const [key, value] of Object.entries(local) as [keyof ResolvedDetector, unknown][]) {
    if (value !== undefined && !(Array.isArray(value) && value.length === 0)) Object.assign(merged, { [key]: value });
  }
  return merged;
}
