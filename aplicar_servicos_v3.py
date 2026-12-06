#!/usr/bin/env python3
"""Aplica versionamento de serviços sobre Studio RD V3.1. Sem tocar no banco."""
from pathlib import Path
import datetime, re, shutil, sys
root=Path(__file__).resolve().parent
paths={
  'schema':root/'prisma/schema.prisma',
  'api':root/'src/lib/api/catalogo.functions.ts',
  'ui':root/'src/routes/admin.configuracoes.tsx',
}
for key,p in paths.items():
  if not p.is_file(): sys.exit(f'ABORTADO: arquivo ausente: {p}')
orig={key:p.read_text(encoding='utf-8-sig') for key,p in paths.items()}

def replace_once(txt,old,new,label):
  n=txt.count(old)
  if n!=1: raise ValueError(f'{label}: esperada 1 ocorrência, encontradas {n}. Nenhuma mudança aplicada.')
  return txt.replace(old,new,1)

def between(txt,start,end,replacement,label):
  if txt.count(start)!=1 or txt.count(end)!=1: raise ValueError(f'{label}: estrutura desconhecida. Nenhuma mudança aplicada.')
  a=txt.index(start); b=txt.index(end,a)
  return txt[:a]+replacement+txt[b:]

try:
  schema=orig['schema']
  a=schema.index('model Servico {'); b=schema.index('\n}',a)+2
  section=schema[a:b]
  section=replace_once(section,'nome                  String          @unique','nome                  String', 'Serviço.nome')
  schema=schema[:a]+section+schema[b:]

  api=orig['api']
  start='export const cadastrarServico = createServerFn({'
  stop='export const listarProfissionais = createServerFn({'
  cadastrar='''export const cadastrarServico = createServerFn({
  method: "POST",
})
  .validator(servicoSchema)
  .handler(async ({ data }) => {
    await exigirDonoCatalogo();
    const prisma = await getPrisma();
    const ativo = await prisma.servico.findFirst({
      where: { ativo: true, nome: { equals: data.nome, mode: "insensitive" } },
      select: { id: true },
    });
    if (ativo) return { sucesso: false, mensagem: "Já existe um serviço ativo com este nome." };

    try {
      await prisma.servico.create({
        data: {
          nome: data.nome,
          descricao: data.descricao?.trim() || null,
          duracaoMinutos: data.duracaoMinutos,
          precoCentavos: data.precoCentavos,
          ativo: true,
        },
      });
      return { sucesso: true, mensagem: "Serviço cadastrado com sucesso." };
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
        return { sucesso: false, mensagem: "Já existe um serviço ativo com este nome." };
      }
      throw error;
    }
  });

'''
  api=between(api,start,stop,cadastrar,'cadastro de serviços')
  anchor='export const adminDesativarServico = createServerFn({'
  if api.count(anchor)!=1: raise ValueError('Endpoint desativação não localizado')
  editar='''/**
 * Edição por versionamento: cada agendamento anterior continua apontando ao
 * serviço original, inclusive os agendamentos futuros já reservados.
 * A nova versão fica ativa para novas reservas.
 */
export const adminEditarServico = createServerFn({ method: "POST" })
  .validator(servicoSchema.extend({ id: z.string().trim().min(1) }))
  .handler(async ({ data }) => {
    const dono = await exigirDonoCatalogo();
    const prisma = await getPrisma();
    try {
      return await prisma.$transaction(async (tx) => {
        // Evita duas edições simultâneas do mesmo serviço.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`servico:${data.id}`}))`;
        const anterior = await tx.servico.findUnique({
          where: { id: data.id },
          include: {
            cupons: { select: { cupomId: true } },
            regrasComissao: {
              where: { chaveAtiva: { not: null } },
              select: { profissionalId: true, tipoItem: true, percentualBps: true },
            },
          },
        });
        if (!anterior || !anterior.ativo) {
          return { sucesso: false, mensagem: "Serviço indisponível. Atualize a página." };
        }
        const duplicado = await tx.servico.findFirst({
          where: { id: { not: anterior.id }, ativo: true, nome: { equals: data.nome, mode: "insensitive" } },
          select: { id: true },
        });
        if (duplicado) return { sucesso: false, mensagem: "Já existe outro serviço ativo com esse nome." };

        // Atualizar o antigo somente quanto à disponibilidade, preservando nome,
        // preço, descrição, duração e relações dos agendamentos anteriores.
        await tx.servico.update({ where: { id: anterior.id }, data: { ativo: false } });
        const novo = await tx.servico.create({
          data: {
            nome: data.nome,
            descricao: data.descricao?.trim() || null,
            duracaoMinutos: data.duracaoMinutos,
            precoCentavos: data.precoCentavos,
            custoVariavelCentavos: anterior.custoVariavelCentavos,
            ativo: true,
            cupons: anterior.cupons.length ? {
              create: anterior.cupons.map((item) => ({ cupomId: item.cupomId })),
            } : undefined,
          },
        });
        // Replicar regras especiais para novos atendimentos SEM encerrar as
        // antigas: reservas anteriores ainda podem ser concluídas.
        for (const regra of anterior.regrasComissao) {
          await tx.regraComissao.create({
            data: {
              profissionalId: regra.profissionalId,
              tipoItem: regra.tipoItem,
              servicoId: novo.id,
              percentualBps: regra.percentualBps,
              vigenteDesde: new Date(),
              chaveAtiva: `${regra.profissionalId}:${regra.tipoItem}:${novo.id}`,
              criadoPorUsuarioId: dono.id,
            },
          });
        }
        return { sucesso: true, mensagem: `Serviço "${novo.nome}" atualizado. Agendamentos existentes preservados.` };
      }, { isolationLevel: "Serializable", timeout: 15000 });
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
        return { sucesso: false, mensagem: "Já existe um serviço ativo com este nome. Atualize a lista." };
      }
      throw error;
    }
  });

'''
  api=api.replace(anchor,editar+anchor,1)
  a=api.index(anchor); b=api.index('export const adminDesativarProfissional = createServerFn({',a)
  desativar='''export const adminDesativarServico = createServerFn({ method: "POST" })
  .validator(desativarItemCatalogoSchema)
  .handler(async ({ data }) => {
    await exigirDonoCatalogo();
    const prisma = await getPrisma();
    const servico = await prisma.servico.findUnique({
      where: { id: data.id }, select: { id: true, nome: true, ativo: true },
    });
    if (!servico) return { sucesso: false, mensagem: "Serviço não encontrado." };
    if (!servico.ativo) return { sucesso: false, mensagem: "Serviço já retirado do catálogo." };
    // Soft delete: não excluir fisicamente ou cancelar reservas existentes.
    await prisma.servico.update({ where: { id: servico.id }, data: { ativo: false } });
    return { sucesso: true, mensagem: `Serviço "${servico.nome}" retirado das novas opções. Reservas anteriores permanecem válidas.` };
  });

'''
  api=api[:a]+desativar+api[b:]

  ui=orig['ui']
  ui=replace_once(ui,'  Clock,\n  Plus,','  Clock,\n  Pencil,\n  Plus,','import ícone')
  ui=replace_once(ui,'  adminDesativarServico,\n  cadastrarServico,','  adminDesativarServico,\n  adminEditarServico,\n  cadastrarServico,','import edição')
  ui=replace_once(ui,'  const criarServico = useServerFn(cadastrarServico);','  const criarServico = useServerFn(cadastrarServico);\n  const editarServico = useServerFn(adminEditarServico);','hook edição')
  ui=replace_once(ui,'  const [salvandoServico, setSalvandoServico] = useState(false);', '''  const [salvandoServico, setSalvandoServico] = useState(false);
  const [editandoServico, setEditandoServico] = useState<Servico | null>(null);
  const [salvandoEdicao, setSalvandoEdicao] = useState(false);''','states')
  ui=replace_once(ui,'async function handleDesativarServico(servico: Servico) {','''async function handleEditarServico(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editandoServico) return;
    const form = new FormData(event.currentTarget);
    setMensagemServico("");
    setSalvandoEdicao(true);
    try {
      const resultado = await editarServico({ data: {
        id: editandoServico.id,
        nome: String(form.get("nome") ?? ""),
        descricao: String(form.get("descricao") ?? ""),
        duracaoMinutos: Number(form.get("duracaoMinutos") ?? 0),
        precoCentavos: converterPrecoParaCentavos(String(form.get("preco") ?? "")),
        ativo: true,
      } });
      setMensagemServico(resultado.mensagem);
      if (resultado.sucesso) {
        setEditandoServico(null);
        await carregarDados();
      }
    } catch (error) {
      console.error(error);
      setMensagemServico("Falha ao editar serviço. Confira o servidor.");
    } finally {
      setSalvandoEdicao(false);
    }
  }

async function handleDesativarServico(servico: Servico) {''','handler edição')
  ui=replace_once(ui,'Tem certeza que deseja excluir o serviço','Retirar este serviço das novas opções de agendamento','texto confirmação')
  ui=replace_once(ui,'Não foi possível excluir o serviço.','Não foi possível retirar o serviço.','texto erro')
  ui=replace_once(ui,'{removendoServicoId === servico.id\n                              ? "Excluindo..."\n                              : "Excluir"}', '{removendoServicoId === servico.id\n                              ? "Retirando..."\n                              : "Retirar"}', 'texto botão do serviço')
  ui=replace_once(ui,'<Trash2 className="mr-2 h-4 w-4" />\n                            {removendoServicoId', '<Trash2 className="mr-2 h-4 w-4" />\n                            {removendoServicoId','btn anchor') if False else ui
  key='''                        {servico.ativo && (
                          <Button'''
  if ui.count(key)!=1: raise ValueError('Não foi possível identificar botão de retirada')
  ui=ui.replace(key,'''                        {servico.ativo && (
                          <Button type="button" variant="outline" size="sm"
                            onClick={() => { setMensagemServico(""); setEditandoServico(servico); }}>
                            <Pencil className="mr-2 h-4 w-4" />Editar
                          </Button>
                        )}
                        {servico.ativo && (
                          <Button''',1)
  form='''
          {editandoServico && (
            <form onSubmit={handleEditarServico} className="mt-5 space-y-4 rounded-xl border border-gold/40 bg-background/50 p-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-display text-base">Editar serviço</h3>
                <Button type="button" variant="outline" size="sm" onClick={() => setEditandoServico(null)}>Cancelar</Button>
              </div>
              <p className="text-xs text-muted-foreground">A edição vale para novos agendamentos. Os já realizados ou reservados mantêm as condições anteriores.</p>
              <div className="space-y-2"><Label htmlFor="editarServicoNome">Nome</Label>
                <Input id="editarServicoNome" name="nome" defaultValue={editandoServico.nome} required maxLength={80} /></div>
              <div className="space-y-2"><Label htmlFor="editarServicoDescricao">Descrição</Label>
                <Input id="editarServicoDescricao" name="descricao" defaultValue={editandoServico.descricao ?? ""} maxLength={500} /></div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2"><Label htmlFor="editarServicoDuracao">Duração (minutos)</Label>
                  <Input id="editarServicoDuracao" name="duracaoMinutos" type="number" min={10} max={480} defaultValue={editandoServico.duracaoMinutos} required /></div>
                <div className="space-y-2"><Label htmlFor="editarServicoPreco">Preço (R$)</Label>
                  <Input id="editarServicoPreco" name="preco" inputMode="decimal" defaultValue={(editandoServico.precoCentavos / 100).toFixed(2).replace(".", ",")} required /></div>
              </div>
              <Button type="submit" disabled={salvandoEdicao} className="w-full">{salvandoEdicao ? "Salvando..." : "Salvar nova versão"}</Button>
            </form>
          )}
'''
  marker='''          <div className="mt-8 border-t border-border pt-6">
            <h3 className="mb-4 text-sm font-medium">
              Serviços cadastrados'''
  ui=replace_once(ui,marker,form+'\n'+marker,'editor visual')
  # After reload, messages persist (carregarDados resets erro only).
  changed={'schema':schema,'api':api,'ui':ui}
  for k,x in changed.items():
    if x==orig[k]: raise ValueError(f'{k}: nenhuma alteração')
except Exception as e:
  sys.exit(f'ABORTADO: {e}')

migration=root/'prisma/migrations/20261206190000_servicos_historico_versionado/migration.sql'
if migration.exists(): sys.exit('ABORTADO: migração já existe. Nenhum arquivo alterado.')
# Backup outside git tracked folders
backup=root/('.studio-rd-backup-servicos-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S'))
backup.mkdir()
for k,p in paths.items():
  dest=backup/p.relative_to(root)
  dest.parent.mkdir(parents=True,exist_ok=True)
  shutil.copy2(p,dest)
for k,p in paths.items():p.write_text(changed[k],encoding='utf-8')
migration.parent.mkdir(parents=True,exist_ok=True)
migration.write_text('''-- Preserva versões antigas do serviço, referenciadas por agendamentos.
-- Permite o mesmo nome em uma versão inativa e outra ativa.
-- Execute somente depois de backup e revisão do estado das migrações.
DROP INDEX IF EXISTS "Servico_nome_key";
CREATE UNIQUE INDEX "Servico_nome_ativo_unique"
  ON "Servico" (lower("nome")) WHERE "ativo" = true;
''',encoding='utf-8')
print('CORREÇÃO APLICADA. Backup em:',backup)
print('Migração nova:',migration.relative_to(root))
print('NÃO FAÇA PUSH. Primeiro revise a migração, aplique em banco de desenvolvimento e rode typecheck/build/testes.')
