import { useCallback, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Package, Pencil, Plus } from "lucide-react";

import { PageHeader } from "@/components/dashboard/Sidebar";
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
import { ListaVendas } from "@/components/vendas/ListaVendas";
import { RegistrarVenda } from "@/components/vendas/RegistrarVenda";
import { adminListarProdutos, adminSalvarProduto } from "@/lib/api/produtos.functions";
import { centavosParaTexto, formatarMoedaCentavos, textoParaCentavos } from "@/lib/formatacao";

export const Route = createFileRoute("/admin/produtos")({
  component: AdminProdutosPage,
});

type Produto = Awaited<ReturnType<typeof adminListarProdutos>>[number];

const FORM_VAZIO = { id: "", nome: "", descricao: "", preco: "", custo: "", ativo: true };

function AdminProdutosPage() {
  const listar = useServerFn(adminListarProdutos);
  const salvar = useServerFn(adminSalvarProduto);
  const [produtos, setProdutos] = useState<Produto[] | null>(null);
  const [form, setForm] = useState(FORM_VAZIO);
  const [feedback, setFeedback] = useState<{ sucesso: boolean; mensagem: string } | null>(null);
  const [atualizacao, setAtualizacao] = useState(0);
  const [salvando, setSalvando] = useState(false);

  const carregar = useCallback(async () => {
    try {
      setProdutos(await listar());
    } catch (error) {
      console.error(error);
      setFeedback({ sucesso: false, mensagem: "Não foi possível carregar os produtos." });
    }
  }, [listar]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  async function enviar(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);
    const preco = textoParaCentavos(form.preco);
    const custo = form.custo.trim() ? textoParaCentavos(form.custo) : null;

    if (preco === null) {
      setFeedback({ sucesso: false, mensagem: "Informe um preço válido (ex.: 39,90)." });
      return;
    }

    if (form.custo.trim() && custo === null) {
      setFeedback({ sucesso: false, mensagem: "Custo inválido." });
      return;
    }

    setSalvando(true);
    try {
      const r = await salvar({
        data: {
          id: form.id || undefined,
          nome: form.nome,
          descricao: form.descricao,
          precoCentavos: preco,
          custoCentavos: custo,
          ativo: form.ativo,
        },
      });
      setFeedback(r);
      if (r.sucesso) {
        setForm(FORM_VAZIO);
        await carregar();
      }
    } catch (error) {
      console.error(error);
      setFeedback({ sucesso: false, mensagem: "Não foi possível salvar o produto." });
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className={classePagina}>
      <PageHeader
        title="Produtos e vendas"
        subtitle="Catálogo de produtos, registro de vendas e histórico. Cada venda gera a apuração de comissão do vendedor."
      />

      <Tabs defaultValue="vender" className="min-w-0">
        <TabsList className="mb-4 flex h-auto w-full flex-wrap justify-start gap-1 bg-surface p-1">
          <TabsTrigger value="vender">Registrar venda</TabsTrigger>
          <TabsTrigger value="vendas">Vendas</TabsTrigger>
          <TabsTrigger value="catalogo">Catálogo</TabsTrigger>
        </TabsList>

        <TabsContent value="vender">
          <div className="max-w-2xl">
            <RegistrarVenda onRegistrada={() => setAtualizacao((n) => n + 1)} />
          </div>
        </TabsContent>

        <TabsContent value="vendas">
          <ListaVendas atualizacao={atualizacao} />
        </TabsContent>

        <TabsContent value="catalogo">
          {feedback && <div className="mb-4"><Aviso tipo={feedback.sucesso ? "sucesso" : "erro"}>{feedback.mensagem}</Aviso></div>}
          <div className="grid gap-6 xl:grid-cols-[1fr_1.3fr]">
            <Painel titulo={form.id ? "Editar produto" : "Novo produto"} icone={form.id ? Pencil : Plus}
              descricao="Alterar preço ou custo não muda vendas anteriores: cada venda guarda os valores do momento.">
              <form onSubmit={(e) => void enviar(e)} className="space-y-3" noValidate>
                <div>
                  <label className={classeRotulo} htmlFor="prod-nome">Nome</label>
                  <input id="prod-nome" value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} maxLength={120} className={`mt-1.5 ${classeCampo}`} />
                </div>
                <div>
                  <label className={classeRotulo} htmlFor="prod-desc">Descrição (opcional)</label>
                  <input id="prod-desc" value={form.descricao} onChange={(e) => setForm({ ...form, descricao: e.target.value })} maxLength={500} className={`mt-1.5 ${classeCampo}`} />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="min-w-0">
                    <label className={classeRotulo} htmlFor="prod-preco">Preço de venda (R$)</label>
                    <input id="prod-preco" inputMode="decimal" value={form.preco} onChange={(e) => setForm({ ...form, preco: e.target.value })} placeholder="0,00" className={`mt-1.5 ${classeCampo}`} />
                  </div>
                  <div className="min-w-0">
                    <label className={classeRotulo} htmlFor="prod-custo">Custo unitário (R$, opcional)</label>
                    <input id="prod-custo" inputMode="decimal" value={form.custo} onChange={(e) => setForm({ ...form, custo: e.target.value })} placeholder="Não informado" className={`mt-1.5 ${classeCampo}`} />
                  </div>
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={form.ativo} onChange={(e) => setForm({ ...form, ativo: e.target.checked })} className="h-4 w-4 accent-[var(--gold)]" />
                  Disponível para venda
                </label>
                <div className="flex flex-wrap gap-2">
                  <button type="submit" disabled={salvando} className={classeBotaoPrimario}>Salvar produto</button>
                  {form.id && <button type="button" onClick={() => setForm(FORM_VAZIO)} className={classeBotaoSecundario}>Cancelar edição</button>}
                </div>
              </form>
            </Painel>

            <Painel titulo="Catálogo" icone={Package} semPadding>
              {!produtos ? (
                <p className="p-6 text-sm text-muted-foreground">Carregando...</p>
              ) : produtos.length === 0 ? (
                <EstadoVazio icone={Package} titulo="Nenhum produto cadastrado" />
              ) : (
                <ul className="divide-y divide-border">
                  {produtos.map((p) => (
                    <li key={p.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                      <div className="min-w-0">
                        <p className="text-sm font-medium [overflow-wrap:anywhere]">
                          {p.nome} {!p.ativo && <Etiqueta tom="vermelho">Inativo</Etiqueta>}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Preço {formatarMoedaCentavos(p.precoCentavos)} · custo{" "}
                          {p.custoCentavos === null ? "não informado" : formatarMoedaCentavos(p.custoCentavos)} · {p._count.itensVenda} venda(s)
                        </p>
                      </div>
                      <button
                        type="button"
                        className={classeBotaoSecundario}
                        onClick={() =>
                          setForm({
                            id: p.id,
                            nome: p.nome,
                            descricao: p.descricao ?? "",
                            preco: centavosParaTexto(p.precoCentavos),
                            custo: centavosParaTexto(p.custoCentavos),
                            ativo: p.ativo,
                          })
                        }
                      >
                        <Pencil className="mr-2 h-4 w-4" /> Editar
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Painel>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
