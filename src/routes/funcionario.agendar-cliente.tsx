import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  CalendarPlus,
  CheckCircle2,
  Clock,
  Loader2,
  MessageCircle,
  RefreshCw,
  Scissors,
  UserPlus,
  UserRound,
} from "lucide-react";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  funcionarioCriarAgendamentoParaCliente,
  funcionarioListarDadosParaAgendarCliente,
  listarIndisponibilidadesAgenda,
} from "@/lib/api/agendamento.functions";
import {
  CardProfissional,
  GradeProfissionais,
} from "@/components/agendamento/CardProfissional";
import {
  useInvalidarOcupacaoAgenda,
  useOcupacaoAgenda,
} from "@/hooks/use-ocupacao-agenda";
import { CadastroClienteDialog } from "@/components/clientes/CadastroClienteDialog";
import { CompletarCpfCliente } from "@/components/clientes/CompletarCpfCliente";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute(
  "/funcionario/agendar-cliente",
)({
  component: FuncionarioAgendarClientePage,

  head: () => ({
    meta: [
      {
        title: "Agendar cliente · Funcionário · Studio RD",
      },
    ],
  }),
});

type Cliente = {
  id: string;
  nome: string;
  email: string | null;
  telefone: string | null;
  /** 4 últimos dígitos do CPF; null = cadastro incompleto. */
  cpfFinal: string | null;
};

type Servico = {
  id: string;
  nome: string;
  duracaoMinutos: number;
  precoCentavos: number;
};

type Profissional = {
  id: string;
  nome: string;
  descricao: string | null;
  fotoUrl: string | null;
};

type IndisponibilidadeAgenda = {
  id: string;
  tipo: "AGENDAMENTO" | "BLOQUEIO";
  inicio: string | Date;
  fim: string | Date;
  motivo: string | null;
};

const INTERVALO_INICIO_MINUTOS = 5;
const ALMOCO_INICIO_MINUTOS = 12 * 60;
const ALMOCO_FIM_MINUTOS = 13 * 60;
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

function normalizarTexto(valor: string | null | undefined): string {
  return (valor ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function apenasNumeros(valor: string | null | undefined): string {
  return (valor ?? "").replace(/\D/g, "");
}

function formatarContatoCliente(cliente: Cliente): string {
  if (cliente.telefone) {
    return cliente.telefone;
  }

  return cliente.email ?? "Sem contato cadastrado";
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

function criarUrlWhatsAppAgendamentoManual({
  telefone,
  clienteNome,
  inicio,
  servicoNome,
  profissionalNome,
}: {
  telefone: string | null;
  clienteNome: string;
  inicio: string | Date;
  servicoNome: string;
  profissionalNome: string;
}): string | null {
  const numero = normalizarTelefoneWhatsApp(telefone);

  if (!numero) {
    return null;
  }

  const primeiroNome =
    clienteNome.trim().split(/\s+/)[0] || "cliente";

  const data = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(inicio));

  const horario = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(inicio));

  const mensagem = [
    `Olá, ${primeiroNome}! 👋`,
    "",
    `Seu horário no Studio RD Black está confirmado para ${data} às ${horario}.`,
    `Serviço: ${servicoNome}.`,
    `Profissional: ${profissionalNome}.`,
    "",
    "Te esperamos! ✂️",
  ].join("\n");

  return `https://wa.me/${numero}?text=${encodeURIComponent(
    mensagem,
  )}`;
}
function formatarDataInput(data: Date): string {
  const ano = data.getFullYear();
  const mes = String(data.getMonth() + 1).padStart(2, "0");
  const dia = String(data.getDate()).padStart(2, "0");

  return `${ano}-${mes}-${dia}`;
}

function criarDataLocal(dataInput: string): Date {
  const [ano, mes, dia] = dataInput.split("-").map(Number);

  return new Date(ano, mes - 1, dia);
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

function criarInicioIsoLocal(
  dataInput: string,
  horario: string,
): string {
  return `${dataInput}T${horario}`;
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

function horarioJaPassou(
  dataInput: string,
  horario: string,
): boolean {
  const inicioHorario = new Date(
    criarInicioIsoLocal(dataInput, horario),
  );

  return inicioHorario.getTime() <= Date.now();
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
    if (
      horario >= ALMOCO_INICIO_MINUTOS &&
      horario < ALMOCO_FIM_MINUTOS
    ) {
      continue;
    }
    const horarioFormatado = formatarMinutosComoHora(horario);

    if (!horarioJaPassou(dataInput, horarioFormatado)) {
      horarios.push(horarioFormatado);
    }
  }

  return horarios;
}
function ehEncaixePerfeito(
  horario: string,
  dataInput: string,
  duracaoMinutos: number,
  indisponibilidades: IndisponibilidadeAgenda[],
): boolean {
  const inicio = new Date(
    criarInicioIsoLocal(dataInput, horario),
  );

  const fim = new Date(
    inicio.getTime() +
    duracaoMinutos * 60 * 1000,
  );

  return indisponibilidades.some(
    (indisponibilidade) => {
      const inicioOcupado = new Date(
        indisponibilidade.inicio,
      );

      const fimOcupado = new Date(
        indisponibilidade.fim,
      );

      return (
        inicio.getTime() ===
        fimOcupado.getTime() ||
        fim.getTime() ===
        inicioOcupado.getTime()
      );
    },
  );
}

function existeConflitoComIndisponibilidade(
  inicioHorario: Date,
  fimHorario: Date,
  indisponibilidades: IndisponibilidadeAgenda[],
): boolean {
  return indisponibilidades.some((indisponibilidade) => {
    const inicioIndisponivel = new Date(indisponibilidade.inicio);
    const fimIndisponivel = new Date(indisponibilidade.fim);

    return (
      inicioIndisponivel < fimHorario &&
      fimIndisponivel > inicioHorario
    );
  });
}

function ClienteAutocomplete({
  clientes,
  clienteBusca,
  clienteSelecionadoId,
  onAlterarBusca,
  onSelecionarCliente,
}: {
  clientes: Cliente[];
  clienteBusca: string;
  clienteSelecionadoId: string;
  onAlterarBusca: (valor: string) => void;
  onSelecionarCliente: (cliente: Cliente) => void;
}) {
  const [mostrarSugestoes, setMostrarSugestoes] = useState(false);

  const clienteSelecionado = clientes.find(
    (cliente) => cliente.id === clienteSelecionadoId,
  );

  const clientesFiltrados = useMemo(() => {
    const termoTexto = normalizarTexto(clienteBusca.trim());
    const termoNumeros = apenasNumeros(clienteBusca);

    if (!termoTexto && !termoNumeros) {
      return clientes.slice(0, 8);
    }

    return clientes
      .filter((cliente) => {
        const nome = normalizarTexto(cliente.nome);
        const email = normalizarTexto(cliente.email);
        const telefone = apenasNumeros(cliente.telefone);

        return (
          nome.includes(termoTexto) ||
          email.includes(termoTexto) ||
          Boolean(termoNumeros && telefone.includes(termoNumeros))
        );
      })
      .slice(0, 8);
  }, [clientes, clienteBusca]);

  return (
    <div className="relative space-y-2">
      <label className="text-xs uppercase tracking-widest text-muted-foreground">
        Cliente
      </label>

      <input
        type="text"
        value={clienteBusca}
        onChange={(event) => {
          onAlterarBusca(event.target.value);
          setMostrarSugestoes(true);
        }}
        onFocus={() => setMostrarSugestoes(true)}
        onBlur={() => {
          window.setTimeout(() => setMostrarSugestoes(false), 150);
        }}
        placeholder="Digite nome, telefone ou e-mail do cliente"
        className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm outline-none transition focus:border-gold"
      />

      {mostrarSugestoes && (
        <div className="absolute left-0 right-0 top-full z-30 mt-2 max-h-72 overflow-y-auto rounded-xl border border-border bg-surface p-2 shadow-xl">
          {clientesFiltrados.length === 0 ? (
            <div className="px-3 py-4 text-sm text-muted-foreground">
              Nenhum cliente encontrado.
            </div>
          ) : (
            clientesFiltrados.map((cliente) => (
              <button
                key={cliente.id}
                type="button"
                onMouseDown={(event) => {
                  event.preventDefault();
                  onSelecionarCliente(cliente);
                  setMostrarSugestoes(false);
                }}
                className="w-full rounded-lg px-3 py-3 text-left transition hover:bg-surface-elevated"
              >
                <p className="text-sm font-medium">{cliente.nome}</p>

                <p className="mt-1 text-xs text-muted-foreground">
                  {formatarContatoCliente(cliente)}
                </p>
              </button>
            ))
          )}
        </div>
      )}

      {clienteSelecionado && (
        <div className="rounded-xl border border-gold/30 bg-gold-soft px-3 py-2 text-sm text-gold">
          Cliente selecionado:{" "}
          <strong>{clienteSelecionado.nome}</strong>
        </div>
      )}

      {!clienteSelecionadoId && clienteBusca && (
        <p className="text-xs text-muted-foreground">
          Selecione um cliente da lista para continuar.
        </p>
      )}
    </div>
  );
}

function FuncionarioAgendarClientePage() {
  const carregarDados = useServerFn(
    funcionarioListarDadosParaAgendarCliente,
  );

  const criarAgendamento = useServerFn(
    funcionarioCriarAgendamentoParaCliente,
  );

  const buscarIndisponibilidades = useServerFn(
    listarIndisponibilidadesAgenda,
  );

  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [servicos, setServicos] = useState<Servico[]>([]);
  const [profissionais, setProfissionais] = useState<
    Profissional[]
  >([]);

  const [clienteBusca, setClienteBusca] = useState("");
  const [clienteSelecionadoId, setClienteSelecionadoId] = useState("");
  const [servicoId, setServicoId] = useState("");
  const [profissionalId, setProfissionalId] = useState("");
  const [dataSelecionada, setDataSelecionada] = useState("");
  const [horarioSelecionado, setHorarioSelecionado] = useState("");

  // Ocupação somente do profissional selecionado, com cache por
  // profissional + dia: respostas de outro profissional nunca se misturam.
  const invalidarOcupacao = useInvalidarOcupacaoAgenda();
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
  const indisponibilidades = ocupacao.intervalos;
  const [observacaoCliente, setObservacaoCliente] =
    useState("");

  // Horário personalizado: a equipe digita início e duração livremente;
  // o backend só barra conflito com outro atendimento ativo.
  const [modoPersonalizado, setModoPersonalizado] = useState(false);
  const [horarioPersonalizado, setHorarioPersonalizado] = useState("");
  const [duracaoPersonalizada, setDuracaoPersonalizada] = useState("");

  const [cadastroClienteAberto, setCadastroClienteAberto] = useState(false);

  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");
  const [whatsappUltimoAgendamento, setWhatsappUltimoAgendamento] =
    useState<string | null>(null);

  async function buscarDados() {
    setCarregando(true);
    setErro("");

    try {
      const resposta = await carregarDados();

      setClientes(resposta.clientes);
      setServicos(resposta.servicos);
      setProfissionais(resposta.profissionais);
    } catch (error) {
      console.error(error);
      setErro("Não foi possível carregar os dados do agendamento.");
    } finally {
      setCarregando(false);
    }
  }

  const proximosDias = useMemo(
    () => obterProximosDiasFuncionamento(),
    [],
  );

  const clienteSelecionado = useMemo(
    () =>
      clientes.find((cliente) => cliente.id === clienteSelecionadoId) ??
      null,
    [clientes, clienteSelecionadoId],
  );

  const servicoSelecionado = useMemo(
    () =>
      servicos.find((servico) => servico.id === servicoId) ??
      null,
    [servicos, servicoId],
  );

  const profissionalSelecionado = useMemo(
    () =>
      profissionais.find(
        (profissional) => profissional.id === profissionalId,
      ) ?? null,
    [profissionais, profissionalId],
  );

  const horariosDisponiveis = useMemo(() => {
    if (!dataSelecionada || !servicoSelecionado) {
      return [];
    }

    return gerarHorariosDisponiveis(
      dataSelecionada,
      servicoSelecionado.duracaoMinutos,
    );
  }, [dataSelecionada, servicoSelecionado]);

  const horariosFiltrados = useMemo(() => {
    // Sem a ocupação confirmada deste profissional, nenhum horário é
    // oferecido (antes, erro ou carregamento exibiam tudo como livre).
    if (!ocupacao.pronto) {
      return [];
    }

    return horariosDisponiveis.filter((horario) => {
      if (!servicoSelecionado || !dataSelecionada) {
        return false;
      }

      const inicioHorario = new Date(
        criarInicioIsoLocal(dataSelecionada, horario),
      );

      const fimHorario = new Date(
        inicioHorario.getTime() +
        servicoSelecionado.duracaoMinutos * 60 * 1000,
      );

      return !existeConflitoComIndisponibilidade(
        inicioHorario,
        fimHorario,
        indisponibilidades,
      );
    });
  }, [
    horariosDisponiveis,
    servicoSelecionado,
    dataSelecionada,
    indisponibilidades,
    ocupacao.pronto,
  ]);

  const horariosOrdenadosPorEncaixe = useMemo(() => {
    if (
      !servicoSelecionado ||
      !dataSelecionada ||
      horariosFiltrados.length === 0
    ) {
      return [];
    }

    const duracaoMs =
      servicoSelecionado.duracaoMinutos * 60 * 1000;

    function pontuacaoEncaixe(horario: string): number {
      const inicio = new Date(
        criarInicioIsoLocal(dataSelecionada, horario),
      );

      const fim = new Date(
        inicio.getTime() + duracaoMs,
      );

      let menorDistancia = Number.POSITIVE_INFINITY;

      for (const indisponibilidade of indisponibilidades) {
        const inicioOcupado = new Date(
          indisponibilidade.inicio,
        );

        const fimOcupado = new Date(
          indisponibilidade.fim,
        );

        const distanciaDepois = Math.abs(
          inicio.getTime() - fimOcupado.getTime(),
        );

        const distanciaAntes = Math.abs(
          fim.getTime() - inicioOcupado.getTime(),
        );

        menorDistancia = Math.min(
          menorDistancia,
          distanciaDepois,
          distanciaAntes,
        );
      }

      return menorDistancia;
    }

    return [...horariosFiltrados].sort(
      (horarioA, horarioB) => {
        const pontuacaoA = pontuacaoEncaixe(horarioA);
        const pontuacaoB = pontuacaoEncaixe(horarioB);

        if (pontuacaoA !== pontuacaoB) {
          return pontuacaoA - pontuacaoB;
        }

        return horarioA.localeCompare(horarioB);
      },
    );
  }, [
    horariosFiltrados,
    indisponibilidades,
    servicoSelecionado,
    dataSelecionada,
  ]);

  const horarioEscolhido = modoPersonalizado
    ? horarioPersonalizado
    : horarioSelecionado;

  const duracaoEscolhida = modoPersonalizado
    ? converterDuracaoPersonalizada(duracaoPersonalizada)
    : servicoSelecionado?.duracaoMinutos ?? null;

  const formularioCompleto = Boolean(
    clienteSelecionadoId &&
    servicoId &&
    profissionalId &&
    dataSelecionada &&
    horarioEscolhido,
  );


  useEffect(() => {
    void buscarDados();
  }, []);

  useEffect(() => {
    if (!dataSelecionada && proximosDias[0]) {
      setDataSelecionada(proximosDias[0]);
    }
  }, [dataSelecionada, proximosDias]);

  useEffect(() => {
    if (
      horarioSelecionado &&
      ocupacao.pronto &&
      !horariosOrdenadosPorEncaixe.includes(horarioSelecionado)
    ) {
      setHorarioSelecionado("");
    }
  }, [
    horariosOrdenadosPorEncaixe,
    horarioSelecionado,
  ]);

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    setMensagem("");
    setErro("");
    setWhatsappUltimoAgendamento(null);

    if (
      !clienteSelecionadoId ||
      !servicoId ||
      !profissionalId ||
      !dataSelecionada ||
      !horarioEscolhido
    ) {
      setErro("Escolha cliente, serviço, profissional, dia e horário.");
      return;
    }

    if (clienteSelecionado && !clienteSelecionado.cpfFinal) {
      setErro("Complete o CPF do cliente antes de criar o agendamento.");
      return;
    }

    if (modoPersonalizado) {
      if (!horarioValido(horarioEscolhido)) {
        setErro("Informe um horário válido no formato HH:MM.");
        return;
      }

      if (duracaoEscolhida === null) {
        setErro("Informe uma duração válida, em minutos, maior que zero.");
        return;
      }
    }

    setSalvando(true);

    try {
      const resultado = await criarAgendamento({
        data: {
          clienteId: clienteSelecionadoId,
          servicoId,
          profissionalId,
          inicio: criarInicioIsoLocal(
            dataSelecionada,
            horarioEscolhido,
          ),
          observacaoCliente,
          ...(modoPersonalizado && duracaoEscolhida !== null
            ? {
              horarioPersonalizado: true,
              duracaoMinutos: duracaoEscolhida,
            }
            : {}),
        },
      });

      if (!resultado.sucesso) {
        setErro(resultado.mensagem);
        // O horário pode ter sido ocupado enquanto o formulário era preenchido.
        void invalidarOcupacao();
        return;
      }

      setMensagem(resultado.mensagem);

      setWhatsappUltimoAgendamento(
        criarUrlWhatsAppAgendamentoManual({
          telefone: resultado.agendamento.cliente.telefone,
          clienteNome: resultado.agendamento.cliente.nome,
          inicio: resultado.agendamento.inicio,
          servicoNome: resultado.agendamento.servico.nome,
          profissionalNome:
            resultado.agendamento.profissional.nome,
        }),
      );
      setClienteBusca("");
      setClienteSelecionadoId("");
      setServicoId("");
      setProfissionalId("");
      setHorarioSelecionado("");
      void invalidarOcupacao();
      setObservacaoCliente("");
      setHorarioPersonalizado("");
      setDuracaoPersonalizada("");
    } catch (error) {
      console.error(error);
      setErro("Não foi possível criar o agendamento.");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="min-h-screen bg-background px-4 py-4 sm:px-6 lg:px-8 lg:py-8">
      <div className="mx-auto flex max-w-6xl flex-col gap-5">
        <header className="space-y-3">
          <Badge className="border-gold/40 bg-gold-soft text-gold">
            Operação da equipe
          </Badge>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                Agendar cliente
              </h1>

              <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
                Use quando o cliente pedir um horário pelo WhatsApp,
                telefone ou presencialmente. O agendamento já entra
                confirmado.
              </p>
            </div>

            <Button
              type="button"
              variant="outline"
              onClick={() => void buscarDados()}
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
          </div>
        </header>

        {erro && (
          <div className="rounded-2xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {erro}
          </div>
        )}

        {mensagem && (
          <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-600">
            <p>{mensagem}</p>

            {whatsappUltimoAgendamento ? (
              <Button
                asChild
                className="mt-4 h-14 w-full rounded-xl bg-emerald-600 text-base font-semibold text-white shadow-md transition hover:bg-emerald-500 sm:w-auto sm:px-6"
              >
                <a
                  href={whatsappUltimoAgendamento}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MessageCircle className="mr-3 h-6 w-6" />
                  Enviar confirmação no WhatsApp
                </a>
              </Button>
            ) : (
              <p className="mt-2 text-xs text-muted-foreground">
                O cliente não possui um telefone válido para abrir o WhatsApp.
              </p>
            )}
          </div>
        )}

        <div className="grid gap-5 lg:grid-cols-[1.35fr_0.85fr]">
          <Card className="overflow-hidden rounded-3xl">
            <CardHeader className="border-b border-border/70 pb-4">
              <CardTitle className="flex items-center gap-2 text-lg">
                <CalendarPlus className="h-5 w-5 text-gold" />
                Novo agendamento
              </CardTitle>
            </CardHeader>

            <CardContent className="p-4 sm:p-6">
              {carregando ? (
                <div className="flex min-h-52 flex-col items-center justify-center gap-3 text-center">
                  <Loader2 className="h-8 w-8 animate-spin text-gold" />

                  <p className="text-sm text-muted-foreground">
                    Carregando clientes, serviços e profissionais...
                  </p>
                </div>
              ) : (
                <form
                  className="space-y-5"
                  onSubmit={(event) => void handleSubmit(event)}
                >
                  <EtapaFormulario
                    numero="1"
                    titulo="Escolha o cliente"
                    descricao="Selecione para quem o horário será marcado."
                  >
                    <ClienteAutocomplete
                      clientes={clientes}
                      clienteBusca={clienteBusca}
                      clienteSelecionadoId={clienteSelecionadoId}
                      onAlterarBusca={(valor) => {
                        setClienteBusca(valor);
                        setClienteSelecionadoId("");
                      }}
                      onSelecionarCliente={(cliente) => {
                        setClienteSelecionadoId(cliente.id);
                        setClienteBusca(
                          `${cliente.nome} — ${formatarContatoCliente(cliente)}`,
                        );
                      }}
                    />

                    {clienteSelecionado && !clienteSelecionado.cpfFinal && (
                      <div className="mt-3">
                        <CompletarCpfCliente
                          clienteId={clienteSelecionado.id}
                          clienteNome={clienteSelecionado.nome}
                          onConcluido={(cpfMascarado) => {
                            const final = cpfMascarado.replace(/\D/g, "");
                            setClientes((atuais) =>
                              atuais.map((cliente) =>
                                cliente.id === clienteSelecionado.id
                                  ? { ...cliente, cpfFinal: final }
                                  : cliente,
                              ),
                            );
                            setErro("");
                          }}
                        />
                      </div>
                    )}

                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setCadastroClienteAberto(true)}
                      className="mt-3 h-11 w-full rounded-xl sm:w-auto"
                    >
                      <UserPlus className="mr-2 h-4 w-4" />
                      Novo cliente
                    </Button>

                    <CadastroClienteDialog
                      aberto={cadastroClienteAberto}
                      onAbertoChange={setCadastroClienteAberto}
                      onCadastrado={(novo) => {
                        const cliente: Cliente = {
                          id: novo.id,
                          nome: novo.nome,
                          email: novo.email,
                          telefone: novo.telefone,
                          cpfFinal: novo.cpfMascarado?.replace(/\D/g, "") || null,
                        };
                        setClientes((atuais) =>
                          [...atuais.filter((c) => c.id !== cliente.id), cliente].sort((a, b) =>
                            a.nome.localeCompare(b.nome, "pt-BR"),
                          ),
                        );
                        setClienteSelecionadoId(cliente.id);
                        setClienteBusca(`${cliente.nome} — ${formatarContatoCliente(cliente)}`);
                        setMensagem("");
                        setErro("");
                      }}
                      onSelecionarExistente={(existente) => {
                        const cliente = clientes.find((c) => c.id === existente.id);
                        setClienteSelecionadoId(existente.id);
                        setClienteBusca(
                          cliente
                            ? `${cliente.nome} — ${formatarContatoCliente(cliente)}`
                            : existente.nome,
                        );
                      }}
                    />
                  </EtapaFormulario>

                  <EtapaFormulario
                    numero="2"
                    titulo="Escolha o serviço"
                    descricao="A duração cadastrada define quanto tempo o agendamento ocupa."
                  >
                    <div className="grid gap-2">
                      <Label htmlFor="servicoId">Serviço</Label>

                      <select
                        id="servicoId"
                        value={servicoId}
                        onChange={(event) => {
                          setServicoId(event.target.value);
                          setHorarioSelecionado("");

                          const novoServico = servicos.find(
                            (servico) =>
                              servico.id === event.target.value,
                          );

                          setDuracaoPersonalizada(
                            novoServico
                              ? String(novoServico.duracaoMinutos)
                              : "",
                          );
                        }}
                        className="h-12 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-gold"
                        required
                      >
                        <option value="">Selecione um serviço</option>

                        {servicos.map((servico) => (
                          <option
                            key={servico.id}
                            value={servico.id}
                          >
                            {servico.nome} —{" "}
                            {formatarDinheiro(
                              servico.precoCentavos,
                            )}{" "}
                            — {servico.duracaoMinutos} min
                          </option>
                        ))}
                      </select>
                    </div>
                  </EtapaFormulario>

                  <EtapaFormulario
                    numero="3"
                    titulo="Escolha o profissional"
                    descricao="A grade abaixo passa a usar somente a agenda do profissional escolhido."
                  >
                    <GradeProfissionais colunasMaximas={3}>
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
                  </EtapaFormulario>

                  <EtapaFormulario
                    numero="4"
                    titulo="Data e horário"
                    descricao="Escolha um dia e um horário em que o serviço caiba inteiro."
                  >
                    <div className="space-y-5">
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
                            descricao:
                              "Encaixe, almoço ou fora do expediente",
                          },
                        ].map((opcao) => {
                          const ativo =
                            opcao.personalizado === modoPersonalizado;

                          return (
                            <button
                              key={opcao.titulo}
                              type="button"
                              aria-pressed={ativo}
                              onClick={() =>
                                setModoPersonalizado(opcao.personalizado)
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

                      {modoPersonalizado ? (
                        <div className="space-y-3">
                          <div className="grid gap-3 sm:grid-cols-3">
                            <div className="grid gap-2">
                              <Label htmlFor="dataPersonalizada">Dia</Label>

                              <input
                                id="dataPersonalizada"
                                type="date"
                                value={dataSelecionada}
                                onChange={(event) =>
                                  setDataSelecionada(event.target.value)
                                }
                                className="h-12 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-gold"
                              />
                            </div>

                            <div className="grid gap-2">
                              <Label htmlFor="horarioPersonalizado">
                                Início
                              </Label>

                              <input
                                id="horarioPersonalizado"
                                type="time"
                                step={60}
                                value={horarioPersonalizado}
                                onChange={(event) =>
                                  setHorarioPersonalizado(
                                    event.target.value,
                                  )
                                }
                                className="h-12 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-gold"
                              />
                            </div>

                            <div className="grid gap-2">
                              <Label htmlFor="duracaoPersonalizada">
                                Duração (min)
                              </Label>

                              <input
                                id="duracaoPersonalizada"
                                type="number"
                                inputMode="numeric"
                                min={1}
                                step={1}
                                value={duracaoPersonalizada}
                                onChange={(event) =>
                                  setDuracaoPersonalizada(
                                    event.target.value,
                                  )
                                }
                                placeholder={
                                  servicoSelecionado
                                    ? String(
                                      servicoSelecionado.duracaoMinutos,
                                    )
                                    : "Ex.: 30"
                                }
                                className="h-12 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none transition focus:border-gold"
                              />
                            </div>
                          </div>

                          <p className="text-xs leading-5 text-muted-foreground">
                            Intervalos, bloqueios e expediente não
                            limitam este horário. O sistema só impede
                            conflito com outro atendimento do
                            profissional ou do cliente. A duração vale
                            apenas para este agendamento.
                          </p>
                        </div>
                      ) : (
                      <>
                      <div>
                        <Label>Dia</Label>

                        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                          {proximosDias.map((dia) => {
                            const ativo = dia === dataSelecionada;
                            const regra =
                              funcionamentoPorDia[
                              criarDataLocal(dia).getDay()
                              ];

                            return (
                              <button
                                key={dia}
                                type="button"
                                onClick={() => {
                                  setDataSelecionada(dia);
                                  setHorarioSelecionado("");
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
                        <Label>Horário</Label>

                        {!profissionalId ? (
                          <div className="mt-3 rounded-xl border border-border bg-background/40 p-4 text-sm text-muted-foreground">
                            Escolha o profissional para ver os horários da agenda dele.
                          </div>
                        ) : ocupacao.carregando ? (
                          <div
                            role="status"
                            className="mt-3 rounded-xl border border-border bg-background/40 p-4 text-sm text-muted-foreground"
                          >
                            Carregando a agenda deste profissional...
                          </div>
                        ) : ocupacao.erro ? (
                          <div
                            role="alert"
                            className="mt-3 flex flex-col gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between"
                          >
                            <span>Não foi possível carregar a agenda deste profissional.</span>
                            <button
                              type="button"
                              onClick={() => void ocupacao.recarregar()}
                              className="inline-flex h-9 shrink-0 items-center justify-center rounded-full border border-destructive/40 px-4 text-xs"
                            >
                              Tentar novamente
                            </button>
                          </div>
                        ) : horariosFiltrados.length === 0 ? (
                          <div className="mt-3 rounded-xl border border-border bg-background/40 p-4 text-sm text-muted-foreground">
                            Nenhum horário disponível para este dia,
                            profissional e serviço.
                          </div>
                        ) : (
                          <div className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-5">
                            {horariosOrdenadosPorEncaixe.map((horario) => {
                              const ativo =
                                horario === horarioSelecionado;

                              return (
                                <button
                                  key={horario}
                                  type="button"
                                  onClick={() =>
                                    setHorarioSelecionado(horario)
                                  }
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
                  </EtapaFormulario>

                  <EtapaFormulario
                    numero="5"
                    titulo="Observação"
                    descricao="Campo opcional para registrar origem ou detalhe do pedido."
                  >
                    <div className="grid gap-2">
                      <Label htmlFor="observacaoCliente">
                        Observação opcional
                      </Label>

                      <textarea
                        id="observacaoCliente"
                        value={observacaoCliente}
                        onChange={(event) =>
                          setObservacaoCliente(
                            event.target.value,
                          )
                        }
                        placeholder="Ex: agendamento feito pelo WhatsApp."
                        className="min-h-24 w-full rounded-xl border border-input bg-background px-3 py-3 text-sm outline-none transition placeholder:text-muted-foreground focus:border-gold"
                      />
                    </div>
                  </EtapaFormulario>

                  <div className="sticky bottom-3 z-20 rounded-2xl border border-border bg-background/95 p-3 shadow-xl backdrop-blur lg:static lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none">
                    <Button
                      type="submit"
                      disabled={salvando || !formularioCompleto}
                      className="h-12 w-full rounded-xl text-sm font-semibold"
                    >
                      {salvando ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          Criando agendamento...
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="mr-2 h-4 w-4" />
                          Criar agendamento confirmado
                        </>
                      )}
                    </Button>

                    {!formularioCompleto && (
                      <p className="mt-2 text-center text-xs text-muted-foreground">
                        Preencha cliente, serviço, profissional, dia e
                        horário para liberar o botão.
                      </p>
                    )}
                  </div>
                </form>
              )}
            </CardContent>
          </Card>

          <div className="space-y-5">
            <Card className="rounded-3xl">
              <CardHeader className="pb-3">
                <CardTitle className="text-lg">Resumo</CardTitle>
              </CardHeader>

              <CardContent className="space-y-4 text-sm">
                <ResumoLinha
                  icon={UserRound}
                  titulo="Cliente"
                  texto={
                    clienteSelecionado
                      ? `${clienteSelecionado.nome} — ${clienteSelecionado.email ?? clienteSelecionado.telefone ?? "sem contato"}`
                      : "Nenhum cliente selecionado."
                  }
                />

                <ResumoLinha
                  icon={Scissors}
                  titulo="Serviço"
                  texto={
                    servicoSelecionado
                      ? `${servicoSelecionado.nome} — ${formatarDinheiro(
                        servicoSelecionado.precoCentavos,
                      )}`
                      : "Nenhum serviço selecionado."
                  }
                />

                <ResumoLinha
                  icon={UserRound}
                  titulo="Profissional"
                  texto={
                    profissionalSelecionado
                      ? profissionalSelecionado.nome
                      : "Nenhum profissional selecionado."
                  }
                />

                <ResumoLinha
                  icon={Clock}
                  titulo="Duração"
                  texto={
                    servicoSelecionado && duracaoEscolhida !== null
                      ? `${duracaoEscolhida} minutos`
                      : "Selecione um serviço para ver a duração."
                  }
                />

                <ResumoLinha
                  icon={Clock}
                  titulo="Horário"
                  texto={
                    dataSelecionada && horarioValido(horarioEscolhido)
                      ? `${obterNomeDia(dataSelecionada)} às ${horarioEscolhido}${duracaoEscolhida !== null
                        ? ` até ${formatarMinutosComoHora(
                          (converterHoraParaMinutos(horarioEscolhido) +
                            duracaoEscolhida) %
                          (24 * 60),
                        )}`
                        : ""
                      }`
                      : "Nenhum horário selecionado."
                  }
                />
              </CardContent>
            </Card>

            <Card className="rounded-3xl">
              <CardHeader className="pb-3">
                <CardTitle className="text-lg">
                  Regra desta tela
                </CardTitle>
              </CardHeader>

              <CardContent className="space-y-3 text-sm leading-6 text-muted-foreground">
                <p>
                  O agendamento criado pela equipe entra direto como
                  confirmado.
                </p>

                <p>
                  Os horários de início aparecem de 10 em 10 minutos,
                  mas o tempo ocupado respeita a duração real do
                  serviço escolhido.
                </p>

                <p>
                  O sistema bloqueia horário passado, conflito de
                  profissional, conflito do cliente e bloqueios de
                  agenda.
                </p>

                <p>
                  Depois do atendimento, a equipe conclui normalmente
                  na tela de solicitações.
                </p>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}

function EtapaFormulario({
  numero,
  titulo,
  descricao,
  children,
}: {
  numero: string;
  titulo: string;
  descricao: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-border bg-surface/40 p-4">
      <div className="mb-4 flex gap-3">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gold-soft text-sm font-semibold text-gold">
          {numero}
        </span>

        <div>
          <h2 className="text-sm font-semibold">{titulo}</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {descricao}
          </p>
        </div>
      </div>

      {children}
    </section>
  );
}

function ResumoLinha({
  icon: Icon,
  titulo,
  texto,
}: {
  icon: typeof UserRound;
  titulo: string;
  texto: string;
}) {
  return (
    <div className="flex items-start gap-3">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-gold" />

      <div className="min-w-0">
        <p className="font-medium">{titulo}</p>
        <p className="break-words text-muted-foreground">{texto}</p>
      </div>
    </div>
  );
}


function formatarDinheiro(valorCentavos: number) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(valorCentavos / 100);
}
