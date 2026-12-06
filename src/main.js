import './style.css';
import * as api from './api.js';
import { avatar } from './avatar.js';
import { $, esc, sod, pStart, pShift, unit, per, mmss, when, wave, hash, ic, EMO, REACTIONS } from './util.js';
import { compressImage, canRecord, startRecording } from './media.js';
import { APP_NAME } from './config.js';

const S = {
  mode: 'loading', session: null, me: null, groups: [], group: null,
  users: {}, pending: [], wk: 0, sel: null, hobbies: [], checkins: [], prefs: null, mutes: [], urls: {}, urlsAt: 0,
  tab: 'today', prof: null, pick: null, open: new Set(), draft: null, nh: null, rec: null, last: null,
  auth: { signup: true, err: '', info: '', busy: false },
  onb: { name: '', seed: 1, err: '', busy: false },
  busy: false, audio: null, loadedAt: 0,
};
const ME = () => S.me;
const pendingCode = () => { try { return localStorage.getItem('joinCode') || ''; } catch { return ''; } };
const setPending = v => { try { v ? localStorage.setItem('joinCode', v) : localStorage.removeItem('joinCode'); } catch {} };
const remember = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const recall = k => { try { return localStorage.getItem(k); } catch { return null; } };

// ---------------------------------------------------------------- helpers on loaded data
const U = id => S.users[id] || { name: 'Someone', bio: '', seed: hash(id) };
const av = (id, size) => avatar(U(id).seed, size);
const nm = id => id === ME() ? 'You' : U(id).name;
const HH = id => S.hobbies.find(h => h.id === id);
const counts = (c, u) => c.u === u || c.w.includes(u);
const countIn = (h, u, s) => { const e = pShift(s, h.period, 1); return S.checkins.filter(c => c.h === h.id && counts(c, u) && c.t >= s && c.t < e).length; };
function streakBy(h, ok) { let s = pStart(new Date(), h.period), n = 0, g = 0; if (ok(s)) n++; s = pShift(s, h.period, -1); while (g++ < 500 && ok(s)) { n++; s = pShift(s, h.period, -1); } return n; }
const streak = (h, u) => streakBy(h, s => countIn(h, u, s) >= h.target);
const tStreak = h => streakBy(h, s => h.members.every(u => countIn(h, u, s) >= h.target));
const doneToday = () => S.checkins.some(c => c.u === ME() && c.t >= sod(new Date()));
const DN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const isoDow = d => ((d.getDay() + 6) % 7) + 1;
const goal = h => h.days?.length ? h.days.map(i => DN[i - 1]).join(' · ') : `${h.target}× / ${h.period}`;
const isAdmin = () => S.group?.created_by === ME();
const myDay = (h, d) => { const e = pShift(d, 'day', 1); return S.checkins.some(c => c.h === h.id && counts(c, ME()) && c.t >= d && c.t < e); };
function visChip(h, view) {
  if (h.vis === 'private') return `${ic('lock')} Only ${view === ME() ? 'me' : 'them'}`;
  if (h.vis === 'together') { const o = h.members.filter(u => u !== view).map(u => u === ME() ? 'you' : U(u).name); return `${ic('two')} With ${esc(o.join(', ') || 'nobody yet')}`; }
  return `${ic('globe')} Everyone`;
}
const tint = hue => `light-dark(hsl(${hue} 80% 93%),hsl(${hue} 22% 19%))`;

// ---------------------------------------------------------------- boot and routing
async function boot() {
  const j = new URLSearchParams(location.search).get('join');
  if (j) { setPending(j.trim().toLowerCase()); history.replaceState(null, '', location.pathname); }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  try { S.session = await api.getSession(); } catch { S.session = null; }
  api.onAuth(s => { const changed = (s?.user?.id || null) !== (S.session?.user?.id || null); S.session = s; if (changed) route(); });
  route();
}

async function route() {
  if (!S.session) { S.mode = 'auth'; return render(); }
  S.me = S.session.user.id; S.mode = 'loading'; render();
  try {
    let all = await api.myGroups(S.me);
    const code = pendingCode();
    if (code && all.some(g => g.status === 'active')) {
      try {
        const g = await api.joinGroup(code); all = await api.myGroups(S.me);
        const mine = all.find(x => x.id === g.id);
        toast(mine?.status === 'active' ? `You’re in ${g.name}` : `Request sent to join ${g.name}`, false);
      } catch (e) { toast(e.message, false); }
      setPending('');
    }
    S.groups = all.filter(g => g.status === 'active');
    S.waiting = all.filter(g => g.status === 'pending');
    if (!S.groups.length && S.waiting.length) { S.mode = 'waiting'; return render(); }
    if (!S.groups.length) {
      const { data } = await api.sb.from('profiles').select('name, avatar_seed').eq('id', S.me).maybeSingle();
      S.onb = { name: data?.name && data.name !== 'New friend' ? data.name : '', seed: data?.avatar_seed || 1, err: '', busy: false };
      S.mode = 'setup'; return render();
    }
    S.group = S.groups.find(g => g.id === recall('groupId')) || S.groups[0];
    await refresh(true);
    S.mode = 'app'; render();
  } catch (e) { S.mode = 'error'; S.errMsg = e.message; render(); }
}

async function refresh(quiet) {
  const d = await api.loadAll(S.group.id, S.me);
  Object.assign(S, d); S.loadedAt = Date.now();
  if (Date.now() - S.urlsAt > 45 * 60e3) { S.urls = {}; S.urlsAt = Date.now(); }
  const from = pShift(sod(new Date()), 'day', -7);
  const need = S.checkins.filter(c => c.t >= from).flatMap(c => [c.photo, c.voice]).filter(p => p && !S.urls[p]);
  try { Object.assign(S.urls, await api.signedUrls(need)); } catch {}
  if (!quiet) render(true);
}

// ---------------------------------------------------------------- screens
function authScreen() {
  const a = S.auth, inv = pendingCode();
  return `<div class="welcome"><div class="logo">${ic('today')}</div><h1>${esc(APP_NAME)}</h1>
  <p class="mute">Keep up your hobbies with your friends: check in, keep streaks, cheer each other on.</p>
  ${inv ? `<p class="ok">You’ve been invited to a group. ${a.signup ? 'Create an account' : 'Sign in'} to join.</p>` : ''}
  <form class="form" id="authf" novalidate>
    <label for="em">Email</label><input class="inp" id="em" type="email" autocomplete="email" inputmode="email" required>
    <label for="pw">Password</label><input class="inp" id="pw" type="password" autocomplete="${a.signup ? 'new-password' : 'current-password'}" minlength="8" required>
    ${a.signup ? '<p class="tiny">At least 8 characters.</p>' : ''}
    ${a.err ? `<p class="err">${esc(a.err)}</p>` : ''}${a.info ? `<p class="ok">${esc(a.info)}</p>` : ''}
    <button class="primary" type="submit" ${a.busy ? 'disabled' : ''}>${a.busy ? 'One moment…' : a.signup ? 'Create account' : 'Sign in'}</button>
  </form>
  <p class="tiny" style="text-align:center;margin-top:8px">${a.signup ? 'Already have an account?' : 'New here?'} <button class="link" data-act="authmode">${a.signup ? 'Sign in' : 'Create account'}</button></p></div>`;
}

function setupScreen() {
  const o = S.onb, code = pendingCode();
  return `<h1>Welcome!</h1><p class="mute">Pick the name and avatar your friends will see.</p>
  <div class="prof" style="margin-top:18px">${avatar(o.seed, 96)}<button class="ghost" data-act="onbshuffle">${ic('shuffle')} New avatar</button></div>
  <p class="lbl">Your name</p><input class="inp" id="onbname" value="${esc(o.name)}" maxlength="30" autocomplete="nickname">
  <h2>Join your friends</h2><p class="tiny">Paste the code from your invite link.</p>
  <div class="cin"><input id="joincode" value="${esc(code)}" placeholder="Invite code" autocomplete="off" autocapitalize="none" aria-label="Invite code"><button data-act="dojoin">Join</button></div>
  <div class="or">or</div>
  <h2 style="margin-top:6px">Start a new group</h2>
  <div class="cin"><input id="gname" placeholder="e.g. Dorm crew" maxlength="40" aria-label="Group name"><button data-act="docreate">Create</button></div>
  ${o.err ? `<p class="err">${esc(o.err)}</p>` : ''}${o.busy ? '<p class="tiny" style="margin-top:10px">One moment…</p>' : ''}
  <p class="tiny" style="margin-top:28px"><button class="link" data-act="signout" style="padding:0">Sign out</button></p>`;
}

function waitingScreen() {
  const names = S.waiting.map(g => g.name).join(', ');
  return `<div class="welcome"><div class="logo">${ic('two')}</div><h1>Almost in</h1>
  <p class="mute">You asked to join <b>${esc(names)}</b>. As soon as the group owner accepts you, you’ll see everyone here.</p>
  <button class="primary" data-act="retry">Check again</button>
  <p class="tiny" style="text-align:center;margin-top:8px"><button class="link" data-act="signout">Sign out</button></p></div>`;
}

function calendar() {
  const me = ME(), t0 = sod(new Date()), ws = pShift(pStart(t0, 'week'), 'week', S.wk);
  const mine = S.hobbies.filter(h => h.members.includes(me));
  const sel = S.sel ? new Date(S.sel) : S.wk === 0 ? t0 : ws;
  const we = pShift(ws, 'day', 6);
  const label = S.wk === 0 ? 'This week' : S.wk === -1 ? 'Last week' : S.wk === 1 ? 'Next week'
    : `${ws.getDate()} ${ws.toLocaleDateString('en-GB', { month: 'short' })} – ${we.getDate()} ${we.toLocaleDateString('en-GB', { month: 'short' })}`;
  const cells = Array.from({ length: 7 }, (_, i) => {
    const d = pShift(ws, 'day', i), planned = mine.filter(h => h.days.includes(i + 1));
    const any = mine.some(h => myDay(h, d));
    const dots = planned.slice(0, 4).map(h => `<b class="pd${myDay(h, d) ? ' f' : ''}" style="--h:${h.hue}"></b>`).join('');
    return `<button class="wd${any ? ' on' : ''}${+d === +t0 ? ' now' : ''}${+d === +sel ? ' sel' : ''}" data-act="selday" data-d="${+d}" aria-label="${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}">${'MTWTFSS'[i]}<i>${d.getDate()}</i><span class="pds">${dots}</span></button>`;
  }).join('');
  const dow = isoDow(sel), past = sel < t0;
  const items = mine.filter(h => h.days.includes(dow) || myDay(h, sel)).map(h => {
    const done = myDay(h, sel), st = done ? 'Done ✓' : past ? 'Missed' : 'Planned';
    return `<div class="it"><span>${esc(h.emoji)}</span><span style="flex:1">${esc(h.name)}</span><span class="st${done ? ' ok' : past ? ' miss' : ''}">${st}</span></div>`;
  }).join('');
  const title = +sel === +t0 ? 'Today' : sel.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });
  return `<div class="calh"><b>${label}</b><span><button data-act="wk" data-d="-1" aria-label="Previous week">${ic('back')}</button>${S.wk ? `<button data-act="wk" data-d="0" class="tiny" style="width:auto;padding:0 10px">Today</button>` : ''}<button data-act="wk" data-d="1" aria-label="Next week" style="transform:scaleX(-1)">${ic('back')}</button></span></div>
  <div class="week">${cells}</div>
  <div class="dayp"><b>${title}</b>${items || `<p class="tiny">${mine.some(h => h.days.length) ? 'Nothing planned.' : 'Give a hobby fixed days and they show up here.'}</p>`}</div>`;
}

function today() {
  const me = ME(), mine = S.hobbies.filter(h => h.members.includes(me));
  const req = isAdmin() && S.pending.length ? `<button class="lockbar" data-act="tab" data-v="me" style="width:100%;text-align:left"><span>${S.pending.length === 1 ? `${esc(S.pending[0].name)} wants` : `${S.pending.length} people want`} to join ${esc(S.group.name)}</span><span class="ck">Review</span></button>` : '';
  const alone = Object.keys(S.users).length < 2;
  return `<div class="top"><div><p class="tiny">${esc(S.group.name)} · ${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</p><h1>Hi ${esc(U(me).name)}</h1></div><button data-act="tab" data-v="me" aria-label="Your profile">${av(me, 46)}</button></div>
  ${req}${calendar()}
  ${alone ? `<div class="empty"><b>It’s quiet here</b><p class="tiny">Invite your friends so they can follow along and do hobbies with you.</p><button class="ghost" data-act="invite" style="margin-top:10px">${ic('link')} Invite friends</button></div>` : ''}
  <h2>Your hobbies</h2>
  ${mine.length ? mine.map(card).join('') : `<div class="empty" style="margin-bottom:12px"><b>No hobbies yet</b><p class="tiny">Add one: something just for you, something with a friend, or something for everyone to see.</p></div>`}
  <button class="add" data-act="newhobby">${ic('plus')} New hobby</button>`;
}

function card(h) {
  const me = ME(), s = pStart(new Date(), h.period), cur = countIn(h, me, s), done = cur >= h.target, st = streak(h, me);
  const dots = Array.from({ length: Math.min(h.target, 7) }, (_, i) => `<span class="${i < cur ? 'f' : ''}"></span>`).join('');
  let mem = '';
  if (h.vis === 'together' && h.members.length > 1) mem = `<div class="mem">${h.members.map(u => `<span>${av(u, 22)} ${esc(nm(u))} ${countIn(h, u, s)}/${h.target}</span>`).join('')}<span class="fl">${ic('flame')} Together ${unit(tStreak(h), h.period)}</span></div>`;
  return `<div class="hc" style="--h:${h.hue}"><div class="hc-top"><span class="em">${esc(h.emoji)}</span><div class="hc-t"><b>${esc(h.name)}${h.days.includes(isoDow(new Date())) && !myDay(h, sod(new Date())) ? '<span class="due">Today</span>' : ''}</b><span class="chip">${visChip(h, me)} · ${goal(h)}</span></div><button class="ck${done ? ' done' : ''}" data-act="check" data-id="${h.id}">${done ? 'Again' : 'Check in'}</button></div>
  <div class="hc-bot"><span class="dots">${dots}<em>${cur}/${h.target} ${per[h.period]}</em></span><span class="fl">${ic('flame')} ${unit(st, h.period)}</span></div>${mem}</div>`;
}

function feed() {
  const open = doneToday(), t0 = sod(new Date()), from = pShift(t0, 'day', -7);
  const items = S.checkins.filter(c => c.t >= from && HH(c.h)).sort((a, b) => b.t - a.t);
  return `<div class="top"><div><h1>Feed</h1><p class="tiny">${Object.keys(S.users).length} in ${esc(S.group.name)} · last 7 days</p></div><button class="ghost" data-act="refresh" aria-label="Refresh">${ic('refresh')}</button></div>
  ${open || !items.some(c => c.t >= t0 && c.u !== ME()) ? '' : `<div class="lockbar"><span>Check in once today to see what your friends did today</span><button class="ck" data-act="tab" data-v="today">Check in</button></div>`}
  ${items.map(c => post(c, !open && c.t >= t0 && c.u !== ME())).join('') || `<div class="empty"><b>Nothing this week yet</b><p class="tiny">Check-ins from you and your friends show up here.</p></div>`}`;
}

function post(c, locked) {
  const h = HH(c.h), me = ME();
  const who = `<b class="who" data-act="friend" data-u="${c.u}">${esc(U(c.u).name)}</b>`;
  const withs = c.w.length ? ` · with ${esc(c.w.map(u => u === me ? 'you' : U(u).name).join(', '))}` : '';
  if (!c.note && !c.photo && !c.voice) return `<div class="compact">${av(c.u, 26)}<span>${who} checked in ${esc(h.emoji)} ${esc(h.name)} · ${when(c.t)}${withs}</span></div>`;
  const rx = Object.entries(c.r).filter(([, us]) => us.length).map(([e, us]) => `<button class="rx${us.includes(me) ? ' mine' : ''}" data-act="react" data-id="${c.id}" data-e="${e}" title="${esc(us.map(u => U(u).name).join(', '))}">${e} ${us.length}</button>`).join('');
  const pick = S.pick === c.id ? `<span class="picker">${REACTIONS.map(e => `<button data-act="react" data-id="${c.id}" data-e="${e}" aria-label="React ${e}">${e}</button>`).join('')}</span>` : `<button class="rx" data-act="pick" data-id="${c.id}" aria-label="Add reaction">${ic('smile')}</button>`;
  const cms = c.cm.map(m => `<p><b>${esc(U(m.u).name)}</b> ${esc(m.x)}</p>`).join('');
  const cin = S.open.has(c.id) ? `<div class="cin"><input id="ci${c.id}" data-ci="${c.id}" placeholder="Add a comment" aria-label="Comment" autocomplete="off" maxlength="300"><button data-act="csend" data-id="${c.id}">Send</button></div>` : '';
  const photo = c.photo ? `<div class="pic">${S.urls[c.photo] && !locked ? `<img src="${esc(S.urls[c.photo])}" alt="Check-in photo" loading="lazy">` : ''}</div>` : '';
  const playing = S.audio?.id === c.id && !S.audio.el.paused;
  const voice = c.voice ? `<div class="voice"><button class="pl" data-act="play" data-id="${c.id}" aria-label="${playing ? 'Pause' : 'Play'} voice note">${ic(playing ? 'pause' : 'play')}</button><div class="wave" id="wv${c.id}">${wave(hash(c.id))}</div><span class="tiny">${mmss(c.secs)}</span></div>` : '';
  const mineBtn = c.u === me ? `<button class="rx" data-act="delpost" data-id="${c.id}" aria-label="Delete check-in" style="margin-left:auto">${ic('trash')}</button>` : '';
  return `<article class="post${locked ? ' locked' : ''}"><div class="ph">${av(c.u, 42)}<div style="flex:1"><div>${who} · ${esc(h.emoji)} ${esc(h.name)}</div><div class="meta">${when(c.t)}${withs}${h.vis === 'private' ? ' · only you see this' : ''}</div></div></div>
  ${photo}${voice}${c.note ? `<p class="note">${esc(c.note)}</p>` : ''}
  <div class="acts">${rx}${pick}<button class="rx" data-act="cmt" data-id="${c.id}" aria-label="Comment">${ic('chat')} ${c.cm.length || ''}</button>${mineBtn}</div>
  ${cms || cin ? `<div class="cm">${cms}${cin}</div>` : ''}</article>`;
}

function row(h, uid) {
  const me = ME(), act = h.owner === me ? 'edithobby' : h.members.includes(me) ? 'leavehobby' : '';
  const inner = `<span class="em" style="background:${tint(h.hue)}">${esc(h.emoji)}</span><div style="flex:1"><b>${esc(h.name)}</b><span class="chip">${visChip(h, uid)} · ${goal(h)}</span></div><span class="fl">${ic('flame')} ${streak(h, uid)}</span>`;
  return uid === me && act ? `<button class="row rowbtn" data-act="${act}" data-id="${h.id}">${inner}</button>` : `<div class="row">${inner}</div>`;
}

function profile(uid) {
  const me = ME(), u = U(uid), isMe = uid === me;
  const hs = S.hobbies.filter(h => h.members.includes(uid));
  const shared = isMe ? [] : hs.filter(h => h.members.includes(me));
  const rest = hs.filter(h => !shared.includes(h));
  const cs = S.checkins.filter(c => counts(c, uid));
  const now = new Date(), t0 = sod(now);
  const month = cs.filter(c => c.t >= pStart(now, 'month')).length;
  const best = Math.max(0, ...hs.map(h => streak(h, uid)));
  const h0 = pShift(pStart(now, 'week'), 'week', -11);
  const cells = Array.from({ length: 84 }, (_, i) => { const d = pShift(h0, 'day', i); if (d > t0) return '<i class="fu"></i>'; const e = pShift(d, 'day', 1), n = cs.filter(c => c.t >= d && c.t < e).length; return `<i class="${n ? 'l' + Math.min(n, 3) : ''}" title="${d.toLocaleDateString('en-GB')}: ${n}"></i>`; }).join('');
  const others = Object.keys(S.users).filter(k => k !== me);
  return `${isMe ? '' : `<button class="back" data-act="back">${ic('back')} Back</button>`}
  <div class="prof">${av(uid, 96)}<h1>${esc(u.name)}</h1>${u.bio ? `<p class="mute">${esc(u.bio)}</p>` : ''}
  ${isMe ? `<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center"><button class="ghost" data-act="editprof">${ic('pen')} Edit profile</button><button class="ghost" data-act="nset">${ic('bell')} Notifications</button></div>` : ''}</div>
  <div class="stats"><div><b>${best}</b><span>best streak</span></div><div><b>${month}</b><span>check-ins this month</span></div><div><b>${hs.length}</b><span>${isMe ? 'hobbies' : 'hobbies you can see'}</span></div></div>
  ${shared.length ? `<h2>You do together</h2>${shared.map(h => row(h, uid)).join('')}` : ''}
  ${rest.length ? `<h2>${isMe ? 'Your hobbies' : 'Their hobbies'}</h2>${rest.map(h => row(h, uid)).join('')}${isMe ? '<p class="tiny" style="margin-top:8px">Tap a hobby to edit it.</p>' : ''}` : ''}
  <h2>Last 12 weeks</h2><div class="heat">${cells}</div>
  ${isMe && isAdmin() && S.pending.length ? `<h2>Join requests</h2>${S.pending.map(p => `<div class="set">${avatar(p.seed, 40)}<div><b>${esc(p.name)}</b><small>wants to join ${esc(S.group.name)}</small></div><button class="ck" data-act="approve" data-u="${p.id}">Accept</button><button class="rx" data-act="decline" data-u="${p.id}" aria-label="Decline ${esc(p.name)}">✕</button></div>`).join('')}` : ''}
  ${!isMe && isAdmin() ? `<button class="ghost wide" data-act="rmmember" data-u="${uid}" style="margin-top:26px"><span class="danger">Remove from ${esc(S.group.name)}</span></button><p class="tiny" style="margin-top:6px;text-align:center">Their hobbies and check-ins in this group are deleted.</p>` : ''}
  ${isMe ? `<h2>Friends</h2>${others.length ? `<div class="friends">${others.map(k => `<button data-act="friend" data-u="${k}">${av(k, 56)}${esc(U(k).name)}</button>`).join('')}</div>` : '<p class="tiny">No one else here yet.</p>'}
  <button class="ghost wide" data-act="invite" style="margin-top:14px">${ic('link')} Invite friends to ${esc(S.group.name)}</button>
  ${S.groups.length > 1 ? `<h2>Your groups</h2><div class="fchips">${S.groups.map(g => `<button class="fchip" style="padding-left:14px" data-act="group" data-id="${g.id}" aria-pressed="${g.id === S.group.id}">${esc(g.name)}</button>`).join('')}</div>` : ''}
  <p class="tiny" style="margin-top:26px">Private hobbies only ever show on your own profile.</p>
  <p style="margin-top:6px"><button class="link" data-act="signout" style="padding:0">Sign out</button></p>` : ''}`;
}

function render(keep) {
  const sc = $('#scr'), y = sc.scrollTop;
  $('#tabs').hidden = S.mode !== 'app';
  sc.innerHTML = S.mode === 'auth' ? authScreen()
    : S.mode === 'setup' ? setupScreen()
    : S.mode === 'waiting' ? waitingScreen()
    : S.mode === 'loading' ? '<p class="mute" style="margin-top:40vh;text-align:center">Loading…</p>'
    : S.mode === 'error' ? `<div class="empty" style="margin-top:30vh"><b>Couldn’t load</b><p class="tiny">${esc(S.errMsg)}</p><button class="ghost" data-act="retry" style="margin-top:10px">${ic('refresh')} Try again</button></div>`
    : S.prof ? profile(S.prof) : S.tab === 'today' ? today() : S.tab === 'feed' ? feed() : profile(ME());
  sc.scrollTop = keep ? y : 0;
  document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-current', String(b.dataset.v === S.tab && !S.prof)));
}

// ---------------------------------------------------------------- sheets
function openSheet(html) { $('#sheet').innerHTML = '<div class="grab"></div>' + html; $('#sw').classList.add('open'); }
function closeSheet() { $('#sw').classList.remove('open'); if (S.rec) { S.rec.cancel(); S.rec = null; } if (S.draft?.photoUrl) URL.revokeObjectURL(S.draft.photoUrl); S.draft = null; S.nh = null; }

function checkSheet(id) {
  const h = HH(id), me = ME(), cur = countIn(h, me, pStart(new Date(), h.period));
  S.draft = { h: id, w: [], err: '' };
  const mates = h.members.filter(u => u !== me);
  openSheet(`<div class="sh-h"><span class="em" style="background:${tint(h.hue)}">${esc(h.emoji)}</span><div><h3>${esc(h.name)}</h3><p class="tiny">${cur}/${h.target} ${per[h.period]} · ${visChip(h, me)}</p></div></div>
  <div class="mrow"><label class="mbtn">${ic('cam')} Photo<input type="file" accept="image/*" capture="environment" id="ph" aria-label="Take photo"></label>
  <button class="mbtn" id="recb" data-act="rec" ${canRecord() ? '' : 'disabled title="Voice recording is not supported in this browser"'}>${ic('mic')} Voice</button></div>
  <label class="link gal">or choose from gallery<input type="file" accept="image/*" id="phg" aria-label="Choose photo from gallery"></label>
  <div class="prev" id="prev"></div>
  <textarea id="note" placeholder="Add a note (optional)" aria-label="Note" maxlength="500"></textarea>
  ${mates.length ? `<p class="lbl">Did it together?</p><div class="fchips">${mates.map(u => `<button class="fchip" data-act="mate" data-u="${u}" aria-pressed="false">${av(u, 32)}${esc(U(u).name)}</button>`).join('')}</div>` : ''}
  <p class="err" id="perr" hidden></p>
  <button class="primary" id="postb" data-act="post">Check in</button>`);
}
function updPrev() {
  const d = S.draft; if (!d) return;
  let o = '';
  if (d.photoUrl) o += `<div class="pic"><img src="${esc(d.photoUrl)}" alt="Your photo"></div><button class="link" data-act="delphoto" style="justify-self:start">Remove photo</button>`;
  if (S.rec) o += `<div class="voice"><span class="pl" style="background:var(--acc)">${ic('mic')}</span><div class="wave">${wave(S.rec.s + 3, Math.min(26, S.rec.s * 3 + 3))}</div><span class="tiny">Recording ${mmss(S.rec.s)} / 1:00</span></div>`;
  else if (d.voice) o += `<div class="voice"><button class="pl" data-act="playdraft" aria-label="Play recording">${ic('play')}</button><div class="wave">${wave(d.voice.secs)}</div><span class="tiny">${mmss(d.voice.secs)} · <button data-act="delvoice" style="text-decoration:underline;color:var(--mute)">remove</button></span></div>`;
  $('#prev').innerHTML = o;
  const b = $('#recb'); if (b && canRecord()) { b.classList.toggle('rec', !!S.rec); b.innerHTML = S.rec ? `${ic('stop')} Stop` : `${ic('mic')} ${d.voice ? 'Re-record' : 'Voice'}`; }
}
async function toggleRec() {
  const d = S.draft; if (!d) return;
  if (S.rec) { const r = S.rec; S.rec = null; d.voice = await r.stop(); updPrev(); return; }
  try {
    const r = await startRecording(s => { if (S.rec) { S.rec.s = s; updPrev(); } }, () => S.rec && toggleRec());
    S.rec = { ...r, s: 0 }; updPrev();
  } catch { showPostErr('Microphone not available. Allow microphone access for this site and try again.'); }
}
function showPostErr(m) { const e = $('#perr'); if (e) { e.textContent = m; e.hidden = !m; } }
async function submitCheckin() {
  const d = S.draft; if (!d || S.busy) return;
  if (S.rec) { const r = S.rec; S.rec = null; d.voice = await r.stop(); }
  S.busy = true; const b = $('#postb'); b.disabled = true; b.textContent = 'Posting…'; showPostErr('');
  const id = crypto.randomUUID(), me = ME(), up = [];
  try {
    let photo = null, voice = null;
    if (d.photoBlob) { photo = await api.upload(`${me}/${id}/photo.jpg`, d.photoBlob, 'image/jpeg'); up.push(photo); }
    if (d.voice) { voice = await api.upload(`${me}/${id}/voice.${d.voice.ext}`, d.voice.blob, d.voice.mime); up.push(voice); }
    await api.addCheckin({ id, hobby: d.h, uid: me, note: ($('#note').value || '').trim().slice(0, 500), photo, voice, secs: d.voice?.secs, withIds: d.w });
    const h = HH(d.h); S.last = { id, paths: up };
    closeSheet(); await refresh();
    const cur = countIn(h, me, pStart(new Date(), h.period));
    toast(cur >= h.target ? `${h.emoji} Goal reached · ${unit(streak(h, me), h.period)} streak` : `${h.emoji} Checked in · ${cur}/${h.target} ${per[h.period]}`);
  } catch (e) {
    api.removeFiles(up); showPostErr(`Couldn’t check in: ${e.message}`); b.disabled = false; b.textContent = 'Check in';
  } finally { S.busy = false; }
}

function hobbySheet() {
  const n = S.nh, me = ME();
  const V = [['private', 'lock', 'Only me', 'A secret hobby nobody else sees'], ['together', 'two', 'Together', 'Do it with chosen friends and see each other’s progress'], ['public', 'globe', 'Everyone', `Everyone in ${S.group.name} can follow along`]];
  const friends = Object.keys(S.users).filter(k => k !== me);
  openSheet(`<div class="sh-h"><h3>${n.id ? 'Edit hobby' : 'New hobby'}</h3></div>
  <p class="lbl">Name</p><input class="inp" id="nhname" value="${esc(n.name)}" placeholder="e.g. Swimming" maxlength="40" autocomplete="off">
  <p class="lbl">Symbol</p><div class="emos">${EMO.map(([e]) => `<button data-act="emo" data-e="${e}" aria-pressed="${n.emoji === e}">${e}</button>`).join('')}</div>
  <p class="lbl">Goal</p><div class="goal"><div class="step"${n.days.length ? ' style="opacity:.5"' : ''}><button data-act="stp" data-d="-1" aria-label="Fewer" ${n.days.length ? 'disabled' : ''}>−</button><b>${n.days.length || n.target}×</b><button data-act="stp" data-d="1" aria-label="More" ${n.days.length ? 'disabled' : ''}>+</button></div><div class="seg">${['day', 'week', 'month'].map(p => `<button data-act="per" data-p="${p}" aria-pressed="${n.period === p}">per ${p}</button>`).join('')}</div></div>
  ${n.period === 'week' ? `<p class="lbl">On fixed days? <span class="tiny">Optional, shows up on your calendar</span></p><div class="days">${DN.map((x, i) => `<button data-act="dayt" data-i="${i + 1}" aria-pressed="${n.days.includes(i + 1)}" aria-label="${x}">${x.slice(0, 2)}</button>`).join('')}</div>` : ''}
  <p class="lbl">Who can see it</p><div class="vis">${V.map(([k, i, t, d]) => `<button data-act="vis" data-v="${k}" aria-pressed="${n.vis === k}">${ic(i)}<span><b>${t}</b><small>${esc(d)}</small></span></button>`).join('')}</div>
  ${n.vis === 'together' ? `<p class="lbl">With</p>${friends.length ? `<div class="fchips">${friends.map(u => `<button class="fchip" data-act="nhmate" data-u="${u}" aria-pressed="${n.w.includes(u)}">${av(u, 32)}${esc(U(u).name)}</button>`).join('')}</div>` : '<p class="tiny">Invite friends first, then you can do hobbies together.</p>'}` : ''}
  ${S.err ? `<p class="err">${esc(S.err)}</p>` : ''}
  <button class="primary" data-act="savehobby" ${S.busy ? 'disabled' : ''}>${S.busy ? 'Saving…' : n.id ? 'Save' : 'Create hobby'}</button>
  ${n.id ? `<button class="ghost wide" data-act="archive" style="margin-top:10px"><span class="danger">Remove hobby</span></button><p class="tiny" style="margin-top:6px;text-align:center">Old check-ins disappear from streaks and the feed.</p>` : ''}`);
}

function profileSheet() {
  const u = U(ME()); S.pe = S.pe || { name: u.name, bio: u.bio, seed: u.seed };
  const p = S.pe;
  openSheet(`<div class="sh-h"><h3>Edit profile</h3></div>
  <div class="prof" style="margin-top:12px">${avatar(p.seed, 96)}<button class="ghost" data-act="peshuffle">${ic('shuffle')} New avatar</button></div>
  <p class="lbl">Name</p><input class="inp" id="pename" value="${esc(p.name)}" maxlength="30">
  <p class="lbl">Short bio</p><input class="inp" id="pebio" value="${esc(p.bio)}" maxlength="80" placeholder="e.g. Slow runner, fast reader">
  ${S.err ? `<p class="err">${esc(S.err)}</p>` : ''}
  <button class="primary" data-act="saveprof">Save</button>`);
}

function inviteSheet() {
  const g = S.group, link = `${location.origin}/?join=${g.invite_code}`;
  openSheet(`<div class="sh-h"><h3>Invite to ${esc(g.name)}</h3></div>
  <p class="tiny" style="margin-top:6px">Send this link to a friend. ${isAdmin() ? 'They can join once you accept them (you’ll see the request on Today).' : `${esc(U(g.created_by).name)} accepts new members.`}</p>
  <div class="invite"><div class="code">${esc(g.invite_code)}</div><div class="url">${esc(link)}</div>
  <div class="two"><button class="ghost wide" data-act="copylink">Copy link</button>${navigator.share ? '<button class="ghost wide" data-act="sharelink">Share…</button>' : ''}</div></div>
  ${isAdmin() ? '<button class="ghost wide" data-act="resetlink" style="margin-top:10px">Reset link</button><p class="tiny" style="margin-top:6px;text-align:center">The old link and code stop working.</p>' : ''}
  <p class="hint"><b>Tip for iPhone friends:</b> open the link in Safari, then Share → “Add to Home Screen” to get the app icon.</p>`);
}

function nsSheet() {
  const P = S.prefs, me = ME();
  const tg = (k, t, d) => `<div class="set"><div><b>${t}</b><small>${d}</small></div><button class="tg" role="switch" aria-checked="${!!P[k]}" data-act="ntg" data-k="${k}" aria-label="${t}"></button></div>`;
  openSheet(`<div class="sh-h"><h3>Notifications</h3></div>
  ${tg('together', 'Together hobbies', 'When a partner checks in')}
  <div class="set" style="flex-wrap:wrap"><div><b>Friends’ check-ins</b><small>Everything else your group posts</small></div><div class="seg">${[['off', 'Off'], ['summary', 'Daily'], ['every', 'Every']].map(([k, t]) => `<button data-act="nfr" data-v="${k}" aria-pressed="${P.friends === k}">${t}</button>`).join('')}</div></div>
  ${tg('social', 'Reactions and comments', 'On your own check-ins')}
  ${tg('remind', 'Goal reminders', 'When a streak is at risk')}
  ${tg('quiet', 'Quiet hours', 'Nothing between 22:00 and 08:00')}
  <p class="lbl">Mute people</p>
  ${Object.keys(S.users).filter(k => k !== me).map(u => `<div class="set">${av(u, 34)}<div><b>${esc(U(u).name)}</b><small>${S.mutes.includes(u) ? 'Muted' : 'Notifications on'}</small></div><button class="tg" role="switch" aria-checked="${!S.mutes.includes(u)}" data-act="nmute" data-u="${u}" aria-label="Notifications from ${esc(U(u).name)}"></button></div>`).join('') || '<p class="tiny">No friends in this group yet.</p>'}
  <p class="hint">Your choices are saved. Push notifications to your phone get switched on in the next update.</p>`);
}

let tt;
function toast(msg, undo = true) {
  $('#tundo').style.display = undo && S.last ? '' : 'none'; $('#tmsg').textContent = msg;
  const t = $('#toast'); t.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), 4500);
}

// ---------------------------------------------------------------- actions
async function guard(fn) { try { await fn(); } catch (e) { toast(e.message, false); try { await refresh(); } catch {} } }

function playVoice(c) {
  const url = S.urls[c.voice]; if (!url) return toast('Voice note not loaded yet. Pull to refresh.', false);
  if (S.audio?.id === c.id) { S.audio.el.paused ? S.audio.el.play() : S.audio.el.pause(); return; }
  if (S.audio) S.audio.el.pause();
  const el = new Audio(url); S.audio = { id: c.id, el };
  const bars = () => [...($('#wv' + c.id)?.children || [])];
  const btn = () => document.querySelector(`[data-act=play][data-id="${c.id}"]`);
  el.ontimeupdate = () => { const b = bars(), k = Math.round(b.length * el.currentTime / (el.duration || c.secs || 1)); b.forEach((x, i) => x.classList.toggle('p', i < k)); };
  el.onplay = () => { const b = btn(); if (b) b.innerHTML = ic('pause'); };
  el.onpause = el.onended = () => { const b = btn(); if (b) b.innerHTML = ic('play'); if (el.ended) bars().forEach(x => x.classList.remove('p')); };
  el.play().catch(() => toast('Couldn’t play this voice note', false));
}

document.addEventListener('submit', async e => {
  if (e.target.id !== 'authf') return;
  e.preventDefault();
  const a = S.auth, email = $('#em').value.trim(), pw = $('#pw').value;
  if (!email || !email.includes('@')) { a.err = 'Enter your email address.'; return render(); }
  if (a.signup && pw.length < 8) { a.err = 'The password needs at least 8 characters.'; return render(); }
  if (!pw) { a.err = 'Enter your password.'; return render(); }
  a.busy = true; a.err = ''; a.info = ''; render();
  try {
    const r = a.signup ? await api.signUp(email, pw) : await api.signIn(email, pw);
    a.busy = false;
    if (!r.session) { a.signup = false; a.info = 'Account created. Confirm it with the link in your email, then sign in.'; render(); }
  } catch (err) { a.busy = false; a.err = /invalid login/i.test(err.message) ? 'Email or password is wrong.' : err.message; render(); $('#em').value = email; }
});

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const a = el.dataset.act, id = el.dataset.id, me = ME();
  switch (a) {
    case 'authmode': S.auth.signup = !S.auth.signup; S.auth.err = ''; S.auth.info = ''; render(); break;
    case 'retry': route(); break;
    case 'signout': closeSheet(); await api.signOut(); S.session = null; S.prof = null; S.tab = 'today'; route(); break;
    case 'onbshuffle': S.onb.name = $('#onbname').value; S.onb.seed = Math.floor(Math.random() * 1e6); render(true); break;
    case 'dojoin': case 'docreate': {
      const o = S.onb; o.name = $('#onbname').value.trim(); o.err = '';
      const val = a === 'dojoin' ? $('#joincode').value.trim() : $('#gname').value.trim();
      if (!o.name) { o.err = 'Add your name first.'; return render(true); }
      if (!val) { o.err = a === 'dojoin' ? 'Paste your invite code.' : 'Give your group a name.'; return render(true); }
      o.busy = true; render(true);
      try {
        await api.updateProfile(me, { name: o.name.slice(0, 30), avatar_seed: o.seed });
        const g = a === 'dojoin' ? await api.joinGroup(val.replace(/.*join=/, '')) : await api.createGroup(val.slice(0, 40));
        setPending(''); remember('groupId', g.id); o.busy = false; route();
      } catch (err) { o.busy = false; o.err = err.message; render(true); }
      break;
    }
    case 'tab': S.tab = el.dataset.v; S.prof = null; S.pick = null; render(); break;
    case 'friend': if (el.dataset.u === me) { S.tab = 'me'; S.prof = null; } else S.prof = el.dataset.u; render(); break;
    case 'back': S.prof = null; render(); break;
    case 'refresh': await guard(() => refresh()); toast('Up to date', false); break;
    case 'group': { const g = S.groups.find(x => x.id === id); if (g && g.id !== S.group.id) { S.group = g; remember('groupId', g.id); S.urls = {}; await guard(() => refresh()); } break; }
    case 'check': checkSheet(id); break;
    case 'close': closeSheet(); break;
    case 'rec': toggleRec(); break;
    case 'delvoice': S.draft.voice = null; updPrev(); break;
    case 'delphoto': URL.revokeObjectURL(S.draft.photoUrl); S.draft.photoUrl = null; S.draft.photoBlob = null; updPrev(); break;
    case 'playdraft': { const u = URL.createObjectURL(S.draft.voice.blob), el2 = new Audio(u); el2.onended = () => URL.revokeObjectURL(u); el2.play().catch(() => {}); break; }
    case 'mate': { const u = el.dataset.u, w = S.draft.w, i = w.indexOf(u); i < 0 ? w.push(u) : w.splice(i, 1); el.setAttribute('aria-pressed', String(i < 0)); break; }
    case 'post': submitCheckin(); break;
    case 'undo': if (S.last) { const l = S.last; S.last = null; $('#toast').classList.remove('show'); await guard(async () => { await api.deleteCheckin(l.id); api.removeFiles(l.paths); await refresh(); }); } break;
    case 'delpost': {
      if (el.dataset.confirm !== '1') { el.dataset.confirm = '1'; el.innerHTML = '<span class="danger">Delete?</span>'; setTimeout(() => { if (el.isConnected) { el.dataset.confirm = ''; el.innerHTML = ic('trash'); } }, 3000); break; }
      const c = S.checkins.find(x => x.id === id);
      await guard(async () => { await api.deleteCheckin(id); api.removeFiles([c?.photo, c?.voice].filter(Boolean)); await refresh(); });
      break;
    }
    case 'pick': S.pick = S.pick === id ? null : id; render(true); break;
    case 'react': {
      const c = S.checkins.find(x => x.id === id), em = el.dataset.e, us = (c.r[em] ||= []), on = !us.includes(me);
      on ? us.push(me) : us.splice(us.indexOf(me), 1); S.pick = null; render(true);
      guard(() => api.react(id, me, em, on)); break;
    }
    case 'cmt': S.open.has(id) ? S.open.delete(id) : S.open.add(id); render(true); $('#ci' + id)?.focus(); break;
    case 'csend': sendComment(id); break;
    case 'play': { const c = S.checkins.find(x => x.id === id); if (c) playVoice(c); break; }
    case 'newhobby': S.nh = { name: '', emoji: '🏃', target: 2, period: 'week', days: [], vis: 'public', w: [] }; S.err = ''; hobbySheet(); break;
    case 'edithobby': { const h = HH(id); S.nh = { id, name: h.name, emoji: h.emoji, target: h.target, period: h.period, days: [...h.days], vis: h.vis, w: h.members.filter(u => u !== me) }; S.err = ''; hobbySheet(); break; }
    case 'leavehobby': {
      const h = HH(id);
      openSheet(`<div class="sh-h"><span class="em" style="background:${tint(h.hue)}">${esc(h.emoji)}</span><h3>${esc(h.name)}</h3></div><p class="mute" style="margin-top:12px">${esc(U(h.owner).name)} created this hobby. If you leave, it disappears from your list.</p><button class="primary" data-act="doleave" data-id="${id}">Leave hobby</button>`);
      break;
    }
    case 'doleave': await guard(async () => { await api.leaveHobby(id, me); closeSheet(); await refresh(); }); break;
    case 'emo': S.nh.emoji = el.dataset.e; hobbySheet(); break;
    case 'stp': S.nh.target = Math.max(1, Math.min(31, S.nh.target + Number(el.dataset.d))); hobbySheet(); break;
    case 'per': S.nh.period = el.dataset.p; if (S.nh.period !== 'week') S.nh.days = []; hobbySheet(); break;
    case 'dayt': { const i = Number(el.dataset.i), d = S.nh.days, k = d.indexOf(i); k < 0 ? d.push(i) : d.splice(k, 1); d.sort(); if (d.length) S.nh.target = d.length; hobbySheet(); break; }
    case 'wk': { const d = Number(el.dataset.d); S.wk = d === 0 ? 0 : S.wk + d; S.sel = null; render(true); break; }
    case 'selday': S.sel = Number(el.dataset.d); render(true); break;
    case 'approve': { const u = el.dataset.u, n = (S.pending.find(p => p.id === u) || {}).name; await guard(async () => { await api.approveMember(S.group.id, u); await refresh(); toast(`${n} joined ${S.group.name}`, false); }); break; }
    case 'decline': { const u = el.dataset.u; await guard(async () => { await api.removeMember(S.group.id, u); await refresh(); toast('Request declined', false); }); break; }
    case 'rmmember': {
      if (el.dataset.confirm !== '1') { el.dataset.confirm = '1'; el.innerHTML = '<span class="danger">Tap again to remove</span>'; break; }
      const u = el.dataset.u, n = U(u).name;
      await guard(async () => { await api.removeMember(S.group.id, u); S.prof = null; await refresh(); toast(`${n} was removed`, false); }); break;
    }
    case 'resetlink': await guard(async () => { S.group.invite_code = await api.resetInvite(S.group.id); inviteSheet(); toast('New link ready. The old one no longer works.', false); }); break;
    case 'vis': S.nh.vis = el.dataset.v; S.err = ''; hobbySheet(); break;
    case 'nhmate': { const w = S.nh.w, u = el.dataset.u, i = w.indexOf(u); i < 0 ? w.push(u) : w.splice(i, 1); hobbySheet(); break; }
    case 'savehobby': {
      const n = S.nh; n.name = n.name.trim();
      if (!n.name) { S.err = 'Give your hobby a name.'; return hobbySheet(); }
      if (n.vis === 'together' && !n.w.length) { S.err = 'Pick at least one friend to do it with.'; return hobbySheet(); }
      S.busy = true; hobbySheet();
      try {
        const hue = (EMO.find(x => x[0] === n.emoji) || [0, 200])[1];
        await api.saveHobby({ ...n, hue, w: n.vis === 'together' ? n.w : [] }, S.group.id, me);
        S.busy = false; const isNew = !n.id; closeSheet(); S.tab = isNew ? 'today' : S.tab; S.prof = null; S.last = null;
        await refresh(); toast(`${n.emoji} ${n.name} ${isNew ? 'added' : 'saved'}`, false);
      } catch (err) { S.busy = false; S.err = err.message; hobbySheet(); }
      break;
    }
    case 'archive':
      if (el.dataset.confirm !== '1') { el.dataset.confirm = '1'; el.innerHTML = '<span class="danger">Tap again to remove</span>'; break; }
      await guard(async () => { await api.archiveHobby(S.nh.id); closeSheet(); await refresh(); toast('Hobby removed', false); }); break;
    case 'editprof': S.pe = null; S.err = ''; profileSheet(); break;
    case 'peshuffle': S.pe.name = $('#pename').value; S.pe.bio = $('#pebio').value; S.pe.seed = Math.floor(Math.random() * 1e6); profileSheet(); break;
    case 'saveprof': {
      const name = $('#pename').value.trim(), bio = $('#pebio').value.trim();
      if (!name) { S.pe.bio = bio; S.err = 'Your name can’t be empty.'; return profileSheet(); }
      await guard(async () => { await api.updateProfile(me, { name, bio, avatar_seed: S.pe.seed }); closeSheet(); await refresh(); toast('Profile saved', false); });
      break;
    }
    case 'invite': inviteSheet(); break;
    case 'copylink': try { await navigator.clipboard.writeText(`${location.origin}/?join=${S.group.invite_code}`); el.textContent = 'Copied ✓'; } catch { el.textContent = 'Copy failed'; } break;
    case 'sharelink': navigator.share?.({ title: APP_NAME, text: `Join ${S.group.name} on ${APP_NAME}`, url: `${location.origin}/?join=${S.group.invite_code}` }).catch(() => {}); break;
    case 'nset': nsSheet(); break;
    case 'ntg': { const k = el.dataset.k; S.prefs[k] = !S.prefs[k]; el.setAttribute('aria-checked', String(S.prefs[k])); guard(() => api.savePrefs(me, S.prefs)); break; }
    case 'nfr': S.prefs.friends = el.dataset.v; nsSheet(); guard(() => api.savePrefs(me, S.prefs)); break;
    case 'nmute': { const u = el.dataset.u, on = !S.mutes.includes(u); on ? S.mutes.push(u) : S.mutes.splice(S.mutes.indexOf(u), 1); nsSheet(); guard(() => api.setMute(me, u, on)); break; }
  }
});

async function sendComment(id) {
  const i = $('#ci' + id), x = (i?.value || '').trim(); if (!x) return;
  i.value = '';
  await guard(async () => { await api.comment(id, ME(), x.slice(0, 300)); await refresh(); $('#ci' + id)?.focus(); });
}
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.dataset?.ci) { e.preventDefault(); sendComment(e.target.dataset.ci); }
  if (e.key === 'Escape' && $('#sw').classList.contains('open')) closeSheet();
});
document.addEventListener('input', e => { if (e.target.id === 'nhname' && S.nh) S.nh.name = e.target.value; });
document.addEventListener('change', async e => {
  if ((e.target.id !== 'ph' && e.target.id !== 'phg') || !S.draft) return;
  const f = e.target.files?.[0]; if (!f) return;
  try { const blob = await compressImage(f); if (S.draft.photoUrl) URL.revokeObjectURL(S.draft.photoUrl); S.draft.photoBlob = blob; S.draft.photoUrl = URL.createObjectURL(blob); updPrev(); }
  catch { showPostErr('Couldn’t read that photo. Try another one.'); }
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S.mode === 'app' && Date.now() - S.loadedAt > 20e3 && !$('#sw').classList.contains('open')) refresh().catch(() => {});
});

boot();
