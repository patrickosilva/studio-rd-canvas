import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, HandCoins, Landmark, Scale } from "lucide-react";

import { adminResumoResultadoPeriodo } from "@/lib/api/financeiro.functions";
import { formatarMoedaCentavos } from "@/lib/formatacao";

type Resumo = Awaited<ReturnType<typeof adminResumoResultadoPeriodo>>;

const ROTULO_TIPO_DESPESA: Record<string, string> = {
  AQUISICAO_CLIENTES: "Aquisição de clientes",
  CUSTO_VARIAVEL: "Custos variáveis",
  TAXA_TRANSACAO: "Taxas de pagamento",
  TRIBUTO: "Tributos",
  DESPESA_OPERACIONAL: "Despesas operacionais",
  OUTRO: "Outras",
};

const ROTULO_BENEFICIARIO: Record<string, string> = {
  BARBEARIA: "Barbearia",
  PROPRIETARIO: "Proprietário",
  ADMINISTRADOR: "Administrador",
  SOCIO: "Sócio",
  OUTRO: "Outro",
};

/**
 * Resultado do período no Financeiro. Os valores vêm do servidor (apurações
 * e despesas); a única entrada da página é o faturamento efetivo já exibido
 * nos cards, para que os dois blocos usem a mesma base.
 */
export function ResultadoPeriodo({
  dataInicial,
  dataFinal,
  faturamentoEfetivoCentavos,
  dadosProntos,
  profissionalId = null,
}: {
  dataInicial: string;
  dataFinal: string;
  faturamentoEfetivoCentavos: number;
  dadosProntos: boolean;
  /** Recorte individual: comissões, custos e repasses somente deste profissional. */
  profissionalId?: string | null;
}) {
  const carregarResumo = useServerFn(adminResumoResultadoPeriodo);
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [erro, setErro] = useState("");
  const requisicao = useRef(0);

  useEffect(() => {
    const id = ++requisicao.current;
    setResumo(null);
    setErro("");

    carregarResumo({ data: { dataInicial, dataFinal, profissionalId } })
      .then((r) => {
        if (id === requisicao.current) setResumo(r);
      })
      .catch((error: unknown) => {
        console.error(error);
        if (id === requisicao.current) setErro("Não foi possível carregar o resultado do período.");
      });
  }, [carregarResumo, dataInicial, dataFinal, profissionalId]);

  if (erro) {
    return (
      <section role="alert" className="mb-8 rounded-2xl border border-destructive/30 bg-destructive/10 p-5 text-sm text-destructive">
        {erro}
      </section>
    );
  }

  if (!resumo || !dadosProntos) {
    return (
      <section className="mb-8 rounded-2xl border border-border bg-surface p-5 text-sm text-muted-foreground">
        Carregando resultado, comissões e despesas...
      </section>
    );
  }

  const individual = Boolean(resumo.profissional);
  const custosDiretos = resumo.custos.produtosCentavos + resumo.custos.servicosCentavos;
  const resultado =
    faturamentoEfetivoCentavos - resumo.comissoes.geradasCentavos - custosDiretos - resumo.despesas.totalCentavos;
  const distribuicoes = resumo.participacoes
    .filter((p) => p.tipo !== "BARBEARIA")
    .reduce((s, p) => s + p.valor, 0);

  const alertas = [
    resumo.qualidade.apuracoesPendentes > 0 &&
      `${resumo.qualidade.apuracoesPendentes} transação(ões) com comissão pendente de configuração (comissão não descontada).`,
    resumo.qualidade.atendimentosSemApuracao > 0 &&
      `${resumo.qualidade.atendimentosSemApuracao} atendimento(s) anteriores ao sistema de comissões, sem comissão apurada.`,
    resumo.custos.itensSemCustoInformado > 0 &&
      `${resumo.custos.itensSemCustoInformado} item(ns) sem custo informado (produto ou serviço).`,
  ].filter(Boolean) as string[];

  const linhas = [
    { rotulo: "Faturamento efetivo", valor: faturamentoEfetivoCentavos, sinal: "" },
    { rotulo: "Comissões de profissionais", valor: resumo.comissoes.geradasCentavos, sinal: "−" },
    { rotulo: "Custo dos produtos vendidos", valor: resumo.custos.produtosCentavos, sinal: "−" },
    { rotulo: "Custo variável dos serviços", valor: resumo.custos.servicosCentavos, sinal: "−" },
    // Despesas gerais não têm profissional responsável: ficam fora do recorte individual.
    ...(individual ? [] : [{ rotulo: "Despesas registradas", valor: resumo.despesas.totalCentavos, sinal: "−" }]),
  ];

  return (
    <section className="mb-8 overflow-hidden rounded-2xl border border-border bg-surface">
      <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
        <div className="min-w-0">
          <h2 className="text-sm font-medium [overflow-wrap:anywhere]">
            {resumo.profissional ? `Resultado de ${resumo.profissional.nome}` : "Resultado, comissões e repasses"}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Comissões e custos vêm das apurações (snapshot de cada transação). Distribuições ao
            proprietário e sócios não são custos: aparecem separadas.
            {individual && " Despesas gerais da barbearia não são atribuídas a profissionais e ficam fora deste recorte."}
          </p>
        </div>
        <Scale className="h-4 w-4 shrink-0 text-gold" />
      </div>

      <div className="grid gap-6 p-6 xl:grid-cols-[1fr_1fr]">
        <div className="min-w-0">
          <dl className="divide-y divide-border rounded-xl border border-border">
            {linhas.map((linha) => (
              <div key={linha.rotulo} className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
                <dt className="min-w-0 text-muted-foreground">
                  {linha.sinal && <span className="mr-1">{linha.sinal}</span>}
                  {linha.rotulo}
                </dt>
                <dd className="shrink-0 font-medium tabular-nums">{formatarMoedaCentavos(linha.valor)}</dd>
              </div>
            ))}
            <div className="flex items-center justify-between gap-4 bg-gold-soft/30 px-4 py-3">
              <dt className="min-w-0 text-sm font-medium">
                {individual ? "Contribuição antes das despesas gerais" : "Resultado antes das distribuições"}
                {alertas.length > 0 && <span className="ml-1 text-xs text-gold">(parcial)</span>}
              </dt>
              <dd className={`shrink-0 font-display text-lg tabular-nums ${resultado < 0 ? "text-destructive" : "text-gold"}`}>
                {formatarMoedaCentavos(resultado)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
              <dt className="min-w-0 text-muted-foreground">Distribuições a beneficiários (proprietário, sócios etc.)</dt>
              <dd className="shrink-0 tabular-nums">{formatarMoedaCentavos(distribuicoes)}</dd>
            </div>
          </dl>

          {alertas.length > 0 && (
            <ul className="mt-3 space-y-1.5 text-xs text-muted-foreground">
              {alertas.map((alerta) => (
                <li key={alerta} className="flex gap-2">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gold" />
                  <span className="min-w-0">{alerta}</span>
                </li>
              ))}
            </ul>
          )}

          {resumo.despesas.porTipo.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-2">
              {resumo.despesas.porTipo.map((d) => (
                <span key={d.tipo} className="rounded-full border border-border bg-background px-3 py-1 text-xs text-muted-foreground">
                  {ROTULO_TIPO_DESPESA[d.tipo] ?? d.tipo}: {formatarMoedaCentavos(d.valorCentavos)}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="min-w-0 space-y-6">
          <div>
            <div className="mb-3 flex items-center gap-2 text-sm font-medium">
              <HandCoins className="h-4 w-4 shrink-0 text-gold" />
              Comissões por profissional
            </div>
            {resumo.comissoes.porProfissional.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhuma comissão apurada no período.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full min-w-[420px] text-sm">
                  <thead className="text-xs text-muted-foreground">
                    <tr className="border-b border-border">
                      <th className="px-3 py-2 text-left font-normal">Profissional</th>
                      <th className="px-3 py-2 text-right font-normal">Gerado</th>
                      <th className="px-3 py-2 text-right font-normal">Pendente</th>
                      <th className="px-3 py-2 text-right font-normal">Pago</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {resumo.comissoes.porProfissional.map((p) => (
                      <tr key={p.nome}>
                        <td className="max-w-[180px] px-3 py-2 [overflow-wrap:anywhere]">{p.nome}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatarMoedaCentavos(p.gerado)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatarMoedaCentavos(p.pendente)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatarMoedaCentavos(p.pago)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div>
            <div className="mb-3 flex items-center gap-2 text-sm font-medium">
              <Landmark className="h-4 w-4 shrink-0 text-gold" />
              Participações por beneficiário
            </div>
            {resumo.participacoes.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhuma participação apurada no período.</p>
            ) : (
              <ul className="divide-y divide-border rounded-xl border border-border">
                {resumo.participacoes.map((p) => (
                  <li key={p.nome} className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      {p.nome}
                      <span className="ml-2 text-xs text-muted-foreground">{ROTULO_BENEFICIARIO[p.tipo] ?? p.tipo}</span>
                    </span>
                    <span className="shrink-0 tabular-nums">{formatarMoedaCentavos(p.valor)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <p className="text-xs text-muted-foreground">
            Comissões pendentes: {formatarMoedaCentavos(resumo.comissoes.pendentesCentavos)} · pagas:{" "}
            {formatarMoedaCentavos(resumo.comissoes.pagasCentavos)} · repasses pagos no período:{" "}
            {formatarMoedaCentavos(resumo.repassesPagos.totalCentavos)}.{" "}
            <Link to="/admin/repasses" className="text-gold underline">
              Ver apurações e repasses
            </Link>
          </p>
        </div>
      </div>
    </section>
  );
}
