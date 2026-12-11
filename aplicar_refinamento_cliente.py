from __future__ import annotations

from pathlib import Path
from datetime import datetime
import shutil
import sys

CAMINHO = Path('src/components/agenda/CorrecoesServicoPage.tsx')


def substituir_uma_vez(texto: str, antigo: str, novo: str, nome: str) -> str:
    ocorrencias = texto.count(antigo)
    if ocorrencias != 1:
        raise ValueError(f'{nome}: esperado 1 trecho, encontrados {ocorrencias}. Nenhuma alteração aplicada.')
    return texto.replace(antigo, novo, 1)


def principal() -> None:
    if not CAMINHO.is_file():
        raise ValueError('Execute na raiz do Studio RD. Arquivo CorrecoesServicoPage.tsx não encontrado.')

    original = CAMINHO.read_text(encoding='utf-8-sig')
    if 'clienteEdicaoDesbloqueado' in original:
        raise ValueError('Esta correção já parece aplicada. Nenhuma alteração realizada.')

    texto = original
    estado_busca = (
        '  const [clienteBuscaAberta, setClienteBuscaAberta] = useState(false);'
        if '  const [clienteBuscaAberta, setClienteBuscaAberta] = useState(false);' in texto
        else '  const [clienteBuscaAberta, setClienteBuscaAberta] =\n    useState(false);'
    )
    texto = substituir_uma_vez(
        texto, estado_busca,
        estado_busca + '\n  const [clienteEdicaoDesbloqueado, setClienteEdicaoDesbloqueado] = useState(false);',
        'Estado de edição do cliente',
    )
    texto = substituir_uma_vez(
        texto,
        '  const clienteSelecionado = useMemo(\n    () => dados.clientes.find((item) => item.id === clienteId) ?? null,\n    [dados.clientes, clienteId],\n  );',
        '  const clienteSelecionado = useMemo(\n    () => dados.clientes.find((item) => item.id === clienteId) ??\n      (modo === "editar" && atendimentoEditado?.cliente.id === clienteId\n        ? atendimentoEditado.cliente\n        : null),\n    [dados.clientes, clienteId, modo, atendimentoEditado],\n  );',
        'Cliente histórico fora da busca ativa',
    )
    texto = substituir_uma_vez(
        texto,
        '    setClienteBuscaAberta(false);\n    setProfissionalId("");',
        '    setClienteBuscaAberta(false);\n    setClienteEdicaoDesbloqueado(false);\n    setProfissionalId("");',
        'Limpeza do formulário',
    )
    texto = substituir_uma_vez(
        texto,
        '    setClienteBuscaAberta(false);\n    setProfissionalId(atendimento.profissional.id);',
        '    setClienteBuscaAberta(false);\n    setClienteEdicaoDesbloqueado(false);\n    setProfissionalId(atendimento.profissional.id);',
        'Abertura da edição com cliente fixo',
    )
    texto = substituir_uma_vez(
        texto,
        '                    onFocus={() => setClienteBuscaAberta(true)}\n                    onChange={(event) => {\n                      setClienteBusca(event.target.value);',
        '                    readOnly={modo === "editar" && !clienteEdicaoDesbloqueado}\n                    onFocus={() => {\n                      if (modo === "criar" || clienteEdicaoDesbloqueado) {\n                        setClienteBuscaAberta(true);\n                      }\n                    }}\n                    onChange={(event) => {\n                      if (modo === "editar" && !clienteEdicaoDesbloqueado) return;\n                      setClienteBusca(event.target.value);',
        'Bloqueio seguro da pesquisa durante edição',
    )
    texto = substituir_uma_vez(
        texto,
        '                    className="h-11 w-full rounded-xl border border-input bg-background pl-10 pr-3 text-sm outline-none transition focus:border-gold"',
        '                    className="h-11 w-full rounded-xl border border-input bg-background pl-10 pr-3 text-sm outline-none transition focus:border-gold read-only:cursor-default read-only:border-gold/30 read-only:bg-gold-soft/10"',
        'Estilo do cliente vinculado',
    )
    texto = substituir_uma_vez(
        texto,
        '                  {clienteBuscaAberta &&\n                    normalizarBusca(clienteBusca).length >= 2 && (',
        '                  {(modo === "criar" || clienteEdicaoDesbloqueado) &&\n                    clienteBuscaAberta &&\n                    normalizarBusca(clienteBusca).length >= 2 && (',
        'Dropdown apenas quando permitido',
    )
    texto = substituir_uma_vez(
        texto,
        '                {!clienteId &&\n                  normalizarBusca(clienteBusca).length < 2 && (',
        '                {modo === "editar" && atendimentoEditado && (\n                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background/40 px-3 py-3">\n                    <p className="min-w-0 text-xs leading-5 text-muted-foreground">\n                      {clienteEdicaoDesbloqueado\n                        ? "Selecione o novo cliente na busca. O histórico financeiro só será alterado quando você salvar o ajuste."\n                        : "Cliente vinculado a este atendimento. Para preservar a conferência, a troca deve ser solicitada explicitamente."}\n                    </p>\n                    <button\n                      type="button"\n                      onClick={() => {\n                        if (clienteEdicaoDesbloqueado) {\n                          setClienteId(atendimentoEditado.cliente.id);\n                          setClienteBusca(`${atendimentoEditado.cliente.nome} · ${atendimentoEditado.cliente.telefone || atendimentoEditado.cliente.email || "Sem contato"}`);\n                          setClienteEdicaoDesbloqueado(false);\n                        } else {\n                          setClienteEdicaoDesbloqueado(true);\n                          setClienteId("");\n                          setClienteBusca("");\n                        }\n                        setClienteBuscaAberta(false);\n                        setErro("");\n                      }}\n                      className="shrink-0 rounded-lg border border-gold/35 px-3 py-2 text-xs font-medium text-gold transition hover:bg-gold-soft"\n                    >\n                      {clienteEdicaoDesbloqueado ? "Manter cliente original" : "Trocar cliente"}\n                    </button>\n                  </div>\n                )}\n\n                {!clienteId &&\n                  (modo === "criar" || clienteEdicaoDesbloqueado) &&\n                  normalizarBusca(clienteBusca).length < 2 && (',
        'Troca de cliente explícita e reversível',
    )

    # Only write after all checks succeed.
    backup = CAMINHO.with_name(CAMINHO.name + '.backup-' + datetime.now().strftime('%Y%m%d-%H%M%S'))
    shutil.copy2(CAMINHO, backup)
    CAMINHO.write_text(texto, encoding='utf-8', newline='\n')
    print('Correção aplicada com sucesso.')
    print(f'Backup: {backup}')
    print('Valide: npm run typecheck; npm run build; git diff --check')


if __name__ == '__main__':
    try:
        principal()
    except (OSError, ValueError) as erro:
        print(f'NÃO APLICADO: {erro}', file=sys.stderr)
        sys.exit(1)
