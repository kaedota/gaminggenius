// Shared presentation only. Existing page modules own authentication and bookings.
const primary = [
  ['EVENTS', 'index.html#upcoming', '近期赛事'],
  ['GLORY GO', '/glorygo/', 'GLORY GO'],
  ['GG RANKINGS', '/rankings/', 'GG 排名'],
  ['BOOK GAMING', 'member-test/booking.html', '游戏预约'],
  ['WEEKEND CAMP', 'weekend-camp.html', '周末体验营'],
  ['SHOP', 'shop.html', '商店'],
];
const secondary = [
  ['LIVE', 'live.html', '直播'],
  ['PLAY PASSES', 'member-test/play-passes.html', 'PLAY PASSES'],
  ['EVENT ARCHIVE', 'index.html#events', '历史赛事'],
  ['OUR STORY', 'index.html#about', '关于 GG'],
  ['JOIN THE COMMUNITY', 'index.html#connect', '加入社群'],
];
const partnership = ['MALL & CORPORATE EVENTS', 'partnerships.html', '商场与企业活动'];
export const navigation = Object.freeze([...primary, ...secondary, partnership]
  .map(([label, path]) => Object.freeze([label, path])));

// Build each destination once. Reuse the same shortcuts and account controls
// across the breakpoint so handlers, saved sessions and keyboard order survive.
function mountNavigation({ create, doc, win, inner, shell, siteRoot }) {
  const nav = create('nav', 'gg-shell-nav');
  nav.dataset.noTranslate = '';
  const compact = win.matchMedia('(max-width: 960px)');
  const labels = [];
  function link([en, path, zh], name = '') {
    const a = create('a', name, en);
    a.href = new URL(path, siteRoot).href;
    a.dataset.ggShellNav = '';
    const url = new URL(a.href);
    if (!url.hash && url.pathname === win.location.pathname) {
      a.setAttribute('aria-current', 'page');
      if (url.pathname.endsWith('/rankings/')) a.href = '#board';
    }
    labels.push([a, en, zh]);
    return a;
  }
  function disclosure(name, controls, text) {
    const button = create('button', name, text);
    button.type = 'button';
    button.setAttribute('aria-controls', controls);
    button.setAttribute('aria-expanded', 'false');
    return button;
  }
  const panel = create('div', 'gg-shell-panel');
  panel.id = 'gg-shell-panel';
  const toggle = disclosure('gg-shell-toggle', panel.id);
  const icon = create('span', 'gg-shell-bars');
  icon.setAttribute('aria-hidden', 'true');
  toggle.append(icon);

  const main = primary.map(item => link(item));
  const glory = main.find(a => a.pathname === '/glorygo/');
  glory.className = 'gg-shell-glory';
  const booking = main.find(a => a.pathname.endsWith('/member-test/booking.html'));
  booking.className = 'gg-shell-book';
  const overflow = create('div', 'gg-shell-overflow');
  const dropdown = create('div', 'gg-shell-dropdown');
  dropdown.id = 'gg-shell-dropdown';
  dropdown.append(...secondary.map(item => link(item)));
  const more = disclosure('gg-shell-more', dropdown.id, 'MORE');
  labels.push([more, 'MORE', '更多']);
  overflow.append(more, dropdown);
  const mall = link(partnership, 'gg-shell-partnerships');
  panel.append(...main, overflow, mall);
  nav.append(toggle, panel);
  inner.append(nav);

  let currentLanguage;
  const expanded = button => button.getAttribute('aria-expanded') === 'true';
  function setOpen(button, open) {
    button.setAttribute('aria-expanded', String(open));
    if (button === toggle) {
      const en = currentLanguage === 'en';
      button.setAttribute('aria-label', open ? (en ? 'Close menu' : '关闭菜单') : (en ? 'Open menu' : '打开菜单'));
      if (!open) {
        const account = panel.querySelector('.account-dropdown[open]');
        if (account) account.open = false;
        panel.scrollTop = 0;
      }
    }
  }
  function close() {
    if (expanded(more)) setOpen(more, false);
    if (expanded(toggle)) setOpen(toggle, false);
  }
  for (const button of [toggle, more]) {
    button.addEventListener('click', () => setOpen(button, !expanded(button)));
  }
  function dismiss(event) {
    if (expanded(toggle) && !nav.contains(event.target)) close();
    if (expanded(more) && !overflow.contains(event.target)) close();
  }
  doc.addEventListener('click', dismiss);
  doc.addEventListener('focusin', dismiss);
  doc.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    const button = expanded(more) ? more : expanded(toggle) ? toggle : null;
    if (!button) return;
    event.preventDefault();
    close();
    button.focus();
  });
  nav.addEventListener('click', event => {
    if (event.target.closest('a')) close();
  });
  win.addEventListener('pageshow', close);
  function layout() {
    close();
    if (compact.matches) {
      toggle.before(glory, booking);
      panel.prepend(mall);
    } else {
      panel.prepend(...main);
      panel.append(mall);
    }
  }
  layout();
  compact.addEventListener('change', () => {
    layout();
    const bar = doc.querySelector('.gg-language');
    if (bar) positionBar(bar);
  });
  function positionBar(bar) {
    if (compact.matches) {
      if (panel.firstElementChild !== bar) panel.prepend(bar);
    } else if (shell.previousElementSibling !== bar) {
      shell.before(bar);
    }
  }
  return (language, bar) => {
    positionBar(bar);
    if (language === currentLanguage) return;
    currentLanguage = language;
    const en = language === 'en';
    nav.setAttribute('aria-label', en ? 'Main navigation' : '主导航');
    for (const [node, english, chinese] of labels) node.textContent = en ? english : chinese;
    setOpen(toggle, expanded(toggle));
  };
}

export function signInUrl(siteRoot, pageUrl) {
  const url = new URL('member-test/index.html?mode=login', siteRoot);
  const page = new URL(pageUrl).pathname;
  if (page.endsWith('/member-test/booking.html')) url.searchParams.set('from', 'booking');
  if (page.endsWith('/member-test/play-passes.html')) url.searchParams.set('from', 'passes');
  return url.href;
}

const accountCopy = [
  ['登录', 'Sign in'], ['注册', 'Register'], ['退出登录', 'Sign out'],
  ['正在退出…', 'Signing out…'], ['我的档案', 'My profile'],
  ['查看账号', 'View account'], ['账号状态暂时无法确认', 'Account status is temporarily unavailable'],
];

export function accountLabel(value, language) {
  const pair = accountCopy.find(pair => pair.includes(value));
  if (pair) return pair[language === 'en' ? 1 : 0];
  const signed = value.match(/^(?:已登录 · |Signed in · )(.+)$/s);
  return signed ? (language === 'en' ? 'Signed in · ' : '已登录 · ') + signed[1] : value;
}

export function mountSiteShell({
  document: doc = globalThis.document,
  window: win = globalThis.window,
  siteRoot = new URL('./', import.meta.url),
} = {}) {
  const existing = doc.getElementById('gg-site-shell');
  if (existing?.dataset.ggShellMounted === 'true') return existing;
  const create = (tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const shell = existing || create('div');
  shell.classList.add('gg-site-shell');
  shell.id = 'gg-site-shell';
  shell.dataset.ggShellMounted = 'true';
  shell.setAttribute('role', 'banner');
  const inner = create('div', 'gg-shell-inner');
  const brand = create('a', 'gg-shell-brand');
  brand.href = new URL('index.html', siteRoot).href;
  brand.setAttribute('aria-label', 'Gaming Genius home');
  const logo = create('img');
  logo.src = new URL('assets/gg-logo.png', siteRoot).href;
  logo.width = 100;
  logo.height = 78;
  logo.alt = 'Gaming Genius original logo';
  const wordmark = create('span', '', 'GAMING GENIUS');
  wordmark.append(create('small', '', 'PLAY · COMPETE · BELONG'));
  brand.append(logo, wordmark);
  inner.append(brand);
  const updateNavigation = mountNavigation({ create, doc, win, inner, shell, siteRoot });
  shell.append(inner);
  if (!existing) doc.body.prepend(shell);

  const slot = create('div', 'gg-shell-account');
  const fallback = create('a', 'gg-shell-signin');
  fallback.href = signInUrl(siteRoot, win.location.href);
  slot.append(fallback);
  let bookingLink = null;
  let language = doc.documentElement.lang === 'en' ? 'en' : 'zh';
  let queued = false;
  let syncingLanguage = false;

  // Let the original listener remember the selected station/time, including for
  // modified clicks. The visible link then performs the requested navigation.
  fallback.addEventListener('click', () => {
    if (!bookingLink?.isConnected) return;
    const preventNativeNavigation = event => event.preventDefault();
    bookingLink.addEventListener('click', preventNativeNavigation, { once: true });
    try { bookingLink.click(); }
    finally { bookingLink.removeEventListener('click', preventNativeNavigation); }
  });

  function nativeHeaders() {
    return Array.from(doc.querySelectorAll('body > header, #app > header'));
  }

  function syncNativeLanguage(value) {
    if (syncingLanguage) return;
    syncingLanguage = true;
    try {
      for (const header of nativeHeaders()) {
        const button = header.querySelector('[data-lang="' + value + '"]');
        if (button && button.getAttribute('aria-pressed') !== 'true') button.click();
      }
    } finally { syncingLanguage = false; }
  }

  function translateAccount(root) {
    const walker = doc.createTreeWalker(root, 4);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const text = accountLabel(node.nodeValue, language);
      if (text !== node.nodeValue) node.nodeValue = text;
    }
    for (const node of root.querySelectorAll('[title]')) {
      const title = node.getAttribute('title');
      const text = accountLabel(title, language);
      if (text !== title) node.setAttribute('title', text);
    }
  }

  function update() {
    queued = false;
    const bar = doc.querySelector('.gg-language');
    // Keep the original headers visible if the shared language toolbar failed.
    if (!bar) return;
    bar.classList.add('gg-shell-toolbar');
    if (slot.parentElement !== bar) bar.append(slot);
    const selected = bar.querySelector('[data-gg-lang][aria-pressed="true"]');
    if (selected) language = selected.dataset.ggLang;
    updateNavigation(language, bar);

    const account = doc.getElementById('site-account') || doc.getElementById('member-account');
    if (account && account.parentElement !== slot) slot.prepend(account);
    bookingLink = doc.querySelector('#app > header .account-link');
    const hasAccount = !!account?.textContent.trim();
    fallback.hidden = hasAccount;
    const passSignedIn = !!doc.querySelector('#app .page-intro > .signed');
    const walletSignedIn = !!doc.querySelector('.gg-member-account');
    fallback.href = bookingLink?.href || (passSignedIn || walletSignedIn
      ? new URL('member-test/index.html', siteRoot).href
      : signInUrl(siteRoot, win.location.href));
    const bookingSignedIn = bookingLink && !bookingLink.hasAttribute('data-booking-login');
    const text = bookingSignedIn || passSignedIn || walletSignedIn
      ? (language === 'en' ? 'Signed in · Account' : '已登录 · 会员中心')
      : (language === 'en' ? 'Sign in' : '登录');
    if (fallback.textContent !== text) fallback.textContent = text;
    if (account) translateAccount(account);

    for (const header of nativeHeaders()) {
      header.dataset.ggShellReplaced = '';
      // Booking and passes render their language state into aria-pressed.
      const active = header.querySelector('[data-lang][aria-pressed="true"]');
      if (active && active.dataset.lang !== language) syncNativeLanguage(language);
    }
    doc.documentElement.classList.add('gg-shell-ready');
  }

  function schedule() {
    if (queued) return;
    queued = true;
    queueMicrotask(update);
  }
  const observer = new win.MutationObserver(schedule);
  observer.observe(doc.body, { childList: true, characterData: true, subtree: true });
  win.addEventListener('gg-language-change', event => {
    const value = event.detail?.language;
    if (value !== 'en' && value !== 'zh') return;
    language = value;
    syncNativeLanguage(value);
    update();
  });
  win.addEventListener('storage', event => {
    if (event.key === 'gg-language' && ['zh', 'en'].includes(event.newValue)) {
      language = event.newValue;
      // A change in another tab must never trigger the wallet's reload handler.
      update();
    }
  });
  update();
  return shell;
}

if (typeof document !== 'undefined') {
  const start = () => mountSiteShell();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
}

