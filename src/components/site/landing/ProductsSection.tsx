import { Eyebrow } from "./primitives";
import { Reveal } from "./Reveal";

const produtos = [
  {
    nome: "Pomada modeladora",
    categoria: "Finalização",
    descricao: "Produto para modelar e manter o cabelo alinhado no dia a dia.",
  },
  {
    nome: "Balm para barba",
    categoria: "Barba",
    descricao: "Ajuda a hidratar, alinhar e reduzir o ressecamento da barba.",
  },
  {
    nome: "Óleo para barba",
    categoria: "Barba",
    descricao: "Finalização premium para brilho, maciez e acabamento.",
  },
  {
    nome: "Kit RD Black",
    categoria: "Combo",
    descricao: "Produtos selecionados para manter o visual em casa.",
  },
];

export function ProductsSection() {
  return (
    <section id="produtos" aria-labelledby="produtos-titulo">
      <div className="mx-auto grid max-w-7xl gap-12 px-5 py-24 sm:px-6 lg:grid-cols-12 lg:gap-10 lg:px-10 lg:py-32">
        <Reveal className="lg:col-span-4">
          <Eyebrow>Produtos</Eyebrow>
          <h2
            id="produtos-titulo"
            className="font-display-landing mt-7 text-[2rem] leading-[1.1] font-normal tracking-[-0.015em] text-foreground sm:text-4xl lg:text-[2.6rem]"
          >
            O cuidado continua <em className="text-gold italic">em casa.</em>
          </h2>
          <p className="mt-6 max-w-sm text-[15px] leading-relaxed text-muted-foreground">
            Conheça alguns dos produtos vendidos no Studio RD para manter o visual no dia a dia.
          </p>
        </Reveal>

        <Reveal delay={1} className="lg:col-span-7 lg:col-start-6">
          <ul className="grid gap-x-10 sm:grid-cols-2">
            {produtos.map((produto) => (
              <li key={produto.nome} className="border-t border-border py-7">
                <p className="text-[10px] uppercase tracking-[0.3em] text-gold">
                  {produto.categoria}
                </p>
                <h3 className="font-display-landing mt-3 text-xl font-normal tracking-[-0.01em] text-foreground">
                  {produto.nome}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  {produto.descricao}
                </p>
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </section>
  );
}
