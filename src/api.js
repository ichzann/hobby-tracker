import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });

const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

// ---------- auth
export const getSession = async () => (await sb.auth.getSession()).data.session;
export const onAuth = fn => sb.auth.onAuthStateChange((_e, s) => fn(s));
export const signUp = (email, password) => sb.auth.signUp({ email, password }).then(must);
export const signIn = (email, password) => sb.auth.signInWithPassword({ email, password }).then(must);
export const signOut = () => sb.auth.signOut();

// ---------- groups
export const myGroups = async uid => must(await sb.from('group_members').select('status, groups(id,name,invite_code,created_by)').eq('user_id', uid)).filter(r => r.groups).map(r => ({ ...r.groups, status: r.status }));
export const approveMember = async (g, u) => must(await sb.from('group_members').update({ status: 'active' }).eq('group_id', g).eq('user_id', u));
export const removeMember = async (g, u) => must(await sb.from('group_members').delete().eq('group_id', g).eq('user_id', u));
export const resetInvite = async g => must(await sb.rpc('reset_invite_code', { g }));
export const createGroup = async name => must(await sb.rpc('create_group', { group_name: name }));
export const joinGroup = async code => must(await sb.rpc('join_group', { code }));

// ---------- everything the app shows, in one go
export async function loadAll(groupId, uid) {
  const since = new Date(Date.now() - 400 * 864e5).toISOString();
  const [members, hobbies, prefs, mutes] = await Promise.all([
    sb.from('group_members').select('user_id, status, profiles(id,name,bio,avatar_seed)').eq('group_id', groupId).then(must),
    sb.from('hobbies').select('*, hobby_members(user_id)').eq('group_id', groupId).eq('archived', false).order('created_at').then(must),
    sb.from('notification_prefs').select('*').eq('user_id', uid).maybeSingle().then(must),
    sb.from('mutes').select('muted_user_id').eq('user_id', uid).then(must),
  ]);
  const ids = hobbies.map(h => h.id);
  const checkins = ids.length ? must(await sb.from('checkins')
    .select('*, checkin_with(user_id), reactions(user_id,emoji), comments(id,user_id,body,created_at)')
    .in('hobby_id', ids).gte('created_at', since).order('created_at', { ascending: false }).limit(5000)) : [];
  const users = {}, pending = [];
  for (const m of members) {
    const p = m.profiles ? { name: m.profiles.name, bio: m.profiles.bio, seed: m.profiles.avatar_seed } : { name: 'Someone', bio: '', seed: 1 };
    if (m.status === 'active') users[m.user_id] = p; else pending.push({ id: m.user_id, ...p });
  }
  return {
    users, pending,
    hobbies: hobbies.map(h => ({ id: h.id, owner: h.owner_id, name: h.name, emoji: h.emoji, hue: h.hue, target: h.target, period: h.period, days: h.days || [], vis: h.visibility, members: h.hobby_members.map(m => m.user_id) })),
    checkins: checkins.map(c => ({
      id: c.id, h: c.hobby_id, u: c.user_id, t: new Date(c.created_at), note: c.note, photo: c.photo_path, voice: c.voice_path, secs: c.voice_secs || 0,
      w: c.checkin_with.map(x => x.user_id),
      r: c.reactions.reduce((o, x) => ((o[x.emoji] ||= []).push(x.user_id), o), {}),
      cm: c.comments.sort((a, b) => a.created_at.localeCompare(b.created_at)).map(x => ({ id: x.id, u: x.user_id, x: x.body })),
    })),
    prefs: prefs || { together: true, friends: 'summary', social: true, remind: true, quiet: true },
    mutes: mutes.map(m => m.muted_user_id),
  };
}

// ---------- media
export async function upload(path, blob, contentType) {
  must(await sb.storage.from('media').upload(path, blob, { contentType, upsert: false }));
  return path;
}
export async function signedUrls(paths) {
  if (!paths.length) return {};
  const data = must(await sb.storage.from('media').createSignedUrls(paths, 3600));
  return Object.fromEntries(data.filter(d => d.signedUrl).map(d => [d.path, d.signedUrl]));
}
export const removeFiles = paths => paths.length ? sb.storage.from('media').remove(paths) : null;

// ---------- check-ins
export async function addCheckin({ id, hobby, uid, note, photo, voice, secs, withIds }) {
  must(await sb.from('checkins').insert({ id, hobby_id: hobby, user_id: uid, note, photo_path: photo, voice_path: voice, voice_secs: secs || null }));
  if (withIds.length) must(await sb.from('checkin_with').insert(withIds.map(u => ({ checkin_id: id, user_id: u }))));
}
export const deleteCheckin = async id => must(await sb.from('checkins').delete().eq('id', id));
export const react = async (checkin_id, user_id, emoji, on) => on
  ? must(await sb.from('reactions').insert({ checkin_id, user_id, emoji }))
  : must(await sb.from('reactions').delete().match({ checkin_id, user_id, emoji }));
export const comment = async (checkin_id, user_id, body) => must(await sb.from('comments').insert({ checkin_id, user_id, body }));

// ---------- hobbies
export async function saveHobby(h, groupId, uid) {
  const days = h.period === 'week' && h.days?.length ? [...h.days].sort() : null;
  const row = { name: h.name, emoji: h.emoji, hue: h.hue, target: days ? days.length : h.target, period: h.period, days, visibility: h.vis };
  let id = h.id;
  if (id) must(await sb.from('hobbies').update(row).eq('id', id));
  else id = must(await sb.from('hobbies').insert({ ...row, group_id: groupId, owner_id: uid }).select('id').single()).id;
  if (h.vis === 'together') {
    const cur = must(await sb.from('hobby_members').select('user_id').eq('hobby_id', id)).map(r => r.user_id);
    const want = [uid, ...h.w];
    const add = want.filter(u => !cur.includes(u)), del = cur.filter(u => !want.includes(u));
    if (add.length) must(await sb.from('hobby_members').insert(add.map(u => ({ hobby_id: id, user_id: u }))));
    if (del.length) must(await sb.from('hobby_members').delete().eq('hobby_id', id).in('user_id', del));
  }
  return id;
}
export const archiveHobby = async id => must(await sb.from('hobbies').update({ archived: true }).eq('id', id));
export const leaveHobby = async (id, uid) => must(await sb.from('hobby_members').delete().eq('hobby_id', id).eq('user_id', uid));

// ---------- profile and settings
export const updateProfile = async (uid, fields) => must(await sb.from('profiles').update(fields).eq('id', uid));
export const savePrefs = async (uid, p) => must(await sb.from('notification_prefs').upsert({ user_id: uid, together: p.together, friends: p.friends, social: p.social, remind: p.remind, quiet: p.quiet }));
export const setMute = async (uid, other, on) => on
  ? must(await sb.from('mutes').insert({ user_id: uid, muted_user_id: other }))
  : must(await sb.from('mutes').delete().match({ user_id: uid, muted_user_id: other }));
