export const $ = s => document.querySelector(s);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const rng = seed => { let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1; return () => (s = s * 16807 % 2147483647) / 2147483647; };

export const sod = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
export const pStart = (d, p) => { const x = sod(d); if (p === 'week') x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); if (p === 'month') x.setDate(1); return x; };
export const pShift = (d, p, n) => { const x = new Date(d); if (p === 'day') x.setDate(x.getDate() + n); else if (p === 'week') x.setDate(x.getDate() + 7 * n); else x.setMonth(x.getMonth() + n); return x; };
export const unit = (n, p) => `${n} ${p}${n === 1 ? '' : 's'}`;
export const per = { day: 'today', week: 'this week', month: 'this month' };
export const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
export function when(t) {
  const d = Math.round((sod(t) - sod(new Date())) / 864e5);
  const hm = t.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (d === 0) return `Today ${hm}`;
  if (d === -1) return `Yesterday ${hm}`;
  if (d > -7) return `${t.toLocaleDateString('en-GB', { weekday: 'long' })} ${hm}`;
  return t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
export function wave(seed, n = 26) { const r = rng(seed); return Array.from({ length: n }, () => `<i style="height:${Math.round(5 + r() * 19)}px"></i>`).join(''); }
export const hash = s => { let h = 7; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) % 2147483647; return h; };

const IC = {
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  two: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 19c0-3 3-5 6-5s6 2 6 5M15.5 14c3 0 5.5 1.5 5.5 4.5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
  flame: '<path d="M12 2.5c1 4 6 5.5 6 11.5a6 6 0 0 1-12 0c0-3 2-5 3-6 0 2 1 3 2 3 0-4-1-6 1-8.5z" fill="currentColor" stroke="none"/>',
  cam: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" stroke="none"/>',
  play: '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  smile: '<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5c1.8 2 5.2 2 7 0M9 9.5h.01M15 9.5h.01"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  wave: '<path d="M7 11V6a1.5 1.5 0 0 1 3 0v5M10 10V4.5a1.5 1.5 0 0 1 3 0V10M13 10V5.5a1.5 1.5 0 0 1 3 0V12M16 9.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-12.5 4.3L4 14.5a1.5 1.5 0 0 1 2.4-1.8L7 13.5"/>',
  shuffle: '<path d="M4 7h3c5 0 5 10 10 10h3M4 17h3c2 0 3-2 4-4M14 9c1-1 2-2 3-2h3M18 4l3 3-3 3M18 14l3 3-3 3"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
  trash: '<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/>',
  today: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>',
  feed: '<rect x="4" y="4" width="16" height="7" rx="2"/><rect x="4" y="14" width="16" height="6" rx="2"/>',
  me: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-7 8-7s8 3 8 7"/>',
};
export const ic = n => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[n]}</svg>`;

export const EMO = [['🏃', 14], ['📖', 265], ['🎸', 40], ['🧘', 330], ['✏️', 190], ['🥐', 30], ['🧹', 200], ['🎨', 290], ['🏊', 205], ['🌱', 120], ['🎧', 250], ['🍳', 45], ['🏋️', 0], ['🚴', 170], ['🎹', 230], ['📷', 310], ['🧶', 345], ['🗣️', 60]];
export const REACTIONS = ['🔥', '👏', '💪', '😂', '❤️'];
