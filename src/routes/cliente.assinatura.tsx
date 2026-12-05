import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { CalendarDays, Crown, History, Scissors, ShieldCheck, Clock3, Sparkles, ArrowUpRight, AlertCircle, CircleCheck } from "lucide-react";
import { CheckoutAssinaturaButton } from "@/components/assinaturas/CheckoutAssinaturaButton";
import { PageHeader } from "@/components/dashboard/Sidebar";
import { clienteCatalogoAssinaturas, clienteEstadoAcessoAssinaturas, clienteSolicitarAcessoAssinatura } from "@/lib/api/assinatura-acesso.functions";
import { listarMeusPacotesRecentes } from "@/lib/api/assinatura.functions";
import { clienteLinksPlanosRecorrentes } from "@/lib/api/assinatura-recorrencia.functions";

export const Route = createFileRoute("/cliente/assinatura")({ component: ClienteAssinaturaPage });

type Contrato = {
  id: string; status: string; vigenciaInicio: string | Date; vigenciaFim: string | Date;
  saldoCortes: number; observacao: string | null;
  plano: { id: string; nome: string; descricao: string | null; precoCentavos: number; cortesPorCiclo: number; duracaoMeses: number; ativo: boolean };
  usos: { id: string; quantidadeCortes: number; criadoEm: string | Date; agendamento: { id: string; inicio: string | Date; status: string; servico: { nome: string } } }[];
};
type Plano = Contrato["plano"];
type Estado = { podeVerCatalogo: boolean; solicitacao: { status: string } | null };
const moeda = (v: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v / 100);
const data = (v: string | Date) => new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(v));


const estaDisponivel = (c: Contrato, agora: number) =>
  c.status === "ATIVA" &&
  new Date(c.vigenciaInicio).getTime() <= agora &&
  new Date(c.vigenciaFim).getTime() >= agora &&
  c.saldoCortes > 0;
const estadoContrato = (c: Contrato, agora: number): "disponivel" | "esgotado" | "vencido" | "inativo" => {
  if (c.status !== "ATIVA") return "inativo";
  if (new Date(c.vigenciaFim).getTime() < agora) return "vencido";
  if (new Date(c.vigenciaInicio).getTime() > agora) return "inativo";
  if (c.saldoCortes <= 0) return "esgotado";
  return "disponivel";
};
// Sugerir plano superior somente quando houver MAIS cortes e custo por corte
// nao maior; nao confundir preco alto com upgrade.
const planoMelhor = (atual: Plano, opcoes: Plano[]) => opcoes
  .filter(p => p.id !== atual.id && p.cortesPorCiclo > atual.cortesPorCiclo &&
    p.precoCentavos * atual.cortesPorCiclo <= atual.precoCentavos * p.cortesPorCiclo)
  .sort((a,b) => a.precoCentavos/a.cortesPorCiclo - b.precoCentavos/b.cortesPorCiclo)[0];

function ClienteAssinaturaPage() {
  const buscarContratos = useServerFn(listarMeusPacotesRecentes);
  const buscarEstado = useServerFn(clienteEstadoAcessoAssinaturas);
  const buscarCatalogo = useServerFn(clienteCatalogoAssinaturas);
  const solicitar = useServerFn(clienteSolicitarAcessoAssinatura);
  const buscarRecorrencias = useServerFn(clienteLinksPlanosRecorrentes);
  const [contratos, setContratos] = useState<Contrato[]>([]);
  const [planos, setPlanos] = useState<Plano[]>([]);
  const [modalidade, setModalidade] = useState<"AVULSO" | "RECORRENTE">("AVULSO");
  const [linksRecorrencia, setLinksRecorrencia] = useState<Record<string, string>>({});
  const [estado, setEstado] = useState<Estado | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [processando, setProcessando] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");
  async function carregar() {
    setCarregando(true); setErro("");
    try {
      const [lista, acesso] = await Promise.all([buscarContratos(), buscarEstado()]);
      setContratos(lista as Contrato[]); setEstado(acesso as Estado);
      setPlanos(acesso.podeVerCatalogo ? await buscarCatalogo() as Plano[] : []);
      setLinksRecorrencia(acesso.podeVerCatalogo ? await buscarRecorrencias() : {});
    } catch (e) {
      console.error(e); setErro("Não foi possível carregar as assinaturas. Tente atualizar a página.");
    } finally { setCarregando(false); }
  }
  useEffect(() => { void carregar(); }, []);
  async function pedirAcesso() {
    setProcessando(true); setErro(""); setMensagem("");
    try {
      const resposta = await solicitar();
      if (!resposta.sucesso) setErro(resposta.mensagem);
      else { setMensagem(resposta.mensagem); await carregar(); }
    } catch (e) { console.error(e); setErro("Não foi possível solicitar acesso."); }
    finally { setProcessando(false); }
  }
  const agora = Date.now();
  // Pacotes esgotados, vencidos ou revogados não são exibidos na área comercial.
  // Permanecem no banco para auditoria, histórico e eventuais reembolsos.
  const disponiveis = contratos.filter(c => estaDisponivel(c, agora));
  const naoDisponiveis = contratos.filter(c => !estaDisponivel(c, agora));
  const contratosVisiveis = disponiveis;
  const totalSaldo = disponiveis.reduce((n, c) => n + c.saldoCortes, 0);
  const pendentes = contratos.filter(c => c.status === "ATIVA" && c.saldoCortes === 1 && new Date(c.vigenciaFim).getTime() >= agora);
  const ultimoEncerrado = naoDisponiveis[0];
  const sugestao = planoMelhor((pendentes[0] || ultimoEncerrado || disponiveis[0])?.plano ?? {id:"",nome:"",descricao:null,precoCentavos:0,cortesPorCiclo:0,duracaoMeses:0}, planos);
  return <div className="max-w-7xl p-6 lg:p-12">
    <PageHeader title="RD Black" subtitle="Seus pacotes, benefícios e novas opções em um só lugar." />
    {erro && <p role="alert" className="mb-5 rounded-md border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">{erro}</p>}
    {mensagem && <p className="mb-5 rounded-md border border-gold/30 bg-gold-soft p-4 text-sm">{mensagem}</p>}
    {carregando ? <p className="rounded-xl border border-border bg-surface p-8 text-sm text-muted-foreground">Carregando...</p> : <>
      {estado?.podeVerCatalogo && <section aria-label="Escolha a modalidade do pacote" className="mb-7 rounded-2xl border border-gold/30 bg-surface p-6 lg:p-7">
        <div className="mb-5"><p className="text-xs font-semibold uppercase tracking-widest text-gold">Primeiro passo</p>
          <h2 className="mt-2 text-xl font-display">Como prefere contratar seu RD Black?</h2>
          <p className="mt-2 text-sm text-muted-foreground">Escolha a modalidade antes de explorar os pacotes. Você pode mudar de opção a qualquer momento.</p>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <button type="button" aria-pressed={modalidade === "AVULSO"} onClick={() => setModalidade("AVULSO")}
            className={`rounded-xl border p-5 text-left transition-colors ${modalidade === "AVULSO" ? "border-gold bg-gold-soft ring-1 ring-gold/40" : "border-border bg-background/40 hover:border-gold/40"}`}>
            <span className="flex items-center justify-between"><strong className="text-base">Plano avulso</strong><span className="text-gold">{modalidade === "AVULSO" ? "●" : "○"}</span></span>
            <span className="mt-2 block text-sm leading-6 text-muted-foreground">Pague uma vez e use seus cortes até o saldo acabar ou a validade vencer.</span>
          </button>
          <button type="button" aria-pressed={modalidade === "RECORRENTE"} onClick={() => setModalidade("RECORRENTE")}
            className={`rounded-xl border p-5 text-left transition-colors ${modalidade === "RECORRENTE" ? "border-gold bg-gold-soft ring-1 ring-gold/40" : "border-border bg-background/40 hover:border-gold/40"}`}>
            <span className="flex items-center justify-between"><strong className="text-base">Plano recorrente</strong><span className="text-gold">{modalidade === "RECORRENTE" ? "●" : "○"}</span></span>
            <span className="mt-2 block text-sm leading-6 text-muted-foreground">Contrate cobranças periódicas por cartão ou Pix, conforme as opções do provedor.</span>
          </button>
        </div>
        {modalidade === "RECORRENTE" && <p className="mt-4 rounded-lg border border-border p-3 text-sm text-muted-foreground">Você não precisa ter conta InfinitePay. A contratação é feita no ambiente seguro de pagamento; cada ciclo exige confirmação antes de liberar cortes no Studio RD.</p>}
      </section>}
      <section className="mb-8 rounded-2xl border border-gold/30 bg-surface p-6 lg:p-8">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-gold"><Crown className="h-5 w-5"/> Meu RD Black</p>
        <h2 className="mt-3 text-2xl font-display">{disponiveis.length ? `Você tem ${totalSaldo} corte(s) disponível(is)` : "Conheça os pacotes RD Black"}</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{disponiveis.length ? "Seus cortes são válidos até o vencimento de cada pacote. Confira suas opções de uso e renovação." : "Você pode contratar ou renovar um pacote no catálogo abaixo. Os benefícios só são liberados após a confirmação do pagamento."}</p>
        {disponiveis.length > 0 && <Link to="/cliente/agendamentos" className="mt-5 inline-flex items-center gap-2 rounded-md bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground"><CalendarDays className="h-4 w-4"/> Agendar usando meu RD Black</Link>}
      </section>
      {(pendentes.length > 0 || (naoDisponiveis.length > 0 && disponiveis.length === 0)) && <section aria-label="Aviso sobre seu pacote" className="mb-7 rounded-xl border border-gold/40 bg-gold-soft p-5">
        <div className="flex items-start gap-3"><AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-gold"/><div>
          <h3 className="font-semibold">{pendentes.length ? "Seu pacote está quase acabando" : estadoContrato(ultimoEncerrado, agora) === "vencido" ? "Seu pacote venceu" : estadoContrato(ultimoEncerrado, agora) === "esgotado" ? "Seus cortes acabaram" : "Seu pacote não está disponível"}</h3>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">{pendentes.length ? "Você tem apenas 1 corte restante. Pode renovar a qualquer momento, sem refazer o cadastro." : "Para utilizar os benefícios novamente, escolha a renovação ou um novo pacote. Nenhum corte vencido ou esgotado poderá ser utilizado."}</p>
          {sugestao && <p className="mt-2 flex items-center gap-2 text-sm"><Sparkles className="h-4 w-4 text-gold"/> O pacote {sugestao.nome} inclui mais cortes com custo por corte igual ou menor.</p>}
          <a href="#catalogo-rd" className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-gold underline underline-offset-4">Ver meus planos e opções <ArrowUpRight className="h-4 w-4"/></a>
        </div></div>
      </section>}
      {contratosVisiveis.length > 0 && <section className="mb-10">
        <h2 className="mb-4 text-xl font-display">Meus pacotes</h2>
        <div className="grid gap-4 lg:grid-cols-2">{contratosVisiveis.map(c => {
          const status = estadoContrato(c, agora);
          const elegivel = status === "disponivel";
          const nomeStatus = status === "disponivel" ? "Disponível" : status === "esgotado" ? "Esgotado" : status === "vencido" ? "Vencido" : "Inativo";
          return <article key={c.id} className="rounded-xl border border-border bg-surface p-6">
            <div className="flex items-center justify-between gap-2"><h3 className="text-xl font-display">{c.plano.nome}</h3><span className={`rounded-full border px-3 py-1 text-xs ${elegivel ? "border-gold/40 text-gold" : "border-border text-muted-foreground"}`}>{nomeStatus}</span></div>
            <p className="mt-4 flex items-center gap-2 text-sm"><Scissors className="h-4 w-4 text-gold"/> {c.saldoCortes} corte(s) restante(s)</p>
            <p className="mt-2 text-sm text-muted-foreground">Validade: {data(c.vigenciaFim)}</p>
            <p className="mt-2 text-sm text-muted-foreground">Preço do pacote: {moeda(c.plano.precoCentavos)}</p>
            {!elegivel && <p className="mt-3 rounded-md bg-background/40 p-3 text-xs leading-5 text-muted-foreground">Este pacote não pode ser utilizado no agendamento. Renove ou contrate outro plano após conferir as opções disponíveis.</p>}
            {elegivel && <p className="mt-3 flex items-center gap-2 text-xs text-gold"><CircleCheck className="h-4 w-4"/> Benefícios disponíveis para agendamento</p>}
            {estado?.podeVerCatalogo && c.plano.ativo && <div className="mt-5 rounded-lg border border-border bg-background/40 p-4">
              <p className="text-sm font-semibold">Renove sem refazer seu cadastro</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">O Studio RD reaproveita seus dados. Novos cortes só serão liberados após o pagamento confirmado pela InfinitePay.</p>
              <CheckoutAssinaturaButton planoId={c.plano.id} renovar />
            </div>}
            <details className="mt-5 border-t border-border pt-4"><summary className="flex cursor-pointer items-center gap-2 text-sm"><History className="h-4 w-4"/> Histórico de uso ({c.usos.length})</summary>
              <div className="mt-3 space-y-3 text-sm">{c.usos.length ? c.usos.map(u => <p key={u.id} className="text-muted-foreground">{u.agendamento.servico.nome} · {data(u.agendamento.inicio)} · {u.quantidadeCortes} corte(s)</p>) : <p className="text-muted-foreground">Nenhum corte usado neste pacote.</p>}</div>
            </details>
          </article>;
        })}</div>
      </section>}
      {estado?.podeVerCatalogo ? <section id="catalogo-rd">
        <div className="mb-5"><h2 className="text-2xl font-display">Explorar pacotes RD Black</h2>
          <p className="mt-2 text-sm text-muted-foreground">Os planos funcionam como pacotes de cortes. Compre outro pacote ou renove o atual com sua conta já cadastrada; os benefícios só são liberados após a confirmação do pagamento.</p></div>
        {planos.length ? <div className="grid gap-4 lg:grid-cols-3">{planos.map(p => {
          const contratado = contratos.some(c => c.plano.id === p.id);
          const referencia = (pendentes[0] || ultimoEncerrado || disponiveis[0])?.plano;
          const upgradeReal = referencia ? p.id !== referencia.id && p.cortesPorCiclo > referencia.cortesPorCiclo && p.precoCentavos * referencia.cortesPorCiclo <= referencia.precoCentavos * p.cortesPorCiclo : false;
          return <article key={p.id} className="rounded-xl border border-border bg-surface p-6">
            <div className="flex items-center justify-between"><Crown className="h-5 w-5 text-gold"/>{upgradeReal ? <span className="rounded-full bg-gold-soft px-3 py-1 text-xs text-gold">Mais cortes por real</span> : contratado && <span className="rounded-full bg-gold-soft px-3 py-1 text-xs text-gold">Já contratado</span>}</div>
            <h3 className="mt-4 text-xl font-display">{p.nome}</h3><p className="mt-2 text-2xl font-semibold">{moeda(p.precoCentavos)}</p>
            <p className="mt-4 text-sm">{p.cortesPorCiclo} corte(s) · {p.duracaoMeses} mês(es)</p>
            {p.descricao && <p className="mt-3 text-sm leading-6 text-muted-foreground">{p.descricao}</p>}
            {modalidade === "AVULSO" ? <CheckoutAssinaturaButton planoId={p.id} /> : linksRecorrencia[p.id] ? (
              <a href={linksRecorrencia[p.id]} target="_blank" rel="noopener noreferrer"
                className="mt-4 inline-flex h-10 w-full items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground">
                Contratar recorrência na InfinitePay
              </a>
            ) : (
              <div className="mt-4 rounded-md border border-border bg-background/40 px-4 py-3 text-center text-xs text-muted-foreground">
                Recorrência ainda não configurada para este plano. Solicite à barbearia.
              </div>
            )}
            <p className="mt-2 text-center text-xs text-muted-foreground">{contratado ? "Comprar mais cortes deste pacote" : "Adicionar este pacote à minha conta"}</p>
          </article>;
        })}</div> : <p className="rounded-xl border border-border p-6 text-sm text-muted-foreground">Nenhum plano disponível.</p>}
      </section> : contratos.length === 0 ? <section className="rounded-xl border border-border bg-surface p-8">
        {estado?.solicitacao?.status === "PENDENTE" ? <><Clock3 className="h-8 w-8 text-gold"/><h2 className="mt-4 text-xl font-display">Solicitação em análise</h2><p className="mt-2 text-sm text-muted-foreground">Aguarde a aprovação do Studio RD para visualizar os planos.</p></>
        : <><ShieldCheck className="h-8 w-8 text-gold"/><h2 className="mt-4 text-xl font-display">Faça parte do RD Black</h2><p className="mt-2 text-sm text-muted-foreground">Solicite acesso para conhecer os planos Premium.</p><button type="button" onClick={() => void pedirAcesso()} disabled={processando} className="mt-5 rounded-md bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-50">{processando ? "Enviando..." : "Solicitar acesso"}</button></>}
      </section> : null}
    </>}
  </div>;
}
