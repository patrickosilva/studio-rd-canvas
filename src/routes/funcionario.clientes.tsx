import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Search, UserPlus, UsersRound } from "lucide-react";

import { CadastroClienteDialog } from "@/components/clientes/CadastroClienteDialog";
import { CompletarCpfCliente } from "@/components/clientes/CompletarCpfCliente";
import { PageHeader } from "@/components/dashboard/Sidebar";
import { Aviso, EstadoVazio, Etiqueta, Painel, classeBotaoPrimario, classeCampo, classePagina } from "@/components/financeiro/ui";
import { operacionalBuscarClientes } from "@/lib/api/clientes.functions";

export const Route = createFileRoute("/funcionario/clientes")({
  component: FuncionarioClientesPage,
});

type Cliente = Awaited<ReturnType<typeof operacionalBuscarClientes>>["clientes"][number];

/**
 * Clientes (barbeiro): busca, cadastro e complemento de CPF.
 * Sem dados financeiros e sem CPF completo.
 */
function FuncionarioClientesPage() {
  const buscar = useServerFn(operacionalBuscarClientes);
  const [termo, setTermo] = useState("");
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [erro, setErro] = useState("");
  const [cadastroAberto, setCadastroAberto] = useState(false);
  const [mensagem, setMensagem] = useState("");

  useEffect(() => {
    if (termo.trim().length < 2) {
      setClientes([]);
      return;
    }

    const t = window.setTimeout(() => {
      setBuscando(true);
      setErro("");
      buscar({ data: { termo } })
        .then((r) => {
          setClientes(r.clientes);
          if (!r.sucesso) setErro(r.mensagem);
        })
        .catch(() => setErro("Não foi possível buscar clientes."))
        .finally(() => setBuscando(false));
    }, 300);

    return () => window.clearTimeout(t);
  }, [termo, buscar]);

  return (
    <div className={classePagina}>
      <PageHeader
        title="Clientes"
        subtitle="Encontre ou cadastre clientes. O cliente ativa o próprio acesso depois, pelo e-mail."
        actions={
          <button type="button" onClick={() => setCadastroAberto(true)} className={classeBotaoPrimario}>
            <UserPlus className="mr-2 h-4 w-4" /> Cadastrar cliente
          </button>
        }
      />

      {mensagem && <div className="mb-4"><Aviso tipo="sucesso">{mensagem}</Aviso></div>}
      {erro && <div className="mb-4"><Aviso tipo="erro">{erro}</Aviso></div>}

      <Painel titulo="Buscar cliente" icone={Search} semPadding>
        <div className="p-4 sm:p-6">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input value={termo} onChange={(e) => setTermo(e.target.value)} placeholder="Nome, telefone, e-mail ou CPF completo" className={`${classeCampo} pl-9`} />
          </div>
          {buscando && <p className="mt-2 text-xs text-muted-foreground">Buscando...</p>}
        </div>

        {termo.trim().length >= 2 && !buscando && clientes.length === 0 ? (
          <EstadoVazio icone={UsersRound} titulo="Nenhum cliente encontrado">
            Confira a busca ou cadastre um novo cliente.
          </EstadoVazio>
        ) : (
          <ul className="divide-y divide-border border-t border-border">
            {clientes.map((c) => (
              <li key={c.id} className="space-y-3 px-4 py-3 sm:px-6">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-sm font-medium [overflow-wrap:anywhere]">{c.nome}</p>
                    <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                      {c.telefone ?? "Sem telefone"} · {c.email}
                    </p>
                  </div>
                  {c.cpfMascarado ? <Etiqueta>CPF {c.cpfMascarado}</Etiqueta> : <Etiqueta tom="ouro">Cadastro incompleto</Etiqueta>}
                </div>
                {c.cadastroIncompleto && (
                  <CompletarCpfCliente
                    clienteId={c.id}
                    clienteNome={c.nome}
                    onConcluido={(cpfMascarado) =>
                      setClientes((lista) => lista.map((x) => (x.id === c.id ? { ...x, cpfMascarado, cadastroIncompleto: false } : x)))
                    }
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </Painel>

      <CadastroClienteDialog
        aberto={cadastroAberto}
        onAbertoChange={setCadastroAberto}
        onCadastrado={(novo) => {
          setMensagem(`Cliente ${novo.nome} cadastrado. Para acessar, ele deve usar “Esqueci minha senha” com o e-mail informado.`);
          setTermo(novo.nome);
        }}
        onSelecionarExistente={(existente) => setTermo(existente.nome)}
      />
    </div>
  );
}
