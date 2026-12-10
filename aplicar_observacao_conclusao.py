#!/usr/bin/env python3
"""Instalação conservadora: observação interna opcional ao concluir atendimento.
Base: Studio RD TanStack Start, branch desenvolvimento-1.
Não aplica migrações nem altera banco. Faz backup antes da gravação.
"""
from pathlib import Path
from datetime import datetime
import shutil
import sys

ROOT = Path(__file__).resolve().parent
BACKEND = Path('src/lib/api/agendamento.functions.ts')
FRONTEND = Path('src/routes/funcionario.solicitacoes.tsx')


def trocar(texto: str, antigo: str, novo: str, identificacao: str, vezes: int = 1) -> str:
    n = texto.count(antigo)
    if n != vezes:
        raise RuntimeError(f'{identificacao}: esperadas {vezes} ocorrências, encontradas {n}. Nada alterado.')
    return texto.replace(antigo, novo)


def transformar_backend(original: str) -> str:
    # Recortar escopo da função evita afetar outros esquemas e fluxos.
    antes, sep, resto = original.partition('const concluirAgendamentoSchema = z.object({')
    if not sep:
        raise RuntimeError('Esquema de conclusão não encontrado.')
    esquema, sep2, depois = resto.partition('const corrigirServicoConcluidoSchema')
    if not sep2:
        raise RuntimeError('Limite do esquema de conclusão não encontrado.')
    esquema = trocar(
        esquema,
        '    .or(z.literal("")),\n',
        '    .or(z.literal("")),\n\n'
        '  observacaoAtendimento: z.string().trim().max(1000, "A observação do atendimento não pode passar de 1000 caracteres.").optional().or(z.literal("")),\n',
        'campo de observação do esquema'
    )
    original = antes + sep + esquema + sep2 + depois

    antes, sep, funcao = original.partition('export const funcionarioConcluirAgendamento =')
    if not sep:
        raise RuntimeError('Função de conclusão não encontrada.')
    funcao, sep2, depois = funcao.partition('\nexport const ')
    # Se esta função for a última, sep2 pode estar ausente.
    funcao = trocar(
        funcao,
        '            identificacaoPendente: true,\n',
        '            identificacaoPendente: true,\n            observacaoInterna: true,\n',
        'leitura da observação interna'
    )
    funcao = trocar(
        funcao,
        '      const formaPagamento =\n        data.formaPagamento as FormaPagamento;\n',
        '      const formaPagamento =\n        data.formaPagamento as FormaPagamento;\n\n'
        '      // Nota exclusiva da equipe, registrada no atendimento e NÃO no pagamento.\n'
        '      // Preserva eventuais observações internas anteriores.\n'
        '      const observacaoAtendimento = data.observacaoAtendimento?.trim();\n'
        '      const observacaoInternaConclusao = observacaoAtendimento\n'
        '        ? [\n'
        '            agendamento.observacaoInterna?.trim(),\n'
        '            `[Conclusão por ${usuario.id} em ${new Date().toISOString()}] ${observacaoAtendimento}`,\n'
        '          ].filter(Boolean).join("\\n")\n'
        '        : undefined;\n',
        'construção da observação interna'
    )
    funcao = trocar(
        funcao,
        '                status: "CONCLUIDO",\n                formaPagamento: "ASSINATURA",',
        '                status: "CONCLUIDO",\n                ...(observacaoInternaConclusao !== undefined\n                  ? { observacaoInterna: observacaoInternaConclusao }\n                  : {}),\n                formaPagamento: "ASSINATURA",',
        'salvamento em assinatura'
    )
    funcao = trocar(
        funcao,
        '            status: "CONCLUIDO",\n            formaPagamento,\n            valorPagoCentavos,',
        '            status: "CONCLUIDO",\n            ...(observacaoInternaConclusao !== undefined\n              ? { observacaoInterna: observacaoInternaConclusao }\n              : {}),\n            formaPagamento,\n            valorPagoCentavos,',
        'salvamento em pagamento comum'
    )
    return antes + sep + funcao + sep2 + depois


def transformar_frontend(original: str) -> str:
    texto = trocar(
        original,
        '  async function handleConcluir(solicitacao: Solicitacao) {',
        '  async function handleConcluir(solicitacao: Solicitacao, observacaoAtendimento: string) {',
        'assinatura da função de concluir'
    )
    texto = trocar(
        texto,
        '          observacaoPagamento:\n            formaPagamento === "ASSINATURA"',
        '          observacaoAtendimento,\n          observacaoPagamento:\n            formaPagamento === "ASSINATURA"',
        'envio da observação ao servidor'
    )
    texto = trocar(
        texto,
        '        onConcluir={() => {\n          if (agendamentoSelecionado) {\n            void handleConcluir(agendamentoSelecionado);',
        '        onConcluir={(observacaoAtendimento) => {\n          if (agendamentoSelecionado) {\n            void handleConcluir(agendamentoSelecionado, observacaoAtendimento);',
        'callback de conclusão na página'
    )
    texto = trocar(
        texto,
        '  onConcluir: () => void;',
        '  onConcluir: (observacaoAtendimento: string) => void;',
        'assinaturas de callbacks dos detalhes',
        vezes=2
    )
    texto = trocar(
        texto,
        '                <ConteudoDetalhes\n                  agendamento={agendamento}',
        '                <ConteudoDetalhes\n                  key={agendamento.id}\n                  agendamento={agendamento}',
        'reinicialização da nota no drawer'
    )
    texto = trocar(
        texto,
        '            <ConteudoDetalhes\n              agendamento={agendamento}',
        '            <ConteudoDetalhes\n              key={agendamento.id}\n              agendamento={agendamento}',
        'reinicialização da nota no modal desktop'
    )
    texto = trocar(
        texto,
        '  const processando = processandoId === agendamento.id;\n',
        '  const [observacaoAtendimento, setObservacaoAtendimento] = useState("");\n'
        '  const processando = processandoId === agendamento.id;\n',
        'estado da anotação no painel'
    )
    texto = trocar(
        texto,
        '            <Button\n              type="button"\n              disabled={processando}\n              onClick={onConcluir}\n',
        '            <div className="space-y-2">\n'
        '              <label htmlFor={`observacao-atendimento-${agendamento.id}`} className="text-xs uppercase tracking-widest text-muted-foreground">\n'
        '                Observação do barbeiro (opcional)\n'
        '              </label>\n'
        '              <textarea\n'
        '                id={`observacao-atendimento-${agendamento.id}`}\n'
        '                value={observacaoAtendimento}\n'
        '                onChange={(event) => setObservacaoAtendimento(event.target.value)}\n'
        '                maxLength={1000}\n'
        '                disabled={processando}\n'
        '                rows={3}\n'
        '                placeholder="Ex.: cliente preferiu acabamento mais baixo; observar na próxima visita."\n'
        '                className="min-h-24 w-full resize-y rounded-xl border border-input bg-background px-3 py-2 text-sm outline-none transition focus:border-gold disabled:opacity-60"\n'
        '              />\n'
        '              <p className="text-xs text-muted-foreground">Nota interna, visível apenas para a equipe. {observacaoAtendimento.length}/1000</p>\n'
        '            </div>\n\n'
        '            <Button\n'
        '              type="button"\n'
        '              disabled={processando}\n'
        '              onClick={() => onConcluir(observacaoAtendimento)}\n',
        'campo de observação na conclusão'
    )
    return texto


def main() -> None:
    arquivos = (BACKEND, FRONTEND)
    conteudos = {}
    for rel in arquivos:
        caminho = ROOT / rel
        if not caminho.is_file():
            raise RuntimeError(f'Arquivo não encontrado: {rel}. Execute na raiz do Studio RD.')
        conteudos[rel] = caminho.read_text(encoding='utf-8-sig')
    if 'observacaoAtendimento' in conteudos[BACKEND] or 'Observação do barbeiro (opcional)' in conteudos[FRONTEND]:
        raise RuntimeError('Parece já existir uma alteração de observação no projeto. Nada aplicado.')
    novos = {
        BACKEND: transformar_backend(conteudos[BACKEND]),
        FRONTEND: transformar_frontend(conteudos[FRONTEND]),
    }
    if any(novos[k] == conteudos[k] for k in arquivos):
        raise RuntimeError('Uma alteração não foi gerada. Nada aplicado.')
    backup = ROOT / f'.studio-rd-backup-obs-conclusao-{datetime.now():%Y%m%d-%H%M%S}'
    for rel in arquivos:
        destino = backup / rel
        destino.parent.mkdir(parents=True, exist_ok=True)
        destino.write_text(conteudos[rel], encoding='utf-8')
    for rel in arquivos:
        (ROOT / rel).write_text(novos[rel], encoding='utf-8')
    print('CORREÇÃO APLICADA: nota interna opcional na conclusão de serviços.')
    print('BACKUP:', backup)
    print('Valide: npm run typecheck; npm run build')
    print('Não precisa de migração do Prisma.')


if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        print('ABORTADO:', exc, file=sys.stderr)
        sys.exit(1)
