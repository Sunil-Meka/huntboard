import { look, realDate } from './rules.js';
import { diffDays, weekStart } from './moves.js';

export const CELL = [3.5, 4.3]; // how far apart two towers stand: one day across, one week deep
export const KIND = { open: 0, go: 1, shut: 2 };

// Where each application stands. Pure, so it can be tested without a screen.
export function plan(applications, today) {
  const by = new Map();
  for (const a of applications)
    if (realDate(a.date) && a.date <= today) by.set(a.date, [...(by.get(a.date) ?? []), a]);
  const monday = weekStart(today),
    most = Math.max(1, ...[...by.values()].map((x) => x.length)),
    tall = Math.min(0.52, Math.max(0.13, 13 / most)),
    floors = [];
  let weeks = 1;
  for (const [d, apps] of [...by].sort(([a], [b]) => a.localeCompare(b))) {
    const back = Math.round(diffDays(monday, weekStart(d)) / 7),
      x = ((new Date(`${d}T12:00`).getDay() + 6) % 7) - 3;
    weeks = Math.max(weeks, back + 1);
    // Oldest at street level.
    apps
      .sort((a, b) => a.num - b.num)
      .forEach((a, i) =>
        floors.push({
          num: a.num,
          kind: KIND[look(a.stage)],
          x: x * CELL[0],
          z: -back * CELL[1],
          y: 0.12 + i * tall,
          tall,
        }),
      );
  }
  return { floors, weeks, tall };
}
