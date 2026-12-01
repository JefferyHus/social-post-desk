import { StoreError } from "./store.js";

export function inZone(zone) {
  if (typeof zone !== "string" || zone.length > 80 || !zone)
    throw new StoreError(400, "Choose a timezone.");
  try {
    return new Intl.DateTimeFormat("sv-SE", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
  } catch {
    throw new StoreError(400, "Choose a valid IANA timezone.");
  }
}

// An explicit offset distinguishes the first and second occurrence of a repeated wall time.
export function publishTime(value, zone, now) {
  const fmt = inZone(zone);
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d[+-]\d\d:\d\d$/.test(value)
  )
    throw new StoreError(
      400,
      "Include the UTC offset, for example 2027-01-08T09:00+01:00.",
    );
  const time = Date.parse(value);
  if (
    !Number.isFinite(time) ||
    time <= now ||
    fmt.format(time).replace(" ", "T") !== value.slice(0, 16)
  )
    throw new StoreError(
      400,
      "Choose a future local time and its correct UTC offset.",
    );
  return time;
}

// Reports run at 09:00 local time, daily or on Mondays. Use the zone's calendar over DST.
export function nextRun(cadence, zone, after) {
  if (!["daily", "weekly"].includes(cadence))
    throw new StoreError(400, "Choose a daily or weekly cadence.");
  const fmt = inZone(zone);
  const localDay = Date.parse(fmt.format(after).slice(0, 10) + "T00:00:00Z");
  for (let offset = 0; offset < 10; offset++) {
    const date = new Date(localDay + offset * 86400000);
    if (cadence === "weekly" && date.getUTCDay() !== 1) continue;
    const wall = date.getTime() + 9 * 3600000;
    let time = wall;
    for (let i = 0; i < 3; i++) {
      const observed = Date.parse(fmt.format(time).replace(" ", "T") + ":00Z");
      if (observed === wall && time > after) return time;
      time += wall - observed;
    }
  }
  throw new StoreError(400, "Unable to resolve the next local report time.");
}
