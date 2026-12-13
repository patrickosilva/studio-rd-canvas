import { formatarObservacaoBarbeiro } from "@/lib/observacao-barbeiro";
import {
  useEffect,
  useMemo,
  useState,
} from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  CalendarCheck,
  CheckCircle2,
  Clock,
  History,
  Search,
  Scissors,
} from "lucide-react";

import { PageHeader } from "@/components/dashboard/Sidebar";
import {
  funcionarioListarConcluidosRecentes,
  funcionarioListarSolicitacoes,
} from "@/lib/api/agendamento.functions";

export const Route = createFileRoute("/funcionario/")({
  component: FuncionarioDashboard,
});

type AgendamentoOperacional = {
  id: string;
  inicio: string | Date;
  fim: string | Date;
  status: string;
  observacaoCliente: string | null;
  cliente: {
    id: string;
    nome: string;
    email: string | null;
    telefone: string | null;
  };
  servico: {
    nome: string;
    duracaoMinutos: number;
    precoCentavos: number;
  };
  profissional: {
    id: string;
    nome: string;
  };
};

type AtendimentoConcluido = {
  id: string;
  inicio: string | Date;
  fim: string | Date;
  pagoEm: string | Date | null;
  formaPagamento: string | null;
  valorPagoCentavos: number | null;
  observacaoCliente: string | null;
  observacaoInterna: string | null;
  observacaoPagamento: string | null;
  cliente: { id: string; nome: string };
  profissional: { id: string; nome: string };
  servico: { nome: string; precoCentavos: number };
  /** Serviços ativos (principal + extras); vazio em atendimentos antigos. */
  itens: Array<{ id: string; origem: string; nomeServico: string }>;
};

function formatarMoeda(centavos: number): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(centavos / 100);
}

function ehMesmoDia(data: string | Date, referencia: Date): boolean {
  const dataComparada = new Date(data);

  return (
    dataComparada.getFullYear() === referencia.getFullYear() &&
    dataComparada.getMonth() === referencia.getMonth() &&
    dataComparada.getDate() === referencia.getDate()
  );
}

function formatarDataHora(valor: string | Date): string {
  const data = new Date(valor);

  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(data);
}

function traduzirStatus(status: string): string {
  const mapa: Record<string, string> = {
    SOLICITADO: "Solicitado",
    CONFIRMADO: "Confirmado",
  };

  return mapa[status] ?? status;
}

function obterClasseStatus(status: string): string {
  if (status === "CONFIRMADO") {
    return "bg-gold-soft text-gold";
  }

  return "border border-border bg-background text-muted-foreground";
}

function FuncionarioDashboard() {
  const carregarSolicitacoes = useServerFn(
    funcionarioListarSolicitacoes,
  );

  const carregarConcluidos = useServerFn(funcionarioListarConcluidosRecentes);
  const [concluidos, setConcluidos] = useState<AtendimentoConcluido[]>([]);
  const [erroHistorico, setErroHistorico] = useState("");
  const [buscaHistorico, setBuscaHistorico] = useState("");
  const [detalheAbertoId, setDetalheAbertoId] = useState<string | null>(null);
  const [agendamentos, setAgendamentos] = useState<
    AgendamentoOperacional[]
  >([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");

  async function carregarDados() {
    setCarregando(true);
    setErro("");

    try {
      const resposta = await carregarSolicitacoes();

      setAgendamentos(resposta);
    } catch (error) {
      console.error(error);

      setErro("Não foi possível carregar o painel operacional.");
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    void carregarDados();
    void carregarConcluidos().then((itens) => {
      setConcluidos(itens);
      setErroHistorico("");
    }).catch((error) => {
      console.error(error);
      setErroHistorico("Não foi possível carregar os atendimentos concluídos.");
    });
  }, []);

  const concluidosFiltrados = useMemo(() => {
    const termo = buscaHistorico.trim().toLocaleLowerCase("pt-BR");
    return termo
      ? concluidos.filter((item) => [item.cliente.nome, item.servico.nome, item.profissional.nome]
          .some((valor) => valor.toLocaleLowerCase("pt-BR").includes(termo)))
      : concluidos;
  }, [concluidos, buscaHistorico]);

  const resumo = useMemo(() => {
    const hoje = new Date();

    const solicitados = agendamentos.filter(
      (agendamento) => agendamento.status === "SOLICITADO",
    );

    const confirmados = agendamentos.filter(
      (agendamento) => agendamento.status === "CONFIRMADO",
    );

    const confirmadosHoje = confirmados.filter((agendamento) =>
      ehMesmoDia(agendamento.inicio, hoje),
    );

    return {
      solicitados: solicitados.length,
      confirmados: confirmados.length,
      confirmadosHoje: confirmadosHoje.length,
    };
  }, [agendamentos]);

  const proximosAtendimentos = useMemo(
    () =>
      agendamentos
        .filter(
          (agendamento) =>
            agendamento.status === "SOLICITADO" ||
            agendamento.status === "CONFIRMADO",
        )
        .sort(
          (a, b) =>
            new Date(a.inicio).getTime() -
            new Date(b.inicio).getTime(),
        )
        .slice(0, 5),
    [agendamentos],
  );

  const cards = [
    {
      label: "Solicitações pendentes",
      value: String(resumo.solicitados),
      icon: CalendarCheck,
      descricao: "Pedidos aguardando confirmação ou recusa.",
    },
    {
      label: "Confirmados hoje",
      value: String(resumo.confirmadosHoje),
      icon: Scissors,
      descricao: "Atendimentos confirmados para hoje.",
    },
    {
      label: "Confirmados no total",
      value: String(resumo.confirmados),
      icon: CheckCircle2,
      descricao: "Horários aceitos e ainda não concluídos.",
    },
  ];

  return (
    <div className="max-w-7xl p-8 lg:p-12">
      <PageHeader
        title="Painel do funcionário"
        subtitle="Acompanhe as solicitações e atendimentos operacionais do Studio RD."
        actions={
          <Link
            to="/funcionario/solicitacoes"
            className="inline-flex h-10 items-center rounded-full bg-gold px-5 text-sm font-medium text-gold-foreground transition hover:opacity-90"
          >
            Ver agenda
          </Link>
        }
      />

      {erro && (
        <div
          role="alert"
          className="mb-6 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {erro}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        {cards.map((card) => (
          <section
            key={card.label}
            className="rounded-2xl border border-border bg-surface p-6"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs uppercase tracking-widest text-muted-foreground">
                {card.label}
              </span>

              <card.icon className="h-4 w-4 text-gold" />
            </div>

            <div className="mt-3 text-3xl font-display">
              {carregando ? "..." : card.value}
            </div>

            <p className="mt-2 text-xs text-muted-foreground">
              {card.descricao}
            </p>
          </section>
        ))}
      </div>

      <section className="mt-10 overflow-hidden rounded-2xl border border-border bg-surface">
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div>
            <h2 className="text-sm font-medium">
              Próximos movimentos da agenda
            </h2>

            <p className="mt-1 text-xs text-muted-foreground">
              Solicitações pendentes e horários confirmados.
            </p>
          </div>

          <Clock className="h-4 w-4 text-gold" />
        </div>

        {carregando ? (
          <div className="px-6 py-10">
            <p className="text-sm text-muted-foreground">
              Carregando agenda operacional...
            </p>
          </div>
        ) : proximosAtendimentos.length === 0 ? (
          <div className="flex min-h-56 flex-col items-center justify-center px-6 py-10 text-center">
            <CalendarCheck className="h-10 w-10 text-muted-foreground" />

            <h3 className="mt-4 text-lg font-display">
              Nenhum movimento pendente
            </h3>

            <p className="mt-2 max-w-md text-sm text-muted-foreground">
              Quando houver solicitações ou horários confirmados, eles
              aparecerão aqui.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {proximosAtendimentos.map((agendamento) => (
              <article
                key={agendamento.id}
                className="flex flex-col gap-4 px-6 py-5 lg:flex-row lg:items-center lg:justify-between"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-3">
                    <h3 className="font-medium">
                      {agendamento.servico.nome}
                    </h3>

                    <span
                      className={`rounded-full px-3 py-1 text-xs ${obterClasseStatus(
                        agendamento.status,
                      )}`}
                    >
                      {traduzirStatus(agendamento.status)}
                    </span>
                  </div>

                  <p className="mt-2 text-sm text-muted-foreground">
                    {formatarDataHora(agendamento.inicio)} ·{" "}
                    {agendamento.profissional.nome}
                  </p>

                  <p className="mt-1 text-sm text-muted-foreground">
                    Cliente: {agendamento.cliente.nome}
                  </p>
                </div>

                <Link
                  to="/funcionario/solicitacoes"
                  search={atalhoAtendimento(agendamento)}
                  className="inline-flex h-9 w-fit items-center rounded-full border border-border px-4 text-sm transition hover:bg-surface-elevated"
                >
                  Gerenciar
                </Link>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="mt-8 overflow-hidden rounded-2xl border border-border bg-surface">
        <div className="flex flex-col gap-3 border-b border-border px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-medium"><History className="h-4 w-4 text-gold" /> Últimos atendimentos concluídos</h2>
            <p className="mt-1 text-xs text-muted-foreground">Até 40 conclusões recentes, somente para consulta. Histórico completo por período disponível na agenda.</p>
          </div>
          <label className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2">
            <Search className="h-4 w-4 text-muted-foreground" />
            <input aria-label="Buscar atendimentos concluídos" value={buscaHistorico} onChange={(evento) => setBuscaHistorico(evento.target.value)} placeholder="Buscar cliente ou serviço" className="w-full min-w-0 bg-transparent text-sm outline-none sm:w-48" />
          </label>
        </div>
        {erroHistorico ? <p role="alert" className="px-6 py-5 text-sm text-destructive">{erroHistorico}</p> :
          concluidosFiltrados.length === 0 ? <p className="px-6 py-8 text-sm text-muted-foreground">Nenhum atendimento concluído encontrado.</p> : (
          <div className="divide-y divide-border">
            {concluidosFiltrados.map((item) => (
              <article key={item.id} className="px-6 py-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-medium [overflow-wrap:anywhere]">{item.itens.length > 1 ? item.itens.map((i) => i.nomeServico).join(" + ") : item.servico.nome} <span className="text-xs text-gold">· Concluído{item.itens.length > 1 ? ` · ${item.itens.length} serviços` : ""}</span></h3>
                    <p className="mt-1 text-sm text-muted-foreground">{formatarDataHora(item.inicio)} · {item.profissional.nome} · Cliente: {item.cliente.nome}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                  <Link
                    to="/funcionario/solicitacoes"
                    search={atalhoAtendimento(item)}
                    className="inline-flex items-center rounded-full border border-gold/40 px-4 py-2 text-sm text-gold transition hover:bg-surface-elevated"
                  >
                    Serviços
                  </Link>
                  <button type="button" aria-expanded={detalheAbertoId === item.id} onClick={() => setDetalheAbertoId((atual) => atual === item.id ? null : item.id)} className="rounded-full border border-border px-4 py-2 text-sm transition hover:bg-surface-elevated">
                    {detalheAbertoId === item.id ? "Ocultar detalhes" : "Ver detalhes"}
                  </button>
                  </div>
                </div>
                {detalheAbertoId === item.id && (
                  <div className="mt-4 space-y-3 rounded-xl border border-gold/20 bg-background/40 p-4 text-sm">
                    <p><span className="text-muted-foreground">Valor recebido:</span> {item.valorPagoCentavos == null ? "Não registrado" : formatarMoeda(item.valorPagoCentavos)} · <span className="text-muted-foreground">Pagamento:</span> {item.formaPagamento?.replaceAll("_", " ") ?? "Não informado"}</p>
                    <div><p className="font-medium text-gold">Observação interna do barbeiro</p><p className="mt-1 whitespace-pre-wrap break-words">{formatarObservacaoBarbeiro(item.observacaoInterna) || "Sem observação registrada."}</p></div>
                    {item.observacaoPagamento && <div><p className="font-medium text-muted-foreground">Observação de pagamento</p><p className="mt-1 whitespace-pre-wrap break-words">{item.observacaoPagamento}</p></div>}
                    {item.observacaoCliente && <div><p className="font-medium text-muted-foreground">Observação do cliente</p><p className="mt-1 whitespace-pre-wrap break-words">{item.observacaoCliente}</p></div>}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/**
 * Abre a agenda no dia do atendimento com os detalhes (e o painel de
 * serviços) já abertos. Usa o dia local do navegador, como a própria agenda.
 */
function atalhoAtendimento(agendamento: { id: string; inicio: string | Date }) {
  const inicio = new Date(agendamento.inicio);
  const data = [
    inicio.getFullYear(),
    String(inicio.getMonth() + 1).padStart(2, "0"),
    String(inicio.getDate()).padStart(2, "0"),
  ].join("-");

  return { data, agendamento: agendamento.id };
}
