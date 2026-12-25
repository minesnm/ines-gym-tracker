"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  beats, calculateScore, Category, categoryLabel, CATEGORIES, DAY, Equipment, EQUIPMENT,
  equipmentLabel, formatDate, isClass, formatSet, fromCSV, haptic, isToday, loadBackupSnooze, loadHidden,
  loadHistory, loadLastBackup, loadNotes, normalize, Notes, relativeDay, requestPersistentStorage, shareBackup,
  startOfDay, storeBackupSnooze, storeHidden, storeHistory, storeLastBackup, storeNotes, Workout,
} from "./lib";
import {
  DecimalInput, EquipmentIcon, IconBack, IconCheck, IconChevron, IconEye, IconEyeOff, IconHistory,
  IconClass, IconPencil, IconPlus, IconSearch, IconTrash, Segmented, Sheet, Stepper, Toast, ToastState,
} from "./ui";

const BACKUP_EVERY = 14 * DAY;
const SNOOZE_FOR = 7 * DAY;

type ChartPoint = { label: string; weight: number; reps: number; score: number };

export default function GymTracker() {
  // ─── STATE ──────────────────────────────────────────────────────────────────

  const [loaded, setLoaded] = useState(false);
  const [history, setHistory] = useState<Workout[]>([]);
  const [hidden, setHidden] = useState<string[]>([]);
  const [lastBackup, setLastBackup] = useState(0);
  const [backupSnooze, setBackupSnooze] = useState(0);
  const [notes, setNotes] = useState<Notes>({});
  // Text being typed into the open exercise's note; null = not editing.
  const [noteDraft, setNoteDraft] = useState<string | null>(null);

  // The exercise being logged; null = the exercise list.
  const [selected, setSelected] = useState<string | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [query, setQuery] = useState("");

  const [category, setCategory] = useState<Category>("upper");
  const [equipment, setEquipment] = useState<Equipment>("free");
  const [weight, setWeight] = useState<number | "">(30);
  const [sets, setSets] = useState<number | "">(3);
  const [reps, setReps] = useState<number | "">(10);

  const [logOpen, setLogOpen] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<{ date: string; weight: number | ""; sets: number | ""; reps: number | "" }>(
    { date: "", weight: 0, sets: 0, reps: 0 }
  );
  const [renaming, setRenaming] = useState<{ from: string; to: string } | null>(null);
  const [heatmapInfo, setHeatmapInfo] = useState<string | null>(null);

  const [toast, setToast] = useState<ToastState>(null);
  const closeToast = useCallback(() => setToast(null), []);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // ─── LOAD + OFFLINE ─────────────────────────────────────────────────────────

  useEffect(() => {
    setHistory(loadHistory());
    setHidden(loadHidden());
    setNotes(loadNotes());
    setLastBackup(loadLastBackup());
    setBackupSnooze(loadBackupSnooze());
    setLoaded(true);
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  // Saves straight away — no delay, so closing the app right after tapping
  // Save can't lose the set.
  const commit = (updated: Workout[]) => {
    setHistory(updated);
    storeHistory(updated);
  };

  // ─── BACK GESTURE ───────────────────────────────────────────────────────────
  // Opening an exercise or the log adds a history step, so the phone's back
  // gesture closes it instead of leaving the app.

  const logOpenRef = useRef(logOpen);
  const selectedRef = useRef(selected);
  logOpenRef.current = logOpen;
  selectedRef.current = selected;

  useEffect(() => {
    const onPop = () => {
      if (logOpenRef.current) setLogOpen(false);
      else if (selectedRef.current) setSelected(null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Each screen starts at the top.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [selected]);

  const openLog = () => {
    haptic(15);
    window.history.pushState({ view: "log" }, "");
    setLogOpen(true);
  };
  const closeLog = () => {
    setEditingId(null);
    setRenaming(null);
    if (window.history.state?.view === "log") window.history.back();
    else setLogOpen(false);
  };

  // ─── DERIVED DATA ───────────────────────────────────────────────────────────

  const historySorted = useMemo(
    () => [...history].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
    [history]
  );

  // One row per exercise (case-insensitive), most recently done first.
  const exercises = useMemo(() => {
    const seen = new Map<string, Workout>();
    historySorted.forEach((e) => { if (!seen.has(normalize(e.exercise))) seen.set(normalize(e.exercise), e); });
    return Array.from(seen.values());
  }, [historySorted]);

  const hiddenSet = useMemo(() => new Set(hidden.map(normalize)), [hidden]);

  const today = useMemo(() => {
    const todays = history.filter((e) => isToday(e.date));
    const prs = todays.filter((entry) => {
      const prevBest = history
        .filter((e) => !isToday(e.date) && normalize(e.exercise) === normalize(entry.exercise))
        .reduce((best, e) => Math.max(best, calculateScore(e.weight, e.reps)), 0);
      return prevBest > 0 && calculateScore(entry.weight, entry.reps) > prevBest;
    }).length;
    return { count: new Set(todays.map((e) => normalize(e.exercise))).size, prs };
  }, [history]);

  // Everything about the exercise currently open.
  const current = useMemo(() => {
    if (!selected) return null;
    const matches = historySorted.filter((e) => normalize(e.exercise) === normalize(selected));
    const todayRecord = matches.find((e) => isToday(e.date)) ?? null;
    const lastRecord = matches.find((e) => !isToday(e.date)) ?? null;
    const bestBefore = matches
      .filter((e) => !isToday(e.date))
      .reduce((best, e) => Math.max(best, calculateScore(e.weight, e.reps)), 0);

    const daily = new Map<number, ChartPoint>();
    [...matches].reverse().forEach((e) => {
      const ts = startOfDay(e.date), score = calculateScore(e.weight, e.reps);
      const d = new Date(ts);
      if (!daily.has(ts) || daily.get(ts)!.score < score)
        daily.set(ts, { label: `${d.getDate()}/${d.getMonth() + 1}`, weight: e.weight, reps: e.reps, score });
    });
    const chart = Array.from(daily.entries()).sort((a, b) => a[0] - b[0]).map(([, v]) => v).slice(-7);
    return { todayRecord, lastRecord, bestBefore, chart };
  }, [selected, historySorted]);

  const classMode = equipment === "class";
  // Classes keep only a weight; sets and reps are stored as 0.
  const draft = {
    weight: Number(weight) || 0,
    sets: classMode ? 0 : Number(sets) || 0,
    reps: classMode ? 0 : Number(reps) || 0,
    equipment,
  };
  const isPR = !!current && current.bestBefore > 0 && calculateScore(draft.weight, draft.reps) > current.bestBefore;
  const isProgress = !!current?.lastRecord && beats(draft, current.lastRecord);

  const heatmap = useMemo(() => {
    const todayTs = startOfDay(Date.now());
    const dow = new Date(todayTs).getDay();
    const start = new Date(todayTs);
    start.setDate(start.getDate() - (dow === 0 ? 6 : dow - 1) - 21);
    const days: number[] = [];
    for (let i = 0; i < 28; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      days.push(d.getTime());
    }
    const lastSeen = new Map<string, Workout>(), best = new Map<string, number>();
    const stats = new Map<number, { total: number; progress: number }>();
    [...historySorted].reverse().forEach((e) => {
      const ts = startOfDay(e.date), key = normalize(e.exercise);
      const s = stats.get(ts) ?? { total: 0, progress: 0 };
      s.total++;
      const prev = lastSeen.get(key), score = calculateScore(e.weight, e.reps), b = best.get(key) ?? 0;
      if ((b > 0 && score > b) || (prev && beats(e, prev))) s.progress++;
      stats.set(ts, s);
      lastSeen.set(key, e);
      if (score > b) best.set(key, score);
    });
    const weeks: number[][] = [];
    for (let i = 0; i < 28; i += 7) weeks.push(days.slice(i, i + 7));
    return { todayTs, weeks, stats };
  }, [historySorted]);

  const logGroups = useMemo(() => {
    const groups = new Map<string, Workout[]>();
    historySorted.forEach((e) => {
      const key = normalize(e.exercise);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(e);
    });
    return Array.from(groups.values());
  }, [historySorted]);

  const oldestEntry = historySorted.length ? new Date(historySorted[historySorted.length - 1].date).getTime() : 0;
  const now = Date.now();
  const showBackupReminder =
    loaded && history.length > 0 &&
    now - Math.max(lastBackup, oldestEntry) > BACKUP_EVERY &&
    now > backupSnooze;

  // ─── ACTIONS ────────────────────────────────────────────────────────────────

  const openExercise = (name: string, fresh = false, asClass = false) => {
    haptic(15);
    const latest = historySorted.find((e) => normalize(e.exercise) === normalize(name));
    if (latest && !fresh) {
      setSelected(latest.exercise);
      setIsNew(false);
      setShowDetails(false);
      setCategory(latest.category);
      setEquipment(latest.equipment || "free");
      setWeight(latest.weight);
      setSets(latest.sets);
      setReps(latest.reps);
    } else {
      setSelected(name.trim());
      setIsNew(true);
      setShowDetails(!asClass);
      setEquipment(asClass ? "class" : "free");
      setWeight(asClass ? 0 : 30);
      setSets(3);
      setReps(10);
    }
    setQuery("");
    setNoteDraft(null);
    window.history.pushState({ view: "exercise" }, "");
  };

  const closeExercise = () => {
    if (window.history.state?.view === "exercise") window.history.back();
    else setSelected(null);
  };

  const handleSave = () => {
    if (!selected || !current) return;
    haptic([60, 40, 60]);
    const entry = {
      exercise: selected, category, equipment,
      weight: draft.weight, sets: draft.sets, reps: draft.reps,
      date: new Date().toISOString(),
    };
    const prev = history;
    const updated = current.todayRecord
      ? history.map((e) => (e.id === current.todayRecord!.id ? { ...e, ...entry } : e))
      : [...history, { id: crypto.randomUUID(), ...entry }];
    commit(updated);
    requestPersistentStorage();
    setToast({
      message: `${isPR ? "New best" : "Saved"}: ${selected}, ${formatSet(draft)}`,
      actionLabel: "Undo",
      onAction: () => commit(prev),
    });
    closeExercise();
  };

  const deleteEntry = (id: string) => {
    haptic([40, 40]);
    const prev = history;
    commit(history.filter((e) => e.id !== id));
    setToast({ message: "Entry deleted", actionLabel: "Undo", onAction: () => commit(prev) });
  };

  const startEditing = (entry: Workout) => {
    haptic(15);
    setEditingId(entry.id);
    setEditForm({ date: entry.date.split("T")[0], weight: entry.weight, sets: entry.sets, reps: entry.reps });
  };

  const saveEdit = (id: string) => {
    haptic([40, 40]);
    commit(history.map((h) => h.id !== id ? h : {
      ...h,
      weight: Number(editForm.weight) || 0, sets: Number(editForm.sets) || 0, reps: Number(editForm.reps) || 0,
      date: editForm.date ? new Date(`${editForm.date}T12:00:00`).toISOString() : h.date,
    }));
    setEditingId(null);
  };

  const updateNotes = (updated: Notes) => {
    setNotes(updated);
    storeNotes(updated);
  };

  const saveNote = () => {
    if (!selected || noteDraft === null) return;
    const key = normalize(selected);
    const text = noteDraft.trim();
    const rest = { ...notes };
    delete rest[key];
    updateNotes(text ? { ...rest, [key]: text } : rest);
    setNoteDraft(null);
  };

  const saveRename = () => {
    if (!renaming) return;
    const to = renaming.to.trim();
    if (to && to !== renaming.from) {
      haptic(30);
      const from = normalize(renaming.from);
      commit(history.map((e) => (normalize(e.exercise) === from ? { ...e, exercise: to } : e)));
      if (notes[from]) {
        const { [from]: note, ...rest } = notes;
        updateNotes({ ...rest, [normalize(to)]: note });
      }
      if (hiddenSet.has(from)) {
        const updated = [...hidden.filter((h) => normalize(h) !== from), to];
        setHidden(updated);
        storeHidden(updated);
      }
    }
    setRenaming(null);
  };

  const toggleHidden = (name: string) => {
    haptic(20);
    const key = normalize(name);
    const updated = hiddenSet.has(key) ? hidden.filter((h) => normalize(h) !== key) : [...hidden, name];
    setHidden(updated);
    storeHidden(updated);
  };

  const toggleGroup = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });

  const backUp = async () => {
    haptic(30);
    if (await shareBackup(history, notes)) {
      const t = Date.now();
      setLastBackup(t);
      storeLastBackup(t);
      setToast({ message: "Backup saved" });
    }
  };

  const snoozeBackup = () => {
    const t = Date.now() + SNOOZE_FOR;
    setBackupSnooze(t);
    storeBackupSnooze(t);
  };

  const importData = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const { workouts, notes: importedNotes } = fromCSV((e.target?.result as string) || "");
      if (fileInputRef.current) fileInputRef.current.value = "";
      if (workouts.length === 0) { alert("Couldn't read that file. Is it a backup from this app?"); return; }
      const msg = history.length
        ? `Found ${workouts.length} entries. Replace your current log with this backup?`
        : `Found ${workouts.length} entries. Load this backup?`;
      if (confirm(msg)) {
        commit(workouts);
        // Older backups have no notes; keep the ones already on the phone then.
        if (Object.keys(importedNotes).length) updateNotes(importedNotes);
        requestPersistentStorage();
        setToast({ message: `Loaded ${workouts.length} entries` });
      }
    };
    reader.readAsText(file);
  };

  const wipeData = () => {
    if (confirm("Delete your whole log from this phone? This can't be undone.")) {
      commit([]);
      updateNotes({});
      closeLog();
    }
  };

  // ─── PIECES ─────────────────────────────────────────────────────────────────

  // Small trend line that lives inside the "last time" card.
  const renderChart = (points: ChartPoint[]) => {
    if (points.length < 2) return null;
    const W = 320, H = 92, px = 22, top = 22, bottom = 20;
    const scores = points.map((d) => d.score);
    const max = Math.max(...scores), min = Math.min(...scores), range = max === min ? 1 : max - min;
    const pts = points.map((d, i) => ({
      x: px + (i / (points.length - 1)) * (W - px * 2),
      y: H - bottom - ((d.score - min) / range) * (H - top - bottom),
      ...d,
    }));
    const last = pts.length - 1;
    return (
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 w-full" role="img" aria-label="Your last sessions, oldest to newest">
        <polyline points={pts.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke="#A9C2A3"
          strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        {pts.map((p, i) => (
          <g key={i}>
            <text x={p.x} y={p.y - 9} textAnchor="middle" fontSize="11" fill={i === last ? "#2E2B35" : "#6E6A76"}>
              {p.reps === 0 ? (p.weight > 0 ? `${p.weight} kg` : "✓") : p.weight > 0 ? `${p.weight}×${p.reps}` : p.reps}
            </text>
            <circle cx={p.x} cy={p.y} r={i === last ? 4 : 3} fill={i === last ? "#B8606A" : "#E8B4B8"} />
            <text x={p.x} y={H - 3} textAnchor="middle" fontSize="11" fill="#8D8995">{p.label}</text>
          </g>
        ))}
      </svg>
    );
  };

  // Last 4 weeks as one slim strip: two rows of fourteen days.
  const renderStrip = () => {
    const { todayTs, weeks, stats } = heatmap;
    const days = weeks.flat();
    return (
      <section>
        <div className="mb-2.5 flex items-baseline justify-between gap-3">
          <h2 className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink/70">Last 4 weeks</h2>
          <p className="truncate text-sm text-ink/70" aria-live="polite">{heatmapInfo ?? ""}</p>
        </div>
        <div className="grid grid-cols-14 gap-1" style={{ gridTemplateColumns: "repeat(14, minmax(0, 1fr))" }}>
          {days.map((ts) => {
            const s = stats.get(ts) ?? { total: 0, progress: 0 };
            const isNow = ts === todayTs, future = ts > todayTs;
            const bg = s.progress > 0 ? "bg-blush-soft" : s.total > 0 ? "bg-sage-soft/60" : "bg-mist";
            const day = new Date(ts).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
            const info = s.total === 0 ? `${day}: rest` : `${day}: ${s.total} logged${s.progress ? `, ${s.progress} improved` : ""}`;
            return (
              <button
                key={ts}
                disabled={future}
                aria-label={info}
                onClick={() => { haptic(10); setHeatmapInfo(info); }}
                className={`aspect-square w-full rounded-[5px] ${bg} ${isNow ? "ring-1 ring-blush ring-offset-1" : ""} ${future ? "opacity-40" : ""}`}
              />
            );
          })}
        </div>
        <div className="mt-2.5 flex gap-4 text-xs text-ink/70">
          {[["bg-mist", "Rest"], ["bg-sage-soft/60", "Trained"], ["bg-blush-soft", "Improved"]].map(([bg, label]) => (
            <span key={label} className="flex items-center gap-1.5"><span className={`h-2.5 w-2.5 rounded-[3px] ${bg}`} />{label}</span>
          ))}
        </div>
      </section>
    );
  };

  const renderChip = (e: Workout) => {
    const doneToday = isToday(e.date);
    const recent = !doneToday && Date.now() - new Date(e.date).getTime() <= 2 * DAY;
    // Colour carries the status, as in the first version: solid sage = ready,
    // pale sage = trained recently, white with a pink tick = done today.
    const style = doneToday
      ? "border border-line bg-white text-ink"
      : recent
        ? "bg-sage-tint text-sage ring-1 ring-sage-soft/50"
        : "bg-sage-soft text-[#2F4A2B]";
    return (
      <button
        key={e.exercise}
        onClick={() => openExercise(e.exercise)}
        className={`min-h-[40px] rounded-full px-3.5 text-[15px] flex items-center gap-2 active:scale-95 transition ${style}`}
      >
        {doneToday
          ? <span className="text-blush"><IconCheck size={14} /></span>
          : <span className="opacity-70"><EquipmentIcon eq={e.equipment} size={14} /></span>}
        {e.exercise}
        {notes[normalize(e.exercise)] && <span className="sr-only">(has a note)</span>}
      </button>
    );
  };

  // ─── HOME: EXERCISE LIST ────────────────────────────────────────────────────

  const renderHome = () => {
    const q = normalize(query);
    const visible = q
      ? exercises.filter((e) => normalize(e.exercise).includes(q))
      : exercises.filter((e) => !hiddenSet.has(normalize(e.exercise)));
    const exact = q && exercises.some((e) => normalize(e.exercise) === q);

    return (
      <>

        {showBackupReminder && (
          <section className="rounded-3xl bg-blush-tint p-5">
            <h2 className="text-[17px] text-ink">Back up your log</h2>
            <p className="mt-1 text-[15px] leading-relaxed text-ink/70">
              Your workouts only live on this phone.{" "}
              {lastBackup ? `Your last backup was ${relativeDay(lastBackup)}.` : "You haven't backed one up yet."}{" "}
              Save a copy to iCloud Drive or Files.
            </p>
            <div className="mt-4 flex items-center gap-2">
              <button onClick={backUp} className="min-h-[44px] rounded-full bg-blush px-5 text-[15px] font-medium text-white active:opacity-90">
                Back up now
              </button>
              <button onClick={snoozeBackup} className="min-h-[44px] rounded-full px-4 text-[15px] text-ink/70">
                Later
              </button>
            </div>
          </section>
        )}

        <h1 className="sr-only">Gym tracker</h1>
        <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink/40"><IconSearch /></span>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || !query.trim()) return;
              e.preventDefault();
              const match = visible.find((v) => normalize(v.exercise) === q) ?? (visible.length === 1 ? visible[0] : null);
              if (match) openExercise(match.exercise); else openExercise(query, true);
            }}
            placeholder={history.length ? "Find or add" : "Leg press"}
            aria-label="Find or add an exercise or class"
            enterKeyHint="go"
            autoComplete="off"
            autoCapitalize="words"
            className="w-full rounded-2xl bg-mist py-3.5 pl-11 pr-4 text-[17px] text-ink outline-none placeholder:text-ink/50 focus:bg-white focus:ring-1 focus:ring-blush"
          />
        </div>
          {history.length > 0 && (
            <button onClick={openLog} className="min-h-[52px] shrink-0 rounded-2xl border border-line px-4 text-[15px] text-ink flex items-center gap-2 active:bg-mist">
              <IconHistory size={17} /> Log
            </button>
          )}
        </div>

        {today.count > 0 && !q && (
          <p className="-mt-2 text-[15px] text-ink/70">
            {today.count} done today
            {today.prs > 0 && <span className="whitespace-nowrap text-blush">, {today.prs} new best{today.prs > 1 ? "s" : ""}</span>}
          </p>
        )}

        {q && !exact && (
          <div className="overflow-hidden rounded-2xl border border-line divide-y divide-line">
            <button
              onClick={() => openExercise(query, true)}
              className="min-h-[48px] w-full px-4 text-left text-[17px] text-blush flex items-center gap-2 active:bg-mist"
            >
              <IconPlus /> <span className="truncate">Add “{query.trim()}”</span>
            </button>
            <button
              onClick={() => openExercise(query, true, true)}
              className="min-h-[48px] w-full px-4 text-left text-[17px] text-blush flex items-center gap-2 active:bg-mist"
            >
              <IconClass /> <span className="truncate">Add “{query.trim()}” as a class</span>
            </button>
          </div>
        )}

        {q ? (
          visible.length > 0 && <div className="flex flex-wrap gap-2">{visible.map(renderChip)}</div>
        ) : (
          CATEGORIES.map((cat) => {
            const list = visible.filter((e) => e.category === cat && !isClass(e));
            if (!list.length) return null;
            return (
              <section key={cat}>
                <h2 className="mb-2.5 text-[11px] font-medium uppercase tracking-[0.14em] text-ink/70">{categoryLabel(cat)}</h2>
                <div className="flex flex-wrap gap-2">{list.map(renderChip)}</div>
              </section>
            );
          }).concat(
            visible.some(isClass) ? (
              <section key="classes">
                <h2 className="mb-2.5 text-[11px] font-medium uppercase tracking-[0.14em] text-ink/70">Classes</h2>
                <div className="flex flex-wrap gap-2">{visible.filter(isClass).map(renderChip)}</div>
              </section>
            ) : null
          )
        )}

        {!q && exercises.length > 0 && (
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-ink/70">
            <span className="flex items-center gap-1.5"><span className="text-blush"><IconCheck size={12} /></span>Done today</span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-sage-tint ring-1 ring-sage-soft/50" />Trained in the last 2 days</span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-sage-soft" />Ready</span>
          </div>
        )}

        {loaded && history.length === 0 && !q && (
          <section className="rounded-3xl bg-mist p-6">
            <h2 className="text-[22px] font-light text-ink">Start your log</h2>
            <ul className="mt-3 space-y-2.5 text-[15px] leading-relaxed text-ink/70">
              <li>Type an exercise above, set the weight, sets and reps, then save.</li>
              <li>Next time, you&apos;ll see what you did and whether you beat it.</li>
              <li>In Safari, tap Share, then Add to Home Screen, so it works without signal.</li>
            </ul>
            <p className="mt-4 text-sm text-ink/70">Everything stays private on this phone.</p>
            <button
              onClick={() => fileInputRef.current?.click()}
              className="mt-4 min-h-[44px] rounded-full border border-line bg-white px-5 text-[15px] text-ink"
            >
              Restore a backup
            </button>
          </section>
        )}

        {history.length > 0 && !q && <div className="border-t border-line pt-5">{renderStrip()}</div>}
      </>
    );
  };

  // ─── EXERCISE NOTE ──────────────────────────────────────────────────────────
  // A short reminder for this exercise, e.g. the machine set-up.

  const renderNote = () => {
    if (!selected) return null;
    const note = notes[normalize(selected)];
    if (noteDraft !== null) {
      return (
        <div className="rounded-2xl bg-mist p-3 ring-1 ring-transparent transition focus-within:bg-white focus-within:ring-blush-soft">
          <textarea
            autoFocus
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            maxLength={200}
            rows={2}
            placeholder={classMode ? "Arms 3 kg, squats 6 kg, body bar 10 kg" : "Seat 4, pin on hole 3, feet high"}
            aria-label="Note for this exercise"
            className="w-full resize-none appearance-none rounded-none border-0 bg-transparent px-1 text-base leading-relaxed text-ink shadow-none outline-none focus-visible:outline-none placeholder:text-ink/50"
          />
          <div className="mt-1 flex justify-end gap-2">
            <button onClick={() => setNoteDraft(null)} className="min-h-[40px] px-3 text-[15px] text-ink/70">Cancel</button>
            <button onClick={saveNote} className="min-h-[40px] rounded-full bg-blush px-4 text-[15px] font-medium text-white">Save note</button>
          </div>
        </div>
      );
    }
    if (note) {
      return (
        <button
          onClick={() => { haptic(10); setNoteDraft(note); }}
          aria-label={`Note: ${note}. Tap to edit`}
          className="flex w-full items-start gap-2.5 rounded-2xl border border-line px-4 py-3 text-left active:bg-mist"
        >
          <span className="mt-1 shrink-0 text-blush"><IconPencil size={14} /></span>
          <span className="whitespace-pre-line text-[15px] leading-relaxed text-ink">{note}</span>
        </button>
      );
    }
    return (
      <button onClick={() => setNoteDraft("")} className="min-h-[40px] text-[15px] text-blush flex items-center gap-1.5">
        <IconPlus size={15} /> Add a note
      </button>
    );
  };

  // ─── EXERCISE VIEW ──────────────────────────────────────────────────────────

  const renderExercise = () => {
    if (!selected || !current) return null;
    const { todayRecord, lastRecord } = current;
    const ref = todayRecord ?? lastRecord;
    // Pink always means you got better: solid badge for a new best, soft for beating last time.
    const tone = isPR || isProgress ? "bg-blush-tint" : "bg-mist";

    return (
      <>
        <div>
          <button onClick={closeExercise} className="-ml-1.5 min-h-[40px] pr-3 text-[15px] text-ink/70 flex items-center gap-0.5">
            <IconBack size={18} /> Exercises
          </button>
          <h1 className="mt-1 text-[38px] font-light leading-[1.1] tracking-tight text-ink break-words">{selected}</h1>
          {classMode ? (
            <p className="mt-1 min-h-[32px] text-[15px] text-ink/70 flex items-center gap-1.5">
              <IconClass size={15} /> Class
            </p>
          ) : !isNew && (
            <button
              onClick={() => setShowDetails((s) => !s)}
              aria-expanded={showDetails}
              className="mt-1 min-h-[32px] text-[15px] text-ink/70 flex items-center gap-1.5"
            >
              <EquipmentIcon eq={equipment} size={15} />
              {categoryLabel(category)}, {equipmentLabel(equipment).toLowerCase()}
              <span className={`transition ${showDetails ? "rotate-180" : ""}`}><IconChevron size={15} /></span>
            </button>
          )}
        </div>

        {showDetails && !classMode && (
          <div className="space-y-2">
            <Segmented label="Muscle group" accent options={CATEGORIES} value={category} onChange={setCategory}
              render={(c) => (c === "core" ? "Core" : c === "upper" ? "Upper" : "Lower")} />
            <Segmented label="Equipment" options={EQUIPMENT} value={equipment} onChange={setEquipment}
              render={(e) => <><EquipmentIcon eq={e} size={15} />{e === "free" ? "Weights" : e === "machine" ? "Machine" : "Body"}</>} />
          </div>
        )}

        <section className={`rounded-3xl p-5 transition-colors ${tone}`}>
          <div className="flex items-center justify-between gap-3">
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink/70">
              {todayRecord ? "Today" : lastRecord ? `${classMode ? "Last class" : "Last time"}, ${relativeDay(lastRecord.date)}` : "First time"}
            </p>
            {isPR ? (
              <span className="rounded-full bg-blush px-2.5 py-0.5 text-xs font-medium text-white">New best</span>
            ) : isProgress ? (
              <span className="rounded-full bg-blush-soft px-2.5 py-0.5 text-xs font-medium text-ink">Beats last time</span>
            ) : null}
          </div>
          {ref ? (
            <p className="mt-1 text-[22px] text-ink">{formatSet(ref)}</p>
          ) : (
            <p className="mt-1 text-[15px] leading-relaxed text-ink/70">
              {classMode
                ? "Set the main weight you used. Leave it at 0 if you didn't use any. Use the note for the rest."
                : "Pick the muscle group and equipment, then set your numbers below."}
            </p>
          )}
          {renderChart(current.chart)}
          {todayRecord && (
            <div className="mt-2 flex items-center justify-between gap-3 border-t border-ink/10 pt-2">
              <p className="text-sm text-ink/70">Saving again replaces today&apos;s entry.</p>
              <button
                onClick={() => { deleteEntry(todayRecord.id); closeExercise(); }}
                className="min-h-[40px] shrink-0 px-1 text-sm text-blush flex items-center gap-1.5"
              >
                <IconTrash size={14} /> Delete
              </button>
            </div>
          )}
        </section>

        <div className="pt-1">
          <Stepper id="weight-input" label="weight" unit="kg" size="lg" decimal value={weight} onChange={setWeight}
            enterKeyHint={classMode ? "done" : "next"}
            onEnter={() => classMode ? (document.activeElement as HTMLElement)?.blur() : document.getElementById("sets-input")?.focus()} />
          {!classMode && <div className="mt-5 grid grid-cols-2 divide-x divide-line border-t border-line pt-5">
            <div className="pr-3">
              <Stepper id="sets-input" label="sets" unit="sets" value={sets} onChange={setSets}
                enterKeyHint="next" onEnter={() => document.getElementById("reps-input")?.focus()} />
            </div>
            <div className="pl-3">
              <Stepper id="reps-input" label="reps" unit="reps" value={reps} onChange={setReps}
                enterKeyHint="done" onEnter={() => (document.activeElement as HTMLElement)?.blur()} />
            </div>
          </div>}
        </div>

        <div className="border-t border-line pt-5">{renderNote()}</div>

        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/90 backdrop-blur px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <button
            onClick={handleSave}
            className="mx-auto flex min-h-[52px] w-full max-w-md items-center justify-center rounded-full bg-blush text-[17px] font-medium text-white active:scale-[0.98] transition"
          >
            {classMode ? (todayRecord ? "Update class" : "Log class") : todayRecord ? "Update set" : "Save set"}
          </button>
        </div>
      </>
    );
  };

  // ─── LOG SHEET ──────────────────────────────────────────────────────────────

  const renderLog = () => (
    <Sheet title="Your log" onClose={closeLog}>
      <ul className="divide-y divide-line border-y border-line">
        {logGroups.map((entries) => {
          const latest = entries[0];
          const key = normalize(latest.exercise);
          const isOpen = expanded.has(key);
          const isHidden = hiddenSet.has(key);
          return (
            <li key={key} className={isHidden ? "opacity-60" : ""}>
              <button onClick={() => toggleGroup(key)} aria-expanded={isOpen} className="flex w-full items-center gap-3 py-4 text-left">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[17px] text-ink">{latest.exercise}</p>
                  <p className="mt-0.5 text-sm text-ink/70">{formatSet(latest)}</p>
                </div>
                <span className="shrink-0 text-sm text-ink/70">{relativeDay(latest.date)}</span>
                <span className={`shrink-0 text-ink/40 transition ${isOpen ? "rotate-180" : ""}`}><IconChevron size={16} /></span>
              </button>

              {isOpen && (
                <div className="pb-4">
                  {renaming?.from === latest.exercise ? (
                    <div className="flex gap-2">
                      <input
                        autoFocus
                        value={renaming.to}
                        onChange={(e) => setRenaming({ ...renaming, to: e.target.value })}
                        onKeyDown={(e) => { if (e.key === "Enter") saveRename(); }}
                        enterKeyHint="done"
                        className="min-w-0 flex-1 rounded-xl bg-mist px-3 text-base text-ink outline-none focus:ring-1 focus:ring-blush"
                        aria-label="New name"
                      />
                      <button onClick={() => setRenaming(null)} className="min-h-[44px] px-2 text-[15px] text-ink/70">Cancel</button>
                      <button onClick={saveRename} className="min-h-[44px] rounded-full bg-blush px-4 text-[15px] font-medium text-white">Save</button>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <button onClick={() => setRenaming({ from: latest.exercise, to: latest.exercise })}
                        className="min-h-[36px] rounded-full border border-line px-3 text-sm text-ink flex items-center gap-1.5">
                        <IconPencil size={13} /> Rename
                      </button>
                      <button onClick={() => toggleHidden(latest.exercise)}
                        className="min-h-[36px] rounded-full border border-line px-3 text-sm text-ink flex items-center gap-1.5">
                        {isHidden ? <><IconEye size={13} /> Show in list</> : <><IconEyeOff size={13} /> Hide from list</>}
                      </button>
                    </div>
                  )}

                  {notes[key] && (
                    <p className="mt-3 whitespace-pre-line rounded-xl bg-mist px-3 py-2 text-sm leading-relaxed text-ink">{notes[key]}</p>
                  )}

                  <ul className="mt-2">
                    {entries.map((entry) => (
                      <li key={entry.id} className="py-2">
                        {editingId === entry.id ? (
                          <div className="space-y-3 rounded-2xl bg-mist p-3">
                            <input
                              type="date"
                              value={editForm.date}
                              onChange={(e) => setEditForm({ ...editForm, date: e.target.value })}
                              className="w-full rounded-xl bg-white p-2.5 text-base text-ink outline-none"
                              aria-label="Date"
                            />
                            <div className={`grid gap-2 ${isClass(entry) ? "grid-cols-1" : "grid-cols-3"}`}>
                              {(isClass(entry) ? (["weight"] as const) : (["weight", "sets", "reps"] as const)).map((field) => (
                                <label key={field} className="rounded-xl bg-white p-2 text-center">
                                  <span className="block text-xs text-ink/70">{field === "weight" ? "kg" : field}</span>
                                  {field === "weight" ? (
                                    <DecimalInput value={editForm.weight} onValueChange={(v) => setEditForm((f) => ({ ...f, weight: v }))}
                                      onFocus={(e) => e.target.select()}
                                      className="w-full bg-transparent text-center text-xl font-light text-ink outline-none" />
                                  ) : (
                                    <input type="text" inputMode="numeric" value={editForm[field]}
                                      onFocus={(e) => e.target.select()}
                                      onChange={(e) => {
                                        const t = e.target.value.replace(/\D/g, "");
                                        setEditForm((f) => ({ ...f, [field]: t === "" ? "" : Number(t) }));
                                      }}
                                      className="w-full bg-transparent text-center text-xl font-light text-ink outline-none" />
                                  )}
                                </label>
                              ))}
                            </div>
                            <div className="flex justify-end gap-2">
                              <button onClick={() => setEditingId(null)} className="min-h-[44px] px-4 text-[15px] text-ink/70">Cancel</button>
                              <button onClick={() => saveEdit(entry.id)} className="min-h-[44px] rounded-full bg-blush px-5 text-[15px] font-medium text-white">Save</button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1">
                            <div className="min-w-0 flex-1">
                              <p className="text-sm text-ink/70">
                                {formatDate(entry.date)}
                                {isToday(entry.date) && <span className="text-blush">, today</span>}
                              </p>
                              <p className="text-base text-ink">{formatSet(entry)}</p>
                            </div>
                            <button onClick={() => startEditing(entry)} aria-label="Edit entry"
                              className="h-11 w-11 rounded-full text-ink/50 flex items-center justify-center active:bg-mist">
                              <IconPencil size={16} />
                            </button>
                            <button onClick={() => deleteEntry(entry.id)} aria-label="Delete entry"
                              className="h-11 w-11 rounded-full text-blush flex items-center justify-center active:bg-blush-tint">
                              <IconTrash size={16} />
                            </button>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <section className="mt-8 rounded-3xl bg-mist p-5">
        <h3 className="text-[17px] text-ink">Backup</h3>
        <p className="mt-1 text-[15px] text-ink/70">
          {lastBackup ? `Last backed up ${relativeDay(lastBackup)}.` : "Not backed up yet."} Your log only lives on this phone.
        </p>
        <div className="mt-4 flex gap-2">
          <button onClick={backUp} className="min-h-[44px] rounded-full bg-blush px-5 text-[15px] font-medium text-white">Back up now</button>
          <button onClick={() => fileInputRef.current?.click()} className="min-h-[44px] rounded-full border border-line bg-white px-5 text-[15px] text-ink">
            Restore
          </button>
        </div>
      </section>

      <button onClick={wipeData} className="mt-6 min-h-[44px] w-full text-[15px] text-blush">
        Delete all data
      </button>
    </Sheet>
  );

  // ─── RENDER ─────────────────────────────────────────────────────────────────

  return (
    <main className="min-h-screen bg-white text-ink">
      <input type="file" accept=".csv,text/csv" onChange={importData} ref={fileInputRef} className="hidden" />
      <div className={`mx-auto w-full max-w-md space-y-6 px-5 pt-[calc(2rem+env(safe-area-inset-top))] ${selected ? "pb-32" : "pb-16"}`}>
        {loaded && (selected ? renderExercise() : renderHome())}
      </div>
      {logOpen && renderLog()}
      <Toast toast={toast} onClose={closeToast} raised={!!selected && !logOpen} />
    </main>
  );
}
