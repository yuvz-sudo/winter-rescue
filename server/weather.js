// Live Pune weather from Open-Meteo (free, no key). Only zone coordinates are sent.
import { zones, describeWeather } from "../src/model.js";

export async function fetchWeather() {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", zones.map((z) => z[1]).join(","));
  url.searchParams.set("longitude", zones.map((z) => z[2]).join(","));
  url.searchParams.set("current", "temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code");
  url.searchParams.set("hourly", "temperature_2m,wind_speed_10m,precipitation");
  url.searchParams.set("forecast_hours", "24");
  url.searchParams.set("timezone", "Asia/Kolkata");
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw Error("Open-Meteo " + res.status);
  const data = await res.json();
  const list = Array.isArray(data) ? data : [data];
  if (list.length !== zones.length) throw Error("Unexpected Open-Meteo response");
  const sum = (a) => a.filter((v) => v != null).reduce((s, v) => s + v, 0);
  return list.map((d) => ({
    ...describeWeather(
      {
        temp: d.current.temperature_2m,
        low: Math.min(...d.hourly.temperature_2m.filter((t) => t != null)),
        wind: d.current.wind_speed_10m,
        code: d.current.weather_code,
        humidity: d.current.relative_humidity_2m,
      },
      "Open-Meteo live",
    ),
    // Next 24 h, used by the demand forecast.
    windMax: Math.round(Math.max(...d.hourly.wind_speed_10m.filter((v) => v != null))),
    precip: Math.round(sum(d.hourly.precipitation) * 10) / 10,
  }));
}
