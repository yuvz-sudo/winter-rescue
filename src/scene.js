// Keep the visitor's scene choice when the page changes language.
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let paused = reduced.matches;
let scene = "snow";

export function setupScene(t) {
  const hero = document.querySelector(".hero");
  const canvas = hero.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  const motion = hero.querySelector(".motion");
  const modes = hero.querySelectorAll("[data-mode]");
  const steps = document.querySelector(".journey");
  let width,
    height,
    flakes,
    frame,
    last,
    visible = true;
  let wind = 0,
    gust = 0;

  function resize() {
    width = hero.clientWidth;
    height = hero.clientHeight;
    const ratio = Math.min(devicePixelRatio, 2);
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    ctx.scale(ratio, ratio);
    // Near flakes drift faster and gather into the wind more quickly.
    flakes = Array.from(
      { length: Math.min(320, Math.ceil((width * height) / 3600)) },
      () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        depth: 0.25 + Math.random() ** 2,
        phase: Math.random() * 6.28,
      }),
    );
    paint(0);
  }

  function paint(dt) {
    ctx.clearRect(0, 0, width, height);
    if (scene === "sun") return;
    wind += (gust - wind) * dt * 3;
    gust *= Math.exp(-dt * 2);
    ctx.fillStyle = "white";
    for (const flake of flakes) {
      const { depth, phase } = flake;
      flake.y = (flake.y + dt * (19 + 62 * depth)) % height;
      flake.x =
        (flake.x +
          dt * (wind + Math.sin(phase + flake.y / 95) * 19 - 15) * depth +
          width) %
        width;
      ctx.globalAlpha = 0.35 + 0.48 * Math.sin(phase) ** 2;
      ctx.beginPath();
      ctx.arc(flake.x, flake.y, 2.4 * depth, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function tick(now) {
    const dt = Math.min(0.06, (now - last) / 1000);
    if (dt > 0.025) {
      paint(dt);
      last = now;
    }
    frame = requestAnimationFrame(tick);
  }

  function sync() {
    cancelAnimationFrame(frame);
    hero.dataset.scene = scene;
    document.body.classList.toggle("paused", paused);
    motion.title = t(paused ? "Play animation" : "Pause animation");
    motion.setAttribute("aria-label", motion.title);
    for (const button of modes)
      button.setAttribute("aria-pressed", button.dataset.mode === scene);
    paint(0);
    if (!paused && visible && scene !== "sun") {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }

  for (const button of modes)
    button.onclick = () => {
      scene = button.dataset.mode;
      sync();
    };
  motion.onclick = () => {
    paused = !paused;
    sync();
  };
  hero.onpointermove = (event) => {
    if (!paused) gust = Math.max(-200, Math.min(200, gust + event.movementX));
  };
  const onPreference = () => {
    paused = reduced.matches;
    sync();
  };
  reduced.addEventListener("change", onPreference);
  const size = new ResizeObserver(resize);
  size.observe(hero);
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.target === hero) {
        visible = entry.isIntersecting;
        sync();
      } else if (entry.isIntersecting) {
        steps.classList.add("arrived");
        observer.unobserve(steps);
      }
    }
  });
  observer.observe(hero);
  observer.observe(steps);
  resize();
  sync();
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    size.disconnect();
    reduced.removeEventListener("change", onPreference);
  };
}
