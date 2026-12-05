import { createHash, createHmac } from "node:crypto";

import type { Prisma, PrismaClient } from "../generated/prisma/client";
import {
  calcularHorariosDisponiveis,
  dataInputNoFusoBarbearia,
  dataInputValida,
  instanteNoFusoBarbearia,
  validarInicioNaGrade,
} from "./agenda-regras";
import { validarCpf } from "./cpf";
import { camposCpfParaArmazenar, hashCpf } from "./dados-pessoais.server";
import { validarNomeCompleto } from "./nome-pessoa";
import { normalizarTelefone, validarTelefone } from "./telefone";

/*
 * Agendamento online sem conta (visitante) e consultas públicas de agenda.
 *
 * Regras de segurança (identificação comercial NÃO é autenticação):
 * - nome, CPF e telefone apenas identificam o cliente para a reserva; nenhuma
 *   sessão é criada e nenhum dado do cadastro existente é devolvido;
 * - a resposta é idêntica para cliente novo, recorrente ou com divergência,
 *   evitando revelar se um CPF já existe;
 * - cadastros existentes nunca são sobrescritos: divergências marcam o
 *   agendamento como "identificação pendente" para conferência da equipe;
 * - assinatura e cupons não são aplicados (exigem conta autenticada);
 * - preço e duração vêm sempre do serviço no banco;
 * - só profissionais ativos E habilitados para agendamento público.
 *
 * As funções recebem o cliente Prisma por parâmetro para permitir testes de
 * integração contra um PostgreSQL real.
 */

export type BancoAgendamento = PrismaClient;
type Transacao = Prisma.TransactionClient;

/** Quantos dias à frente o agendamento online permite consultar/reservar. */
export const JANELA_AGENDAMENTO_PUBLICO_DIAS = 60;

const STATUS_QUE_OCUPAM_AGENDA = ["SOLICITADO", "CONFIRMADO"] as const;

export type MotivoPendenciaIdentificacao =
  | "TELEFONE_DIVERGENTE"
  | "POSSIVEL_DUPLICIDADE";

export const DESCRICAO_PENDENCIA_IDENTIFICACAO: Record<
  MotivoPendenciaIdentificacao,
  string
> = {
  TELEFONE_DIVERGENTE:
    "CPF já cadastrado com outro telefone. Confirme a identidade no atendimento antes de atualizar qualquer dado.",
  POSSIVEL_DUPLICIDADE:
    "Telefone igual ao de um cliente antigo sem CPF. Pode ser a mesma pessoa (cadastro duplicado) ou um familiar.",
};

// ---------------------------------------------------------------------------
// Catálogo público
// ---------------------------------------------------------------------------

export async function listarProfissionaisPublicos(db: BancoAgendamento) {
  return db.profissional.findMany({
    where: { ativo: true, agendamentoPublico: true },
    orderBy: { nome: "asc" },
    // Somente o necessário para o card. Sem telefone, usuário ou papel.
    select: { id: true, nome: true, descricao: true, fotoUrl: true },
  });
}

export async function listarServicosPublicos(db: BancoAgendamento) {
  return db.servico.findMany({
    where: { ativo: true },
    orderBy: { nome: "asc" },
    select: {
      id: true,
      nome: true,
      descricao: true,
      duracaoMinutos: true,
      precoCentavos: true,
    },
  });
}

async function buscarProfissionalPublico(
  db: BancoAgendamento | Transacao,
  profissionalId: string,
) {
  return db.profissional.findFirst({
    where: { id: profissionalId, ativo: true, agendamentoPublico: true },
    select: { id: true, nome: true },
  });
}

function dataDentroDaJanelaPublica(dataInput: string, agora: Date): boolean {
  if (!dataInputValida(dataInput)) {
    return false;
  }

  const hoje = dataInputNoFusoBarbearia(agora);
  const limite = new Date(
    agora.getTime() + JANELA_AGENDAMENTO_PUBLICO_DIAS * 24 * 60 * 60 * 1000,
  );

  return dataInput >= hoje && dataInput <= dataInputNoFusoBarbearia(limite);
}

// ---------------------------------------------------------------------------
// Ocupação pública de UM profissional em UM dia
// ---------------------------------------------------------------------------

export type IntervaloPublico = { inicio: Date; fim: Date };

/**
 * Intervalos ocupados de um único profissional no dia: agendamentos ativos
 * dele, bloqueios dele e bloqueios gerais (profissionalId nulo = fechamento
 * da barbearia). Não devolve ids, clientes, status nem motivos.
 */
export async function listarOcupacaoPublica(
  db: BancoAgendamento,
  {
    profissionalId,
    dataInput,
    agora = new Date(),
  }: { profissionalId: string; dataInput: string; agora?: Date },
): Promise<
  | { sucesso: true; intervalos: IntervaloPublico[] }
  | { sucesso: false; mensagem: string }
> {
  if (!dataDentroDaJanelaPublica(dataInput, agora)) {
    return { sucesso: false, mensagem: "Escolha uma data disponível." };
  }

  const profissional = await buscarProfissionalPublico(db, profissionalId);

  if (!profissional) {
    return {
      sucesso: false,
      mensagem: "Profissional indisponível para agendamento online.",
    };
  }

  const inicioDia = instanteNoFusoBarbearia(dataInput, "00:00");
  const fimDia = new Date(inicioDia.getTime() + 24 * 60 * 60 * 1000);

  const [agendamentos, bloqueios] = await Promise.all([
    db.agendamento.findMany({
      where: {
        profissionalId: profissional.id,
        status: { in: [...STATUS_QUE_OCUPAM_AGENDA] },
        inicio: { lt: fimDia },
        fim: { gt: inicioDia },
      },
      select: { inicio: true, fim: true },
    }),
    db.bloqueioAgenda.findMany({
      where: {
        ativo: true,
        inicio: { lt: fimDia },
        fim: { gt: inicioDia },
        OR: [{ profissionalId: null }, { profissionalId: profissional.id }],
      },
      select: { inicio: true, fim: true },
    }),
  ]);

  const intervalos = [...agendamentos, ...bloqueios]
    .map((item) => ({ inicio: item.inicio, fim: item.fim }))
    .sort((a, b) => a.inicio.getTime() - b.inicio.getTime());

  return { sucesso: true, intervalos };
}

// ---------------------------------------------------------------------------
// Tokens (link de gestão)
// ---------------------------------------------------------------------------

let avisoSegredoDevEmitido = false;

function segredoTokens(): string {
  const configurado = process.env.SECURITY_HASH_SECRET?.trim();

  if (configurado) {
    return configurado;
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("SECURITY_HASH_SECRET é obrigatório em produção.");
  }

  if (!avisoSegredoDevEmitido) {
    avisoSegredoDevEmitido = true;
    console.warn(
      "[AgendamentoPublico] SECURITY_HASH_SECRET ausente. Usando chave exclusiva de desenvolvimento.",
    );
  }

  return "studio-rd-development-only-security-key";
}

/**
 * Token do link de gestão derivado da chave de idempotência (aleatória,
 * gerada no navegador) com segredo do servidor. Assim, um reenvio da mesma
 * solicitação recebe o mesmo link, sem guardar o token em texto puro.
 */
export function gerarTokenGestao(chaveIdempotencia: string): string {
  return createHmac("sha256", segredoTokens())
    .update(`gestao-agendamento|${chaveIdempotencia}`)
    .digest("base64url");
}

export function hashTokenGestao(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

// ---------------------------------------------------------------------------
// Registro comercial do visitante
// ---------------------------------------------------------------------------

type ResultadoRegistroComercial =
  | {
      sucesso: true;
      clienteId: string;
      novo: boolean;
      pendencia: MotivoPendenciaIdentificacao | null;
    }
  | { sucesso: false };

/**
 * Reaproveita ou cria o registro comercial (Usuario CLIENTE) a partir do CPF.
 *
 * - CPF conhecido + mesmo telefone: reutiliza (cliente recorrente).
 * - CPF conhecido + telefone diferente: reutiliza SEM alterar o cadastro e
 *   marca pendência (a equipe confere no atendimento).
 * - CPF novo: cria registro sem e-mail e sem senha (não há login possível).
 *   Se existir cliente antigo sem CPF com o mesmo telefone, marca possível
 *   duplicidade para regularização administrativa (sem vincular nada:
 *   telefones podem ser compartilhados por familiares).
 * - CPF de conta da equipe ou de cliente desativado: recusa com mensagem
 *   genérica.
 */
async function obterRegistroComercial(
  tx: Transacao,
  dados: { nome: string; cpf: string; telefone: string },
): Promise<ResultadoRegistroComercial> {
  const cpfHash = hashCpf(dados.cpf);

  // Serializa reservas simultâneas da mesma pessoa (criação única do
  // registro e verificação de horário do cliente).
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`cpf:${cpfHash}`}))`;

  const existente = await tx.usuario.findUnique({
    where: { cpfHash },
    select: { id: true, papel: true, ativo: true, telefone: true },
  });

  if (existente) {
    if (existente.papel !== "CLIENTE" || !existente.ativo) {
      return { sucesso: false };
    }

    const telefoneConfere =
      normalizarTelefone(existente.telefone ?? "") === dados.telefone;

    return {
      sucesso: true,
      clienteId: existente.id,
      novo: false,
      pendencia: telefoneConfere ? null : "TELEFONE_DIVERGENTE",
    };
  }

  const clientesAntigosMesmoTelefone = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id"
    FROM "Usuario"
    WHERE "papel" = 'CLIENTE'
      AND "cpfHash" IS NULL
      AND regexp_replace(COALESCE("telefone", ''), '[^0-9]', '', 'g') = ${dados.telefone}
    LIMIT 1
  `;

  const criado = await tx.usuario.create({
    data: {
      nome: dados.nome,
      email: null,
      senhaHash: null,
      telefone: dados.telefone,
      papel: "CLIENTE",
      canalCadastro: "AGENDAMENTO_ONLINE",
      ...camposCpfParaArmazenar(dados.cpf),
    },
    select: { id: true },
  });

  return {
    sucesso: true,
    clienteId: criado.id,
    novo: true,
    pendencia:
      clientesAntigosMesmoTelefone.length > 0 ? "POSSIVEL_DUPLICIDADE" : null,
  };
}

// ---------------------------------------------------------------------------
// Criação do agendamento sem conta
// ---------------------------------------------------------------------------

export type EntradaAgendamentoVisitante = {
  servicoId: string;
  profissionalId: string;
  data: string;
  horario: string;
  nome: string;
  cpf: string;
  telefone: string;
  chaveIdempotencia: string;
};

export type ConfirmacaoAgendamentoVisitante = {
  servicoNome: string;
  profissionalNome: string;
  inicio: Date;
  fim: Date;
  duracaoMinutos: number;
  valorCentavos: number;
  status: string;
  nomeInformado: string;
  tokenGestao: string;
};

export type ResultadoAgendamentoVisitante =
  | {
      sucesso: true;
      repetido: boolean;
      confirmacao: ConfirmacaoAgendamentoVisitante;
      // Somente para uso interno do servidor (notificação/log); nunca enviar
      // ao navegador.
      interno: {
        agendamentoId: string;
        clienteNovo: boolean;
        pendencia: MotivoPendenciaIdentificacao | null;
      };
    }
  | {
      sucesso: false;
      codigo:
        | "DADOS_INVALIDOS"
        | "HORARIO_INVALIDO"
        | "HORARIO_OCUPADO"
        | "INDISPONIVEL"
        | "IDENTIFICACAO_INDISPONIVEL"
        | "CLIENTE_OCUPADO";
      campo?: "nome" | "cpf" | "telefone";
      mensagem: string;
    };

class ReservaRecusada extends Error {
  constructor(
    readonly resultado: Extract<ResultadoAgendamentoVisitante, { sucesso: false }>,
  ) {
    super(resultado.codigo);
  }
}

function recusar(
  codigo: Extract<ResultadoAgendamentoVisitante, { sucesso: false }>["codigo"],
  mensagem: string,
  campo?: "nome" | "cpf" | "telefone",
): never {
  throw new ReservaRecusada({ sucesso: false, codigo, mensagem, campo });
}

function ehViolacaoUnica(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === "object" &&
      "code" in error &&
      (error as { code?: string }).code === "P2002",
  );
}

async function buscarPorChaveIdempotencia(
  db: BancoAgendamento | Transacao,
  chaveIdempotencia: string,
  nomeInformado: string,
): Promise<ResultadoAgendamentoVisitante | null> {
  const existente = await db.agendamento.findUnique({
    where: { chaveIdempotencia },
    select: {
      id: true,
      inicio: true,
      fim: true,
      status: true,
      origem: true,
      valorFinalCentavos: true,
      servico: { select: { nome: true, precoCentavos: true } },
      profissional: { select: { nome: true } },
    },
  });

  if (!existente || existente.origem !== "VISITANTE") {
    return null;
  }

  return {
    sucesso: true,
    repetido: true,
    confirmacao: {
      servicoNome: existente.servico.nome,
      profissionalNome: existente.profissional.nome,
      inicio: existente.inicio,
      fim: existente.fim,
      duracaoMinutos: Math.round(
        (existente.fim.getTime() - existente.inicio.getTime()) / 60000,
      ),
      valorCentavos:
        existente.valorFinalCentavos ?? existente.servico.precoCentavos,
      status: existente.status,
      nomeInformado,
      tokenGestao: gerarTokenGestao(chaveIdempotencia),
    },
    interno: {
      agendamentoId: existente.id,
      clienteNovo: false,
      pendencia: null,
    },
  };
}

export async function criarAgendamentoVisitante(
  db: BancoAgendamento,
  entrada: EntradaAgendamentoVisitante,
  { agora = new Date() }: { agora?: Date } = {},
): Promise<ResultadoAgendamentoVisitante> {
  const nome = validarNomeCompleto(entrada.nome);

  if (!nome.valido) {
    return { sucesso: false, codigo: "DADOS_INVALIDOS", campo: "nome", mensagem: nome.mensagem };
  }

  const cpf = validarCpf(entrada.cpf);

  if (!cpf.valido) {
    return { sucesso: false, codigo: "DADOS_INVALIDOS", campo: "cpf", mensagem: cpf.mensagem };
  }

  const telefone = validarTelefone(entrada.telefone);

  if (!telefone.valido) {
    return {
      sucesso: false,
      codigo: "DADOS_INVALIDOS",
      campo: "telefone",
      mensagem: telefone.mensagem,
    };
  }

  const chave = entrada.chaveIdempotencia.trim();

  if (!/^[A-Za-z0-9-]{16,100}$/.test(chave)) {
    return {
      sucesso: false,
      codigo: "DADOS_INVALIDOS",
      mensagem: "Atualize a página e tente novamente.",
    };
  }

  // Reenvio da mesma solicitação (duplo clique, rede instável): devolve a
  // mesma reserva em vez de criar outra.
  const repetido = await buscarPorChaveIdempotencia(db, chave, nome.nome);

  if (repetido) {
    return repetido;
  }

  if (
    !dataDentroDaJanelaPublica(entrada.data, agora) ||
    !/^\d{2}:\d{2}$/.test(entrada.horario)
  ) {
    return {
      sucesso: false,
      codigo: "HORARIO_INVALIDO",
      mensagem: "Escolha uma data e um horário disponíveis.",
    };
  }

  const inicio = instanteNoFusoBarbearia(entrada.data, entrada.horario);

  if (inicio.getTime() <= agora.getTime()) {
    return {
      sucesso: false,
      codigo: "HORARIO_INVALIDO",
      mensagem: "Esse horário já passou. Escolha outro.",
    };
  }

  const tokenGestao = gerarTokenGestao(chave);

  try {
    const resultado = await db.$transaction(
      async (tx) => {
        const [servico, profissional] = await Promise.all([
          tx.servico.findFirst({
            where: { id: entrada.servicoId, ativo: true },
            select: { id: true, nome: true, duracaoMinutos: true, precoCentavos: true },
          }),
          buscarProfissionalPublico(tx, entrada.profissionalId),
        ]);

        if (!servico) {
          recusar("INDISPONIVEL", "Esse serviço não está disponível. Escolha outro.");
        }

        if (!profissional) {
          recusar(
            "INDISPONIVEL",
            "Esse profissional não está disponível para agendamento online. Escolha outro.",
          );
        }

        const fim = new Date(inicio.getTime() + servico.duracaoMinutos * 60 * 1000);
        const grade = validarInicioNaGrade(inicio, servico.duracaoMinutos);

        if (!grade.valido) {
          recusar("HORARIO_INVALIDO", grade.mensagem);
        }

        // Mesmo lock por profissional usado pelos fluxos de cliente e equipe:
        // serializa reservas DESTE profissional; outros profissionais seguem
        // em paralelo.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${profissional.id}))`;

        const repetidoNoLock = await buscarPorChaveIdempotencia(tx, chave, nome.nome);

        if (repetidoNoLock) {
          return repetidoNoLock;
        }

        const [conflito, bloqueio] = await Promise.all([
          tx.agendamento.findFirst({
            where: {
              profissionalId: profissional.id,
              status: { in: [...STATUS_QUE_OCUPAM_AGENDA] },
              inicio: { lt: fim },
              fim: { gt: inicio },
            },
            select: { id: true },
          }),
          tx.bloqueioAgenda.findFirst({
            where: {
              ativo: true,
              inicio: { lt: fim },
              fim: { gt: inicio },
              OR: [{ profissionalId: null }, { profissionalId: profissional.id }],
            },
            select: { id: true },
          }),
        ]);

        if (conflito || bloqueio) {
          recusar(
            "HORARIO_OCUPADO",
            "Esse horário acabou de ser reservado. Escolha outro horário.",
          );
        }

        const registro = await obterRegistroComercial(tx, {
          nome: nome.nome,
          cpf: cpf.cpf,
          telefone: telefone.telefone,
        });

        if (!registro.sucesso) {
          recusar(
            "IDENTIFICACAO_INDISPONIVEL",
            "Não foi possível concluir o agendamento online com esses dados. Entre na sua conta ou fale com a barbearia.",
          );
        }

        // Uma pessoa não pode estar em dois atendimentos ao mesmo tempo
        // (regra já existente para clientes com conta).
        const clienteOcupado = await tx.agendamento.findFirst({
          where: {
            clienteId: registro.clienteId,
            status: { in: [...STATUS_QUE_OCUPAM_AGENDA] },
            inicio: { lt: fim },
            fim: { gt: inicio },
          },
          select: { id: true },
        });

        if (clienteOcupado) {
          recusar(
            "CLIENTE_OCUPADO",
            "Já existe um agendamento para esses dados nesse horário. Escolha outro horário ou fale com a barbearia.",
          );
        }

        const criado = await tx.agendamento.create({
          data: {
            clienteId: registro.clienteId,
            profissionalId: profissional.id,
            servicoId: servico.id,
            inicio,
            fim,
            status: "SOLICITADO",
            origem: "VISITANTE",
            pretendeUsarAssinatura: false,
            precoOriginalCentavos: servico.precoCentavos,
            descontoCupomCentavos: 0,
            valorFinalCentavos: servico.precoCentavos,
            identificacaoPendente: registro.pendencia !== null,
            motivoPendenciaIdentificacao: registro.pendencia,
            contatoNomeInformado: registro.pendencia ? nome.nome : null,
            contatoTelefoneInformado: registro.pendencia ? telefone.telefone : null,
            chaveIdempotencia: chave,
            tokenGestaoHash: hashTokenGestao(tokenGestao),
            tokenGestaoExpiraEm: inicio,
          },
          select: { id: true, status: true },
        });

        return {
          sucesso: true as const,
          repetido: false,
          confirmacao: {
            servicoNome: servico.nome,
            profissionalNome: profissional.nome,
            inicio,
            fim,
            duracaoMinutos: servico.duracaoMinutos,
            valorCentavos: servico.precoCentavos,
            status: criado.status,
            nomeInformado: nome.nome,
            tokenGestao,
          },
          interno: {
            agendamentoId: criado.id,
            clienteNovo: registro.novo,
            pendencia: registro.pendencia,
          },
        };
      },
      { maxWait: 5000, timeout: 15000 },
    );

    return resultado;
  } catch (error) {
    if (error instanceof ReservaRecusada) {
      return error.resultado;
    }

    // Corrida rara: mesma chave enviada para profissionais diferentes ou
    // mesmo CPF novo criado em paralelo. Uma nova leitura resolve.
    if (ehViolacaoUnica(error)) {
      const existente = await buscarPorChaveIdempotencia(db, chave, nome.nome);

      if (existente) {
        return existente;
      }

      return {
        sucesso: false,
        codigo: "HORARIO_OCUPADO",
        mensagem: "Não foi possível concluir agora. Tente novamente.",
      };
    }

    throw error;
  }
}

// ---------------------------------------------------------------------------
// Link de gestão do agendamento sem conta
// ---------------------------------------------------------------------------

function tokenComFormatoValido(token: string): boolean {
  return /^[A-Za-z0-9_-]{40,60}$/.test(token);
}

export type AgendamentoGestao = {
  servicoNome: string;
  profissionalNome: string;
  inicio: Date;
  fim: Date;
  status: string;
  valorCentavos: number;
  podeCancelar: boolean;
};

export async function obterAgendamentoPorTokenGestao(
  db: BancoAgendamento,
  token: string,
  agora: Date = new Date(),
): Promise<AgendamentoGestao | null> {
  if (!tokenComFormatoValido(token)) {
    return null;
  }

  const agendamento = await db.agendamento.findUnique({
    where: { tokenGestaoHash: hashTokenGestao(token) },
    select: {
      inicio: true,
      fim: true,
      status: true,
      tokenGestaoExpiraEm: true,
      valorFinalCentavos: true,
      servico: { select: { nome: true, precoCentavos: true } },
      profissional: { select: { nome: true } },
    },
  });

  if (
    !agendamento ||
    !agendamento.tokenGestaoExpiraEm ||
    agendamento.tokenGestaoExpiraEm.getTime() <= agora.getTime()
  ) {
    return null;
  }

  return {
    servicoNome: agendamento.servico.nome,
    profissionalNome: agendamento.profissional.nome,
    inicio: agendamento.inicio,
    fim: agendamento.fim,
    status: agendamento.status,
    valorCentavos:
      agendamento.valorFinalCentavos ?? agendamento.servico.precoCentavos,
    podeCancelar:
      (agendamento.status === "SOLICITADO" ||
        agendamento.status === "CONFIRMADO") &&
      agendamento.inicio.getTime() > agora.getTime(),
  };
}

export async function cancelarAgendamentoPorTokenGestao(
  db: BancoAgendamento,
  token: string,
  agora: Date = new Date(),
): Promise<
  | {
      sucesso: true;
      agendamento: {
        id: string;
        inicio: Date;
        clienteNome: string;
        servicoNome: string;
      };
    }
  | { sucesso: false; mensagem: string }
> {
  if (!tokenComFormatoValido(token)) {
    return { sucesso: false, mensagem: "Link inválido ou expirado." };
  }

  return db.$transaction(async (tx) => {
    const agendamento = await tx.agendamento.findUnique({
      where: { tokenGestaoHash: hashTokenGestao(token) },
      select: {
        id: true,
        inicio: true,
        status: true,
        tokenGestaoExpiraEm: true,
        contatoNomeInformado: true,
        cliente: { select: { nome: true } },
        servico: { select: { nome: true } },
      },
    });

    if (
      !agendamento ||
      !agendamento.tokenGestaoExpiraEm ||
      agendamento.tokenGestaoExpiraEm.getTime() <= agora.getTime()
    ) {
      return { sucesso: false as const, mensagem: "Link inválido ou expirado." };
    }

    if (
      agendamento.status !== "SOLICITADO" &&
      agendamento.status !== "CONFIRMADO"
    ) {
      return {
        sucesso: false as const,
        mensagem: "Este agendamento não pode mais ser cancelado.",
      };
    }

    if (agendamento.inicio.getTime() <= agora.getTime()) {
      return {
        sucesso: false as const,
        mensagem: "Não é possível cancelar um agendamento que já passou.",
      };
    }

    // Condicional ao status: dois cliques simultâneos cancelam uma única vez.
    const atualizado = await tx.agendamento.updateMany({
      where: { id: agendamento.id, status: { in: ["SOLICITADO", "CONFIRMADO"] } },
      data: {
        status: "CANCELADO_CLIENTE",
        canceladoEm: agora,
        motivoCancelamento: "Cancelado pelo cliente pelo link do agendamento.",
      },
    });

    if (atualizado.count === 0) {
      return {
        sucesso: false as const,
        mensagem: "Este agendamento não pode mais ser cancelado.",
      };
    }

    await tx.usoCupom.deleteMany({ where: { agendamentoId: agendamento.id } });

    return {
      sucesso: true as const,
      agendamento: {
        id: agendamento.id,
        inicio: agendamento.inicio,
        clienteNome: agendamento.contatoNomeInformado ?? agendamento.cliente.nome,
        servicoNome: agendamento.servico.nome,
      },
    };
  });
}

/** Utilitário para a interface: horários livres a partir da ocupação pública. */
export function horariosLivres(
  dataInput: string,
  duracaoMinutos: number,
  intervalos: IntervaloPublico[],
  agora: Date = new Date(),
): string[] {
  return calcularHorariosDisponiveis({
    dataInput,
    duracaoMinutos,
    indisponibilidades: intervalos,
    agora,
  });
}
