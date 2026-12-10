/* Controlador isolado do menu lateral desktop. */
(() => {
  const sidebar = document.getElementById('appSidebar');
  const itemsContainer = document.getElementById('navItemsContainer');
  const highlight = document.getElementById('navSlidingHighlight');
  const slidingBar = document.getElementById('navSlidingBar');
  if (!sidebar || !itemsContainer || !highlight || !slidingBar) {
    console.error('[navigation] Estrutura do menu lateral incompleta.');
    return;
  }

  const TABS = [
    { key: 'inicio', label: 'Início', view: 'overview' },
    { key: 'entradas', label: 'Entradas', view: 'income' },
    { key: 'despesas', label: 'Despesas', view: 'transactions' },
    { key: 'ajustes', label: 'Ajustes', view: 'connection' }
  ];
  const THEMES = {
    inicio: { background:'linear-gradient(90deg,rgba(23,40,61,.96),rgba(17,30,46,.85))', border:'rgba(56,189,248,.24)', shadow:'0 4px 22px rgba(2,132,199,.14)', bar:'#38bdf8', glow:'0 0 12px rgba(56,189,248,.95)', icon:'#7dd3fc' },
    entradas: { background:'linear-gradient(90deg,rgba(16,46,40,.96),rgba(13,33,32,.85))', border:'rgba(52,211,153,.24)', shadow:'0 4px 22px rgba(16,185,129,.12)', bar:'#34d399', glow:'0 0 12px rgba(52,211,153,.95)', icon:'#6ee7b7' },
    despesas: { background:'linear-gradient(90deg,rgba(52,34,24,.96),rgba(34,23,22,.85))', border:'rgba(251,191,36,.24)', shadow:'0 4px 22px rgba(245,158,11,.12)', bar:'#fbbf24', glow:'0 0 12px rgba(251,191,36,.95)', icon:'#fcd34d' },
    ajustes: { background:'linear-gradient(90deg,rgba(35,31,58,.96),rgba(23,22,40,.85))', border:'rgba(167,139,250,.24)', shadow:'0 4px 22px rgba(139,92,246,.12)', bar:'#a78bfa', glow:'0 0 12px rgba(167,139,250,.95)', icon:'#c4b5fd' }
  };
  const buttons = Array.from(itemsContainer.querySelectorAll('.menu-nav-btn[data-view]'));
  let activeView = 'overview';
  let resizeObserver;

  function setActive(view, animate = true) {
    const tab = TABS.find(item => item.view === view) || TABS.find(item => item.view === 'overview');
    const button = buttons.find(item => item.dataset.view === tab.view);
    if (!button) return;

    activeView = tab.view;
    const headerTitles = {
      overview: ['Visão geral', 'Resumo do mês e saúde financeira'],
      income: ['Entradas', 'Acompanhe seus recebimentos'],
      transactions: ['Despesas', 'Consulte e organize seus lançamentos'],
      connection: ['Ajustes', 'Configurações do aplicativo']
    };
    const [headerTitle, headerSubtitle] = headerTitles[tab.view] || headerTitles.overview;
    const titleElement = document.getElementById('pageTitle');
    const subtitleElement = document.getElementById('pageSubtitle');
    if (titleElement) titleElement.textContent = headerTitle;
    if (subtitleElement) subtitleElement.textContent = headerSubtitle;
    const theme = THEMES[tab.key];
    highlight.style.transition = animate ? '' : 'none';
    highlight.style.transform = `translateY(${button.offsetTop}px)`;
    highlight.style.height = `${button.offsetHeight}px`;
    highlight.style.background = theme.background;
    highlight.style.borderColor = theme.border;
    highlight.style.boxShadow = theme.shadow;
    slidingBar.style.background = theme.bar;
    slidingBar.style.boxShadow = theme.glow;
    button.style.setProperty('--menu-active-color', theme.icon);

    buttons.forEach(item => {
      const selected = item === button;
      item.classList.toggle('is-active', selected);
      item.setAttribute('aria-current', selected ? 'page' : 'false');
    });

    if (animate) {
      slidingBar.style.transform = 'translateY(-50%) scaleY(.65)';
      requestAnimationFrame(() => {
        window.setTimeout(() => {
          slidingBar.style.transform = 'translateY(-50%) scaleY(1)';
        }, 90);
      });
    } else {
      slidingBar.style.transform = 'translateY(-50%) scaleY(1)';
    }
  }

  buttons.forEach(button => {
    button.addEventListener('click', () => {
      const view = button.dataset.view;
      setActive(view);
      if (typeof window.switchView === 'function') {
        window.switchView(view);
      } else {
        console.error('[navigation] switchView ainda não está disponível.');
      }
    });
  });

  window.APP_NAV_TABS = TABS.map(({ key, view }) => ({ key, view }));
  window.selectMobileNav = index => {
    const tab = TABS[Number(index)];
    if (tab) setActive(tab.view, true);
  };
  window.selectDesktopNav = view => setActive(view, true);

  setActive('overview', false);
  if ('ResizeObserver' in window) {
    resizeObserver = new ResizeObserver(() => setActive(activeView, false));
    resizeObserver.observe(sidebar);
  }
  window.addEventListener('resize', () => setActive(activeView, false), { passive:true });
})();
