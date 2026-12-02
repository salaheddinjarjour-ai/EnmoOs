import Link from "next/link";
import type { ButtonHTMLAttributes, ComponentProps, ReactNode } from "react";
import { cx } from "./cx";

/*
 * Enmo Green is reserved for actions, success and live states (MASTER_PLAN §04), so only the
 * primary variant carries it. Hover only changes colour: no glow, no lift. A disabled primary
 * button turns neutral instead of fading its green: faded green under dark text is unreadable in
 * the dark appearance. While it works (aria-busy) it keeps its green, a little lighter.
 */

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

const BASE =
  "relative inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap rounded-xl font-medium transition duration-200 ease-enmo active:scale-[0.98] disabled:pointer-events-none aria-disabled:pointer-events-none";

/** Faded while it can't be used: every variant but the primary, which turns neutral instead. */
const FADED = "disabled:opacity-40 aria-disabled:opacity-40";

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "bg-enmo text-on-enmo hover:bg-enmo-hover aria-busy:opacity-80 [&:disabled:not([aria-busy])]:bg-paper/10 [&:disabled:not([aria-busy])]:text-paper/55 aria-disabled:bg-paper/10 aria-disabled:text-paper/55",
  secondary: `border border-line-strong bg-raised text-paper hover:border-paper/25 hover:bg-paper/[0.06] ${FADED}`,
  ghost: `text-steel hover:bg-raised hover:text-paper ${FADED}`,
  danger: `border border-red-400/25 bg-red-500/10 text-red-300 hover:border-red-400/40 hover:bg-red-500/20 ${FADED}`,
};

/** Under a finger (a coarse pointer) the small sizes grow to something a thumb can hit. */
const SIZES: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-xs pointer-coarse:h-10 pointer-coarse:px-3.5 pointer-coarse:text-[13px]",
  md: "h-10 px-4 text-sm pointer-coarse:h-11",
  lg: "h-12 px-6 text-[15px]",
};

export function buttonClasses(
  variant: ButtonVariant = "secondary",
  size: ButtonSize = "md",
  className?: string,
): string {
  return cx(BASE, VARIANTS[variant], SIZES[size], className);
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a spinner and blocks clicks while an action runs. */
  loading?: boolean;
  icon?: ReactNode;
}

export function Button({
  variant = "secondary",
  size = "md",
  loading = false,
  icon,
  type = "button",
  disabled,
  className,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClasses(variant, size, className)}
      {...props}
    >
      {loading ? <Spinner /> : icon}
      {children}
    </button>
  );
}

export type ButtonLinkProps = ComponentProps<typeof Link> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
};

export function ButtonLink({
  variant = "secondary",
  size = "md",
  className,
  ...props
}: ButtonLinkProps) {
  return <Link className={buttonClasses(variant, size, className)} {...props} />;
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cx(
        "inline-block size-3.5 animate-spin rounded-full border-[1.5px] border-current border-r-transparent",
        className,
      )}
    />
  );
}
