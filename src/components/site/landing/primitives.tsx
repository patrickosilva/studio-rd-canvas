import type { AnchorHTMLAttributes, ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Peças tipográficas e de ação compartilhadas pelas seções da landing.
 * Centralizam o vocabulário visual (eyebrow com fio, botões retos com seta)
 * para que todas as seções falem a mesma língua.
 */

type EyebrowProps = {
  children: ReactNode;
  className?: string;
  /** Centraliza e coloca fios dos dois lados. */
  centered?: boolean;
};

export function Eyebrow({ children, className, centered = false }: EyebrowProps) {
  return (
    <p
      className={cn(
        "flex items-center gap-4 text-[11px] font-medium uppercase tracking-[0.32em] text-gold",
        centered && "justify-center",
        className,
      )}
    >
      <span aria-hidden="true" className="h-px w-10 bg-gold/60" />
      <span>{children}</span>
      {centered && <span aria-hidden="true" className="h-px w-10 bg-gold/60" />}
    </p>
  );
}

type CtaVariant = "solid" | "outline";

const ctaBase =
  "group inline-flex h-12 items-center justify-center gap-3 rounded-sm px-7 text-[12px] font-medium uppercase tracking-[0.2em] transition-[background-color,border-color,color] duration-300";

const ctaVariants: Record<CtaVariant, string> = {
  solid: "bg-gold text-gold-foreground hover:bg-accent-foreground",
  outline: "border border-foreground/25 text-foreground hover:border-gold hover:text-gold",
};

type CtaLinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  variant?: CtaVariant;
  /** Oculta a seta (para rótulos muito longos em telas estreitas). */
  semSeta?: boolean;
};

export function CtaLink({
  variant = "solid",
  semSeta = false,
  className,
  children,
  ...props
}: CtaLinkProps) {
  return (
    <a className={cn(ctaBase, ctaVariants[variant], className)} {...props}>
      {children}
      {!semSeta && (
        <ArrowUpRight
          className="h-4 w-4 transition-transform duration-300 motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:translate-x-0.5"
          aria-hidden="true"
        />
      )}
    </a>
  );
}
