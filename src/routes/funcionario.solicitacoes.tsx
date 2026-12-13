import { formatarObservacaoBarbeiro } from "@/lib/observacao-barbeiro";
import {
  type FormEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createFileRoute, getRouteApi, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  CalendarCheck,
  Crown,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  Mail,
  MessageCircle,
  Phone,
  RefreshCw,
  Scissors,
  TicketPercent,
  UserRound,
  XCircle,
  type LucideIcon,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { AvisoIdentificacaoPendente } from "@/components/agenda/AvisoIdentificacaoPendente";
import { SeletorAgendaProfissional } from "@/components/agenda/SeletorAgendaProfissional";
import { ServicosAtendimento } from "@/components/agenda/ServicosAtendimento";
import {
  type AgendaProfissional,
  VISAO_GERAL,
  resolverAgendaSelecionada,
} from "@/lib/agenda-selecao";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  useInvalidarOcupacaoAgenda,
  useOcupacaoAgenda,
} from "@/hooks/use-ocupacao-agenda";
import {
  funcionarioCancelarAgendamento,
  funcionarioConfirmarAgendamento,
  funcionarioConcluirAgendamento,
  funcionarioListarSolicitacoes,
  funcionarioRecusarAgendamento,
  listarIndisponibilidadesAgenda,
  operacionalRemarcarAgendamento,
  operacionalListarAgendasProfissionais,
  funcionarioListarDadosParaAgendarCliente,
} from "@/lib/api/agendamento.functions";
import {
  PIXELS_POR_MINUTO,
  calcularJanelaDaEscala,
  criarIntervalo,
  distribuirEmColunas,
  minutosNoDiaSaoPaulo,
} from "@/lib/agenda-linha-do-tempo";

export const Route = createFileRoute("/funcionario/solicitacoes")({
  // Agenda aberta pelo administrador (id do profissional ou "geral").
  // Fica na URL para sobreviver à navegação e ao recarregamento.
  // `data` + `agendamento`: atalho do painel inicial que abre o dia e os
  // detalhes (inclusive serviços) do atendimento escolhido.
  validateSearch: (
    search: Record<string, unknown>,
  ): { profissional?: string; data?: string; agendamento?: string } => ({
    profissional:
      typeof search.profissional === "string" && search.profissional
        ? search.profissional
        : undefined,
    data:
      typeof search.data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(search.data)
        ? search.data
        : undefined,
    agendamento:
      typeof search.agendamento === "string" && search.agendamento && search.agendamento.length <= 60
        ? search.agendamento
        : undefined,
  }),

  component: SolicitacoesPage,

  head: () => ({
    meta: [
      {
        title: "Agenda · Funcionário · Studio RD",
      },
    ],
  }),
});

const rootRoute = getRouteApi("__root__");

type Solicitacao = {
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
  observacaoInterna?: string | null;
  observacaoPagamento?: string | null;
  formaPagamento?: string | null;
  valorPagoCentavos?: number | null;
  pagoEm?: string | Date | null;
  origem?: string | null;
  identificacaoPendente?: boolean;
  motivoPendenciaIdentificacao?: string | null;
  contatoNomeInformado?: string | null;
  contatoTelefoneInformado?: string | null;
  cliente: {
    id: string;
    nome: string;
    email: string | null;
    telefone: string | null;
    assinaturas: Array<{
      saldoCortes: number;
      vigenciaFim: string | Date;
      plano: { nome: string };
    }>;
  };
  servico: {
    id: string;
    nome: string;
    duracaoMinutos: number;
    precoCentavos: number;
  };
  profissional: {
    id: string;
    nome: string;
  };
  /** Serviços ativos materializados (vazio = somente o serviço agendado). */
  itens?: Array<{
    id: string;
    origem: string;
    nomeServico: string;
    valorFinalCentavos: number;
    cobertoAssinatura: boolean;
  }>;
};

/** Total a cobrar (sem itens = valor do agendamento) e total dos extras. */
function totaisDoAtendimento(agendamento: Solicitacao) {
  const itens = agendamento.itens ?? [];

  if (itens.length === 0) {
    return {
      previsto: agendamento.valorFinalCentavos ?? agendamento.servico.precoCentavos,
      extras: 0,
    };
  }

  return {
    previsto: itens.reduce((s, i) => s + (i.cobertoAssinatura ? 0 : i.valorFinalCentavos), 0),
    extras: itens
      .filter((i) => i.origem === "EXTRA" && !i.cobertoAssinatura)
      .reduce((s, i) => s + i.valorFinalCentavos, 0),
  };
}

type ServicoDisponivel = {
  id: string;
  nome: string;
  duracaoMinutos: number;
  precoCentavos: number;
};

type IndisponibilidadeAgenda = {
  id: string;
  tipo: "AGENDAMENTO" | "BLOQUEIO";
  inicio: string | Date;
  fim: string | Date;
  motivo: string | null;
};

const formasPagamento = [
  {
    value: "PIX",
    label: "Pix",
  },
  {
    value: "DINHEIRO",
    label: "Dinheiro",
  },
  {
    value: "CARTAO_DEBITO",
    label: "Cartão de débito",
  },
  {
    value: "CARTAO_CREDITO",
    label: "Cartão de crédito",
  },
  {
    value: "ASSINATURA",
    label: "Assinatura RD Black",
  },
  {
    value: "CORTESIA",
    label: "Cortesia",
  },
  {
    value: "OUTRO",
    label: "Outro",
  },
] as const;

type FormaPagamentoValor =
  (typeof formasPagamento)[number]["value"];

const TIMEZONE_PADRAO = "America/Sao_Paulo";
const INTERVALO_INICIO_MINUTOS = 10;

const funcionamentoPorDia: Record<
  number,
  {
    abre: string;
    fecha: string;
  }
> = {
  2: {
    abre: "09:30",
    fecha: "19:30",
  },
  3: {
    abre: "09:30",
    fecha: "19:30",
  },
  4: {
    abre: "09:00",
    fecha: "19:30",
  },
  5: {
    abre: "08:00",
    fecha: "21:00",
  },
  6: {
    abre: "08:30",
    fecha: "19:00",
  },
};

function normalizarTelefoneWhatsAppRemarcacao(
  telefone: string | null,
): string | null {
  if (!telefone) {
    return null;
  }

  const numeros = telefone.replace(/\D/g, "");

  if (
    numeros.startsWith("55") &&
    (numeros.length === 12 || numeros.length === 13)
  ) {
    return numeros;
  }

  if (numeros.length === 10 || numeros.length === 11) {
    return `55${numeros}`;
  }

  return null;
}

function criarUrlWhatsAppRemarcacao({
  anterior,
  atual,
}: {
  anterior: Solicitacao;
  atual: {
    inicio: string | Date;
    fim: string | Date;
    cliente: {
      nome: string;
      telefone: string | null;
    };
    servico: {
      id: string;
      nome: string;
    };
    profissional: {
      nome: string;
    };
  };
}): string | null {
  const numero = normalizarTelefoneWhatsAppRemarcacao(
    atual.cliente.telefone,
  );

  if (!numero) {
    return null;
  }

  const primeiroNome =
    atual.cliente.nome.trim().split(/\s+/)[0] || "cliente";

  const dataAnterior = formatarDataCompleta(anterior.inicio);
  const horaAnterior = formatarHora(anterior.inicio);
  const dataNova = formatarDataCompleta(atual.inicio);
  const horaNova = formatarHora(atual.inicio);

  const servicoMudou =
    anterior.servico.id !== atual.servico.id;

  const linhasServico = servicoMudou
    ? [
        `Serviço anterior: ${anterior.servico.nome}.`,
        `Novo serviço: ${atual.servico.nome}.`,
      ]
    : [`Serviço: ${atual.servico.nome}.`];

  const mensagem = [
    `Olá, ${primeiroNome}! 👋`,
    "",
    "Seu agendamento no Studio RD Black foi remarcado.",
    "",
    `Horário anterior: ${dataAnterior} às ${horaAnterior}.`,
    `Novo horário: ${dataNova} às ${horaNova}.`,
    ...linhasServico,
    `Profissional: ${atual.profissional.nome}.`,
    "",
    "Te esperamos! ✂️",
  ].join("\n");

  return `https://wa.me/${numero}?text=${encodeURIComponent(
    mensagem,
  )}`;
}
function SolicitacoesPage() {
  const carregarSolicitacoes = useServerFn(
    funcionarioListarSolicitacoes,
  );
  const carregarDadosParaAgendarCliente = useServerFn(
    funcionarioListarDadosParaAgendarCliente,
  );
  const confirmarAgendamento = useServerFn(
    funcionarioConfirmarAgendamento,
  );
  const recusarAgendamento = useServerFn(
    funcionarioRecusarAgendamento,
  );
  const concluirAgendamento = useServerFn(
    funcionarioConcluirAgendamento,
  );

  const cancelarAgendamento = useServerFn(
    funcionarioCancelarAgendamento,
  );
  const remarcarAgendamento = useServerFn(
    operacionalRemarcarAgendamento,
  );
  const buscarIndisponibilidades = useServerFn(
    listarIndisponibilidadesAgenda,
  );

  const carregarAgendas = useServerFn(
    operacionalListarAgendasProfissionais,
  );

  const isMobile = useIsMobile();
  const { usuario } = rootRoute.useRouteContext();
  const {
    profissional: agendaPedida,
    data: dataPedida,
    agendamento: agendamentoPedido,
  } = Route.useSearch();
  const navigate = Route.useNavigate();

  // Agendas que o operador pode abrir: o administrador alterna entre os
  // profissionais; o barbeiro recebe só a própria (sem seletor).
  const [agendas, setAgendas] = useState<AgendaProfissional[]>([]);
  const [podeAlternarAgenda, setPodeAlternarAgenda] = useState(false);
  const [estadoAgendas, setEstadoAgendas] = useState<
    "carregando" | "pronto" | "erro"
  >("carregando");

  const agendaSelecionada =
    estadoAgendas === "pronto"
      ? resolverAgendaSelecionada(agendas, agendaPedida, podeAlternarAgenda)
      : null;

  const agendaAtual =
    agendas.find((agenda) => agenda.id === agendaSelecionada) ?? null;
  const visaoGeral =
    agendaSelecionada === VISAO_GERAL || estadoAgendas === "erro";

  // Filtro enviado ao servidor. `null` enquanto as agendas carregam, para
  // nunca exibir a visão consolidada antes da agenda escolhida.
  const filtroAgenda: string | null =
    estadoAgendas === "carregando"
      ? null
      : visaoGeral
        ? VISAO_GERAL
        : (agendaSelecionada ?? VISAO_GERAL);

  function selecionarAgenda(valor: string) {
    if (valor === agendaSelecionada) {
      return;
    }

    void navigate({
      search: { profissional: valor },
      replace: true,
    });
  }

  // Agendamentos carregados junto com a agenda (filtro) que os gerou: só
  // são exibidos se corresponderem à agenda selecionada agora, então a
  // troca de profissional nunca mostra, nem por um instante, a anterior.
  const [dadosAgenda, setDadosAgenda] = useState<{
    filtro: string;
    itens: Solicitacao[];
  } | null>(null);
  const [carregandoConsulta, setCarregando] = useState(true);

  const dadosDaAgendaAtual =
    dadosAgenda !== null && dadosAgenda.filtro === filtroAgenda;
  const solicitacoes = useMemo(
    () => (dadosDaAgendaAtual && dadosAgenda ? dadosAgenda.itens : []),
    [dadosDaAgendaAtual, dadosAgenda],
  );
  const carregando = carregandoConsulta || !dadosDaAgendaAtual;

  useEffect(() => {
    const pendente = agendamentoPendenteRef.current;

    if (pendente && solicitacoes.some((solicitacao) => solicitacao.id === pendente)) {
      agendamentoPendenteRef.current = null;
      setAgendamentoAbertoId(pendente);
    }
  }, [solicitacoes]);
  const [processandoId, setProcessandoId] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");
  const [whatsappRemarcacao, setWhatsappRemarcacao] = useState<{
    url: string;
    clienteNome: string;
  } | null>(null);

  const [dataSelecionada, setDataSelecionada] = useState<Date>(
    () => obterInicioDoDia(dataPedida ? criarDataLocal(dataPedida) : new Date()),
  );

  const [agendamentoAbertoId, setAgendamentoAbertoId] = useState<
    string | null
  >(null);

  // Atalho do painel inicial: abre os detalhes quando a agenda que contém o
  // atendimento terminar de carregar (a troca inicial de agenda limpa a
  // seleção, então o pedido fica pendente até lá; usado uma única vez).
  const agendamentoPendenteRef = useRef<string | null>(agendamentoPedido ?? null);

  const [modalAcao, setModalAcao] = useState<{
    tipo: "RECUSAR" | "CANCELAR_EQUIPE";
    agendamentoId: string;
    titulo: string;
    descricao: string;
  } | null>(null);

  const [motivoModal, setMotivoModal] = useState("");

  const [agendamentoRemarcacao, setAgendamentoRemarcacao] =
    useState<Solicitacao | null>(null);
  const [servicoRemarcacaoId, setServicoRemarcacaoId] =
    useState("");

  const [servicosDisponiveis, setServicosDisponiveis] =
    useState<ServicoDisponivel[]>([]);
  const [dataRemarcacao, setDataRemarcacao] = useState("");
  const [horarioRemarcacao, setHorarioRemarcacao] = useState("");
  // Agenda apenas do profissional do agendamento em remarcação, com cache
  // próprio por profissional + dia (respostas antigas não se misturam).
  const invalidarOcupacao = useInvalidarOcupacaoAgenda();
  const ocupacaoRemarcacao = useOcupacaoAgenda<IndisponibilidadeAgenda>({
    escopo: "autenticada",
    profissionalId: agendamentoRemarcacao?.profissional.id,
    data: dataRemarcacao,
    buscar: async (profissionalId, data) => {
      const resultado = await buscarIndisponibilidades({
        data: { profissionalId, data },
      });

      if (!resultado.sucesso) {
        throw new Error(resultado.mensagem);
      }

      return resultado.intervalos;
    },
  });
  const indisponibilidadesRemarcacao = ocupacaoRemarcacao.intervalos;

  // Horário personalizado: a equipe digita início e duração livremente;
  // o backend só barra conflito com outro atendimento ativo.
  const [remarcacaoPersonalizada, setRemarcacaoPersonalizada] =
    useState(false);
  const [horarioPersonalizado, setHorarioPersonalizado] = useState("");
  const [duracaoPersonalizada, setDuracaoPersonalizada] = useState("");

  const [
    formasPagamentoPorAgendamento,
    setFormasPagamentoPorAgendamento,
  ] = useState<Record<string, FormaPagamentoValor>>({});

  const [
    valoresPagosPorAgendamento,
    setValoresPagosPorAgendamento,
  ] = useState<Record<string, string>>({});

  // Evita que a resposta de uma semana anterior sobrescreva a atual
  // quando a navegação é mais rápida que a rede.
  const ultimaConsultaRef = useRef(0);

  // Semana exibida agora: uma ação que termina depois de uma troca de
  // semana recarrega a semana atual, e não a capturada no clique.
  const semanaAtualRef = useRef("");

  // Agenda exibida agora (mesma ideia da semana): uma ação concluída depois
  // de trocar de profissional recarrega a agenda nova, não a anterior.
  const filtroAtualRef = useRef<string | null>(null);

  // Busca só a semana exibida (seletor de dias + linha do tempo),
  // com concluídos; o histórico fica acessível navegando pelas semanas.
  async function carregarAgendamentos(
    semana = semanaAtualRef.current,
    filtro = filtroAtualRef.current,
  ) {
    if (filtro === null) {
      return;
    }

    const consulta = ++ultimaConsultaRef.current;

    setCarregando(true);
    setErro("");

    try {
      const resposta = await carregarSolicitacoes({
        data: {
          inicio: semana,
          fim: formatarDataInput(adicionarDias(criarDataLocal(semana), 7)),
          profissionalId: filtro === VISAO_GERAL ? undefined : filtro,
        },
      });

      if (consulta === ultimaConsultaRef.current) {
        setDadosAgenda({ filtro, itens: resposta });
      }
    } catch (error) {
      console.error(error);

      if (consulta === ultimaConsultaRef.current) {
        setErro("Não foi possível carregar a agenda.");
      }
    } finally {
      if (consulta === ultimaConsultaRef.current) {
        setCarregando(false);
      }
    }
  }

  async function carregarServicos() {
    try {
      const dadosAgendamento = await carregarDadosParaAgendarCliente();

      setServicosDisponiveis(dadosAgendamento.servicos);
    } catch (error) {
      console.error(error);

      setErro("Não foi possível carregar a agenda.");
    }
  }

  async function carregarDados() {
    await Promise.all([carregarAgendamentos(), carregarServicos()]);
  }

  useEffect(() => {
    void carregarServicos();
  }, []);

  useEffect(() => {
    let cancelado = false;

    carregarAgendas()
      .then((resposta) => {
        if (cancelado) {
          return;
        }

        setAgendas(resposta.agendas);
        setPodeAlternarAgenda(resposta.podeAlternar);
        setEstadoAgendas("pronto");
      })
      .catch((error) => {
        console.error(error);

        // Sem a lista, a agenda continua utilizável como antes (o servidor
        // segue restringindo o barbeiro à própria agenda).
        if (!cancelado) {
          setEstadoAgendas("erro");
        }
      });

    return () => {
      cancelado = true;
    };
  }, []);

  const inicioSemana = useMemo(
    () => obterInicioDaSemana(dataSelecionada),
    [dataSelecionada],
  );

  const chaveSemana = formatarDataInput(inicioSemana);

  useEffect(() => {
    const trocouAgenda = filtroAtualRef.current !== filtroAgenda;

    semanaAtualRef.current = chaveSemana;
    filtroAtualRef.current = filtroAgenda;

    if (trocouAgenda) {
      // Nada da agenda anterior fica na tela enquanto a nova carrega.
      ultimaConsultaRef.current += 1;
      setDadosAgenda(null);
      setAgendamentoAbertoId(null);
      setCarregando(true);
    }

    void carregarAgendamentos(chaveSemana, filtroAgenda);
  }, [chaveSemana, filtroAgenda]);

  // Bloqueios (do profissional e gerais da barbearia) do dia exibido.
  // Só na agenda individual: na visão geral não há um único profissional.
  const profissionalDaLinhaDoTempo = visaoGeral
    ? null
    : (agendaAtual?.id ?? null);

  const ocupacaoDia = useOcupacaoAgenda<IndisponibilidadeAgenda>({
    escopo: "autenticada",
    profissionalId: profissionalDaLinhaDoTempo,
    data: formatarDataInput(dataSelecionada),
    buscar: async (profissionalId, data) => {
      const resultado = await buscarIndisponibilidades({
        data: { profissionalId, data },
      });

      if (!resultado.sucesso) {
        throw new Error(resultado.mensagem);
      }

      return resultado.intervalos;
    },
  });

  const bloqueiosDoDia = useMemo(
    () =>
      ocupacaoDia.intervalos.filter(
        (intervalo) => intervalo.tipo === "BLOQUEIO",
      ),
    [ocupacaoDia.intervalos],
  );

  const diasDaSemana = useMemo(
    () =>
      Array.from({ length: 7 }, (_, indice) =>
        adicionarDias(inicioSemana, indice),
      ),
    [inicioSemana],
  );

  const diasComAgendamento = useMemo(() => {
    const conjunto = new Set<string>();

    solicitacoes.forEach((solicitacao) => {
      conjunto.add(chaveDia(new Date(solicitacao.inicio)));
    });

    return conjunto;
  }, [solicitacoes]);

  const agendamentosDoDia = useMemo(
    () =>
      solicitacoes
        .filter((solicitacao) =>
          mesmoDia(new Date(solicitacao.inicio), dataSelecionada),
        )
        .sort(
          (a, b) =>
            new Date(a.inicio).getTime() -
            new Date(b.inicio).getTime(),
        ),
    [solicitacoes, dataSelecionada],
  );

  const resumoDia = useMemo(() => {
    const solicitados = agendamentosDoDia.filter(
      (item) => item.status === "SOLICITADO",
    ).length;

    const confirmados = agendamentosDoDia.filter(
      (item) => item.status === "CONFIRMADO",
    ).length;

    return {
      total: agendamentosDoDia.length,
      solicitados,
      confirmados,
    };
  }, [agendamentosDoDia]);

  const agendamentoSelecionado = useMemo(
    () =>
      solicitacoes.find(
        (solicitacao) => solicitacao.id === agendamentoAbertoId,
      ) ?? null,
    [solicitacoes, agendamentoAbertoId],
  );

  const proximosDiasFuncionamento = useMemo(
    () => obterProximosDiasFuncionamento(),
    [],
  );

  const servicoRemarcacaoSelecionado = useMemo(() => {
    if (!agendamentoRemarcacao) {
      return null;
    }

    return (
      servicosDisponiveis.find(
        (servico) => servico.id === servicoRemarcacaoId,
      ) ?? agendamentoRemarcacao.servico
    );
  }, [
    agendamentoRemarcacao,
    servicosDisponiveis,
    servicoRemarcacaoId,
  ]);

  const horariosRemarcacaoDisponiveis = useMemo(() => {
    if (
      !agendamentoRemarcacao ||
      !dataRemarcacao ||
      !servicoRemarcacaoSelecionado
    ) {
      return [];
    }

    return gerarHorariosDisponiveis(
      dataRemarcacao,
      servicoRemarcacaoSelecionado.duracaoMinutos,
    );
  }, [
    agendamentoRemarcacao,
    dataRemarcacao,
    servicoRemarcacaoSelecionado,
  ]);

  const horariosRemarcacaoFiltrados = useMemo(() => {
    if (!agendamentoRemarcacao ||
      !dataRemarcacao ||
      !servicoRemarcacaoSelecionado ||
      !ocupacaoRemarcacao.pronto) {
      return [];
    }

    return horariosRemarcacaoDisponiveis.filter((horario) => {
      const inicioHorario = criarDataHoraLocal(
        dataRemarcacao,
        horario,
      );

      const fimHorario = new Date(
        inicioHorario.getTime() +
        servicoRemarcacaoSelecionado.duracaoMinutos * 60 * 1000
      );
      return !existeConflitoComIndisponibilidade({
        inicioHorario,
        fimHorario,
        indisponibilidades: indisponibilidadesRemarcacao,
        ignorarAgendamentoId: agendamentoRemarcacao.id,
      });
    });
  }, [
    agendamentoRemarcacao,
    dataRemarcacao,
    horariosRemarcacaoDisponiveis,
    indisponibilidadesRemarcacao,
    servicoRemarcacaoSelecionado,
    ocupacaoRemarcacao.pronto,
  ]);

  const formaPagamentoSelecionada: FormaPagamentoValor =
    agendamentoSelecionado
      ? formasPagamentoPorAgendamento[agendamentoSelecionado.id] ??
      (agendamentoSelecionado.pretendeUsarAssinatura &&
      (agendamentoSelecionado.cliente.assinaturas[0]?.saldoCortes ?? 0) > 0
        ? "ASSINATURA" : "PIX")
      : "PIX";

  // Com assinatura, o serviço agendado é coberto: o valor a receber é o
  // dos serviços extras (zero quando não há extras).
  const totaisSelecionado = agendamentoSelecionado ? totaisDoAtendimento(agendamentoSelecionado) : null;
  const valorSelecionado = agendamentoSelecionado && totaisSelecionado
    ? formaPagamentoSelecionada === "ASSINATURA" && totaisSelecionado.extras === 0
      ? "0,00"
      : valoresPagosPorAgendamento[agendamentoSelecionado.id] ??
      (
        (formaPagamentoSelecionada === "ASSINATURA"
          ? totaisSelecionado.extras
          : totaisSelecionado.previsto) / 100
      ).toFixed(2).replace(".", ",")
    : "";

  function selecionarDia(dia: Date) {
    setDataSelecionada(obterInicioDoDia(dia));
  }

  function irParaSemanaAnterior() {
    setDataSelecionada((atual) => adicionarDias(atual, -7));
  }

  function irParaProximaSemana() {
    setDataSelecionada((atual) => adicionarDias(atual, 7));
  }

  function irParaHoje() {
    setDataSelecionada(obterInicioDoDia(new Date()));
  }

  function abrirDetalhes(agendamentoId: string) {
    setAgendamentoAbertoId(agendamentoId);
  }

  function fecharDetalhes() {
    setAgendamentoAbertoId(null);

    // Atalho já usado: recarregar a página não reabre os detalhes.
    if (agendamentoPedido || dataPedida) {
      void navigate({
        search: { profissional: agendaPedida },
        replace: true,
      });
    }
  }

  function abrirModalRecusa(agendamentoId: string) {
    limparFocoEFecharDetalhes();

    window.setTimeout(() => {
      setMotivoModal("");
      setModalAcao({
        tipo: "RECUSAR",
        agendamentoId,
        titulo: "Recusar solicitação",
        descricao:
          "Informe o motivo da recusa. O cliente verá essa informação no histórico do agendamento.",
      });
    }, 50);
  }

  function abrirModalCancelamentoEquipe(agendamentoId: string) {
    limparFocoEFecharDetalhes();

    window.setTimeout(() => {
      setMotivoModal("");
      setModalAcao({
        tipo: "CANCELAR_EQUIPE",
        agendamentoId,
        titulo: "Cancelar pela equipe",
        descricao:
          "Informe o motivo do cancelamento. O cliente verá que o horário foi cancelado pela equipe.",
      });
    }, 50);
  }

  function limparFocoEFecharDetalhes() {
    const elementoAtivo = document.activeElement;

    if (elementoAtivo instanceof HTMLElement) {
      elementoAtivo.blur();
    }

    setAgendamentoAbertoId(null);
  }

  function fecharModalAcao() {
    setModalAcao(null);
    setMotivoModal("");
  }

  function abrirModalRemarcacao(agendamento: Solicitacao) {
    limparFocoEFecharDetalhes();
    setMensagem("");
    setErro("");
    setWhatsappRemarcacao(null);
    setAgendamentoAbertoId(null);
    setAgendamentoRemarcacao(agendamento);

    setServicoRemarcacaoId(agendamento.servico.id);

    setDataRemarcacao(
      formatarDataInputSaoPaulo(agendamento.inicio),
    );

    setHorarioRemarcacao("");

    setRemarcacaoPersonalizada(false);
    setHorarioPersonalizado(formatarHora(agendamento.inicio));
    setDuracaoPersonalizada(
      String(calcularDuracaoMinutos(agendamento.inicio, agendamento.fim)),
    );
  }

  function fecharModalRemarcacao() {
    setAgendamentoRemarcacao(null);
    setServicoRemarcacaoId("");
    setDataRemarcacao("");
    setHorarioRemarcacao("");
    setRemarcacaoPersonalizada(false);
    setHorarioPersonalizado("");
    setDuracaoPersonalizada("");
  }


  useEffect(() => {
    if (!agendamentoRemarcacao) {
      return;
    }

    if (
      horariosRemarcacaoFiltrados.length > 0 &&
      !horariosRemarcacaoFiltrados.includes(horarioRemarcacao)
    ) {
      setHorarioRemarcacao(horariosRemarcacaoFiltrados[0]);
    }

    if (horariosRemarcacaoFiltrados.length === 0) {
      setHorarioRemarcacao("");
    }
  }, [
    agendamentoRemarcacao,
    horariosRemarcacaoFiltrados,
    horarioRemarcacao,
  ]);

  async function handleConfirmar(agendamentoId: string) {
    setMensagem("");
    setErro("");
    setProcessandoId(agendamentoId);

    try {
      const resultado = await confirmarAgendamento({
        data: {
          agendamentoId,
        },
      });

      if (!resultado.sucesso) {
        setErro(resultado.mensagem);
        return;
      }

      setMensagem(resultado.mensagem);
      limparFocoEFecharDetalhes();

      await carregarAgendamentos();
    } catch (error) {
      console.error(error);

      setErro("Não foi possível confirmar o agendamento.");
    } finally {
      setProcessandoId("");
    }
  }

  async function handleConfirmarModalAcao() {
    if (!modalAcao) {
      return;
    }

    if (modalAcao.tipo === "RECUSAR") {
      await handleRecusar(
        modalAcao.agendamentoId,
        motivoModal,
      );

      return;
    }

    if (modalAcao.tipo === "CANCELAR_EQUIPE") {
      await handleCancelarAgendamento(
        modalAcao.agendamentoId,
        motivoModal,
      );
    }
  }

  async function handleRecusar(
    agendamentoId: string,
    motivoRecusa: string,
  ) {
    setMensagem("");
    setErro("");
    setProcessandoId(agendamentoId);

    try {
      const resultado = await recusarAgendamento({
        data: {
          agendamentoId,
          motivoRecusa,
        },
      });

      if (!resultado.sucesso) {
        setErro(resultado.mensagem);
        return;
      }

      setMensagem(resultado.mensagem);
      fecharModalAcao();

      await carregarAgendamentos();
    } catch (error) {
      console.error(error);

      setErro("Não foi possível recusar a solicitação.");
    } finally {
      setProcessandoId("");
    }
  }

  async function handleSalvarRemarcacao() {
    const horarioEscolhido = remarcacaoPersonalizada
      ? horarioPersonalizado
      : horarioRemarcacao;

    if (
      !agendamentoRemarcacao ||
      !servicoRemarcacaoId ||
      !dataRemarcacao ||
      !horarioEscolhido
    ) {
      setErro(
        "Escolha o serviço, o novo dia e o novo horário para remarcar.",
      );
      return;
    }

    const duracaoMinutos = remarcacaoPersonalizada
      ? converterDuracaoPersonalizada(duracaoPersonalizada)
      : null;

    if (remarcacaoPersonalizada) {
      if (!horarioValido(horarioEscolhido)) {
        setErro("Informe um horário válido no formato HH:MM.");
        return;
      }

      if (duracaoMinutos === null) {
        setErro("Informe uma duração válida, em minutos, maior que zero.");
        return;
      }
    }

    setMensagem("");
    setErro("");
    setProcessandoId(agendamentoRemarcacao.id);

    try {
      const resultado = await remarcarAgendamento({
        data: {
          agendamentoId: agendamentoRemarcacao.id,
          servicoId: servicoRemarcacaoId,
          inicio: criarInicioIsoLocal(
            dataRemarcacao,
            horarioEscolhido,
          ),
          ...(remarcacaoPersonalizada && duracaoMinutos !== null
            ? {
              horarioPersonalizado: true,
              duracaoMinutos,
            }
            : {}),
        },
      });

      if (!resultado.sucesso) {
        setErro(resultado.mensagem);
        void invalidarOcupacao();
        return;
      }

      setMensagem(resultado.mensagem);
      void invalidarOcupacao();

      const urlWhatsAppRemarcacao =
        criarUrlWhatsAppRemarcacao({
          anterior: agendamentoRemarcacao,
          atual: resultado.agendamento,
        });

      setWhatsappRemarcacao(
        urlWhatsAppRemarcacao
          ? {
              url: urlWhatsAppRemarcacao,
              clienteNome:
                resultado.agendamento.cliente.nome,
            }
          : null,
      );      fecharModalRemarcacao();

      await carregarAgendamentos();
    } catch (error) {
      console.error(error);
      setErro("Não foi possível remarcar o agendamento.");
    } finally {
      setProcessandoId("");
    }
  }

  async function handleConcluir(
    solicitacao: Solicitacao,
    observacaoAtendimento: string,
    formaPagamentoExtras?: string,
  ) {
    setMensagem("");
    setErro("");
    setProcessandoId(solicitacao.id);

    const formaPagamento =
      formasPagamentoPorAgendamento[solicitacao.id] ??
      (solicitacao.pretendeUsarAssinatura &&
      (solicitacao.cliente.assinaturas[0]?.saldoCortes ?? 0) > 0
        ? "ASSINATURA" : "PIX");

    const totais = totaisDoAtendimento(solicitacao);
    const assinaturaComExtras = formaPagamento === "ASSINATURA" && totais.extras > 0;
    const valorDigitado =
      valoresPagosPorAgendamento[solicitacao.id] ??
      (
        (formaPagamento === "ASSINATURA" ? totais.extras : totais.previsto) / 100
      ).toFixed(2).replace(".", ",");

    try {
      const resultado = await concluirAgendamento({
        data: {
          agendamentoId: solicitacao.id,
          formaPagamento,
          valorPagoCentavos:
            formaPagamento === "ASSINATURA" && !assinaturaComExtras
              ? undefined
              : converterPrecoParaCentavos(valorDigitado),
          formaPagamentoExtras: assinaturaComExtras
            ? (formaPagamentoExtras as "PIX" | undefined)
            : undefined,
          observacaoAtendimento,
          observacaoPagamento:
            formaPagamento === "ASSINATURA"
              ? "Pagamento realizado com saldo de assinatura RD Black."
              : "",
        },
      });

      if (!resultado.sucesso) {
        setErro(resultado.mensagem);
        return;
      }

      setMensagem(resultado.mensagem);
      limparFocoEFecharDetalhes();

      await carregarAgendamentos();
    } catch (error) {
      console.error(error);

      setErro("Não foi possível concluir o atendimento.");
    } finally {
      setProcessandoId("");
    }
  }

  async function handleCancelarAgendamento(
    agendamentoId: string,
    motivoCancelamento: string,
  ) {
    setMensagem("");
    setErro("");
    setProcessandoId(agendamentoId);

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
      fecharModalAcao();

      await carregarAgendamentos();
    } catch (error) {
      console.error(error);

      setErro("Não foi possível cancelar o agendamento.");
    } finally {
      setProcessandoId("");
    }
  }

  return (
    <div className="min-h-screen bg-background px-4 py-4 sm:px-6 lg:px-8 lg:py-8">
      <div className="mx-auto flex max-w-5xl flex-col gap-5 pb-24 lg:pb-8">
        <header className="space-y-4">
          <Badge className="border-gold/40 bg-gold-soft text-gold">
            Área operacional
          </Badge>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-3xl">
                {visaoGeral && podeAlternarAgenda
                  ? "Agenda · Visão geral"
                  : agendaAtual
                    ? `Agenda de ${agendaAtual.nome}`
                    : "Agenda"}
              </h1>

              <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
                {visaoGeral && podeAlternarAgenda
                  ? "Todos os profissionais na mesma linha do tempo. Para operar uma agenda, selecione o profissional."
                  : agendaAtual?.agendaInterna
                    ? "Agenda interna da conta administrativa. Não aparece no agendamento online dos clientes."
                    : "Navegue pelos dias, confirme pedidos e conclua atendimentos direto pelo celular."}
              </p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  void carregarDados();
                  void ocupacaoDia.recarregar();
                }}
                disabled={carregando}
                className="h-11 w-full rounded-xl sm:w-auto"
              >
                {carregando ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="mr-2 h-4 w-4" />
                )}
                Atualizar
              </Button>

              <Button
                type="button"
                asChild
                className="h-11 w-full rounded-xl sm:w-auto"
              >
                <Link to="/funcionario/agendar-cliente">
                  <CalendarPlus className="mr-2 h-4 w-4" />
                  Novo agendamento
                </Link>
              </Button>
            </div>
          </div>
        </header>

        {erro && (
          <div
            role="alert"
            className="rounded-2xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
          >
            {erro}
          </div>
        )}

        {mensagem && (
          <div className="rounded-2xl border border-gold/30 bg-gold-soft px-4 py-3 text-sm text-gold">
            {mensagem}
          </div>
        )}

        {whatsappRemarcacao && (
          <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4">
            <p className="text-sm font-medium text-emerald-500">
              Remarcação concluída.
            </p>

            <p className="mt-1 text-xs text-muted-foreground">
              Avise {whatsappRemarcacao.clienteNome} sobre o novo horário
              e, se houver mudança, sobre o novo serviço.
            </p>

            <Button
              asChild
              className="mt-4 h-14 w-full rounded-xl bg-emerald-600 text-base font-semibold text-white shadow-md transition hover:bg-emerald-500 sm:w-auto sm:px-6"
            >
              <a
                href={whatsappRemarcacao.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Enviar remarcação de ${whatsappRemarcacao.clienteNome} pelo WhatsApp`}
              >
                <MessageCircle className="mr-3 h-6 w-6" />
                Enviar remarcação no WhatsApp
              </a>
            </Button>
          </div>
        )}

        {podeAlternarAgenda && (
          <SeletorAgendaProfissional
            agendas={agendas}
            selecionada={agendaSelecionada}
            onSelecionar={selecionarAgenda}
          />
        )}

        {estadoAgendas === "carregando" && usuario?.papel === "DONO" && (
          <SeletorAgendaProfissional
            agendas={[]}
            selecionada={null}
            onSelecionar={() => undefined}
            carregando
          />
        )}

        {estadoAgendas === "erro" && (
          <div
            role="status"
            className="rounded-2xl border border-border bg-surface px-4 py-3 text-sm text-muted-foreground"
          >
            Não foi possível carregar a lista de agendas. Exibindo a agenda
            sem separação por profissional.
          </div>
        )}

        <SeletorDeDias
          dias={diasDaSemana}
          dataSelecionada={dataSelecionada}
          diasComAgendamento={diasComAgendamento}
          onSelecionar={selecionarDia}
          onSemanaAnterior={irParaSemanaAnterior}
          onProximaSemana={irParaProximaSemana}
          onHoje={irParaHoje}
        />

        <section className="overflow-hidden rounded-3xl border border-border bg-surface">
          <div className="flex items-center justify-between gap-3 border-b border-border/70 px-4 py-4 sm:px-5">
            <div>
              <h2 className="text-sm font-medium">
                Agenda do dia
              </h2>

              <p className="mt-1 text-xs text-muted-foreground">
                {formatarDataCompleta(dataSelecionada)}
                {!carregando &&
                  ` · ${resumoDia.total} agendamento${resumoDia.total === 1 ? "" : "s"
                  }${resumoDia.solicitados > 0
                    ? ` · ${resumoDia.solicitados} pendente${resumoDia.solicitados === 1 ? "" : "s"
                    }`
                    : ""
                  }`}
              </p>
            </div>

            <Clock className="h-4 w-4 shrink-0 text-gold" />
          </div>

          {carregando ? (
            <div className="flex min-h-56 flex-col items-center justify-center gap-3 px-6 py-10 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-gold" />

              <p className="text-sm text-muted-foreground">
                Carregando agenda...
              </p>
            </div>
          ) : agendamentosDoDia.length === 0 &&
            !funcionamentoPorDia[dataSelecionada.getDay()] ? (
            <div className="flex min-h-56 flex-col items-center justify-center px-6 py-10 text-center">
              <CalendarCheck className="h-10 w-10 text-muted-foreground" />

              <h3 className="mt-4 text-lg font-display">
                Nenhum agendamento para este dia
              </h3>

              <p className="mt-2 max-w-md text-sm leading-6 text-muted-foreground">
                Selecione outro dia ou crie um novo agendamento
                para este cliente.
              </p>
            </div>
          ) : (
            <LinhaDoTempoDia
              agendamentos={agendamentosDoDia}
              funcionamento={
                funcionamentoPorDia[dataSelecionada.getDay()] ?? null
              }
              bloqueios={bloqueiosDoDia}
              dia={formatarDataInput(dataSelecionada)}
              mostrarProfissional={visaoGeral && podeAlternarAgenda}
              onAbrir={abrirDetalhes}
            />
          )}
        </section>
      </div>

      <Link
        to="/funcionario/agendar-cliente"
        aria-label="Novo agendamento"
        className="fixed bottom-5 right-5 z-40 grid h-14 w-14 place-items-center rounded-full bg-gold text-gold-foreground shadow-premium transition hover:opacity-90 lg:hidden"
      >
        <CalendarPlus className="h-6 w-6" />
      </Link>

      <PainelDetalhes
        agendamento={agendamentoSelecionado}
        isMobile={isMobile}
        processandoId={processandoId}
        formaPagamentoAtual={formaPagamentoSelecionada}
        valorAtual={valorSelecionado}
        onFechar={fecharDetalhes}
        onFormaPagamentoChange={(valor) => {
          if (!agendamentoSelecionado) {
            return;
          }

          setFormasPagamentoPorAgendamento((estadoAtual) => ({
            ...estadoAtual,
            [agendamentoSelecionado.id]: valor,
          }));
        }}
        onValorChange={(valor) => {
          if (!agendamentoSelecionado) {
            return;
          }

          setValoresPagosPorAgendamento((estadoAtual) => ({
            ...estadoAtual,
            [agendamentoSelecionado.id]: valor,
          }));
        }}
        onConfirmar={() => {
          if (agendamentoSelecionado) {
            void handleConfirmar(agendamentoSelecionado.id);
          }
        }}
        onAbrirRecusa={() => {
          if (agendamentoSelecionado) {
            abrirModalRecusa(agendamentoSelecionado.id);
          }
        }}
        onAbrirRemarcacao={() => {
          if (agendamentoSelecionado) {
            abrirModalRemarcacao(agendamentoSelecionado);
          }
        }}
        onConcluir={(observacaoAtendimento, formaPagamentoExtras) => {
          if (agendamentoSelecionado) {
            void handleConcluir(agendamentoSelecionado, observacaoAtendimento, formaPagamentoExtras);
          }
        }}
        onServicosAlterados={() => {
          if (agendamentoSelecionado) {
            // O valor digitado antes da inclusão/remoção deixa de valer.
            const id = agendamentoSelecionado.id;
            setValoresPagosPorAgendamento((estadoAtual) => {
              const { [id]: _descartado, ...resto } = estadoAtual;
              return resto;
            });
          }
          void carregarAgendamentos();
        }}
        onAbrirCancelamento={() => {
          if (agendamentoSelecionado) {
            abrirModalCancelamentoEquipe(agendamentoSelecionado.id);
          }
        }}
      />

      {modalAcao && (
        <div className="fixed inset-0 z-[999] flex items-end justify-center bg-background/80 p-3 backdrop-blur-sm sm:items-center sm:p-4">
          <div className="w-full max-w-lg rounded-3xl border border-border bg-surface p-5 shadow-xl sm:p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-xl font-display">
                  {modalAcao.titulo}
                </h2>

                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  {modalAcao.descricao}
                </p>
              </div>

              <button
                type="button"
                onClick={fecharModalAcao}
                className="rounded-full border border-border px-3 py-1 text-sm text-muted-foreground transition hover:bg-surface-elevated"
              >
                Fechar
              </button>
            </div>

            <form
              className="mt-6"
              onSubmit={(event: FormEvent<HTMLFormElement>) => {
                event.preventDefault();
                void handleConfirmarModalAcao();
              }}
            >
              <div className="space-y-2">
                <label className="text-xs uppercase tracking-widest text-muted-foreground">
                  Motivo
                </label>

                <textarea
                  value={motivoModal}
                  onChange={(event) =>
                    setMotivoModal(event.target.value)
                  }
                  placeholder="Ex.: horário indisponível, ajuste interno, conflito de agenda..."
                  className="min-h-32 w-full rounded-xl border border-input bg-background px-3 py-3 text-sm outline-none transition focus:border-gold"
                />
              </div>

              <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  onClick={fecharModalAcao}
                  disabled={processandoId === modalAcao.agendamentoId}
                  className="h-11 rounded-xl"
                >
                  Voltar
                </Button>

                <Button
                  type="submit"
                  disabled={processandoId === modalAcao.agendamentoId}
                  className={
                    modalAcao.tipo === "CANCELAR_EQUIPE"
                      ? "h-11 rounded-xl bg-destructive text-destructive-foreground hover:bg-destructive/90"
                      : "h-11 rounded-xl"
                  }
                >
                  {processandoId === modalAcao.agendamentoId ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Processando...
                    </>
                  ) : modalAcao.tipo === "RECUSAR" ? (
                    "Confirmar recusa"
                  ) : (
                    "Confirmar cancelamento"
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {agendamentoRemarcacao && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-background/80 p-3 backdrop-blur-sm sm:items-center sm:p-4">
          <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-3xl border border-border bg-surface p-5 shadow-xl sm:p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-xl font-display">
                  Remarcar horário
                </h2>

                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  Escolha um novo dia e horário disponível conforme a
                  duração real do serviço.
                </p>
              </div>

              <button
                type="button"
                onClick={fecharModalRemarcacao}
                className="rounded-full border border-border px-3 py-1 text-sm text-muted-foreground transition hover:bg-surface-elevated"
              >
                Fechar
              </button>
            </div>

            <div className="mt-5 grid gap-3 rounded-2xl border border-border bg-background/40 p-4 text-sm sm:grid-cols-2">
              <div>
                <p className="text-xs uppercase tracking-widest text-muted-foreground">
                  Cliente
                </p>
                <p className="mt-1 font-medium">
                  {agendamentoRemarcacao.cliente.nome}
                </p>
              </div>

              <div>
                <p className="text-xs uppercase tracking-widest text-muted-foreground">
                  Serviço
                </p>
                <p className="mt-1 font-medium">
                  {agendamentoRemarcacao.servico.nome} ·{" "}
                  {calcularDuracaoMinutos(
                    agendamentoRemarcacao.inicio,
                    agendamentoRemarcacao.fim,
                  )}{" "}
                  min
                </p>
              </div>

              <div>
                <p className="text-xs uppercase tracking-widest text-muted-foreground">
                  Profissional
                </p>
                <p className="mt-1 font-medium">
                  {agendamentoRemarcacao.profissional.nome}
                </p>
              </div>

              <div>
                <p className="text-xs uppercase tracking-widest text-muted-foreground">
                  Horário atual
                </p>
                <p className="mt-1 font-medium">
                  {formatarDataCompleta(agendamentoRemarcacao.inicio)} ·{" "}
                  {formatarHora(agendamentoRemarcacao.inicio)} –{" "}
                  {formatarHora(agendamentoRemarcacao.fim)}
                </p>
              </div>
            </div>
            <div>
              <label className="text-xs uppercase tracking-widest text-muted-foreground">
                Serviço
              </label>

              <select
                value={servicoRemarcacaoId}
                onChange={(event) => {
                  setServicoRemarcacaoId(event.target.value);
                  setHorarioRemarcacao("");

                  const novoServico = servicosDisponiveis.find(
                    (servico) => servico.id === event.target.value,
                  );

                  if (novoServico) {
                    setDuracaoPersonalizada(
                      String(novoServico.duracaoMinutos),
                    );
                  }
                }}
                className="mt-3 h-11 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-gold"
              >
                {servicosDisponiveis.map((servico) => (
                  <option key={servico.id} value={servico.id}>
                    {servico.nome} · {servico.duracaoMinutos} min
                  </option>
                ))}
              </select>
            </div>
            <div className="mt-6 space-y-5">
              <div className="grid grid-cols-2 gap-3">
                {[
                  {
                    personalizado: false,
                    titulo: "Horários disponíveis",
                    descricao: "Grade usada pelos clientes",
                  },
                  {
                    personalizado: true,
                    titulo: "Horário personalizado",
                    descricao: "Encaixe, almoço ou fora do expediente",
                  },
                ].map((opcao) => {
                  const ativo =
                    opcao.personalizado === remarcacaoPersonalizada;

                  return (
                    <button
                      key={opcao.titulo}
                      type="button"
                      aria-pressed={ativo}
                      onClick={() =>
                        setRemarcacaoPersonalizada(opcao.personalizado)
                      }
                      className={`rounded-xl border px-4 py-3 text-left text-sm transition ${ativo
                        ? "border-gold bg-gold-soft text-gold"
                        : "border-border bg-background/40 hover:bg-surface-elevated"
                        }`}
                    >
                      <span className="block font-medium">
                        {opcao.titulo}
                      </span>

                      <span className="mt-1 block text-xs text-muted-foreground">
                        {opcao.descricao}
                      </span>
                    </button>
                  );
                })}
              </div>

              {remarcacaoPersonalizada ? (
                <div className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-2">
                      <label
                        htmlFor="remarcacao-data"
                        className="text-xs uppercase tracking-widest text-muted-foreground"
                      >
                        Dia
                      </label>

                      <input
                        id="remarcacao-data"
                        type="date"
                        value={dataRemarcacao}
                        onChange={(event) =>
                          setDataRemarcacao(event.target.value)
                        }
                        className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-gold"
                      />
                    </div>

                    <div className="space-y-2">
                      <label
                        htmlFor="remarcacao-horario"
                        className="text-xs uppercase tracking-widest text-muted-foreground"
                      >
                        Início
                      </label>

                      <input
                        id="remarcacao-horario"
                        type="time"
                        step={60}
                        value={horarioPersonalizado}
                        onChange={(event) =>
                          setHorarioPersonalizado(event.target.value)
                        }
                        className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-gold"
                      />
                    </div>

                    <div className="space-y-2">
                      <label
                        htmlFor="remarcacao-duracao"
                        className="text-xs uppercase tracking-widest text-muted-foreground"
                      >
                        Duração (min)
                      </label>

                      <input
                        id="remarcacao-duracao"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        step={1}
                        value={duracaoPersonalizada}
                        onChange={(event) =>
                          setDuracaoPersonalizada(event.target.value)
                        }
                        className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-gold"
                      />
                    </div>
                  </div>

                  <p className="text-xs leading-5 text-muted-foreground">
                    {(() => {
                      const duracao = converterDuracaoPersonalizada(
                        duracaoPersonalizada,
                      );

                      if (!horarioValido(horarioPersonalizado) || !duracao) {
                        return "Informe início e duração para ver o término.";
                      }

                      return `Término previsto: ${formatarMinutosComoHora(
                        (converterHoraParaMinutos(horarioPersonalizado) +
                          duracao) %
                          (24 * 60),
                      )}. Intervalos, bloqueios e expediente não limitam este horário; apenas conflitos com outros atendimentos do profissional.`;
                    })()}
                  </p>
                </div>
              ) : (
              <>
              <div>
                <label className="text-xs uppercase tracking-widest text-muted-foreground">
                  Novo dia
                </label>

                <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {proximosDiasFuncionamento.map((dia) => {
                    const ativo = dia === dataRemarcacao;
                    const regra =
                      funcionamentoPorDia[criarDataLocal(dia).getDay()];

                    return (
                      <button
                        key={dia}
                        type="button"
                        onClick={() => {
                          setDataRemarcacao(dia);
                          setHorarioRemarcacao("");
                        }}
                        className={`rounded-xl border px-4 py-3 text-left text-sm transition ${ativo
                          ? "border-gold bg-gold-soft text-gold"
                          : "border-border bg-background/40 hover:bg-surface-elevated"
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
              </div>

              <div>
                <label className="text-xs uppercase tracking-widest text-muted-foreground">
                  Novo horário
                </label>

                {horariosRemarcacaoFiltrados.length === 0 ? (
                  <div className="mt-3 rounded-xl border border-border bg-background/40 p-4 text-sm text-muted-foreground">
                    Nenhum horário disponível para este dia e
                    profissional.
                  </div>
                ) : (
                  <div className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-5">
                    {horariosRemarcacaoFiltrados.map((horario) => {
                      const ativo = horario === horarioRemarcacao;

                      return (
                        <button
                          key={horario}
                          type="button"
                          onClick={() => setHorarioRemarcacao(horario)}
                          className={`rounded-xl border px-3 py-2 text-sm transition ${ativo
                            ? "border-gold bg-gold-soft text-gold"
                            : "border-border bg-background/40 hover:bg-surface-elevated"
                            }`}
                        >
                          {horario}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              </>
              )}
            </div>

            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={fecharModalRemarcacao}
                disabled={processandoId === agendamentoRemarcacao.id}
                className="h-11 rounded-xl"
              >
                Voltar
              </Button>

              <Button
                type="button"
                onClick={() => void handleSalvarRemarcacao()}
                disabled={
                  processandoId === agendamentoRemarcacao.id ||
                  !servicoRemarcacaoId ||
                  !dataRemarcacao ||
                  !(remarcacaoPersonalizada
                    ? horarioPersonalizado
                    : horarioRemarcacao)
                }
                className="h-11 rounded-xl"
              >
                {processandoId === agendamentoRemarcacao.id ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Salvando...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="mr-2 h-4 w-4" />
                    Salvar novo horário
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SeletorDeDias({
  dias,
  dataSelecionada,
  diasComAgendamento,
  onSelecionar,
  onSemanaAnterior,
  onProximaSemana,
  onHoje,
}: {
  dias: Date[];
  dataSelecionada: Date;
  diasComAgendamento: Set<string>;
  onSelecionar: (dia: Date) => void;
  onSemanaAnterior: () => void;
  onProximaSemana: () => void;
  onHoje: () => void;
}) {
  return (
    <section className="rounded-3xl border border-border bg-surface p-3 sm:p-4">
      <div className="mb-3 flex items-center justify-between gap-2 px-1">
        <p className="truncate text-sm font-medium capitalize">
          {formatarMesAno(dataSelecionada)}
        </p>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onHoje}
            className="rounded-full border border-border px-3 py-1.5 text-xs text-muted-foreground transition hover:bg-surface-elevated"
          >
            Hoje
          </button>

          <button
            type="button"
            onClick={onSemanaAnterior}
            aria-label="Semana anterior"
            className="grid h-8 w-8 place-items-center rounded-full border border-border transition hover:bg-surface-elevated"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onProximaSemana}
            aria-label="Próxima semana"
            className="grid h-8 w-8 place-items-center rounded-full border border-border transition hover:bg-surface-elevated"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
        {dias.map((dia) => {
          const selecionado = mesmoDia(dia, dataSelecionada);
          const temAgendamento = diasComAgendamento.has(
            chaveDia(dia),
          );

          return (
            <button
              key={dia.toISOString()}
              type="button"
              onClick={() => onSelecionar(dia)}
              aria-pressed={selecionado}
              aria-label={formatarDataCompleta(dia)}
              className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl border px-1 py-2 text-center transition ${selecionado
                ? "border-gold bg-gold text-gold-foreground"
                : "border-border bg-background/40 text-foreground hover:bg-surface-elevated"
                }`}
            >
              <span
                className={`text-[10px] uppercase tracking-wide ${selecionado
                  ? "text-gold-foreground/80"
                  : "text-muted-foreground"
                  }`}
              >
                {formatarDiaSemanaCurto(dia)}
              </span>

              <span className="text-base font-semibold">
                {dia.getDate()}
              </span>

              <span
                className={`h-1.5 w-1.5 rounded-full ${temAgendamento
                  ? selecionado
                    ? "bg-gold-foreground"
                    : "bg-gold"
                  : "bg-transparent"
                  }`}
              />
            </button>
          );
        })}
      </div>
    </section>
  );
}

function LinhaDoTempoDia({
  agendamentos,
  funcionamento,
  bloqueios,
  dia,
  mostrarProfissional,
  onAbrir,
}: {
  agendamentos: Solicitacao[];
  funcionamento: { abre: string; fecha: string } | null;
  bloqueios: IndisponibilidadeAgenda[];
  // Dia exibido (AAAA-MM-DD), para recortar bloqueios de vários dias.
  dia: string;
  mostrarProfissional: boolean;
  onAbrir: (agendamentoId: string) => void;
}) {
  const intervalos = useMemo(
    () => agendamentos.map(criarIntervalo),
    [agendamentos],
  );

  const colunas = useMemo(
    () => distribuirEmColunas(intervalos),
    [intervalos],
  );

  const aberturaMinutos = funcionamento
    ? converterHoraParaMinutos(funcionamento.abre)
    : null;
  const fechamentoMinutos = funcionamento
    ? converterHoraParaMinutos(funcionamento.fecha)
    : null;

  const janela = calcularJanelaDaEscala({
    aberturaMinutos,
    fechamentoMinutos,
    intervalos,
  });

  if (!janela) {
    return null;
  }

  const paraPixels = (minutos: number) =>
    (minutos - janela.inicioMinutos) * PIXELS_POR_MINUTO;

  const alturaTotal = paraPixels(janela.fimMinutos);

  const marcacoes: number[] = [];
  for (
    let minuto = janela.inicioMinutos;
    minuto <= janela.fimMinutos;
    minuto += 30
  ) {
    marcacoes.push(minuto);
  }

  // Períodos fora do funcionamento ficam sombreados para não parecerem livres.
  const periodosFechados: { inicio: number; fim: number }[] =
    aberturaMinutos === null || fechamentoMinutos === null
      ? [{ inicio: janela.inicioMinutos, fim: janela.fimMinutos }]
      : [
          { inicio: janela.inicioMinutos, fim: aberturaMinutos },
          { inicio: fechamentoMinutos, fim: janela.fimMinutos },
        ].filter((periodo) => periodo.fim > periodo.inicio);

  // Bloqueios recortados ao dia e à escala exibida (um bloqueio de vários
  // dias ocupa o dia inteiro, sem esticar a escala).
  const faixasBloqueio = bloqueios
    .map((bloqueio) => {
      const inicio =
        formatarDataInputSaoPaulo(bloqueio.inicio) < dia
          ? 0
          : minutosNoDiaSaoPaulo(bloqueio.inicio);
      const fim =
        formatarDataInputSaoPaulo(bloqueio.fim) > dia
          ? 24 * 60
          : minutosNoDiaSaoPaulo(bloqueio.fim);

      return {
        id: bloqueio.id,
        motivo: bloqueio.motivo,
        inicio: Math.max(inicio, janela.inicioMinutos),
        fim: Math.min(fim, janela.fimMinutos),
        inicioReal: inicio,
        fimReal: fim,
      };
    })
    .filter((faixa) => faixa.fim > faixa.inicio);

  return (
    <div className="px-3 py-5 sm:px-5">
      <div className="flex" style={{ height: alturaTotal }}>
        <div className="relative w-11 shrink-0 sm:w-14">
          {marcacoes
            .filter((minuto) => minuto % 60 === 0)
            .map((minuto) => (
              <span
                key={minuto}
                className="absolute right-2 -translate-y-1/2 text-[11px] tabular-nums text-muted-foreground"
                style={{ top: paraPixels(minuto) }}
              >
                {formatarMinutosComoHora(minuto)}
              </span>
            ))}
        </div>

        <div className="relative min-w-0 flex-1 border-l border-border">
          {periodosFechados.map((periodo) => (
            <div
              key={periodo.inicio}
              aria-hidden="true"
              className="absolute inset-x-0 bg-background/50"
              style={{
                top: paraPixels(periodo.inicio),
                height:
                  (periodo.fim - periodo.inicio) * PIXELS_POR_MINUTO,
              }}
            >
              <span className="absolute right-2 top-1 text-[10px] uppercase tracking-wide text-muted-foreground/70">
                Fechado
              </span>
            </div>
          ))}

          {marcacoes.map((minuto) => (
            <div
              key={minuto}
              aria-hidden="true"
              className={`absolute inset-x-0 border-t ${
                minuto % 60 === 0
                  ? "border-border"
                  : "border-dashed border-border/50"
              }`}
              style={{ top: paraPixels(minuto) }}
            />
          ))}

          {faixasBloqueio.map((faixa) => {
            const descricao = `Bloqueio ${formatarMinutosComoHora(
              Math.min(faixa.inicioReal, 24 * 60 - 1),
            )} – ${
              faixa.fimReal >= 24 * 60
                ? "fim do dia"
                : formatarMinutosComoHora(faixa.fimReal)
            }${faixa.motivo ? ` · ${faixa.motivo}` : ""}`;

            return (
              <div
                key={faixa.id}
                role="note"
                title={descricao}
                aria-label={descricao}
                className="absolute inset-x-0 overflow-hidden border-y border-destructive/30 bg-[repeating-linear-gradient(135deg,color-mix(in_oklab,var(--destructive)_14%,transparent)_0_6px,transparent_6px_12px)]"
                style={{
                  top: paraPixels(faixa.inicio),
                  height: (faixa.fim - faixa.inicio) * PIXELS_POR_MINUTO,
                }}
              >
                <span className="absolute left-2 top-1 max-w-[calc(100%-1rem)] text-[10px] font-medium uppercase leading-4 tracking-wide text-destructive/80 [overflow-wrap:anywhere]">
                  {descricao}
                </span>
              </div>
            );
          })}

          {agendamentos.map((agendamento, indice) => {
            const intervalo = intervalos[indice];
            const posicao = colunas.get(agendamento.id) ?? {
              coluna: 0,
              totalColunas: 1,
            };

            return (
              <BlocoAgendamento
                key={agendamento.id}
                agendamento={agendamento}
                top={paraPixels(intervalo.inicioMinutos)}
                altura={
                  (intervalo.fimMinutos - intervalo.inicioMinutos) *
                  PIXELS_POR_MINUTO
                }
                coluna={posicao.coluna}
                totalColunas={posicao.totalColunas}
                mostrarProfissional={mostrarProfissional}
                onClick={() => onAbrir(agendamento.id)}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}

const corStatusBloco: Record<string, string> = {
  SOLICITADO: "border-l-amber-500",
  CONFIRMADO: "border-l-emerald-500",
  CONCLUIDO: "border-l-gold",
};

function BlocoAgendamento({
  agendamento,
  top,
  altura,
  coluna,
  totalColunas,
  mostrarProfissional,
  onClick,
}: {
  agendamento: Solicitacao;
  top: number;
  altura: number;
  coluna: number;
  totalColunas: number;
  // Visão geral: identifica de quem é o atendimento.
  mostrarProfissional: boolean;
  onClick: () => void;
}) {
  const horario = `${formatarHora(agendamento.inicio)} – ${formatarHora(
    agendamento.fim,
  )}`;
  const resumo = `${horario} · ${agendamento.cliente.nome} · ${
    agendamento.servico.nome
  }${
    mostrarProfissional ? ` · ${agendamento.profissional.nome}` : ""
  } · ${traduzirStatus(agendamento.status)}`;
  const compacto = altura < 64;

  return (
    <div
      className="absolute z-10 px-0.5 sm:px-1"
      style={{
        top,
        height: altura,
        left: `${(coluna / totalColunas) * 100}%`,
        width: `${100 / totalColunas}%`,
      }}
    >
      {/* Fundo sólido para a grade não atravessar o cartão. */}
      <div className="h-full rounded-xl bg-surface">
        <button
          type="button"
          onClick={onClick}
          title={resumo}
          aria-label={resumo}
          className={`flex h-full w-full min-w-0 overflow-hidden rounded-xl border border-l-4 border-border bg-background/40 text-left transition hover:border-gold/40 hover:bg-surface-elevated ${
            corStatusBloco[agendamento.status] ?? ""
          } ${
            compacto
              ? "items-center gap-2 px-2 py-0 text-xs"
              : "items-start gap-3 px-3 py-2"
          }`}
        >
          {compacto ? (
            <>
              <span className="shrink-0 font-semibold tabular-nums text-gold">
                {formatarHora(agendamento.inicio)}
              </span>
              <span className="truncate font-medium">
                {agendamento.cliente.nome}
              </span>
              <span className="hidden truncate text-muted-foreground sm:inline">
                {agendamento.servico.nome}
              </span>

              {agendamento.cupomCodigo && (
                <span
                  title={`Cupom ${agendamento.cupomCodigo}`}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[10px] font-medium text-emerald-400"
                >
                  <TicketPercent className="h-3 w-3" />
                  Cupom
                </span>
              )}
            </>
          ) : (
            <>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold tabular-nums text-gold">
                  {horario}
                </p>
                <p className="truncate text-sm font-medium">
                  {agendamento.cliente.nome}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {agendamento.servico.nome}
                  {mostrarProfissional &&
                    ` · ${agendamento.profissional.nome}`}
                </p>
              </div>

              <div
                className={
                  totalColunas > 1
                    ? "hidden flex-col items-end gap-1 lg:flex"
                    : "flex flex-col items-end gap-1"
                }
              >
                <StatusBadge status={agendamento.status} />

                {agendamento.cupomCodigo && (
                  <span
                    title={`Cupom ${agendamento.cupomCodigo}`}
                    className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[10px] font-medium text-emerald-400"
                  >
                    <TicketPercent className="h-3 w-3" />
                    Cupom
                  </span>
                )}
              </div>
            </>
          )}
        </button>
      </div>
    </div>
  );
}

function PainelDetalhes({
  agendamento,
  isMobile,
  processandoId,
  formaPagamentoAtual,
  valorAtual,
  onFechar,
  onFormaPagamentoChange,
  onValorChange,
  onConfirmar,
  onAbrirRecusa,
  onAbrirRemarcacao,
  onConcluir,
  onAbrirCancelamento,
  onServicosAlterados,
}: {
  agendamento: Solicitacao | null;
  isMobile: boolean;
  processandoId: string;
  formaPagamentoAtual: FormaPagamentoValor;
  valorAtual: string;
  onFechar: () => void;
  onFormaPagamentoChange: (valor: FormaPagamentoValor) => void;
  onValorChange: (valor: string) => void;
  onConfirmar: () => void;
  onAbrirRecusa: () => void;
  onAbrirRemarcacao: () => void;
  onConcluir: (observacaoAtendimento: string, formaPagamentoExtras?: string) => void;
  onAbrirCancelamento: () => void;
  onServicosAlterados: () => void;
}) {
  const aberto = agendamento !== null;

  if (isMobile) {
    return (
      <Drawer
        open={aberto}
        onOpenChange={(proximoEstado) => {
          if (!proximoEstado) {
            onFechar();
          }
        }}
      >
        <DrawerContent className="border-border bg-surface">
          {agendamento && (
            <>
              <DrawerHeader className="text-left">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <DrawerTitle className="truncate font-display text-xl">
                      {agendamento.cliente.nome}
                    </DrawerTitle>
                    <DrawerDescription>
                      {formatarDataCompleta(agendamento.inicio)} ·{" "}
                      {formatarHora(agendamento.inicio)} –{" "}
                      {formatarHora(agendamento.fim)}
                    </DrawerDescription>
                  </div>

                  <DrawerClose asChild>
                    <button
                      type="button"
                      aria-label="Fechar"
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-border text-muted-foreground transition hover:bg-surface-elevated"
                    >
                      <XCircle className="h-4 w-4" />
                    </button>
                  </DrawerClose>
                </div>
              </DrawerHeader>

              <div className="max-h-[70vh] overflow-y-auto px-4 pb-6">
                <ConteudoDetalhes
                  key={agendamento.id}
                  agendamento={agendamento}
                  processandoId={processandoId}
                  formaPagamentoAtual={formaPagamentoAtual}
                  valorAtual={valorAtual}
                  onFormaPagamentoChange={onFormaPagamentoChange}
                  onValorChange={onValorChange}
                  onConfirmar={onConfirmar}
                  onAbrirRecusa={onAbrirRecusa}
                  onAbrirRemarcacao={onAbrirRemarcacao}
                  onConcluir={onConcluir}
                  onAbrirCancelamento={onAbrirCancelamento}
                  onServicosAlterados={onServicosAlterados}
                />
              </div>
            </>
          )}
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Dialog
      open={aberto}
      onOpenChange={(proximoEstado) => {
        if (!proximoEstado) {
          onFechar();
        }
      }}
    >
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto border-border bg-surface">
        {agendamento && (
          <>
            <DialogHeader>
              <DialogTitle className="font-display text-xl">
                {agendamento.cliente.nome}
              </DialogTitle>
              <DialogDescription>
                {formatarDataCompleta(agendamento.inicio)} ·{" "}
                {formatarHora(agendamento.inicio)} –{" "}
                {formatarHora(agendamento.fim)}
              </DialogDescription>
            </DialogHeader>

            <ConteudoDetalhes
              key={agendamento.id}
              agendamento={agendamento}
              processandoId={processandoId}
              formaPagamentoAtual={formaPagamentoAtual}
              valorAtual={valorAtual}
              onFormaPagamentoChange={onFormaPagamentoChange}
              onValorChange={onValorChange}
              onConfirmar={onConfirmar}
              onAbrirRecusa={onAbrirRecusa}
              onAbrirRemarcacao={onAbrirRemarcacao}
              onConcluir={onConcluir}
              onAbrirCancelamento={onAbrirCancelamento}
                  onServicosAlterados={onServicosAlterados}
            />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ConteudoDetalhes({
  agendamento,
  processandoId,
  formaPagamentoAtual,
  valorAtual,
  onFormaPagamentoChange,
  onValorChange,
  onConfirmar,
  onAbrirRecusa,
  onAbrirRemarcacao,
  onConcluir,
  onAbrirCancelamento,
  onServicosAlterados,
}: {
  agendamento: Solicitacao;
  processandoId: string;
  formaPagamentoAtual: FormaPagamentoValor;
  valorAtual: string;
  onFormaPagamentoChange: (valor: FormaPagamentoValor) => void;
  onValorChange: (valor: string) => void;
  onConfirmar: () => void;
  onAbrirRecusa: () => void;
  onAbrirRemarcacao: () => void;
  onConcluir: (observacaoAtendimento: string, formaPagamentoExtras?: string) => void;
  onAbrirCancelamento: () => void;
  onServicosAlterados: () => void;
}) {
  const [observacaoAtendimento, setObservacaoAtendimento] = useState("");
  const [formaPagamentoExtras, setFormaPagamentoExtras] = useState("PIX");
  const processando = processandoId === agendamento.id;
  const extrasCentavos = totaisDoAtendimento(agendamento).extras;
  const assinaturaComExtras = formaPagamentoAtual === "ASSINATURA" && extrasCentavos > 0;
  const statusComServicos =
    agendamento.status === "SOLICITADO" ||
    agendamento.status === "CONFIRMADO" ||
    agendamento.status === "CONCLUIDO";
  const whatsappUrl =
    agendamento.status === "CONFIRMADO"
      ? criarUrlWhatsAppConfirmacao(agendamento)
      : null;
  const podeRemarcar =
    agendamento.status === "SOLICITADO" ||
    agendamento.status === "CONFIRMADO";

  return (
    <div className="space-y-4 pt-2">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={agendamento.status} />

        {agendamento.cupomCodigo && (
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-400">
            <TicketPercent className="h-3.5 w-3.5" />
            Cupom {agendamento.cupomCodigo}
          </span>
        )}
      </div>

      <AvisoIdentificacaoPendente
        key={agendamento.id}
        agendamentoId={agendamento.id}
        origem={agendamento.origem ?? null}
        identificacaoPendente={Boolean(agendamento.identificacaoPendente)}
        motivo={agendamento.motivoPendenciaIdentificacao ?? null}
        nomeInformado={agendamento.contatoNomeInformado ?? null}
        telefoneInformado={agendamento.contatoTelefoneInformado ?? null}
      />

      {agendamento.cliente.assinaturas[0] && (
        <div className="rounded-xl border border-gold/40 bg-gold-soft/20 p-3 text-sm">
          <div className="flex items-center gap-2 font-semibold text-gold"><Crown className="h-4 w-4" /> Cliente RD Black Premium</div>
          <p className="mt-1">{agendamento.cliente.assinaturas[0].plano.nome} · {agendamento.cliente.assinaturas[0].saldoCortes} corte(s) disponível(is)</p>
          {agendamento.pretendeUsarAssinatura && (
            <p className="mt-2 text-xs font-semibold">Cliente solicitou utilizar 1 corte da assinatura neste atendimento.</p>
          )}
          <p className="mt-1 text-xs text-muted-foreground">O corte somente será debitado na conclusão, se o saldo ainda estiver disponível.</p>
        </div>
      )}
      {agendamento.pretendeUsarAssinatura && !agendamento.cliente.assinaturas[0] && (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs">O cliente solicitou usar a assinatura, mas não há assinatura ativa atualmente. Verifique antes de concluir.</p>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <InfoBox
          icon={Scissors}
          title="Serviço"
          lines={[
            agendamento.servico.nome,
            `${calcularDuracaoMinutos(agendamento.inicio, agendamento.fim)} min`,
            formatarMoeda(agendamento.servico.precoCentavos),
          ]}
        />

        <InfoBox
          icon={UserRound}
          title="Profissional"
          lines={[
            agendamento.profissional.nome,
            `Status: ${traduzirStatus(agendamento.status)}`,
          ]}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <ContatoLinha
          icon={Mail}
          label="E-mail"
          value={agendamento.cliente.email ?? "Não informado (agendamento sem conta)"}
        />

        <ContatoLinha
          icon={Phone}
          label="Telefone"
          value={formatarTelefone(agendamento.cliente.telefone)}
        />
      </div>

      {agendamento.cupomCodigo && (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4">
          <div className="flex items-start gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-emerald-500/15">
              <TicketPercent className="h-5 w-5 text-emerald-400" />
            </div>

            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold uppercase tracking-widest text-emerald-400">
                Desconto aplicado
              </p>

              <p className="mt-1 font-mono text-base font-semibold text-foreground">
                {agendamento.cupomCodigo}
              </p>

              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                    Preço original
                  </p>
                  <p className="mt-1 text-sm font-medium">
                    {formatarMoeda(
                      agendamento.precoOriginalCentavos ??
                        agendamento.servico.precoCentavos,
                    )}
                  </p>
                </div>

                <div>
                  <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                    Desconto
                  </p>
                  <p className="mt-1 text-sm font-medium text-emerald-400">
                    -{" "}
                    {formatarMoeda(
                      agendamento.descontoCupomCentavos ?? 0,
                    )}
                  </p>
                </div>

                <div>
                  <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                    Cobrar
                  </p>
                  <p className="mt-1 text-base font-semibold text-foreground">
                    {formatarMoeda(
                      agendamento.valorFinalCentavos ??
                        agendamento.servico.precoCentavos,
                    )}
                  </p>
                </div>
              </div>

              <p className="mt-3 text-xs leading-5 text-muted-foreground">
                O valor de conclusão do atendimento já considera este desconto.
              </p>
            </div>
          </div>
        </div>
      )}
      {whatsappUrl && (
        <Button
          asChild
          type="button"
          variant="outline"
          className="h-14 w-full rounded-xl border-emerald-500/50 bg-emerald-500/10 text-base font-semibold text-emerald-500 shadow-sm transition hover:bg-emerald-500/20 hover:text-emerald-400"
        >
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Enviar confirmação de ${agendamento.cliente.nome} pelo WhatsApp`}
          >
            <MessageCircle className="mr-3 h-6 w-6" />
            Enviar confirmação no WhatsApp
          </a>
        </Button>
      )}

      {agendamento.observacaoCliente && (
        <div className="rounded-2xl border border-border bg-background/40 p-4">
          <h3 className="text-sm font-medium">
            Observação do cliente
          </h3>

          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            {agendamento.observacaoCliente}
          </p>
        </div>
      )}

      {agendamento.status === "CONCLUIDO" && (
        <section className="space-y-3 rounded-2xl border border-gold/30 bg-background/40 p-4">
          <h3 className="text-sm font-semibold text-gold">Registro do atendimento concluído</h3>
          <div className="grid gap-2 text-sm sm:grid-cols-2">
            <p><span className="text-muted-foreground">Pagamento:</span> {agendamento.formaPagamento?.replaceAll("_", " ") ?? "Não informado"}</p>
            <p><span className="text-muted-foreground">Recebido:</span> {agendamento.valorPagoCentavos == null ? "Não registrado" : formatarMoeda(agendamento.valorPagoCentavos)}</p>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-widest text-muted-foreground">Observação do barbeiro / equipe</p>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6">
              {formatarObservacaoBarbeiro(agendamento.observacaoInterna) || "Nenhuma observação interna registrada neste atendimento."}
            </p>
          </div>
          {agendamento.observacaoPagamento && (
            <div>
              <p className="text-xs font-medium uppercase tracking-widest text-muted-foreground">Observação de pagamento</p>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm">{agendamento.observacaoPagamento}</p>
            </div>
          )}
        </section>
      )}

      {statusComServicos && (
        <ServicosAtendimento
          agendamentoId={agendamento.id}
          onAlterado={onServicosAlterados}
        />
      )}

      {podeRemarcar && (
        <div className="rounded-2xl border border-border bg-background/40 p-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="flex items-center gap-2 text-sm font-medium">
                <CalendarClock className="h-4 w-4 text-gold" />
                Editar horário
              </p>

              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                Remarque pelos horários disponíveis ou defina um
                horário e uma duração personalizados.
              </p>
            </div>

            <Button
              type="button"
              variant="outline"
              disabled={processando}
              onClick={onAbrirRemarcacao}
              className="h-11 w-full rounded-xl sm:w-auto"
            >
              <CalendarClock className="mr-2 h-4 w-4" />
              Remarcar horário
            </Button>
          </div>
        </div>
      )}

      {agendamento.status === "SOLICITADO" && (
        <div className="rounded-2xl border border-border bg-background/40 p-3">
          <p className="mb-3 text-sm font-medium">
            Decisão da equipe
          </p>

          <div className="grid gap-2">
            <Button
              type="button"
              disabled={processando}
              onClick={onConfirmar}
              className="h-11 w-full rounded-xl"
            >
              {processando ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="mr-2 h-4 w-4" />
              )}
              {processando ? "Processando..." : "Confirmar"}
            </Button>

            <Button
              type="button"
              variant="outline"
              disabled={processando}
              onClick={onAbrirRecusa}
              className="h-11 w-full rounded-xl"
            >
              <XCircle className="mr-2 h-4 w-4" />
              Recusar
            </Button>
          </div>
        </div>
      )}

      {agendamento.status === "CONFIRMADO" && (
        <div className="rounded-2xl border border-border bg-background/40 p-3">
          <p className="mb-3 text-sm font-medium">
            Concluir atendimento
          </p>

          <div className="space-y-3">
            <div className="space-y-2">
              <label className="text-xs uppercase tracking-widest text-muted-foreground">
                Forma de pagamento
              </label>

              <select
                value={formaPagamentoAtual}
                onChange={(event) =>
                  onFormaPagamentoChange(
                    event.target.value as FormaPagamentoValor,
                  )
                }
                className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-gold"
              >
                {formasPagamento.map((forma) => (
                  <option key={forma.value} value={forma.value}>
                    {forma.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label className="text-xs uppercase tracking-widest text-muted-foreground">
                Valor recebido
              </label>

              <input
                value={valorAtual}
                onChange={(event) =>
                  onValorChange(event.target.value)
                }
                disabled={formaPagamentoAtual === "ASSINATURA" && !assinaturaComExtras}
                inputMode="decimal"
                className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-gold disabled:cursor-not-allowed disabled:opacity-60"
              />

              {formaPagamentoAtual === "ASSINATURA" && !assinaturaComExtras && (
                <p className="text-xs leading-5 text-muted-foreground">
                  O valor fica zerado e o sistema tenta descontar 1
                  corte da assinatura ativa do cliente.
                </p>
              )}

              {assinaturaComExtras && (
                <div className="space-y-2">
                  <p className="text-xs leading-5 text-muted-foreground">
                    A assinatura cobre o serviço agendado (1 corte). Informe o
                    valor recebido pelos serviços extras
                    ({formatarMoeda(extrasCentavos)} no catálogo) e como foi pago.
                  </p>
                  <label htmlFor={"forma-extras-" + agendamento.id} className="text-xs uppercase tracking-widest text-muted-foreground">
                    Pagamento dos extras
                  </label>
                  <select
                    id={"forma-extras-" + agendamento.id}
                    value={formaPagamentoExtras}
                    onChange={(event) => setFormaPagamentoExtras(event.target.value)}
                    className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-gold"
                  >
                    {formasPagamento
                      .filter((forma) => !["ASSINATURA", "CORTESIA"].includes(forma.value))
                      .map((forma) => (
                        <option key={forma.value} value={forma.value}>
                          {forma.label}
                        </option>
                      ))}
                  </select>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <label htmlFor={`observacao-atendimento-${agendamento.id}`} className="text-xs uppercase tracking-widest text-muted-foreground">
                Observação do barbeiro (opcional)
              </label>
              <textarea
                id={`observacao-atendimento-${agendamento.id}`}
                value={observacaoAtendimento}
                onChange={(event) => setObservacaoAtendimento(event.target.value)}
                maxLength={1000}
                disabled={processando}
                rows={3}
                placeholder="Ex.: cliente preferiu acabamento mais baixo; observar na próxima visita."
                className="min-h-24 w-full resize-y rounded-xl border border-input bg-background px-3 py-2 text-sm outline-none transition focus:border-gold disabled:opacity-60"
              />
              <p className="text-xs text-muted-foreground">Nota interna, visível apenas para a equipe. {observacaoAtendimento.length}/1000</p>
            </div>

            <Button
              type="button"
              disabled={processando}
              onClick={() => onConcluir(observacaoAtendimento, assinaturaComExtras ? formaPagamentoExtras : undefined)}
              className="h-11 w-full rounded-xl"
            >
              {processando ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="mr-2 h-4 w-4" />
              )}
              {processando ? "Processando..." : "Marcar concluído"}
            </Button>

            <Button
              type="button"
              variant="outline"
              disabled={processando}
              onClick={onAbrirCancelamento}
              className="h-11 w-full rounded-xl border-destructive/40 text-destructive hover:bg-destructive/10"
            >
              <XCircle className="mr-2 h-4 w-4" />
              Cancelar pela equipe
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const estilos: Record<string, string> = {
    SOLICITADO: "border-amber-500/40 bg-amber-500/10 text-amber-600",
    CONFIRMADO: "border-emerald-500/40 bg-emerald-500/10 text-emerald-600",
    CONCLUIDO: "border-gold/40 bg-gold-soft text-gold",
    RECUSADO: "border-destructive/40 bg-destructive/10 text-destructive",
  };

  return (
    <span
      className={`inline-flex shrink-0 rounded-full border px-3 py-1 text-xs font-medium ${estilos[status] ??
        "border-border bg-background text-muted-foreground"
        }`}
    >
      {traduzirStatus(status)}
    </span>
  );
}

function InfoBox({
  icon: Icon,
  title,
  lines,
}: {
  icon: LucideIcon;
  title: string;
  lines: string[];
}) {
  return (
    <div className="rounded-2xl border border-border bg-background/40 p-4">
      <div className="flex items-center gap-2 text-sm font-medium">
        <Icon className="h-4 w-4 text-gold" />
        {title}
      </div>

      <div className="mt-3 space-y-1">
        {lines.map((line, index) => (
          <p
            key={`${title}-${line}-${index}`}
            className={
              index === 0
                ? "break-words text-sm"
                : "break-words text-xs text-muted-foreground"
            }
          >
            {line}
          </p>
        ))}
      </div>
    </div>
  );
}

function ContatoLinha({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-border bg-background/40 p-3">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gold-soft text-gold">
        <Icon className="h-4 w-4" />
      </span>

      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="break-words text-sm">{value}</p>
      </div>
    </div>
  );
}

function formatarMoeda(precoCentavos: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(precoCentavos / 100);
}

function formatarHora(valor: string | Date): string {
  return new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: TIMEZONE_PADRAO,
  }).format(new Date(valor));
}

function formatarDataCompleta(valor: string | Date): string {
  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: TIMEZONE_PADRAO,
  }).format(new Date(valor));
}

function formatarDiaSemanaCurto(data: Date): string {
  const texto = new Intl.DateTimeFormat("pt-BR", {
    weekday: "short",
  })
    .format(data)
    .replace(".", "");

  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

function formatarMesAno(data: Date): string {
  const texto = new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
  }).format(data);

  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

function obterInicioDoDia(data: Date): Date {
  return new Date(
    data.getFullYear(),
    data.getMonth(),
    data.getDate(),
  );
}

function adicionarDias(data: Date, dias: number): Date {
  const resultado = obterInicioDoDia(data);
  resultado.setDate(resultado.getDate() + dias);
  return resultado;
}

function obterInicioDaSemana(data: Date): Date {
  const diaSemana = (data.getDay() + 6) % 7;
  return adicionarDias(data, -diaSemana);
}

function mesmoDia(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function chaveDia(data: Date): string {
  return `${data.getFullYear()}-${data.getMonth()}-${data.getDate()}`;
}

function normalizarTelefoneWhatsApp(
  telefone: string | null,
): string | null {
  if (!telefone) {
    return null;
  }

  const numeros = telefone.replace(/\D/g, "");

  if (
    numeros.startsWith("55") &&
    (numeros.length === 12 || numeros.length === 13)
  ) {
    return numeros;
  }

  if (numeros.length === 10 || numeros.length === 11) {
    return `55${numeros}`;
  }

  return null;
}

function criarUrlWhatsAppConfirmacao(
  agendamento: Solicitacao,
): string | null {
  const telefone = normalizarTelefoneWhatsApp(
    agendamento.cliente.telefone,
  );

  if (!telefone) {
    return null;
  }

  const primeiroNome =
    agendamento.cliente.nome.trim().split(/\s+/)[0] || "cliente";

  const data = new Intl.DateTimeFormat("pt-BR", {
    timeZone: TIMEZONE_PADRAO,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(agendamento.inicio));

  const horario = formatarHora(agendamento.inicio);

  const mensagem = [
    `Olá, ${primeiroNome}! 👋`,
    "",
    `Seu horário no Studio RD Black está confirmado para ${data} às ${horario}.`,
    `Serviço: ${agendamento.servico.nome}.`,
    `Profissional: ${agendamento.profissional.nome}.`,
    "",
    "Te esperamos! ✂️",
  ].join("\n");

  return `https://wa.me/${telefone}?text=${encodeURIComponent(
    mensagem,
  )}`;
}
function formatarTelefone(telefone: string | null): string {
  if (!telefone) {
    return "Não informado";
  }

  const numeros = telefone.replace(/\D/g, "");

  if (numeros.length === 11) {
    return numeros.replace(
      /(\d{2})(\d{5})(\d{4})/,
      "($1) $2-$3",
    );
  }

  if (numeros.length === 10) {
    return numeros.replace(
      /(\d{2})(\d{4})(\d{4})/,
      "($1) $2-$3",
    );
  }

  return telefone;
}

function converterPrecoParaCentavos(valor: string): number {
  const limpo = valor
    .trim()
    .replace(/\./g, "")
    .replace(",", ".");

  const numero = Number(limpo);

  if (!Number.isFinite(numero)) {
    return 0;
  }

  return Math.round(numero * 100);
}

function traduzirStatus(status: string): string {
  const mapa: Record<string, string> = {
    SOLICITADO: "aguardando decisão",
    CONFIRMADO: "confirmado",
    CONCLUIDO: "concluído",
    RECUSADO: "recusado",
    CANCELADO_CLIENTE: "cancelado pelo cliente",
    CANCELADO_FUNCIONARIO: "cancelado pela equipe",
    FALTOU: "não compareceu",
  };

  return mapa[status] ?? status;
}

function formatarDataInput(data: Date): string {
  const ano = data.getFullYear();
  const mes = String(data.getMonth() + 1).padStart(2, "0");
  const dia = String(data.getDate()).padStart(2, "0");

  return `${ano}-${mes}-${dia}`;
}

function formatarDataInputSaoPaulo(valor: string | Date): string {
  const partes = new Intl.DateTimeFormat("pt-BR", {
    timeZone: TIMEZONE_PADRAO,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(valor));

  const mapa = Object.fromEntries(
    partes.map((parte) => [parte.type, parte.value]),
  );

  return `${mapa.year}-${mapa.month}-${mapa.day}`;
}

function criarDataLocal(dataInput: string): Date {
  const [ano, mes, dia] = dataInput.split("-").map(Number);

  return new Date(ano, mes - 1, dia);
}

function criarDataHoraLocal(
  dataInput: string,
  horario: string,
): Date {
  const [ano, mes, dia] = dataInput.split("-").map(Number);
  const [hora, minuto] = horario.split(":").map(Number);

  return new Date(ano, mes - 1, dia, hora, minuto, 0, 0);
}

function obterNomeDia(dataInput: string): string {
  const data = criarDataLocal(dataInput);

  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
  }).format(data);
}

function obterProximosDiasFuncionamento(
  quantidadeDias = 21,
): string[] {
  const dias: string[] = [];
  const hoje = new Date();

  hoje.setHours(0, 0, 0, 0);

  for (let indice = 0; indice < quantidadeDias; indice += 1) {
    const data = new Date(hoje);

    data.setDate(hoje.getDate() + indice);

    const diaSemana = data.getDay();

    if (funcionamentoPorDia[diaSemana]) {
      dias.push(formatarDataInput(data));
    }
  }

  return dias;
}

function converterHoraParaMinutos(hora: string): number {
  const [horas, minutos] = hora.split(":").map(Number);

  return horas * 60 + minutos;
}

function formatarMinutosComoHora(totalMinutos: number): string {
  const horas = Math.floor(totalMinutos / 60);
  const minutos = totalMinutos % 60;

  return `${String(horas).padStart(2, "0")}:${String(minutos).padStart(2, "0")}`;
}

function gerarHorariosDisponiveis(
  dataInput: string,
  duracaoMinutos: number,
): string[] {
  const data = criarDataLocal(dataInput);
  const regra = funcionamentoPorDia[data.getDay()];

  if (!regra) {
    return [];
  }

  const abertura = converterHoraParaMinutos(regra.abre);
  const fechamento = converterHoraParaMinutos(regra.fecha);
  const horarios: string[] = [];

  for (
    let horario = abertura;
    horario + duracaoMinutos <= fechamento;
    horario += INTERVALO_INICIO_MINUTOS
  ) {
    const horarioFormatado = formatarMinutosComoHora(horario);
    const inicioHorario = criarDataHoraLocal(
      dataInput,
      horarioFormatado,
    );

    if (inicioHorario.getTime() <= new Date().getTime()) {
      continue;
    }

    horarios.push(horarioFormatado);
  }

  return horarios;
}

function criarInicioIsoLocal(
  dataInput: string,
  horario: string,
): string {
  return `${dataInput}T${horario}`;
}

// Duração real do atendimento (pode diferir do catálogo).
function calcularDuracaoMinutos(
  inicio: string | Date,
  fim: string | Date,
): number {
  return Math.round(
    (new Date(fim).getTime() - new Date(inicio).getTime()) / 60000,
  );
}

function horarioValido(horario: string): boolean {
  const match = horario.match(/^(\d{2}):(\d{2})$/);

  return Boolean(
    match && Number(match[1]) < 24 && Number(match[2]) < 60,
  );
}

function converterDuracaoPersonalizada(valor: string): number | null {
  const texto = valor.trim();

  if (!/^\d+$/.test(texto)) {
    return null;
  }

  const minutos = Number(texto);

  return minutos > 0 ? minutos : null;
}

function existeConflitoComIndisponibilidade({
  inicioHorario,
  fimHorario,
  indisponibilidades,
  ignorarAgendamentoId,
}: {
  inicioHorario: Date;
  fimHorario: Date;
  indisponibilidades: IndisponibilidadeAgenda[];
  ignorarAgendamentoId?: string;
}): boolean {
  return indisponibilidades.some((indisponibilidade) => {
    if (
      ignorarAgendamentoId &&
      indisponibilidade.id === ignorarAgendamentoId
    ) {
      return false;
    }

    const inicioIndisponivel = new Date(indisponibilidade.inicio);
    const fimIndisponivel = new Date(indisponibilidade.fim);

    return (
      inicioIndisponivel < fimHorario &&
      fimIndisponivel > inicioHorario
    );
  });
}
