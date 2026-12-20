import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Receipt } from "lucide-react";

import { Aviso, Etiqueta, classeBotaoSecundario } from "@/components/financeiro/ui";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { adminListarApuracoes } from "@/lib/api/comissoes.functions";
import { formatarBps } from "@/lib/financeiro-calculo";
import {
  formatarDataIso,
  formatarIntervaloDatas,
  type IntervaloDatasFinanceiro,
} from "@/lib/financeiro-periodo";
import type { IndicadoresProfissional } from "@/lib/financeiro-profissional";
import type { SaldoRepasse } from "@/lib/financeiro-visao-geral";
import { formatarDataHora, formatarMoedaCentavos } from "@/lib/formatacao";

type Apuracoes = Awaited<ReturnType<typeof adminListarApuracoes>>;

const moeda = formatarMoedaCentavos;
const POR_PAGINA = 30;

const SITUACAO: Record<string, { rotulo: string; tom: "neutro" | "ouro" | "verde" | "vermelho" }> =
  {
    PENDENTE: { rotulo: "A pagar", tom: "ouro" },
    PAGO: { rotulo: "Paga", tom: "verde" },
    ESTORNADO: { rotulo: "Estornada", tom: "vermelho" },
  };

/** Detalhe sob demanda: indicadores do profissional e os lançamentos que os compõem. */
export function DetalheProfissional({
  aberto,
  onFechar,
  indicadores,
  saldo,
  dataCorte,
  periodo,
  onAbrirLancamentos,
}: {
  aberto: boolean;
  onFechar: () => void;
  indicadores: IndicadoresProfissional | null;
  saldo: SaldoRepasse | null;
  dataCorte: string;
  periodo: IntervaloDatasFinanceiro;
  onAbrirLancamentos: (profissionalId: string) => void;
}) {
  const listar = useServerFn(adminListarApuracoes);
  const [dados, setDados] = useState<Apuracoes | null>(null);
  const [erro, setErro] = useState("");
  const [visiveis, setVisiveis] = useState(POR_PAGINA);
  const requisicao = useRef(0);
  const profissionalId = indicadores?.profissional.id ?? null;

  useEffect(() => {
    if (!profissionalId) return;
    const id = ++requisicao.current;
    setDados(null);
    setErro("");
    setVisiveis(POR_PAGINA);

    listar({ data: { ...periodo, profissionalId, somentePendencias: false } })
      .then((r) => {
        if (id === requisicao.current) setDados(r);
      })
      .catch((error: unknown) => {
        console.error(error);
        if (id === requisicao.current) setErro("Não foi possível carregar os lançamentos.");
      });
  }, [listar, periodo, profissionalId]);

  const p = indicadores;

  return (
    <Sheet open={aberto} onOpenChange={(v) => !v && onFechar()}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 overflow-hidden border-border bg-background p-0 sm:max-w-xl"
      >
        {p && (
          <>
            <SheetHeader className="border-b border-border px-5 py-4 text-left">
              <SheetTitle className="font-display text-xl [overflow-wrap:anywhere]">
                {p.profissional.nome}
                {!p.profissional.ativo && (
                  <span className="ml-2 text-xs font-normal text-muted-foreground">inativo</span>
                )}
              </SheetTitle>
              <SheetDescription>{formatarIntervaloDatas(periodo)}</SheetDescription>
            </SheetHeader>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <Item rotulo="Atendimentos concluídos" valor={String(p.atendimentos.realizados)} />
                <Item rotulo="Receita gerada" valor={moeda(p.receita.liquidoCentavos)} />
                <Item rotulo="Serviços (com extras)" valor={moeda(p.receita.servicosCentavos)} />
                <Item rotulo="dos quais extras" valor={moeda(p.receita.extrasCentavos)} />
                <Item rotulo="Produtos" valor={moeda(p.receita.produtosCentavos)} />
                <Item rotulo="Ticket médio" valor={moeda(p.ticketMedioCentavos)} />
              </dl>

              <h3 className="mt-6 text-xs uppercase tracking-widest text-muted-foreground">
                Comissões do período
              </h3>
              <dl className="mt-2 grid grid-cols-2 gap-3 text-sm">
                <Item rotulo="Geradas" valor={moeda(p.comissoes.geradasCentavos)} forte />
                <Item rotulo="Pagas" valor={moeda(p.comissoes.pagasCentavos)} />
                <Item rotulo="Pendentes" valor={moeda(p.comissoes.pendentesCentavos)} />
                <Item
                  rotulo="Pagamentos recebidos no período"
                  valor={moeda(p.comissoes.repassesPagosNoPeriodoCentavos)}
                />
              </dl>

              <h3 className="mt-6 text-xs uppercase tracking-widest text-muted-foreground">
                Acumulado até {formatarDataIso(dataCorte)}
              </h3>
              <dl className="mt-2 grid grid-cols-2 gap-3 text-sm">
                <Item rotulo="A compensar" valor={moeda(saldo?.aCompensarCentavos ?? 0)} />
                <Item rotulo="Saldo a pagar" valor={moeda(saldo?.liquidoCentavos ?? 0)} forte />
              </dl>

              {p.pendencias.valorSemDefinicaoCentavos > 0 && (
                <div className="mt-4">
                  <Aviso tipo="atencao">
                    {moeda(p.pendencias.valorSemDefinicaoCentavos)} em{" "}
                    {p.pendencias.apuracoesPendentes} transação(ões) sem regra de comissão.
                  </Aviso>
                </div>
              )}

              <h3 className="mt-6 flex items-center gap-2 text-xs uppercase tracking-widest text-muted-foreground">
                <Receipt className="h-3.5 w-3.5 text-gold" />
                Lançamentos
                {dados && (
                  <span className="normal-case tracking-normal">({dados.resumo.quantidade})</span>
                )}
              </h3>

              {erro ? (
                <div className="mt-3">
                  <Aviso tipo="erro">{erro}</Aviso>
                </div>
              ) : !dados ? (
                <div className="mt-3 space-y-2">
                  {Array.from({ length: 4 }, (_, i) => (
                    <Skeleton key={i} className="h-14 w-full rounded-xl" />
                  ))}
                </div>
              ) : dados.apuracoes.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">
                  Nenhum lançamento apurado no período.
                </p>
              ) : (
                <>
                  <ul className="mt-3 divide-y divide-border rounded-xl border border-border">
                    {dados.apuracoes.slice(0, visiveis).map((a) => {
                      const comissao = a.lancamentos.find(
                        (l) => l.papel === "COMISSAO_PROFISSIONAL",
                      );
                      const situacao = comissao ? SITUACAO[comissao.status] : null;
                      return (
                        <li key={a.id} className="px-3 py-3 text-sm">
                          <div className="flex items-start justify-between gap-3">
                            <span className="min-w-0">
                              <span className="block font-medium [overflow-wrap:anywhere]">
                                {a.descricaoItem}
                              </span>
                              <span className="block text-xs text-muted-foreground">
                                {formatarDataHora(a.dataCompetencia)}
                                {a.cliente ? ` · ${a.cliente.nome}` : ""}
                              </span>
                            </span>
                            <span className="shrink-0 text-right tabular-nums">
                              {moeda(a.valorEfetivoCentavos)}
                              {comissao && (
                                <span className="block text-xs text-muted-foreground">
                                  comissão {moeda(comissao.valorCentavos)}
                                  {a.percentualComissaoBps !== null
                                    ? ` (${formatarBps(a.percentualComissaoBps)})`
                                    : ""}
                                </span>
                              )}
                            </span>
                          </div>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {a.status === "PENDENTE_CONFIGURACAO" && (
                              <Etiqueta tom="ouro">Sem regra</Etiqueta>
                            )}
                            {a.status === "ESTORNADA" && (
                              <Etiqueta tom="vermelho">Estornada</Etiqueta>
                            )}
                            {situacao && a.status !== "ESTORNADA" && (
                              <Etiqueta tom={situacao.tom}>{situacao.rotulo}</Etiqueta>
                            )}
                            {a.tipoItem === "PRODUTO" && <Etiqueta>Produto</Etiqueta>}
                            {a.versao > 1 && <Etiqueta>Ajustada (versão {a.versao})</Etiqueta>}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  {visiveis < dados.apuracoes.length && (
                    <button
                      type="button"
                      onClick={() => setVisiveis((v) => v + POR_PAGINA)}
                      className={`${classeBotaoSecundario} mt-3 w-full`}
                    >
                      Mostrar mais ({dados.apuracoes.length - visiveis} restantes)
                    </button>
                  )}
                  {dados.limiteAtingido && visiveis >= dados.apuracoes.length && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Exibindo os {dados.apuracoes.length} mais recentes de{" "}
                      {dados.resumo.quantidade}. Os totais acima consideram todos.
                    </p>
                  )}
                </>
              )}
            </div>

            <div className="border-t border-border px-5 py-4">
              <button
                type="button"
                onClick={() => onAbrirLancamentos(p.profissional.id)}
                className={`${classeBotaoSecundario} w-full`}
              >
                Abrir em Lançamentos e pagamentos
              </button>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Item({
  rotulo,
  valor,
  forte = false,
}: {
  rotulo: string;
  valor: string;
  forte?: boolean;
}) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-surface px-3 py-2">
      <dt className="text-xs text-muted-foreground">{rotulo}</dt>
      <dd
        className={`mt-0.5 tabular-nums [overflow-wrap:anywhere] ${forte ? "font-display text-lg text-gold" : ""}`}
      >
        {valor}
      </dd>
    </div>
  );
}
