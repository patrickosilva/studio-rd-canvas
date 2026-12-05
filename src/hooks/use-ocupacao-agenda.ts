import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

/*
 * Ocupação da agenda de UM profissional em UM dia.
 *
 * Corrige a causa do "compartilhamento" de agendas na interface: antes, cada
 * tela guardava as indisponibilidades em um único estado e aplicava a
 * resposta que chegasse por último. Ao trocar de profissional, a grade do
 * novo profissional continuava mostrando (ou recebia depois) os horários
 * ocupados do anterior; e, em caso de erro, todos os horários apareciam
 * livres.
 *
 * Aqui o cache é separado por profissional + data (chave da consulta):
 * - a resposta de uma consulta só preenche a sua própria chave, então uma
 *   resposta atrasada de Richard nunca aparece na grade de Jhonattan;
 * - ao trocar de chave não há reaproveitamento dos dados anteriores
 *   (sem placeholder): a tela mostra "carregando" até ter os dados certos;
 * - erro é exposto separadamente e não vira "agenda livre".
 */

export const CHAVE_OCUPACAO_AGENDA = "agenda-ocupacao";

export type IntervaloOcupacao = {
  inicio: string | Date;
  fim: string | Date;
};

export function useOcupacaoAgenda<T extends IntervaloOcupacao>({
  escopo,
  profissionalId,
  data,
  buscar,
  habilitado = true,
}: {
  // Diferencia consultas com formatos distintos (pública x autenticada).
  escopo: string;
  profissionalId: string | null | undefined;
  data: string | null | undefined;
  buscar: (profissionalId: string, data: string) => Promise<T[]>;
  habilitado?: boolean;
}) {
  const queryClient = useQueryClient();
  const ativo = Boolean(habilitado && profissionalId && data);

  const consulta = useQuery({
    queryKey: [CHAVE_OCUPACAO_AGENDA, escopo, profissionalId ?? "", data ?? ""],
    queryFn: () => buscar(profissionalId as string, data as string),
    enabled: ativo,
    staleTime: 15_000,
    refetchOnWindowFocus: true,
    retry: 1,
  });

  const recarregar = useCallback(async () => {
    await queryClient.invalidateQueries({
      queryKey: [CHAVE_OCUPACAO_AGENDA, escopo],
    });
  }, [queryClient, escopo]);

  return {
    intervalos: (ativo ? consulta.data : undefined) ?? ([] as T[]),
    // Sem dados confirmados para ESTE profissional e dia.
    carregando: ativo && consulta.data === undefined && !consulta.isError,
    atualizando: ativo && consulta.isFetching,
    erro: ativo && consulta.isError && consulta.data === undefined,
    pronto: ativo && consulta.data !== undefined,
    recarregar,
  };
}

/** Invalida a ocupação em cache (após agendar, cancelar ou remarcar). */
export function useInvalidarOcupacaoAgenda() {
  const queryClient = useQueryClient();

  return useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: [CHAVE_OCUPACAO_AGENDA] });
  }, [queryClient]);
}
