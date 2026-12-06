import {
  useEffect,
  useState,
  type FormEvent,
} from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  Clock,
  Pencil,
  Plus,
  Scissors,
  Trash2,
  UserRound,
} from "lucide-react";

import { PageHeader } from "@/components/dashboard/Sidebar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  adminDefinirAgendamentoPublicoProfissional,
  adminDesativarProfissional,
  adminDesativarServico,
  adminEditarServico,
  cadastrarServico,
  listarProfissionais,
  listarServicos,
} from "@/lib/api/catalogo.functions";

export const Route = createFileRoute("/admin/configuracoes")({
  component: ConfiguracoesPage,
});

type Servico = {
  id: string;
  nome: string;
  descricao: string | null;
  duracaoMinutos: number;
  precoCentavos: number;
  ativo: boolean;
};

type Profissional = {
  id: string;
  nome: string;
  telefone: string | null;
  descricao: string | null;
  fotoUrl: string | null;
  ativo: boolean;
  agendamentoPublico: boolean;
  usuario?: {
    papel: string;
  } | null;
};

function formatarMoeda(precoCentavos: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(precoCentavos / 100);
}

function formatarTelefone(telefone: string | null): string {
  if (!telefone) {
    return "Não informado";
  }

  const numeros = telefone.replace(/\D/g, "");

  if (numeros.length === 11) {
    return numeros.replace(
      /(\d{2})(\d{5})(\d{4})/,
      "($1) $2-$3",
    );
  }

  if (numeros.length === 10) {
    return numeros.replace(
      /(\d{2})(\d{4})(\d{4})/,
      "($1) $2-$3",
    );
  }

  return telefone;
}

async function processarFotoProfissional(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Selecione uma imagem válida.");
  }

  if (file.size > 8 * 1024 * 1024) {
    throw new Error("A imagem original deve ter no máximo 8 MB.");
  }

  const dataUrlOriginal = await new Promise<string>((resolve, reject) => {
    const leitor = new FileReader();

    leitor.onload = () => resolve(String(leitor.result ?? ""));
    leitor.onerror = () => reject(new Error("Não foi possível ler a imagem."));
    leitor.readAsDataURL(file);
  });

  const imagem = await new Promise<HTMLImageElement>((resolve, reject) => {
    const elemento = new Image();

    elemento.onload = () => resolve(elemento);
    elemento.onerror = () => reject(new Error("Não foi possível abrir a imagem."));
    elemento.src = dataUrlOriginal;
  });

  const ladoOrigem = Math.min(
    imagem.naturalWidth,
    imagem.naturalHeight,
  );
  const origemX = Math.max(
    0,
    Math.floor((imagem.naturalWidth - ladoOrigem) / 2),
  );
  const origemY = Math.max(
    0,
    Math.floor((imagem.naturalHeight - ladoOrigem) / 2),
  );

  const canvas = document.createElement("canvas");
  canvas.width = 480;
  canvas.height = 480;

  const contexto = canvas.getContext("2d");

  if (!contexto) {
    throw new Error("Não foi possível preparar a foto.");
  }

  contexto.drawImage(
    imagem,
    origemX,
    origemY,
    ladoOrigem,
    ladoOrigem,
    0,
    0,
    480,
    480,
  );

  let resultado = canvas.toDataURL("image/jpeg", 0.82);

  if (resultado.length > 400000) {
    resultado = canvas.toDataURL("image/jpeg", 0.68);
  }

  if (resultado.length > 400000) {
    throw new Error(
      "A foto continuou muito grande após a otimização. Escolha outra imagem.",
    );
  }

  return resultado;
}

function converterPrecoParaCentavos(valor: string): number {
  const limpo = valor
    .trim()
    .replace(/\./g, "")
    .replace(",", ".");

  const numero = Number(limpo);

  if (!Number.isFinite(numero)) {
    return 0;
  }

  return Math.round(numero * 100);
}

function ConfiguracoesPage() {
  const carregarServicos = useServerFn(listarServicos);
  const carregarProfissionais = useServerFn(listarProfissionais);
  const criarServico = useServerFn(cadastrarServico);
  const editarServico = useServerFn(adminEditarServico);
  const desativarServico = useServerFn(adminDesativarServico);
  const desativarProfissional = useServerFn(
    adminDesativarProfissional,
  );
  const definirAgendamentoPublico = useServerFn(
    adminDefinirAgendamentoPublicoProfissional,
  );
  const [alterandoPublicoId, setAlterandoPublicoId] = useState("");
  const [servicos, setServicos] = useState<Servico[]>([]);
  const [profissionais, setProfissionais] = useState<Profissional[]>([]);

  const [carregando, setCarregando] = useState(true);
  const [salvandoServico, setSalvandoServico] = useState(false);
  const [editandoServico, setEditandoServico] = useState<Servico | null>(null);
  const [salvandoEdicao, setSalvandoEdicao] = useState(false);
  const [removendoServicoId, setRemovendoServicoId] = useState("");
    const [removendoProfissionalId, setRemovendoProfissionalId] =
    useState("");
  const [atualizandoFotoId, setAtualizandoFotoId] = useState("");

  const [mensagemServico, setMensagemServico] = useState("");
  const [mensagemProfissional, setMensagemProfissional] = useState("");
  const [erro, setErro] = useState("");

  async function carregarDados() {
    setCarregando(true);
    setErro("");

    try {
      const [servicosResposta, profissionaisResposta] =
        await Promise.all([
          carregarServicos(),
          carregarProfissionais(),
        ]);

      setServicos(servicosResposta);
      setProfissionais(profissionaisResposta);
    } catch (error) {
      console.error(error);

      setErro(
        "Não foi possível carregar as configurações.",
      );
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    void carregarDados();
  }, []);


  async function handleCadastrarServico(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    setSalvandoServico(true);
    setMensagemServico("");

    const formulario = event.currentTarget;
    const formData = new FormData(formulario);

    const precoCentavos = converterPrecoParaCentavos(
      String(formData.get("preco") ?? ""),
    );

    try {
      const resultado = await criarServico({
        data: {
          nome: String(formData.get("nome") ?? ""),
          descricao: String(formData.get("descricao") ?? ""),
          duracaoMinutos: Number(
            formData.get("duracaoMinutos") ?? 0,
          ),
          precoCentavos,
          ativo: true,
        },
      });

      setMensagemServico(resultado.mensagem);

      if (resultado.sucesso) {
        formulario.reset();
        await carregarDados();
      }
    } catch (error) {
      console.error(error);

      setMensagemServico(
        "Não foi possível cadastrar o serviço.",
      );
    } finally {
      setSalvandoServico(false);
    }
  }
async function handleEditarServico(event: FormEvent<HTMLFormElement>) {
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

async function handleDesativarServico(servico: Servico) {
    const confirmar = window.confirm(
      `Retirar este serviço das novas opções de agendamento "${servico.nome}"? Ele ficará indisponível para novos agendamentos.`,
    );

    if (!confirmar) {
      return;
    }

    setMensagemServico("");
    setErro("");
    setRemovendoServicoId(servico.id);

    try {
      const resultado = await desativarServico({
        data: {
          id: servico.id,
        },
      });

      if (!resultado.sucesso) {
        setMensagemServico(resultado.mensagem);
        return;
      }

      setMensagemServico(resultado.mensagem);

      await carregarDados();
    } catch (error) {
      console.error(error);

      setMensagemServico("Não foi possível retirar o serviço.");
    } finally {
      setRemovendoServicoId("");
    }
  }

  async function handleAlterarAgendamentoPublico(
    profissional: Profissional,
    agendamentoPublico: boolean,
  ) {
    setMensagemProfissional("");
    setErro("");
    setAlterandoPublicoId(profissional.id);

    try {
      const resultado = await definirAgendamentoPublico({
        data: { profissionalId: profissional.id, agendamentoPublico },
      });

      setMensagemProfissional(resultado.mensagem);

      if (resultado.sucesso) {
        setProfissionais((atuais) =>
          atuais.map((item) =>
            item.id === profissional.id ? { ...item, agendamentoPublico } : item,
          ),
        );
      }
    } catch (error) {
      console.error(error);
      setMensagemProfissional(
        "Não foi possível alterar a disponibilidade no agendamento online.",
      );
    } finally {
      setAlterandoPublicoId("");
    }
  }

  async function handleDesativarProfissional(
    profissional: Profissional,
  ) {
    const confirmar = window.confirm(
      `Tem certeza que deseja excluir o profissional "${profissional.nome}"? Ele ficará indisponível para novos agendamentos.`,
    );

    if (!confirmar) {
      return;
    }

    setMensagemProfissional("");
    setErro("");
    setRemovendoProfissionalId(profissional.id);

    try {
      const resultado = await desativarProfissional({
        data: {
          id: profissional.id,
        },
      });

      if (!resultado.sucesso) {
        setMensagemProfissional(resultado.mensagem);
        return;
      }

      setMensagemProfissional(resultado.mensagem);

      await carregarDados();
    } catch (error) {
      console.error(error);

      setMensagemProfissional(
        "Não foi possível excluir o profissional.",
      );
    } finally {
      setRemovendoProfissionalId("");
    }
  }

  return (
    <div className="max-w-7xl p-8 lg:p-12">
      <PageHeader
        title="Configurações"
        subtitle="Gerencie serviços e a equipe que aparece no fluxo de agendamento."
      />

      {erro && (
        <div
          role="alert"
          className="mb-6 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {erro}
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        {/* Serviços */}
        <section className="rounded-2xl border border-border bg-surface p-6">
          <div className="mb-6 flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-full bg-gold-soft">
              <Scissors className="h-5 w-5 text-gold" />
            </div>

            <div>
              <h2 className="font-display text-lg">
                Serviços
              </h2>

              <p className="text-sm text-muted-foreground">
                Cadastre cortes, barba, combos e outros atendimentos.
              </p>
            </div>
          </div>

          <form
            className="space-y-4"
            onSubmit={handleCadastrarServico}
          >
            <div className="space-y-2">
              <Label htmlFor="servicoNome">
                Nome do serviço
              </Label>

              <Input
                id="servicoNome"
                name="nome"
                required
                placeholder="Ex: Corte masculino"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="servicoDescricao">
                Descrição
              </Label>

              <Input
                id="servicoDescricao"
                name="descricao"
                placeholder="Ex: Corte tradicional com acabamento"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="duracaoMinutos">
                  Duração em minutos
                </Label>

                <Input
                  id="duracaoMinutos"
                  name="duracaoMinutos"
                  type="number"
                  min={10}
                  max={480}
                  required
                  placeholder="Ex: 45"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="preco">
                  Preço
                </Label>

                <Input
                  id="preco"
                  name="preco"
                  inputMode="decimal"
                  required
                  placeholder="Ex: 50,00"
                />
              </div>
            </div>

            {mensagemServico && (
              <p className="text-sm text-muted-foreground">
                {mensagemServico}
              </p>
            )}

            <Button
              type="submit"
              disabled={salvandoServico}
              className="w-full"
            >
              <Plus className="mr-2 h-4 w-4" />
              {salvandoServico
                ? "Cadastrando..."
                : "Cadastrar serviço"}
            </Button>
          </form>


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

          <div className="mt-8 border-t border-border pt-6">
            <h3 className="mb-4 text-sm font-medium">
              Serviços cadastrados
            </h3>

            {carregando ? (
              <p className="text-sm text-muted-foreground">
                Carregando serviços...
              </p>
            ) : servicos.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nenhum serviço cadastrado ainda.
              </p>
            ) : (
              <div className="space-y-3">
                {servicos.map((servico) => (
                  <article
                    key={servico.id}
                    className="rounded-xl border border-border bg-background/40 p-4"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <h4 className="font-medium">
                          {servico.nome}
                        </h4>

                        {servico.descricao && (
                          <p className="mt-1 text-sm text-muted-foreground">
                            {servico.descricao}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-col items-end gap-2">
                        <span className="rounded-full bg-gold-soft px-3 py-1 text-xs text-gold">
                          {servico.ativo ? "Ativo" : "Inativo"}
                        </span>

                        {servico.ativo && (
                          <Button type="button" variant="outline" size="sm"
                            onClick={() => { setMensagemServico(""); setEditandoServico(servico); }}>
                            <Pencil className="mr-2 h-4 w-4" />Editar
                          </Button>
                        )}
                        {servico.ativo && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={removendoServicoId === servico.id}
                            onClick={() => void handleDesativarServico(servico)}
                            className="border-destructive/40 text-destructive hover:bg-destructive/10"
                          >
                            <Trash2 className="mr-2 h-4 w-4" />
                            {removendoServicoId === servico.id
                              ? "Retirando..."
                              : "Retirar"}
                          </Button>
                        )}
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap gap-3 text-sm text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-4 w-4" />
                        {servico.duracaoMinutos} min
                      </span>

                      <span>
                        {formatarMoeda(servico.precoCentavos)}
                      </span>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Profissionais */}
        <section className="rounded-2xl border border-border bg-surface p-6">
          <div className="mb-6 flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-full bg-gold-soft">
              <UserRound className="h-5 w-5 text-gold" />
            </div>

            <div>
              <h2 className="font-display text-lg">
                Profissionais
              </h2>

              <p className="text-sm text-muted-foreground">
                Os perfis abaixo são criados a partir do convite de funcionário.</p>
            </div>
          </div>

                    <div className="rounded-xl border border-gold/20 bg-gold-soft/40 p-4">
            <p className="text-sm font-medium">
              Entrada de profissionais pela equipe
            </p>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Novos profissionais não são cadastrados manualmente aqui. Envie um convite em Usuários; ao concluir o cadastro, o funcionário recebe automaticamente o próprio perfil operacional.
            </p>
            <a
              href="/admin/usuarios"
              className="mt-4 inline-flex h-9 items-center justify-center rounded-md border border-gold/30 px-3 text-sm font-medium text-gold transition hover:bg-gold-soft"
            >
              Convidar funcionário
            </a>
          </div>

          <div className="mt-8 border-t border-border pt-6">
            <h3 className="mb-4 text-sm font-medium">
              Profissionais cadastrados
            </h3>

            {mensagemProfissional && (
              <p
                role="status"
                className="mb-4 rounded-xl border border-gold/30 bg-gold-soft px-4 py-3 text-sm text-gold"
              >
                {mensagemProfissional}
              </p>
            )}

            {carregando ? (
              <p className="text-sm text-muted-foreground">
                Carregando profissionais...
              </p>
            ) : profissionais.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nenhum profissional cadastrado ainda.
              </p>
            ) : (
              <div className="space-y-3">
                {profissionais.map((profissional) => (
                  <article
                    key={profissional.id}
                    className="border-b border-border py-4 last:border-b-0"
                  >
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex min-w-0 items-start gap-4">
                        <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-full border border-border bg-background">
                          {profissional.fotoUrl ? (
                            <img
                              src={profissional.fotoUrl}
                              alt={`Foto de ${profissional.nome}`}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <UserRound className="h-7 w-7 text-muted-foreground" />
                          )}
                        </div>

                        <div className="min-w-0">
                          <h4 className="font-medium">
                            {profissional.nome}
                          </h4>

                          <p className="mt-1 text-sm text-muted-foreground">
                            {formatarTelefone(profissional.telefone)}
                          </p>

                          {profissional.descricao && (
                            <p className="mt-2 text-sm text-muted-foreground">
                              {profissional.descricao}
                            </p>
                          )}

                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            <label className="inline-flex h-9 cursor-pointer items-center justify-center rounded-md border border-border px-3 text-xs font-medium transition hover:border-gold/50">
                              {atualizandoFotoId === profissional.id
                                ? "Processando..."
                                : profissional.fotoUrl
                                  ? "Trocar foto"
                                  : "Adicionar foto"}
                            </label>

                          </div>

                          {profissional.ativo && (
                            <label className="mt-3 flex max-w-sm cursor-pointer items-start gap-3 rounded-xl border border-border bg-background/40 p-3 text-sm">
                              <input
                                type="checkbox"
                                className="mt-1 h-4 w-4 shrink-0 accent-amber-500"
                                checked={profissional.agendamentoPublico}
                                disabled={alterandoPublicoId === profissional.id}
                                onChange={(event) =>
                                  void handleAlterarAgendamentoPublico(
                                    profissional,
                                    event.target.checked,
                                  )
                                }
                              />
                              <span className="min-w-0">
                                <span className="block font-medium">
                                  Aparece no agendamento online
                                </span>
                                <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                                  {profissional.agendamentoPublico
                                    ? "Clientes e visitantes podem escolher este profissional no site."
                                    : "Oculto no site. Agenda interna, agendamentos pela equipe e histórico continuam funcionando."}
                                  {profissional.usuario?.papel === "DONO" &&
                                    " Perfil da conta administrativa."}
                                </span>
                              </span>
                            </label>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <span className="rounded-md bg-gold-soft px-2.5 py-1 text-xs text-gold">
                          {profissional.ativo ? "Ativo" : "Inativo"}
                        </span>

                        {profissional.ativo && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={removendoProfissionalId === profissional.id}
                            onClick={() =>
                              void handleDesativarProfissional(profissional)
                            }
                            className="border-destructive/40 text-destructive hover:bg-destructive/10"
                          >
                            <Trash2 className="mr-2 h-4 w-4" />
                            {removendoProfissionalId === profissional.id
                              ? "Excluindo..."
                              : "Excluir"}
                          </Button>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}