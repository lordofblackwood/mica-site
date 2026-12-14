export const AMRAP_KEY = "micaos.weekly-amrap.v1";
const lifts = {
  "sbd-squat": ["backSquat", "Back Squat"],
  "sbd-bench": ["benchPress", "Bench Press"],
  "sbd-deadlift": ["deadlift", "Deadlift"],
};
const names = Object.fromEntries(Object.values(lifts));
function validDate(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T12:00:00Z");
  return Number.isFinite(+d) && d.toISOString().slice(0, 10) === s;
}
function trainingWeek(s) {
  const d = new Date(s + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7);
  return d.toISOString().slice(0, 10);
}
const fail = () => { throw new Error("Invalid Weekly AMRAP history."); };

export function validateAmrap(snapshot, source = "amrap") {
  if (source !== "amrap" || snapshot?.source !== source || snapshot.schema !== 1 ||
      snapshot.contract !== "weekly-amrap-v1" ||
      !(snapshot.writer === null || (typeof snapshot.writer === "string" && /^[\w-]{1,80}$/.test(snapshot.writer))) ||
      !Array.isArray(snapshot.events) || snapshot.events.length > 10000) fail();
  const ids = new Set();
  for (const e of snapshot.events) {
    if (!e || !Object.hasOwn(names, e.exercise) || names[e.exercise] !== e.name ||
        !validDate(e.date) || e.id !== `amrap:${e.exercise}:${trainingWeek(e.date)}` ||
        ids.has(e.id) || e.source !== source || e.unit !== "lb" || e.sets !== 1 ||
        !Number.isFinite(e.weight) || e.weight <= 0 ||
        !Number.isInteger(e.reps) || e.reps < 0 || e.reps > 999 ||
        e.singleCompleted !== false || e.countsDay !== true ||
        e.success !== (e.reps > 0) || e.outcome !== (e.success ? "completed" : "failed")) fail();
    ids.add(e.id);
  }
  return snapshot;
}

export function amrapSnapshot(raw, writer = null) {
  const log = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (!Array.isArray(log)) fail();
  const events = [];
  for (const lift of log) {
    if (!lift || !Object.hasOwn(lifts, lift.id)) continue; // Only the three program lifts.
    const [exercise, name] = lifts[lift.id];
    if (lift.unit !== "lb" || !Array.isArray(lift.sets)) fail();
    for (const set of lift.sets) {
      if (!set || !Number.isSafeInteger(set.weight) || !validDate(set.date) ||
          set.week !== trainingWeek(set.date)) fail();
      events.push({
        id: `amrap:${exercise}:${set.week}`, source: "amrap", date: set.date,
        exercise, name, unit: "lb", weight: set.weight / 100, sets: 1, reps: set.reps,
        singleCompleted: false, countsDay: true, success: set.reps > 0,
        outcome: set.reps > 0 ? "completed" : "failed",
      });
    }
  }
  events.sort((a, b) => a.id.localeCompare(b.id));
  return validateAmrap({ schema: 1, contract: "weekly-amrap-v1", source: "amrap", writer, events });
}
