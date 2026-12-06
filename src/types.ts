/** Minimal subset of the Home Assistant frontend `hass` object used by this card. */
export interface HassEntityState {
  entity_id: string;
  state: string;
  attributes: Record<string, unknown> & {
    friendly_name?: string;
    device_class?: string;
    unit_of_measurement?: string;
  };
  last_changed?: string;
  last_updated?: string;
}

export interface HassEntityRegistryEntry {
  entity_id: string;
  name?: string | null;
  device_id?: string | null;
  area_id?: string | null;
  platform?: string;
  translation_key?: string | null;
  entity_category?: string | null;
  hidden?: boolean;
}

export interface HassDevice {
  id: string;
  name?: string | null;
  name_by_user?: string | null;
  area_id?: string | null;
  model?: string | null;
  manufacturer?: string | null;
}

export interface HassArea {
  area_id: string;
  name: string;
}

export interface HomeAssistant {
  states: Record<string, HassEntityState>;
  entities: Record<string, HassEntityRegistryEntry>;
  devices: Record<string, HassDevice>;
  areas: Record<string, HassArea>;
  services: Record<string, Record<string, unknown>>;
  language: string;
  user?: { name?: string; is_admin?: boolean; is_owner?: boolean };
  callService(
    domain: string,
    service: string,
    data?: Record<string, unknown>,
    target?: Record<string, unknown>,
    notifyOnError?: boolean,
  ): Promise<unknown>;
  callApi<T = unknown>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, data?: unknown): Promise<T>;
}

/** Visual state of a single detector. */
export type DetectorState = "ok" | "alarm" | "co_alarm" | "muted" | "fault" | "offline" | "unknown";

export type SignalBars = 0 | 1 | 2 | 3 | 4;

export type BatteryLevel = "high" | "medium" | "low" | "critical" | "unknown";

export interface MuteActionConfig {
  /** Action in `domain.service` form, e.g. `script.mute_kitchen`. */
  action: string;
  data?: Record<string, unknown>;
  target?: Record<string, unknown>;
}

/** One detector as written in the card YAML. Everything except one of `device_id` / `alarm_entity` is optional. */
export interface DetectorConfig {
  device_id?: string;
  name?: string;
  alarm_entity?: string;
  /** Separate CO alarm `binary_sensor` of combo detectors (X-Sense MQTT: `*_coalarm`). */
  co_alarm_entity?: string;
  mute_entity?: string;
  mute_state_entity?: string;
  battery_entity?: string;
  status_entity?: string;
  co_entity?: string;
  connectivity_entity?: string;
  life_end_entity?: string;
  /** Signal sensor: X-Sense `rf_level` enum, dBm, `%` or a 0–3 level. */
  signal_entity?: string;
  /** Switch that turns the detector LED on / off. */
  led_entity?: string;
  /** `binary_sensor`(s) that are `on` while the detector reports a fault (X-Sense MQTT: smoke / CO fault). */
  fault_entity?: string | string[];
  /** Button that starts the detector's self-test. */
  test_entity?: string;
  /** EXPERIMENTAL (`local_first`): cloud device of the same physical detector. */
  cloud_device_id?: string;
  mute_action?: MuteActionConfig;
}

export interface NotificationConfig {
  /** Notify actions, e.g. `notify.mobile_app_bens_iphone`. */
  targets?: string[];
  /** Send as critical alert (iOS: critical sound, Android: alarm_stream channel). Default true. */
  critical?: boolean;
  /** Jinja template. Variables: `location`, `is_co`. */
  title?: string;
  /** Jinja template. Variables: `location`, `is_co`. */
  message?: string;
  /** Add a "mute all" action button to the notification. Default true. */
  mute_action?: boolean;
  /** Dashboard path opened when the notification is tapped, e.g. `/lovelace/safety`. */
  url?: string;
  /** Id of the generated automation. Default `smokedetector_card`. */
  automation_id?: string;
  /** Also send a notification when every detector is clear again. Default false. */
  notify_clear?: boolean;
}

export type SortMode = "alarm_first" | "config" | "name";
export type MuteAllMode = "all" | "alarming";

export interface CardConfig {
  type: string;
  title?: string;
  /** Device ids picked in the visual editor. */
  devices?: string[];
  /** Detailed per-detector configuration (YAML). */
  detectors?: (DetectorConfig | string)[];
  show_mute_all?: boolean;
  mute_all_mode?: MuteAllMode;
  show_battery?: boolean;
  show_battery_level?: boolean;
  show_signal?: boolean;
  show_led?: boolean;
  show_state_icon?: boolean;
  show_mute?: boolean;
  /** Only enable mute buttons while an alarm is active. Unset: only for X-Sense MQTT mute buttons. */
  mute_only_when_alarming?: boolean;
  /** Show a self-test button per detector. Default false. */
  show_self_test?: boolean;
  /** EXPERIMENTAL: merge X-Sense cloud and MQTT devices of the same detector, preferring MQTT. Default false. */
  local_first?: boolean;
  /** Show a button in the header that starts the self-test of every detector. Default false. */
  show_self_test_all?: boolean;
  /** Show a fire drill button for the base station(s) in the header. Default false. */
  show_fire_drill?: boolean;
  /** Fire drill entities (`button` / `siren` / `script`). Default: discovered X-Sense base stations. */
  fire_drill_entities?: string[];
  /** Fire drill duration, written to the base station's duration `select` before the drill starts. */
  fire_drill_duration?: string;
  /** Remove words like "Rauchmelder" / "smoke detector" from discovered names. Default true. */
  shorten_names?: boolean;
  /** Extra words removed from discovered names (in addition to the built-in list). */
  name_strip_words?: string[];
  show_header?: boolean;
  sort?: SortMode;
  co_threshold?: number;
  battery_low?: number;
  battery_critical?: number;
  colors?: Partial<Record<DetectorState, string>>;
  battery_colors?: Partial<Record<BatteryLevel, string>>;
  icons?: Partial<Record<DetectorState, string>>;
  notifications?: NotificationConfig;
}

/** A detector after entity discovery. */
export interface ResolvedDetector {
  key: string;
  name: string;
  deviceName?: string;
  alarmEntity?: string;
  coAlarmEntity?: string;
  muteEntity?: string;
  muteStateEntity?: string;
  batteryEntity?: string;
  statusEntity?: string;
  coEntity?: string;
  connectivityEntity?: string;
  lifeEndEntity?: string;
  signalEntity?: string;
  ledEntity?: string;
  faultEntities?: string[];
  testEntity?: string;
  muteAction?: MuteActionConfig;
}

export interface DetectorView {
  detector: ResolvedDetector;
  state: DetectorState;
  battery: BatteryLevel;
  batteryPercent?: number;
  coPpm?: number;
  /** 1 (very weak) … 4 (very good) signal bars, 0 = unknown, undefined = no signal entity. */
  signalBars?: SignalBars;
  /** LED switch state, undefined = no LED entity. */
  led?: "on" | "off" | "unavailable";
  /** The detector has a usable mute entity / action. */
  canMute: boolean;
  /** The mute button is enabled right now (respects `mute_only_when_alarming`). */
  muteEnabled: boolean;
  /** The detector has a usable self-test button. */
  canTest: boolean;
}

/** A base station fire drill, after discovery. */
export interface FireDrill {
  entity: string;
  /** `select` that holds the drill duration, if the base station has one. */
  durationEntity?: string;
}
