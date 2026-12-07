import { Building2, LayoutGrid, UserRound } from "lucide-react";

import {
  type AgendaProfissional,
  VISAO_GERAL,
  descreverAgenda,
} from "@/lib/agenda-selecao";

/**
 * Seletor de agendas individuais (administrador).
 *
 * Cada profissional ativo vira uma opção, carregada do cadastro: novos
 * profissionais aparecem sem mudança de código. A "Visão geral" (todos os
 * profissionais juntos) é uma opção secundária, separada e com estilo
 * discreto; a experiência principal é a agenda individual.
 *
 * Nomes nunca são truncados: quebram linha dentro do próprio card
 * (`overflow-wrap:anywhere`), que tem largura limitada. No celular a lista
 * rola na horizontal; a partir de `sm` os cards se distribuem em linhas.
 */

export function SeletorAgendaProfissional({
  agendas,
  selecionada,
  onSelecionar,
  permitirVisaoGeral = true,
  carregando = false,
}: {
  agendas: AgendaProfissional[];
  selecionada: string | null;
  onSelecionar: (valor: string) => void;
  permitirVisaoGeral?: boolean;
  carregando?: boolean;
}) {
  return (
    <section
      aria-label="Agendas dos profissionais"
      className="rounded-3xl border border-border bg-surface p-3 sm:p-4"
    >
      <div className="mb-3 flex items-center justify-between gap-2 px-1">
        <p className="text-xs uppercase tracking-widest text-muted-foreground">
          Agenda de
        </p>

        {!carregando && (
          <span className="text-xs text-muted-foreground">
            {agendas.length} agenda{agendas.length === 1 ? "" : "s"}
          </span>
        )}
      </div>

      {carregando ? (
        <div className="flex gap-2 overflow-hidden" aria-hidden="true">
          {[0, 1, 2].map((indice) => (
            <div
              key={indice}
              className="h-16 w-44 shrink-0 animate-pulse rounded-2xl border border-border bg-background/40"
            />
          ))}
        </div>
      ) : (
        <div className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
          {agendas.map((agenda) => {
            const ativo = agenda.id === selecionada;
            const Icone = agenda.agendaInterna ? Building2 : UserRound;

            return (
              <button
                key={agenda.id}
                type="button"
                onClick={() => onSelecionar(agenda.id)}
                aria-pressed={ativo}
                title={agenda.nome}
                className={`flex w-48 min-w-0 shrink-0 snap-start items-center gap-3 rounded-2xl border px-3 py-2.5 text-left transition sm:w-auto sm:min-w-[12rem] sm:max-w-[20rem] sm:flex-1 ${
                  ativo
                    ? "border-gold bg-gold-soft"
                    : "border-border bg-background/40 hover:border-gold/50 hover:bg-surface-elevated"
                }`}
              >
                <span
                  className={`grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-full border-2 ${
                    ativo ? "border-gold" : "border-border"
                  }`}
                >
                  {agenda.fotoUrl ? (
                    <img
                      src={agenda.fotoUrl}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Icone
                      className={`h-4 w-4 ${
                        ativo ? "text-gold" : "text-muted-foreground"
                      }`}
                    />
                  )}
                </span>

                <span className="min-w-0 flex-1">
                  <span
                    className={`block text-sm font-medium leading-snug [overflow-wrap:anywhere] ${
                      ativo ? "text-gold" : "text-foreground"
                    }`}
                  >
                    {agenda.nome}
                  </span>

                  <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                    {descreverAgenda(agenda)}
                  </span>
                </span>
              </button>
            );
          })}

          {permitirVisaoGeral && (
            <button
              type="button"
              onClick={() => onSelecionar(VISAO_GERAL)}
              aria-pressed={selecionada === VISAO_GERAL}
              className={`flex w-40 shrink-0 snap-start items-center gap-3 rounded-2xl border border-dashed px-3 py-2.5 text-left transition sm:w-auto sm:flex-none ${
                selecionada === VISAO_GERAL
                  ? "border-gold bg-gold-soft text-gold"
                  : "border-border text-muted-foreground hover:border-gold/50 hover:text-foreground"
              }`}
            >
              <LayoutGrid className="h-4 w-4 shrink-0" />

              <span className="min-w-0">
                <span className="block text-sm font-medium leading-snug">
                  Visão geral
                </span>
                <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                  Todos juntos
                </span>
              </span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}
