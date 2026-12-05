import { ArrowUpRight } from "lucide-react";

import { formatarDinheiro } from "./format";
import { CtaLink, Eyebrow } from "./primitives";
import { Reveal } from "./Reveal";

export type ServicoPublico = {
  id: string;
  nome: string;
  descricao?: string | null;
  duracaoMinutos: number;
  precoCentavos: number;
};

type ServicesSectionProps = {
  servicos: ServicoPublico[];
  carregando: boolean;
};

export function ServicesSection({ servicos, carregando }: ServicesSectionProps) {
  return (
    <section id="servicos" aria-labelledby="servicos-titulo">
      <div className="mx-auto max-w-7xl px-5 py-24 sm:px-6 lg:px-10 lg:py-32">
        <Reveal className="mx-auto max-w-2xl text-center">
          <Eyebrow centered>Serviços</Eyebrow>
          <h2
            id="servicos-titulo"
            className="font-display-landing mt-7 text-[2.4rem] leading-[1.05] font-normal tracking-[-0.015em] text-foreground sm:text-5xl lg:text-[3.6rem]"
          >
            Escolha seu <em className="text-gold italic">cuidado.</em>
          </h2>
          <p className="mx-auto mt-6 max-w-md text-[15px] leading-relaxed text-muted-foreground">
            Consulte valores e duração de cada serviço e siga direto para o agendamento.
          </p>
        </Reveal>

        <div className="mx-auto mt-14 max-w-4xl lg:mt-20" aria-busy={carregando}>
          {carregando && (
            <div role="status">
              <span className="sr-only">Carregando serviços...</span>
              <ul aria-hidden="true" className="border-t border-border">
                {[0, 1, 2].map((item) => (
                  <li key={item} className="flex items-center gap-6 border-b border-border py-8">
                    <span className="h-3 w-6 animate-pulse rounded-sm bg-surface-elevated" />
                    <span className="h-5 w-48 animate-pulse rounded-sm bg-surface-elevated" />
                    <span className="ml-auto h-4 w-16 animate-pulse rounded-sm bg-surface-elevated" />
                  </li>
                ))}
              </ul>
            </div>
          )}

          {!carregando && servicos.length === 0 && (
            <p className="border-y border-border py-10 text-center text-sm text-muted-foreground">
              Nenhum serviço disponível no momento.
            </p>
          )}

          {servicos.length > 0 && (
            <Reveal>
              <ul className="border-t border-border">
                {servicos.map((servico, index) => (
                  <li key={servico.id} className="border-b border-border">
                    <a
                      href="/agendar"
                      aria-label={`Agendar ${servico.nome}, ${formatarDinheiro(servico.precoCentavos)}, ${servico.duracaoMinutos} minutos`}
                      className="group grid grid-cols-[2rem_1fr_auto] items-baseline gap-x-4 gap-y-2 px-1 py-7 transition-colors duration-300 hover:bg-surface/60 sm:grid-cols-[3rem_1fr_auto_auto] sm:gap-x-8 sm:px-4 lg:py-8"
                    >
                      <span className="font-display-landing text-sm text-gold/70">
                        {String(index + 1).padStart(2, "0")}
                      </span>

                      <span className="min-w-0">
                        <span className="font-display-landing block text-[1.4rem] leading-tight text-foreground transition-colors duration-300 group-hover:text-gold sm:text-[1.75rem]">
                          {servico.nome}
                        </span>
                        <span className="mt-2 block text-sm text-muted-foreground">
                          {servico.descricao || "Serviço profissional Studio RD."}
                          <span className="sm:hidden"> · {servico.duracaoMinutos} min</span>
                        </span>
                      </span>

                      <span className="hidden text-[11px] uppercase tracking-[0.24em] whitespace-nowrap text-muted-foreground sm:block">
                        {servico.duracaoMinutos} min
                      </span>

                      <span className="flex items-center gap-3 justify-self-end whitespace-nowrap">
                        <span className="text-lg font-medium tabular-nums text-gold">
                          {formatarDinheiro(servico.precoCentavos)}
                        </span>
                        <ArrowUpRight
                          className="h-4 w-4 text-foreground/50 transition-[color,transform] duration-300 group-hover:text-gold motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:translate-x-0.5"
                          aria-hidden="true"
                        />
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </Reveal>
          )}

          <div className="mt-12 flex justify-center">
            <CtaLink href="/agendar">Ver horários disponíveis</CtaLink>
          </div>
        </div>
      </div>
    </section>
  );
}
