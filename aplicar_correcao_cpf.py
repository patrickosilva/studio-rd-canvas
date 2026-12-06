from pathlib import Path
from datetime import datetime
import shutil, sys

root = Path.cwd()
api = root / 'src/lib/api/conta.functions.ts'
component = root / 'src/components/clientes/CampoCpf.tsx'
if not api.is_file() or not component.is_file():
    sys.exit('ERRO: execute na raiz da V3.1 (arquivos de CPF nao encontrados).')

source = api.read_text(encoding='utf-8-sig')
field = component.read_text(encoding='utf-8-sig')
start = source.find('export const informarMeuCpf = createServerFn({')
end = source.find('export const atualizarMeuPerfil = createServerFn({',start)
if start == -1 or end == -1 or start >= end:
    sys.exit('ERRO: a funcao informarMeuCpf mudou. Nenhum arquivo alterado.')
if 'export function CampoCpf({' not in field or 'placeholder="000.000.000-00"' not in field:
    sys.exit('ERRO: o campo CPF mudou. Nenhum arquivo alterado.')

new_function = '''/**
 * Cadastro de CPF pelo titular. Nunca retorna CPF completo nem revela qual
 * conta possui um CPF duplicado. Verificacao e escrita no servidor.
 */
export const informarMeuCpf = createServerFn({
  method: "POST",
})
  .validator(z.object({ cpf: z.string().trim().max(30) }))
  .handler(async ({ data }) => {
    const sessao = await exigirSessao();
    if (!sessao) {
      return { sucesso: false as const, mensagem: "Sua sessao expirou. Entre novamente." };
    }
    if (sessao.usuario.papel !== "CLIENTE") {
      return { sucesso: false as const, mensagem: "Esta acao e exclusiva de clientes." };
    }

    const validacao = validarCpf(data.cpf);
    if (!validacao.valido) {
      return { sucesso: false as const, mensagem: validacao.mensagem };
    }

    try {
      // Fazemos o hash apenas no servidor; a chave usada precisa ser fixa.
      const cpfHash = hashCpf(validacao.cpf);
      const atual = await prisma.usuario.findUnique({
        where: { id: sessao.usuario.id },
        select: { id: true, cpfHash: true, cpfFinal: true },
      });

      if (!atual) {
        return { sucesso: false as const, mensagem: "Conta nao encontrada. Entre novamente." };
      }

      if (atual.cpfHash) {
        return {
          sucesso: false as const,
          mensagem: "Seu CPF ja esta registrado. Para corrigir, fale com a barbearia.",
          cpfMascarado: mascararCpf(atual.cpfFinal),
        };
      }

      // Nao associar o CPF a outro cadastro automaticamente: pode ser um
      // cliente de atendimento presencial ou uma conta nao verificada.
      const emUso = await prisma.usuario.findUnique({
        where: { cpfHash }, select: { id: true },
      });
      if (emUso) {
        return {
          sucesso: false as const,
          mensagem: "CPF ja associado a outro cadastro. A barbearia pode regularizar seu acesso.",
        };
      }

      const resultado = await prisma.$transaction(async (tx) => {
        // updateMany condiciona a escrita a CPF ainda vazio. Evita sobrescrita
        // concorrente de um CPF registrado por outro dispositivo.
        const gravado = await tx.usuario.updateMany({
          where: { id: atual.id, cpfHash: null },
          data: camposCpfParaArmazenar(validacao.cpf),
        });
        if (gravado.count !== 1) return false;

        await registrarAuditoria(tx, {
          entidade: "Cliente",
          entidadeId: atual.id,
          acao: "CPF_INFORMADO_PELO_TITULAR",
          usuarioId: atual.id,
          depois: { cpf: mascararCpf(validacao.cpf.slice(-4)) },
        });
        return true;
      });

      if (!resultado) {
        return {
          sucesso: false as const,
          mensagem: "Seu cadastro foi alterado em outra sessao. Recarregue a pagina.",
        };
      }

      return {
        sucesso: true as const,
        mensagem: "CPF salvo com sucesso. Seu cadastro esta completo.",
        cpfMascarado: mascararCpf(validacao.cpf.slice(-4)),
      };
    } catch (error) {
      // Sem dados pessoais no log. Nao silenciar falhas de esquema nem chave.
      const codigo = error && typeof error === "object" && "code" in error
        ? String(error.code) : "UNKNOWN";
      console.error("[CadastroCPF] Falha ao registrar CPF. Codigo:", codigo);

      if (codigo === "P2002") {
        return { sucesso: false as const,
          mensagem: "CPF ja associado a outro cadastro. Procure a barbearia para regularizar." };
      }
      if (codigo === "P2021" || codigo === "P2022") {
        return { sucesso: false as const,
          mensagem: "Cadastro temporariamente indisponivel. A equipe precisa atualizar o banco de dados." };
      }
      return { sucesso: false as const,
        mensagem: "Nao foi possivel gravar o CPF agora. Avise a barbearia e tente novamente." };
    }
  });

'''
# UI: existing controlled progressively-masked input retained; improves CPF
# format guidance, autocomplete, and accessibility without introducing deps.
new_field = field.replace(
    '        placeholder="000.000.000-00"',
    '        placeholder="000.000.000-00"\n        aria-label="CPF no formato 000.000.000-00"\n        spellCheck={false}'
)
new_field = new_field.replace(
    '      <div id={`${id}-ajuda`} aria-live="polite">',
    '      <p className="mt-1 text-xs font-mono tracking-wider text-muted-foreground" aria-hidden="true">Formato: 000.000.000-00</p>\n      <div id={`${id}-ajuda`} aria-live="polite">'
)
if new_field == field:
    sys.exit('ERRO: a interface mudou. Nenhum arquivo alterado.')

backup = root / ('.studio-rd-backup-cpf-' + datetime.now().strftime('%Y%m%d-%H%M%S'))
backup.mkdir(parents=True)
for p in (api,component):
    dst = backup / p.relative_to(root)
    dst.parent.mkdir(parents=True,exist_ok=True)
    shutil.copy2(p,dst)
api.write_text(source[:start]+new_function+source[end:],encoding='utf-8')
component.write_text(new_field,encoding='utf-8')
print('Correcao de CPF aplicada. Backup:',backup)
print('Execute: npx prisma migrate status; npm run typecheck; npm run build')
print('Teste salvar CPF e consulte o log do servidor se retornar erro. Nao execute migracoes em producao automaticamente.')
