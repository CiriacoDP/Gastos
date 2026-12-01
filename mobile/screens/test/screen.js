(function(){const root=document.getElementById('settingsTest');if(!root||root.dataset.screenReady==='true')return;root.dataset.screenReady='true';

    (function (root) {
      const scrollContainer = root.querySelector('#settingsTestScrollContainer');
      const topHeader = root.querySelector('#settingsTestTopHeader');
      const navBar = root.querySelector('#settingsTestNavBar');
      const largeTitle = root.querySelector('#settingsTestLargeTitle');
      const compactTitle = root.querySelector('#settingsTestCompactTitle');
      const toggleScrollBtn = root.querySelector('#settingsTestToggleScrollBtn');
      const backBtn = root.querySelector('#settingsTestBackBtn');

      const openCodeBtn = root.querySelector('#settingsTestOpenCodeBtn');
      const closeCodeBtn = root.querySelector('#settingsTestCloseCodeBtn');
      const codeModal = root.querySelector('#settingsTestCodeModal');
      const codeViewer = root.querySelector('#settingsTestCodeViewer');
      const copyCodeBtn = root.querySelector('#settingsTestCopyCodeBtn');
      const copyFeedback = root.querySelector('#settingsTestCopyFeedback');
      const tabButtons = root.querySelectorAll('.code-tab-btn');

      // Trechos de código para visualização e cópia
      const snippets = {
        html: `<section class="view settings-detail-screen" id="settingsTest">
  <div class="view-heading settings-test-heading">
    <button type="button" class="settings-back-button" data-settings-back aria-label="Voltar para Configurações">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
        <path d="M15 18l-6-6 6-6" />
      </svg>
    </button>
    <h2 aria-hidden="true">Teste</h2>
  </div>
  <div class="settings-test-content">
    <h1 class="settings-test-large-title">Teste</h1>
  </div>
</section>`,

        css: `.ios-nav-bar {
  position: sticky;
  top: 0;
  z-index: 40;
  height: 44px;
  min-height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  transition: background-color 0.22s ease, backdrop-filter 0.22s ease;
}

.ios-nav-bar.is-scrolled {
  background: rgba(18, 20, 24, 0.72);
  -webkit-backdrop-filter: blur(20px) saturate(180%);
  backdrop-filter: blur(20px) saturate(180%);
  border-bottom: 0.5px solid rgba(255, 255, 255, 0.14);
}

.settings-back-button {
  position: absolute;
  left: 6px;
  color: #0a84ff;
  font-size: 17px;
  font-weight: 400;
}

.settings-test-large-title {
  font-size: 34px;
  line-height: 1.12;
  font-weight: 700;
  letter-spacing: -0.03em;
}`,

        js: `function updateSettingsTestHeader(container, navBar, largeTitle, compactTitle) {
  if (!container || !navBar || !largeTitle || !compactTitle) return;

  const scrollTop = container.scrollTop;
  const scrolled = scrollTop > 14;
  navBar.classList.toggle('is-scrolled', scrolled);

  const navRect = navBar.getBoundingClientRect();
  const titleRect = largeTitle.getBoundingClientRect();
  const distance = navRect.bottom - titleRect.top;
  const progress = Math.max(0, Math.min(1, distance / 34));

  compactTitle.style.opacity = String(progress);
  compactTitle.style.transform = \`translateY(\${((1 - progress) * 6).toFixed(2)}px)\`;

  largeTitle.style.opacity = String(Math.max(0, 1 - progress * 1.15));
  largeTitle.style.transform = \`translateY(\${(progress * -4).toFixed(2)}px)\`;
}`
      };

      let activeTab = 'html';

      function renderSnippet() {
        codeViewer.textContent = snippets[activeTab] || '';
        tabButtons.forEach((btn) => {
          const isSelected = btn.dataset.tab === activeTab;
          btn.className = isSelected
            ? 'code-tab-btn px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0a84ff] text-white cursor-pointer'
            : 'code-tab-btn px-3 py-1.5 rounded-lg text-xs font-medium bg-white/10 text-slate-300 hover:bg-white/15 cursor-pointer';
        });
      }

      // Atualiza o estado de rolagem e transição dos títulos dentro do container
      function syncScrollState() {
        try {
          const scrollTop = scrollContainer.scrollTop;
          const scrolled = scrollTop > 14;
          if (topHeader) {
            topHeader.classList.toggle('is-scrolled', scrolled);
          }
          navBar.classList.toggle('is-scrolled', scrolled);

          const navRect = navBar.getBoundingClientRect();
          const titleRect = largeTitle.getBoundingClientRect();
          const distance = navRect.bottom - titleRect.top;
          const progress = scrolled ? Math.max(0, Math.min(1, distance / 34)) : 0;

          compactTitle.style.visibility = progress > 0.02 ? 'visible' : 'hidden';
          compactTitle.style.opacity = String(progress);
          compactTitle.style.transform = `translateY(${((1 - progress) * 6).toFixed(2)}px)`;

          largeTitle.style.opacity = String(Math.max(0, 1 - progress * 1.15));
          largeTitle.style.transform = `translateY(${(progress * -4).toFixed(2)}px)`;

          if (toggleScrollBtn) {
            toggleScrollBtn.textContent = scrollTop > 80 ? 'Voltar ao Topo' : 'Alternar Rolagem';
          }
        } catch (err) {
          console.error('Erro ao atualizar cabeçalho:', err);
        }
      }

      scrollContainer.addEventListener('scroll', syncScrollState, { passive: true });
      window.addEventListener('resize', syncScrollState);

      if (toggleScrollBtn) {
        toggleScrollBtn.addEventListener('click', () => {
          const targetTop = scrollContainer.scrollTop > 80 ? 0 : 140;
          scrollContainer.scrollTo({ top: targetTop, behavior: 'smooth' });
        });
      }


      if (openCodeBtn) {
        openCodeBtn.addEventListener('click', () => {
          renderSnippet();
          copyFeedback.textContent = '';
          codeModal.classList.add('open');
        });
      }

      closeCodeBtn.addEventListener('click', () => {
        codeModal.classList.remove('open');
      });

      codeModal.addEventListener('click', (e) => {
        if (e.target === codeModal) {
          codeModal.classList.remove('open');
        }
      });

      tabButtons.forEach((btn) => {
        btn.addEventListener('click', () => {
          activeTab = btn.dataset.tab;
          renderSnippet();
          copyFeedback.textContent = '';
        });
      });

      copyCodeBtn.addEventListener('click', () => {
        const text = snippets[activeTab] || '';
        const tempArea = document.createElement('textarea');
        tempArea.value = text;
        tempArea.setAttribute('readonly', '');
        tempArea.style.position = 'absolute';
        tempArea.style.left = '-9999px';
        root.appendChild(tempArea);
        tempArea.select();
        try {
          document.execCommand('copy');
          copyFeedback.textContent = `Trecho ${activeTab.toUpperCase()} copiado.`;
        } catch (err) {
          copyFeedback.textContent = 'Não foi possível copiar automaticamente.';
        }
        tempArea.remove();
      });

      syncScrollState();
    })(root);
  
})();
