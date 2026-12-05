import { cn } from "@/lib/utils";

type BrandMarkProps = {
  /** "md" para cabeçalho/rodapé; "lg" para painéis institucionais. */
  size?: "md" | "lg";
  /** Exibe "Studio RD / Barbearia" ao lado do monograma. */
  withWordmark?: boolean;
  className?: string;
};

/**
 * Marca do Studio RD: monograma "RD" em círculo dourado + "Studio RD / Barbearia".
 * Mesmo desenho já usado no site; aqui apenas centralizado para não divergir
 * entre cabeçalho, rodapé e seções.
 */
export function BrandMark({ size = "md", withWordmark = true, className }: BrandMarkProps) {
  const lg = size === "lg";

  return (
    <span className={cn("flex items-center", lg ? "gap-5" : "gap-3", className)}>
      <span
        className={cn(
          "font-display-landing grid shrink-0 place-items-center rounded-full border border-gold/50 tracking-wide text-gold",
          lg ? "h-20 w-20 text-2xl" : "h-9 w-9 text-[13px]",
        )}
      >
        RD
      </span>

      {withWordmark && (
        <span className="flex flex-col leading-none">
          <span
            className={cn(
              "font-display-landing tracking-[0.01em] text-foreground",
              lg ? "text-3xl" : "text-[15px]",
            )}
          >
            Studio RD
          </span>
          <span
            className={cn(
              "uppercase text-muted-foreground",
              lg ? "mt-2 text-xs tracking-[0.4em]" : "mt-1 text-[10px] tracking-[0.28em]",
            )}
          >
            Barbearia
          </span>
        </span>
      )}
    </span>
  );
}
