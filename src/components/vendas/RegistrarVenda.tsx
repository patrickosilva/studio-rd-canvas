import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Minus, Plus, Search, ShoppingBag, Trash2, UserPlus, X } from "lucide-react";

import { CadastroClienteDialog } from "@/components/clientes/CadastroClienteDialog";
import {
  Aviso,
  Painel,
  classeBotaoPrimario,
  classeBotaoSecundario,
  classeCampo,
  classeRotulo,
  novaChaveIdempotencia,
} from "@/components/financeiro/ui";
import { operacionalBuscarClientes } from "@/lib/api/clientes.functions";
import { operacionalDadosVenda, operacionalRegistrarVenda } from "@/lib/api/produtos.functions";
import { calcularItensVenda } from "@/lib/financeiro-calculo";
import { ROTULO_FORMA_PAGAMENTO, formatarMoedaCentavos, textoParaCentavos } from "@/lib/formatacao";

type Dados = Awaited<ReturnType<typeof operacionalDadosVenda>>;
type ClienteBusca = { id: string; nome: string; telefone: string | null; cpfMascarado: string | null; cadastroIncompleto: boolean };

const FORMAS = ["PIX", "DINHEIRO", "CARTAO_DEBITO", "CARTAO_CREDITO", "CORTESIA", "OUTRO"] as const;

type Item = { produtoId: string; quantidade: number; profissionalId: string };

/**
 * Registro de venda de produtos (administrador e barbeiro).
 * A tela mostra uma prévia; o valor definitivo é recalculado no servidor
 * com os preços do banco.
 */
export function RegistrarVenda({ onRegistrada }: { onRegistrada?: () => void }) {
  const carregarDados = useServerFn(operacionalDadosVenda);
  const registrar = useServerFn(operacionalRegistrarVenda);
  const buscar = useServerFn(operacionalBuscarClientes);

  const [dados, setDados] = useState<Dados | null>(null);
  const [erroCarga, setErroCarga] = useState("");
  const [itens, setItens] = useState<Item[]>([]);
  const [produtoNovo, setProdutoNovo] = useState("");
  const [descontoTexto, setDescontoTexto] = useState("");
  const [forma, setForma] = useState<(typeof FORMAS)[number]>("PIX");
  const [observacao, setObservacao] = useState("");
  const [cliente, setCliente] = useState<ClienteBusca | null>(null);
  const [termo, setTermo] = useState("");
  const [resultados, setResultados] = useState<ClienteBusca[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [cadastroAberto, setCadastroAberto] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [mensagem, setMensagem] = useState<{ sucesso: boolean; texto: string } | null>(null);
  const chave = useRef(novaChaveIdempotencia());

  useEffect(() => {
    carregarDados()
      .then(setDados)
      .catch((error: unknown) => {
        console.error(error);
        setErroCarga("Não foi possível carregar os produtos.");
      });
  }, [carregarDados]);

  useEffect(() => {
    if (termo.trim().length < 2) {
      setResultados([]);
      return;
    }

    const temporizador = window.setTimeout(() => {
      setBuscando(true);
      buscar({ data: { termo } })
        .then((r) => setResultados(r.clientes))
        .catch(() => setResultados([]))
        .finally(() => setBuscando(false));
    }, 300);

    return () => window.clearTimeout(temporizador);
  }, [termo, buscar]);

  const vendedorPadrao = dados?.meuProfissionalId ?? dados?.profissionais[0]?.id ?? "";
  const produtoPorId = useMemo(() => new Map(dados?.produtos.map((p) => [p.id, p]) ?? []), [dados]);

  const descontoCentavos = descontoTexto.trim() ? textoParaCentavos(descontoTexto) : 0;

  const previa = useMemo(() => {
    const validos = itens.filter((i) => produtoPorId.has(i.produtoId));
    if (validos.length === 0) return null;
    const subtotal = validos.reduce((s, i) => s + i.quantidade * produtoPorId.get(i.produtoId)!.precoCentavos, 0);
    const desconto = forma === "CORTESIA" ? subtotal : (descontoCentavos ?? 0);
    if (desconto > subtotal) return { subtotal, desconto, total: null };
    const calc = calcularItensVenda(
      validos.map((i) => ({ quantidade: i.quantidade, precoUnitarioCentavos: produtoPorId.get(i.produtoId)!.precoCentavos })),
      desconto,
    );
    return { subtotal: calc.subtotalCentavos, desconto, total: calc.totalCentavos };
  }, [itens, produtoPorId, descontoCentavos, forma]);

  function adicionarProduto(id: string) {
    if (!id) return;
    setItens((atual) => {
      const existente = atual.find((i) => i.produtoId === id && i.profissionalId === vendedorPadrao);
      if (existente) {
        return atual.map((i) => (i === existente ? { ...i, quantidade: Math.min(999, i.quantidade + 1) } : i));
      }
      return [...atual, { produtoId: id, quantidade: 1, profissionalId: vendedorPadrao }];
    });
    setProdutoNovo("");
  }

  async function enviar() {
    setMensagem(null);

    if (itens.length === 0) {
      setMensagem({ sucesso: false, texto: "Adicione ao menos um produto." });
      return;
    }

    if (descontoCentavos === null) {
      setMensagem({ sucesso: false, texto: "Desconto inválido." });
      return;
    }

    if (previa?.total === null) {
      setMensagem({ sucesso: false, texto: "O desconto não pode ser maior que o subtotal." });
      return;
    }

    setSalvando(true);

    try {
      const r = await registrar({
        data: {
          clienteId: cliente?.id ?? "",
          itens,
          descontoCentavos: forma === "CORTESIA" ? 0 : descontoCentavos,
          formaPagamento: forma,
          observacao,
          chaveIdempotencia: chave.current,
        },
      });

      setMensagem({ sucesso: r.sucesso, texto: r.mensagem });

      if (r.sucesso) {
        chave.current = novaChaveIdempotencia();
        setItens([]);
        setDescontoTexto("");
        setObservacao("");
        setCliente(null);
        setTermo("");
        onRegistrada?.();
      }
    } catch (error) {
      console.error(error);
      setMensagem({ sucesso: false, texto: "Não foi possível registrar a venda. Tente novamente." });
    } finally {
      setSalvando(false);
    }
  }

  if (erroCarga) return <Aviso tipo="erro">{erroCarga}</Aviso>;

  if (!dados) {
    return (
      <div className="flex min-h-32 items-center justify-center text-sm text-muted-foreground">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Carregando produtos...
      </div>
    );
  }

  if (dados.profissionais.length === 0) {
    return <Aviso tipo="atencao">Seu perfil profissional não está ativo. Peça ao administrador para ativá-lo.</Aviso>;
  }

  return (
    <Painel titulo="Registrar venda" icone={ShoppingBag} descricao="Os preços são os do catálogo; o servidor recalcula tudo ao salvar.">
      {dados.produtos.length === 0 ? (
        <Aviso tipo="info">Nenhum produto ativo no catálogo.</Aviso>
      ) : (
        <div className="space-y-5">
          <div>
            <label className={classeRotulo} htmlFor="venda-produto">Produto</label>
            <select
              id="venda-produto"
              value={produtoNovo}
              onChange={(e) => adicionarProduto(e.target.value)}
              className={`mt-1.5 ${classeCampo}`}
            >
              <option value="">Adicionar produto...</option>
              {dados.produtos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome} — {formatarMoedaCentavos(p.precoCentavos)}
                </option>
              ))}
            </select>
          </div>

          {itens.length > 0 && (
            <ul className="divide-y divide-border rounded-xl border border-border">
              {itens.map((item, indice) => {
                const produto = produtoPorId.get(item.produtoId);
                return (
                  <li key={`${item.produtoId}-${indice}`} className="grid gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                    <div className="min-w-0">
                      <p className="text-sm font-medium [overflow-wrap:anywhere]">{produto?.nome}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatarMoedaCentavos(produto?.precoCentavos)} × {item.quantidade} ={" "}
                        {formatarMoedaCentavos((produto?.precoCentavos ?? 0) * item.quantidade)}
                      </p>
                      {dados.podeEscolherVendedor && (
                        <select
                          aria-label="Vendedor"
                          value={item.profissionalId}
                          onChange={(e) => setItens((a) => a.map((x, i) => (i === indice ? { ...x, profissionalId: e.target.value } : x)))}
                          className={`mt-2 ${classeCampo} h-10`}
                        >
                          {dados.profissionais.map((p) => (
                            <option key={p.id} value={p.id}>Vendedor: {p.nome}</option>
                          ))}
                        </select>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button type="button" aria-label="Diminuir quantidade" onClick={() => setItens((a) => a.map((x, i) => (i === indice ? { ...x, quantidade: Math.max(1, x.quantidade - 1) } : x)))}
                        className="grid h-10 w-10 place-items-center rounded-full border border-border"><Minus className="h-4 w-4" /></button>
                      <span className="w-8 text-center tabular-nums">{item.quantidade}</span>
                      <button type="button" aria-label="Aumentar quantidade" onClick={() => setItens((a) => a.map((x, i) => (i === indice ? { ...x, quantidade: Math.min(999, x.quantidade + 1) } : x)))}
                        className="grid h-10 w-10 place-items-center rounded-full border border-border"><Plus className="h-4 w-4" /></button>
                      <button type="button" aria-label="Remover item" onClick={() => setItens((a) => a.filter((_, i) => i !== indice))}
                        className="grid h-10 w-10 place-items-center rounded-full border border-border text-muted-foreground hover:text-destructive"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <div>
            <span className={classeRotulo}>Cliente (opcional)</span>
            {cliente ? (
              <div className="mt-1.5 flex items-center justify-between gap-3 rounded-xl border border-gold/30 bg-gold-soft px-3 py-2 text-sm text-gold">
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {cliente.nome}
                  {cliente.cadastroIncompleto && <span className="ml-2 text-xs">(sem CPF: cadastro incompleto)</span>}
                </span>
                <button type="button" aria-label="Remover cliente" onClick={() => setCliente(null)} className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-gold/40"><X className="h-4 w-4" /></button>
              </div>
            ) : (
              <div className="relative mt-1.5">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input value={termo} onChange={(e) => setTermo(e.target.value)} placeholder="Nome, telefone, e-mail ou CPF" className={`${classeCampo} pl-9`} />
                {(resultados.length > 0 || buscando) && (
                  <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-xl border border-border bg-surface p-1 shadow-xl">
                    {buscando && <p className="px-3 py-2 text-xs text-muted-foreground">Buscando...</p>}
                    {resultados.map((c) => (
                      <button key={c.id} type="button" onClick={() => { setCliente(c); setTermo(""); setResultados([]); }}
                        className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-elevated">
                        <span className="block [overflow-wrap:anywhere]">{c.nome}</span>
                        <span className="block text-xs text-muted-foreground">{c.telefone ?? "Sem telefone"} · {c.cpfMascarado ?? "sem CPF"}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {!cliente && (
              <button type="button" onClick={() => setCadastroAberto(true)} className={`mt-2 ${classeBotaoSecundario}`}>
                <UserPlus className="mr-2 h-4 w-4" /> Cadastrar cliente
              </button>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <label className={classeRotulo} htmlFor="venda-forma">Forma de pagamento</label>
              <select id="venda-forma" value={forma} onChange={(e) => setForma(e.target.value as (typeof FORMAS)[number])} className={`mt-1.5 ${classeCampo}`}>
                {FORMAS.map((f) => (
                  <option key={f} value={f}>{ROTULO_FORMA_PAGAMENTO[f]}</option>
                ))}
              </select>
            </div>
            <div className="min-w-0">
              <label className={classeRotulo} htmlFor="venda-desconto">Desconto (R$)</label>
              <input id="venda-desconto" inputMode="decimal" value={forma === "CORTESIA" ? "" : descontoTexto} disabled={forma === "CORTESIA"}
                placeholder={forma === "CORTESIA" ? "Cortesia: 100%" : "0,00"} onChange={(e) => setDescontoTexto(e.target.value)} className={`mt-1.5 ${classeCampo}`} />
            </div>
          </div>

          <div>
            <label className={classeRotulo} htmlFor="venda-obs">Observação (opcional)</label>
            <input id="venda-obs" value={observacao} onChange={(e) => setObservacao(e.target.value)} maxLength={500} className={`mt-1.5 ${classeCampo}`} />
          </div>

          {previa && (
            <dl className="space-y-1 rounded-xl border border-border bg-background/40 p-3 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Subtotal</dt><dd className="tabular-nums">{formatarMoedaCentavos(previa.subtotal)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Desconto</dt><dd className="tabular-nums">− {formatarMoedaCentavos(previa.desconto)}</dd></div>
              <div className="flex justify-between gap-3 border-t border-border pt-1 font-medium"><dt>Total</dt><dd className="tabular-nums">{previa.total === null ? "Desconto maior que o subtotal" : formatarMoedaCentavos(previa.total)}</dd></div>
            </dl>
          )}

          {mensagem && <Aviso tipo={mensagem.sucesso ? "sucesso" : "erro"}>{mensagem.texto}</Aviso>}

          <button type="button" onClick={() => void enviar()} disabled={salvando || itens.length === 0} className={`${classeBotaoPrimario} w-full sm:w-auto`}>
            {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Registrar venda
          </button>
        </div>
      )}

      <CadastroClienteDialog
        aberto={cadastroAberto}
        onAbertoChange={setCadastroAberto}
        onCadastrado={(novo) => setCliente({ id: novo.id, nome: novo.nome, telefone: novo.telefone, cpfMascarado: novo.cpfMascarado, cadastroIncompleto: novo.cadastroIncompleto })}
        onSelecionarExistente={(existente) => setCliente({ id: existente.id, nome: existente.nome, telefone: null, cpfMascarado: null, cadastroIncompleto: false })}
      />
    </Painel>
  );
}
