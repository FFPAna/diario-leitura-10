# Diário de Leitura 10'

App para o projeto **10 Minutos a Ler** do Plano Nacional de Leitura. No momento de leitura escolhido pela escola, cada aluno lê o livro que quiser. No fim, regista em menos de 30 segundos:

- a página em que parou;
- como correu a leitura (de 1 a 5 estrelas);
- se quiser, uma frase.

A turma tem um mural comum, sem rankings. O professor acompanha a turma, recebe alertas pensados para conversar com o aluno (não para castigar), recomenda livros e modera o que os alunos escrevem.

- **Versão:** 1.0.0 · esquema de dados 1
- **Sem dependências externas:** um único `index.html`, sem bibliotecas, CDN, tipos de letra remotos nem analytics.
- **Público:** alunos do 5.º ao 12.º ano, professores e professores bibliotecários.

## Ficheiros

| Ficheiro | Para que serve |
|---|---|
| `index.html` | A app completa (HTML, CSS e JavaScript). Já inclui uma cópia do script do servidor, para o botão «Copiar script». |
| `sw.js` | Permite abrir a app sem Internet. Guarda apenas os ficheiros da app, nunca dados. |
| `apps-script.gs` | Servidor leve. É colado no Apps Script de uma Folha de Cálculo Google do professor. |
| `README.md` | Este guia. |

O repositório contém **apenas código e documentação**. Nunca coloque no GitHub dados de alunos, URLs de implantações, tokens, chaves de API nem listas de códigos.

## Modos de funcionamento

- **Modo C — Folha Google (principal).**
  - Cada aluno usa o seu dispositivo. A app guarda primeiro no dispositivo e envia depois para a folha do professor.
  - Se não houver rede, os registos ficam numa fila e são enviados quando a ligação voltar.
  - É um script e uma folha por professor, na conta institucional.
- **Modo A — dispositivo partilhado, sem Internet.** Vários perfis no mesmo computador ou tablet. O professor vê os dados no mesmo dispositivo.
- **Modo B — troca de ficheiros (emergência).** O aluno exporta um ficheiro JSON e o professor importa-o em *Mais › Importar ficheiros*.

## 1. Publicar no GitHub Pages (para quem nunca usou o GitHub)

1. Crie uma conta gratuita em <https://github.com> (de preferência com o e-mail da escola).
2. No canto superior direito, escolha **+ › New repository**.
   - **Repository name:** por exemplo `diario-leitura-10`.
   - Escolha **Public**.
   - Carregue em **Create repository**.
3. Na página do repositório, carregue em **uploading an existing file** (ou **Add file › Upload files**).
4. Arraste os ficheiros `index.html`, `sw.js`, `apps-script.gs` e `README.md`. No fim, carregue em **Commit changes**.
5. Vá a **Settings › Pages**.
   - Em **Build and deployment › Source**, escolha **Deploy from a branch**.
   - Em **Branch**, escolha `main` e a pasta `/ (root)`.
   - Carregue em **Save**.
6. Espere 1 ou 2 minutos e recarregue a página. Aparece o endereço da app, por exemplo:
   `https://o-seu-utilizador.github.io/diario-leitura-10/`
7. Abra esse endereço no telemóvel e no computador para confirmar que a app abre.

> Os nomes dos menus do GitHub podem mudar ligeiramente com o tempo. A app usa só caminhos relativos e funciona neste subcaminho.

## 2. Configurar a Folha Google (professor, cerca de 10 minutos)

A app tem um assistente com estes passos e o botão **Copiar script**.

1. Com a conta da escola, abra <https://sheets.new> e dê um nome à folha.
2. Na folha, abra **Extensões › Apps Script**.
   - Apague o código de exemplo.
   - Cole o conteúdo de `apps-script.gs` e guarde.
3. Volte à folha e recarregue a página. Aparece o menu **Diário de Leitura**.
4. Escolha **Diário de Leitura › Configurar (1.ª vez)** e autorize o script.
   - Se o Google avisar que a app não foi verificada: é o seu próprio script. Escolha **Avançadas** e depois a opção para continuar.
   - No fim aparece o **token de professor**. Guarde-o como uma palavra-passe.
5. No editor do Apps Script, abra **Implementar › Nova implementação** e configure:
   - na roda dentada, escolha **Aplicação Web**;
   - em **Executar como**, escolha **Eu**;
   - em **Quem tem acesso**, escolha **Qualquer pessoa**.
   
   Carregue em **Implementar** e copie o URL (termina em `/exec`).
6. **Teste o acesso anónimo:** abra o URL numa janela anónima do navegador.
   - Se vir `{"ok":true,...}`, está bem configurado.
   - Se lhe pedir para iniciar sessão, o acesso não está como «Qualquer pessoa». Veja a secção **Plano B**.
7. Na app, cole o URL e o token e carregue em **Testar ligação**. Depois:
   1. defina o PIN;
   2. crie a turma (ex.: `7B-2026`);
   3. gere os códigos e imprima a lista;
   4. escreva à mão o nome de cada aluno, no papel;
   5. copie o link de convite e partilhe-o com a turma (Classroom, e-mail, QR).

A folha fica com um separador por entidade: Turmas, Alunos, Livros, Estantes, Sessoes, Opinioes, Recomendacoes e Registo (erros técnicos, sem dados pessoais). Pode ser consultada como arquivo. **Não altere os cabeçalhos** e não partilhe a folha com alunos.

## 3. Atualizar

- **A app:** no GitHub, abra o repositório e use **Add file › Upload files**. Envie o novo `index.html` (e o `sw.js`, se tiver mudado) e faça **Commit changes**. Os dispositivos recebem a versão nova da próxima vez que abrirem a app com Internet.
- **O script:** em *Mais › Copiar script*, copie a versão que acompanha a app.
  1. Cole-a no editor do Apps Script e guarde.
  2. Abra **Implementar › Gerir implementações**.
  3. Carregue no lápis, escolha **Versão: Nova versão** e depois **Implementar**.
  
  **O URL mantém-se.** Não crie uma implementação nova, senão o link de convite deixa de funcionar.

## Plano B (se a escola não permitir acesso «Qualquer pessoa»)

Este plano não está implementado: deve ser decidido com a coordenação da escola.

| Alternativa | Vantagens | O que se perde |
|---|---|---|
| **B1.** Servir a app a partir do próprio Apps Script (HtmlService), com acesso «Qualquer pessoa no domínio da escola». | Sem CORS. Autenticação Google real (mais forte do que o código de 6 caracteres). | Os alunos precisam de conta institucional com sessão iniciada. O script tem acesso ao e-mail do aluno, o que vai contra a minimização de dados (seria preciso garantir que não é guardado). Não consigo confirmar que um Service Worker funcione dentro do HtmlService, por isso é provável que deixe de funcionar sem Internet. Deixa de usar o GitHub Pages. |
| **B2.** Pedir ao administrador da Consola Google que permita esta implantação. | Mantém tudo como está. | Depende da política da escola ou do agrupamento. |
| **B3.** Usar só o Modo A ou o Modo B. | Funciona já, sem servidor. | Não há mural partilhado entre dispositivos e o professor tem de importar ficheiros. |

## Privacidade (RGPD; utilizadores menores)

- **Não se pedem:** nome, e-mail, data de nascimento nem fotografias de pessoas. Cada aluno é identificado por uma **alcunha** e pelo código da turma.
- **Correspondência alcunha ↔ aluno:** fica com o professor, em papel.
- **Códigos dos alunos, PIN e token:** nunca ficam em claro. A app guarda PBKDF2-SHA-256 e o servidor guarda SHA-256 com um segredo aleatório.
  - Exceção: num dispositivo marcado como «só meu», o código do aluno fica guardado no próprio dispositivo, para não ter de o escrever sempre.
- **Fotografias de capas:** ficam só no dispositivo onde foram tiradas.
- **Catálogos online:** a Open Library (e a Google Books, se configurada) recebe apenas o título, o autor ou o ISBN pesquisado, mais o endereço IP do dispositivo. Para desligar os catálogos, mude `ONLINE_ENRICHMENT` para `false` no `index.html`.
- **Validação:** recomenda-se que o Encarregado de Proteção de Dados (EPD) do agrupamento valide a base legal e a informação a dar às famílias.

### Limites reais da proteção

- O PIN só impede o acesso casual a um dispositivo.
- Quem souber o código de um aluno (e tiver o link) pode escrever como esse aluno.
- Quem tiver o URL e o token de professor consegue ler os dados da turma.
- Os dados guardados no navegador não são cifrados.

## Licença sugerida

- **Para o código:** [EUPL-1.2](https://joinup.ec.europa.eu/collection/eupl), uma licença livre da União Europeia usada pela administração pública.
- **Alternativa mais simples:** MIT.
- **Para os textos e guias:** CC BY 4.0.

Para aplicar a licença, crie no repositório um ficheiro `LICENSE` com o texto da licença escolhida.
