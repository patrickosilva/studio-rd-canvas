import { createFileRoute, Link } from "@tanstack/react-router";

import { PageHeader } from "@/components/dashboard/Sidebar";
import { classeBotaoSecundario, classePagina } from "@/components/financeiro/ui";
import { PainelServicosExtras } from "@/components/relatorios/servicos-extras/PainelServicosExtras";

// "relatorios_": endereço dentro de Relatórios, sem alterar aquela página.
export const Route = createFileRoute("/admin/relatorios_/servicos-extras")({
  component: ServicosExtrasPage,
});

function ServicosExtrasPage() {
  return (
    <div className={classePagina}>
      <PageHeader
        title="Serviços Extras"
        subtitle="Quanto os serviços incluídos durante os atendimentos vendem, quem vende e quanto representam."
        actions={
          <Link to="/admin/relatorios" className={classeBotaoSecundario}>
            Ver relatórios
          </Link>
        }
      />
      <PainelServicosExtras />
    </div>
  );
}
