// EventBridge: every 10 minutes refresh weather, travel times and the forecast;
// a cold wave scenario event triggers a forecast-only run.
import { core } from "./runtime.js";

export async function handler(event) {
  if (event?.["detail-type"] === "alert" && event.detail?.scenario !== undefined) await core.updateForecast();
  else await core.refreshWeather();
  return { ok: true };
}
