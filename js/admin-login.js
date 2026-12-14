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
  const submit = form.querySelector('[type="submit"]');
  const setupForm = box.querySelector('[data-setup]');
  const setupMsg = box.querySelector('[data-setup-msg]');
  const setupBtn = setupForm.querySelector('[type="submit"]');
  const title = box.querySelector('[data-auth-title]');
  const vault = JSON.parse(document.getElementById('adm-vault').textContent);
  const API = String(window.VS_API || '').trim();
  const ACCT = 'vs-acct';
  const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const text = u => btoa(String.fromCharCode(...u));
  const enc = s => new TextEncoder().encode(s);
  const said = m => Object.assign(new Error(m), { said: true });
  let pending = null;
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
    const salt = new Uint8Array(await crypto.subtle.digest('SHA-256', enc(`vlasystudio-admin-v1|${user}`))).slice(0, 16);
    const base = await crypto.subtle.importKey('raw', enc(`${user}\n${pass}`), 'PBKDF2', false, ['deriveBits']);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: vault.iter }, base, 256));
  }

  async function proofOf(raw){
    const data = new Uint8Array(raw.length + 7);
    data.set(raw);
    data.set(enc('|vs-api'), raw.length);
    return text(new Uint8Array(await crypto.subtle.digest('SHA-256', data))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  async function aes(raw, mode, iv, data){
    const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, [mode]);
    return new Uint8Array(await crypto.subtle[mode]({ name: 'AES-GCM', iv }, key, data));
  }

  async function server(a, data){
    let d = null;
    try { d = await (await fetch(API, { method: 'POST', cache: 'no-store', body: JSON.stringify({ a, ...data }) })).json(); } catch (err) {}
    if (!d) throw said('Nepodařilo se spojit se serverem. Zkontrolujte prosím připojení k internetu a zkuste to znovu.');
    if (!d.ok) throw Object.assign(said(d.message || 'Něco se nepovedlo. Zkuste to prosím znovu.'), { status: d.status });
    return d;
  }

  function localAcct(){
    try { return JSON.parse(localStorage.getItem(ACCT)) || null; } catch (err) { return null; }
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
        if (a && (a.v || a.k) && a.u && a.exp > Date.now()) return { v: a.v || a.k, p: a.p || '', u: a.u, exp: a.exp, keep: store === localStorage };
      } catch {}
    }
    return null;
  }

  function forget(){
    localStorage.removeItem(KEY);
    sessionStorage.removeItem(KEY);
  }

  function store(v, p, u, keep){
    forget();
    const a = { v, p, u, exp: Date.now() + DAYS * 864e5 };
    (keep ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(a));
    return { ...a, keep };
  }

  function logout(){
    if (!confirm('Opravdu se chcete odhlásit? Příště bude potřeba znovu zadat jméno a heslo.')) return;
    forget();
    sessionStorage.setItem(NOTE, 'out');
    location.replace(location.pathname);
  }

  async function mount(app, info){
    window.vsAuth = { user: info.u, remembered: info.keep, until: info.exp, logout, proof: info.p };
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

  function busy(on, done){
    submit.disabled = on || !!done;
    submit.classList.toggle('is-busy', on);
    submit.classList.toggle('is-done', !!done);
    submit.querySelector('use').setAttribute('href', done ? '#i-check' : '#i-lock');
    submit.querySelector('span').textContent = done ? 'Přihlášeno' : on ? 'Ověřuji…' : 'Přihlásit se';
  }

  const pause = ms => new Promise(r => setTimeout(r, ms));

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
      const proof = await proofOf(raw);
      let vk = raw, setup = false, app;
      if (API) {
        const r = await server('login', { user, proof });
        vk = bytes(r.vault);
        setup = !!r.setup;
        app = await unlock(vk).catch(() => { throw said('Administrace a server nemají stejnou verzi. Vložte prosím do Apps Scriptu aktuální Code.gs.'); });
      } else {
        const acct = localAcct();
        if (acct && acct.u === user) vk = await aes(raw, 'decrypt', bytes(acct.iv), bytes(acct.w));
        else if (acct) throw new Error();
        else setup = true;
        app = await unlock(vk);
      }
      if (setup) { openSetup({ app, vk, user, pass, proof }); return; }
      const info = store(text(vk), proof, user, field.remember.checked);
      busy(false, true);
      await pause(650);
      await mount(app, info);
    } catch (err) {
      busy(false);
      show(err.said ? err.message : 'Nesprávné přihlašovací údaje. Zkuste to prosím znovu.');
      card.classList.remove('is-shake');
      void card.offsetWidth;
      card.classList.add('is-shake');
      field.pass.select();
    }
  });

  function openSetup(ctx){
    pending = ctx;
    busy(false);
    show('');
    form.hidden = true;
    setupForm.hidden = false;
    title.textContent = 'Vytvořte si účet';
    document.title = 'Vytvoření účtu | Vlasystudio';
    if (matchMedia('(hover: hover)').matches) setupForm.elements.user.focus();
  }

  function setupNote(t, kind = 'error'){
    setupMsg.className = `auth-msg is-${kind}`;
    setupMsg.textContent = t;
    setupMsg.hidden = !t;
  }

  function setupBusy(on, done){
    setupBtn.disabled = on || !!done;
    setupBtn.classList.toggle('is-busy', on);
    setupBtn.classList.toggle('is-done', !!done);
    setupBtn.querySelector('span').textContent = done ? 'Účet je vytvořený' : on ? 'Vytvářím účet…' : 'Vytvořit účet a pokračovat';
  }

  setupForm.addEventListener('submit', async e => {
    e.preventDefault();
    if (!pending || setupBtn.disabled) return;
    const f = setupForm.elements;
    const user = f.user.value.trim().toLowerCase();
    const pass = f.pass.value;
    const bad = [
      [user.length < 3, 'Uživatelské jméno musí mít alespoň 3 znaky.', f.user],
      [user.length > 40, 'Uživatelské jméno může mít nejvýš 40 znaků.', f.user],
      [/\s/.test(user), 'Uživatelské jméno nesmí obsahovat mezery.', f.user],
      [user === pending.user, 'Zvolte prosím jiné uživatelské jméno, než je výchozí.', f.user],
      [pass.length < 8, 'Heslo musí mít alespoň 8 znaků.', f.pass],
      [pass === pending.pass, 'Zvolte prosím jiné heslo, než je výchozí.', f.pass],
      [pass !== f.pass2.value, 'Hesla se neshodují. Napište prosím do obou polí stejné heslo.', f.pass2]
    ].find(x => x[0]);
    if (bad) {
      setupNote(bad[1]);
      bad[2].focus();
      return;
    }
    setupBusy(true);
    setupNote('');
    const ctx = pending;
    try {
      const raw = await derive(user, pass);
      const proof = await proofOf(raw);
      if (API) await server('account', { auth: ctx.proof, user, proof });
      else {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        localStorage.setItem(ACCT, JSON.stringify({ u: user, iv: text(iv), w: text(await aes(raw, 'encrypt', iv, ctx.vk)) }));
      }
      const info = store(text(ctx.vk), proof, user, field.remember.checked);
      pending = null;
      setupBusy(false, true);
      setupNote('Hotovo. Příště se přihlaste novým jménem a heslem.', 'ok');
      setTimeout(() => mount(ctx.app, info), 1800);
    } catch (err) {
      setupBusy(false);
      setupNote(err.said ? err.message : 'Účet se nepodařilo vytvořit. Zkuste to prosím znovu.');
    }
  });

  box.querySelectorAll('[data-pass-toggle]').forEach(btn => btn.addEventListener('click', () => {
    const input = btn.parentElement.querySelector('input');
    const open = input.type === 'password';
    input.type = open ? 'text' : 'password';
    btn.setAttribute('aria-pressed', String(open));
    btn.querySelector('use').setAttribute('href', open ? '#i-eye-off' : '#i-eye');
    btn.setAttribute('aria-label', open ? 'Skrýt heslo' : 'Zobrazit heslo');
    btn.title = open ? 'Skrýt heslo' : 'Zobrazit heslo';
    input.focus();
  }));

  [form, setupForm].forEach(f => {
    const caps = f.querySelector('[data-caps]');
    f.querySelectorAll('input[type="password"]').forEach(input => {
      ['keydown', 'keyup'].forEach(t => input.addEventListener(t, e => {
        if (e.getModifierState) caps.hidden = !e.getModifierState('CapsLock');
      }));
      input.addEventListener('blur', () => { caps.hidden = true; });
    });
  });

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
      show(window.isSecureContext === false ? 'Stránka není otevřená přes zabezpečené spojení. Otevřete ji prosím s https:// na začátku adresy.' : 'Tento prohlížeč není podporován. Použijte prosím aktuální verzi prohlížeče.');
      submit.disabled = true;
      ready();
      return;
    }
    const a = saved();
    if (a) {
      try {
        const app = await unlock(bytes(a.v));
        await mount(app, a.keep ? store(a.v, a.p, a.u, true) : a);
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
