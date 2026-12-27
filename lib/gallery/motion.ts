import { clamp, type Frame } from "./layout";

// The dividers move after the last print lands at 910 ms.
export const lock = 910;
export const duration = lock + 350;
export function pushPlan(count: number, random = Math.random, delays?: number[]) {
  const directions = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  let first = 0;
  const plan = Array.from({ length: count }, (_, i) => {
    let direction = Math.floor(random() * 4);
    if (!i) first = direction;
    if (i === 1 && direction === first) direction = (direction + 1 + Math.floor(random() * 3)) % 4;
    const [dx, dy] = directions[direction];
    const delay = delays?.[i] ?? (i ? Math.round(random() * 180) : 0);
    return { dx, dy, delay, travel: 545 + Math.round(random() * 185) };
  });
  const last = Math.max(0, ...plan.map(p => p.delay + p.travel));
  for (const pane of plan) pane.travel += lock - last;
  return plan;
}
// Measure the windows before the next print changes the grid.
export function photoPlan(frame: Frame, origin?: { x: number; y: number }) {
  if (!origin) return pushPlan(frame.cells.length);
  const { x, y } = origin;
  const distances = frame.cells.map(cell => Math.hypot(
    cell.x + cell.width / 2 - x, cell.y + cell.height / 2 - y,
  ));
  const near = Math.min(...distances);
  const range = Math.max(...distances) - near || 1;
  return pushPlan(distances.length, Math.random, distances.map(d => 180 * (d - near) / range));
}
export function progress(t: number) {
  const u = clamp(t);
  return u + 0.12 * u * (1 - u);
}
