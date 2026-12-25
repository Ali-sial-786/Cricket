// A fielder's run: quick off the mark (F.fielderAccel) to F.fielderSpeed, then, running on, slowly up to F.sprintSpeed. Pure JS (F: CONFIG.field).

// s to run d m from standing, going no faster than v m/s
export function sprintTime(d, F, v = F.sprintSpeed) {
  const a = F.fielderAccel, V = v < F.fielderSpeed ? v : F.fielderSpeed, d1 = V * V / (2 * a);
  if (d <= d1) return d > 0 ? Math.sqrt(2 * d / a) : 0;
  const g = F.sprintGain, on = d - d1, d2 = (v * v - V * V) / (2 * g);
  return V / a + (on <= d2 ? (Math.sqrt(V * V + 2 * g * on) - V) / g : (v - V) / g + (on - d2) / v);
}
