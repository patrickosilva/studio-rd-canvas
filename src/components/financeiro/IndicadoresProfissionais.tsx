import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, CheckCircle2, UsersRound } from "lucide-react";

import { adminIndicadoresProfissionais } from "@/lib/api/financeiro.functions";
import { formatarMoedaCentavos } from "@/lib/formatacao";

type Resultado = Awaited<ReturnType<typeof adminIndicadoresProfissionais>>;
type IndicadoresProfissional = Resultado["profissionais"][number];

const moeda = formatarMoedaCentavos;

function percentual(parte: number, total: number): string {
  if (total <= 0) return "—";
  return `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format((parte / total) * 100)}%`;
}

/**
 * Desempenho financeiro por profissional no Financeiro do administrador.
 * - Todos: comparação entre profissionais, receitas não atribuídas e total
 *   consolidado, com a conciliação calculada no servidor.
 * - Um profissional: todos os indicadores individuais dele.
 */
export function IndicadoresProfissionais({
  dataInicial,
  dataFinal,
  profissionalId,
  onSelecionarProfissional,
}: {
  dataInicial: string;
  dataFinal: string;
  profissionalId: string | null;
  onSelecionarProfissional: (id: string) => void;
}) {
  const carregar = useServerFn(adminIndicadoresProfissionais);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [erro, setErro] = useState("");
  const requisicao = useRef(0);

  useEffect(() => {
    const id = ++requisicao.current;
    setResultado(null);
    setErro("");

    carregar({ data: { dataInicial, dataFinal, profissionalId } })
      .then((r) => {
        if (id === requisicao.current) setResultado(r);
      })
      .catch((error: unknown) => {
        console.error(error);
        if (id === requisicao.current)
          setErro("Não foi possível carregar os indicadores por profissional.");
      });
  }, [carregar, dataInicial, dataFinal, profissionalId]);

  if (erro) {
    return (
      <section
        role="alert"
        className="mb-8 rounded-2xl border border-destructive/30 bg-destructive/10 p-5 text-sm text-destructive"
      >
        {erro}
      </section>
    );
  }

  if (!resultado) {
    return (
      <section className="mb-8 rounded-2xl border border-border bg-surface p-5 text-sm text-muted-foreground">
        Carregando indicadores por profissional...
      </section>
    );
  }

  if (profissionalId) {
    const individual = resultado.profissionais.find((p) => p.profissional.id === profissionalId);
    return individual ? <DetalheProfissional dados={individual} /> : null;
  }

  return <ComparacaoProfissionais resultado={resultado} onSelecionar={onSelecionarProfissional} />;
}

function ComparacaoProfissionais({
  resultado,
  onSelecionar,
}: {
  resultado: Resultado;
  onSelecionar: (id: string) => void;
}) {
  const { consolidado, conciliacao, naoAtribuido } = resultado;
  const linhas = resultado.profissionais.filter(
    (p) =>
      p.profissional.ativo ||
      p.receita.liquidoCentavos > 0 ||
      p.atendimentos.realizados > 0 ||
      p.comissoes.geradasCentavos > 0,
  );

  return (
    <section className="mb-8 overflow-hidden rounded-2xl border border-border bg-surface">
      <div className="flex flex-col gap-3 border-b border-border px-4 py-4 sm:flex-row sm:items-start sm:justify-between sm:px-6">
        <div className="min-w-0">
          <h2 className="text-sm font-medium">Desempenho por profissional</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Cada valor pertence ao profissional responsável pela operação (atendimento ou item
            vendido). Assinaturas não têm profissional responsável e aparecem como “não atribuído”.
            Clique em um profissional para ver o detalhe.
          </p>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs ${
            conciliacao.ok
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-500"
              : "border-destructive/30 bg-destructive/10 text-destructive"
          }`}
        >
          {conciliacao.ok ? (
            <CheckCircle2 className="h-3.5 w-3.5" />
          ) : (
            <AlertTriangle className="h-3.5 w-3.5" />
          )}
          {conciliacao.ok
            ? "Individuais conciliados com o consolidado"
            : `Diferença na conciliação: ${moeda(conciliacao.diferencaReceitaCentavos)}`}
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[920px] text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b border-border">
              <th className="px-4 py-2 text-left font-normal">Profissional</th>
              <th className="px-3 py-2 text-right font-normal">Atendimentos</th>
              <th className="px-3 py-2 text-right font-normal">Serviços</th>
              <th className="px-3 py-2 text-right font-normal">Produtos</th>
              <th className="px-3 py-2 text-right font-normal">Faturamento</th>
              <th className="px-3 py-2 text-right font-normal">Participação</th>
              <th className="px-3 py-2 text-right font-normal">Comissões</th>
              <th className="px-3 py-2 text-right font-normal">Pendentes</th>
              <th className="px-3 py-2 text-right font-normal">Restante</th>
              <th className="px-3 py-2 text-right font-normal">Ticket médio</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {linhas.map((p) => (
              <tr key={p.profissional.id} className="transition hover:bg-surface-elevated">
                <td className="max-w-[200px] px-4 py-2">
                  <button
                    type="button"
                    onClick={() => onSelecionar(p.profissional.id)}
                    className="text-left text-gold underline-offset-2 hover:underline [overflow-wrap:anywhere]"
                  >
                    {p.profissional.nome}
                  </button>
                  {!p.profissional.ativo && (
                    <span className="ml-2 text-xs text-muted-foreground">inativo</span>
                  )}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{p.atendimentos.realizados}</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {moeda(p.receita.servicosCentavos)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {moeda(p.receita.produtosCentavos)}
                </td>
                <td className="px-3 py-2 text-right font-medium tabular-nums">
                  {moeda(p.receita.liquidoCentavos)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {percentual(p.receita.liquidoCentavos, consolidado.receitaTotalCentavos)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {moeda(p.comissoes.geradasCentavos)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {moeda(p.comissoes.pendentesCentavos)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {moeda(p.restanteAposComissaoCentavos)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {moeda(p.ticketMedioCentavos)}
                </td>
              </tr>
            ))}
            {naoAtribuido && (
              <tr className="text-muted-foreground">
                <td className="px-4 py-2">
                  Não atribuído
                  <span className="ml-2 text-xs">
                    assinaturas ({naoAtribuido.quantidadeAssinaturas})
                  </span>
                </td>
                <td className="px-3 py-2 text-right">—</td>
                <td className="px-3 py-2 text-right">—</td>
                <td className="px-3 py-2 text-right">—</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {moeda(naoAtribuido.assinaturasCentavos)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {percentual(naoAtribuido.assinaturasCentavos, consolidado.receitaTotalCentavos)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{moeda(0)}</td>
                <td className="px-3 py-2 text-right">—</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {moeda(naoAtribuido.assinaturasCentavos)}
                </td>
                <td className="px-3 py-2 text-right">—</td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr className="border-t border-border bg-gold-soft/30 font-medium">
              <td className="px-4 py-3">Consolidado da barbearia</td>
              <td className="px-3 py-3 text-right tabular-nums">
                {consolidado.atendimentosRealizados}
              </td>
              <td className="px-3 py-3 text-right tabular-nums">
                {moeda(consolidado.receitaServicosCentavos)}
              </td>
              <td className="px-3 py-3 text-right tabular-nums">
                {moeda(consolidado.receitaProdutosCentavos)}
              </td>
              <td className="px-3 py-3 text-right tabular-nums text-gold">
                {moeda(consolidado.receitaTotalCentavos)}
              </td>
              <td className="px-3 py-3 text-right tabular-nums">
                {consolidado.receitaTotalCentavos > 0 ? "100%" : "—"}
              </td>
              <td className="px-3 py-3 text-right tabular-nums">
                {moeda(consolidado.comissoesGeradasCentavos)}
              </td>
              <td className="px-3 py-3 text-right tabular-nums">
                {moeda(consolidado.comissoesPendentesCentavos)}
              </td>
              <td className="px-3 py-3 text-right tabular-nums">
                {moeda(consolidado.restanteAposComissoesCentavos)}
              </td>
              <td className="px-3 py-3 text-right">—</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground sm:px-6">
        Faturamento = valor efetivamente recebido (após descontos; vendas canceladas ou estornadas
        não entram). Restante = faturamento − comissões geradas, antes de custos, despesas e
        distribuições. Comissão gerada não é comissão paga.
      </p>
    </section>
  );
}

function Linha({
  rotulo,
  valor,
  destaque = false,
}: {
  rotulo: string;
  valor: string;
  destaque?: boolean;
}) {
  return (
    <div
      className={`flex items-center justify-between gap-4 px-4 py-2.5 text-sm ${destaque ? "bg-gold-soft/30 font-medium" : ""}`}
    >
      <dt className="min-w-0 text-muted-foreground [overflow-wrap:anywhere]">{rotulo}</dt>
      <dd className={`shrink-0 tabular-nums ${destaque ? "text-gold" : ""}`}>{valor}</dd>
    </div>
  );
}

function DetalheProfissional({ dados }: { dados: IndicadoresProfissional }) {
  const {
    receita,
    comissoes,
    participacoes,
    custos,
    margemContribuicao,
    atendimentos,
    pendencias,
  } = dados;
  const alertas = [
    pendencias.apuracoesPendentes > 0 &&
      `${pendencias.apuracoesPendentes} transação(ões) com comissão pendente de configuração.`,
    pendencias.atendimentosSemApuracao > 0 &&
      `${pendencias.atendimentosSemApuracao} atendimento(s) anterior(es) ao sistema de comissões, sem comissão apurada.`,
  ].filter(Boolean) as string[];

  return (
    <section className="mb-8 overflow-hidden rounded-2xl border border-gold/40 bg-surface">
      <div className="flex items-start justify-between gap-4 border-b border-border px-4 py-4 sm:px-6">
        <div className="min-w-0">
          <h2 className="text-sm font-medium [overflow-wrap:anywhere]">
            Indicadores de {dados.profissional.nome}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Somente operações vinculadas a este profissional. Faturamento, valor recebido e comissão
            paga são valores diferentes.
          </p>
        </div>
        <UsersRound className="h-4 w-4 shrink-0 text-gold" />
      </div>

      <div className="grid gap-6 p-4 sm:p-6 lg:grid-cols-3">
        <div className="min-w-0">
          <h3 className="mb-2 text-xs uppercase tracking-widest text-muted-foreground">
            Faturamento
          </h3>
          <dl className="divide-y divide-border rounded-xl border border-border">
            <Linha rotulo="Atendimentos realizados" valor={String(atendimentos.realizados)} />
            <Linha rotulo="  dos quais por assinatura" valor={String(atendimentos.porAssinatura)} />
            <Linha rotulo="Clientes atendidos" valor={String(dados.clientesAtendidos)} />
            <Linha rotulo="Receita de serviços" valor={moeda(receita.servicosCentavos)} />
            <Linha rotulo="Receita de produtos" valor={moeda(receita.produtosCentavos)} />
            <Linha rotulo="Faturamento bruto" valor={moeda(receita.brutoCentavos)} />
            <Linha rotulo="Descontos concedidos" valor={moeda(receita.descontosCentavos)} />
            <Linha
              rotulo="Faturamento após descontos e estornos"
              valor={moeda(receita.liquidoCentavos)}
              destaque
            />
            <Linha rotulo="Recebido dos clientes" valor={moeda(receita.recebidoCentavos)} />
            <Linha
              rotulo="A receber (agendamentos em aberto)"
              valor={moeda(receita.pendenteRecebimentoCentavos)}
            />
            {receita.vendasEstornadasCentavos > 0 && (
              <Linha
                rotulo="Vendas canceladas/estornadas (fora da receita)"
                valor={moeda(receita.vendasEstornadasCentavos)}
              />
            )}
            <Linha
              rotulo="Ticket médio por atendimento pago"
              valor={moeda(dados.ticketMedioCentavos)}
            />
          </dl>
        </div>

        <div className="min-w-0">
          <h3 className="mb-2 text-xs uppercase tracking-widest text-muted-foreground">
            Comissões e distribuição
          </h3>
          <dl className="divide-y divide-border rounded-xl border border-border">
            <Linha rotulo="Comissões por atendimento" valor={moeda(comissoes.servicosCentavos)} />
            <Linha rotulo="Comissões por venda" valor={moeda(comissoes.produtosCentavos)} />
            <Linha rotulo="Comissões geradas" valor={moeda(comissoes.geradasCentavos)} destaque />
            <Linha rotulo="Comissões pagas" valor={moeda(comissoes.pagasCentavos)} />
            <Linha rotulo="Comissões pendentes" valor={moeda(comissoes.pendentesCentavos)} />
            {comissoes.aCompensarCentavos > 0 && (
              <Linha
                rotulo="Pagas e estornadas (a compensar)"
                valor={moeda(comissoes.aCompensarCentavos)}
              />
            )}
            <Linha
              rotulo="Repasses pagos no período"
              valor={moeda(comissoes.repassesPagosNoPeriodoCentavos)}
            />
            <Linha
              rotulo="Participação da barbearia"
              valor={moeda(participacoes.barbeariaCentavos)}
            />
            <Linha
              rotulo="Proprietário e demais beneficiários"
              valor={moeda(participacoes.proprietarioEDemaisCentavos)}
            />
            <Linha
              rotulo="Restante após comissão"
              valor={moeda(dados.restanteAposComissaoCentavos)}
            />
          </dl>
          {participacoes.porBeneficiario.length > 0 && (
            <ul className="mt-3 space-y-1 text-xs text-muted-foreground">
              {participacoes.porBeneficiario.map((b) => (
                <li key={b.beneficiarioId} className="flex justify-between gap-3">
                  <span className="min-w-0 [overflow-wrap:anywhere]">{b.nome}</span>
                  <span className="shrink-0 tabular-nums">{moeda(b.valorCentavos)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="min-w-0 space-y-4">
          <div>
            <h3 className="mb-2 text-xs uppercase tracking-widest text-muted-foreground">
              Custos e margem
            </h3>
            <dl className="divide-y divide-border rounded-xl border border-border">
              <Linha
                rotulo="Custos diretos (produtos e insumos)"
                valor={moeda(custos.diretosCentavos)}
              />
              <Linha
                rotulo="Margem de contribuição"
                valor={
                  margemContribuicao.valorCentavos === null
                    ? "Indisponível"
                    : moeda(margemContribuicao.valorCentavos)
                }
                destaque
              />
            </dl>
            {margemContribuicao.motivoIndisponivel && (
              <p className="mt-2 text-xs text-muted-foreground">
                {margemContribuicao.motivoIndisponivel}
              </p>
            )}
          </div>

          <ListaItens
            titulo="Serviços realizados"
            itens={dados.servicos.map((s) => ({ id: s.servicoId, ...s }))}
          />
          <ListaItens
            titulo="Produtos vendidos"
            itens={dados.produtos.map((p) => ({ id: p.produtoId, ...p }))}
          />
        </div>
      </div>

      {alertas.length > 0 && (
        <ul className="space-y-1.5 border-t border-border px-4 py-3 text-xs text-muted-foreground sm:px-6">
          {alertas.map((alerta) => (
            <li key={alerta} className="flex gap-2">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gold" />
              <span className="min-w-0">{alerta}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ListaItens({
  titulo,
  itens,
}: {
  titulo: string;
  itens: { id: string; nome: string; quantidade: number; receitaCentavos: number }[];
}) {
  return (
    <div>
      <h3 className="mb-2 text-xs uppercase tracking-widest text-muted-foreground">{titulo}</h3>
      {itens.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum no período.</p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {itens.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {item.nome}
                <span className="ml-2 text-xs text-muted-foreground">× {item.quantidade}</span>
              </span>
              <span className="shrink-0 tabular-nums">{moeda(item.receitaCentavos)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
