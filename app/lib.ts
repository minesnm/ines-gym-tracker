// ─── TYPES ────────────────────────────────────────────────────────────────────

export type Category = "upper" | "lower" | "core";
// "class" = a group class (e.g. GAP): one weight, no sets or reps.
export type Equipment = "free" | "machine" | "bodyweight" | "class";

export interface Workout {
  id: string;
  exercise: string;
  category: Category;
  equipment: Equipment;
  weight: number;
  sets: number;
  reps: number;
  date: string;
}

export const CATEGORIES: Category[] = ["upper", "lower", "core"];
export const EQUIPMENT: Equipment[] = ["free", "machine", "bodyweight"]; // gym kinds, for the picker
export const isClass = (w: { equipment?: string }) => w.equipment === "class";

export const categoryLabel = (c: Category) =>
  c === "upper" ? "Upper body" : c === "lower" ? "Lower body" : "Core";

export const equipmentLabel = (eq: Equipment | string | undefined) =>
  eq === "machine" ? "Machine" : eq === "bodyweight" ? "Bodyweight" : eq === "class" ? "Class" : "Free weights";

// ─── STORAGE ──────────────────────────────────────────────────────────────────
// Keys are unchanged from the first version so existing logs keep working.

const KEY_HISTORY = "boutiqueGymHistory";
const KEY_HIDDEN = "boutiqueGymHidden";
const KEY_LAST_BACKUP = "boutiqueGymLastBackup";
const KEY_BACKUP_SNOOZE = "boutiqueGymBackupSnooze";
const KEY_NOTES = "boutiqueGymNotes";

// One note per exercise (machine set-up, cues…), keyed by normalized name.
export type Notes = Record<string, string>;

const readJSON = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

const write = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage full or blocked — nothing sensible to do in the UI.
  }
};

export const loadHistory = () => readJSON<Workout[]>(KEY_HISTORY, []);
export const storeHistory = (h: Workout[]) => write(KEY_HISTORY, h.length ? JSON.stringify(h) : null);
export const loadHidden = () => readJSON<string[]>(KEY_HIDDEN, []);
export const storeHidden = (h: string[]) => write(KEY_HIDDEN, JSON.stringify(h));
export const loadNotes = () => readJSON<Notes>(KEY_NOTES, {});
export const storeNotes = (n: Notes) => write(KEY_NOTES, Object.keys(n).length ? JSON.stringify(n) : null);

export const loadLastBackup = () => Number(readJSON<number>(KEY_LAST_BACKUP, 0)) || 0;
export const storeLastBackup = (t: number) => write(KEY_LAST_BACKUP, String(t));
export const loadBackupSnooze = () => Number(readJSON<number>(KEY_BACKUP_SNOOZE, 0)) || 0;
export const storeBackupSnooze = (t: number) => write(KEY_BACKUP_SNOOZE, String(t));

// Ask the browser not to clear our data when the phone is low on space or
// the app hasn't been opened for a while. Silently does nothing if refused.
export const requestPersistentStorage = () => {
  try {
    navigator.storage?.persist?.();
  } catch {}
};

// ─── PURE HELPERS ─────────────────────────────────────────────────────────────

export const normalize = (str: string) => str.toLowerCase().trim();

export const DAY = 24 * 60 * 60 * 1000;

export const startOfDay = (d: Date | string | number) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x.getTime();
};

export const isToday = (date: string) => startOfDay(date) === startOfDay(Date.now());

export const daysAgo = (date: string | number) =>
  Math.round((startOfDay(Date.now()) - startOfDay(date)) / DAY);

export const relativeDay = (date: string | number) => {
  const d = daysAgo(date);
  if (d <= 0) return "today";
  if (d === 1) return "yesterday";
  if (d < 14) return `${d} days ago`;
  if (d < 60) return `${Math.round(d / 7)} weeks ago`;
  return `${Math.round(d / 30)} months ago`;
};

export const formatDate = (date: string) =>
  new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export const calculateScore = (w: number, r: number) => (w === 0 ? r : w * (1 + r / 30));

// Uses the phone's own decimal mark, so it matches the keypad ("62,5" in
// Portugal, "62.5" in the UK).
export const decimalMark = () => (1.5).toLocaleString().charAt(1) || ".";

export const formatNumber = (n: number) =>
  n.toLocaleString(undefined, { maximumFractionDigits: 2 });

export const formatSet = (w: Pick<Workout, "weight" | "sets" | "reps"> & { equipment?: string }) =>
  isClass(w) ? (w.weight > 0 ? `${formatNumber(w.weight)} kg` : "No weights") :
  `${w.weight > 0 ? `${formatNumber(w.weight)} kg, ` : ""}${w.sets} × ${w.reps}`;

// Accepts "62.5" and "62,5" — iPhones in comma-decimal regions only show a
// comma on the number keypad.
export const parseDecimal = (text: string): number | "" => {
  if (text.trim() === "") return "";
  const n = Number(text.replace(",", "."));
  return isNaN(n) ? "" : n;
};

// "Progress" = more weight, or same weight with more sets, or same weight and
// sets with more reps.
export const beats = (
  a: Pick<Workout, "weight" | "sets" | "reps">,
  b: Pick<Workout, "weight" | "sets" | "reps">
) =>
  a.weight > b.weight ||
  (a.weight === b.weight && a.sets > b.sets) ||
  (a.weight === b.weight && a.sets === b.sets && a.reps > b.reps);

export const haptic = (p: number | number[]) => {
  if (typeof navigator !== "undefined" && navigator.vibrate) navigator.vibrate(p);
};

// ─── CSV BACKUP ───────────────────────────────────────────────────────────────

const CSV_HEADERS = ["Date", "Exercise", "Category", "Equipment", "Weight (kg)", "Sets", "Reps", "Note"];

const csvField = (v: string | number) => {
  const s = String(v);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// The exercise's note rides along on each of its rows, so a backup restores
// notes too. Line breaks become " / " to keep one row per line.
export const toCSV = (history: Workout[], notes: Notes = {}) =>
  [CSV_HEADERS, ...history.map((w) => [
    w.date.split("T")[0], // ISO date — reads back the same on any phone
    w.exercise, w.category, w.equipment, w.weight, w.sets, w.reps,
    (notes[normalize(w.exercise)] ?? "").replace(/\s*\n\s*/g, " / "),
  ])]
    .map((r) => r.map(csvField).join(","))
    .join("\n");

const splitCSVLine = (line: string, sep: string) => {
  const out: string[] = [];
  let cur = "", quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out;
};

const parseImportDate = (s: string) => {
  const t = s.trim();
  // ISO date from this app — pin to midday so time zones can't shift the day.
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(t) ? new Date(`${t}T12:00:00`) : new Date(t);
  return isNaN(iso.getTime()) ? new Date().toISOString() : iso.toISOString();
};

export const fromCSV = (text: string): { workouts: Workout[]; notes: Notes } => {
  const notes: Notes = {};
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
  if (lines.length < 2) return { workouts: [], notes };
  const sep = lines[0].includes(";") ? ";" : ",";
  const asCat = (v: string): Category => (CATEGORIES.includes(v as Category) ? (v as Category) : "lower");
  const asEq = (v: string): Equipment => ([...EQUIPMENT, "class"].includes(v) ? (v as Equipment) : "free");
  const workouts = lines.slice(1).flatMap((line) => {
    const p = splitCSVLine(line, sep).map((s) => s.trim());
    if (p.length < 7) return [];
    const [dateStr, ex, cat, eq, wt, st, rp, note] = p;
    if (note && ex) notes[normalize(ex)] = note; // older backups have no Note column
    return [{
      id: crypto.randomUUID(),
      date: parseImportDate(dateStr),
      exercise: ex || "Unknown",
      category: asCat(cat),
      equipment: asEq(eq),
      weight: Number(parseDecimal(wt)) || 0,
      sets: Number(st) || 0,
      reps: Number(rp) || 0,
    }];
  });
  return { workouts, notes };
};

// On iPhone this opens the share sheet ("Save to Files", AirDrop, Mail…).
// Elsewhere it downloads the file. Resolves true if the backup went through.
export const shareBackup = async (history: Workout[], notes: Notes) => {
  const name = `gym-log-${new Date().toISOString().split("T")[0]}.csv`;
  const csv = toCSV(history, notes);
  const file = new File([csv], name, { type: "text/csv" });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: "Gym log backup" });
      return true;
    } catch (e) {
      if ((e as Error).name === "AbortError") return false;
      // Fall through to a plain download if sharing failed for another reason.
    }
  }
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
};
