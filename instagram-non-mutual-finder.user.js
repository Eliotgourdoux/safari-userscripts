// ==UserScript==
// @name         Instagram Non-Mutual Finder
// @description  Qui ne te suit pas en retour, qui t'a unfollow, et depuis quand
// @match        *://*.instagram.com/*
// @run-at       document-idle
// @inject-into  content
// @grant        none
// @version      2.1
// ==/UserScript==

(function () {
  'use strict';

  if (window.__nmfLoaded) return;
  window.__nmfLoaded = true;

  const APP_ID = '936619743392459';
  const PAGE_SIZE = 100;
  const K_STATE = 'nmf:lastScan';
  const K_SNAP = 'nmf:snapshot';
  const K_EVENTS = 'nmf:events';
  const K_LASTCHECK = 'nmf:lastCheck';
  const AUTO_CHECK_MS = 6 * 3600 * 1000; // veille : au plus 1 vérif toutes les 6 h

  // ---------- utils ----------
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rand = (a, b) => a + Math.random() * (b - a);
  const esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
    );
  const load = (k, d) => {
    try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; }
  };
  const save = (k, v) => {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
  };
  const ago = (ts) => {
    const m = Math.round((Date.now() - ts) / 60000);
    if (m < 60) return 'il y a ' + m + ' min';
    const h = Math.round(m / 60);
    if (h < 24) return 'il y a ' + h + ' h';
    return 'il y a ' + Math.round(h / 24) + ' j';
  };

  function cookie(name) {
    const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : null;
  }

  function currentUserId() {
    const c = cookie('ds_user_id');
    if (c) return c;
    const pats = [
      /"props":\{"user_id":"(\d+)"/,
      /"logging_page_id":"profilePage_(\d+)"/,
      /"viewerId":"(\d+)"/,
      /\\"user_id\\":\\"(\d+)\\"/,
    ];
    const html = document.documentElement.innerHTML;
    for (const p of pats) {
      const m = html.match(p);
      if (m) return m[1];
    }
    return null;
  }

  // ---------- API ----------
  let aborted = false;

  async function igFetch(url, tries = 0) {
    const res = await fetch(url, {
      method: 'GET',
      credentials: 'include',
      headers: { 'X-IG-App-ID': APP_ID, 'X-Requested-With': 'XMLHttpRequest', Accept: '*/*' },
    });
    if (res.status === 429 || res.status === 503) {
      if (tries >= 4) throw new Error('Instagram limite les requêtes (429). Réessaie dans ~15 min.');
      const wait = 20000 * Math.pow(2, tries);
      log(`⏳ Rate-limit — pause de ${Math.round(wait / 1000)}s…`, 'warn');
      await sleep(wait);
      return igFetch(url, tries + 1);
    }
    if (res.status === 401 || res.status === 403)
      throw new Error('Session non reconnue. Recharge instagram.com en étant bien connecté.');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }

  async function fetchList(uid, kind, onProgress) {
    const out = [];
    let maxId = '', page = 0;
    while (!aborted) {
      const url =
        `https://www.instagram.com/api/v1/friendships/${uid}/${kind}/` +
        `?count=${PAGE_SIZE}${maxId ? '&max_id=' + encodeURIComponent(maxId) : ''}`;
      const data = await igFetch(url);
      const users = data.users || [];
      for (const u of users) {
        out.push({
          pk: String(u.pk ?? u.pk_id ?? ''),
          username: u.username,
          full_name: u.full_name || '',
          pic: u.profile_pic_url || '',
          verified: !!u.is_verified,
          private: !!u.is_private,
        });
      }
      page++;
      if (onProgress) onProgress(out.length);
      maxId = data.next_max_id || '';
      if (!maxId || users.length === 0) break;
      await sleep(rand(1100, 2400));
      if (page % 10 === 0) await sleep(rand(9000, 13000));
    }
    return out;
  }

  async function unfollow(pk) {
    const csrf = cookie('csrftoken');
    if (!csrf) throw new Error('csrftoken introuvable');
    const res = await fetch(`https://www.instagram.com/api/v1/friendships/destroy/${pk}/`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'X-IG-App-ID': APP_ID,
        'X-CSRFToken': csrf,
        'X-Requested-With': 'XMLHttpRequest',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: '',
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const j = await res.json();
    if (j.status !== 'ok') throw new Error(j.message || 'refusé');
    return true;
  }

  // ---------- garde-fou ----------
  // Un scrape qui échoue (session expirée, page pas chargée) renvoie une liste
  // vide ou tronquée. Sans cette vérification, la comparaison conclut que TOUT
  // le monde est parti et pourrit l'instantané de référence — c'est exactement
  // ce qui a produit un rapport de 422 faux unfollows.
  function sanityCheck(followers) {
    const prev = load(K_SNAP, null);
    if (!prev || !prev.followers || !prev.followers.length) return;
    if (!followers.length)
      throw new Error("Zéro abonné récupéré — c'est une lecture ratée, pas un exode. Instantané non enregistré.");
    const drop = 1 - followers.length / prev.followers.length;
    if (drop > 0.2)
      throw new Error(
        `Chute suspecte : ${followers.length} abonnés contre ${prev.followers.length} avant ` +
        `(-${Math.round(drop * 100)} %). Lecture probablement incomplète, instantané non enregistré.`
      );
  }

  // Est-ce que JE suis cette personne ? (mutuel = elle me suit et je la suis)
  function iFollow(pk) {
    const s = load(K_STATE, null);
    if (!s) return null;                       // pas encore d'analyse complète
    return s.mutual.some((u) => u.pk === pk) || s.nonmutual.some((u) => u.pk === pk);
  }

  // ---------- comparaison des instantanés ----------
  // Renvoie les événements détectés et met à jour l'instantané de référence.
  function diffFollowers(followers) {
    const prev = load(K_SNAP, null);
    const events = load(K_EVENTS, []);
    const now = Date.now();
    if (prev && prev.followers) {
      const before = new Map(prev.followers.map((u) => [u.pk, u]));
      const after = new Set(followers.map((u) => u.pk));
      for (const [pk, u] of before) {
        if (!after.has(pk)) events.unshift({ at: now, type: 'out', user: u });
      }
      const beforeIds = new Set(before.keys());
      for (const u of followers) {
        if (!beforeIds.has(u.pk)) events.unshift({ at: now, type: 'in', user: u });
      }
    }
    save(K_SNAP, { at: now, followers });
    save(K_EVENTS, events.slice(0, 500));
    save(K_LASTCHECK, now);
    return events;
  }

  // ---------- UI ----------
  const style = document.createElement('style');
  style.textContent = `
  #nmf-fab{position:fixed;right:22px;bottom:96px;z-index:2147483000;width:52px;height:52px;border-radius:50%;
    border:none;cursor:pointer;color:#fff;font-size:22px;line-height:52px;text-align:center;
    background:linear-gradient(135deg,#833ab4,#fd1d1d,#fcb045);box-shadow:0 6px 22px rgba(0,0,0,.35);transition:transform .15s}
  #nmf-fab:hover{transform:scale(1.08)}
  #nmf-dot{position:absolute;top:-3px;right:-3px;min-width:20px;height:20px;border-radius:10px;background:#ff3b30;
    color:#fff;font:700 11px/20px -apple-system,sans-serif;text-align:center;padding:0 5px;box-sizing:border-box;display:none}
  #nmf-panel{position:fixed;right:22px;bottom:160px;z-index:2147483000;width:400px;max-width:calc(100vw - 44px);
    max-height:min(76vh,720px);display:none;flex-direction:column;border-radius:16px;overflow:hidden;
    background:#16181c;color:#e7e9ea;border:1px solid #2f3336;box-shadow:0 18px 60px rgba(0,0,0,.55);
    font:13px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
  #nmf-panel.open{display:flex}
  .nmf-head{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid #2f3336;background:#1c1f23}
  .nmf-head b{font-size:14px;flex:1}
  .nmf-x{background:none;border:none;color:#8b98a5;font-size:18px;cursor:pointer;padding:0 4px}
  .nmf-body{padding:12px 14px;overflow:auto;flex:1}
  .nmf-btn{appearance:none;border:none;border-radius:9px;padding:9px 14px;font-weight:600;font-size:13px;cursor:pointer;
    background:linear-gradient(135deg,#833ab4,#e1306c);color:#fff}
  .nmf-btn:disabled{opacity:.5;cursor:default}
  .nmf-btn.ghost{background:#26292e;color:#e7e9ea;font-weight:500}
  .nmf-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
  .nmf-log{margin-top:10px;font-size:12px;color:#8b98a5;max-height:96px;overflow:auto;white-space:pre-wrap}
  .nmf-log .warn{color:#f5a623}
  .nmf-log .err{color:#ff6b6b}
  .nmf-tabs{display:flex;gap:5px;margin:12px 0 10px}
  .nmf-tab{flex:1;padding:7px 4px;border-radius:9px;background:#26292e;text-align:center;cursor:pointer;font-size:11.5px;font-weight:600}
  .nmf-tab.on{background:#e1306c;color:#fff}
  .nmf-tab small{display:block;font-weight:400;opacity:.75;font-size:11px}
  .nmf-search{width:100%;box-sizing:border-box;margin-bottom:8px;padding:8px 10px;border-radius:9px;
    border:1px solid #2f3336;background:#0f1113;color:#e7e9ea;font-size:13px}
  .nmf-item{display:flex;align-items:center;gap:10px;padding:7px 4px;border-bottom:1px solid #202327}
  .nmf-item img{width:34px;height:34px;border-radius:50%;background:#2f3336;object-fit:cover;flex:none}
  .nmf-item .n{flex:1;min-width:0}
  .nmf-item a{color:#e7e9ea;text-decoration:none;font-weight:600;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .nmf-item a:hover{text-decoration:underline}
  .nmf-item .f{color:#8b98a5;font-size:11.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .nmf-badge{font-size:10px;color:#8b98a5;border:1px solid #2f3336;border-radius:5px;padding:1px 4px}
  .nmf-uf{font-size:11px;border:1px solid #3a3f45;background:none;color:#8b98a5;border-radius:6px;padding:3px 7px;cursor:pointer;flex:none}
  .nmf-uf:hover{border-color:#ff6b6b;color:#ff6b6b}
  .nmf-uf.done{border-color:#2f3336;color:#4a5158;cursor:default}
  .nmf-foot{padding:10px 14px;border-top:1px solid #2f3336;display:flex;gap:8px;background:#1c1f23}
  .nmf-empty{color:#8b98a5;padding:18px 4px;text-align:center}
  .nmf-bar{height:4px;background:#2f3336;border-radius:3px;overflow:hidden;margin-top:10px;display:none}
  .nmf-bar.on{display:block}
  .nmf-bar i{display:block;height:100%;width:35%;background:linear-gradient(90deg,#833ab4,#fcb045);
    animation:nmf-slide 1.1s infinite ease-in-out}
  @keyframes nmf-slide{0%{transform:translateX(-100%)}100%{transform:translateX(340%)}}
  .nmf-alert{background:#3a1d22;border:1px solid #7a2b34;color:#ffb4b4;border-radius:9px;padding:8px 10px;margin-bottom:10px;font-size:12px}
  `;
  document.documentElement.appendChild(style);

  const fab = document.createElement('button');
  fab.id = 'nmf-fab';
  fab.title = 'Non-Mutual Finder';
  fab.innerHTML = '⇄<span id="nmf-dot"></span>';

  const panel = document.createElement('div');
  panel.id = 'nmf-panel';
  panel.innerHTML = `
    <div class="nmf-head"><b>Non-Mutual Finder</b><button class="nmf-x" id="nmf-close">✕</button></div>
    <div class="nmf-body">
      <div id="nmf-alert"></div>
      <div class="nmf-row">
        <button class="nmf-btn" id="nmf-scan">Analyser mon compte</button>
        <button class="nmf-btn ghost" id="nmf-check">Vérifier les départs</button>
        <button class="nmf-btn ghost" id="nmf-stop" style="display:none">Stop</button>
      </div>
      <div class="nmf-bar" id="nmf-bar"><i></i></div>
      <div class="nmf-log" id="nmf-log"></div>
      <div id="nmf-results" style="display:none">
        <div class="nmf-tabs">
          <div class="nmf-tab on" data-t="nonmutual">Suit pas<small id="nmf-c1">0</small></div>
          <div class="nmf-tab" data-t="newcomers">Nouveaux<small id="nmf-c5">0</small></div>
          <div class="nmf-tab" data-t="unfollowers">Unfollows<small id="nmf-c4">0</small></div>
          <div class="nmf-tab" data-t="fans">Fans<small id="nmf-c2">0</small></div>
          <div class="nmf-tab" data-t="mutual">Mutuels<small id="nmf-c3">0</small></div>
        </div>
        <input class="nmf-search" id="nmf-q" placeholder="Filtrer par nom ou pseudo…">
        <div id="nmf-list"></div>
      </div>
    </div>
    <div class="nmf-foot" id="nmf-foot" style="display:none">
      <button class="nmf-btn ghost" id="nmf-csv">Export CSV</button>
      <button class="nmf-btn ghost" id="nmf-json">Export JSON</button>
    </div>`;

  document.body.appendChild(fab);
  document.body.appendChild(panel);

  const $ = (id) => panel.querySelector('#' + id) || document.getElementById(id);
  const logEl = $('nmf-log');

  function log(msg, cls) {
    const d = document.createElement('div');
    if (cls) d.className = cls;
    d.textContent = msg;
    logEl.appendChild(d);
    logEl.scrollTop = logEl.scrollHeight;
  }

  fab.onclick = () => {
    panel.classList.toggle('open');
    if (panel.classList.contains('open')) {
      $('nmf-dot').style.display = 'none';
      save('nmf:seen', Date.now());
    }
  };
  $('nmf-close').onclick = () => panel.classList.remove('open');

  // ---------- état ----------
  let state = load(K_STATE, null);
  let tab = 'nonmutual';

  // Départs RÉELS : on retire ceux qui te suivent à nouveau aujourd'hui, sinon
  // quelqu'un parti une fois puis revenu resterait listé comme unfollower à vie.
  function unfollowersList() {
    const snap = load(K_SNAP, null);
    const current = new Set((snap && snap.followers ? snap.followers : []).map((u) => u.pk));
    const seen = new Set();
    return load(K_EVENTS, [])
      .filter((e) => e.type === 'out' && !current.has(e.user.pk))
      .filter((e) => (seen.has(e.user.pk) ? false : seen.add(e.user.pk)))   // le départ le plus récent
      .map((e) => Object.assign({ leftAt: e.at }, e.user));
  }

  // Nouveaux abonnés, avec le statut mutuel et le repérage des retours.
  function newcomersList() {
    const evs = load(K_EVENTS, []);
    const leftBefore = new Set();
    const seen = new Set();
    return evs
      .filter((e) => {
        if (e.type === 'out') { leftBefore.add(e.user.pk); return false; }
        return e.type === 'in';
      })
      .filter((e) => (seen.has(e.user.pk) ? false : seen.add(e.user.pk)))
      .map((e) => Object.assign({ joinedAt: e.at, back: leftBefore.has(e.user.pk) }, e.user));
  }

  function sousTitre(u) {
    if (u.leftAt) return 'parti ' + ago(u.leftAt);
    if (u.joinedAt) {
      const m = iFollow(u.pk);
      const statut = m === null ? '' : m ? ' · mutuel ✅' : ' · tu ne le suis pas';
      return (u.back ? 'revenu ' : 'arrivé ') + ago(u.joinedAt) + statut;
    }
    return esc(u.full_name) || '&nbsp;';
  }

  function rows() {
    if (tab === 'unfollowers') return unfollowersList();
    if (tab === 'newcomers') return newcomersList();
    return state ? state[tab] || [] : [];
  }

  function renderAlert() {
    const evs = load(K_EVENTS, []);
    const seen = load('nmf:seen', 0);
    const fresh = evs.filter((e) => e.at > seen);
    const out = fresh.filter((e) => e.type === 'out');
    const inn = fresh.filter((e) => e.type === 'in');
    const box = $('nmf-alert');
    if (!fresh.length) { box.innerHTML = ''; return; }

    const lines = [];
    if (inn.length) {
      // Le statut est affiché ici parce que c'est la première question qu'on se
      // pose devant un nouvel abonné : est-ce que je le suis déjà ou pas ?
      const noms = inn.slice(0, 5).map((e) => {
        const m = iFollow(e.user.pk);
        return '@' + esc(e.user.username) + (m === null ? '' : m ? ' (mutuel)' : ' (fan)');
      });
      lines.push(`<div class="nmf-alert">🎉 ${inn.length} nouvel${inn.length > 1 ? 'x' : ''} abonné${inn.length > 1 ? 's' : ''} : ` +
        noms.join(', ') + (inn.length > 5 ? '…' : '') + '</div>');
    }
    if (out.length) {
      lines.push(`<div class="nmf-alert">👋 ${out.length} départ${out.length > 1 ? 's' : ''} depuis ta dernière visite : ` +
        out.slice(0, 5).map((e) => '@' + esc(e.user.username)).join(', ') +
        (out.length > 5 ? '…' : '') + '</div>');
    }
    box.innerHTML = lines.join('');
    const dot = $('nmf-dot');
    dot.textContent = fresh.length;
    dot.style.display = 'block';
  }

  function render() {
    renderAlert();
    const list = $('nmf-list');
    const hasAny = state || load(K_EVENTS, []).length;
    if (!hasAny) return;
    $('nmf-results').style.display = '';
    $('nmf-foot').style.display = '';
    $('nmf-c1').textContent = state ? state.nonmutual.length : 0;
    $('nmf-c2').textContent = state ? state.fans.length : 0;
    $('nmf-c3').textContent = state ? state.mutual.length : 0;
    $('nmf-c4').textContent = unfollowersList().length;
    $('nmf-c5').textContent = newcomersList().length;
    const q = ($('nmf-q').value || '').toLowerCase().trim();
    const data = rows().filter(
      (u) => !q || u.username.toLowerCase().includes(q) || (u.full_name || '').toLowerCase().includes(q)
    );
    if (!data.length) {
      list.innerHTML = '<div class="nmf-empty">' +
        (tab === 'unfollowers' ? 'Aucun départ détecté depuis le premier scan.'
          : tab === 'newcomers' ? 'Aucune arrivée détectée depuis le premier scan.'
          : 'Personne ici 🎉') + '</div>';
      return;
    }
    list.innerHTML = data
      .map(
        (u) => `<div class="nmf-item">
        <img src="${esc(u.pic)}" loading="lazy" referrerpolicy="no-referrer">
        <div class="n">
          <a href="https://www.instagram.com/${esc(u.username)}/" target="_blank" rel="noopener">@${esc(u.username)}</a>
          <div class="f">${sousTitre(u)}</div>
        </div>
        ${u.verified ? '<span class="nmf-badge">✔︎</span>' : ''}
        ${tab === 'mutual' || (tab === 'newcomers' && iFollow(u.pk) === false) ? ''
          : `<button class="nmf-uf" data-pk="${esc(u.pk)}" data-u="${esc(u.username)}">Unfollow</button>`}
      </div>`
      )
      .join('');
    list.querySelectorAll('.nmf-uf').forEach((b) => {
      b.onclick = async () => {
        if (b.classList.contains('done')) return;
        b.disabled = true;
        b.textContent = '…';
        try {
          await unfollow(b.dataset.pk);
          b.textContent = 'désabonné';
          b.classList.add('done');
        } catch (e) {
          b.textContent = 'échec';
          b.disabled = false;
        }
      };
    });
  }

  panel.querySelectorAll('.nmf-tab').forEach((el) => {
    el.onclick = () => {
      panel.querySelectorAll('.nmf-tab').forEach((x) => x.classList.remove('on'));
      el.classList.add('on');
      tab = el.dataset.t;
      render();
    };
  });
  $('nmf-q').oninput = render;

  function download(name, text, mime) {
    const blob = new Blob([text], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  $('nmf-csv').onclick = () => {
    const csv = ['username,full_name,verified,private,profile_url']
      .concat(rows().map((u) =>
        `${u.username},"${(u.full_name || '').replace(/"/g, '""')}",${u.verified},${u.private},https://www.instagram.com/${u.username}/`))
      .join('\n');
    download(`instagram-${tab}-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv');
  };
  $('nmf-json').onclick = () =>
    download(`instagram-${tab}-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(rows(), null, 2), 'application/json');

  // ---------- scans ----------
  function busy(on) {
    $('nmf-scan').disabled = on;
    $('nmf-check').disabled = on;
    $('nmf-stop').style.display = on ? '' : 'none';
    $('nmf-bar').classList.toggle('on', on);
  }

  async function scan() {
    aborted = false;
    logEl.innerHTML = '';
    busy(true);
    try {
      const uid = currentUserId();
      if (!uid) throw new Error('Impossible de lire ton ID de compte. Connecte-toi puis recharge la page.');

      log('📥 Abonnements…');
      const following = await fetchList(uid, 'following', (n) => (logEl.lastChild.textContent = `📥 Abonnements : ${n}…`));
      if (aborted) throw new Error('Analyse interrompue.');
      log(`✅ ${following.length} abonnements`);

      await sleep(rand(2000, 3500));

      log('📥 Abonnés…');
      const followers = await fetchList(uid, 'followers', (n) => (logEl.lastChild.textContent = `📥 Abonnés : ${n}…`));
      if (aborted) throw new Error('Analyse interrompue.');
      log(`✅ ${followers.length} abonnés`);
      sanityCheck(followers);   // avant d'écraser quoi que ce soit

      const fIds = new Set(followers.map((u) => u.pk));
      const gIds = new Set(following.map((u) => u.pk));
      state = {
        me: uid, at: Date.now(),
        nonmutual: following.filter((u) => !fIds.has(u.pk)),
        fans: followers.filter((u) => !gIds.has(u.pk)),
        mutual: following.filter((u) => fIds.has(u.pk)),
      };
      save(K_STATE, state);
      const evs = diffFollowers(followers);
      const gone = evs.filter((e) => e.at === load(K_SNAP, {}).at && e.type === 'out');
      log(`🎯 ${state.nonmutual.length} ne te suivent pas en retour.`);
      if (gone.length) log(`👋 ${gone.length} départ(s) depuis le dernier instantané.`, 'warn');
      render();
    } catch (e) {
      log('❌ ' + e.message, 'err');
    } finally {
      busy(false);
    }
  }

  // vérification légère : uniquement la liste des abonnés
  async function check(silent) {
    aborted = false;
    if (!silent) { logEl.innerHTML = ''; busy(true); }
    try {
      const uid = currentUserId();
      if (!uid) return;
      const followers = await fetchList(uid, 'followers', silent ? null : (n) => {
        if (!logEl.lastChild) log('');
        logEl.lastChild.textContent = `📥 Abonnés : ${n}…`;
      });
      if (aborted) return;
      sanityCheck(followers);
      const before = load(K_SNAP, null);
      diffFollowers(followers);
      if (before) {
        const beforeIds = new Set(before.followers.map((u) => u.pk));
        const afterIds = new Set(followers.map((u) => u.pk));
        const out = before.followers.filter((u) => !afterIds.has(u.pk));
        const inn = followers.filter((u) => !beforeIds.has(u.pk));
        if (!silent) {
          log(out.length ? `👋 ${out.length} départ(s) : ` + out.map((u) => '@' + u.username).join(', ') : '✅ Aucun départ.');
          if (inn.length) log(`🎉 ${inn.length} nouvel(le)s abonné(e)s.`);
        }
      } else if (!silent) log('📸 Premier instantané enregistré — les départs seront détectés à partir de maintenant.');
      // resynchroniser les listes déjà calculées
      if (state) {
        // On repart de la liste des comptes que JE suis (mutuels + « suit pas »),
        // sinon un nouvel arrivant n'atterrit dans aucun onglet : l'ancienne
        // version se contentait de redistribuer les gens déjà connus.
        const fIds = new Set(followers.map((u) => u.pk));
        const following = state.nonmutual.concat(state.mutual);
        const gIds = new Set(following.map((u) => u.pk));
        state.nonmutual = following.filter((u) => !fIds.has(u.pk));
        state.mutual = following.filter((u) => fIds.has(u.pk));
        state.fans = followers.filter((u) => !gIds.has(u.pk));
        state.at = Date.now();
        save(K_STATE, state);
      }
      render();
    } catch (e) {
      if (!silent) log('❌ ' + e.message, 'err');
    } finally {
      if (!silent) busy(false);
    }
  }

  $('nmf-scan').onclick = scan;
  $('nmf-check').onclick = () => check(false);
  $('nmf-stop').onclick = () => { aborted = true; log('⏹ Arrêt demandé…', 'warn'); };

  // ---------- veille automatique ----------
  render();
  if (state) log('📁 Dernière analyse ' + ago(state.at));
  const last = load(K_LASTCHECK, 0);
  if (load(K_SNAP, null) && Date.now() - last > AUTO_CHECK_MS) {
    setTimeout(() => check(true), 15000); // discret, 15 s après le chargement
  }
})();
