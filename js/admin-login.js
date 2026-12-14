(() => {
  'use strict';

  const KEY = 'vs-auth';
  const NOTE = 'vs-auth-note';
  const DAYS = 30;
  const box = document.querySelector('[data-auth]');
  const card = box.querySelector('.auth-card');
  const form = box.querySelector('[data-login]');
  const field = form.elements;
  const msg = box.querySelector('[data-login-msg]');
  const caps = box.querySelector('[data-caps]');
  const submit = form.querySelector('[type="submit"]');
  const toggle = form.querySelector('[data-pass-toggle]');
  const vault = JSON.parse(document.getElementById('adm-vault').textContent);
  const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const text = u => btoa(String.fromCharCode(...u));
  const PREF = 'vs-app-prefs';
  const sys = matchMedia('(prefers-color-scheme: dark)');
  const prefs = () => { try { return JSON.parse(localStorage.getItem(PREF) || '{}') || {}; } catch (err) { return {}; } };

  function look(){
    const p = prefs();
    const root = document.documentElement;
    const dark = p.theme === 'dark' || (p.theme === 'system' && sys.matches);
    if (dark) root.setAttribute('data-theme', 'dark'); else root.removeAttribute('data-theme');
    root.style.fontSize = { large: '115%', xlarge: '126%' }[p.text] || '';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = dark ? '#120d0f' : '#f6f1ef';
  }
  sys.addEventListener('change', () => { look(); document.dispatchEvent(new CustomEvent('vs-look')); });
  window.vsLook = {
    get: () => ({ theme: 'light', text: 'normal', start: 'kalendar', ...prefs() }),
    dark: () => document.documentElement.getAttribute('data-theme') === 'dark',
    set(patch){
      localStorage.setItem(PREF, JSON.stringify({ ...prefs(), ...patch }));
      const root = document.documentElement;
      const was = root.getAttribute('data-theme');
      const apply = () => { look(); document.dispatchEvent(new CustomEvent('vs-look')); };
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const dark = patch.theme === 'dark' || (patch.theme === 'system' && sys.matches);
      if (!('theme' in patch) || !document.startViewTransition || reduce || (was === 'dark') === dark) { apply(); return; }
      root.classList.add('vs-fade');
      document.startViewTransition(apply).finished.finally(() => root.classList.remove('vs-fade'));
    }
  };
  look();

  async function derive(user, pass){
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(`${user}\n${pass}`), 'PBKDF2', false, ['deriveBits']);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(vault.salt), iterations: vault.iter }, base, 256));
  }

  async function unlock(raw){
    const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(vault.iv) }, key, bytes(vault.data));
    return JSON.parse(new TextDecoder().decode(plain));
  }

  function saved(){
    for (const store of [sessionStorage, localStorage]) {
      try {
        const a = JSON.parse(store.getItem(KEY));
        if (a && a.k && a.u && a.exp > Date.now()) return { ...a, keep: store === localStorage };
      } catch {}
    }
    return null;
  }

  function forget(){
    localStorage.removeItem(KEY);
    sessionStorage.removeItem(KEY);
  }

  function store(k, u, keep){
    forget();
    const a = { k, u, exp: Date.now() + DAYS * 864e5 };
    (keep ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(a));
    return { ...a, keep };
  }

  function logout(){
    if (!confirm('Opravdu se chcete odhlásit? Příště bude potřeba znovu zadat jméno a heslo.')) return;
    forget();
    sessionStorage.setItem(NOTE, 'out');
    location.replace(location.pathname);
  }

  async function proofOf(k){
    const raw = bytes(k);
    const data = new Uint8Array(raw.length + 7);
    data.set(raw);
    data.set(new TextEncoder().encode('|vs-api'), raw.length);
    return text(new Uint8Array(await crypto.subtle.digest('SHA-256', data))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  async function mount(app, info){
    window.vsAuth = { user: info.u, remembered: info.keep, until: info.exp, logout, proof: await proofOf(info.k) };
    box.remove();
    document.title = 'Vlasystudio';
    const css = document.createElement('style');
    css.textContent = app.css;
    document.head.append(css);
    document.body.classList.add('adm');
    document.body.insertAdjacentHTML('beforeend', app.html);
    const s = document.createElement('script');
    s.textContent = app.js;
    document.body.append(s);
  }

  function show(t, kind = 'error'){
    msg.className = `auth-msg is-${kind}`;
    msg.textContent = t;
    msg.hidden = !t;
  }

  function busy(on){
    submit.disabled = on;
    submit.classList.toggle('is-busy', on);
    submit.querySelector('span').textContent = on ? 'Ověřuji…' : 'Přihlásit se';
  }

  function ready(){
    box.classList.add('is-ready');
    if (!card.hidden && matchMedia('(hover: hover)').matches) (field.user.value ? field.pass : field.user).focus();
  }

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const user = field.user.value.trim().toLowerCase();
    const pass = field.pass.value;
    if (!user || !pass) {
      show(user ? 'Vyplňte prosím heslo.' : 'Vyplňte prosím uživatelské jméno.');
      (user ? field.pass : field.user).focus();
      return;
    }
    busy(true);
    show('');
    try {
      const raw = await derive(user, pass);
      const app = await unlock(raw);
      await mount(app, store(text(raw), user, field.remember.checked));
    } catch {
      busy(false);
      show('Nesprávné přihlašovací údaje. Zkuste to prosím znovu.');
      card.classList.remove('is-shake');
      void card.offsetWidth;
      card.classList.add('is-shake');
      field.pass.select();
    }
  });

  toggle.addEventListener('click', () => {
    const open = field.pass.type === 'password';
    field.pass.type = open ? 'text' : 'password';
    toggle.setAttribute('aria-pressed', String(open));
    toggle.querySelector('use').setAttribute('href', open ? '#i-eye-off' : '#i-eye');
    toggle.setAttribute('aria-label', open ? 'Skrýt heslo' : 'Zobrazit heslo');
    toggle.title = open ? 'Skrýt heslo' : 'Zobrazit heslo';
    field.pass.focus();
  });

  ['keydown', 'keyup'].forEach(t => field.pass.addEventListener(t, e => {
    if (e.getModifierState) caps.hidden = !e.getModifierState('CapsLock');
  }));
  field.pass.addEventListener('blur', () => { caps.hidden = true; });

  window.vsInstall = { prompt: null };
  addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    window.vsInstall.prompt = e;
    document.dispatchEvent(new Event('vs-app'));
  });
  addEventListener('appinstalled', () => {
    window.vsInstall.prompt = null;
    document.dispatchEvent(new Event('vs-app'));
  });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  ['gesturestart', 'gesturechange'].forEach(t => document.addEventListener(t, e => e.preventDefault()));

  document.addEventListener('click', e => {
    if (e.target.closest('[data-logout]')) logout();
  });

  function platform(){
    const ua = navigator.userAgent;
    const inApp = /FBAN|FBAV|FB_IAB|Instagram|Messenger|WhatsApp|TikTok|Snapchat|Line\/|; wv\)/.test(ua);
    if (/iP(hone|ad|od)/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
      if (inApp || /FxiOS|EdgiOS|OPiOS|GSA\/|DuckDuckGo/.test(ua)) return 'ios-other';
      if (/CriOS/.test(ua)) return 'ios-chrome';
      return +((ua.match(/Version\/(\d+)/) || [])[1] || 0) >= 26 ? 'ios-safari26' : 'ios-safari';
    }
    if (inApp) return 'android-other';
    if (/SamsungBrowser/.test(ua)) return 'android-samsung';
    if (/Firefox/.test(ua)) return 'android-firefox';
    return 'android-chrome';
  }

  function guide(){
    const view = box.querySelector('[data-guide]');
    const install = view.querySelector('[data-guide-install]');
    const steps = view.querySelector('[data-guide-steps]');
    const end = view.querySelector('[data-guide-end]');
    const label = view.querySelector('[data-guide-label]');
    const swap = view.querySelector('[data-guide-switch]');
    let os = platform();
    let installed = false;
    const sync = () => {
      const can = !installed && !!window.vsInstall.prompt && os.startsWith('android');
      install.hidden = !can;
      steps.hidden = installed || can;
    };
    const setOs = k => {
      os = k;
      view.querySelectorAll('[data-os]').forEach(el => { el.hidden = el.dataset.os !== k; });
      view.querySelectorAll('[data-os-note]').forEach(el => { el.hidden = installed || el.dataset.osNote !== k; });
      label.textContent = `Návod pro ${view.querySelector(`[data-os="${k}"]`).dataset.label}`;
      swap.textContent = k.startsWith('ios') ? 'Máte telefon s Androidem? Zobrazit návod pro Android' : 'Máte iPhone? Zobrazit návod pro iPhone';
      sync();
    };
    const done = () => {
      installed = true;
      setOs(os);
      swap.hidden = true;
      end.classList.add('is-done');
      end.innerHTML = '<b>Hotovo!</b> Aplikaci teď otevřete ikonou <b>Vlasystudio</b> na ploše telefonu.';
    };
    card.hidden = true;
    view.hidden = false;
    document.title = 'Vlasystudio';
    setOs(os);
    document.addEventListener('vs-app', sync);
    addEventListener('appinstalled', done);
    swap.addEventListener('click', () => setOs(os.startsWith('ios') ? 'android-chrome' : 'ios-safari26'));
    install.addEventListener('click', async () => {
      const ev = window.vsInstall.prompt;
      if (!ev) return;
      ev.prompt();
      const r = await ev.userChoice;
      window.vsInstall.prompt = null;
      if (r.outcome === 'accepted') done();
      else sync();
    });
    view.addEventListener('click', async e => {
      const btn = e.target.closest('[data-guide-copy]');
      if (!btn) return;
      try {
        await navigator.clipboard.writeText(location.href);
      } catch {
        const t = document.createElement('textarea');
        t.value = location.href;
        document.body.append(t);
        t.select();
        document.execCommand('copy');
        t.remove();
      }
      btn.querySelector('span').textContent = 'Adresa zkopírována';
    });
    ready();
  }

  (async () => {
    const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    if (mobile && !standalone) {
      guide();
      return;
    }
    if (!window.crypto || !crypto.subtle) {
      show('Tento prohlížeč není podporován. Použijte prosím aktuální verzi prohlížeče.');
      submit.disabled = true;
      ready();
      return;
    }
    const a = saved();
    if (a) {
      try {
        const app = await unlock(bytes(a.k));
        await mount(app, a.keep ? store(a.k, a.u, true) : a);
        return;
      } catch {
        forget();
        show('Přihlaste se prosím znovu.', 'info');
      }
    }
    if (sessionStorage.getItem(NOTE) === 'out') {
      sessionStorage.removeItem(NOTE);
      show('Odhlášení proběhlo v pořádku.', 'info');
    }
    ready();
  })();
})();
