import { useCallback, useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity,
  BarChart3,
  Crown,
  Info,
  Megaphone,
  Repeat,
  Sigma,
  TrendingUp,
  UserPlus,
  Users,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { PageHeader } from "@/components/dashboard/Sidebar";
import { FiltroPeriodo, periodoRapido, type PeriodoSelecionado } from "@/components/financeiro/FiltroPeriodo";
import { Aviso, EstadoVazio, Etiqueta, Indicador, Painel, classeCampo, classePagina, classeRotulo } from "@/components/financeiro/ui";
import { type ChartConfig, ChartContainer, ChartTooltip } from "@/components/ui/chart";
import { adminIndicadoresClientes } from "@/lib/api/inteligencia.functions";
import { calcularPeriodoRapido, hojeSaoPaulo, somarDias } from "@/lib/financeiro-periodo";
import { formatarData, formatarMoedaCentavos } from "@/lib/formatacao";
import { DIAS_INATIVIDADE, MINIMO_INATIVOS_PROJECAO } from "@/lib/indicadores-clientes";

export const Route = createFileRoute("/admin/inteligencia")({
  component: AdminInteligenciaPage,
});

type Dados = Awaited<ReturnType<typeof adminIndicadoresClientes>>;

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** "2026-03" -> "mar/26" */
function rotuloMes(chave: string): string {
  const [ano, mes] = chave.split("-").map(Number);
  return `${MESES[mes - 1]}/${String(ano).slice(-2)}`;
}

function percentual(valor: number | null): string {
  return `${(valor ?? 0).toLocaleString("pt-BR")}%`;
}

function relacaoTexto(r: Dados["relacaoLtvCac"]): string {
  return r.disponivel ? `${r.relacao.toLocaleString("pt-BR")}×` : "Indisponível";
}

function periodoUltimos12Meses(): PeriodoSelecionado {
  const hoje = hojeSaoPaulo();
  const inicioMes = calcularPeriodoRapido("mesAtual", hoje).dataInicial;
  const [ano, mes] = inicioMes.split("-").map(Number);
  const inicio = `${mes === 12 ? ano : ano - 1}-${String(mes === 12 ? 1 : mes + 1).padStart(2, "0")}-01`;
  return { tipo: "personalizado", dataInicial: inicio, dataFinal: somarDias(hoje, 0) };
}

function AdminInteligenciaPage() {
  const carregarIndicadores = useServerFn(adminIndicadoresClientes);
  const [periodo, setPeriodo] = useState<PeriodoSelecionado>(() => periodoUltimos12Meses());
  const [origemId, setOrigemId] = useState("");
  const [dados, setDados] = useState<Dados | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const req = useRef(0);

  const carregar = useCallback(async () => {
    const id = ++req.current;
    setCarregando(true);
    setErro("");
    setDados(null);
    try {
      const r = await carregarIndicadores({
        data: { dataInicial: periodo.dataInicial, dataFinal: periodo.dataFinal, origemAquisicaoId: origemId },
      });
      if (id === req.current) setDados(r);
    } catch (error) {
      console.error(error);
      if (id === req.current) setErro("Não foi possível calcular os indicadores.");
    } finally {
      if (id === req.current) setCarregando(false);
    }
  }, [carregarIndicadores, periodo, origemId]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const semTransacoes = dados && dados.populacao.clientesComTransacao === 0;

  return (
    <div className={classePagina}>
      <PageHeader
        title="LTV e CAC"
        subtitle="Quanto cada cliente gera ao longo do relacionamento e quanto custa conquistar um cliente novo. Somente dados reais registrados no sistema."
      />

      <FiltroPeriodo periodo={periodo} onAlterar={setPeriodo} carregando={carregando}>
        <label className="block max-w-sm space-y-1.5">
          <span className={classeRotulo}>Canal de aquisição</span>
          <select value={origemId} onChange={(e) => setOrigemId(e.target.value)} className={classeCampo}>
            <option value="">Todos os canais</option>
            {dados?.origens.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
            <option value="__SEM_ORIGEM__">Origem desconhecida</option>
          </select>
        </label>
      </FiltroPeriodo>

      {erro && <div className="mb-6"><Aviso tipo="erro">{erro}</Aviso></div>}

      {!dados ? (
        <p className="text-sm text-muted-foreground">{carregando ? "Calculando indicadores..." : ""}</p>
      ) : semTransacoes ? (
        <Painel titulo="Ainda não há dados suficientes" icone={Info}>
          <EstadoVazio icone={BarChart3} titulo="Nenhum cliente com transação válida">
            Os indicadores aparecem quando houver atendimentos concluídos, vendas de produtos ou pagamentos de assinatura
            vinculados a clientes. Registre também os investimentos em aquisição em{" "}
            <Link to="/admin/despesas" className="text-gold underline">Despesas e aquisição</Link>.
          </EstadoVazio>
        </Painel>
      ) : (
        <Conteudo dados={dados} />
      )}
    </div>
  );
}

function Conteudo({ dados }: { dados: Dados }) {
  const p = dados.populacao;
  const ip = dados.indicadoresPeriodo;
  const m = ip.margem;
  const rotuloMargem =
    m.situacao === "COMPLETA" ? "Completa" : m.situacao === "PARCIAL" ? "Estimativa parcial" : "Indisponível";
  const periodoTexto = `${formatarData(dados.periodo.dataInicial + "T12:00:00Z")} a ${formatarData(dados.periodo.dataFinal + "T12:00:00Z")}`;

  return (
    <div className="space-y-6">
      <p className="text-xs text-muted-foreground">
        Período: {periodoTexto} (horário de Brasília). Valores em reais; cada indicador mostra a base e o motivo quando
        não pode ser calculado.
      </p>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Indicador destaque rotulo="LTV (margem) dos novos" icone={Sigma}
          valor={m.ltvMargemNovosCentavos === null ? "Indisponível" : formatarMoedaCentavos(m.ltvMargemNovosCentavos)}
          descricao={m.situacao === "INDISPONIVEL"
            ? (m.motivo ?? "")
            : `${rotuloMargem}: margem no período ÷ ${ip.novosNaBase} novo(s). Cobertura ${percentual(m.coberturaPercentual)} da receita.`} />
        <Indicador destaque rotulo="CAC" icone={Megaphone}
          valor={ip.cac.disponivel ? formatarMoedaCentavos(ip.cac.cacCentavos) : "Indisponível"}
          descricao={ip.cac.disponivel
            ? `${formatarMoedaCentavos(ip.cac.investimentoCentavos)} investidos ÷ ${ip.cac.novosClientes} novo(s) na base. Aproximação observacional.`
            : ip.cac.motivo} />
        <Indicador destaque rotulo="LTV / CAC" icone={TrendingUp}
          valor={relacaoTexto(ip.relacaoLtvCac)}
          descricao={ip.relacaoLtvCac.disponivel ? "LTV de margem dos novos ÷ CAC, mesma população e período." : ip.relacaoLtvCac.motivo} />
        <Indicador rotulo={`LTV ${dados.janelaComparavelDias} dias / CAC`} icone={Activity}
          valor={relacaoTexto(ip.relacaoLtv90Cac)}
          descricao={ip.relacaoLtv90Cac.disponivel
            ? `Margem dos primeiros ${dados.janelaComparavelDias} dias de todos os ${ip.ltv90.total} novo(s).`
            : ip.relacaoLtv90Cac.motivo} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Indicador rotulo="LTV (receita) dos novos" icone={Crown}
          valor={formatarMoedaCentavos(ip.ltvReceita.novosNoPeriodoCentavos)}
          descricao={`Somente no período. Acumulado até hoje: ${formatarMoedaCentavos(ip.ltvReceita.novosAcumuladoCentavos)}. Base histórica (todos): ${formatarMoedaCentavos(ip.ltvReceita.baseHistoricoCentavos)}.`} />
        <Indicador rotulo="Novos na base" icone={UserPlus} valor={ip.novosNaBase}
          descricao="Primeira transação registrada no período." />
        <Indicador rotulo="Clientes antigos que retornaram" icone={Repeat} valor={ip.clientesAntigosRetornaram}
          descricao={`De ${ip.clientesUnicos} cliente(s) único(s) no período; primeira transação antes dele.`} />
        <Indicador rotulo="Ticket médio por visita" icone={Users}
          valor={ip.ticketMedioVisitaCentavos === null ? "Indisponível" : formatarMoedaCentavos(ip.ticketMedioVisitaCentavos)}
          descricao={`Receita de serviços ${formatarMoedaCentavos(ip.receitaServicosPeriodoCentavos)} ÷ ${ip.visitas} visita(s).`} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Indicador rotulo="Visitas" icone={Activity} valor={ip.visitas}
          descricao="Atendimentos concluídos (1 visita pode ter vários serviços)." />
        <Indicador rotulo="Clientes com 2+ visitas" icone={Repeat} valor={ip.clientesComDuasOuMaisVisitas}
          descricao="No período." />
        <Indicador rotulo="Novos que retornaram" icone={UserPlus}
          valor={ip.taxaRetornoNovos === null ? "Indisponível" : `${ip.novosQueRetornaram} (${(ip.taxaRetornoNovos * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%)`}
          descricao="Novos na base com 2 ou mais visitas dentro do período observado." />
        <Indicador rotulo="Frequência" icone={Users}
          valor={ip.frequenciaMediaDias === null ? "Indisponível" : `${ip.frequenciaMediaDias.toLocaleString("pt-BR")} dias`}
          descricao="Intervalo médio entre visitas do mesmo cliente no período (dias de São Paulo)." />
      </div>

      {m.situacao === "PARCIAL" && (
        <Aviso tipo="atencao">
          Margem parcial: {percentual(m.coberturaPercentual)} da receita dos novos clientes tem comissão apurada e custo
          informado. O restante entra sem esses descontos, então a margem tende a estar superestimada. Cadastre custos em{" "}
          <Link to="/admin/comissoes" search={{ aba: "custos" }} className="underline">Custos de serviços</Link> e{" "}
          <Link to="/admin/produtos" className="underline">Produtos</Link>; custo zero também pode ser informado.
        </Aviso>
      )}

      {!ip.cac.disponivel && ip.cac.investimentoCentavos === null && (
        <Aviso tipo="info">
          CAC indisponível porque não há investimento em aquisição registrado no período (isso não significa custo zero).
          Registre em <Link to="/admin/despesas" className="underline">Despesas e aquisição</Link>, na categoria de
          aquisição de clientes, informando o canal quando souber.
        </Aviso>
      )}

      {ip.receitaEstimadaPeriodoCentavos > 0 && (
        <Aviso tipo="atencao">
          {formatarMoedaCentavos(ip.receitaEstimadaPeriodoCentavos)} da receita do período vêm de atendimentos sem valor
          recebido registrado e foram estimados pelo preço de tabela.
        </Aviso>
      )}

      <Aviso tipo="info">
        Limitação: “novos na base” considera a primeira transação registrada no sistema. Clientes atendidos antes da
        implantação aparecem como novos na primeira transação registrada; nenhuma data de corte é aplicada.
      </Aviso>

      <div className="grid gap-6 xl:grid-cols-2">
        <GraficoMensal titulo="Clientes novos por mês" descricao="Coorte = mês da primeira transação válida." dados={dados.evolucao}
          campo="novosClientes" formatar={(v) => String(v)} />
        <GraficoMensal titulo="CAC por mês" descricao="Meses sem investimento registrado ou sem cliente novo ficam vazios (indisponível)." dados={dados.evolucao}
          campo="cacCentavos" formatar={(v) => formatarMoedaCentavos(v)} />
      </div>

      <Painel titulo="Evolução por coorte mensal" icone={BarChart3} semPadding
        descricao={`Coortes recentes tiveram menos tempo para gerar receita: compare pelo LTV de ${dados.janelaComparavelDias} dias, calculado só para clientes com essa maturidade.`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr className="border-b border-border">
                <th className="px-4 py-2 text-left font-normal">Mês</th>
                <th className="px-3 py-2 text-right font-normal">Novos</th>
                <th className="px-3 py-2 text-right font-normal">Investimento</th>
                <th className="px-3 py-2 text-right font-normal">CAC</th>
                <th className="px-3 py-2 text-right font-normal">LTV margem (acum.)</th>
                <th className="px-3 py-2 text-right font-normal">LTV {dados.janelaComparavelDias}d</th>
                <th className="px-3 py-2 text-right font-normal">Receita do mês</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {dados.evolucao.map((m) => (
                <tr key={m.mes}>
                  <td className="px-4 py-2">{rotuloMes(m.mes)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{m.novosClientes}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{m.investimentoCentavos === null ? "Não registrado" : formatarMoedaCentavos(m.investimentoCentavos)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatarMoedaCentavos(m.cacCentavos)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatarMoedaCentavos(m.ltvMargemMedioCentavos)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {m.novosClientes === 0 ? "—" : m.ltvJanelaMedioCentavos === null ? "Em maturação" : `${formatarMoedaCentavos(m.ltvJanelaMedioCentavos)} (${m.clientesMaturados})`}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatarMoedaCentavos(m.receitaCentavos)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Painel>

      <div className="grid gap-6 xl:grid-cols-2">
        <Painel titulo="Desempenho por canal de aquisição" icone={Megaphone} semPadding
          descricao={dados.investimentoSemCanalCentavos > 0 ? `${formatarMoedaCentavos(dados.investimentoSemCanalCentavos)} investidos sem canal entram só no CAC geral.` : "CAC por canal usa apenas investimentos atribuídos ao canal."}>
          {dados.canaisPeriodo.length === 0 ? (
            <EstadoVazio icone={Megaphone} titulo="Sem clientes novos ou investimentos no período" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr className="border-b border-border">
                    <th className="px-4 py-2 text-left font-normal">Canal</th>
                    <th className="px-3 py-2 text-right font-normal">Novos</th>
                    <th className="px-3 py-2 text-right font-normal">Investido</th>
                    <th className="px-3 py-2 text-right font-normal">CAC</th>
                    <th className="px-3 py-2 text-right font-normal">LTV receita</th>
                    <th className="px-3 py-2 text-right font-normal">LTV margem</th>
                    <th className="px-3 py-2 text-right font-normal">LTV/CAC</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {dados.canaisPeriodo.map((c) => (
                    <tr key={c.id}>
                      <td className="max-w-[160px] px-4 py-2 [overflow-wrap:anywhere]">{c.nome}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{c.novosClientes}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{c.investimentoCentavos === null ? "—" : formatarMoedaCentavos(c.investimentoCentavos)}</td>
                      <td className="px-3 py-2 text-right tabular-nums" title={c.cac.disponivel ? "Estimativa média do canal" : c.cac.motivo}>
                        {c.cac.disponivel ? formatarMoedaCentavos(c.cac.cacCentavos) : "—"}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatarMoedaCentavos(c.ltvReceitaCentavos)}</td>
                      <td className="px-3 py-2 text-right tabular-nums" title={c.situacaoMargem === "PARCIAL" ? "Estimativa parcial" : undefined}>
                        {c.ltvMargemCentavos === null ? "—" : formatarMoedaCentavos(c.ltvMargemCentavos)}
                        {c.situacaoMargem === "PARCIAL" && <span className="block text-xs text-gold">parcial</span>}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums" title={c.relacao.disponivel ? undefined : c.relacao.motivo}>
                        {c.relacao.disponivel ? `${c.relacao.relacao.toLocaleString("pt-BR")}×` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {dados.campanhas.length > 0 && (
            <div className="border-t border-border px-4 py-3 text-xs text-muted-foreground sm:px-6">
              <p className="mb-2">Investimento por campanha (CAC por campanha indisponível: clientes não são atribuídos a campanhas):</p>
              <div className="flex flex-wrap gap-2">
                {dados.campanhas.map((c) => <Etiqueta key={c.nome}>{c.nome}: {formatarMoedaCentavos(c.valorCentavos)}</Etiqueta>)}
              </div>
            </div>
          )}
        </Painel>

        <Painel titulo="LTV projetado (estimativa)" icone={TrendingUp}
          descricao={`Fórmula: margem média por cliente por mês × tempo de vida médio observado nos clientes inativos (sem transação há mais de ${DIAS_INATIVIDADE} dias). Exige ao menos ${MINIMO_INATIVOS_PROJECAO} clientes inativos.`}>
          {dados.ltv.projetado.disponivel ? (
            <div className="space-y-2 text-sm">
              <p className="font-display text-2xl">{formatarMoedaCentavos(dados.ltv.projetado.ltvProjetadoCentavos)}</p>
              <p className="text-muted-foreground">
                Margem mensal média {formatarMoedaCentavos(dados.ltv.projetado.margemMensalMediaCentavos)} × tempo de vida médio{" "}
                {dados.ltv.projetado.tempoVidaMedioMeses.toLocaleString("pt-BR")} meses (base: {dados.ltv.projetado.clientesInativosBase} clientes inativos).
                É uma estimativa, não um valor realizado.
              </p>
            </div>
          ) : (
            <Aviso tipo="info">Projeção indisponível. {dados.ltv.projetado.motivo}</Aviso>
          )}
        </Painel>
      </div>

      <Painel titulo="Clientes com maior contribuição" icone={Crown} semPadding
        descricao="Ordenado pela margem de contribuição acumulada. “Parcial” = há transações sem comissão apurada ou custo informado.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr className="border-b border-border">
                <th className="px-4 py-2 text-left font-normal">Cliente</th>
                <th className="px-3 py-2 text-right font-normal">Receita</th>
                <th className="px-3 py-2 text-right font-normal">Serviços / produtos / planos</th>
                <th className="px-3 py-2 text-right font-normal">Comissões</th>
                <th className="px-3 py-2 text-right font-normal">Custos</th>
                <th className="px-3 py-2 text-right font-normal">Margem</th>
                <th className="px-3 py-2 text-right font-normal">Visitas · ticket</th>
                <th className="px-3 py-2 text-right font-normal">Primeira / última</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {dados.ranking.map((c) => (
                <tr key={c.clienteId}>
                  <td className="max-w-[180px] px-4 py-2 [overflow-wrap:anywhere]">
                    {c.nome} {c.margemParcial && <Etiqueta tom="ouro">Parcial</Etiqueta>}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatarMoedaCentavos(c.receitaTotalCentavos)}</td>
                  <td className="px-3 py-2 text-right text-xs tabular-nums text-muted-foreground">
                    {formatarMoedaCentavos(c.receitaServicosCentavos)} / {formatarMoedaCentavos(c.receitaProdutosCentavos)} / {formatarMoedaCentavos(c.receitaAssinaturasCentavos)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatarMoedaCentavos(c.comissoesCentavos)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatarMoedaCentavos(c.custosDiretosCentavos)}</td>
                  <td className="px-3 py-2 text-right font-medium tabular-nums">{formatarMoedaCentavos(c.margemContribuicaoCentavos)}</td>
                  <td className="px-3 py-2 text-right text-xs tabular-nums">
                    {c.quantidadeServicos} serv. · {c.quantidadeCompras} compras · {formatarMoedaCentavos(c.ticketMedioCentavos)}
                    {c.frequenciaMediaDias !== null && <span className="block text-muted-foreground">a cada {c.frequenciaMediaDias.toLocaleString("pt-BR")} dias</span>}
                  </td>
                  <td className="px-3 py-2 text-right text-xs tabular-nums">{formatarData(c.primeiraTransacao)} / {formatarData(c.ultimaTransacao)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Painel>

      <Painel titulo="Definições e premissas" icone={Info}>
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
          <li>Período: {formatarData(dados.periodo.dataInicial + "T12:00:00Z")} a {formatarData(dados.periodo.dataFinal + "T12:00:00Z")} (horário de Brasília). População: {p.clientesComTransacao} cliente(s) com ao menos uma transação válida, de {p.clientesCadastrados} cadastrados.</li>
          <li>Transação válida: atendimento concluído, venda concluída (canceladas e estornadas ficam fora) ou pagamento de assinatura.</li>
          <li>Novos na base: primeira transação registrada no período. Cadastro sem transação não conta.</li>
          <li>Visita: atendimento concluído. Um atendimento com vários serviços (ex.: corte, sobrancelha e limpeza) é 1 visita. Ticket médio = receita de serviços ÷ visitas.</li>
          <li>Receita: valor recebido registrado, como no Financeiro. Atendimentos sem valor registrado usam o preço de tabela e aparecem como receita estimada.</li>
          <li>LTV (receita) dos novos: receita dos novos ÷ novos, somente no período ou acumulada até hoje; a base histórica considera todos os clientes.</li>
          <li>LTV (margem): receita − comissões de profissionais − custo dos produtos − custo variável dos serviços (congelado na apuração) − custos diretos lançados para o cliente. Custos atuais não são aplicados ao passado. Não é lucro líquido: despesas fixas não entram. Completa = todas as transações com comissão e custo conhecidos (zero conta como conhecido); parcial = estimativa, tende a superestimar.</li>
          <li>LTV/CAC: calculado apenas com margem completa e com CAC da mesma população e período. LTV 90 dias/CAC: apenas quando todos os novos já têm 90 dias de relacionamento.</li>
          <li>Distribuições ao proprietário, sócios e à barbearia não são descontadas como custo.</li>
          <li>CAC = investimento em aquisição no período (pela competência) ÷ clientes adquiridos no período. Sem despesas registradas, o CAC fica indisponível (diferente de zero).</li>
          <li>O CAC por canal é uma média do canal (estimativa), não um custo individual de cada cliente.</li>
        </ul>
      </Painel>
    </div>
  );
}

const configuracaoGrafico = {
  valor: { label: "Valor", color: "var(--gold)" },
} satisfies ChartConfig;

function GraficoMensal({
  titulo,
  descricao,
  dados,
  campo,
  formatar,
}: {
  titulo: string;
  descricao: string;
  dados: Dados["evolucao"];
  campo: "novosClientes" | "cacCentavos";
  formatar: (valor: number) => string;
}) {
  const pontos = dados.map((m) => ({ mes: rotuloMes(m.mes), valor: m[campo] }));
  const temDados = pontos.some((p) => p.valor !== null && p.valor !== 0);

  return (
    <Painel titulo={titulo} icone={BarChart3} descricao={descricao}>
      {!temDados ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Sem dados no período.</p>
      ) : (
        <ChartContainer config={configuracaoGrafico} className="h-56 w-full">
          <BarChart data={pontos} margin={{ left: 0, right: 8, top: 8 }}>
            <CartesianGrid vertical={false} strokeOpacity={0.15} />
            <XAxis dataKey="mes" tickLine={false} axisLine={false} fontSize={11} />
            <YAxis tickLine={false} axisLine={false} width={64} fontSize={11}
              tickFormatter={(v: number) => (campo === "cacCentavos" ? `R$ ${Math.round(v / 100)}` : String(v))} allowDecimals={false} />
            <ChartTooltip
              cursor={{ fillOpacity: 0.08 }}
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <div className="rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-lg">
                    <p className="text-muted-foreground">{label}</p>
                    <p className="font-medium">{payload[0].value === null || payload[0].value === undefined ? "Indisponível" : formatar(Number(payload[0].value))}</p>
                  </div>
                ) : null
              }
            />
            <Bar dataKey="valor" fill="var(--color-valor)" radius={[4, 4, 0, 0]} maxBarSize={36} />
          </BarChart>
        </ChartContainer>
      )}
    </Painel>
  );
}
