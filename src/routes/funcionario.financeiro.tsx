import { useEffect, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  CheckCircle2,
  Clock,
  HandCoins,
  History,
  Receipt,
  Scissors,
  ShoppingBag,
  Wallet,
} from "lucide-react";

import { PageHeader } from "@/components/dashboard/Sidebar";
import {
  FiltroPeriodo,
  periodoRapido,
  type PeriodoSelecionado,
} from "@/components/financeiro/FiltroPeriodo";
import { ListaItens } from "@/components/financeiro/IndicadoresProfissionais";
import {
  Aviso,
  EstadoVazio,
  Etiqueta,
  Indicador,
  Painel,
  classePagina,
} from "@/components/financeiro/ui";
import { funcionarioMeuFinanceiro } from "@/lib/api/financeiro.functions";
import { formatarBps } from "@/lib/financeiro-calculo";
import { formatarData, formatarMoedaCentavos } from "@/lib/formatacao";

export const Route = createFileRoute("/funcionario/financeiro")({
  component: MeuFinanceiroPage,
});

type Resposta = Awaited<ReturnType<typeof funcionarioMeuFinanceiro>>;
type Dados = Extract<Resposta, { perfilVinculado: true }>;

const moeda = formatarMoedaCentavos;

const STATUS_COMISSAO: Record<
  string,
  { rotulo: string; tom: "neutro" | "ouro" | "verde" | "vermelho" }
> = {
  PAGA: { rotulo: "Paga", tom: "verde" },
  A_PAGAR: { rotulo: "A pagar", tom: "ouro" },
  SEM_COMISSAO: { rotulo: "Sem comissão", tom: "neutro" },
  PENDENTE_CONFIGURACAO: { rotulo: "Aguardando configuração", tom: "vermelho" },
};

/**
 * Financeiro individual do barbeiro. O servidor identifica o profissional
 * pela sessão; esta tela nunca envia um id de profissional.
 */
function MeuFinanceiroPage() {
  const carregar = useServerFn(funcionarioMeuFinanceiro);
  const [periodo, setPeriodo] = useState<PeriodoSelecionado>(() => periodoRapido("mesAtual"));
  const [resposta, setResposta] = useState<Resposta | null>(null);
  const [erro, setErro] = useState("");
  const requisicao = useRef(0);

  useEffect(() => {
    const id = ++requisicao.current;
    setResposta(null);
    setErro("");

    carregar({ data: { dataInicial: periodo.dataInicial, dataFinal: periodo.dataFinal } })
      .then((r) => {
        if (id === requisicao.current) setResposta(r);
      })
      .catch((error: unknown) => {
        console.error(error);
        if (id === requisicao.current) setErro("Não foi possível carregar seu financeiro.");
      });
  }, [carregar, periodo]);

  return (
    <div className={classePagina}>
      <PageHeader
        title="Meu financeiro"
        subtitle="Somente seus atendimentos, vendas e comissões. Comissão gerada só é paga quando o repasse é registrado."
      />

      <FiltroPeriodo periodo={periodo} onAlterar={setPeriodo} carregando={!resposta && !erro} />

      {erro && <Aviso tipo="erro">{erro}</Aviso>}

      {resposta && !resposta.perfilVinculado && (
        <Aviso tipo="info">
          Sua conta não está vinculada a um perfil profissional. Fale com o administrador.
        </Aviso>
      )}

      {resposta?.perfilVinculado && <Conteudo dados={resposta} />}
    </div>
  );
}

function Conteudo({ dados }: { dados: Dados }) {
  const { indicadores: i, historico } = dados;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Indicador
          rotulo="Atendimentos"
          valor={i.atendimentos.realizados}
          icone={Scissors}
          descricao={`${i.atendimentos.porAssinatura} por assinatura · ${i.clientesAtendidos} cliente(s)`}
        />
        <Indicador
          rotulo="Receita gerada"
          valor={moeda(i.receita.liquidoCentavos)}
          icone={Receipt}
          descricao={`Serviços ${moeda(i.receita.servicosCentavos)} · produtos ${moeda(i.receita.produtosCentavos)}`}
        />
        <Indicador
          rotulo="Comissões acumuladas"
          valor={moeda(i.comissoes.geradasCentavos)}
          icone={HandCoins}
          destaque
          descricao={`Atendimentos ${moeda(i.comissoes.servicosCentavos)} · vendas ${moeda(i.comissoes.produtosCentavos)}`}
        />
        <Indicador
          rotulo="Ticket médio"
          valor={moeda(i.ticketMedioCentavos)}
          icone={Wallet}
          descricao="Por atendimento pago (sem assinatura)."
        />
        <Indicador
          rotulo="Comissões pagas"
          valor={moeda(i.comissoes.pagasCentavos)}
          icone={CheckCircle2}
        />
        <Indicador
          rotulo="Comissões pendentes"
          valor={moeda(i.comissoes.pendentesCentavos)}
          icone={Clock}
        />
        <Indicador
          rotulo="Repasses recebidos"
          valor={moeda(i.comissoes.repassesPagosNoPeriodoCentavos)}
          icone={Wallet}
          descricao="Pagamentos registrados no período."
        />
        <Indicador
          rotulo="Previsto em aberto"
          valor={moeda(i.receita.pendenteRecebimentoCentavos)}
          icone={Clock}
          descricao={`${i.atendimentos.emAberto} agendamento(s) ainda não realizados. Não é faturamento.`}
        />
      </div>

      {i.comissoes.aCompensarCentavos > 0 && (
        <Aviso tipo="atencao">
          {moeda(i.comissoes.aCompensarCentavos)} em comissões já pagas foram estornadas
          (cancelamento ou ajuste) e serão compensadas no próximo repasse.
        </Aviso>
      )}

      {i.pendencias.apuracoesPendentes > 0 && (
        <Aviso tipo="info">
          {i.pendencias.apuracoesPendentes} transação(ões) aguardam configuração da sua comissão
          pelo administrador.
        </Aviso>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Painel titulo="Serviços realizados" icone={Scissors}>
          <ListaItens
            titulo="Por serviço"
            itens={i.servicos.map((s) => ({ id: s.servicoId, ...s }))}
          />
        </Painel>
        <Painel titulo="Produtos vendidos" icone={ShoppingBag}>
          <ListaItens
            titulo="Por produto"
            itens={i.produtos.map((p) => ({ id: p.produtoId, ...p }))}
          />
        </Painel>
      </div>

      <Painel
        titulo="Histórico financeiro"
        icone={History}
        semPadding
        descricao="Cada linha guarda o percentual vigente quando a operação foi efetivada; mudanças futuras de percentual não alteram o histórico."
      >
        {historico.transacoes.length === 0 ? (
          <EstadoVazio icone={History} titulo="Nenhuma operação no período" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr className="border-b border-border">
                  <th className="px-4 py-2 text-left font-normal">Data</th>
                  <th className="px-3 py-2 text-left font-normal">Operação</th>
                  <th className="px-3 py-2 text-right font-normal">Valor</th>
                  <th className="px-3 py-2 text-right font-normal">Comissão</th>
                  <th className="px-3 py-2 text-left font-normal">Situação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {historico.transacoes.map((t) => {
                  const status = STATUS_COMISSAO[t.statusComissao];

                  return (
                    <tr key={t.id}>
                      <td className="whitespace-nowrap px-4 py-2 text-muted-foreground">
                        {formatarData(t.data)}
                      </td>
                      <td className="max-w-[240px] px-3 py-2 [overflow-wrap:anywhere]">
                        {t.descricao}
                        <span className="ml-2 text-xs text-muted-foreground">
                          {t.tipoItem === "PRODUTO"
                            ? "venda"
                            : t.formaPagamento === "ASSINATURA"
                              ? "assinatura"
                              : "atendimento"}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {moeda(t.valorCentavos)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {moeda(t.comissaoCentavos)}
                        {t.percentualComissaoBps !== null && (
                          <span className="ml-1 text-xs text-muted-foreground">
                            ({formatarBps(t.percentualComissaoBps)})
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <Etiqueta tom={status.tom}>{status.rotulo}</Etiqueta>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Painel>

      <Painel titulo="Repasses recebidos" icone={Wallet} semPadding>
        {historico.repasses.length === 0 ? (
          <EstadoVazio icone={Wallet} titulo="Nenhum repasse no período" />
        ) : (
          <ul className="divide-y divide-border">
            {historico.repasses.map((r) => (
              <li
                key={r.id}
                className="flex items-center justify-between gap-4 px-4 py-3 text-sm sm:px-6"
              >
                <span className="min-w-0 text-muted-foreground">
                  {formatarData(r.pagoEm)}
                  {r.valorCompensadoCentavos > 0 && (
                    <span className="ml-2 text-xs">
                      (compensado {moeda(r.valorCompensadoCentavos)})
                    </span>
                  )}
                </span>
                <span className="shrink-0 font-medium tabular-nums">{moeda(r.valorCentavos)}</span>
              </li>
            ))}
          </ul>
        )}
      </Painel>
    </div>
  );
}
