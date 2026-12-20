import "@fontsource-variable/dm-sans";

const view = new URLSearchParams(location.search).get("view");
if (["dashboard", "request", "track"].includes(view)) {
  await import("./main");
} else {
  await import("./home");
}
