'use strict';

const deck = document.querySelector('#deck');
const slides = [...deck.querySelectorAll('.slide')];
const progress = deck.querySelector('progress');
const groups = [...deck.querySelectorAll('[role="radiogroup"]')];
let activeSlide = 1;
let outgoingSlide = null;

const notes = [
  { time:'0:20', speech:'“Este é o Nosso Teto, uma aplicação para aproximar pessoas e organizar a vida numa moradia compartilhada.” Apresente seu nome, o curso e o ano. Explique que o produto começa antes da mudança e continua no cotidiano da casa.', points:['Olhe para a câmera antes de começar.','Deixe a casinha assentar e conclua a frase antes de avançar.'], next:'Apresente a situação concreta que motivou o produto.' },
  { time:'0:30', speech:'“Encontrar uma casa compatível é só o começo. Depois é preciso combinar contas, tarefas e compras.” Relacione os quatro módulos com decisões reais dos moradores.', points:['Match compara hábitos e encaminha um pedido para votação.','Contas registra saldos e confirmações.','Tarefas organiza responsabilidades e ciclos.','Mercado compartilha compras e permite desfazer uma conclusão recente.'], next:'Mostre como as partes técnicas sustentam esse percurso.' },
  { time:'0:40', speech:'“A interface é uma SPA React. Em desenvolvimento, o Vite encaminha as chamadas à API Spring Boot. A API persiste em MySQL, enquanto os testes usam H2 em modo compatível com MySQL.”', points:['Aponte a direção das setas entre interface, proxy e API.','Flyway controla as mudanças do schema nos bancos.','O H2 dos testes é isolado e não representa o banco MySQL local.'], next:'Explique a evolução do projeto até esta entrega.' },
  { time:'0:30', speech:'“O projeto evoluiu do domínio inicial para a API, depois para segurança e integração contínua, até a aplicação full-stack com jornadas E2E.” Explique o ciclo de construir, testar e revisar cada etapa.', points:['Resuma CP1, CP2, CP3 e entrega final em uma frase cada.','Mencione revisão independente sem entrar no detalhe do fluxo de agentes.'], next:'Mostre os arquivos que definem essa execução.' },
  { time:'0:55', speech:'“A configuração divide responsabilidades. O pom define a construção Java e os perfis. application.properties reúne a configuração da API. O workflow declara as verificações automatizadas. O Vite configura o proxy local, e o nvmrc fixa a versão do Node.”', points:['Abrir pom.xml e destacar dependências e profile e2e.','Mostrar application.properties sem revelar segredos.','Mostrar .github/workflows/ci.yml, vite.config.ts e .nvmrc.','Trocar para a IDE com naturalidade.'], next:'Use o modelo de dados para mostrar as áreas do domínio.' },
  { time:'0:40', speech:'“As 18 entidades JPA se organizam em acesso, casa e match, convivência, pontos e histórico.” Nomeie cada grupo e explique a ligação principal sem ler todas as tabelas.', points:['Acesso inclui User, UserProfile, Permission, RefreshToken e PasswordResetToken.','Casa e Match inclui House, MatchRequest, MatchVote e processos de remoção.','Convivência inclui despesas, parcelas, votos, tarefas, trocas e mercado.','Pontos e histórico mantêm ledger e residência. Selecione os domínios para destacar o mapa.'], next:'Acompanhe a evolução do schema pelas migrations.' },
  { time:'0:35', speech:'“O Flyway aplica treze versões ordenadas. O Hibernate valida o modelo em relação às tabelas criadas pelas migrations.”', points:['Percorrer V1 a V13 em grupos.','Indicar que mudanças de despesas, tarefas e mercado foram acrescidas sem editar o histórico anterior.','Relacionar a mesma sequência com MySQL 8 e H2 em modo MySQL.'], next:'Passe das tabelas às invariantes que protegem operações simultâneas.' },
  { time:'0:45', speech:'“Valores monetários são calculados com BigDecimal e gravados como DECIMAL(10,2), sempre com duas casas. Uma mudança pode reservar uma vaga por 72 horas sem retirar o morador da casa atual. Nas operações concorrentes, os locks seguem uma ordem canônica.”', points:['Abrir ExpenseService para apontar o cálculo e o fechamento dos centavos.','Em MatchService, mostrar reserva UTC e confirmação transacional.','Explique que a ordenação de locks reduz deadlocks e evita perder a administração da casa.','Não confunda a primeira entrada, que abre boas-vindas, com a mudança entre casas.'], next:'Agora percorra uma chamada HTTP dentro da API.' },
  { time:'0:35', speech:'“O controller traduz HTTP para uma operação do serviço. O serviço aplica regras de negócio e consulta repositórios JPA. O handler central converte exceções em respostas HTTP. AppTime concentra as decisões temporais.”', points:['Abrir um método no controller, seguir para o serviço e para o repositório.','Mostrar GlobalExceptionHandler e AppTime.','São Paulo orienta calendários locais, enquanto instantes da reserva usam UTC.'], next:'Em seguida, mostre a identidade e a proteção da sessão.' },
  { time:'0:55', speech:'“O client público da SPA recebe um JWT de curta duração. O refresh é opaco, rotativo e guardado em cookie HttpOnly. A API detecta reutilização de um token já consumido. Dados sensíveis da ficha recebem AES-256-GCM.”', points:['Abrir TokenController e RefreshTokenService.','Explicar o client nosso-teto-web sem expor valores secretos.','Distinguir access token em memória de refresh token em cookie.','Citar o profile basic-security como alternativa de autenticação disponível.'], next:'A autenticação identifica a pessoa. As permissões decidem quais ações ela pode realizar.' },
  { time:'0:40', speech:'“A autorização combina permissão do módulo, escopo read ou write e vínculo com a casa. Admin de casa e admin de plataforma são papéis diferentes.”', points:['Relacionar os nove segmentos da tela de administração às nove permissões.','Mostrar HouseAccessValidator e a proteção contra remover o último administrador.','Na administração global, o próprio ROLE_ADMIN_USERS não pode ser retirado da própria conta.','Alterações de permissão revogam refresh tokens existentes.'], next:'Aplique esses limites às regras centrais do produto.' },
  { time:'0:45', speech:'“O match calcula cinco critérios e apresenta compatibilidade em incrementos de cinco. A roda de tarefas considera a entrada dos moradores e pode aceitar trocas. Divisões financeiras podem usar reais ou percentuais, mas só entram em vigor após votação.”', points:['Nomear orçamento, pets, tabagismo, organização e visitas.','Mostrar a ordem por joined_at e as trocas temporárias.','Explicar que centavos restantes são atribuídos de forma determinística.'], next:'Mostre como a linguagem visual dá retorno sobre essas ações.' },
  { time:'0:35', speech:'“O design system usa cor com função, prioriza o que exige ação, evita ranking de moradores, usa movimento com propósito e mantém contraste e áreas de toque.”', points:['Apontar fundo branco puro, superfície, tinta e tomate.','Mostrar cores de estado como pares de fundo e texto.','Citar Bricolage Grotesque e alvos de toque de pelo menos 44 pixels.'], next:'Demonstre o movimento diretamente nos componentes.' },
  { time:'0:45', speech:'“O segmentado desloca um indicador elástico. O checklist desenha o check e o risco. O contador aceita digitação e botões.” Demonstre cada interação e, se necessário, use o controle de repetir animação para mostrar novamente o efeito do slide.', points:['Selecione a próxima tarefa e volte.','Marque e desmarque o checklist.','Digite outra quantidade e ajuste com os botões.','A preferência de movimento reduzido remove as animações sem esconder os estados.'], next:'Saia do playground e mostre como o aplicativo real é organizado.' },
  { time:'0:45', speech:'“As rotas da SPA chamam clientes e hooks da API. A sessão centraliza a autenticação, e os componentes reutilizáveis formam as telas. O MSW é ativado somente em desenvolvimento quando explicitamente solicitado.”', points:['Mostrar web/src/main.tsx e a importação dinâmica dos mocks.','Passar por routes, api, auth e components.','O MSW fica fora do bundle de produção.'], next:'Explique como sessão e permissões mudam a navegação.' },
  { time:'0:40', speech:'“O token fica em memória. A renovação single-flight evita múltiplas tentativas simultâneas e a época da sessão impede respostas antigas de restaurarem um estado encerrado.”', points:['Abrir apiClient.ts.','Mostrar guards.tsx e paths.ts.','Percorrer visitante, onboarding, boas-vindas, morador ou admin e Sem acesso.'], next:'Mostre como verificamos esses fluxos.' },
  { time:'0:35', speech:'“A pirâmide combina testes unitários e de integração da API, testes do frontend e jornadas automatizadas no navegador contra API real.”', points:['Apresentar 784 testes da API, 336 testes web em 15 arquivos e seis caminhos E2E.','A suíte de autorização cobre as 61 rotas da API.','Os números são resultados da ponta F13 verificada.'], next:'Conecte a suíte às verificações da integração contínua.' },
  { time:'0:35', speech:'“A integração contínua separa API, frontend e E2E. O perfil -Pe2e isola a configuração de H2 e não faz parte do JAR padrão.”', points:['Mostrar build com JaCoCo e Checkstyle.','Mostrar o job web e o job e2e.','A medição registrada indicou cerca de 95% de cobertura, gate atendido e zero violações Checkstyle.'], next:'A coleção Postman complementa os testes automatizados.' },
  { time:'0:25', speech:'“A coleção organiza 74 requisições em nove pastas. Elas percorrem 63 rotas distintas porque algumas rotas são repetidas para outros atores e estados.”', points:['Apontar o roteiro por estado e a ordem de preparação.','Os resultados 401, 403 e 400 intencionais demonstram os limites de autorização e de entrada.'], next:'Feche a primeira gravação recapitulando o sistema.' },
  { time:'0:25', speech:'“Vimos como o sistema conecta arquitetura, regras de convivência, segurança e qualidade. A próxima gravação percorre a coleção e investiga dois fluxos críticos.”', points:['Deixe os três itens do checklist terminarem a animação.','Finalize o Vídeo 1 aqui.'], next:'Interrompa a gravação e inicie o ensaio do Vídeo 2.' },
  { time:'Vídeo 2', speech:'Apoio do roteiro de testes e debug. A sessão completa está em docs/apresentacao/video-2-testes-e-debug.md.', points:['Use H2 novo na porta definida pelo roteiro.','Execute as requisições na ordem por estado.','Demonstre no debugger a reserva de mudança em MatchService e a divisão customizada em ExpenseService.'], next:'Depois dos testes, demonstre a jornada do sistema real.' },
  { time:'Vídeo 3', speech:'Apoio do roteiro de demonstração. Use docs/apresentacao/demo/seed.mjs video3 para preparar a base H2 e siga os seis atos cobertos por web/e2e/golden-paths.spec.ts (GP1–GP6) para a jornada completa.', points:['Mostre público e acesso.','Demonstre match, contas, tarefas, mercado, administração e perda de permissão.','Confirme no navegador as respostas reais da API.'], next:'Encerre a apresentação.' }
];

const notesPanel = document.querySelector('#presenter-notes');
const notesTitle = document.querySelector('#notes-title');
const notesContent = document.querySelector('#notes-content');

function renderNotes() {
  notesTitle.textContent = 'Slide ' + activeSlide + ' · ' + slides[activeSlide - 1].querySelector('h1,h2').textContent;
  const note = notes[activeSlide - 1];
  notesContent.replaceChildren();
  const speech = document.createElement('p');
  speech.className = 'notes-speech';
  speech.textContent = note.speech;
  const points = document.createElement('ul');
  for (const point of note.points) {
    const item = document.createElement('li');
    item.textContent = point;
    points.append(item);
  }
  const next = document.createElement('p');
  next.className = 'notes-next';
  next.textContent = 'Gancho: ' + note.next;
  notesContent.append(speech, points, next);
}

function toggleNotes(force) {
  const open = typeof force === 'boolean' ? force : notesPanel.hidden;
  notesPanel.hidden = !open;
  if (open) renderNotes();
}

function moveIndicator(group) {
  if (!group.offsetWidth) return;
  const button = group.querySelector('[aria-checked="true"]');
  const indicator = group.querySelector('.nt-ind');
  indicator.style.left = button.offsetLeft + 'px';
  indicator.style.width = button.offsetWidth + 'px';
}

function showSlide(number) {
  if (!Number.isInteger(number)) return;
  const next = Math.max(1, Math.min(slides.length, number));
  const previous = activeSlide;
  const slide = slides[next - 1];
  const sectionStarts = [3, 6, 9, 13, 17, 21, 22];
  const changesSection = next !== previous && sectionStarts.some(start =>
    Math.min(previous, next) < start && Math.max(previous, next) >= start
  );
  outgoingSlide?.remove();
  outgoingSlide = null;
  if (changesSection && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    outgoingSlide = slides[previous - 1].cloneNode(true);
    outgoingSlide.removeAttribute('id');
    outgoingSlide.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'));
    outgoingSlide.setAttribute('aria-hidden', 'true');
    outgoingSlide.inert = true;
    outgoingSlide.classList.remove('entering', 'replay');
    outgoingSlide.classList.add('slingshot-out');
    outgoingSlide.dataset.direction = next > previous ? 'forward' : 'backward';
    deck.insertBefore(outgoingSlide, slide);
    const clone = outgoingSlide;
    clone.addEventListener('animationend', event => {
      if (event.target === clone) {
        clone.remove();
        if (outgoingSlide === clone) outgoingSlide = null;
      }
    });
  }
  if (next !== activeSlide && slides[activeSlide - 1].contains(document.activeElement)) {
    deck.focus({ preventScroll: true });
  }
  activeSlide = next;
  slide.dataset.direction = next >= previous ? 'forward' : 'backward';
  slide.dataset.transition = changesSection ? 'slingshot' : [1, 20, 21, 22].includes(next) ? 'chapter' :
    [3, 4, 7, 9, 17, 18].includes(next) ? 'rise' : 'glide';
  slide.classList.remove('entering');
  void slide.offsetWidth;
  slide.classList.add('entering');
  slides.forEach(item => { item.hidden = item !== slide; });
  progress.value = next;
  document.querySelector('#slide-index').value = String(next);
  const fragment = '#slide-' + next;
  if (location.hash !== fragment) history.replaceState(null, '', fragment);
  const title = slide.querySelector('h1,h2').textContent;
  document.title = title + ' · Nosso Teto';
  document.querySelector('#announcement').textContent = 'Slide ' + next + ' de ' + slides.length + '. ' + title;
  slide.querySelectorAll('[role="radiogroup"]').forEach(moveIndicator);
  document.dispatchEvent(new CustomEvent('nosso-teto:slide', { detail: { slide: next } }));
  if (!notesPanel.hidden) renderNotes();
}

function replaySlide() {
  const slide = slides[activeSlide - 1];
  slide.classList.remove('entering');
  slide.classList.remove('replay');
  void slide.offsetWidth;
  slide.classList.add('entering');
  slide.classList.add('replay');
}

function pop(element) {
  element.dataset.pop = element.dataset.pop === 'a' ? 'b' : 'a';
}

for (const group of groups) {
  const options = [...group.querySelectorAll('[role="radio"]')];
  function select(index, animate) {
    options.forEach((option, i) => {
      option.tabIndex = i === index ? 0 : -1;
      option.setAttribute('aria-checked', String(i === index));
    });
    const slide = group.closest('.slide');
    if (slide.dataset.slide === '6') {
      slide.querySelectorAll('[data-domain]').forEach((domain, i) => domain.toggleAttribute('data-active', i === index));
    } else {
      document.querySelector('#period-text').textContent = index ? 'Tarefa da próxima semana' : 'Tarefa desta semana';
      document.querySelector('#task-text').textContent = index ? 'Separar a reciclagem' : 'Limpar a cozinha';
      document.querySelector('#demo-check').checked = completed[index];
    }
    moveIndicator(group);
    if (animate) pop(group.querySelector('.nt-ind'));
  }
  const completed = [false, false];
  const checkbox = group.closest('.slide').querySelector('input[type="checkbox"]');
  checkbox?.addEventListener('change', () => {
    completed[options.findIndex(option => option.tabIndex === 0)] = checkbox.checked;
  });
  options.forEach((option, i) => {
    option.addEventListener('click', () => select(i, true));
    option.addEventListener('keydown', event => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const keys = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };
      let next;
      if (Object.hasOwn(keys, event.key)) next = (i + keys[event.key] + options.length) % options.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = options.length - 1;
      else return;
      event.preventDefault();
      select(next, true);
      options[next].focus();
    });
  });
  select(0, false);
}
new ResizeObserver(() => groups.forEach(moveIndicator)).observe(deck);
document.fonts.ready.then(() => groups.forEach(moveIndicator));

const quantity = document.querySelector('#quantity');
let previous = quantity.valueAsNumber;
function changeQuantity(number) {
  const value = Number.isFinite(number) ? Math.max(1, Math.min(9, Math.round(number))) : previous;
  quantity.value = String(value);
  if (value !== previous) pop(quantity);
  previous = value;
}
quantity.addEventListener('input', () => {
  if (quantity.validity.valid && Number.isFinite(quantity.valueAsNumber)) {
    changeQuantity(quantity.valueAsNumber);
  }
});
quantity.addEventListener('change', () => changeQuantity(quantity.valueAsNumber));
quantity.addEventListener('blur', () => changeQuantity(quantity.valueAsNumber));
quantity.previousElementSibling.addEventListener('click', () => changeQuantity(previous - 1));
quantity.nextElementSibling.addEventListener('click', () => changeQuantity(previous + 1));

document.querySelector('#slide-index').addEventListener('change', event => {
  const number = Number(event.currentTarget.value);
  if (Number.isInteger(number)) showSlide(number);
  else event.currentTarget.value = String(activeSlide);
});
document.querySelector('#replay').addEventListener('click', replaySlide);

document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
      event.target.closest?.('button, input, select, textarea, a, [contenteditable="true"]')) return;
  const key = event.key.toLowerCase();
  if (!['arrowleft','arrowright',' ','f','p'].includes(key)) return;
  event.preventDefault();
  if (event.repeat) return;
  if (key === 'p') toggleNotes();
  else if (key === 'f') {
    const change = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    change.catch(() => { /* A janela do deck continua navegável. */ });
  } else showSlide(activeSlide + (key === 'arrowleft' ? -1 : 1));
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !notesPanel.hidden) toggleNotes(false);
});

window.addEventListener('hashchange', () => {
  const match = location.hash.match(/^#slide-(\d+)$/);
  if (match) showSlide(Number(match[1]));
});

const initialSlide = Number(location.hash.match(/^#slide-(\d+)$/)?.[1] ?? 1);
showSlide(initialSlide);
