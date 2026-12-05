import { useCallback, useEffect, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Megaphone, Plus, Receipt, Tags } from "lucide-react";

import { PageHeader } from "@/components/dashboard/Sidebar";
import { FiltroPeriodo, periodoRapido, type PeriodoSelecionado } from "@/components/financeiro/FiltroPeriodo";
import {
  Aviso,
  EstadoVazio,
  Etiqueta,
  Painel,
  classeBotaoPrimario,
  classeBotaoSecundario,
  classeCampo,
  classePagina,
  classeRotulo,
} from "@/components/financeiro/ui";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  adminCancelarDespesa,
  adminListarDespesas,
  adminRegistrarDespesa,
  adminSalvarCategoriaDespesa,
  adminSalvarOrigemAquisicao,
} from "@/lib/api/despesas.functions";
import { operacionalBuscarClientes } from "@/lib/api/clientes.functions";
import { hojeSaoPaulo } from "@/lib/financeiro-periodo";
import { formatarData, formatarMoedaCentavos, textoParaCentavos } from "@/lib/formatacao";

export const Route = createFileRoute("/admin/despesas")({
  component: AdminDespesasPage,
});

type Dados = Awaited<ReturnType<typeof adminListarDespesas>>;

const ROTULO_TIPO_CATEGORIA: Record<string, string> = {
  AQUISICAO_CLIENTES: "Aquisição de clientes (entra no CAC)",
  CUSTO_VARIAVEL: "Custo variável direto",
  TAXA_TRANSACAO: "Taxa de pagamento",
  TRIBUTO: "Tributo",
  DESPESA_OPERACIONAL: "Despesa operacional",
  OUTRO: "Outro",
};

type Retorno = { sucesso: boolean; mensagem: string };

function AdminDespesasPage() {
  const listar = useServerFn(adminListarDespesas);
  const [periodo, setPeriodo] = useState<PeriodoSelecionado>(() => periodoRapido("mesAtual"));
  const [dados, setDados] = useState<Dados | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [feedback, setFeedback] = useState<Retorno | null>(null);
  const req = useRef(0);

  const carregar = useCallback(async () => {
    const id = ++req.current;
    setCarregando(true);
    try {
      const r = await listar({ data: { dataInicial: periodo.dataInicial, dataFinal: periodo.dataFinal } });
      if (id === req.current) setDados(r);
    } catch (error) {
      console.error(error);
      if (id === req.current) setFeedback({ sucesso: false, mensagem: "Não foi possível carregar as despesas." });
    } finally {
      if (id === req.current) setCarregando(false);
    }
  }, [listar, periodo]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function executar(fn: () => Promise<Retorno>) {
    setFeedback(null);
    try {
      const r = await fn();
      setFeedback(r);
      if (r.sucesso) await carregar();
      return r.sucesso;
    } catch (error) {
      console.error(error);
      setFeedback({ sucesso: false, mensagem: "Não foi possível salvar." });
      return false;
    }
  }

  const ativas = dados?.despesas.filter((d) => d.status === "ATIVA") ?? [];
  const totalAquisicao = ativas.filter((d) => d.categoria.tipo === "AQUISICAO_CLIENTES").reduce((s, d) => s + d.valorCentavos, 0);
  const total = ativas.reduce((s, d) => s + d.valorCentavos, 0);

  return (
    <div className={classePagina}>
      <PageHeader
        title="Despesas e aquisição"
        subtitle="Registre custos, despesas e investimentos para conquistar clientes. Usados no resultado do Financeiro e no CAC."
      />

      {feedback && <div className="mb-4"><Aviso tipo={feedback.sucesso ? "sucesso" : "erro"}>{feedback.mensagem}</Aviso></div>}

      <Tabs defaultValue="despesas" className="min-w-0">
        <TabsList className="mb-4 flex h-auto w-full flex-wrap justify-start gap-1 bg-surface p-1">
          <TabsTrigger value="despesas">Despesas</TabsTrigger>
          <TabsTrigger value="categorias">Categorias</TabsTrigger>
          <TabsTrigger value="canais">Canais de aquisição</TabsTrigger>
        </TabsList>

        <TabsContent value="despesas">
          <FiltroPeriodo periodo={periodo} onAlterar={setPeriodo} carregando={carregando} />
          <div className="grid gap-6 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
            {dados && <FormDespesa dados={dados} executar={executar} />}
            <Painel
              titulo="Despesas do período"
              icone={Receipt}
              semPadding
              descricao={dados ? `Total ${formatarMoedaCentavos(total)} · aquisição de clientes ${formatarMoedaCentavos(totalAquisicao)} (pela competência)` : undefined}
            >
              {!dados ? (
                <p className="p-6 text-sm text-muted-foreground">Carregando...</p>
              ) : dados.despesas.length === 0 ? (
                <EstadoVazio icone={Receipt} titulo="Nenhuma despesa no período">
                  Sem registros, o CAC aparece como indisponível (ausência de informação é diferente de investimento zero).
                </EstadoVazio>
              ) : (
                <ul className="divide-y divide-border">
                  {dados.despesas.map((d) => (
                    <LinhaDespesa key={d.id} despesa={d} executar={executar} />
                  ))}
                </ul>
              )}
            </Painel>
          </div>
        </TabsContent>

        <TabsContent value="categorias">
          {dados && <SecaoCategorias dados={dados} executar={executar} />}
        </TabsContent>

        <TabsContent value="canais">
          {dados && <SecaoCanais dados={dados} executar={executar} />}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function FormDespesa({ dados, executar }: { dados: Dados; executar: (fn: () => Promise<Retorno>) => Promise<boolean> }) {
  const registrar = useServerFn(adminRegistrarDespesa);
  const buscarClientes = useServerFn(operacionalBuscarClientes);
  const hoje = hojeSaoPaulo();
  const vazio = { descricao: "", valor: "", pagoEm: hoje, competenciaEm: hoje, categoriaId: "", origemId: "", campanha: "", observacao: "" };
  const [form, setForm] = useState(vazio);
  const [erro, setErro] = useState("");
  const [cliente, setCliente] = useState<{ id: string; nome: string } | null>(null);
  const [termoCliente, setTermoCliente] = useState("");
  const [opcoesCliente, setOpcoesCliente] = useState<{ id: string; nome: string }[]>([]);

  const categoria = dados.categorias.find((c) => c.id === form.categoriaId);
  const ehAquisicao = categoria?.tipo === "AQUISICAO_CLIENTES";
  const ehCustoDireto = categoria ? ["CUSTO_VARIAVEL", "TAXA_TRANSACAO", "TRIBUTO"].includes(categoria.tipo) : false;

  useEffect(() => {
    if (!ehCustoDireto || termoCliente.trim().length < 2) {
      setOpcoesCliente([]);
      return;
    }
    const t = window.setTimeout(() => {
      buscarClientes({ data: { termo: termoCliente } })
        .then((r) => setOpcoesCliente(r.clientes))
        .catch(() => setOpcoesCliente([]));
    }, 300);
    return () => window.clearTimeout(t);
  }, [termoCliente, ehCustoDireto, buscarClientes]);

  return (
    <Painel titulo="Registrar despesa" icone={Plus} descricao="Competência = mês/dia a que a despesa se refere (usado nos indicadores).">
      <form
        className="space-y-3"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          setErro("");
          const valor = textoParaCentavos(form.valor);
          if (!valor) {
            setErro("Informe um valor maior que zero.");
            return;
          }
          const ok = await executar(() =>
            registrar({
              data: {
                descricao: form.descricao,
                valorCentavos: valor,
                pagoEm: form.pagoEm,
                competenciaEm: form.competenciaEm,
                categoriaId: form.categoriaId,
                origemAquisicaoId: ehAquisicao ? form.origemId : "",
                campanha: ehAquisicao ? form.campanha : "",
                clienteId: ehCustoDireto ? (cliente?.id ?? "") : "",
                observacao: form.observacao,
              },
            }),
          );
          if (ok) {
            setForm(vazio);
            setCliente(null);
            setTermoCliente("");
          }
        }}
      >
        <div>
          <label className={classeRotulo} htmlFor="desp-desc">Descrição</label>
          <input id="desp-desc" value={form.descricao} onChange={(e) => setForm({ ...form, descricao: e.target.value })} maxLength={200} className={`mt-1.5 ${classeCampo}`} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <label className={classeRotulo} htmlFor="desp-valor">Valor (R$)</label>
            <input id="desp-valor" inputMode="decimal" value={form.valor} onChange={(e) => setForm({ ...form, valor: e.target.value })} placeholder="0,00" className={`mt-1.5 ${classeCampo}`} />
          </div>
          <div className="min-w-0">
            <label className={classeRotulo} htmlFor="desp-cat">Categoria</label>
            <select id="desp-cat" value={form.categoriaId} onChange={(e) => setForm({ ...form, categoriaId: e.target.value })} className={`mt-1.5 ${classeCampo}`}>
              <option value="">Escolha</option>
              {dados.categorias.filter((c) => c.ativo).map((c) => (
                <option key={c.id} value={c.id}>{c.nome}</option>
              ))}
            </select>
          </div>
          <div className="min-w-0">
            <label className={classeRotulo} htmlFor="desp-pago">Data do pagamento</label>
            <input id="desp-pago" type="date" value={form.pagoEm} onChange={(e) => setForm({ ...form, pagoEm: e.target.value })} className={`mt-1.5 ${classeCampo}`} />
          </div>
          <div className="min-w-0">
            <label className={classeRotulo} htmlFor="desp-comp">Competência</label>
            <input id="desp-comp" type="date" value={form.competenciaEm} onChange={(e) => setForm({ ...form, competenciaEm: e.target.value })} className={`mt-1.5 ${classeCampo}`} />
          </div>
        </div>

        {categoria && <p className="text-xs text-muted-foreground">Tipo: {ROTULO_TIPO_CATEGORIA[categoria.tipo]}</p>}

        {ehAquisicao && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <label className={classeRotulo} htmlFor="desp-canal">Canal de aquisição</label>
              <select id="desp-canal" value={form.origemId} onChange={(e) => setForm({ ...form, origemId: e.target.value })} className={`mt-1.5 ${classeCampo}`}>
                <option value="">Geral (sem canal)</option>
                {dados.origens.filter((o) => o.ativo).map((o) => (
                  <option key={o.id} value={o.id}>{o.nome}</option>
                ))}
              </select>
            </div>
            <div className="min-w-0">
              <label className={classeRotulo} htmlFor="desp-camp">Campanha (opcional)</label>
              <input id="desp-camp" value={form.campanha} onChange={(e) => setForm({ ...form, campanha: e.target.value })} maxLength={120} className={`mt-1.5 ${classeCampo}`} />
            </div>
          </div>
        )}

        {ehCustoDireto && (
          <div>
            <span className={classeRotulo}>Cliente (opcional, somente se o custo for exclusivo de um cliente)</span>
            {cliente ? (
              <div className="mt-1.5 flex items-center justify-between gap-2 rounded-xl border border-gold/30 bg-gold-soft px-3 py-2 text-sm text-gold">
                <span className="min-w-0 [overflow-wrap:anywhere]">{cliente.nome}</span>
                <button type="button" onClick={() => setCliente(null)} className="text-xs underline">remover</button>
              </div>
            ) : (
              <div className="relative">
                <input value={termoCliente} onChange={(e) => setTermoCliente(e.target.value)} placeholder="Buscar cliente" className={`mt-1.5 ${classeCampo}`} />
                {opcoesCliente.length > 0 && (
                  <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-56 overflow-y-auto rounded-xl border border-border bg-surface p-1 shadow-xl">
                    {opcoesCliente.map((c) => (
                      <button key={c.id} type="button" onClick={() => { setCliente(c); setTermoCliente(""); }} className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-elevated [overflow-wrap:anywhere]">
                        {c.nome}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div>
          <label className={classeRotulo} htmlFor="desp-obs">Observações</label>
          <input id="desp-obs" value={form.observacao} onChange={(e) => setForm({ ...form, observacao: e.target.value })} maxLength={500} className={`mt-1.5 ${classeCampo}`} />
        </div>

        <Aviso tipo="info">
          Descontos de cupons já reduzem a receita das transações. Não registre o mesmo desconto também como despesa de
          aquisição, para não contar duas vezes.
        </Aviso>

        {erro && <p role="alert" className="text-sm text-destructive">{erro}</p>}
        <button type="submit" className={classeBotaoPrimario}>Registrar despesa</button>
      </form>
    </Painel>
  );
}

function LinhaDespesa({
  despesa: d,
  executar,
}: {
  despesa: Dados["despesas"][number];
  executar: (fn: () => Promise<Retorno>) => Promise<boolean>;
}) {
  const cancelar = useServerFn(adminCancelarDespesa);

  return (
    <li className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:px-6">
      <div className="min-w-0">
        <p className="text-sm font-medium [overflow-wrap:anywhere]">
          {d.descricao} {d.status === "CANCELADA" && <Etiqueta tom="vermelho">Cancelada</Etiqueta>}
        </p>
        <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
          {d.categoria.nome} · competência {formatarData(d.competenciaEm)} · pago em {formatarData(d.pagoEm)}
          {d.origemAquisicao ? ` · canal ${d.origemAquisicao.nome}` : ""}
          {d.campanha ? ` · campanha ${d.campanha}` : ""}
          {d.cliente ? ` · cliente ${d.cliente.nome}` : ""}
        </p>
        {d.motivoCancelamento && <p className="text-xs text-destructive [overflow-wrap:anywhere]">Motivo: {d.motivoCancelamento}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-3">
        <span className={`font-display tabular-nums ${d.status === "CANCELADA" ? "text-muted-foreground line-through" : ""}`}>
          {formatarMoedaCentavos(d.valorCentavos)}
        </span>
        {d.status === "ATIVA" && (
          <button
            type="button"
            className={classeBotaoSecundario}
            onClick={() => {
              const motivo = window.prompt("Motivo do cancelamento (mínimo 5 caracteres):");
              if (motivo && motivo.trim().length >= 5) void executar(() => cancelar({ data: { despesaId: d.id, motivo } }));
            }}
          >
            Cancelar
          </button>
        )}
      </div>
    </li>
  );
}

function SecaoCategorias({ dados, executar }: { dados: Dados; executar: (fn: () => Promise<Retorno>) => Promise<boolean> }) {
  const salvar = useServerFn(adminSalvarCategoriaDespesa);
  const [nome, setNome] = useState("");
  const [tipo, setTipo] = useState("DESPESA_OPERACIONAL");

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_1.3fr]">
      <Painel titulo="Nova categoria" icone={Tags}>
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await executar(() => salvar({ data: { nome, tipo: tipo as "OUTRO", ativo: true } }))) setNome("");
          }}
        >
          <input aria-label="Nome da categoria" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Nome" maxLength={80} className={classeCampo} />
          <select aria-label="Tipo" value={tipo} onChange={(e) => setTipo(e.target.value)} className={classeCampo}>
            {Object.entries(ROTULO_TIPO_CATEGORIA).map(([v, r]) => (
              <option key={v} value={v}>{r}</option>
            ))}
          </select>
          <button type="submit" className={classeBotaoPrimario}>Salvar categoria</button>
        </form>
      </Painel>
      <Painel titulo="Categorias" icone={Tags} semPadding>
        <ul className="divide-y divide-border">
          {dados.categorias.map((c) => (
            <li key={c.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <span className="min-w-0 text-sm [overflow-wrap:anywhere]">
                {c.nome} <span className="block text-xs text-muted-foreground">{ROTULO_TIPO_CATEGORIA[c.tipo]}</span>
              </span>
              <button type="button" className={classeBotaoSecundario} onClick={() => void executar(() => salvar({ data: { id: c.id, nome: c.nome, tipo: c.tipo, ativo: !c.ativo } }))}>
                {c.ativo ? "Desativar" : "Reativar"}
              </button>
            </li>
          ))}
        </ul>
      </Painel>
    </div>
  );
}

function SecaoCanais({ dados, executar }: { dados: Dados; executar: (fn: () => Promise<Retorno>) => Promise<boolean> }) {
  const salvar = useServerFn(adminSalvarOrigemAquisicao);
  const [nome, setNome] = useState("");

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_1.3fr]">
      <Painel titulo="Novo canal de aquisição" icone={Megaphone} descricao="Opções exibidas no cadastro de clientes (“Como conheceu a barbearia”).">
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await executar(() => salvar({ data: { nome, ativo: true, ordem: 100 } }))) setNome("");
          }}
        >
          <input aria-label="Nome do canal" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: TikTok" maxLength={60} className={classeCampo} />
          <button type="submit" className={classeBotaoPrimario}>Salvar canal</button>
        </form>
      </Painel>
      <Painel titulo="Canais" icone={Megaphone} semPadding>
        <ul className="divide-y divide-border">
          {dados.origens.map((o) => (
            <li key={o.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <span className="min-w-0 text-sm [overflow-wrap:anywhere]">
                {o.nome} {!o.ativo && <Etiqueta tom="vermelho">Inativo</Etiqueta>}
                <span className="block text-xs text-muted-foreground">{o._count.clientes} cliente(s)</span>
              </span>
              <span className="flex shrink-0 gap-2">
                <button
                  type="button"
                  className={classeBotaoSecundario}
                  onClick={() => {
                    const novo = window.prompt("Novo nome do canal:", o.nome);
                    if (novo && novo.trim() && novo.trim() !== o.nome) void executar(() => salvar({ data: { id: o.id, nome: novo.trim(), ativo: o.ativo, ordem: o.ordem } }));
                  }}
                >
                  Renomear
                </button>
                <button type="button" className={classeBotaoSecundario} onClick={() => void executar(() => salvar({ data: { id: o.id, nome: o.nome, ativo: !o.ativo, ordem: o.ordem } }))}>
                  {o.ativo ? "Desativar" : "Reativar"}
                </button>
              </span>
            </li>
          ))}
        </ul>
      </Painel>
    </div>
  );
}
