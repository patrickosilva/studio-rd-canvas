import { Eyebrow } from "./primitives";
import { Reveal } from "./Reveal";

/**
 * Diferenciais reais do Studio RD — cada item corresponde a algo que já existe
 * no site/sistema (agendamento público, ritual com vapor, ambiente, assinatura
 * RD Black, fidelidade/histórico na conta do cliente e produtos à venda).
 */
const diferenciais = [
  {
    titulo: "Agendamento online",
    texto: "Escolha serviço, profissional e horário em poucos passos, sem precisar criar conta.",
  },
  {
    titulo: "Ritual com vapor",
    texto: "O atendimento é encerrado com um ritual de vapor que marca a experiência.",
  },
  {
    titulo: "Ambiente intimista",
    texto: "Preto, grafite e luz quente compõem um espaço pensado para o atendimento.",
  },
  {
    titulo: "Assinatura RD Black",
    texto: "Cortes inclusos e condições especiais em serviços e produtos selecionados.",
  },
  {
    titulo: "Fidelidade e histórico",
    texto: "Na sua conta, acompanhe pontos, recompensas, atendimentos anteriores e benefícios.",
  },
  {
    titulo: "Produtos para casa",
    texto: "Produtos selecionados para manter o visual entre uma visita e outra.",
  },
];

export function BenefitsSection() {
  return (
    <section
      id="diferenciais"
      aria-labelledby="diferenciais-titulo"
      className="border-y border-border bg-surface"
    >
      <div className="mx-auto max-w-7xl px-5 py-24 sm:px-6 lg:px-10 lg:py-32">
        <Reveal className="grid gap-6 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-7">
            <Eyebrow>Diferenciais</Eyebrow>
            <h2
              id="diferenciais-titulo"
              className="font-display-landing mt-7 text-[2.2rem] leading-[1.05] font-normal tracking-[-0.015em] text-foreground sm:text-5xl"
            >
              O padrão <em className="text-gold italic">Studio RD.</em>
            </h2>
          </div>
          <p className="max-w-sm text-[15px] leading-relaxed text-muted-foreground lg:col-span-4 lg:col-start-9">
            O que acompanha cada visita ao Studio RD, do agendamento ao acabamento final.
          </p>
        </Reveal>

        <Reveal delay={1}>
          <ol className="mt-16 grid gap-x-10 sm:grid-cols-2 lg:mt-20 lg:grid-cols-3">
            {diferenciais.map((item, index) => (
              <li
                key={item.titulo}
                className="group border-t border-gold/30 py-8 transition-colors duration-500 hover:border-gold lg:py-10"
              >
                <span className="font-display-landing block text-4xl leading-none font-light text-gold/80 lg:text-5xl">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <h3 className="font-display-landing mt-6 text-xl font-normal tracking-[-0.01em] text-foreground lg:text-2xl">
                  {item.titulo}
                </h3>
                <p className="mt-3 max-w-xs text-sm leading-relaxed text-muted-foreground">
                  {item.texto}
                </p>
              </li>
            ))}
          </ol>
        </Reveal>
      </div>
    </section>
  );
}
