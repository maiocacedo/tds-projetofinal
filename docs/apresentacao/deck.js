'use strict';

const deck = document.querySelector('#deck');
const slides = [...deck.querySelectorAll('.slide')];
const progress = deck.querySelector('progress');
const groups = [...deck.querySelectorAll('[role="radiogroup"]')];
let activeSlide = 1;

const notes = [
  'Apresente o problema de moradia compartilhada e a proposta do Nosso Teto.',
  'Explique como encontrar uma casa, dividir contas, organizar tarefas e combinar compras.',
  'Percorra a SPA, o proxy de desenvolvimento, a API e os bancos usados nos testes.',
  'Apresente as entregas por checkpoint e o processo de construção e revisão.',
  'Abra os arquivos de configuração e mostre o papel de cada um.',
  'Destaque cada domínio e nomeie suas entidades principais.',
  'Abra a pasta db/migration e percorra as treze versões do Flyway.',
  'Mostre os valores em BigDecimal, a reserva de 72 horas e a hierarquia de locks.',
  'Percorra Controller, Service, Repository, tratamento de erro e AppTime.',
  'Mostre o fluxo OAuth, o refresh rotativo e a cifragem do perfil.',
  'Explique escopos, permissões globais e autorização vinculada à casa.',
  'Demonstre a compatibilidade, a roda de tarefas e a divisão de despesas.',
  'Apresente os princípios, cores, estados e tipografia do design system.',
  'Interaja com o segmentado, checklist e contador.',
  'Mostre a entrada do app, a separação entre rotas, API, sessão e componentes.',
  'Mostre o token em memória, a renovação da sessão e os guards por estado.',
  'Apresente as quantidades da suíte da API, web e jornadas E2E.',
  'Mostre os três jobs e a configuração isolada do perfil E2E.',
  'Faça a ponte para o ensaio da coleção Postman.',
  'Recapitule arquitetura, implementação e qualidade.',
  'Abrir docs/apresentacao/video-2-testes-e-debug.md. Executar Postman e debugar mudança e divisão.',
  'Abrir docs/apresentacao/video-3-demonstracao.md. Percorrer os seis atos da demonstração.'
];

const notesPanel = document.querySelector('#presenter-notes');
const notesTitle = document.querySelector('#notes-title');
const notesContent = document.querySelector('#notes-content');

function renderNotes() {
  notesTitle.textContent = 'Slide ' + activeSlide + ' · ' + slides[activeSlide - 1].querySelector('h1,h2').textContent;
  notesContent.textContent = notes[activeSlide - 1];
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
  const slide = slides[next - 1];
  if (next !== activeSlide && slides[activeSlide - 1].contains(document.activeElement)) {
    deck.focus({ preventScroll: true });
  }
  activeSlide = next;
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
  slide.classList.remove('replay');
  void slide.offsetWidth;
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
