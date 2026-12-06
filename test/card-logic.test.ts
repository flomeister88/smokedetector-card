import { describe, expect, it } from "vitest";
import { buildAutomation, normalizeTargets } from "../src/automation";
import { resolveDetectors, resolveFireDrills } from "../src/discovery";
import { pairLocalCloud } from "../src/local-first";
import { fireDrillDuration } from "../src/editor";
import { shortenName } from "../src/names";
import { buildView, fireDrillCalls, muteCall, runningDrills, signalBars, sortViews } from "../src/state";
import { resolveColor } from "../src/theme";
import type { CardConfig } from "../src/types";
import { mqttHass, xsenseHass } from "./fixtures";

const base: CardConfig = { type: "custom:smokedetector-card" };

/** Walk into a nested JSON-like structure; undefined when any step is missing. */
function dig(value: unknown, ...path: (string | number)[]): unknown {
  let current = value;
  for (const step of path) {
    if (current === null || typeof current !== "object") return undefined;
    current = Reflect.get(current, step);
  }
  return current;
}

describe("discovery", () => {
  it("auto-discovers X-Sense detectors and skips the base station", () => {
    const detectors = resolveDetectors(xsenseHass(), base);
    expect(detectors.map((d) => d.name)).toEqual(["Flur", "Küche", "Wohnzimmer"]);
    const hall = detectors.find((d) => d.key === "dev_hall")!;
    expect(hall).toMatchObject({
      alarmEntity: "binary_sensor.flur_alarm_status",
      muteEntity: "button.flur_mute",
      muteStateEntity: "binary_sensor.flur_device_silenced",
      batteryEntity: "sensor.flur_battery",
      statusEntity: "sensor.flur_device_status",
      coEntity: "sensor.flur_co",
      lifeEndEntity: "binary_sensor.flur_end_of_life",
      signalEntity: "sensor.flur_rf_level",
      ledEntity: "switch.flur_led_light",
      deviceName: "Flurmelder",
    });
  });

  it("respects explicit devices, order and YAML overrides", () => {
    const detectors = resolveDetectors(xsenseHass(), {
      ...base,
      devices: ["dev_living", "dev_kitchen"],
      detectors: [{ device_id: "dev_kitchen", name: "Küche oben", mute_entity: "script.mute_kitchen" }],
    });
    expect(detectors.map((d) => d.name)).toEqual(["Wohnzimmer", "Küche oben"]);
    expect(detectors[1].muteEntity).toBe("script.mute_kitchen");
    expect(muteCall(detectors[1])).toEqual({ action: "script.turn_on", target: { entity_id: "script.mute_kitchen" } });
  });

  it("shortens discovered names unless disabled or ambiguous", () => {
    const names = (config: Partial<CardConfig>, hass = xsenseHass()) =>
      resolveDetectors(hass, { ...base, ...config }).map((d) => d.name);
    expect(names({ shorten_names: false })).toEqual(["Flur", "Küche", "Rauchmelder Wohnzimmer"]);
    expect(names({ detectors: [{ device_id: "dev_living", name: "Rauchmelder Wohnzimmer" }] })).toEqual([
      "Rauchmelder Wohnzimmer",
    ]);
    const hass = xsenseHass();
    hass.devices.dev_living.name = "Rauchmelder Küche";
    expect(names({ devices: ["dev_kitchen", "dev_living"] }, hass)).toEqual(["Küche", "Rauchmelder Küche"]);
  });

  it("removes detector words and punctuation from names", () => {
    expect(shortenName("Rauchmelder Küche")).toBe("Küche");
    expect(shortenName("Küche Feuermelder")).toBe("Küche");
    expect(shortenName("CO-Melder (Keller)")).toBe("Keller");
    expect(shortenName("Smoke Detector – Hallway")).toBe("Hallway");
    expect(shortenName("X-Sense Rauchmelder: Bad")).toBe("Bad");
    expect(shortenName("Kinderzimmer Rauchwarnmelder 2")).toBe("Kinderzimmer 2");
    expect(shortenName("Flurmelder")).toBe("Flurmelder");
    expect(shortenName("Rauchmelder")).toBe("Rauchmelder");
    expect(shortenName("XS01 Büro", ["XS01"])).toBe("Büro");
  });

  it("accepts plain entity ids as detectors", () => {
    const detectors = resolveDetectors(xsenseHass(), { ...base, detectors: ["binary_sensor.kuche_alarm_status"] });
    expect(detectors).toHaveLength(1);
    expect(detectors[0].muteEntity).toBe("button.kuche_mute");
  });
});

describe("state", () => {
  const view = (overrides: Record<string, string>, key = "dev_kitchen", config: CardConfig = base) => {
    const hass = xsenseHass(overrides);
    const d = resolveDetectors(hass, config).find((x) => x.key === key)!;
    return buildView(hass, d, config);
  };

  it("maps X-Sense states", () => {
    expect(view({}).state).toBe("ok");
    expect(view({ "binary_sensor.kuche_alarm_status": "on" }).state).toBe("alarm");
    expect(view({ "binary_sensor.kuche_alarm_status": "on", "binary_sensor.kuche_device_silenced": "on" }).state).toBe("muted");
    expect(view({ "binary_sensor.kuche_alarm_status": "unavailable" }).state).toBe("offline");
    expect(view({ "sensor.kuche_device_status": "malfunction" }).state).toBe("fault");
    expect(view({ "binary_sensor.kuche_end_of_life": "on" }).state).toBe("fault");
  });

  it("detects CO alarms on combo detectors", () => {
    expect(view({ "binary_sensor.flur_alarm_status": "on" }, "dev_hall").state).toBe("alarm");
    expect(view({ "binary_sensor.flur_alarm_status": "on", "sensor.flur_co": "120" }, "dev_hall").state).toBe("co_alarm");
    expect(view({ "sensor.flur_co": "3" }, "dev_hall").coPpm).toBe(3);
  });

  it("maps battery levels", () => {
    expect(view({}).battery).toBe("high");
    expect(view({ "sensor.kuche_battery": "67" }).battery).toBe("high");
    expect(view({ "sensor.kuche_battery": "50" }).battery).toBe("medium");
    expect(view({ "sensor.kuche_battery": "33" }).battery).toBe("low");
    expect(view({ "sensor.kuche_battery": "0" }).battery).toBe("critical");
    expect(view({ "sensor.kuche_battery": "unavailable" }).battery).toBe("unknown");
    expect(view({ "sensor.kuche_device_status": "low_battery" }).battery).toBe("low");
  });

  it("maps signal strength to 1–4 bars", () => {
    expect(view({}).signalBars).toBe(4);
    expect(view({ "sensor.kuche_rf_level": "moderate" }).signalBars).toBe(3);
    expect(view({ "sensor.kuche_rf_level": "weak" }).signalBars).toBe(2);
    expect(view({ "sensor.kuche_rf_level": "no_signal" }).signalBars).toBe(1);
    expect(view({ "sensor.kuche_rf_level": "unavailable" }).signalBars).toBe(0);
    expect(view({ "binary_sensor.kuche_alarm_status": "unavailable" }).signalBars).toBe(0);
    const hass = xsenseHass();
    expect(signalBars(hass, "sensor.basis_wifi_rssi")).toBe(4);
    hass.states["sensor.basis_wifi_rssi"].state = "-72";
    expect(signalBars(hass, "sensor.basis_wifi_rssi")).toBe(2);
    hass.states["sensor.basis_wifi_rssi"].state = "-90";
    expect(signalBars(hass, "sensor.basis_wifi_rssi")).toBe(1);
    expect(signalBars(hass, undefined)).toBeUndefined();
  });

  it("reads the LED switch state", () => {
    expect(view({}).led).toBe("on");
    expect(view({ "switch.kuche_led_light": "off" }).led).toBe("off");
    expect(view({ "switch.kuche_led_light": "unavailable" }).led).toBe("unavailable");
  });

  it("pulls alarms to the top but keeps the order otherwise", () => {
    const hass = xsenseHass({ "binary_sensor.wohnzimmer_alarm_status": "on" });
    const views = resolveDetectors(hass, base).map((d) => buildView(hass, d, base));
    expect(sortViews(views, base).map((v) => v.detector.name)).toEqual(["Wohnzimmer", "Flur", "Küche"]);
    expect(sortViews(views, { ...base, sort: "config" }).map((v) => v.detector.name)).toEqual([
      "Flur",
      "Küche",
      "Wohnzimmer",
    ]);
  });
});

describe("colors", () => {
  it("maps theme color names and passes CSS through", () => {
    expect(resolveColor("red", "x")).toBe("var(--red-color)");
    expect(resolveColor("#123456", "x")).toBe("#123456");
    expect(resolveColor(undefined, "x")).toBe("x");
  });
});

describe("automation", () => {
  const hass = xsenseHass();
  const config: CardConfig = {
    ...base,
    notifications: { targets: ["mobile_app_iphone", "notify.telegram"], notify_clear: true },
  };
  const detectors = resolveDetectors(hass, config);

  it("normalizes notify targets", () => {
    expect(normalizeTargets([" mobile_app_a ", "notify.b", "", "notify.b"])).toEqual(["notify.mobile_app_a", "notify.b"]);
  });

  it("returns nothing without targets", () => {
    expect(buildAutomation(detectors, base, "de")).toBeUndefined();
  });

  it("builds a critical alarm automation with mute action", () => {
    const generated = buildAutomation(detectors, config, "de")!;
    expect(generated.id).toBe("smokedetector_card");
    const c = generated.config;
    const alarm = ["actions", 0, "choose", 0, "sequence"];
    const mobile = [...alarm, 1, "parallel", 0];
    const telegram = [...alarm, 1, "parallel", 1];
    expect(dig(c, "description")).toContain(`[sdc:${generated.hash}]`);
    expect(dig(c, "triggers", 0)).toMatchObject({ trigger: "state", to: "on", id: "alarm" });
    expect(dig(c, "triggers", 0, "entity_id")).toHaveLength(3);
    expect(dig(c, "variables", "names", "binary_sensor.flur_alarm_status")).toBe("Flur");
    expect(dig(c, "variables", "co_sensors")).toEqual({ "binary_sensor.flur_alarm_status": "sensor.flur_co" });
    expect(dig(c, ...mobile, "action")).toBe("notify.mobile_app_iphone");
    expect(dig(c, ...mobile, "data", "data", "push", "sound", "critical")).toBe(1);
    expect(dig(c, ...mobile, "data", "data", "channel")).toBe("alarm_stream");
    expect(dig(c, ...mobile, "data", "data", "ttl")).toBe(0);
    expect(dig(c, ...mobile, "data", "data", "actions", 0, "action")).toBe("SDC_MUTE_ALL_SMOKEDETECTOR_CARD");
    expect(dig(c, ...telegram, "data", "data")).toBeUndefined();
    expect(dig(c, ...alarm, 2, "wait_for_trigger", 0, "event_data", "action")).toBe("SDC_MUTE_ALL_SMOKEDETECTOR_CARD");
    expect([0, 1, 2].map((i) => dig(c, ...alarm, 3, "parallel", i, "target", "entity_id"))).toEqual([
      "button.flur_mute",
      "button.kuche_mute",
      "button.wohnzimmer_mute",
    ]);
    expect(dig(c, "actions", 0, "choose", 1, "sequence", 0, "parallel", 0, "data", "data", "push")).toBeUndefined();
  });

  it("changes the hash when the configuration changes", () => {
    const a = buildAutomation(detectors, config, "de")!;
    const b = buildAutomation(detectors, { ...config, notifications: { ...config.notifications, critical: false } }, "de")!;
    expect(a.hash).not.toBe(b.hash);
    expect(dig(b.config, "actions", 0, "choose", 0, "sequence", 1, "parallel", 0, "data", "data", "push")).toBeUndefined();
  });
});

describe("X-Sense via local MQTT (SBS50)", () => {
  const view = (overrides: Record<string, string>, key = "mqtt_kitchen", config: CardConfig = base) => {
    const hass = mqttHass(overrides);
    const d = resolveDetectors(hass, config).find((x) => x.key === key)!;
    return buildView(hass, d, config);
  };
  const kitchen = "smoke_alarm_sbs50aaaa0001_00000001";
  const hall = "smoke_alarm_sbs50aaaa0001_00000002";

  // Protects the entity matching against the MQTT entity ids, which carry no translation keys.
  it("discovers detectors and their entities, skipping the base station", () => {
    const detectors = resolveDetectors(mqttHass(), base);
    expect(detectors.map((d) => d.key)).toEqual(["mqtt_hall", "mqtt_kitchen"]);
    expect(detectors.find((d) => d.key === "mqtt_kitchen")).toMatchObject({
      alarmEntity: `binary_sensor.${kitchen}_smoke_status`,
      coAlarmEntity: undefined,
      muteEntity: `button.${kitchen}_mute`,
      muteStateEntity: `binary_sensor.${kitchen}_mute_status`,
      batteryEntity: `binary_sensor.${kitchen}_battery_status`,
      connectivityEntity: `binary_sensor.${kitchen}_online_status`,
      lifeEndEntity: `binary_sensor.${kitchen}_end_of_life`,
      faultEntities: [`binary_sensor.${kitchen}_smoke_fault_status`],
      testEntity: `button.${kitchen}_self_test`,
    });
    expect(detectors.find((d) => d.key === "mqtt_hall")).toMatchObject({
      alarmEntity: `binary_sensor.${hall}_smoke_status`,
      coAlarmEntity: `binary_sensor.${hall}_co_status`,
      coEntity: `sensor.${hall}_co_ppm`,
      faultEntities: [`binary_sensor.${hall}_smoke_fault_status`, `binary_sensor.${hall}_co_fault_status`],
    });
  });

  it("matches the MQTT detector entities of any manufacturer", () => {
    const hass = mqttHass();
    hass.devices.mqtt_kitchen = { ...hass.devices.mqtt_kitchen, manufacturer: "Acme", model: "S1" };
    const d = resolveDetectors(hass, base).find((x) => x.key === "mqtt_kitchen")!;
    expect(d.faultEntities).toEqual([`binary_sensor.${kitchen}_smoke_fault_status`]);
    expect(d.testEntity).toBe(`button.${kitchen}_self_test`);
  });

  it("maps MQTT states, including the separate CO alarm and fault sensors", () => {
    expect(view({}).state).toBe("ok");
    expect(view({ [`binary_sensor.${kitchen}_smoke_status`]: "on" }).state).toBe("alarm");
    expect(view({ [`binary_sensor.${kitchen}_smoke_status`]: "on", [`binary_sensor.${kitchen}_mute_status`]: "on" }).state).toBe(
      "muted",
    );
    expect(view({ [`binary_sensor.${hall}_co_status`]: "on" }, "mqtt_hall").state).toBe("co_alarm");
    expect(view({ [`binary_sensor.${kitchen}_smoke_fault_status`]: "on" }).state).toBe("fault");
    expect(view({ [`binary_sensor.${kitchen}_end_of_life`]: "on" }).state).toBe("fault");
    expect(view({ [`binary_sensor.${kitchen}_online_status`]: "off" }).state).toBe("offline");
    expect(view({ [`binary_sensor.${kitchen}_battery_status`]: "on" }).battery).toBe("low");
  });

  it("adds the CO alarm sensor to the notification automation", () => {
    const config: CardConfig = { ...base, notifications: { targets: ["mobile_app_iphone"] } };
    const generated = buildAutomation(resolveDetectors(mqttHass(), config), config, "de")!;
    expect(dig(generated.config, "triggers", 0, "entity_id")).toContain(`binary_sensor.${hall}_co_status`);
    expect(dig(generated.config, "variables", "co_alarms")).toEqual([`binary_sensor.${hall}_co_status`]);
    expect(dig(generated.config, "variables", "names", `binary_sensor.${hall}_co_status`)).toBe("Flur");
  });
});

describe("mute, self-test and fire drill", () => {
  const view = (overrides: Record<string, string>, config: CardConfig = base) => {
    const hass = xsenseHass(overrides);
    const d = resolveDetectors(hass, config).find((x) => x.key === "dev_kitchen")!;
    return buildView(hass, d, config);
  };

  // Cloud detectors keep the original behavior (mute always enabled); X-Sense MQTT mute buttons, which never
  // become unavailable, are limited to alarms unless the option says otherwise.
  it("limits mute to alarms for MQTT detectors, and for all detectors when configured", () => {
    expect(view({})).toMatchObject({ canMute: true, muteEnabled: true });
    expect(view({}, { ...base, mute_only_when_alarming: true }).muteEnabled).toBe(false);
    expect(view({ "binary_sensor.kuche_alarm_status": "on" }, { ...base, mute_only_when_alarming: true }).muteEnabled).toBe(true);
    expect(view({ "button.kuche_mute": "unavailable" }).muteEnabled).toBe(false);

    const mqtt = (overrides: Record<string, string>, config: CardConfig = base) => {
      const hass = mqttHass(overrides);
      return buildView(hass, resolveDetectors(hass, config).find((x) => x.key === "mqtt_kitchen")!, config);
    };
    const alarm = "binary_sensor.smoke_alarm_sbs50aaaa0001_00000001_smoke_status";
    expect(mqtt({})).toMatchObject({ canMute: true, muteEnabled: false });
    expect(mqtt({ [alarm]: "on" }).muteEnabled).toBe(true);
    expect(mqtt({}, { ...base, mute_only_when_alarming: false }).muteEnabled).toBe(true);
  });

  it("finds the self-test button", () => {
    expect(view({}).canTest).toBe(true);
    expect(view({ "button.kuche_device_test": "unavailable" }).canTest).toBe(false);
  });

  it("prefers the MQTT fire drill siren and sets the duration first", () => {
    const hass = mqttHass();
    hass.entities["button.kuche_fire_drill"] = {
      entity_id: "button.kuche_fire_drill",
      device_id: "dev_kitchen",
      platform: "xsense",
      translation_key: "fire_drill",
    };
    const drills = resolveFireDrills(hass, base);
    const siren = "siren.sbs50_base_station_sbs50aaaa0001_fire_drill";
    const duration = "select.sbs50_base_station_sbs50aaaa0001_fire_drill_duration";
    expect(drills).toEqual([{ entity: siren, durationEntity: duration }]);
    expect(fireDrillCalls(drills[0], "60 sec")).toEqual([
      { action: "select.select_option", data: { option: "60 sec" }, target: { entity_id: duration } },
      { action: "siren.turn_on", target: { entity_id: siren } },
    ]);
    expect(fireDrillCalls(drills[0])).toEqual([{ action: "siren.turn_on", target: { entity_id: siren } }]);
    // The editor offers exactly the base station's durations; without that select it stays a text field.
    expect(fireDrillDuration(hass)).toEqual({ options: [] });
    hass.states[duration] = { ...hass.states[duration], attributes: { options: ["30 sec", "60 sec", "5 min"] } };
    expect(fireDrillDuration(hass)).toEqual({ options: ["30 sec", "60 sec", "5 min"], current: "30 sec" });
    expect(fireDrillDuration(xsenseHass())).toEqual({ options: [] });
    // A siren of another MQTT device is never taken for the X-Sense fire drill.
    const other = mqttHass();
    delete other.entities[siren];
    other.devices.garage = { id: "garage", name: "Alarm siren", manufacturer: "Acme", model: "S1" };
    other.entities["siren.garage_fire_drill"] = { entity_id: "siren.garage_fire_drill", device_id: "garage", platform: "mqtt" };
    other.states["siren.garage_fire_drill"] = { entity_id: "siren.garage_fire_drill", state: "off", attributes: {} };
    expect(resolveFireDrills(other, base)).toEqual([]);
    // Only a sounding MQTT siren offers the stop action; cloud buttons can't be stopped.
    expect(runningDrills(hass, drills)).toEqual([]);
    hass.states[siren] = { ...hass.states[siren], state: "on" };
    expect(runningDrills(hass, drills)).toEqual(drills);
    expect(runningDrills(hass, [{ entity: "button.kuche_fire_drill" }])).toEqual([]);
    // Cloud: one drill button per detector, but only one drill is started.
    expect(resolveFireDrills(xsenseHass(), base)).toEqual([{ entity: "button.kuche_fire_drill", durationEntity: undefined }]);
    expect(resolveFireDrills(xsenseHass(), { ...base, fire_drill_entities: ["script.drill"] })[0].entity).toBe("script.drill");
  });
});

describe("local first (experimental, opt-in)", () => {
  const on: CardConfig = { ...base, local_first: true };
  const both = () => {
    const cloud = xsenseHass();
    const mqtt = mqttHass();
    mqtt.devices.mqtt_kitchen.model = "XS01-M"; // same model and area as the cloud kitchen detector
    return {
      ...cloud,
      states: { ...cloud.states, ...mqtt.states },
      entities: { ...cloud.entities, ...mqtt.entities },
      devices: { ...cloud.devices, ...mqtt.devices },
    };
  };
  const kitchen = "smoke_alarm_sbs50aaaa0001_00000001";

  // Pairing decides which physical detector a row is; a wrong pair would show the wrong alarm.
  it("pairs only the unique MQTT and cloud detector of the same model in the same area", () => {
    expect([...pairLocalCloud(both(), on)]).toEqual([["mqtt_kitchen", "dev_kitchen"]]);
    expect([...pairLocalCloud(both(), base)]).toEqual([]);
    const hass = both();
    hass.devices.mqtt_hall = { ...hass.devices.mqtt_hall, model: "XS01-M", area_id: "kitchen" }; // now ambiguous
    expect([...pairLocalCloud(hass, on)]).toEqual([]);
    const manual = pairLocalCloud(hass, { ...on, detectors: [{ device_id: "mqtt_hall", cloud_device_id: "dev_hall" }] });
    expect([...manual]).toEqual([
      ["mqtt_hall", "dev_hall"],
      ["mqtt_kitchen", "dev_kitchen"], // unique again once the hall detector is paired by hand
    ]);
    expect([...pairLocalCloud(xsenseHass(), on)]).toEqual([]);
  });

  it("uses the MQTT entities and fills the gaps from the cloud", () => {
    const detectors = resolveDetectors(both(), on);
    expect(detectors.map((d) => d.key)).toEqual(["dev_hall", "mqtt_kitchen", "dev_living"]);
    expect(detectors.find((d) => d.key === "mqtt_kitchen")).toMatchObject({
      name: "Küche",
      deviceName: "Rauchmelder Küche",
      alarmEntity: `binary_sensor.${kitchen}_smoke_status`,
      muteEntity: `button.${kitchen}_mute`,
      testEntity: `button.${kitchen}_self_test`,
      batteryEntity: `binary_sensor.${kitchen}_battery_status`,
      signalEntity: "sensor.kuche_rf_level",
      ledEntity: "switch.kuche_led_light",
      statusEntity: "sensor.kuche_device_status",
    });
    // Listing the cloud device explicitly shows the merged row once.
    const explicit = resolveDetectors(both(), { ...on, devices: ["dev_kitchen", "mqtt_kitchen"] });
    expect(explicit.map((d) => d.key)).toEqual(["mqtt_kitchen"]);
    // Off by default: cloud-only behavior is unchanged.
    expect(resolveDetectors(both(), base).map((d) => d.key)).toEqual([
      "dev_hall",
      "dev_kitchen",
      "dev_living",
    ]);
  });
});
