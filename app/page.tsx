"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  beats, calculateScore, Category, categoryLabel, CATEGORIES, DAY, Equipment, EQUIPMENT,
  equipmentLabel, formatDate, formatSet, fromCSV, haptic, isToday, loadBackupSnooze, loadHidden,
  loadHistory, loadLastBackup, normalize, relativeDay, requestPersistentStorage, shareBackup,
  startOfDay, storeBackupSnooze, storeHidden, storeHistory, storeLastBackup, Workout,
} from "./lib";
import {
  DecimalInput, EquipmentIcon, IconBack, IconCheck, IconChevron, IconEye, IconEyeOff, IconHistory,
  IconPencil, IconPlus, IconSearch, IconTrash, Segmented, Sheet, Stepper, Toast, ToastState,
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

  const draft = { weight: Number(weight) || 0, sets: Number(sets) || 0, reps: Number(reps) || 0 };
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

  const openExercise = (name: string, fresh = false) => {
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
      setShowDetails(true);
      setEquipment("free");
      setWeight(30);
      setSets(3);
      setReps(10);
    }
    setQuery("");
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
      message: `${isPR ? "New best! " : "Saved "}${selected} · ${formatSet(draft)}`,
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

  const saveRename = () => {
    if (!renaming) return;
    const to = renaming.to.trim();
    if (to && to !== renaming.from) {
      haptic(30);
      const from = normalize(renaming.from);
      commit(history.map((e) => (normalize(e.exercise) === from ? { ...e, exercise: to } : e)));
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
    if (await shareBackup(history)) {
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
      const workouts = fromCSV((e.target?.result as string) || "");
      if (fileInputRef.current) fileInputRef.current.value = "";
      if (workouts.length === 0) { alert("Couldn't read that file. Is it a backup from this app?"); return; }
      const msg = history.length
        ? `Found ${workouts.length} entries. Replace your current log with this backup?`
        : `Found ${workouts.length} entries. Load this backup?`;
      if (confirm(msg)) {
        commit(workouts);
        requestPersistentStorage();
        setToast({ message: `Loaded ${workouts.length} entries` });
      }
    };
    reader.readAsText(file);
  };

  const wipeData = () => {
    if (confirm("Delete your whole log from this phone? This can't be undone.")) {
      commit([]);
      closeLog();
    }
  };

  // ─── PIECES ─────────────────────────────────────────────────────────────────

  const renderChart = (points: ChartPoint[]) => {
    if (points.length < 2) return null;
    const W = 320, H = 110, px = 30, top = 26, bottom = 22;
    const scores = points.map((d) => d.score);
    const max = Math.max(...scores), min = Math.min(...scores), range = max === min ? 1 : max - min;
    const pts = points.map((d, i) => ({
      x: px + (i / (points.length - 1)) * (W - px * 2),
      y: H - bottom - ((d.score - min) / range) * (H - top - bottom),
      ...d,
    }));
    return (
      <div className="rounded-3xl border border-gray-200 bg-white p-5">
        <p className="mb-2 text-sm font-semibold text-gray-700">Progress</p>
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Progress over your last sessions">
          <path d={`M ${pts.map((p) => `${p.x} ${p.y}`).join(" L ")}`} fill="none" stroke="#A9C2A3"
            strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          {pts.map((p, i) => (
            <g key={i}>
              <text x={p.x} y={p.y - 10} textAnchor="middle" fontSize="11" fontWeight="600" fill="#374151">
                {p.weight > 0 ? `${p.weight}×${p.reps}` : `${p.reps}`}
              </text>
              <circle cx={p.x} cy={p.y} r="4.5" fill="#C9737B" stroke="white" strokeWidth="2" />
              <text x={p.x} y={H - 4} textAnchor="middle" fontSize="11" fill="#6B7280">{p.label}</text>
            </g>
          ))}
        </svg>
      </div>
    );
  };

  const renderHeatmap = () => {
    const { todayTs, weeks, stats } = heatmap;
    return (
      <section className="rounded-3xl border border-gray-200 bg-white p-5">
        <div className="mb-4 flex items-baseline justify-between">
          <h2 className="text-base font-semibold text-gray-900">Last 4 weeks</h2>
          <p className="text-sm text-gray-500" aria-live="polite">{heatmapInfo ?? "Tap a day"}</p>
        </div>
        <div className="mb-2 grid grid-cols-7 gap-2 pl-14 text-center">
          {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
            <span key={i} className="text-xs font-semibold text-gray-400">{d}</span>
          ))}
        </div>
        {weeks.map((week) => (
          <div key={week[0]} className="mb-2 flex items-center">
            <span className="w-14 shrink-0 whitespace-nowrap pr-2 text-right text-xs text-gray-500">
              {new Date(week[0]).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
            </span>
            <div className="grid flex-1 grid-cols-7 gap-2">
              {week.map((ts) => {
                const s = stats.get(ts) ?? { total: 0, progress: 0 };
                const isNow = ts === todayTs, future = ts > todayTs;
                const bg = s.progress > 0 ? "bg-sage-soft" : s.total > 0 ? "bg-sage-soft/40" : "bg-gray-100";
                const day = new Date(ts).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
                const info = s.total === 0
                  ? `${day}: rest`
                  : `${day}: ${s.total} logged${s.progress ? ` · ${s.progress} up` : ""}`;
                return (
                  <button
                    key={ts}
                    disabled={future}
                    aria-label={info}
                    onClick={() => { haptic(10); setHeatmapInfo(info); }}
                    className={`aspect-square w-full rounded-md ${bg} ${isNow ? "ring-2 ring-blush ring-offset-2" : ""} ${future ? "opacity-30" : ""}`}
                  />
                );
              })}
            </div>
          </div>
        ))}
        <div className="mt-4 flex justify-center gap-4 border-t border-gray-100 pt-4 text-xs text-gray-600">
          {[["bg-gray-100", "Rest"], ["bg-sage-soft/40", "Trained"], ["bg-sage-soft", "Improved"]].map(([bg, label]) => (
            <span key={label} className="flex items-center gap-1.5">
              <span className={`h-3 w-3 rounded ${bg}`} />{label}
            </span>
          ))}
        </div>
      </section>
    );
  };

  const renderChip = (e: Workout) => {
    const doneToday = isToday(e.date);
    const recent = !doneToday && Date.now() - new Date(e.date).getTime() <= 2 * DAY;
    const style = doneToday
      ? "bg-white text-gray-900 border border-gray-300"
      : recent
        ? "bg-sage-soft/30 text-sage-dark"
        : "bg-sage-dark text-white";
    return (
      <button
        key={e.exercise}
        onClick={() => openExercise(e.exercise)}
        className={`min-h-[44px] rounded-full px-4 text-[15px] font-medium flex items-center gap-2 active:scale-95 transition ${style}`}
      >
        {doneToday ? <span className="text-blush"><IconCheck size={15} /></span> : <span className="opacity-80"><EquipmentIcon eq={e.equipment} size={15} /></span>}
        {e.exercise}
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
        <header className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight text-gray-900">Today</h1>
            <p className="mt-1 text-base text-gray-500">
              {today.count === 0
                ? "Pick an exercise to start"
                : <>
                    {today.count} {today.count === 1 ? "exercise" : "exercises"} done
                    {today.prs > 0 && <span className="whitespace-nowrap"> · {today.prs} new best{today.prs > 1 ? "s" : ""} 🎉</span>}
                  </>}
            </p>
          </div>
          {history.length > 0 && (
            <button onClick={openLog} className="min-h-[44px] shrink-0 rounded-full border border-gray-200 bg-white px-4 text-sm font-semibold text-gray-700 flex items-center gap-2 active:bg-gray-50">
              <IconHistory size={18} /> Log
            </button>
          )}
        </header>

        {showBackupReminder && (
          <section className="rounded-3xl border border-blush-soft bg-blush-soft/15 p-5">
            <h2 className="text-base font-semibold text-gray-900">Back up your log</h2>
            <p className="mt-1 text-sm leading-relaxed text-gray-600">
              Your workouts only live on this phone.{" "}
              {lastBackup ? `Last backup was ${relativeDay(lastBackup)}.` : "You haven't backed up yet."}{" "}
              Save a copy to iCloud Drive or Files in case you lose your phone.
            </p>
            <div className="mt-4 flex gap-2">
              <button onClick={backUp} className="min-h-[44px] flex-1 rounded-2xl bg-blush px-4 text-sm font-semibold text-white active:opacity-90">
                Back up now
              </button>
              <button onClick={snoozeBackup} className="min-h-[44px] rounded-2xl px-4 text-sm font-semibold text-gray-600">
                Later
              </button>
            </div>
          </section>
        )}

        <div className="relative">
          <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-gray-400"><IconSearch /></span>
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
            placeholder={history.length ? "Find or add an exercise" : "Add your first exercise, e.g. Leg Press"}
            enterKeyHint="go"
            autoComplete="off"
            autoCapitalize="words"
            className="w-full rounded-2xl border border-gray-200 bg-gray-50 py-4 pl-12 pr-4 text-lg text-gray-900 outline-none placeholder:text-gray-400 focus:border-blush focus:bg-white"
          />
        </div>

        {q && !exact && (
          <button
            onClick={() => openExercise(query, true)}
            className="min-h-[52px] w-full rounded-2xl border-2 border-dashed border-blush-soft px-4 text-left text-base font-semibold text-blush flex items-center gap-2 active:bg-blush-soft/10"
          >
            <IconPlus /> Add “{query.trim()}”
          </button>
        )}

        {q ? (
          visible.length > 0 && <div className="flex flex-wrap gap-2">{visible.map(renderChip)}</div>
        ) : (
          CATEGORIES.map((cat) => {
            const list = visible.filter((e) => e.category === cat);
            if (!list.length) return null;
            return (
              <section key={cat} className="space-y-2.5">
                <h2 className="text-sm font-semibold text-gray-500">{categoryLabel(cat)}</h2>
                <div className="flex flex-wrap gap-2">{list.map(renderChip)}</div>
              </section>
            );
          })
        )}

        {!q && exercises.length > 0 && (
          <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-gray-600">
            <span className="flex items-center gap-1.5"><span className="text-blush"><IconCheck size={13} /></span>Done today</span>
            <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-sage-soft/30" />Trained in last 2 days</span>
            <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-full bg-sage-dark" />Ready</span>
          </div>
        )}

        {loaded && history.length === 0 && !q && (
          <section className="space-y-4 rounded-3xl bg-gray-50 p-6">
            <h2 className="text-lg font-semibold text-gray-900">Welcome 👋</h2>
            <ul className="space-y-3 text-[15px] leading-relaxed text-gray-600">
              <li><strong className="text-gray-900">Log an exercise</strong> — type its name above, set the weight, sets and reps, then tap Save.</li>
              <li><strong className="text-gray-900">Beat last time</strong> — next time, the app shows what you did and cheers when you do more.</li>
              <li><strong className="text-gray-900">Add it to your Home Screen</strong> — in Safari, tap Share → Add to Home Screen. It then works without signal.</li>
            </ul>
            <p className="text-sm text-gray-500">Everything stays private on this phone.</p>
            <button
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[44px] w-full rounded-2xl border border-gray-200 bg-white text-sm font-semibold text-gray-700"
            >
              Restore from a backup
            </button>
          </section>
        )}

        {history.length > 0 && !q && renderHeatmap()}
      </>
    );
  };

  // ─── EXERCISE VIEW ──────────────────────────────────────────────────────────

  const renderExercise = () => {
    if (!selected || !current) return null;
    const { todayRecord, lastRecord } = current;
    const ref = todayRecord ?? lastRecord;
    const tone = isPR
      ? "border-blush bg-blush-soft/15"
      : isProgress ? "border-sage-soft bg-sage-soft/15" : "border-gray-200 bg-white";

    return (
      <>
        <div>
          <button onClick={closeExercise} className="-ml-2 min-h-[44px] pr-3 text-base font-medium text-gray-600 flex items-center">
            <IconBack /> Exercises
          </button>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-gray-900 break-words">{selected}</h1>
          {!isNew && (
            <button
              onClick={() => setShowDetails((s) => !s)}
              className="mt-1 min-h-[36px] text-sm font-medium text-gray-500 flex items-center gap-1.5"
            >
              <EquipmentIcon eq={equipment} size={15} />
              {categoryLabel(category)} · {equipmentLabel(equipment)}
              <span className={`transition ${showDetails ? "rotate-180" : ""}`}><IconChevron size={16} /></span>
            </button>
          )}
        </div>

        {showDetails && (
          <div className="space-y-2">
            <Segmented options={CATEGORIES} value={category} onChange={setCategory}
              render={(c) => (c === "core" ? "Core" : c === "upper" ? "Upper" : "Lower")} />
            <Segmented options={EQUIPMENT} value={equipment} onChange={setEquipment}
              render={(e) => <><EquipmentIcon eq={e} size={15} />{e === "free" ? "Weights" : e === "machine" ? "Machine" : "Body"}</>} />
          </div>
        )}

        <section className={`rounded-3xl border-2 p-5 transition-colors ${tone}`}>
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-gray-600">
              {todayRecord ? "Today" : lastRecord ? `Last time · ${relativeDay(lastRecord.date)}` : "First time"}
            </p>
            {isPR ? (
              <span className="rounded-full bg-blush px-3 py-1 text-xs font-bold text-white">New best</span>
            ) : isProgress ? (
              <span className="rounded-full bg-sage-dark px-3 py-1 text-xs font-bold text-white">Beats last time</span>
            ) : null}
          </div>
          {ref ? (
            <p className="mt-1 text-2xl font-semibold text-gray-900 tabular-nums">{formatSet(ref)}</p>
          ) : (
            <p className="mt-1 text-base text-gray-600">Pick the muscle group and equipment, then set your numbers below.</p>
          )}
          {todayRecord && (
            <div className="mt-2 flex items-center justify-between gap-3">
              <p className="text-sm text-gray-500">Saving again replaces today&apos;s entry.</p>
              <button
                onClick={() => { deleteEntry(todayRecord.id); closeExercise(); }}
                className="min-h-[40px] shrink-0 rounded-xl px-3 text-sm font-semibold text-red-500 flex items-center gap-1.5 active:bg-red-50"
              >
                <IconTrash size={15} /> Delete
              </button>
            </div>
          )}
        </section>

        <div className="space-y-3">
          <Stepper id="weight-input" label="weight" unit="kg" decimal value={weight} onChange={setWeight}
            enterKeyHint="next" onEnter={() => document.getElementById("sets-input")?.focus()} />
          <Stepper id="sets-input" label="sets" value={sets} onChange={setSets}
            enterKeyHint="next" onEnter={() => document.getElementById("reps-input")?.focus()} />
          <Stepper id="reps-input" label="reps" value={reps} onChange={setReps}
            enterKeyHint="done" onEnter={() => (document.activeElement as HTMLElement)?.blur()} />
        </div>

        {renderChart(current.chart)}

        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-gray-100 bg-white/90 backdrop-blur px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <button
            onClick={handleSave}
            className="mx-auto flex min-h-[56px] w-full max-w-md items-center justify-center gap-2 rounded-2xl bg-blush text-lg font-semibold text-white shadow-sm active:scale-[0.98] transition"
          >
            {todayRecord ? "Update" : "Save"} · <span className="tabular-nums">{formatSet(draft)}</span>
          </button>
        </div>
      </>
    );
  };

  // ─── LOG SHEET ──────────────────────────────────────────────────────────────

  const renderLog = () => (
    <Sheet title="Your log" onClose={closeLog}>
      <div className="space-y-3">
        {logGroups.map((entries) => {
          const latest = entries[0];
          const key = normalize(latest.exercise);
          const isOpen = expanded.has(key);
          const isHidden = hiddenSet.has(key);
          return (
            <div key={key} className={`rounded-3xl border border-gray-200 bg-white ${isHidden ? "opacity-60" : ""}`}>
              <button onClick={() => toggleGroup(key)} className="flex w-full items-center gap-3 p-4 text-left">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-semibold text-gray-900">{latest.exercise}</p>
                  <p className="mt-0.5 text-sm text-gray-500">
                    {formatSet(latest)} · {relativeDay(latest.date)}
                    {entries.length > 1 && ` · ${entries.length} entries`}
                  </p>
                </div>
                <span className={`shrink-0 text-gray-400 transition ${isOpen ? "rotate-180" : ""}`}><IconChevron /></span>
              </button>

              {isOpen && (
                <div className="border-t border-gray-100">
                  {renaming?.from === latest.exercise ? (
                    <div className="flex gap-2 p-4">
                      <input
                        autoFocus
                        value={renaming.to}
                        onChange={(e) => setRenaming({ ...renaming, to: e.target.value })}
                        onKeyDown={(e) => { if (e.key === "Enter") saveRename(); }}
                        enterKeyHint="done"
                        className="min-w-0 flex-1 rounded-xl border border-gray-200 bg-gray-50 px-3 text-base outline-none focus:border-blush"
                        aria-label="New name"
                      />
                      <button onClick={() => setRenaming(null)} className="min-h-[44px] px-2 text-sm font-semibold text-gray-500">Cancel</button>
                      <button onClick={saveRename} className="min-h-[44px] rounded-xl bg-blush px-4 text-sm font-semibold text-white">Save</button>
                    </div>
                  ) : (
                    <div className="flex gap-2 px-4 pt-3">
                      <button onClick={() => setRenaming({ from: latest.exercise, to: latest.exercise })}
                        className="min-h-[40px] rounded-xl bg-gray-100 px-3 text-sm font-semibold text-gray-700 flex items-center gap-1.5">
                        <IconPencil size={14} /> Rename
                      </button>
                      <button onClick={() => toggleHidden(latest.exercise)}
                        className="min-h-[40px] rounded-xl bg-gray-100 px-3 text-sm font-semibold text-gray-700 flex items-center gap-1.5">
                        {isHidden ? <><IconEye /> Show in list</> : <><IconEyeOff /> Hide from list</>}
                      </button>
                    </div>
                  )}

                  <ul className="divide-y divide-gray-100">
                    {entries.map((entry) => (
                      <li key={entry.id} className="px-4 py-3">
                        {editingId === entry.id ? (
                          <div className="space-y-3">
                            <input
                              type="date"
                              value={editForm.date}
                              onChange={(e) => setEditForm({ ...editForm, date: e.target.value })}
                              className="w-full rounded-xl border border-gray-200 bg-gray-50 p-2.5 text-base text-gray-700 outline-none"
                              aria-label="Date"
                            />
                            <div className="grid grid-cols-3 gap-2">
                              {(["weight", "sets", "reps"] as const).map((field) => (
                                <label key={field} className="rounded-xl border border-gray-200 bg-gray-50 p-2 text-center">
                                  <span className="block text-xs font-semibold text-gray-500">{field === "weight" ? "kg" : field}</span>
                                  {field === "weight" ? (
                                    <DecimalInput value={editForm.weight} onValueChange={(v) => setEditForm((f) => ({ ...f, weight: v }))}
                                      onFocus={(e) => e.target.select()}
                                      className="w-full bg-transparent text-center text-lg font-semibold text-gray-900 outline-none" />
                                  ) : (
                                    <input type="text" inputMode="numeric" value={editForm[field]}
                                      onFocus={(e) => e.target.select()}
                                      onChange={(e) => {
                                        const t = e.target.value.replace(/\D/g, "");
                                        setEditForm((f) => ({ ...f, [field]: t === "" ? "" : Number(t) }));
                                      }}
                                      className="w-full bg-transparent text-center text-lg font-semibold text-gray-900 outline-none" />
                                  )}
                                </label>
                              ))}
                            </div>
                            <div className="flex justify-end gap-2">
                              <button onClick={() => setEditingId(null)} className="min-h-[44px] px-4 text-sm font-semibold text-gray-500">Cancel</button>
                              <button onClick={() => saveEdit(entry.id)} className="min-h-[44px] rounded-xl bg-blush px-5 text-sm font-semibold text-white">Save</button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <div className="min-w-0 flex-1">
                              <p className="text-sm text-gray-500">
                                {formatDate(entry.date)}
                                {isToday(entry.date) && <span className="font-semibold text-blush"> · Today</span>}
                              </p>
                              <p className="text-base font-medium text-gray-900 tabular-nums">{formatSet(entry)}</p>
                            </div>
                            <button onClick={() => startEditing(entry)} aria-label="Edit entry"
                              className="h-11 w-11 rounded-xl text-gray-400 flex items-center justify-center active:bg-gray-100">
                              <IconPencil />
                            </button>
                            <button onClick={() => deleteEntry(entry.id)} aria-label="Delete entry"
                              className="h-11 w-11 rounded-xl text-red-400 flex items-center justify-center active:bg-red-50">
                              <IconTrash />
                            </button>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <section className="mt-8 rounded-3xl border border-gray-200 bg-white p-5">
        <h3 className="text-base font-semibold text-gray-900">Backup</h3>
        <p className="mt-1 text-sm text-gray-500">
          {lastBackup ? `Last backup ${relativeDay(lastBackup)}.` : "Not backed up yet."} Your log only lives on this phone.
        </p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button onClick={backUp} className="min-h-[44px] rounded-2xl bg-blush text-sm font-semibold text-white">Back up now</button>
          <button onClick={() => fileInputRef.current?.click()} className="min-h-[44px] rounded-2xl bg-gray-100 text-sm font-semibold text-gray-700">
            Restore
          </button>
        </div>
      </section>

      <button onClick={wipeData} className="mt-6 min-h-[44px] w-full text-sm font-semibold text-red-500">
        Delete all data
      </button>
    </Sheet>
  );

  // ─── RENDER ─────────────────────────────────────────────────────────────────

  return (
    <main className="min-h-screen bg-white text-gray-700">
      <input type="file" accept=".csv,text/csv" onChange={importData} ref={fileInputRef} className="hidden" />
      <div className={`mx-auto w-full max-w-md space-y-6 px-4 pt-[calc(1.5rem+env(safe-area-inset-top))] ${selected ? "pb-36" : "pb-16"}`}>
        {loaded && (selected ? renderExercise() : renderHome())}
      </div>
      {logOpen && renderLog()}
      <Toast toast={toast} onClose={closeToast} raised={!!selected && !logOpen} />
    </main>
  );
}
