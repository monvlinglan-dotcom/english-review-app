import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Turtle, Volume2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { setRate, speak, useSpeech } from "@/lib/speech";

const VARIANTS = {
  green: "bg-duo-green hover:bg-[#61E002] text-white border-duo-green-dark",
  blue: "bg-duo-blue hover:bg-[#20BEFF] text-white border-duo-blue-dark",
  orange: "bg-duo-orange hover:bg-[#FFA51E] text-white border-duo-orange-dark",
  red: "bg-duo-red hover:bg-[#FF6262] text-white border-duo-red-dark",
  white: "bg-white hover:bg-[#F7F7F7] text-duo-ink border-2 border-duo-line border-b-[#D1D5DB]",
  ghost: "bg-transparent hover:bg-black/5 text-duo-muted border-transparent",
} as const;

const SIZES = {
  sm: "h-10 px-4 text-sm rounded-xl",
  md: "h-12 px-5 text-base rounded-2xl",
  lg: "h-14 px-6 text-lg rounded-2xl",
  icon: "h-11 w-11 rounded-xl",
} as const;

export interface DuoButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
}

/** Duolingo-style 3D press button: thick bottom border that collapses on press. */
export function DuoButton({ variant = "green", size = "md", className, disabled, ...rest }: DuoButtonProps) {
  return (
    <button
      {...rest}
      disabled={disabled}
      className={cn(
        "inline-flex select-none items-center justify-center gap-2 border-b-4 font-heading font-extrabold uppercase tracking-wide",
        "transition-[transform,background-color,border-width,margin] duration-100",
        "active:translate-y-[4px] active:border-b-0 active:mb-[4px]",
        "focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-duo-blue/30",
        VARIANTS[variant],
        SIZES[size],
        disabled &&
          "pointer-events-none border-[#D1D5DB] bg-[#E5E5E5] text-[#AFAFAF] hover:bg-[#E5E5E5]",
        className,
      )}
    />
  );
}

export function ProgressRing({
  value,
  size = 168,
  stroke = 16,
  color = "#58CC02",
  children,
}: {
  value: number;
  size?: number;
  stroke?: number;
  color?: string;
  children?: ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, value));
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="#EDEAE4" strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
          style={{ transition: "stroke-dashoffset 0.9s cubic-bezier(0.34, 1.56, 0.64, 1)" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">{children}</div>
    </div>
  );
}

/** Tap-to-speak button. Calls speak() synchronously inside the click (required by iOS Safari). */
export function SpeakButton({
  text,
  id,
  slow,
  size = "md",
  className,
  testId,
}: {
  text: string;
  id?: string;
  slow?: boolean;
  size?: "sm" | "md" | "lg";
  className?: string;
  testId?: string;
}) {
  const { speakingId } = useSpeech();
  const key = (id ?? text) + (slow ? "-slow" : "");
  const active = speakingId === key;
  const dims = size === "lg" ? "h-16 w-16 rounded-2xl" : size === "sm" ? "h-9 w-9 rounded-xl" : "h-11 w-11 rounded-xl";
  return (
    <button
      type="button"
      data-testid={testId ?? "speak-button"}
      aria-label={slow ? "慢速朗读" : "朗读"}
      onClick={(e) => {
        e.stopPropagation();
        speak(text, { id: key, rate: slow ? 0.75 : undefined });
      }}
      className={cn(
        "inline-flex shrink-0 items-center justify-center border-b-4 text-white transition-[transform,border-width,margin] duration-100 active:translate-y-[4px] active:border-b-0 active:mb-[4px]",
        slow ? "bg-duo-blue border-duo-blue-dark" : "bg-duo-blue border-duo-blue-dark",
        active && "ring-4 ring-duo-blue/25",
        dims,
        className,
      )}
    >
      {slow ? (
        <Turtle className={size === "lg" ? "h-7 w-7" : "h-5 w-5"} strokeWidth={2.5} />
      ) : (
        <Volume2 className={size === "lg" ? "h-8 w-8" : "h-5 w-5"} strokeWidth={2.5} />
      )}
    </button>
  );
}

export function SpeedToggle({ className }: { className?: string }) {
  const { rate } = useSpeech();
  const opts = [
    { r: 1, label: "正常 1.0x", icon: <Volume2 className="h-4 w-4" /> },
    { r: 0.75, label: "慢速 0.75x", icon: <Turtle className="h-4 w-4" /> },
  ];
  return (
    <div className={cn("inline-flex rounded-2xl border-2 border-duo-line bg-white p-1", className)} data-testid="speed-toggle">
      {opts.map((o) => (
        <button
          key={o.r}
          type="button"
          data-testid={`speed-${o.r === 1 ? "normal" : "slow"}`}
          onClick={() => setRate(o.r)}
          className={cn(
            "flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-bold transition-colors",
            rate === o.r ? "bg-duo-blue-soft text-[#0369A1]" : "text-duo-muted hover:text-duo-ink",
          )}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function LevelDots({ level }: { level: number }) {
  return (
    <div className="flex items-center gap-1" aria-label={`掌握度 ${level}/5`} data-testid="level-dots">
      {[0, 1, 2, 3, 4].map((i) => (
        <span
          key={i}
          className={cn(
            "h-2 w-4 rounded-full",
            i < level ? (level >= 3 ? "bg-duo-green" : "bg-duo-gold") : "bg-[#E5E7EB]",
          )}
        />
      ))}
    </div>
  );
}

export function masteryLabel(level: number, reviewCount: number): { label: string; cls: string } {
  if (reviewCount === 0) return { label: "新词", cls: "bg-duo-blue-soft text-[#0369A1]" };
  if (level >= 3) return { label: "已掌握", cls: "bg-duo-green-soft text-[#1A5900]" };
  return { label: "学习中", cls: "bg-[#FFF4D6] text-[#9A6700]" };
}

export function Flame({ className, lit = true }: { className?: string; lit?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path
        d="M12 2c.6 3.2 3.6 4.9 4.9 7.6 1.6 3.3.5 7.8-3.2 9.6-3.6 1.8-8.1-.2-9.1-4.1-.7-2.7.4-5 2.2-6.7.2 1.6.9 2.7 2 3.3-.6-3.5.9-6.9 3.2-9.7z"
        fill={lit ? "#FF9600" : "#D1D5DB"}
      />
      <path
        d="M12.3 11.2c.3 1.6 1.7 2.4 2.2 3.8.6 1.8-.4 3.7-2.3 4.1-1.9.4-3.6-1-3.6-2.8 0-1.3.8-2.2 1.6-2.9.1.7.5 1.2 1 1.5-.2-1.4.3-2.6 1.1-3.7z"
        fill={lit ? "#FFC800" : "#E5E7EB"}
      />
    </svg>
  );
}
