"use client";

import React, { useEffect, useRef, useState } from "react";
import { decimalMark, Equipment, haptic, parseDecimal } from "./lib";

// ─── ICONS ────────────────────────────────────────────────────────────────────

type IconProps = { size?: number };
const svg = (size: number, children: React.ReactNode, strokeWidth = 1.75) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export const IconTrash = ({ size = 16 }: IconProps) => svg(size, <>
  <polyline points="3 6 5 6 21 6" />
  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
</>);

export const IconPencil = ({ size = 16 }: IconProps) => svg(size, <>
  <path d="M12 20h9" />
  <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
</>);

export const IconCheck = ({ size = 16 }: IconProps) => svg(size, <polyline points="20 6 9 17 4 12" />, 2.5);

export const IconBack = ({ size = 20 }: IconProps) => svg(size, <polyline points="15 18 9 12 15 6" />, 2);

export const IconChevron = ({ size = 18 }: IconProps) => svg(size, <polyline points="6 9 12 15 18 9" />);

export const IconPlus = ({ size = 18 }: IconProps) => svg(size, <>
  <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
</>);

export const IconMinus = ({ size = 18 }: IconProps) => svg(size, <line x1="5" y1="12" x2="19" y2="12" />);

export const IconSearch = ({ size = 18 }: IconProps) => svg(size, <>
  <circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
</>);

export const IconHistory = ({ size = 18 }: IconProps) => svg(size, <>
  <path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><polyline points="3 3 3 8 8 8" />
  <polyline points="12 7 12 12 15 14" />
</>);

export const IconEye = ({ size = 14 }: IconProps) => svg(size, <>
  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" />
</>);

export const IconEyeOff = ({ size = 14 }: IconProps) => svg(size, <>
  <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
  <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
  <line x1="1" y1="1" x2="23" y2="23" />
</>);

const IconFreeWeight = ({ size = 16 }: IconProps) => svg(size, <>
  <path d="M9 12h6" /><rect x="6" y="5" width="3" height="14" rx="1" />
  <rect x="15" y="5" width="3" height="14" rx="1" />
  <path d="M4 12h2" /><path d="M18 12h2" />
  <rect x="2" y="8" width="2" height="8" rx="1" /><rect x="20" y="8" width="2" height="8" rx="1" />
</>);

const IconMachine = ({ size = 16 }: IconProps) => svg(size, <>
  <rect x="5" y="4" width="10" height="4" rx="1" /><rect x="5" y="10" width="10" height="4" rx="1" />
  <rect x="5" y="16" width="10" height="4" rx="1" /><path d="M10 2v20" />
  <path d="M15 12h4" /><path d="M19 11v2" />
</>);

const IconBodyweight = ({ size = 16 }: IconProps) => svg(size, <>
  <circle cx="12" cy="5" r="1.5" /><path d="m9 20 3-6 3 6" />
  <path d="m6 8 6 2 6-2" /><path d="M12 10v4" />
</>);

export const EquipmentIcon = ({ eq, size = 16 }: { eq?: Equipment | string; size?: number }) => {
  if (eq === "machine") return <IconMachine size={size} />;
  if (eq === "bodyweight") return <IconBodyweight size={size} />;
  if (eq === "class") return <IconClass size={size} />;
  return <IconFreeWeight size={size} />;
};

// Two people side by side — a group class.
export const IconClass = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="8" cy="7" r="2.5" />
    <circle cx="16" cy="7" r="2.5" />
    <path d="M3.5 20v-3.5a4.5 4.5 0 0 1 9 0V20" />
    <path d="M11.5 20v-3.5a4.5 4.5 0 0 1 9 0V20" />
  </svg>
);

// ─── DECIMAL INPUT ────────────────────────────────────────────────────────────

// Keeps the raw text while typing (so "62," isn't wiped before the "5"),
// and resyncs when the value changes from outside (e.g. the +/- buttons).
export const DecimalInput = ({
  value,
  onValueChange,
  autoWidth = false,
  ...props
}: { value: number | ""; onValueChange: (v: number | "") => void; autoWidth?: boolean } &
  Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type" | "inputMode">) => {
  const show = (v: number | "") => (v === "" ? "" : String(v).replace(".", decimalMark()));
  const [text, setText] = useState(() => (value === "" ? "" : String(value)));
  useEffect(() => {
    if (parseDecimal(text) !== value) setText(show(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  // Switch to the phone's decimal mark once we're running in the browser.
  useEffect(() => {
    setText((t) => t.replace(".", decimalMark()));
  }, []);
  return (
    <input
      {...props}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={text}
      // Hug the digits so the unit sits right next to the number.
      // Digits are about 1ch wide in Jost, the decimal mark about half that.
      style={autoWidth ? { width: `${Math.max(text.replace(/[.,]/g, "").length, 1) * 0.95 + (/[.,]/.test(text) ? 0.5 : 0) + 0.15}ch` } : undefined}
      onChange={(e) => {
        const t = e.target.value.replace(/[^0-9.,]/g, "");
        setText(t);
        onValueChange(parseDecimal(t));
      }}
    />
  );
};

// ─── STEPPER ──────────────────────────────────────────────────────────────────
// Tap −/+ for ±1, hold for ±5. Pointer events give one event stream for touch
// and mouse, so a long press can't also count as a tap.

export const Stepper = ({
  id, label, unit, value, onChange, decimal = false, size = "sm", enterKeyHint, onEnter,
}: {
  id: string;
  label: string;
  unit: string;
  value: number | "";
  onChange: (v: number | "") => void;
  decimal?: boolean;
  size?: "lg" | "sm";
  enterKeyHint?: "next" | "done";
  onEnter?: () => void;
}) => {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fired = useRef(false);
  const valueRef = useRef(value);
  valueRef.current = value;

  const step = (dir: 1 | -1, amount: number) => {
    haptic(amount > 1 ? [20, 20] : 25);
    const v = typeof valueRef.current === "number" ? valueRef.current : 0;
    onChange(Math.max(0, Math.round((v + dir * amount) * 100) / 100));
  };

  const stop = () => { if (timer.current) clearTimeout(timer.current); };
  const pressProps = (dir: 1 | -1) => ({
    onPointerDown: () => {
      fired.current = false;
      timer.current = setTimeout(() => { fired.current = true; step(dir, 5); }, 400);
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onClick: () => {
      if (fired.current) { fired.current = false; return; }
      step(dir, 1);
    },
  });

  const lg = size === "lg";
  const inputProps = {
    id,
    enterKeyHint,
    "aria-label": label,
    onFocus: (e: React.FocusEvent<HTMLInputElement>) => e.target.select(),
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") { e.preventDefault(); onEnter?.(); }
    },
    className: `min-w-0 bg-transparent text-center font-light text-ink outline-none leading-none ${
      lg ? "max-w-[5.5ch] text-[60px]" : "w-[3ch] text-[34px]"
    }`,
  };

  const btn = `${lg ? "h-11 w-11" : "h-10 w-10"} shrink-0 rounded-full border border-line text-ink/70 flex items-center justify-center select-none touch-manipulation active:bg-mist active:scale-95 transition`;

  return (
    <div className={`flex items-center justify-between ${lg ? "gap-4" : "gap-1"}`}>
      <button type="button" aria-label={`Less ${label}`} className={btn} {...pressProps(-1)}>
        <IconMinus size={lg ? 18 : 16} />
      </button>
      <label htmlFor={id} className={`flex min-w-0 ${lg ? "items-baseline gap-1.5" : "flex-col items-center"}`}>
        {decimal ? (
          <DecimalInput {...inputProps} autoWidth={lg} value={value} onValueChange={onChange} />
        ) : (
          <input
            {...inputProps}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={value}
            onChange={(e) => {
              const t = e.target.value.replace(/\D/g, "");
              onChange(t === "" ? "" : Number(t));
            }}
          />
        )}
        <span className={`font-medium uppercase tracking-[0.14em] text-ink/70 ${lg ? "text-sm" : "mt-1.5 text-[11px]"}`}>{unit}</span>
      </label>
      <button type="button" aria-label={`More ${label}`} className={btn} {...pressProps(1)}>
        <IconPlus size={lg ? 18 : 16} />
      </button>
    </div>
  );
};

// ─── SEGMENTED CONTROL ────────────────────────────────────────────────────────

export function Segmented<T extends string>({
  label, options, value, onChange, render, accent = false,
}: {
  label: string;
  accent?: boolean; // selected option in blush, like the first version's muscle-group buttons
  options: T[];
  value: T;
  onChange: (v: T) => void;
  render: (v: T) => React.ReactNode;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid gap-1 rounded-full bg-mist p-1"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button
          key={o}
          type="button"
          role="radio"
          aria-checked={value === o}
          onClick={() => { haptic(15); onChange(o); }}
          className={`min-h-[40px] rounded-full px-2 text-[15px] transition flex items-center justify-center gap-1.5 ${
            value !== o ? "text-ink/70" : accent ? "bg-blush text-white" : "bg-white text-ink shadow-[0_0_0_1px_#E8E6EC]"
          }`}
        >
          {render(o)}
        </button>
      ))}
    </div>
  );
}

// ─── BOTTOM SHEET ─────────────────────────────────────────────────────────────

export const Sheet = ({
  title, onClose, children,
}: { title: string; onClose: () => void; children: React.ReactNode }) => (
  <div className="fixed inset-0 z-40 flex flex-col justify-end" role="dialog" aria-modal="true" aria-label={title}>
    <div className="absolute inset-0 bg-ink/20 animate-fade-in" onClick={onClose} />
    <div className="relative h-[92vh] w-full overflow-y-auto rounded-t-[28px] bg-white animate-slide-up pb-[calc(2rem+env(safe-area-inset-bottom))]">
      <div className="sticky top-0 z-10 bg-white/95 backdrop-blur px-5 pt-3 pb-3">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line" />
        <div className="mx-auto flex max-w-md items-center justify-between">
          <h2 className="text-[26px] font-light text-ink">{title}</h2>
          <button onClick={onClose} className="min-h-[40px] rounded-full border border-line px-4 text-[15px] text-ink">
            Done
          </button>
        </div>
      </div>
      <div className="mx-auto max-w-md px-5">{children}</div>
    </div>
  </div>
);

// ─── TOAST ────────────────────────────────────────────────────────────────────

export type ToastState = { message: string; actionLabel?: string; onAction?: () => void } | null;

export const Toast = ({ toast, onClose, raised }: { toast: ToastState; onClose: () => void; raised: boolean }) => {
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(onClose, 6000);
    return () => clearTimeout(t);
  }, [toast, onClose]);
  if (!toast) return null;
  return (
    <div
      className={`fixed inset-x-0 z-50 flex justify-center px-4 pointer-events-none ${
        raised ? "bottom-[calc(5.5rem+env(safe-area-inset-bottom))]" : "bottom-[calc(1.25rem+env(safe-area-inset-bottom))]"
      }`}
      role="status"
    >
      <div className="pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-2xl bg-ink px-4 py-3 text-white animate-slide-up">
        <p className="flex-1 text-[15px]">{toast.message}</p>
        {toast.actionLabel && (
          <button
            onClick={() => { toast.onAction?.(); onClose(); }}
            className="min-h-[40px] rounded-xl px-3 text-[15px] font-medium text-blush-soft"
          >
            {toast.actionLabel}
          </button>
        )}
      </div>
    </div>
  );
};
