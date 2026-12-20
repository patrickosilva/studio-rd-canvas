import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ChevronRight, Users } from "lucide-react";

import { EstadoVazio, Painel, classeCampo } from "@/components/financeiro/ui";
import { formatarDataIso } from "@/lib/financeiro-periodo";
import { profissionaisVisiveis } from "@/lib/financeiro-visao-geral";
import { formatarMoedaCentavos } from "@/lib/formatacao";

import type { VisaoGeral } from "./VisaoGeralComissoes";

const moeda = formatarMoedaCentavos;

type Chave = "nome" | "atendimentos" | "receita" | "comissao" | "paga" | "pendente" | "saldo";

type Linha = {
  id: string;
  nome: string;
  ativo: boolean;
  atendimentos: number;
  receita: number;
  comissao: number;
  paga: number;
  pendente: number;
  aCompensar: number;
  saldo: number;
  semDefinicao: number;
};

const ROTULOS: Record<Chave, string> = {
  nome: "Nome",
  atendimentos: "Atendimentos",
  receita: "Receita gerada",
  comissao: "Comissão",
  paga: "Paga",
  pendente: "Pendente",
  saldo: "Saldo a pagar",
};

/**
 * Resumo por profissional: comissões do período (competência) e o saldo
 * acumulado até a data de corte, em colunas separadas e identificadas.
 */
export function TabelaResumoProfissionais({
  dados,
  onAbrirDetalhe,
  onSelecionarProfissional,
}: {
  dados: VisaoGeral;
  onAbrirDetalhe: (id: string) => void;
  onSelecionarProfissional: (id: string) => void;
}) {
  const [ordem, setOrdem] = useState<{ chave: Chave; desc: boolean }>({
    chave: "receita",
    desc: true,
  });
  const dataCorte = formatarDataIso(dados.saldos.dataCorte);
  const saldoPorProfissional = useMemo(
    () =>
      new Map(
        dados.saldos.itens
          .filter((s) => s.profissionalId)
          .map((s) => [s.profissionalId as string, s]),
      ),
    [dados.saldos.itens],
  );

  const linhas = useMemo(() => {
    const base: Linha[] = profissionaisVisiveis(dados.indicadores.profissionais).map((p) => {
      const saldo = saldoPorProfissional.get(p.profissional.id);
      return {
        id: p.profissional.id,
        nome: p.profissional.nome,
        ativo: p.profissional.ativo,
        atendimentos: p.atendimentos.realizados,
        receita: p.receita.liquidoCentavos,
        comissao: p.comissoes.geradasCentavos,
        paga: p.comissoes.pagasCentavos,
        pendente: p.comissoes.pendentesCentavos,
        aCompensar: saldo?.aCompensarCentavos ?? 0,
        saldo: saldo?.liquidoCentavos ?? 0,
        semDefinicao: p.pendencias.valorSemDefinicaoCentavos,
      };
    });

    // Inativos sem movimento no período, mas com saldo a pagar, também aparecem.
    for (const s of saldoPorProfissional.values()) {
      if (dados.profissional && s.profissionalId !== dados.profissional.id) continue;
      if (base.some((l) => l.id === s.profissionalId)) continue;
      if (s.liquidoCentavos === 0 && s.aCompensarCentavos === 0) continue;
      const p = dados.indicadores.profissionais.find((x) => x.profissional.id === s.profissionalId);
      base.push({
        id: s.profissionalId as string,
        nome: s.nome,
        ativo: p?.profissional.ativo ?? false,
        atendimentos: 0,
        receita: 0,
        comissao: 0,
        paga: 0,
        pendente: 0,
        aCompensar: s.aCompensarCentavos,
        saldo: s.liquidoCentavos,
        semDefinicao: 0,
      });
    }

    const fator = ordem.desc ? -1 : 1;
    return base.sort((a, b) => {
      if (ordem.chave === "nome") return fator * a.nome.localeCompare(b.nome, "pt-BR");
      return fator * (a[ordem.chave] - b[ordem.chave]) || a.nome.localeCompare(b.nome, "pt-BR");
    });
  }, [dados, ordem, saldoPorProfissional]);

  const c = dados.indicadores.consolidado;
  const naoAtribuido = dados.indicadores.naoAtribuido;
  const individual = Boolean(dados.profissional);
  const totalACompensar = linhas.reduce((s, l) => s + l.aCompensar, 0);
  const totalSaldo = linhas.reduce((s, l) => s + Math.max(0, l.saldo), 0);

  function ordenar(chave: Chave) {
    setOrdem((o) =>
      o.chave === chave ? { chave, desc: !o.desc } : { chave, desc: chave !== "nome" },
    );
  }

  return (
    <Painel
      titulo={individual ? "Resumo do profissional" : "Resumo por profissional"}
      icone={Users}
      semPadding
      descricao={
        <>
          Comissões dos atendimentos e vendas do período. “A compensar” e “Saldo a pagar” são
          acumulados até {dataCorte}. Toque em um nome para ver os lançamentos.
        </>
      }
    >
      {linhas.length === 0 ? (
        <EstadoVazio icone={Users} titulo="Nenhum profissional com movimento no período" />
      ) : (
        <>
          {/* Computador: tabela */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[880px] text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th colSpan={3} />
                  <th
                    colSpan={3}
                    className="border-b border-border px-3 pt-3 pb-1 text-center font-normal uppercase tracking-widest"
                  >
                    Comissões do período
                  </th>
                  <th
                    colSpan={2}
                    className="border-b border-border px-3 pt-3 pb-1 text-center font-normal uppercase tracking-widest"
                  >
                    Acumulado até {dataCorte}
                  </th>
                  <th />
                </tr>
                <tr className="border-b border-border">
                  <CabecalhoOrdenavel
                    chave="nome"
                    ordem={ordem}
                    onOrdenar={ordenar}
                    alinhar="left"
                  />
                  <CabecalhoOrdenavel chave="atendimentos" ordem={ordem} onOrdenar={ordenar} />
                  <CabecalhoOrdenavel chave="receita" ordem={ordem} onOrdenar={ordenar} />
                  <CabecalhoOrdenavel chave="comissao" ordem={ordem} onOrdenar={ordenar} />
                  <CabecalhoOrdenavel chave="paga" ordem={ordem} onOrdenar={ordenar} />
                  <CabecalhoOrdenavel chave="pendente" ordem={ordem} onOrdenar={ordenar} />
                  <th className="px-3 py-2 text-right font-normal">A compensar</th>
                  <CabecalhoOrdenavel chave="saldo" ordem={ordem} onOrdenar={ordenar} />
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {linhas.map((l) => (
                  <tr
                    key={l.id}
                    className="cursor-pointer transition hover:bg-surface-elevated"
                    onClick={() => onAbrirDetalhe(l.id)}
                  >
                    <td className="max-w-[220px] px-4 py-3">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAbrirDetalhe(l.id);
                        }}
                        className="text-left font-medium text-gold underline-offset-2 hover:underline [overflow-wrap:anywhere]"
                      >
                        {l.nome}
                      </button>
                      {!l.ativo && (
                        <span className="ml-2 text-xs text-muted-foreground">inativo</span>
                      )}
                      {l.semDefinicao > 0 && (
                        <span className="block text-xs text-gold">
                          {moeda(l.semDefinicao)} sem definição
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{l.atendimentos}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{moeda(l.receita)}</td>
                    <td className="px-3 py-3 text-right font-medium tabular-nums">
                      {moeda(l.comissao)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-emerald-500">
                      {moeda(l.paga)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-gold">
                      {moeda(l.pendente)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-muted-foreground">
                      {l.aCompensar > 0 ? `− ${moeda(l.aCompensar)}` : "—"}
                    </td>
                    <td className="px-3 py-3 text-right font-medium tabular-nums">
                      {moeda(l.saldo)}
                    </td>
                    <td className="px-2 py-3 text-muted-foreground">
                      <ChevronRight className="h-4 w-4" aria-hidden />
                    </td>
                  </tr>
                ))}
                {!individual && naoAtribuido && naoAtribuido.assinaturasCentavos > 0 && (
                  <tr className="text-muted-foreground">
                    <td className="px-4 py-3">
                      Assinaturas
                      <span className="block text-xs">
                        sem profissional responsável ({naoAtribuido.quantidadeAssinaturas})
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right">—</td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {moeda(naoAtribuido.assinaturasCentavos)}
                    </td>
                    <td className="px-3 py-3 text-right" colSpan={5}>
                      Sem comissão
                    </td>
                    <td />
                  </tr>
                )}
              </tbody>
              {!individual && (
                <tfoot>
                  <tr className="border-t border-border bg-gold-soft/30 font-medium">
                    <td className="px-4 py-3">Total da barbearia</td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {c.atendimentosRealizados}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-gold">
                      {moeda(c.receitaTotalCentavos)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {moeda(c.comissoesGeradasCentavos)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {moeda(c.comissoesPagasCentavos)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {moeda(c.comissoesPendentesCentavos)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {totalACompensar > 0 ? `− ${moeda(totalACompensar)}` : "—"}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {moeda(totalSaldo)}
                      <span className="block text-[11px] font-normal text-muted-foreground">
                        só profissionais
                      </span>
                    </td>
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
            {!individual && !dados.indicadores.conciliacao.ok && (
              <p className="border-t border-border px-4 py-3 text-xs text-destructive sm:px-6">
                Atenção: a soma dos profissionais difere do total da barbearia (receita{" "}
                {moeda(dados.indicadores.conciliacao.diferencaReceitaCentavos)}, comissões{" "}
                {moeda(dados.indicadores.conciliacao.diferencaComissoesCentavos)}).
              </p>
            )}
          </div>

          {/* Celular: cartões */}
          <div className="md:hidden">
            <div className="flex items-center gap-2 border-b border-border px-4 py-3">
              <label htmlFor="ordem-resumo" className="shrink-0 text-xs text-muted-foreground">
                Ordenar por
              </label>
              <select
                id="ordem-resumo"
                value={ordem.chave}
                onChange={(e) => {
                  const chave = e.target.value as Chave;
                  setOrdem({ chave, desc: chave !== "nome" });
                }}
                className={`${classeCampo} h-9`}
              >
                {(Object.keys(ROTULOS) as Chave[]).map((k) => (
                  <option key={k} value={k}>
                    {ROTULOS[k]}
                  </option>
                ))}
              </select>
            </div>
            <ul className="divide-y divide-border">
              {linhas.map((l) => (
                <li key={l.id}>
                  <button
                    type="button"
                    onClick={() => onAbrirDetalhe(l.id)}
                    className="w-full px-4 py-4 text-left transition active:bg-surface-elevated"
                  >
                    <span className="flex items-start justify-between gap-3">
                      <span className="min-w-0">
                        <span className="font-medium text-gold [overflow-wrap:anywhere]">
                          {l.nome}
                        </span>
                        {!l.ativo && (
                          <span className="ml-2 text-xs text-muted-foreground">inativo</span>
                        )}
                        <span className="block text-xs text-muted-foreground">
                          {l.atendimentos} {l.atendimentos === 1 ? "atendimento" : "atendimentos"} ·
                          receita {moeda(l.receita)}
                        </span>
                      </span>
                      <ChevronRight
                        className="mt-1 h-4 w-4 shrink-0 text-muted-foreground"
                        aria-hidden
                      />
                    </span>
                    <span className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                      <Dado rotulo="Comissão" valor={moeda(l.comissao)} forte />
                      <Dado rotulo={`Saldo até ${dataCorte}`} valor={moeda(l.saldo)} forte />
                      <Dado rotulo="Paga" valor={moeda(l.paga)} classe="text-emerald-500" />
                      <Dado rotulo="Pendente" valor={moeda(l.pendente)} classe="text-gold" />
                      {l.aCompensar > 0 && (
                        <Dado rotulo="A compensar" valor={`− ${moeda(l.aCompensar)}`} />
                      )}
                      {l.semDefinicao > 0 && (
                        <Dado
                          rotulo="Sem definição"
                          valor={moeda(l.semDefinicao)}
                          classe="text-gold"
                        />
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {!individual && (
              <div className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-border bg-gold-soft/30 px-4 py-4 text-xs">
                <p className="col-span-2 text-sm font-medium">Total da barbearia</p>
                <Dado rotulo="Faturamento" valor={moeda(c.receitaTotalCentavos)} forte />
                <Dado rotulo="Atendimentos" valor={String(c.atendimentosRealizados)} forte />
                <Dado rotulo="Comissões" valor={moeda(c.comissoesGeradasCentavos)} />
                <Dado
                  rotulo={`Saldo dos profissionais até ${dataCorte}`}
                  valor={moeda(totalSaldo)}
                />
                {naoAtribuido && naoAtribuido.assinaturasCentavos > 0 && (
                  <p className="col-span-2 text-muted-foreground">
                    Inclui {moeda(naoAtribuido.assinaturasCentavos)} de assinaturas (sem
                    profissional responsável).
                  </p>
                )}
              </div>
            )}
          </div>

          {individual && (
            <div className="border-t border-border px-4 py-3 text-right sm:px-6">
              <button
                type="button"
                onClick={() => onSelecionarProfissional("")}
                className="text-xs text-gold underline-offset-2 hover:underline"
              >
                Comparar com todos os profissionais
              </button>
            </div>
          )}
        </>
      )}
    </Painel>
  );
}

function CabecalhoOrdenavel({
  chave,
  ordem,
  onOrdenar,
  alinhar = "right",
}: {
  chave: Chave;
  ordem: { chave: Chave; desc: boolean };
  onOrdenar: (chave: Chave) => void;
  alinhar?: "left" | "right";
}) {
  const ativo = ordem.chave === chave;
  const Icone = ordem.desc ? ArrowDown : ArrowUp;

  return (
    <th
      className={`px-3 py-2 font-normal ${alinhar === "left" ? "pl-4 text-left" : "text-right"}`}
      aria-sort={ativo ? (ordem.desc ? "descending" : "ascending") : "none"}
    >
      <button
        type="button"
        onClick={() => onOrdenar(chave)}
        className={`inline-flex items-center gap-1 hover:text-foreground ${ativo ? "text-gold" : ""}`}
      >
        {ROTULOS[chave]}
        {ativo && <Icone className="h-3 w-3" aria-hidden />}
      </button>
    </th>
  );
}

function Dado({
  rotulo,
  valor,
  forte = false,
  classe = "",
}: {
  rotulo: string;
  valor: string;
  forte?: boolean;
  classe?: string;
}) {
  return (
    <span className="min-w-0">
      <span className="block text-muted-foreground">{rotulo}</span>
      <span
        className={`tabular-nums ${forte ? "text-sm font-medium text-foreground" : ""} ${classe}`}
      >
        {valor}
      </span>
    </span>
  );
}
