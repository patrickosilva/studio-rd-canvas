import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";

import { PageHeader } from "@/components/dashboard/Sidebar";
import { classePagina } from "@/components/financeiro/ui";
import { ListaVendas } from "@/components/vendas/ListaVendas";
import { RegistrarVenda } from "@/components/vendas/RegistrarVenda";

export const Route = createFileRoute("/funcionario/vendas")({
  component: FuncionarioVendasPage,
});

/** Venda de produtos pelo barbeiro: sempre em nome do próprio perfil (validado no servidor). */
function FuncionarioVendasPage() {
  const [atualizacao, setAtualizacao] = useState(0);

  return (
    <div className={classePagina}>
      <PageHeader title="Vendas de produtos" subtitle="Registre produtos vendidos no atendimento. A venda fica em seu nome." />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <RegistrarVenda onRegistrada={() => setAtualizacao((n) => n + 1)} />
        <ListaVendas atualizacao={atualizacao} />
      </div>
    </div>
  );
}
