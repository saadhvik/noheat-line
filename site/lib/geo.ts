export type Fit = { sx: number; sy: number; ox: number; oy: number };
const WEST = -74.262, EAST = -73.695, SOUTH = 40.49, NORTH = 40.92, SQUEEZE = Math.cos((40.7 * Math.PI) / 180);

/** Fit the city inside a box, in pixels. x = ox + lon * sx, y = oy + lat * sy. */
export function fit(x: number, y: number, w: number, h: number): Fit {
  const k = Math.min(w / ((EAST - WEST) * SQUEEZE), h / (NORTH - SOUTH));
  const sx = k * SQUEEZE, sy = -k;
  return { sx, sy, ox: x + (w - (EAST - WEST) * sx) / 2 - WEST * sx, oy: y + (h - (NORTH - SOUTH) * k) / 2 + NORTH * k };
}

export function drawLand(ctx: CanvasRenderingContext2D, land: number[][][], f: Fit, fill: string, line: string) {
  ctx.beginPath();
  for (const ring of land) {
    ring.forEach(([lon, lat], i) => ctx[i ? "lineTo" : "moveTo"](f.ox + lon * f.sx, f.oy + lat * f.sy));
    ctx.closePath();
  }
  ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = line; ctx.lineWidth = 1; ctx.stroke();
}
