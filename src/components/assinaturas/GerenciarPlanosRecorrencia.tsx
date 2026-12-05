import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Crown, Pencil, Save, X } from "lucide-react";
import { adminEditarPlanoRecorrencia, adminListarPlanosRecorrencia } from "@/lib/api/planos-recorrencia-admin.functions";

type Plano = {
  id: string; nome: string; descricao: string | null; precoCentavos: number;
  cortesPorCiclo: number; duracaoMeses: number;
  permiteRecorrencia: boolean; linkRecorrencia: string | null;
};
const moeda = (v: number) => (v / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function GerenciarPlanosRecorrencia() {
  const listar = useServerFn(adminListarPlanosRecorrencia);
  const salvar = useServerFn(adminEditarPlanoRecorrencia);
  const [planos, setPlanos] = useState<Plano[]>([]);
  const [atual, setAtual] = useState<Plano | null>(null);
  const [valor, setValor] = useState("");
  const [processando, setProcessando] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");
  const recarregar = async () => { try { setPlanos(await listar() as Plano[]); } catch { setErro("Não foi possível listar planos."); } };
  useEffect(() => { void recarregar(); }, []);
  const iniciar = (p: Plano) => { setAtual({ ...p }); setValor((p.precoCentavos / 100).toFixed(2).replace(".", ",")); setErro(""); setMensagem(""); };
  const editar = (mudancas: Partial<Plano>) => setAtual(p => p ? { ...p, ...mudancas } : null);
  const confirmar = async () => {
    if (!atual) return;
    const centavos = Math.round(Number(valor.replace(/\./g, "").replace(",", ".")) * 100);
    if (!Number.isFinite(centavos) || centavos < 0) { setErro("Preço inválido."); return; }
    setProcessando(true); setErro(""); setMensagem("");
    try {
      const r = await salvar({ data: {
        planoId: atual.id, nome: atual.nome, descricao: atual.descricao ?? "",
        precoCentavos: centavos, cortesPorCiclo: atual.cortesPorCiclo,
        duracaoMeses: atual.duracaoMeses,
        permiteRecorrencia: atual.permiteRecorrencia, linkRecorrencia: atual.linkRecorrencia ?? "",
      }});
      if (!r.sucesso) setErro(r.mensagem);
      else { setMensagem(r.mensagem); setAtual(null); await recarregar(); }
    } catch { setErro("Não foi possível salvar a edição."); }
    finally { setProcessando(false); }
  };
  const input = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:border-gold focus:outline-none";
  return <section className="mb-8 rounded-2xl border border-border bg-surface p-5 lg:p-6">
    <div className="mb-5 flex items-center gap-3"><Crown className="h-5 w-5 text-gold"/><div><h2 className="text-xl font-display">Editar planos e recorrência</h2><p className="text-sm text-muted-foreground">Configure cada pacote diretamente no Studio RD, sem alterar arquivos do Railway.</p></div></div>
    {mensagem && <p role="status" className="mb-4 rounded-lg border border-gold/30 p-3 text-sm">{mensagem}</p>}
    {erro && <p role="alert" className="mb-4 rounded-lg border border-destructive/40 p-3 text-sm text-destructive">{erro}</p>}
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{planos.map(p => <div key={p.id} className="rounded-xl border border-border bg-background/30 p-4">
      <strong className="block text-base">{p.nome}</strong>
      <p className="mt-2 text-lg font-semibold">{moeda(p.precoCentavos)}</p>
      <p className="mt-2 text-xs text-muted-foreground">{p.cortesPorCiclo} corte(s) · {p.duracaoMeses} mês(es)</p>
      <p className="mt-2 text-xs text-gold">{p.permiteRecorrencia ? "Recorrência habilitada" : "Somente avulso"}</p>
      <button type="button" onClick={() => iniciar(p)} className="mt-4 inline-flex items-center gap-2 rounded-lg border border-gold/40 px-3 py-2 text-sm text-gold hover:bg-gold-soft"><Pencil className="h-4 w-4"/> Editar plano</button>
    </div>)}</div>
    {atual && <div className="mt-6 rounded-xl border border-gold/30 bg-background/30 p-5">
      <div className="mb-4 flex items-center justify-between"><h3 className="font-semibold">Editar {atual.nome}</h3><button type="button" aria-label="Fechar edição" onClick={() => setAtual(null)}><X className="h-5 w-5"/></button></div>
      <div className="grid gap-4 md:grid-cols-2">
        <label className="text-sm">Nome do plano<input className={`${input} mt-1`} value={atual.nome} onChange={e => editar({ nome: e.target.value })}/></label>
        <label className="text-sm">Preço (R$)<input className={`${input} mt-1`} value={valor} onChange={e => setValor(e.target.value)}/></label>
        <label className="text-sm">Cortes por ciclo<input type="number" min={1} className={`${input} mt-1`} value={atual.cortesPorCiclo} onChange={e => editar({ cortesPorCiclo: Number(e.target.value) })}/></label>
        <label className="text-sm">Duração (meses)<input type="number" min={1} max={365} className={`${input} mt-1`} value={atual.duracaoMeses} onChange={e => editar({ duracaoMeses: Number(e.target.value) })}/></label>
        <label className="text-sm md:col-span-2">Descrição<textarea rows={2} className={`${input} mt-1`} value={atual.descricao ?? ""} onChange={e => editar({ descricao: e.target.value })}/></label>
      </div>
      <label className="mt-5 flex cursor-pointer items-center justify-between rounded-xl border border-gold/20 p-4">
        <span><strong className="block text-sm">Permitir assinatura recorrente</strong><span className="mt-1 block text-xs text-muted-foreground">Quando ativo, o cliente poderá escolher a renovação periódica.</span></span>
        <input type="checkbox" role="switch" aria-label="Permitir recorrência" checked={atual.permiteRecorrencia} onChange={e => editar({ permiteRecorrencia: e.target.checked })} className="h-5 w-5 accent-amber-500"/>
      </label>
      {atual.permiteRecorrencia && <label className="mt-4 block text-sm">Link da recorrência na InfinitePay<input className={`${input} mt-1`} type="url" placeholder="https://...infinitepay.io/..." value={atual.linkRecorrencia ?? ""} onChange={e => editar({ linkRecorrencia: e.target.value })}/><span className="mt-1 block text-xs text-muted-foreground">Use o link público do plano criado em Planos e Recorrências na InfinitePay.</span></label>}
      <button type="button" disabled={processando} onClick={() => void confirmar()} className="mt-5 inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-50"><Save className="h-4 w-4"/> {processando ? "Salvando..." : "Salvar alterações"}</button>
      <p className="mt-3 text-xs text-muted-foreground">Planos com vendas ou pedidos não podem ter preço, cortes ou prazo alterados. Mudanças aqui não modificam o preço cobrado pela InfinitePay; confirme sempre os dois lados.</p>
    </div>}
    <p className="mt-6 border-t border-border pt-4 text-xs leading-6 text-muted-foreground"><strong>Sobre a assinatura recorrente:</strong> a cobrança é renovada periodicamente pela InfinitePay conforme a autorização do cliente. Os cortes de um novo ciclo dependem da confirmação do pagamento; cadastrar um link não cria uma sincronização financeira automática.</p>
  </section>;
}
