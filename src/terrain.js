// Fictional valley. Keep markers and artwork in the same coordinate system.
export function terrain() {
  let seed = 174;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let svg = '<rect width="800" height="460" fill="#e9eeef"/>';
  for (const [cx, cy] of [
    [15, 0],
    [780, 0],
    [8, 450],
    [751, 471],
    [358, -128],
  ]) {
    for (let i = 0; i < 24; i++) {
      const path = Array.from({ length: 90 }, (_, j) => {
        const a = (j * Math.PI) / 45,
          r =
            215 - i * 9 + 14 * Math.sin(a * 5) + 8 * Math.cos(a * 9 + i * 0.1);
        return [cx + r * Math.cos(a), cy + r * 0.72 * Math.sin(a)];
      });
      svg +=
        '<polygon points="' +
        path.join(" ") +
        '" fill="' +
        (i % 5 === 0 ? "#d6e7dc" : "none") +
        '" stroke="#bcd5c8" stroke-width=".8"/>';
    }
  }
  for (const [x, y, angle] of [
    [228, 152, -24],
    [430, 110, 18],
    [607, 186, 18],
    [140, 275, -24],
    [323, 310, -24],
    [515, 358, 17],
    [765, 240, 17],
  ]) {
    svg +=
      '<g transform="translate(' + x + " " + y + ") rotate(" + angle + ')">';
    for (let i = -5; i <= 5; i++)
      for (let j = -5; j <= 5; j++) {
        if (i * i + j * j > 19 + rand() * 9) continue;
        svg +=
          '<rect x="' +
          i * 25 +
          '" y="' +
          j * 19 +
          '" width="21" height="15" rx="2" fill="' +
          (rand() < 0.09 ? "#c6e1cd" : "#d5dee1") +
          '" stroke="#fff" stroke-width="2"/>';
      }
    svg += "</g>";
  }
  const roads = [
    "M-10 375 L198 284 Q258 252 302 249 L452 216 Q530 197 580 138 L690 -10",
    "M83 -5 L138 101 L220 171 L280 270 L425 340 L623 401 L820 360",
    "M-10 208 L153 225 L343 136 L510 175 L800 270",
    "M237 480 L310 357 L408 290 L513 266 L820 167",
    "M470 470 L524 336 L570 241 L640 138 L797 84",
    "M255 -10 L282 72 L411 119 L536 94 L635 122",
  ];
  svg +=
    '<path d="M298 -15 C305 54 399 46 382 126 S332 208 394 255 S453 328 412 374 S391 430 403 478" fill="none" stroke="#a4d6f3" stroke-width="21"/>';
  for (const [color, width] of [
    ["#c6cfd4", 9],
    ["white", 7],
  ])
    for (const path of roads)
      svg +=
        '<path d="' +
        path +
        '" stroke="' +
        color +
        '" stroke-width="' +
        width +
        '" fill="none"/>';
  return (
    '<svg viewBox="0 0 800 460" preserveAspectRatio="none">' + svg + "</svg>"
  );
}
