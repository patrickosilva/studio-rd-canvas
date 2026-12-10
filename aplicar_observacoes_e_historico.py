from pathlib import Path
from datetime import datetime
import shutil, sys

ROOT = Path(__file__).resolve().parent
API = Path('src/lib/api/agendamento.functions.ts')
AGENDA = Path('src/routes/funcionario.solicitacoes.tsx')
PAINEL = Path('src/routes/funcionario.index.tsx')
files = [API, AGENDA, PAINEL]


def replace_one(src, old, new, label):
    n = src.count(old)
    if n != 1:
        raise ValueError(f'{label}: esperado 1 trecho, encontrado(s) {n}. Arquivos preservados.')
    return src.replace(old, new, 1)


def replace_n(src, old, new, n, label):
    found = src.count(old)
    if found != n:
        raise ValueError(f'{label}: esperado(s) {n} trecho(s), encontrado(s) {found}. Arquivos preservados.')
    return src.replace(old, new)


try:
    original = {p: (ROOT / p).read_text(encoding='utf-8') for p in files}
    api = original[API]
    tela = original[AGENDA]
    painel = original[PAINEL]

    if any(x in api for x in ['observacaoServico:', 'funcionarioListarUltimosConcluidos =']):
        raise ValueError('O backend já contém parte dessa correção. Não aplicarei alterações duplicadas; peça uma revisão dos arquivos atuais.')
    if 'observacaoServicoAtual' in tela:
        raise ValueError('A agenda já contém parte da correção. Não aplicarei alterações duplicadas.')
    if 'funcionarioListarUltimosConcluidos' in painel:
        raise ValueError('O painel já contém parte da correção. Não aplicarei alterações duplicadas.')

    # 1. Backend - gravação da observação na mesma transação da conclusão.
    api = replace_one(api,
        '''const concluirAgendamentoSchema = z.object({
  agendamentoId:''',
        '''const concluirAgendamentoSchema = z.object({
  observacaoServico: z.string().trim().max(1000, "A observação do atendimento deve ter até 1000 caracteres.").optional().or(z.literal("")),
  agendamentoId:''',
        'API: schema da conclusão')

    # Edita somente o select da função de concluir; não outros select de identificação.
    before, after = api.split('export const funcionarioConcluirAgendamento =', 1)
    after = replace_one(after, '''            identificacaoPendente: true,

            usoAssinatura:''',
        '''            identificacaoPendente: true,
            observacaoInterna: true,

            usoAssinatura:''', 'API: ler observação prévia')
    after = replace_one(after,
        '''      const formaPagamento =
        data.formaPagamento as FormaPagamento;''',
        '''      const formaPagamento =
        data.formaPagamento as FormaPagamento;

      // Preserva notas administrativas anteriores e registra o relato do profissional.
      const anotacaoNova = data.observacaoServico?.trim();
      const observacaoInternaConclusao = [
        agendamento.observacaoInterna?.trim(),
        anotacaoNova ? `Observação na conclusão: ${anotacaoNova}` : null,
      ].filter(Boolean).join("\\n\\n") || null;''',
        'API: montar observação interna')
    after = replace_one(after,
        '''                status: "CONCLUIDO",
                formaPagamento: "ASSINATURA",''',
        '''                status: "CONCLUIDO",
                observacaoInterna: observacaoInternaConclusao,
                formaPagamento: "ASSINATURA",''',
        'API: conclusão por assinatura')
    after = replace_one(after,
        '''            status: "CONCLUIDO",
            formaPagamento,
            valorPagoCentavos,''',
        '''            status: "CONCLUIDO",
            observacaoInterna: observacaoInternaConclusao,
            formaPagamento,
            valorPagoCentavos,''',
        'API: conclusão por pagamento comum')
    api = before + 'export const funcionarioConcluirAgendamento =' + after

    api = replace_one(api,
        '''        observacaoCliente: true,
        origem: true,''',
        '''        observacaoCliente: true,
        observacaoInterna: true,
        observacaoPagamento: true,
        formaPagamento: true,
        valorPagoCentavos: true,
        origem: true,''',
        'API: retornar detalhes na agenda')

    endpoint = '''
/** Últimos serviços concluídos, sem limite artificial de datas. Apenas área operacional. */
export const funcionarioListarUltimosConcluidos = createServerFn({ method: "GET" })
  .handler(async () => {
    const operador = await exigirOperacional();
    const perfil = operador.papel === "FUNCIONARIO"
      ? await prisma.profissional.findUnique({
          where: { usuarioId: operador.id }, select: { id: true },
        })
      : null;
    if (operador.papel === "FUNCIONARIO" && !perfil) return [];
    return prisma.agendamento.findMany({
      where: {
        status: "CONCLUIDO",
        ...(operador.papel === "FUNCIONARIO" ? { profissionalId: perfil!.id } : {}),
      },
      orderBy: [{ pagoEm: "desc" }, { inicio: "desc" }],
      take: 40,
      select: {
        id: true, inicio: true, fim: true,
        observacaoInterna: true, observacaoPagamento: true,
        formaPagamento: true, valorPagoCentavos: true,
        cliente: { select: { nome: true } },
        servico: { select: { nome: true } },
        profissional: { select: { nome: true } },
      },
    });
  });

'''
    api = replace_one(api,
        'export const funcionarioConfirmarAgendamento =',
        endpoint + 'export const funcionarioConfirmarAgendamento =',
        'API: endpoint seguro de histórico')

    # 2. Agenda - disponibiliza a escrita antes de marcar concluído e a leitura depois.
    tela = replace_one(tela,
        '''  observacaoCliente: string | null;
  origem?:''',
        '''  observacaoCliente: string | null;
  observacaoInterna?: string | null;
  observacaoPagamento?: string | null;
  formaPagamento?: string | null;
  valorPagoCentavos?: number | null;
  origem?:''',
        'Agenda: tipo de dados')
    tela = replace_one(tela,
        '''  const [
    valoresPagosPorAgendamento,
    setValoresPagosPorAgendamento,
  ] = useState<Record<string, string>>({});''',
        '''  const [
    valoresPagosPorAgendamento,
    setValoresPagosPorAgendamento,
  ] = useState<Record<string, string>>({});

  const [observacoesServicos, setObservacoesServicos] = useState<Record<string, string>>({});''',
        'Agenda: estado das observações')
    tela = replace_one(tela,
        '''          agendamentoId: solicitacao.id,
          formaPagamento,''',
        '''          agendamentoId: solicitacao.id,
          observacaoServico: observacoesServicos[solicitacao.id] ?? "",
          formaPagamento,''',
        'Agenda: enviar observação')
    tela = replace_one(tela,
        '''        valorAtual={valorSelecionado}
        onFechar={fecharDetalhes}''',
        '''        valorAtual={valorSelecionado}
        observacaoServicoAtual={agendamentoSelecionado ? (observacoesServicos[agendamentoSelecionado.id] ?? "") : ""}
        onObservacaoServicoChange={(valor) => {
          if (!agendamentoSelecionado) return;
          setObservacoesServicos((atual) => ({ ...atual, [agendamentoSelecionado.id]: valor }));
        }}
        onFechar={fecharDetalhes}''',
        'Agenda: passar estado ao modal')

    tela = replace_n(tela,
        '''  valorAtual: string;
  onFechar: () => void;''',
        '''  valorAtual: string;
  observacaoServicoAtual: string;
  onObservacaoServicoChange: (valor: string) => void;
  onFechar: () => void;''',
        1,'Agenda: tipagem modal')
    tela = replace_one(tela,
        '''  valorAtual,
  onFechar,
  onFormaPagamentoChange,''',
        '''  valorAtual,
  observacaoServicoAtual,
  onObservacaoServicoChange,
  onFechar,
  onFormaPagamentoChange,''',
        'Agenda: parametros modal')
    tela = replace_one(tela,
        '''  valorAtual,
  onFormaPagamentoChange,
  onValorChange,
  onConfirmar,''',
        '''  valorAtual,
  observacaoServicoAtual,
  onObservacaoServicoChange,
  onFormaPagamentoChange,
  onValorChange,
  onConfirmar,''',
        'Agenda: parametros conteúdo')
    tela = replace_one(tela,
        '''  valorAtual: string;
  onFormaPagamentoChange: (valor: FormaPagamentoValor) => void;''',
        '''  valorAtual: string;
  observacaoServicoAtual: string;
  onObservacaoServicoChange: (valor: string) => void;
  onFormaPagamentoChange: (valor: FormaPagamentoValor) => void;''',
        'Agenda: tipagem conteúdo')
    tela = replace_n(tela,
        '''                  valorAtual={valorAtual}
                  onFormaPagamentoChange={onFormaPagamentoChange}''',
        '''                  valorAtual={valorAtual}
                  observacaoServicoAtual={observacaoServicoAtual}
                  onObservacaoServicoChange={onObservacaoServicoChange}
                  onFormaPagamentoChange={onFormaPagamentoChange}''',
        1,'Agenda: conteúdo mobile')
    tela = replace_n(tela,
        '''              valorAtual={valorAtual}
              onFormaPagamentoChange={onFormaPagamentoChange}''',
        '''              valorAtual={valorAtual}
              observacaoServicoAtual={observacaoServicoAtual}
              onObservacaoServicoChange={onObservacaoServicoChange}
              onFormaPagamentoChange={onFormaPagamentoChange}''',
        1,'Agenda: conteúdo desktop')
    tela = replace_one(tela,
        '''            <Button
              type="button"
              disabled={processando}
              onClick={onConcluir}
              className="h-11 w-full rounded-xl"''',
        '''            <div className="space-y-2">
              <label className="text-xs uppercase tracking-widest text-muted-foreground" htmlFor="observacao-conclusao">
                Observação do barbeiro (opcional)
              </label>
              <textarea
                id="observacao-conclusao"
                value={observacaoServicoAtual}
                onChange={(event) => onObservacaoServicoChange(event.target.value)}
                maxLength={1000}
                rows={3}
                placeholder="Ex.: cliente prefere acabamento mais baixo nas laterais..."
                className="min-h-24 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm outline-none transition focus:border-gold"
              />
              <p className="text-xs text-muted-foreground">Anotação interna, não exibida ao cliente. {observacaoServicoAtual.length}/1000</p>
            </div>

            <Button
              type="button"
              disabled={processando}
              onClick={onConcluir}
              className="h-11 w-full rounded-xl"''',
        'Agenda: campo ao concluir')
    tela = replace_one(tela,
        '''      {podeRemarcar && (
''',
        '''      {agendamento.status === "CONCLUIDO" && (
        <div className="rounded-2xl border border-gold/30 bg-gold-soft/10 p-4">
          <h3 className="text-sm font-semibold text-gold">Registro do atendimento concluído</h3>
          <p className="mt-2 text-xs text-muted-foreground">Somente leitura · anotação interna da equipe</p>
          <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6">
            {agendamento.observacaoInterna?.trim() || "Nenhuma observação registrada neste atendimento."}
          </p>
          {agendamento.observacaoPagamento && (
            <p className="mt-3 border-t border-border pt-3 text-xs text-muted-foreground">Pagamento: {agendamento.observacaoPagamento}</p>
          )}
        </div>
      )}

      {podeRemarcar && (
''',
        'Agenda: leitura da observação após conclusão')

    # 3. Painel - seção de histórico com consulta restrita, pesquisa e detalhes.
    painel = replace_one(painel,
        '''  Scissors,
} from "lucide-react";''',
        '''  Scissors,
  History,
} from "lucide-react";''',
        'Painel: ícone')
    painel = replace_one(painel,
        '''import { funcionarioListarSolicitacoes } from "@/lib/api/agendamento.functions";''',
        '''import { funcionarioListarSolicitacoes, funcionarioListarUltimosConcluidos } from "@/lib/api/agendamento.functions";''',
        'Painel: endpoint de histórico')
    painel = replace_one(painel,
        '''function ehMesmoDia(data: string | Date, referencia: Date): boolean {''',
        '''type ConcluidoRecente = {
  id: string;
  inicio: string | Date;
  fim: string | Date;
  observacaoInterna: string | null;
  observacaoPagamento: string | null;
  formaPagamento: string | null;
  valorPagoCentavos: number | null;
  cliente: { nome: string };
  servico: { nome: string };
  profissional: { nome: string };
};

function ehMesmoDia(data: string | Date, referencia: Date): boolean {''',
        'Painel: tipo histórico')
    painel = replace_one(painel,
        '''  const carregarSolicitacoes = useServerFn(
    funcionarioListarSolicitacoes,
  );''',
        '''  const carregarSolicitacoes = useServerFn(
    funcionarioListarSolicitacoes,
  );
  const carregarConcluidos = useServerFn(funcionarioListarUltimosConcluidos);
  const [concluidos, setConcluidos] = useState<ConcluidoRecente[]>([]);
  const [buscaHistorico, setBuscaHistorico] = useState("");
  const [detalheId, setDetalheId] = useState<string | null>(null);''',
        'Painel: estados histórico')
    painel = replace_one(painel,
        '''      const resposta = await carregarSolicitacoes();

      setAgendamentos(resposta);''',
        '''      const [resposta, ultimos] = await Promise.all([
        carregarSolicitacoes(), carregarConcluidos(),
      ]);
      setAgendamentos(resposta);
      setConcluidos(ultimos);''',
        'Painel: carregar histórico')
    painel = replace_one(painel,
        '''  const cards = [
''',
        '''  const historicoFiltrado = concluidos.filter((item) => {
    const termo = buscaHistorico.toLocaleLowerCase("pt-BR").trim();
    return !termo || [item.cliente.nome, item.servico.nome, item.profissional.nome]
      .some((valor) => valor.toLocaleLowerCase("pt-BR").includes(termo));
  });

  const cards = [
''',
        'Painel: busca histórico')
    painel = replace_one(painel,
        '''      </section>
    </div>
  );
}''',
        '''      </section>

      <section className="mt-8 overflow-hidden rounded-2xl border border-border bg-surface">
        <div className="flex flex-col gap-3 border-b border-border px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-medium"><History className="h-4 w-4 text-gold" /> Últimos atendimentos concluídos</h2>
            <p className="mt-1 text-xs text-muted-foreground">Consulta interna dos 40 atendimentos mais recentes, com observações do barbeiro.</p>
          </div>
          <input value={buscaHistorico} onChange={(e) => setBuscaHistorico(e.target.value)}
            placeholder="Buscar cliente, serviço ou profissional" aria-label="Buscar atendimentos concluídos"
            className="h-10 rounded-xl border border-input bg-background px-3 text-sm outline-none focus:border-gold" />
        </div>
        {carregando ? (
          <p className="px-6 py-8 text-sm text-muted-foreground">Carregando histórico...</p>
        ) : historicoFiltrado.length === 0 ? (
          <p className="px-6 py-8 text-sm text-muted-foreground">Nenhum atendimento concluído encontrado.</p>
        ) : (
          <div className="divide-y divide-border">
            {historicoFiltrado.map((item) => (
              <article key={item.id} className="px-6 py-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">{item.servico.nome} · {item.cliente.nome}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{formatarDataHora(item.inicio)} · {item.profissional.nome}</p>
                  </div>
                  <button type="button" onClick={() => setDetalheId(detalheId === item.id ? null : item.id)}
                    className="shrink-0 rounded-full border border-border px-4 py-2 text-sm hover:bg-surface-elevated"
                    aria-expanded={detalheId === item.id}>
                    {detalheId === item.id ? "Fechar" : "Ver detalhes"}
                  </button>
                </div>
                {detalheId === item.id && (
                  <div className="mt-4 space-y-3 rounded-xl border border-gold/20 bg-background/40 p-4 text-sm">
                    <p><span className="text-muted-foreground">Valor recebido: </span>{item.valorPagoCentavos === null ? "Não registrado" : new Intl.NumberFormat("pt-BR", {style:"currency",currency:"BRL"}).format(item.valorPagoCentavos / 100)}</p>
                    <p><span className="text-muted-foreground">Pagamento: </span>{item.formaPagamento ?? "Não informado"}</p>
                    <div>
                      <p className="font-medium">Observação interna do barbeiro</p>
                      <p className="mt-1 whitespace-pre-wrap break-words text-muted-foreground">{item.observacaoInterna?.trim() || "Nenhuma observação registrada."}</p>
                    </div>
                    {item.observacaoPagamento && <p className="text-xs text-muted-foreground">Nota de pagamento: {item.observacaoPagamento}</p>}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}''',
        'Painel: renderizar histórico')

    updated = {API: api, AGENDA: tela, PAINEL: painel}
    backup = ROOT / ('.studio-rd-backup-observacoes-' + datetime.now().strftime('%Y%m%d-%H%M%S'))
    backup.mkdir(parents=True, exist_ok=False)
    for p in files:
        out = backup / p
        out.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(ROOT / p, out)
    for p in files:
        (ROOT / p).write_text(updated[p], encoding='utf-8', newline='')
    print('Correção aplicada. Backup:', backup)
    print('Valide: npm run typecheck; npm run build; git diff --check')
    print('Não há migração de banco. Não faça push sem testar as duas modalidades de conclusão e histórico.')
except Exception as exc:
    print('NÃO APLICADO:', exc)
    sys.exit(1)
