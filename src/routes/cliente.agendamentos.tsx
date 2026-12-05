import {
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import {
  createFileRoute,
  Link,
  redirect,
} from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  Calendar,
  Crown,
  CheckCircle2,
  Clock,
  TicketPercent,
  Scissors,
  UserRound,
} from "lucide-react";

import { PageHeader } from "@/components/dashboard/Sidebar";
import {
  CardProfissional,
  GradeProfissionais,
  colunasParaQuantidade,
} from "@/components/agendamento/CardProfissional";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  useInvalidarOcupacaoAgenda,
  useOcupacaoAgenda,
} from "@/hooks/use-ocupacao-agenda";
import {
  FUNCIONAMENTO_POR_DIA,
  calcularHorariosDisponiveis,
  diaSemanaDaData,
  periodoDoHorario,
  proximosDiasDeFuncionamento,
} from "@/lib/agenda-regras";
import {
  listarProfissionaisAgendamentoOnline,
  listarServicosAtivos,
} from "@/lib/api/catalogo.functions";
import { listarMinhaAssinaturaAtiva } from "@/lib/api/assinatura.functions";
import { obterMinhaConta } from "@/lib/api/conta.functions";
import { validarMeuCupomParaAgendamento } from "@/lib/api/cupons.functions";
import {
  clienteCancelarAgendamento,
  listarIndisponibilidadesAgenda,
  listarMeusAgendamentos,
  solicitarAgendamento,
} from "@/lib/api/agendamento.functions";

export const Route = createFileRoute("/cliente/agendamentos")({
  component: AgendamentosPage,

  beforeLoad: ({ context, location }) => {
    const { usuario } = context;

    if (!usuario) {
      throw redirect({
        to: "/login",
        search: {
          redirect: location.href,
        },
      });
    }

    if (usuario.papel === "FUNCIONARIO") {
      throw redirect({
        to: "/funcionario/solicitacoes",
      });
    }

    if (usuario.papel === "DONO") {
      throw redirect({
        to: "/admin/agenda",
      });
    }

    if (usuario.papel !== "CLIENTE") {
      throw redirect({
        to: "/",
      });
    }
  },
});

type Servico = {
  id: string;
  nome: string;
  descricao: string | null;
  duracaoMinutos: number;
  precoCentavos: number;
};

type Profissional = {
  id: string;
  nome: string;
  descricao: string | null;
  fotoUrl: string | null;
};

type CupomAplicado = {
  codigo: string;
  descontoCentavos: number;
  precoOriginalCentavos: number;
  valorFinalCentavos: number;
};


type Agendamento = {
  id: string;
  inicio: string | Date;
  fim: string | Date;
  status: string;
  pretendeUsarAssinatura: boolean;
  precoOriginalCentavos: number | null;
  descontoCupomCentavos: number | null;
  valorFinalCentavos: number | null;
  cupomCodigo: string | null;
  observacaoCliente: string | null;
  motivoRecusa: string | null;
  motivoCancelamento: string | null;
  canceladoEm: string | Date | null;
  servico: {
    nome: string;
    duracaoMinutos: number;
    precoCentavos: number;
  };
  profissional: {
    nome: string;
  };
};

type IndisponibilidadeAgenda = {
  id: string;
  tipo: "AGENDAMENTO" | "BLOQUEIO";
  inicio: string | Date;
  fim: string | Date;
  motivo: string | null;
};

const funcionamentoPorDia = FUNCIONAMENTO_POR_DIA;

function formatarMoeda(precoCentavos: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(precoCentavos / 100);
}

function obterNomeDia(dataInput: string): string {
  const [ano, mes, dia] = dataInput.split("-").map(Number);

  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(ano, mes - 1, dia)));
}

// O backend interpreta "AAAA-MM-DDTHH:MM" no fuso da barbearia.
function criarInicioIsoLocal(
  dataInput: string,
  horario: string,
): string {
  return `${dataInput}T${horario}`;
}

function formatarDataHora(valor: string | Date): string {
  const data = new Date(valor);

  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Sao_Paulo",
  }).format(data);
}

function traduzirStatus(status: string): string {
  const mapa: Record<string, string> = {
    SOLICITADO: "Solicitado",
    CONFIRMADO: "Confirmado",
    RECUSADO: "Recusado",
    CANCELADO_CLIENTE: "Cancelado por você",
    CANCELADO_FUNCIONARIO: "Cancelado pela equipe",
    CONCLUIDO: "Concluído",
    FALTOU: "Não compareceu",
  };

  return mapa[status] ?? status;
}

type AssinaturaResumo = {
  saldoCortes: number;
  vigenciaFim: string | Date;
  plano: { nome: string };
};

function AgendamentosPage() {
  const carregarAssinatura = useServerFn(listarMinhaAssinaturaAtiva);
  const carregarConta = useServerFn(obterMinhaConta);
  // null = ainda não verificado; o servidor também bloqueia sem CPF.
  const [cadastroSemCpf, setCadastroSemCpf] = useState<boolean | null>(null);
  const carregarServicos = useServerFn(listarServicosAtivos);
  const carregarProfissionais = useServerFn(
    listarProfissionaisAgendamentoOnline,
  );

  const carregarMeusAgendamentos = useServerFn(
    listarMeusAgendamentos,
  );
  const enviarSolicitacao = useServerFn(solicitarAgendamento);
  const validarCupom = useServerFn(
    validarMeuCupomParaAgendamento,
  );
  const cancelarAgendamento = useServerFn(
    clienteCancelarAgendamento,
  );
  const buscarIndisponibilidades = useServerFn(
    listarIndisponibilidadesAgenda,
  );

  const [agendamentoCancelamentoId, setAgendamentoCancelamentoId] =
    useState("");
  const [motivoCancelamentoModal, setMotivoCancelamentoModal] =
    useState("");

  const [servicos, setServicos] = useState<Servico[]>([]);
  const [profissionais, setProfissionais] = useState<Profissional[]>(
    [],
  );
  const [agendamentos, setAgendamentos] = useState<Agendamento[]>(
    [],
  );

  const [servicoId, setServicoId] = useState("");
  const [profissionalId, setProfissionalId] = useState("");
  const [dataSelecionada, setDataSelecionada] = useState("");
  const [horarioSelecionado, setHorarioSelecionado] = useState("");
  const [cupomCodigo, setCupomCodigo] = useState("");
  const [cupomAplicado, setCupomAplicado] =
    useState<CupomAplicado | null>(null);
  const [validandoCupom, setValidandoCupom] = useState(false);
  const [erroCupom, setErroCupom] = useState("");

  const [observacao, setObservacao] = useState("");
  const [assinatura, setAssinatura] = useState<AssinaturaResumo | null>(null);
  const [usarAssinatura, setUsarAssinatura] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [cancelandoId, setCancelandoId] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");

  const proximosDias = useMemo(
    () => proximosDiasDeFuncionamento(),
    [],
  );

  const servicoSelecionado = useMemo(
    () =>
      servicos.find((servico) => servico.id === servicoId) ??
      null,
    [servicos, servicoId],
  );

  const invalidarOcupacao = useInvalidarOcupacaoAgenda();

  // Ocupação somente do profissional selecionado, em cache próprio por
  // profissional + dia (nunca mistura agendas).
  const ocupacao = useOcupacaoAgenda<IndisponibilidadeAgenda>({
    escopo: "autenticada",
    profissionalId,
    data: dataSelecionada,
    buscar: async (profissional, data) => {
      const resultado = await buscarIndisponibilidades({
        data: { profissionalId: profissional, data },
      });

      if (!resultado.sucesso) {
        throw new Error(resultado.mensagem);
      }

      return resultado.intervalos;
    },
  });

  const horariosFiltrados = useMemo(() => {
    if (!servicoSelecionado || !dataSelecionada || !ocupacao.pronto) {
      return [];
    }

    return calcularHorariosDisponiveis({
      dataInput: dataSelecionada,
      duracaoMinutos: servicoSelecionado.duracaoMinutos,
      indisponibilidades: ocupacao.intervalos,
    });
  }, [
    servicoSelecionado,
    dataSelecionada,
    ocupacao.pronto,
    ocupacao.intervalos,
  ]);

  const horariosPorPeriodo = useMemo(() => {
    const ordem = ["Manhã", "Tarde", "Noite"] as const;

    return ordem
      .map((periodo) => ({
        periodo,
        horarios: horariosFiltrados.filter(
          (horario) => periodoDoHorario(horario) === periodo,
        ),
      }))
      .filter((grupo) => grupo.horarios.length > 0);
  }, [horariosFiltrados]);

  const formularioCompleto =
    servicoId &&
    profissionalId &&
    dataSelecionada &&
    horarioSelecionado;

  function abrirModalCancelamento(agendamentoId: string) {
    setMotivoCancelamentoModal("");
    setAgendamentoCancelamentoId(agendamentoId);
  }

  function fecharModalCancelamento() {
    setAgendamentoCancelamentoId("");
    setMotivoCancelamentoModal("");
  }

  async function carregarDados() {
    setCarregando(true);
    setErro("");

    try {
      const [
        servicosResposta,
        profissionaisResposta,
        agendamentosResposta,
        assinaturaResposta,
      ] = await Promise.all([
        carregarServicos(),
        carregarProfissionais(),
        carregarMeusAgendamentos(),
        carregarAssinatura(),
      ]);

      setServicos(servicosResposta);
      setProfissionais(profissionaisResposta);
      setAgendamentos(agendamentosResposta);

      carregarConta()
        .then((conta) => {
          if (conta.autenticado) {
            setCadastroSemCpf(!conta.usuario.cpfMascarado);
          }
        })
        .catch(() => setCadastroSemCpf(null));
      setAssinatura(assinaturaResposta);
      if (!assinaturaResposta || assinaturaResposta.saldoCortes <= 0) {
        setUsarAssinatura(false);
      }

      if (!servicoId && servicosResposta[0]) {
        setServicoId(servicosResposta[0].id);
      }


      if (!dataSelecionada && proximosDias[0]) {
        setDataSelecionada(proximosDias[0]);
      }
    } catch (error) {
      console.error(error);

      setErro("Não foi possível carregar seus agendamentos.");
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    void carregarDados();
  }, []);

  // Mantém a seleção apenas enquanto continuar válida para o profissional,
  // dia e serviço atuais (só decide depois que a ocupação certa chegou).
  useEffect(() => {
    if (
      horarioSelecionado &&
      ocupacao.pronto &&
      !horariosFiltrados.includes(horarioSelecionado)
    ) {
      setHorarioSelecionado("");
    }
  }, [horariosFiltrados, horarioSelecionado, ocupacao.pronto]);

  async function handleAplicarCupom() {
    setErroCupom("");
    setCupomAplicado(null);

    if (!servicoSelecionado) {
      setErroCupom("Escolha um serviço antes de aplicar o cupom.");
      return;
    }

    if (usarAssinatura) {
      setErroCupom("Para utilizar a assinatura, não aplique cupom neste agendamento.");
      return;
    }

    if (!cupomCodigo.trim()) {
      setErroCupom("Informe o código do cupom.");
      return;
    }

    setValidandoCupom(true);

    try {
      const resultado = await validarCupom({
        data: {
          codigo: cupomCodigo,
          servicoId: servicoSelecionado.id,
        },
      });

      if (!resultado.sucesso) {
        setErroCupom(resultado.mensagem);
        return;
      }

      setCupomAplicado({
        codigo: resultado.codigo,
        descontoCentavos:
          resultado.descontoCentavos,
        precoOriginalCentavos:
          resultado.precoOriginalCentavos,
        valorFinalCentavos:
          resultado.valorFinalCentavos,
      });

      setCupomCodigo(resultado.codigo);
    } catch (error) {
      console.error(error);
      setErroCupom("Não foi possível validar o cupom.");
    } finally {
      setValidandoCupom(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setMensagem("");
    setErro("");

    if (
      !servicoId ||
      !profissionalId ||
      !dataSelecionada ||
      !horarioSelecionado
    ) {
      setErro("Escolha serviço, profissional, dia e horário.");
      return;
    }

    setEnviando(true);

    try {
      const resultado = await enviarSolicitacao({
        data: {
          servicoId,
          profissionalId,
          inicio: criarInicioIsoLocal(
            dataSelecionada,
            horarioSelecionado,
          ),
          observacaoCliente: observacao,
          cupomCodigo: usarAssinatura ? "" : cupomAplicado?.codigo ?? "",
          pretendeUsarAssinatura: usarAssinatura,
        },
      });

      if (!resultado.sucesso) {
        if ("exigeCpf" in resultado && resultado.exigeCpf) {
          setCadastroSemCpf(true);
        }

        setErro(resultado.mensagem);
        // O horário pode ter sido ocupado durante o preenchimento.
        await invalidarOcupacao();
        return;
      }

      setMensagem(resultado.mensagem);
      setObservacao("");
      setUsarAssinatura(false);
      setCupomCodigo("");
      setCupomAplicado(null);
      setErroCupom("");
      setHorarioSelecionado("");

      await Promise.all([carregarDados(), invalidarOcupacao()]);
    } catch (error) {
      console.error(error);

      setErro("Não foi possível enviar a solicitação.");
    } finally {
      setEnviando(false);
    }
  }

  async function handleCancelarAgendamento(
    agendamentoId: string,
    motivoCancelamento: string,
  ) {
    setMensagem("");
    setErro("");
    setCancelandoId(agendamentoId);

    try {
      const resultado = await cancelarAgendamento({
        data: {
          agendamentoId,
          motivoCancelamento,
        },
      });

      if (!resultado.sucesso) {
        setErro(resultado.mensagem);
        return;
      }

      setMensagem(resultado.mensagem);
      fecharModalCancelamento();

      await Promise.all([carregarDados(), invalidarOcupacao()]);
    } catch (error) {
      console.error(error);

      setErro("Não foi possível cancelar o agendamento.");
    } finally {
      setCancelandoId("");
    }
  }

  async function handleConfirmarCancelamentoModal() {
    if (!agendamentoCancelamentoId) {
      return;
    }

    await handleCancelarAgendamento(
      agendamentoCancelamentoId,
      motivoCancelamentoModal,
    );
  }

  return (
    <div className="max-w-7xl p-8 lg:p-12">
      <PageHeader
        title="Agendamentos"
        subtitle="Solicite um horário e acompanhe o status dos seus pedidos."
      />

      {cadastroSemCpf && (
        <div
          role="status"
          className="mb-6 flex flex-col gap-3 rounded-xl border border-gold/40 bg-gold-soft px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"
        >
          <span className="min-w-0">
            Complete seu cadastro: informe o CPF para fazer novos agendamentos. Seus agendamentos
            atuais e o histórico continuam disponíveis.
          </span>
          <Link
            to="/cliente/perfil"
            hash="cpf"
            className="inline-flex h-9 shrink-0 items-center justify-center rounded-full border border-gold px-4 text-xs text-gold transition hover:bg-gold-soft/80"
          >
            Informar CPF
          </Link>
        </div>
      )}

      {erro && (
        <div
          role="alert"
          className="mb-6 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {erro}
        </div>
      )}

      {mensagem && (
        <div className="mb-6 rounded-xl border border-gold/30 bg-gold-soft px-4 py-3 text-sm text-gold">
          {mensagem}
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
        <section className="rounded-2xl border border-border bg-surface p-6">
          <div className="mb-6 flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-full bg-gold-soft">
              <Calendar className="h-5 w-5 text-gold" />
            </div>

            <div>
              <h2 className="font-display text-lg">
                Solicitar horário
              </h2>

              <p className="text-sm text-muted-foreground">
                Escolha o serviço, profissional, dia e horário.
              </p>
            </div>
          </div>

          {carregando ? (
            <p className="text-sm text-muted-foreground">
              Carregando opções...
            </p>
          ) : servicos.length === 0 || profissionais.length === 0 ? (
            <div className="rounded-xl border border-border bg-background/40 p-5 text-sm text-muted-foreground">
              Ainda é necessário cadastrar ao menos um serviço e um
              profissional ativo nas configurações do admin.
            </div>
          ) : (
            <form
              className="space-y-6"
              onSubmit={handleSubmit}
            >
              {/* Escolha Premium antes de qualquer etapa do agendamento. */}
              {assinatura && (
                <fieldset className="rounded-2xl border border-gold/50 bg-gold-soft/20 p-4">
                  <legend className="sr-only">Forma de pagamento do atendimento</legend>
                  <div className="flex items-center gap-2 text-gold">
                    <Crown className="h-5 w-5" aria-hidden="true" />
                    <strong>Seu RD Black está ativo</strong>
                  </div>
                  <p className="mt-2 text-sm">
                    Plano {assinatura.plano.nome} · {assinatura.saldoCortes} corte(s) disponível(is)
                  </p>
                  {assinatura.saldoCortes > 0 ? (
                    <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-xl border border-gold/30 bg-background/40 p-3 text-sm">
                      <input
                        type="checkbox"
                        className="mt-1 accent-amber-500"
                        checked={usarAssinatura}
                        onChange={(event) => {
                          setUsarAssinatura(event.target.checked);
                          if (event.target.checked) {
                            setCupomAplicado(null);
                            setCupomCodigo("");
                            setErroCupom("");
                          }
                        }}
                      />
                      <span>
                        <strong>Usar 1 corte do meu RD Black neste agendamento</strong>
                        <span className="mt-1 block text-xs text-muted-foreground">
                          Selecione antes de escolher serviço, profissional e horário. O corte não é descontado agora: a equipe registra o uso somente ao concluir o atendimento, após conferir saldo e vigência.
                        </span>
                      </span>
                    </label>
                  ) : (
                    <p className="mt-2 text-sm text-muted-foreground">
                      Você não tem cortes disponíveis neste momento. Pode agendar com pagamento avulso.
                    </p>
                  )}
                </fieldset>
              )}

              <div className="space-y-2">
                <Label htmlFor="servico">
                  Serviço
                </Label>

                <select
                  id="servico"
                  value={servicoId}
                  onChange={(event) => {
                    setServicoId(event.target.value);
                    setHorarioSelecionado("");
                    setCupomAplicado(null);
                    setErroCupom("");
                  }}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  {servicos.map((servico) => (
                    <option
                      key={servico.id}
                      value={servico.id}
                    >
                      {servico.nome} · {servico.duracaoMinutos} min ·{" "}
                      {formatarMoeda(servico.precoCentavos)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <Label>Escolha o profissional</Label>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  Selecione quem vai te atender. Os horários abaixo serão
                  recalculados usando somente a agenda desse profissional.
                </p>

                <div className="mt-4">
                  <GradeProfissionais
                    colunasMaximas={colunasParaQuantidade(profissionais.length)}
                  >
                    {profissionais.map((profissional) => (
                      <CardProfissional
                        key={profissional.id}
                        profissional={profissional}
                        ativo={profissional.id === profissionalId}
                        onSelecionar={() => {
                          setProfissionalId(profissional.id);
                          setHorarioSelecionado("");
                        }}
                      />
                    ))}
                  </GradeProfissionais>
                </div>
              </div>

              <div>
                <Label>Dia</Label>

                {!profissionalId ? (
                  <div className="mt-3 border-l-2 border-gold/50 px-4 py-3 text-sm text-muted-foreground">
                    Escolha primeiro o profissional para consultar a agenda dele.
                  </div>
                ) : (
                  <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {proximosDias.map((dia) => {
                      const ativo = dia === dataSelecionada;
                      const regra =
                        funcionamentoPorDia[diaSemanaDaData(dia)];

                      return (
                        <button
                          key={dia}
                          type="button"
                          onClick={() => {
                            setDataSelecionada(dia);
                            setHorarioSelecionado("");
                          }}
                          className={`border px-4 py-3 text-left text-sm transition ${
                            ativo
                              ? "border-gold bg-gold-soft/40 text-gold"
                              : "border-border bg-background/30 hover:border-gold/50"
                          }`}
                        >
                          <span className="block font-medium capitalize">
                            {obterNomeDia(dia)}
                          </span>

                          <span className="mt-1 block text-xs text-muted-foreground">
                            {regra.abre} às {regra.fecha}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <Label>
                  Horário
                </Label>

                {!servicoSelecionado ||
                !profissionalId ||
                !dataSelecionada ? (
                  <div className="mt-3 border-l-2 border-gold/50 px-4 py-3 text-sm text-muted-foreground">
                    Escolha o profissional e o dia para ver os horários disponíveis.
                  </div>
                ) : ocupacao.carregando ? (
                  <div
                    role="status"
                    className="mt-3 border border-border bg-background/30 p-4 text-sm text-muted-foreground"
                  >
                    Carregando a agenda deste profissional...
                  </div>
                ) : ocupacao.erro ? (
                  <div
                    role="alert"
                    className="mt-3 flex flex-col gap-3 border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between"
                  >
                    <span>Não foi possível carregar os horários agora.</span>
                    <button
                      type="button"
                      onClick={() => void ocupacao.recarregar()}
                      className="inline-flex h-9 shrink-0 items-center justify-center rounded-full border border-destructive/40 px-4 text-xs"
                    >
                      Tentar novamente
                    </button>
                  </div>
                ) : horariosFiltrados.length === 0 ? (
                  <div className="mt-3 border border-border bg-background/30 p-4 text-sm text-muted-foreground">
                    Nenhum horário disponível para este serviço,
                    profissional e dia.
                  </div>
                ) : (
                  <div className="mt-4 space-y-6">
                    {horariosPorPeriodo.map((grupo) => (
                      <div key={grupo.periodo}>
                        <div className="mb-3 flex items-center gap-3">
                          <span className="text-sm font-medium">
                            {grupo.periodo}
                          </span>
                          <span className="h-px flex-1 bg-border" />
                          <span className="text-xs text-muted-foreground">
                            {grupo.horarios.length}{" "}
                            {grupo.horarios.length === 1
                              ? "horário"
                              : "horários"}
                          </span>
                        </div>

                        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-5">
                          {grupo.horarios.map((horario) => {
                            const ativo =
                              horario === horarioSelecionado;

                            return (
                              <button
                                key={horario}
                                type="button"
                                onClick={() =>
                                  setHorarioSelecionado(horario)
                                }
                                className={`border px-3 py-3 text-sm transition ${
                                  ativo
                                    ? "border-gold bg-gold-soft/40 text-gold"
                                    : "border-border bg-background/30 hover:border-gold/50"
                                }`}
                              >
                                {horario}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {servicoSelecionado && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Este serviço ocupa {servicoSelecionado.duracaoMinutos} minutos
                    na agenda. Os horários aparecem de 10 em 10 minutos, mas só
                    ficam disponíveis quando o serviço inteiro cabe.
                  </p>
                )}
              </div>

              <div className="rounded-2xl border border-border bg-background/40 p-4">
                <div className="flex items-center gap-2">
                  <TicketPercent className="h-4 w-4 text-gold" />
                  <Label htmlFor="cupom">
                    Cupom de desconto
                  </Label>
                </div>

                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <Input
                    id="cupom"
                    value={cupomCodigo}
                    onChange={(event) => {
                      setCupomCodigo(
                        event.target.value
                          .toUpperCase()
                          .replace(/\s+/g, ""),
                      );
                      setCupomAplicado(null);
                      setErroCupom("");
                    }}
                    placeholder="Ex.: HALLOWEEN20"
                    className="uppercase"
                  />

                  <Button
                    type="button"
                    variant="outline"
                    disabled={validandoCupom || !cupomCodigo.trim()}
                    onClick={() => void handleAplicarCupom()}
                    className="shrink-0"
                  >
                    {validandoCupom
                      ? "Validando..."
                      : "Aplicar"}
                  </Button>
                </div>

                {erroCupom && (
                  <p className="mt-2 text-xs text-destructive">
                    {erroCupom}
                  </p>
                )}

                {cupomAplicado && (
                  <div className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm">
                    <p className="font-medium text-emerald-400">
                      Cupom {cupomAplicado.codigo} aplicado
                    </p>

                    <div className="mt-2 grid gap-1 text-xs text-muted-foreground">
                      <span>
                        Valor original:{" "}
                        {formatarMoeda(
                          cupomAplicado.precoOriginalCentavos,
                        )}
                      </span>
                      <span>
                        Desconto: -{" "}
                        {formatarMoeda(
                          cupomAplicado.descontoCentavos,
                        )}
                      </span>
                      <strong className="text-sm text-foreground">
                        Total previsto:{" "}
                        {formatarMoeda(
                          cupomAplicado.valorFinalCentavos,
                        )}
                      </strong>
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="observacao">
                  Observação para a equipe
                </Label>

                <Input
                  id="observacao"
                  value={observacao}
                  onChange={(event) =>
                    setObservacao(event.target.value)
                  }
                  placeholder="Ex: preferência de corte, atraso previsto, detalhe importante..."
                />
              </div>

              <Button
                type="submit"
                disabled={enviando || !formularioCompleto || !ocupacao.pronto}
                className="w-full"
              >
                <CheckCircle2 className="mr-2 h-4 w-4" />
                {enviando
                  ? "Enviando solicitação..."
                  : "Enviar solicitação"}
              </Button>
            </form>
          )}
        </section>

        <section className="self-start rounded-2xl border border-border bg-surface p-6">
          <div className="mb-6 flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-full bg-gold-soft">
              <Clock className="h-5 w-5 text-gold" />
            </div>

            <div>
              <h2 className="font-display text-lg">
                Meus pedidos
              </h2>

              <p className="text-sm text-muted-foreground">
                Acompanhe solicitações e confirmações.
              </p>
            </div>
          </div>

          {carregando ? (
            <p className="text-sm text-muted-foreground">
              Carregando pedidos...
            </p>
          ) : agendamentos.length === 0 ? (
            <div className="flex min-h-56 flex-col items-center justify-center rounded-xl border border-border bg-background/40 p-6 text-center">
              <Scissors className="h-8 w-8 text-muted-foreground" />

              <h3 className="mt-4 font-medium">
                Nenhum agendamento solicitado
              </h3>

              <p className="mt-2 text-sm text-muted-foreground">
                Quando você enviar uma solicitação, ela aparecerá aqui.
              </p>
            </div>
          ) : (
            <div className="max-h-[34rem] space-y-2 overflow-y-auto pr-1">
              {agendamentos.map((agendamento) => (
                <article
                  key={agendamento.id}
                  className="rounded-xl border border-border bg-background/40 p-3"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className="font-medium">
                        {agendamento.servico.nome}
                      </h3>

                      <p className="mt-1 text-sm text-muted-foreground">
                        {formatarDataHora(agendamento.inicio)}
                      </p>

                      <p className="mt-1 flex items-center gap-1 text-sm text-muted-foreground">
                        <UserRound className="h-4 w-4" />
                        {agendamento.profissional.nome}
                      </p>
                    </div>

                    <span className="rounded-full bg-gold-soft px-3 py-1 text-xs text-gold">
                      {traduzirStatus(agendamento.status)}
                    </span>
                  </div>

                  {agendamento.cupomCodigo && (
                    <div className="mt-3 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3 text-xs">
                      <p className="font-medium text-emerald-400">
                        Cupom: {agendamento.cupomCodigo}
                      </p>
                      <p className="mt-1 text-muted-foreground">
                        {formatarMoeda(
                          agendamento.precoOriginalCentavos ??
                            agendamento.servico.precoCentavos,
                        )}{" "}
                        -{" "}
                        {formatarMoeda(
                          agendamento.descontoCupomCentavos ?? 0,
                        )}{" "}
                        ={" "}
                        <strong className="text-foreground">
                          {formatarMoeda(
                            agendamento.valorFinalCentavos ??
                              agendamento.servico.precoCentavos,
                          )}
                        </strong>
                      </p>
                    </div>
                  )}

                  {agendamento.observacaoCliente && (
                    <p className="mt-3 text-sm text-muted-foreground">
                      Observação: {agendamento.observacaoCliente}
                    </p>
                  )}

                  {agendamento.motivoRecusa && (
                    <p className="mt-3 text-sm text-destructive">
                      Motivo da recusa: {agendamento.motivoRecusa}
                    </p>
                  )}

                  {agendamento.motivoCancelamento && (
                    <p className="mt-3 text-sm text-destructive">
                      Motivo do cancelamento:{" "}
                      {agendamento.motivoCancelamento}
                    </p>
                  )}

                  {["SOLICITADO", "CONFIRMADO"].includes(
                    agendamento.status,
                  ) && (
                    <button
                      type="button"
                      disabled={cancelandoId === agendamento.id}
                      onClick={() => abrirModalCancelamento(agendamento.id)}
                      className="mt-3 inline-flex h-8 items-center rounded-full border border-destructive/40 px-3 text-xs text-destructive transition hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {cancelandoId === agendamento.id
                        ? "Cancelando..."
                        : "Cancelar agendamento"}
                    </button>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      {agendamentoCancelamentoId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-border bg-surface p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-xl">
                  Cancelar agendamento
                </h2>

                <p className="mt-2 text-sm text-muted-foreground">
                  Informe o motivo do cancelamento, se quiser. Esse registro
                  ficará salvo no histórico do seu agendamento.
                </p>
              </div>

              <button
                type="button"
                onClick={fecharModalCancelamento}
                className="rounded-full border border-border px-3 py-1 text-sm text-muted-foreground transition hover:bg-surface-elevated"
              >
                Fechar
              </button>
            </div>

            <div className="mt-6 space-y-2">
              <label className="text-xs uppercase tracking-widest text-muted-foreground">
                Motivo do cancelamento
              </label>

              <textarea
                value={motivoCancelamentoModal}
                onChange={(event) =>
                  setMotivoCancelamentoModal(event.target.value)
                }
                placeholder="Ex.: não poderei comparecer, surgiu um imprevisto..."
                className="min-h-32 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </div>

            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={fecharModalCancelamento}
                disabled={cancelandoId === agendamentoCancelamentoId}
                className="inline-flex h-10 items-center justify-center rounded-full border border-border px-5 text-sm transition hover:bg-surface-elevated disabled:cursor-not-allowed disabled:opacity-60"
              >
                Voltar
              </button>

              <button
                type="button"
                onClick={() => void handleConfirmarCancelamentoModal()}
                disabled={cancelandoId === agendamentoCancelamentoId}
                className="inline-flex h-10 items-center justify-center rounded-full bg-destructive px-5 text-sm text-destructive-foreground transition hover:bg-destructive/90 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {cancelandoId === agendamentoCancelamentoId
                  ? "Cancelando..."
                  : "Confirmar cancelamento"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
