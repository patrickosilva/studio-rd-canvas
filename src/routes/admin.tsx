import {
  createFileRoute,
  getRouteApi,
  Outlet,
  redirect,
} from "@tanstack/react-router";
import {
  BarChart3,
  BadgePercent,
  Calendar,
  Contact,
  HandCoins,
  LineChart,
  Package,
  ReceiptText,
  CalendarX2,
  Crown,
  DollarSign,
  History,
  LayoutDashboard,
  Activity,
  PlugZap,
  Settings,
  Sparkles,
  TicketPercent,
  UsersRound,
  UserRound,
} from "lucide-react";
import { NotificadorNativo } from "@/components/notificacoes/NotificadorNativo";
import { DashboardShell } from "@/components/dashboard/Sidebar";

export const Route = createFileRoute("/admin")({
  beforeLoad: ({ context, location }) => {
    const { usuario } = context;

    // Visitante tentando acessar a área administrativa.
    if (!usuario) {
      throw redirect({
        to: "/login",
        search: {
          redirect: location.href,
        },
      });
    }

    // Cliente possui sua própria área.
    if (usuario.papel === "CLIENTE") {
      throw redirect({
        to: "/cliente",
      });
    }

    /*
     * A área operacional do funcionário ainda será criada.
     * Ele não pode acessar faturamento e relatórios administrativos.
     */
    if (usuario.papel === "FUNCIONARIO") {
      throw redirect({
        to: "/",
      });
    }

    // Somente DONO chega até aqui.
    if (usuario.papel !== "DONO") {
      throw redirect({
        to: "/",
      });
    }
  },

  head: () => ({
    meta: [
      {
        title: "Administração · Studio RD",
      },
    ],
  }),

  component: AdminLayout,
});

const rootRoute = getRouteApi("__root__");

const items = [
  {
    label: "Visão geral",
    to: "/admin",
    icon: LayoutDashboard,
  },
  {
    label: "Monitorar agenda",
    to: "/admin/agenda",
    icon: Calendar,
  },
  {
    label: "Ajustes",
    to: "/admin/correcoes",
    icon: History,
  },
  {
    label: "Bloqueios",
    to: "/admin/bloqueios",
    icon: CalendarX2,
  },
  {
    label: "Equipe",
    to: "/admin/equipe",
    icon: UsersRound,
  },
  {
    label: "Clientes",
    to: "/admin/clientes",
    icon: Contact,
  },
  {
    label: "Financeiro",
    to: "/admin/financeiro",
    icon: DollarSign,
  },
  {
    label: "Comissões e repasses",
    to: "/admin/repasses",
    icon: HandCoins,
  },
  {
    label: "Comissões",
    to: "/admin/comissoes",
    icon: BadgePercent,
  },
  {
    label: "Produtos e vendas",
    to: "/admin/produtos",
    icon: Package,
  },
  {
    label: "Despesas",
    to: "/admin/despesas",
    icon: ReceiptText,
  },
  {
    label: "LTV e CAC",
    to: "/admin/inteligencia",
    icon: LineChart,
  },
  {
    label: "Assinaturas",
    to: "/admin/assinaturas",
    icon: Crown,
  },
  {
    label: "Comercial",
    to: "/admin/comercial",
    icon: TicketPercent,
  },
  {
    label: "Relatórios",
    to: "/admin/relatorios",
    icon: BarChart3,
  },
  {
    label: "Serviços Extras",
    to: "/admin/relatorios/servicos-extras",
    icon: Sparkles,
  },
  {
    label: "Usuários",
    to: "/admin/usuarios",
    icon: UsersRound,
  },
  {
    label: "Saúde do sistema",
    to: "/admin/monitoramento",
    icon: Activity,
  },
  {
    label: "Conexões",
    to: "/admin/conexoes",
    icon: PlugZap,
  },
  {
    label: "Minha conta",
    to: "/admin/conta",
    icon: UserRound,
  },
  {
    label: "Configurações",
    to: "/admin/configuracoes",
    icon: Settings,
  },

];

function AdminLayout() {
  const { usuario } = rootRoute.useRouteContext();

  return (
    <DashboardShell
      items={items}
      title="Administração"
      user={{
        name: usuario?.nome ?? "Administrador",
        role: "Administrador",
      }}
    >
      <NotificadorNativo />
      <Outlet />
    </DashboardShell>
  );
}