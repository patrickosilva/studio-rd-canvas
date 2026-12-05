import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import type { PapelUsuario } from "../../generated/prisma/client";
import { gerarHashSenha, verificarSenha } from "../auth.server";
import { prisma } from "../prisma.server";
import {
  registrarEventoSeguranca,
  verificarRateLimit,
} from "../security.server";
import { TERMOS_USO_VERSAO } from "../legal.constants";
import { validarCpf } from "../cpf";
import { camposCpfParaArmazenar, hashCpf } from "../dados-pessoais.server";
import {
  criarSessao,
  encerrarSessaoAtual,
  obterUsuarioAtual as obterUsuarioAtualDaSessao,
} from "../session.server";

export const obterUsuarioAtualFn = createServerFn({
  method: "GET",
}).handler(async () => {
  const usuario = await obterUsuarioAtualDaSessao();

  if (!usuario) {
    return null;
  }

  return {
    id: usuario.id,
    nome: usuario.nome,
    email: usuario.email,
    telefone: usuario.telefone,
    papel: usuario.papel,
  };
});

export const sair = createServerFn({
  method: "POST",
}).handler(async () => {
  await encerrarSessaoAtual();

  return {
    sucesso: true,
  };
});

const cadastroSchema = z.object({
  nome: z
    .string()
    .trim()
    .min(3, "O nome precisa ter pelo menos 3 caracteres.")
    .max(100, "O nome é muito grande."),

  email: z
    .string()
    .trim()
    .email("Informe um e-mail válido."),

  telefone: z
    .string()
    .trim()
    .max(20, "Telefone inválido.")
    .optional()
    .or(z.literal("")),

  senha: z
    .string()
    .min(8, "A senha precisa ter pelo menos 8 caracteres.")
    .max(72, "A senha é muito grande."),

  // Validação matemática feita abaixo (não confiar no frontend).
  cpf: z.string().trim().max(20),

  origemAquisicaoId: z.string().trim().max(60).optional().or(z.literal("")),

  aceitarTermos: z.boolean().refine((valor) => valor, {
    message: "Você precisa aceitar os Termos de Uso.",
  }),
});

const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .email("Informe um e-mail válido."),

  senha: z
    .string()
    .min(1, "Informe sua senha.")
    .max(72, "A senha é muito grande."),

  manterConectado: z.boolean().default(false),

  redirect: z
    .string()
    .trim()
    .max(300)
    .optional(),
});

function obterRotaInicial(papel: PapelUsuario): string {
  switch (papel) {
    case "CLIENTE":
      return "/cliente";

    case "FUNCIONARIO":
      return "/funcionario";

    case "DONO":
      return "/admin";
  }
}

function redirectPermitido(
  redirect: string | undefined,
  papel: PapelUsuario,
): boolean {
  if (!redirect) {
    return false;
  }

  /*
   * Aceitamos somente caminhos internos.
   *
   * Exemplos permitidos:
   * /cliente
   * /cliente/agendamentos
   *
   * Exemplos bloqueados:
   * https://outro-site.com
   * //outro-site.com
   */
  if (!redirect.startsWith("/") || redirect.startsWith("//")) {
    return false;
  }

  switch (papel) {
    case "CLIENTE":
      return (
        redirect === "/cliente" ||
        redirect.startsWith("/cliente/")
      );

    case "FUNCIONARIO":
      return (
        redirect === "/funcionario" ||
        redirect.startsWith("/funcionario/")
      );

    case "DONO":
      return (
        redirect === "/admin" ||
        redirect.startsWith("/admin/")
      );
  }
}

function obterDestinoDepoisDoLogin(
  papel: PapelUsuario,
  redirect?: string,
): string {
  if (redirectPermitido(redirect, papel)) {
    return redirect as string;
  }

  return obterRotaInicial(papel);
}

export const cadastrarCliente = createServerFn({
  method: "POST",
})
  .validator(cadastroSchema)
  .handler(async ({ data }) => {
        const limiteCadastro = await verificarRateLimit({
      acao: "CADASTRO",
      identificador: data.email,
      rota: "/cadastro",
    });

    if (!limiteCadastro.permitido) {
      return {
        sucesso: false,
        mensagem:
          "Muitas tentativas foram realizadas. Aguarde um pouco e tente novamente.",
      };
    }
const email = data.email.trim().toLowerCase();

    const telefoneNormalizado =
      data.telefone?.replace(/\D/g, "") || null;

    const validacaoCpf = validarCpf(data.cpf);

    if (!validacaoCpf.valido) {
      return {
        sucesso: false,
        mensagem: validacaoCpf.mensagem,
      };
    }

    const usuarioExistente = await prisma.usuario.findFirst({
      where: {
        email: {
          equals: email,
          mode: "insensitive",
        },
      },
      select: {
        id: true,
        senhaHash: true,
        cadastradoPorUsuarioId: true,
      },
    });

    if (usuarioExistente) {
      // Cadastro criado pela equipe e ainda sem senha: a ativação exige
      // comprovar a posse do e-mail (fluxo de redefinição de senha).
      if (!usuarioExistente.senhaHash && usuarioExistente.cadastradoPorUsuarioId) {
        return {
          sucesso: false,
          mensagem:
            "A barbearia já cadastrou você com este e-mail. Para ativar seu acesso, use “Esqueci minha senha” na tela de login.",
        };
      }

      return {
        sucesso: false,
        mensagem: "Já existe uma conta com esse e-mail.",
      };
    }

    const cpfHash = hashCpf(validacaoCpf.cpf);

    const cpfEmUso = await prisma.usuario.findUnique({
      where: {
        cpfHash,
      },
      select: {
        id: true,
        email: true,
      },
    });

    if (cpfEmUso && !cpfEmUso.email) {
      // Registro criado pelo agendamento sem conta. Não vinculamos pelo CPF
      // (titularidade não comprovada): a equipe confere a identidade e
      // cadastra o e-mail; o cliente ativa por "Esqueci minha senha".
      return {
        sucesso: false,
        mensagem:
          "Este CPF já tem agendamentos no Studio RD. Para ativar seu acesso com segurança, fale com a barbearia: a equipe confere seus dados e cadastra seu e-mail. Depois, use “Esqueci minha senha” para criar a senha.",
      };
    }

    if (cpfEmUso) {
      // Não vinculamos contas automaticamente pelo CPF: titularidade não comprovada.
      return {
        sucesso: false,
        mensagem:
          "Este CPF já está cadastrado. Se você já tem conta, entre ou use “Esqueci minha senha”. Se não reconhece o cadastro, fale com a barbearia.",
      };
    }

    const origem = data.origemAquisicaoId
      ? await prisma.origemAquisicao.findFirst({
          where: {
            id: data.origemAquisicaoId,
            ativo: true,
          },
          select: {
            id: true,
          },
        })
      : null;

    const senhaHash = await gerarHashSenha(data.senha);

    const usuario = await prisma.usuario
      .create({
      data: {
        nome: data.nome.trim(),
        email,
        telefone: telefoneNormalizado,
        senhaHash,
        termosVersaoAceita: TERMOS_USO_VERSAO,
        termosAceitosEm: new Date(),
        canalCadastro: "AUTOCADASTRO",
        origemAquisicaoId: origem?.id ?? null,
        ...camposCpfParaArmazenar(validacaoCpf.cpf),

        // O Prisma aplica automaticamente CLIENTE,
        // conforme o valor padrão definido no schema.
      },
      select: {
        id: true,
        nome: true,
        email: true,
        telefone: true,
        papel: true,
        criadoEm: true,
      },
      })
      .catch((error: unknown) => {
        // Corrida entre dois cadastros com o mesmo e-mail/CPF.
        if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
          return null;
        }

        throw error;
      });

    if (!usuario) {
      return {
        sucesso: false,
        mensagem: "Já existe uma conta com esse e-mail ou CPF.",
      };
    }

    await registrarEventoSeguranca({
      tipo: "CADASTRO_SUCESSO",
      sucesso: true,
      rota: "/cadastro",
      identificador: email,
    });

    return {
      sucesso: true,
      mensagem: "Cadastro realizado com sucesso.",
      usuario,
    };
  });

export const entrar = createServerFn({
  method: "POST",
})
  .validator(loginSchema)
  .handler(async ({ data }) => {
        const limiteLogin = await verificarRateLimit({
      acao: "LOGIN_SENHA",
      identificador: data.email,
      rota: "/login",
    });

    if (!limiteLogin.permitido) {
      return {
        sucesso: false,
        mensagem:
          "Muitas tentativas foram realizadas. Aguarde um pouco e tente novamente.",
      };
    }
const email = data.email.trim().toLowerCase();

    const usuario = await prisma.usuario.findFirst({
      where: {
        email: {
          equals: email,
          mode: "insensitive",
        },
      },
      select: {
        id: true,
        nome: true,
        email: true,
        senhaHash: true,
        papel: true,
        ativo: true,
      },
    });

    /*
     * Usamos a mesma mensagem para usuário inexistente,
     * senha incorreta e conta inativa.
     *
     * Assim, o formulário não revela quais e-mails
     * estão cadastrados no sistema.
     */
    if (!usuario || !usuario.ativo) {
      await registrarEventoSeguranca({
        tipo: "LOGIN_FALHA",
        sucesso: false,
        rota: "/login",
        identificador: email,
      });

      return {
        sucesso: false,
        mensagem: "E-mail ou senha inválidos.",
      };
    }

    if (!usuario.senhaHash) {
      await registrarEventoSeguranca({
        tipo: "LOGIN_FALHA",
        sucesso: false,
        rota: "/login",
        identificador: email,
      });

      return {
        sucesso: false,
        mensagem: "E-mail ou senha inválidos.",
      };
    }

    const senhaValida = await verificarSenha(
      data.senha,
      usuario.senhaHash,
    );

    if (!senhaValida) {
      await registrarEventoSeguranca({
        tipo: "LOGIN_FALHA",
        sucesso: false,
        rota: "/login",
        identificador: email,
      });

      return {
        sucesso: false,
        mensagem: "E-mail ou senha inválidos.",
      };
    }

    await criarSessao(
      usuario.id,
      data.manterConectado,
    );

    const destino = obterDestinoDepoisDoLogin(
      usuario.papel,
      data.redirect,
    );

    await registrarEventoSeguranca({
      tipo: "LOGIN_SUCESSO",
      sucesso: true,
      rota: "/login",
      identificador: email,
    });

    return {
      sucesso: true,
      mensagem: "Login realizado com sucesso.",
      destino,
      usuario: {
        id: usuario.id,
        nome: usuario.nome,
        email: usuario.email,
        papel: usuario.papel,
      },
    };
  });