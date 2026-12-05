import { createFileRoute } from "@tanstack/react-router";

import { LegalDocumentPage } from "@/components/legal/LegalDocumentPage";
import {
  POLITICA_PRIVACIDADE_VERSAO,
  PRIVACIDADE_CONTATO_PADRAO,
} from "@/lib/legal.constants";

export const Route = createFileRoute("/privacidade")({
  component: PrivacidadePage,
});

function PrivacidadePage() {
  return (
    <LegalDocumentPage
      titulo="Política de Privacidade"
      versao={POLITICA_PRIVACIDADE_VERSAO}
    >
      <section>
        <h2>1. Objetivo</h2>
        <p>
          Esta Política explica de forma transparente quais dados
          pessoais são tratados pelo Studio RD Black, para quais
          finalidades e quais controles são oferecidos ao usuário.
        </p>
      </section>

      <section>
        <h2>2. Dados tratados</h2>
        <p>Conforme as funcionalidades utilizadas, podemos tratar:</p>
        <ul>
          <li>nome;</li>
          <li>e-mail;</li>
          <li>telefone;</li>
          <li>
            CPF, armazenado criptografado e exibido de forma mascarada,
            coletado para identificação do cliente e para procedimentos
            fiscais, como a emissão de nota fiscal;
          </li>
          <li>como o cliente conheceu a barbearia, quando informado;</li>
          <li>
            registro de quem realizou o cadastro, quando ele for feito pela
            equipe da barbearia (administrador ou barbeiro);
          </li>
          <li>compras de produtos realizadas na barbearia;</li>
          <li>credenciais protegidas por hash quando houver senha;</li>
          <li>identificador de provedor externo quando o usuário conectar o Google;</li>
          <li>agendamentos, histórico de serviços e informações operacionais relacionadas;</li>
          <li>
            no agendamento online sem conta: somente nome completo, CPF e
            telefone, sem e-mail e sem senha;
          </li>
          <li>informações de pagamento registradas no sistema, sem armazenamento de dados completos de cartão;</li>
          <li>assinaturas, benefícios, vouchers, descontos e fidelidade quando essas funções forem utilizadas;</li>
          <li>registros técnicos estritamente necessários à segurança, autenticação e prevenção de abuso.</li>
        </ul>
      </section>

      <section>
        <h2>3. Finalidades</h2>
        <p>Os dados são utilizados para finalidades compatíveis com o serviço, como:</p>
        <ul>
          <li>criar e manter a conta;</li>
          <li>autenticar o usuário e proteger sessões;</li>
          <li>permitir agendamentos e atendimento pela barbearia;</li>
          <li>administrar assinaturas, benefícios e histórico;</li>
          <li>
            identificar o cliente com segurança, evitar cadastros duplicados
            e realizar procedimentos fiscais, como a emissão de nota fiscal
            (finalidade do CPF);
          </li>
          <li>
            gerar indicadores internos de gestão, como valor do cliente ao
            longo do tempo e custo de aquisição, usando apenas dados já
            registrados no sistema;
          </li>
          <li>enviar comunicações transacionais relacionadas ao serviço;</li>
          <li>cumprir obrigações legais e regulatórias aplicáveis;</li>
          <li>prevenir fraude, abuso e acessos não autorizados.</li>
        </ul>
      </section>

      <section>
        <h2>4. Minimização</h2>
        <p>
          O Studio RD procura limitar a coleta ao necessário para cada
          finalidade. Não utilizamos senha em texto aberto e não
          armazenamos a senha da Conta Google. O CPF não é usado como
          senha nem como forma de login; o valor completo fica restrito à
          administração e cada consulta ao CPF completo é registrada.
          Quando a equipe cadastra um cliente, ela não define nem tem
          acesso à senha: o próprio cliente ativa o acesso comprovando a
          posse do e-mail.
        </p>
        <p>
          No agendamento online sem conta, nome, CPF e telefone servem
          apenas para identificar a reserva, falar com o cliente sobre o
          atendimento e para procedimentos fiscais. Esses dados não criam
          login, não dão acesso a histórico, assinaturas ou outros
          agendamentos e não são exibidos de volta no site. Se os dados
          informados não conferirem com um cadastro existente, o cadastro
          não é alterado e a equipe confere a identidade no atendimento. O
          link de gestão entregue ao final do agendamento dá acesso apenas
          àquele agendamento e expira no horário marcado.
        </p>
      </section>

      <section>
        <h2>5. Compartilhamentos e fornecedores</h2>
        <p>
          Para operar o serviço, determinados dados podem ser tratados
          por fornecedores de infraestrutura e comunicação, incluindo
          hospedagem, banco de dados, envio de e-mail e autenticação
          externa. Esses fornecedores são utilizados apenas conforme a
          finalidade necessária ao serviço.
        </p>
      </section>

      <section>
        <h2>6. Retenção</h2>
        <p>
          Os dados são mantidos pelo período necessário às finalidades
          informadas, às obrigações aplicáveis e à segurança do serviço.
          Sessões e tokens possuem expiração própria. Prazos específicos
          de retenção serão documentados e revisados na política interna
          da V1.5.
        </p>
      </section>

      <section>
        <h2>7. Direitos do titular</h2>
        <p>
          O titular pode solicitar informações e exercer os direitos
          previstos na legislação aplicável, incluindo confirmação,
          acesso, correção e, quando cabível, eliminação ou outras
          providências relacionadas aos seus dados.
        </p>
      </section>

      <section>
        <h2>8. Segurança</h2>
        <p>
          Aplicamos controles de autenticação, autorização, expiração de
          sessões, proteção de credenciais e medidas de monitoramento
          para reduzir riscos de acesso não autorizado e abuso.
        </p>
      </section>

      <section>
        <h2>9. Contato de privacidade</h2>
        <p>
          Solicitações relacionadas a privacidade podem ser encaminhadas
          para <strong>{PRIVACIDADE_CONTATO_PADRAO}</strong>.
        </p>
      </section>
    </LegalDocumentPage>
  );
}
