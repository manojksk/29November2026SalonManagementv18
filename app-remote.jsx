const { useState, useEffect, useMemo, useDeferredValue } = React;

const displayFont = { fontFamily: "'Sora', ui-sans-serif, system-ui, sans-serif", fontWeight: 600 };
const inputCls = "w-full border border-stone-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400 focus:border-amber-400 bg-white";

/* ---------------- server API storage layer ---------------- */
// Table name -> URL path segment used by the server's REST API.
const TABLE_PATH = {
  customers: 'customers',
  staff: 'staff',
  services: 'services',
  bills: 'bills',
  membershipPlans: 'membership-plans',
  offerCodes: 'offer-codes',
  outreachLog: 'outreach-log',
  enquiries: 'enquiries',
  appointments: 'appointments',
  attendance: 'attendance',
  roster: 'roster',
  makeupBookings: 'makeup-bookings',
  stockEntries: 'stock-entries',
  pnlLiabilities: 'pnl-liabilities',
  expenses: 'expenses',
  payrollRecords: 'payroll-records',
  backbarProducts: 'backbar-products',
  stockMoves: 'stock-moves',
  purchaseOrders: 'purchase-orders',
  customerFollowups: 'customer-followups', // v18: follow-up notes on new customers who haven't come back
};

let authToken = null; // kept in memory only, never written to browser storage

class AuthError extends Error {}

async function apiFetch(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (authToken) headers['X-Auth-Token'] = authToken;
  const res = await fetch(path, { ...options, headers });
  if (res.status === 401) throw new AuthError('Session expired');
  if (!res.ok) {
    let msg = 'Request failed';
    try { msg = (await res.json()).error || msg; } catch (e) {}
    throw new Error(msg);
  }
  if (res.status === 204) return null;
  return res.json();
}

async function fetchBootstrapStatus() {
  return apiFetch('/api/bootstrap-status');
}
async function apiSetup(username, password) {
  const out = await apiFetch('/api/setup', { method: 'POST', body: JSON.stringify({ username, password }) });
  authToken = out.token;
  return out;
}
async function apiLogin(username, password) {
  const out = await apiFetch('/api/login', { method: 'POST', body: JSON.stringify({ username, password }) });
  authToken = out.token;
  return out;
}
async function apiLogout() {
  try { await apiFetch('/api/logout', { method: 'POST' }); } catch (e) {}
  authToken = null;
}
async function apiAddUser(username, password) {
  return apiFetch('/api/users', { method: 'POST', body: JSON.stringify({ username, password }) });
}
async function fetchAll() {
  return apiFetch('/api/all');
}
async function fetchPnlIncome(month) {
  return apiFetch(`/api/pnl?month=${encodeURIComponent(month)}`);
}
async function fetchPnlIncomeRange(from, to) {
  return apiFetch(`/api/pnl?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
}
async function apiUpdateSettings(patch) {
  return apiFetch('/api/settings', { method: 'PUT', body: JSON.stringify(patch) });
}
async function apiBackupNow() {
  return apiFetch('/api/backup', { method: 'POST' });
}

// Compares the previous and next array for one table and issues only the
// create/update/delete calls actually needed, so UI code can keep calling
// save*(wholeNewArray) exactly like before with no changes at call sites.
async function diffAndSync(table, oldArr, newArr) {
  const path = TABLE_PATH[table];
  const oldById = {}; oldArr.forEach(r => { oldById[r.id] = r; });
  const newById = {}; newArr.forEach(r => { newById[r.id] = r; });
  const serverUpdates = [];
  for (const r of newArr) {
    if (!oldById[r.id]) {
      const created = await apiFetch(`/api/${path}`, { method: 'POST', body: JSON.stringify(r) });
      if (created) serverUpdates.push(created);
    } else if (JSON.stringify(oldById[r.id]) !== JSON.stringify(r)) {
      await apiFetch(`/api/${path}/${r.id}`, { method: 'PUT', body: JSON.stringify(r) });
    }
  }
  for (const r of oldArr) {
    if (!newById[r.id]) {
      await apiFetch(`/api/${path}/${r.id}`, { method: 'DELETE' });
    }
  }
  return serverUpdates;
}

/* ---------------- date & format helpers ---------------- */
function localDateStr(d) {
  // Extracts the LOCAL calendar date directly (no UTC conversion) -- toISOString()
  // converts through UTC first, which silently shifts the date by a day in any
  // timezone ahead of UTC (like IST, UTC+5:30). This is the safe way to turn a
  // Date into a 'YYYY-MM-DD' string that matches what the person actually sees.
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function todayISO() { return localDateStr(new Date()); }
function nowISO() { return new Date().toISOString(); }
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
function fmtDate(d) { if (!d) return '—'; const dt = new Date(d); if (isNaN(dt)) return '—'; return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }); }
function fmtDateTime(d) { if (!d) return '—'; const dt = new Date(d); if (isNaN(dt)) return '—'; return dt.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
function fmtINR(n) { return '₹' + Math.round(n || 0).toLocaleString('en-IN'); }
function startOfWeek(d) { const dt = new Date(d); const day = dt.getDay(); const diff = (day === 0 ? -6 : 1 - day); const monday = new Date(dt); monday.setDate(dt.getDate() + diff); monday.setHours(0, 0, 0, 0); return monday; }
function endOfWeek(d) { const s = startOfWeek(d); const e = new Date(s); e.setDate(s.getDate() + 6); e.setHours(23, 59, 59, 999); return e; }
function diffMinutes(startHHMM, endHHMM) {
  if (!startHHMM || !endHHMM) return null;
  const sp = startHHMM.split(':').map(Number);
  const ep = endHHMM.split(':').map(Number);
  if (sp.length < 2 || ep.length < 2) return null;
  let mins = (ep[0] * 60 + ep[1]) - (sp[0] * 60 + sp[1]);
  if (mins < 0) mins += 24 * 60;
  return mins;
}
function calcOT(minutesWorked, standardMinutes = 540, otRatePerHour = 50, minOtMinutes = 30) {
  const otMin = Math.max(0, minutesWorked - standardMinutes);
  if (otMin < minOtMinutes) return { otMinutes: otMin, otPay: 0 };
  return { otMinutes: otMin, otPay: Math.round((otMin / 60) * otRatePerHour) };
}
function calcIncentive(netSales, dailyTarget, incentivePercent) {
  return netSales >= (dailyTarget || 0) ? Math.round(netSales * ((incentivePercent || 0) / 100)) : 0;
}
// Gross (GST-inclusive) sales credited to one staff member on one date: their
// services after bill discount, plus the bill's untracked Product Amount when they
// are the bill's first staff. Makeup money is excluded (v17: tracked on the booking).
function staffGrossSalesForDate(bills, staffId, dateStr) {
  let total = 0;
  bills.forEach(b => {
    if ((b.date || '').slice(0, 10) !== dateStr) return;
    (b.items || []).forEach(it => {
      if (itemStaffId(it, b) === staffId) total += itemNetRevenue(it, b);
    });
    if (b.items && b.items.length && itemStaffId(b.items[0], b) === staffId) {
      total += (b.productAmount || 0);
    }
  });
  return total;
}
// v17 fix (#5): incentive Net Sales removes GST with the same rule Reports and P&L use (Gross - 4.7%).
function staffNetSalesForDate(bills, staffId, dateStr) {
  return staffGrossSalesForDate(bills, staffId, dateStr) * NET_FROM_GROSS_FACTOR;
}
function isWeekendDate(dateStr) {
  const [y, m, d] = (dateStr || '').split('-').map(Number);
  if (!y) return false;
  const day = new Date(y, m - 1, d).getDay();
  return day === 0 || day === 6;
}
// v17 (#7): separate weekday (Mon-Fri) and weekend (Sat-Sun) daily targets; older staff records fall back to dailyTarget.
function staffTargets(person) {
  const legacy = Number(person && person.dailyTarget) || 0;
  const pick = v => (v != null && v !== '' ? Number(v) || 0 : legacy);
  return { weekday: pick(person && person.weekdayTarget), weekend: pick(person && person.weekendTarget) };
}
function staffTargetForDate(person, dateStr) {
  if (!person) return 0;
  const legacy = Number(person.dailyTarget) || 0;
  if (isWeekendDate(dateStr)) return person.weekendTarget != null && person.weekendTarget !== '' ? Number(person.weekendTarget) || 0 : legacy;
  return person.weekdayTarget != null && person.weekdayTarget !== '' ? Number(person.weekdayTarget) || 0 : legacy;
}
// v17 (#6): combo services done by this staff on this date, with the fixed per-combo incentive set on each service.
function staffCombosForDate(bills, staffId, dateStr, servicesById) {
  const combos = [];
  bills.forEach(b => {
    if ((b.date || '').slice(0, 10) !== dateStr) return;
    (b.items || []).forEach(it => {
      const svc = servicesById[it.serviceId];
      if (svc && svc.category === 'Combo' && itemStaffId(it, b) === staffId) combos.push({ name: svc.name, amount: Number(svc.comboIncentive) || 0, invoiceNumber: b.invoiceNumber });
    });
  });
  return combos;
}
// Combo incentive is paid only on days the staff member misses their daily target (when the
// target is met they get the normal % incentive, which already includes the combo's value).
function calcComboIncentive(targetMet, combos) {
  return targetMet ? 0 : combos.reduce((s, c) => s + c.amount, 0);
}

/* ---------------- business logic helpers ---------------- */
function getAge(dob) {
  if (!dob) return null;
  const d = new Date(dob);
  if (isNaN(d)) return null;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age--;
  return age;
}
function getAgeBracket(dob) {
  const age = getAge(dob);
  if (age === null) return 'Unknown';
  if (age < 25) return 'Under 25';
  if (age < 40) return '25–39';
  if (age < 55) return '40–54';
  return '55+';
}
function isPremiumBill(bill, servicesById) {
  return bill.items.some(it => servicesById[it.serviceId] && servicesById[it.serviceId].category === 'Premium');
}
function itemStaffId(item, bill) { return item.staffId || bill.staffId || ''; }

// ---- Dashboard color palette: existing brand (stone/amber) stays for the shell;
// this curated set is used specifically for Dashboard data visualization ----
const DASH_GOLD = '#B45309';
const DASH_CORAL = '#E11D48';
const DASH_TEAL = '#0D9488';
const DASH_VIOLET = '#7C3AED';
const DASH_SKY = '#0284C7';
const DASH_SOURCE_COLORS = { 'In-Salon': DASH_TEAL, 'Phone': DASH_SKY, 'Whatsapp': DASH_GOLD, 'JustDial': DASH_VIOLET, 'Instagram': DASH_CORAL };

function dashCardStyle(hex) {
  return { background: `linear-gradient(135deg, ${hex}22, ${hex}0d)`, borderColor: hex + '40' };
}
const DASH_CARD = 'rounded-2xl border p-5';

function DashAreaChart({ data, height = 170, color = DASH_GOLD }) {
  const width = 600;
  const max = Math.max(...data.map(d => d.value), 1);
  const stepX = width / (data.length - 1 || 1);
  const points = data.map((d, i) => [i * stepX, height - (d.value / max) * (height - 24) - 10]);
  const linePath = points.map((p, i) => (i === 0 ? 'M' : 'L') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
  const areaPath = linePath + ` L${width},${height} L0,${height} Z`;
  const gradId = 'dashgrad-' + color.replace('#', '');
  return (
    <svg width="100%" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" style={{ overflow: 'visible' }}>
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.32" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path d={linePath} fill="none" stroke={color} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
      {points.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r="4" fill="white" stroke={color} strokeWidth="2.5" />)}
    </svg>
  );
}

function DashDonut({ segments, size = 108, strokeWidth = 15 }) {
  const total = segments.reduce((s, x) => s + x.value, 0) || 1;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#f5f5f4" strokeWidth={strokeWidth} />
        {segments.map((seg, i) => {
          const frac = seg.value / total;
          const dash = frac * circumference;
          const el = <circle key={i} cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={seg.color} strokeWidth={strokeWidth} strokeDasharray={`${dash} ${circumference - dash}`} strokeDashoffset={-offset} strokeLinecap="butt" />;
          offset += dash;
          return el;
        })}
      </g>
    </svg>
  );
}

function DashHBar({ label, value, max, color }) {
  const pct = max ? (value / max) * 100 : 0;
  return (
    <div className="mb-3">
      <div className="flex justify-between text-xs mb-1">
        <span className="text-stone-600 font-medium">{label}</span>
        <span className="text-stone-500">{fmtINR(value)}</span>
      </div>
      <div className="w-full bg-white/60 rounded-full h-2.5">
        <div className="h-2.5 rounded-full transition-all" style={{ width: `${pct}%`, background: `linear-gradient(90deg, ${color}99, ${color})` }} />
      </div>
    </div>
  );
}

function DashStatChip({ icon, label, value, color }) {
  return (
    <div className="rounded-xl border p-3 flex items-center gap-3" style={{ background: `linear-gradient(135deg, ${color}20, ${color}0c)`, borderColor: color + '35' }}>
      <div className="w-9 h-9 rounded-lg flex items-center justify-center text-base flex-shrink-0" style={{ background: color + '30' }}>{icon}</div>
      <div>
        <div className="text-lg leading-tight" style={displayFont}>{value}</div>
        <div className="text-xs text-stone-500">{label}</div>
      </div>
    </div>
  );
}


function itemNetRevenue(item, bill) {
  const discountPercent = Number(bill.discountPercent) || 0;
  return (Number(item.price) || 0) * (1 - discountPercent / 100);
}
// v18.1: visits / spend / last visit for EVERY customer in one pass over the bills.
// Looking these up per customer (bills.filter for each one) got slow once the salon
// passed ~1,500 customers and ~2,500 bills. Results match customerStats() exactly.
const _statsCache = new WeakMap();
function customerStatsIndex(bills) {
  if (bills && _statsCache.has(bills)) return _statsCache.get(bills);
  const idx = new Map();
  (bills || []).forEach(b => {
    if (!b.customerId) return;
    let e = idx.get(b.customerId);
    if (!e) { e = { totalSpend: 0, totalVisits: 0, lastVisit: null, _t: -Infinity }; idx.set(b.customerId, e); }
    e.totalSpend += (b.total || 0);
    e.totalVisits += 1;
    if (b.date && (e.lastVisit === null || b.date > e.lastVisit)) e.lastVisit = b.date;
    const t = b.date ? new Date(b.date).getTime() : NaN;
    if (!isNaN(t) && t > e._t) { e._t = t; e.lastVisitByTime = b.date; }
  });
  if (bills) _statsCache.set(bills, idx);
  return idx;
}
const EMPTY_STATS = { totalSpend: 0, totalVisits: 0, lastVisit: null };
function statsFor(idx, customerId) { return idx.get(customerId) || EMPTY_STATS; }
function customerStats(customerId, bills) {
  const cb = bills.filter(b => b.customerId === customerId);
  const totalSpend = cb.reduce((s, b) => s + (b.total || 0), 0);
  const totalVisits = cb.length;
  const lastVisit = cb.length ? cb.map(b => b.date).sort().slice(-1)[0] : null;
  return { totalSpend, totalVisits, lastVisit };
}
// v18: first-visit facts per customer, built from bills. A "visit" is a distinct bill day,
// so two bills on the same day still count as one visit.
function customerVisitIndex(bills) {
  const idx = {};
  (bills || []).forEach(b => {
    const d = billDayStr(b); if (!b.customerId || !d) return;
    let e = idx[b.customerId];
    if (!e) e = idx[b.customerId] = { first: d, last: d, days: new Set(), firstBills: [] };
    e.days.add(d);
    if (d < e.first) e.first = d;
    if (d > e.last) e.last = d;
  });
  (bills || []).forEach(b => { const e = idx[b.customerId]; if (e && billDayStr(b) === e.first) e.firstBills.push(b); });
  Object.values(idx).forEach(e => { e.visits = e.days.size; });
  return idx;
}
function daysSinceStr(fromStr, toStr) { return Math.round((parseLocalDate(toStr) - parseLocalDate(fromStr)) / 86400000); }
function newCustomersBetween(customers, visitIdx, from, to) {
  return (customers || []).filter(c => { const e = visitIdx[c.id]; return e && e.first >= from && e.first <= to; });
}
const NOT_RETURNED_DAYS = 25;          // default "not back for at least" threshold
const NOT_RETURNED_WINDOW_DAYS = 90;   // dashboard only counts first visits from the last 90 days
const FOLLOWUP_STATUSES = ['Called', 'No answer', 'WhatsApp sent', 'Will visit', 'Booked appointment', 'Not interested'];
function followupBucket(status) { if (!status) return 'none'; return (status === 'Booked appointment' || status === 'Not interested') ? 'done' : 'pending'; }
function followupTone(status) { if (!status) return 'p-o'; if (status === 'Not interested') return 'p-bad'; if (status === 'Booked appointment' || status === 'Will visit') return 'p-good'; return 'p-warn'; }
function followupsByCustomer(followups) {
  const map = {};
  (followups || []).forEach(f => { (map[f.customerId] = map[f.customerId] || []).push(f); });
  Object.values(map).forEach(arr => arr.sort((a, b) => (a.at || '').localeCompare(b.at || '')));
  return map;
}
function notReturnedCustomers(customers, visitIdx, minDays, fromFirst, toFirst, todayStr) {
  return (customers || []).filter(c => {
    const e = visitIdx[c.id];
    if (!e || e.visits !== 1) return false;
    if (daysSinceStr(e.first, todayStr) < minDays) return false;
    if (fromFirst && e.first < fromFirst) return false;
    if (toFirst && e.first > toFirst) return false;
    return true;
  });
}
function billServiceNames(billsArr, servicesById) {
  const names = [];
  billsArr.forEach(b => (b.items || []).forEach(it => { const n = servicesById[it.serviceId] ? servicesById[it.serviceId].name : 'Service'; if (!names.includes(n)) names.push(n); }));
  return names.join(', ');
}
function billStaffNames(billsArr, staffById) {
  const names = [];
  billsArr.forEach(b => (b.items || []).forEach(it => { const sid = it.staffId || b.staffId; const n = staffById[sid] ? staffById[sid].name : ''; if (n && !names.includes(n)) names.push(n); }));
  return names.join(', ');
}

function calcBillTotals(items, discountPercent) {
  const subtotal = items.reduce((s, it) => s + (Number(it.price) || 0), 0);
  const discountAmount = subtotal * ((Number(discountPercent) || 0) / 100);
  const total = Math.max(0, subtotal - discountAmount);
  return { subtotal, discountAmount, total };
}
function computeStaffMetrics(bills, staffId, start, end, servicesById) {
  const inRange = bills.filter(b => new Date(b.date) >= start && new Date(b.date) <= end);
  const myItems = []; // { bill, item } pairs where THIS staff did the item
  inRange.forEach(b => (b.items || []).forEach(it => {
    if (itemStaffId(it, b) === staffId) myItems.push({ bill: b, item: it });
  }));
  const revenue = myItems.reduce((s, { bill, item }) => s + itemNetRevenue(item, bill), 0);
  const uniqueCustomers = new Set(myItems.map(({ bill }) => bill.customerId)).size;
  const billIdsForStaff = new Set(myItems.map(({ bill }) => bill.id)); // bills where this staff did >=1 item
  const totalBills = billIdsForStaff.size;
  const abv = totalBills ? revenue / totalBills : 0;
  const premiumBillIds = new Set(myItems.filter(({ item }) => servicesById[item.serviceId] && servicesById[item.serviceId].category === 'Premium').map(({ bill }) => bill.id));
  const premiumConversion = totalBills ? (premiumBillIds.size / totalBills * 100) : 0;
  let totalMins = 0, itemCount = 0, standardMinsTotal = 0;
  myItems.forEach(({ item: it }) => {
    if (typeof it.durationMins === 'number') { totalMins += it.durationMins; itemCount++; }
    const svc = servicesById[it.serviceId];
    if (svc) standardMinsTotal += (svc.standardMins || 0);
  });
  const avgServiceMins = itemCount ? totalMins / itemCount : 0;
  const avgStandardMins = itemCount ? standardMinsTotal / itemCount : 0;
  return { staffId, revenue, uniqueCustomers, totalBills, abv, premiumConversion, avgServiceMins, avgStandardMins, itemCount };
}
function computeServiceStats(bills, services) {
  const map = {};
  services.forEach(s => { map[s.id] = { service: s, revenue: 0, count: 0, totalMins: 0 }; });
  bills.forEach(b => (b.items || []).forEach(it => {
    if (!map[it.serviceId]) return;
    map[it.serviceId].revenue += (it.price || 0);
    map[it.serviceId].count += 1;
    map[it.serviceId].totalMins += (it.durationMins || 0);
  }));
  return Object.values(map).map(m => ({ ...m, avgMins: m.count ? m.totalMins / m.count : 0 })).sort((a, b) => b.revenue - a.revenue);
}
function computeAgeBracketStats(bills, customers, servicesById) {
  const brackets = ['Under 25', '25–39', '40–54', '55+', 'Unknown'];
  const map = {};
  brackets.forEach(b => { map[b] = { bracket: b, revenue: 0, bills: 0, premiumBills: 0 }; });
  const custById = {};
  customers.forEach(c => { custById[c.id] = c; });
  bills.forEach(b => {
    const cust = custById[b.customerId];
    const bracket = cust ? getAgeBracket(cust.dob) : 'Unknown';
    map[bracket].revenue += (b.total || 0);
    map[bracket].bills += 1;
    if (isPremiumBill(b, servicesById)) map[bracket].premiumBills += 1;
  });
  return brackets.map(b => ({ ...map[b], premiumPct: map[b].bills ? (map[b].premiumBills / map[b].bills * 100) : 0 }));
}
function computeInactive(customers, bills, thresholdDays) {
  const idx = customerStatsIndex(bills); // v18.1: one pass instead of one per customer
  return customers.map(c => {
    const st = idx.get(c.id);
    const lastVisit = st ? (st.lastVisitByTime || st.lastVisit) : null;
    const refDate = lastVisit || c.joinDate;
    if (!refDate) return null;
    const days = Math.floor((Date.now() - new Date(refDate).getTime()) / 86400000);
    if (days < thresholdDays) return null;
    return { ...c, lastVisit, daysSince: days };
  }).filter(Boolean).sort((a, b) => b.daysSince - a.daysSince);
}
function computeBirthdays(customers, windowDays) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return customers.filter(c => c.dob).map(c => {
    const dob = new Date(c.dob);
    if (isNaN(dob)) return null;
    let next = new Date(today.getFullYear(), dob.getMonth(), dob.getDate());
    if (next < today) next = new Date(today.getFullYear() + 1, dob.getMonth(), dob.getDate());
    const daysAway = Math.round((next - today) / 86400000);
    return { ...c, daysAway };
  }).filter(c => c && c.daysAway <= (windowDays || 7)).sort((a, b) => a.daysAway - b.daysAway);
}
function normalizePhone(phone) { return (phone || '').replace(/\D/g, ''); }
function findCustomerByPhone(customers, phone, excludeId) {
  const normalized = normalizePhone(phone);
  if (!normalized) return null;
  return customers.find(c => c.id !== excludeId && normalizePhone(c.phone) === normalized) || null;
}

function membershipStatus(customer) {
  if (!customer.membershipPlanId || !customer.membershipEnd) return 'None';
  return new Date(customer.membershipEnd) >= new Date() ? 'Active' : 'Expired';
}

/* ---------------- GST / sales helpers ---------------- */
const GST_RATE = 0.05;
const NET_FROM_GROSS_FACTOR = 1 - 0.047; // per salon's own rule: Net = Gross - 4.7% of Gross
// v17: salon sales = services + untracked Product Amount + tracked retail products sold.
// Makeup advances on older bills are no longer counted -- makeup money lives on the booking.
function retailSaleTotal(bill) { return (bill.retailProducts || []).reduce((s, rp) => s + (Number(rp.salePrice) || 0) * (Number(rp.quantity) || 0), 0); }
function billProductSales(bill) { return (bill.productAmount || 0) + retailSaleTotal(bill); }
function billGross(bill) { return (bill.total || 0) + billProductSales(bill); }
function billNet(bill) { return billGross(bill) * NET_FROM_GROSS_FACTOR; }
function billPayments(bill) {
  // Bills created before split-payment support only have a single paymentMode
  // string -- fall back to treating that as one payment covering the full total.
  if (bill.payments && bill.payments.length) return bill.payments;
  if (bill.paymentMode) return [{ mode: bill.paymentMode, amount: bill.total || 0 }];
  return [];
}
function billPaymentSummary(bill) {
  const payments = billPayments(bill);
  if (payments.length === 0) return '—';
  if (payments.length === 1) return payments[0].mode;
  return payments.map(p => p.mode).join(' + ');
}
function inDateRange(dateStr, fromStr, toStr) {
  const d = new Date(dateStr);
  const from = new Date(fromStr); from.setHours(0, 0, 0, 0);
  const to = new Date(toStr); to.setHours(23, 59, 59, 999);
  return d >= from && d <= to;
}
function daysBetweenInclusive(fromStr, toStr) {
  const from = new Date(fromStr); from.setHours(0, 0, 0, 0);
  const to = new Date(toStr); to.setHours(0, 0, 0, 0);
  return Math.round((to - from) / 86400000) + 1;
}
function parseLocalDate(str) { const [y, m, d] = (str || '').slice(0, 10).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); }
function addDaysStr(str, n) { const d = parseLocalDate(str); d.setDate(d.getDate() + n); return localDateStr(d); }
// v17 (#9): the salon's working month runs from cycleStartDay (default the 11th) to the day before it next month.
function cycleRangeFor(dateStr, startDay) {
  const sd = Math.min(28, Math.max(1, Number(startDay) || 1));
  const d = parseLocalDate(dateStr);
  let y = d.getFullYear(), m = d.getMonth();
  if (d.getDate() < sd) { m -= 1; if (m < 0) { m = 11; y -= 1; } }
  const from = new Date(y, m, sd);
  const to = new Date(y, m + 1, sd - 1);
  return { from: localDateStr(from), to: localDateStr(to) };
}
function fmtRange(fromStr, toStr) {
  const a = parseLocalDate(fromStr), b = parseLocalDate(toStr);
  const sameYear = a.getFullYear() === b.getFullYear();
  const fa = a.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
  const fb = b.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  return fromStr === toStr ? fb : `${fa} – ${fb}`;
}
function prorateTarget(monthlyTarget, fromStr, toStr) {
  const days = Math.max(0, daysBetweenInclusive(fromStr, toStr));
  return (Number(monthlyTarget) || 0) * (days / 30.44);
}
function computeGenderStats(bills, customers) {
  const genders = ['Female', 'Male', 'Other', 'Unknown'];
  const map = {};
  genders.forEach(g => { map[g] = { gender: g, visits: 0, revenue: 0, premiumVisits: 0 }; });
  const custById = {}; customers.forEach(c => { custById[c.id] = c; });
  bills.forEach(b => {
    const cust = custById[b.customerId];
    const g = (cust && cust.gender) ? cust.gender : 'Unknown';
    const bucket = genders.includes(g) ? g : 'Other';
    map[bucket].visits += 1;
    map[bucket].revenue += billGross(b);
  });
  return genders.map(g => map[g]);
}

/* ---------------- export & messaging helpers ---------------- */
function downloadText(filename, text, mime) {
  const blob = new Blob([text], { type: mime || 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function downloadJSON(filename, obj) { downloadText(filename, JSON.stringify(obj, null, 2), 'application/json'); }
function toCSV(rows) {
  if (!rows || !rows.length) return '';
  const headers = Object.keys(rows[0]);
  const esc = (v) => `"${String(v === undefined || v === null ? '' : v).replace(/"/g, '""')}"`;
  const lines = [headers.join(',')].concat(rows.map(r => headers.map(h => esc(r[h])).join(',')));
  return lines.join('\n');
}
function waLink(phone, message) {
  const digits = (phone || '').replace(/\D/g, '');
  const withCountry = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${withCountry}?text=${encodeURIComponent(message)}`;
}
function generateCode(prefix) { return `${prefix}${Math.random().toString(36).slice(2, 6).toUpperCase()}`; }
function inactiveMessage(salonName, name, code, pct) { return `Hi ${name}! We've missed you at ${salonName}. Here's ${pct}% off your next visit with code ${code}. Valid for 15 days — book your slot soon!`; }
function birthdayMessage(salonName, name, code, pct) { return `Happy Birthday ${name}! From all of us at ${salonName}, enjoy ${pct}% off any service this month with code ${code}. See you soon!`; }

/* ---------------- small UI atoms ---------------- */
function StatCard({ label, value, tone, sub }) {
  const color = tone === 'accent' ? 'var(--primary)' : tone === 'good' ? 'var(--good)' : 'var(--ink)';
  return (
    <div className="sm-kpi">
      <div className="l">{label}</div>
      <div className="v" style={{ color }}>{value}</div>
      {sub && <div className="d">{sub}</div>}
    </div>
  );
}

function Badge({ children, tone }) {
  const map = { default: 'p-o', premium: 'p-f', active: 'p-good', warn: 'p-warn', danger: 'p-bad', gold: 'p-gold', male: 'p-m', teal: 'p-teal' };
  return <span className={`sm-pill ${map[tone] || map.default}`}>{children}</span>;
}
function GenderPill({ gender }) {
  if (!gender) return <span className="sm-faint">—</span>;
  return <span className={`sm-pill ${gender === 'Female' ? 'p-f' : gender === 'Male' ? 'p-m' : 'p-o'}`}>{gender}</span>;
}
function SearchBox({ value, onChange, placeholder, label }) {
  return (
    <div className="sm-search">
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5 14 14" /></svg>
      <input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-label={label || placeholder} />
    </div>
  );
}
function Seg({ options, value, onChange, label }) {
  return (
    <div className="sm-seg" role="group" aria-label={label}>
      {options.map(o => {
        const v = typeof o === 'string' ? o : o.value; const l = typeof o === 'string' ? (o || 'All') : o.label;
        return <button key={v} type="button" aria-pressed={value === v ? 'true' : 'false'} onClick={() => onChange(v)}>{l}</button>;
      })}
    </div>
  );
}
const GENDER_FILTERS = [{ value: '', label: 'All' }, { value: 'Female', label: 'Female' }, { value: 'Male', label: 'Male' }, { value: 'Other', label: 'Other' }];
function matchesGender(gender, filter) {
  if (!filter) return true;
  if (filter === 'Other') return gender !== 'Female' && gender !== 'Male';
  return gender === filter;
}

function Modal({ title, onClose, children, wide }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(30,14,20,.5)' }} onClick={onClose}>
      <div className={`bg-white w-full ${wide ? 'max-w-2xl' : 'max-w-md'} overflow-y-auto`} style={{ maxHeight: '90vh', borderRadius: 16, boxShadow: '0 20px 60px rgba(30,14,20,.3)' }} onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200 sticky top-0 bg-white" style={{ zIndex: 2 }}>
          <h3 className="text-lg text-stone-800" style={displayFont}>{title}</h3>
          <button onClick={onClose} aria-label="Close" className="p-1 rounded hover:bg-stone-100 text-stone-500 text-lg leading-none px-2">×</button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label className="block mb-3 text-sm">
      <span className="block text-xs font-medium text-stone-500 mb-1">{label}</span>
      {children}
    </label>
  );
}
function EmptyState({ title, sub }) {
  return (
    <div className="text-center py-12 text-stone-400">
      <div className="text-stone-600 text-sm font-medium">{title}</div>
      {sub && <div className="text-xs mt-1">{sub}</div>}
    </div>
  );
}
function SectionHeader({ title, action, sub }) {
  return (
    <div className="sm-head">
      <div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
      {action}
    </div>
  );
}

/* ---------------- setup / login screens ---------------- */
function AuthShell({ title, subtitle, children }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-stone-50 px-4">
      <div className="bg-white border border-stone-200 rounded-xl p-8 max-w-sm w-full">
        <div className="text-amber-600 text-xs uppercase tracking-widest mb-2 text-center">Salon Ops</div>
        <h1 className="text-2xl mb-2 text-stone-800 text-center" style={displayFont}>{title}</h1>
        {subtitle && <p className="text-sm text-stone-500 mb-6 text-center">{subtitle}</p>}
        {children}
      </div>
    </div>
  );
}

function SetupScreen({ onDone }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    setError('');
    if (!username.trim()) { setError('Choose a username'); return; }
    if (password.length < 6) { setError('Password must be at least 6 characters'); return; }
    if (password !== confirm) { setError('Passwords do not match'); return; }
    setLoading(true);
    try {
      const out = await apiSetup(username.trim(), password);
      onDone(out.username, out.role);
    } catch (e) {
      setError(e.message || 'Could not create the account');
    } finally { setLoading(false); }
  };

  return (
    <AuthShell title="Set Up This Salon" subtitle="This is the first time the app has run here. Create the owner login — you can add your manager and family as separate logins afterwards.">
      <Field label="Username"><input className={inputCls} value={username} onChange={e => setUsername(e.target.value)} autoFocus /></Field>
      <Field label="Password"><input type="password" className={inputCls} value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 6 characters" /></Field>
      <Field label="Confirm Password"><input type="password" className={inputCls} value={confirm} onChange={e => setConfirm(e.target.value)} onKeyDown={e => e.key === 'Enter' && submit()} /></Field>
      {error && <div className="text-sm text-red-600 mb-3">{error}</div>}
      <button onClick={submit} disabled={loading} className="w-full bg-amber-700 hover:bg-amber-800 text-white text-sm px-4 py-3 rounded-md disabled:opacity-50">
        {loading ? 'Creating…' : 'Create Account & Continue'}
      </button>
      <p className="text-xs text-stone-400 mt-5 text-center">Your customer and billing data lives only on this server's computer — never in this browser.</p>
    </AuthShell>
  );
}

function LoginScreen({ onDone }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    setError('');
    if (!username.trim() || !password) { setError('Enter your username and password'); return; }
    setLoading(true);
    try {
      const out = await apiLogin(username.trim(), password);
      onDone(out.username, out.role);
    } catch (e) {
      setError(e.message || 'Could not log in');
    } finally { setLoading(false); }
  };

  return (
    <AuthShell title="Salon Manager" subtitle="Log in to continue.">
      <Field label="Username"><input className={inputCls} value={username} onChange={e => setUsername(e.target.value)} autoFocus /></Field>
      <Field label="Password"><input type="password" className={inputCls} value={password} onChange={e => setPassword(e.target.value)} onKeyDown={e => e.key === 'Enter' && submit()} /></Field>
      {error && <div className="text-sm text-red-600 mb-3">{error}</div>}
      <button onClick={submit} disabled={loading} className="w-full bg-amber-700 hover:bg-amber-800 text-white text-sm px-4 py-3 rounded-md disabled:opacity-50">
        {loading ? 'Logging in…' : 'Log In'}
      </button>
      <p className="text-xs text-stone-400 mt-5 text-center">For your security, logging in again is required each time you reopen the app — nothing is kept in this browser between visits.</p>
    </AuthShell>
  );
}

/* ---------------- sidebar ---------------- */
const NAV_GROUPS = [
  { label: 'Daily', items: [
    { key: 'dashboard', label: 'Dashboard', icon: 'grid' },
    { key: 'billing', label: 'Billing', icon: 'receipt' },
    { key: 'customers', label: 'Customers', icon: 'user' },
    { key: 'appointments', label: 'Appointments', icon: 'calendar' },
    { key: 'enquiries', label: 'Enquiries', icon: 'chat' },
    { key: 'makeup', label: 'Makeup Bookings', icon: 'star' },
  ] },
  { label: 'Stock', items: [
    { key: 'stock', label: 'Stock & Orders', icon: 'box' },
    { key: 'inventory', label: 'Product Inventory', icon: 'bag' },
    { key: 'manage-products', label: 'Manage Products', icon: 'tag' },
  ] },
  { label: 'Team', items: [
    { key: 'staff', label: 'Staff', icon: 'users' },
    { key: 'services', label: 'Services', icon: 'scissors' },
    { key: 'attendance', label: 'Attendance', icon: 'check' },
    { key: 'roster', label: 'Shift Roster', icon: 'rows' },
    { key: 'payroll', label: 'OT & Incentives', icon: 'clock' },
  ] },
  { label: 'Grow', items: [
    { key: 'memberships', label: 'Memberships', icon: 'crown' },
    { key: 'outreach', label: 'Outreach', icon: 'send' },
    { key: 'reports', label: 'Reports', icon: 'chart' },
    { key: 'assistant', label: 'Assistant', icon: 'spark' },
  ] },
  { label: 'Admin', items: [
    { key: 'expenses', label: 'Expenses', icon: 'wallet' },
    { key: 'backup', label: 'Backup', icon: 'save' },
  ] },
];
const NAV = NAV_GROUPS.flatMap(g => g.items);
const ADMIN_NAV = [{ key: 'admin-pnl', label: 'Admin — P&L', icon: 'chart' }];
const NAV_ICONS = {
  grid: 'M2 2h5v5H2zM9 2h5v8H9zM2 9h5v5H2zM9 12h5v2H9z', receipt: 'M4 1.5h8v13l-2-1.2-2 1.2-2-1.2-2 1.2zM6 5h4M6 8h4',
  user: 'M8 2a3 3 0 1 1 0 6a3 3 0 1 1 0-6zM2.5 14c.8-3 3-4.5 5.5-4.5s4.7 1.5 5.5 4.5', calendar: 'M2 3.5h12v10H2zM2 6.5h12M5 2v3M11 2v3',
  chat: 'M2 3h12v8H6l-3 2.5V11H2z', star: 'M8 1.5l1.8 3.7 4 .6-2.9 2.8.7 4L8 10.7 4.4 12.6l.7-4L2.2 5.8l4-.6z',
  box: 'M2 5l6-3 6 3v6l-6 3-6-3zM2 5l6 3 6-3M8 8v6', bag: 'M3 5h10l-1 9H4zM6 5V3.5a2 2 0 0 1 4 0V5', tag: 'M2 2h6l6 6-6 6-6-6zM5 5h.01',
  users: 'M5.5 3a2.5 2.5 0 1 1 0 5a2.5 2.5 0 1 1 0-5zM1.5 13.5c.6-2.4 2.2-3.5 4-3.5s3.4 1.1 4 3.5M11 4a2 2 0 1 1 0 4M12 10c1.4.3 2.2 1.4 2.5 3.5',
  scissors: 'M4 4a2 2 0 1 1 0 .01M4 12a2 2 0 1 1 0 .01M5.6 5.2L14 12M5.6 10.8L14 4', check: 'M2.5 8.5l3.5 3.5 7.5-8',
  rows: 'M2 3h12M2 6.5h12M2 10h12M2 13.5h12', clock: 'M8 2a6 6 0 1 1 0 12A6 6 0 1 1 8 2zM8 4.5V8l2.5 1.5',
  crown: 'M2 12h12L13 5l-3 3-2-4-2 4-3-3z', send: 'M14 2L2 7l5 2 2 5z', chart: 'M2 13.5h12M4 11V7M8 11V3.5M12 11V6',
  spark: 'M8 1.5v4M8 10.5v4M1.5 8h4M10.5 8h4M3.5 3.5l2 2M10.5 10.5l2 2M12.5 3.5l-2 2M5.5 10.5l-2 2',
  wallet: 'M2 4h11v9H2zM2 4l9-2v2M10 8.5h3', save: 'M3 2h8l2 2v10H3zM5 2v4h6V2M5 14v-4h6v4',
};
function NavIcon({ name }) {
  return <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={NAV_ICONS[name] || NAV_ICONS.grid} /></svg>;
}
function Sidebar({ activeTab, setActiveTab, salonName, username, role, onLogout }) {
  const groups = role === 'admin'
    ? NAV_GROUPS.map(g => g.label === 'Admin' ? { ...g, items: [...ADMIN_NAV, ...g.items] } : g)
    : NAV_GROUPS;
  const initials = (salonName || 'Salon').replace(/[^A-Za-z0-9 ]/g, '').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || 'S';
  return (
    <aside className="sm-rail no-print">
      <div className="sm-brand"><div className="sm-mark">{initials}</div><div style={{ minWidth: 0 }}><b className="truncate">{salonName || 'My Salon'}</b><small>Salon Manager</small></div></div>
      <nav className="sm-nav">
        {groups.map(g => (
          <React.Fragment key={g.label}>
            <div className="sm-navgrp">{g.label}</div>
            {g.items.map(item => (
              <button key={item.key} onClick={() => setActiveTab(item.key)} aria-current={activeTab === item.key ? 'true' : 'false'}>
                <NavIcon name={item.icon} />{item.label}
              </button>
            ))}
          </React.Fragment>
        ))}
      </nav>
      <div className="sm-user">Logged in as <b style={{ color: '#E9DCE0' }}>{username}</b><br /><button onClick={onLogout}>Log out</button></div>
    </aside>
  );
}

/* ---------------- dashboard ---------------- */
const DASH_RANGES = [
  { value: 'today', label: 'Today' }, { value: '7', label: '7 days' }, { value: '30', label: '30 days' },
  { value: 'cycle', label: 'This cycle' }, { value: 'custom', label: 'Custom' },
];
function dashRangeFor(key, todayStr, cycleStartDay, customFrom, customTo) {
  if (key === 'today') return { from: todayStr, to: todayStr, label: 'Today' };
  if (key === '30') return { from: addDaysStr(todayStr, -29), to: todayStr, label: 'Last 30 days' };
  if (key === 'cycle') { const c = cycleRangeFor(todayStr, cycleStartDay); return { from: c.from, to: todayStr, label: `This cycle (${fmtRange(c.from, c.to)})` }; }
  if (key === 'custom' && customFrom && customTo && customFrom <= customTo) return { from: customFrom, to: customTo, label: 'Custom range' };
  return { from: addDaysStr(todayStr, -6), to: todayStr, label: 'Last 7 days' };
}
function billDayStr(b) { return (b.date || '').slice(0, 10); }
function minutesAgoLabel(ts, nowMs) {
  if (!ts) return '';
  const m = Math.floor((nowMs - ts) / 60000);
  if (m < 1) return 'Updated just now';
  if (m < 60) return `Updated ${m} min ago`;
  return `Updated ${Math.floor(m / 60)} hr ago`;
}

function SalesChart({ buckets }) {
  const boxRef = React.useRef(null);
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState(null);
  useEffect(() => {
    const el = boxRef.current; if (!el) return;
    const measure = () => setWidth(Math.max(320, el.clientWidth));
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  const H = 280, L = 58, R = 12, T = 26, B = 34;
  const max = Math.max(1, ...buckets.map(b => b.services + b.products));
  const steps = [500, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000];
  const step = steps.find(st => max / st <= 6) || 1000000;
  const top = Math.ceil(max / step) * step;
  const y = v => T + (H - T - B) * (1 - v / top);
  const n = buckets.length;
  const bw = (width - L - R) / Math.max(1, n);
  const gap = Math.min(10, bw * 0.28);
  const every = Math.ceil(n / 10);
  const ticks = []; for (let v = 0; v <= top; v += step) ticks.push(v);
  const fmtK = v => v >= 100000 ? '₹' + (v / 100000).toFixed(v % 100000 ? 1 : 0) + 'L' : v >= 1000 ? '₹' + (v / 1000) + 'k' : '₹' + v;
  const short = v => v >= 100000 ? (v / 100000).toFixed(1) + 'L' : v >= 1000 ? (v / 1000).toFixed(1) + 'k' : String(Math.round(v));
  return (
    <div className="sm-chartbox" ref={boxRef} onMouseLeave={() => setHover(null)}>
      <svg width="100%" height={H} viewBox={`0 0 ${width} ${H}`} role="img" aria-label="Sales per day">
        {ticks.map(v => (
          <g key={v}>
            <line x1={L} x2={width - R} y1={y(v)} y2={y(v)} stroke="var(--grid)" />
            <text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{fmtK(v)}</text>
          </g>
        ))}
        {buckets.map((b, i) => {
          const x = L + i * bw + gap / 2, w = Math.max(2, bw - gap), t = b.services + b.products;
          return (
            <g key={b.key} onMouseMove={e => { const r = boxRef.current.getBoundingClientRect(); setHover({ b, x: e.clientX - r.left, y: e.clientY - r.top }); }}>
              <rect x={x} y={y(b.services)} width={w} height={Math.max(0, y(0) - y(b.services))} rx="3" fill="var(--c1)" />
              <rect x={x} y={y(t)} width={w} height={Math.max(0, y(b.services) - y(t))} rx="3" fill="var(--c2)" />
              <rect x={L + i * bw} y={T} width={bw} height={H - T - B} fill="transparent" />
              {n <= 14 && t > 0 && <text x={x + w / 2} y={y(t) - 6} textAnchor="middle" fontSize="10.5" fontWeight="600" fill="var(--ink)">{short(t)}</text>}
              {i % every === 0 && <text x={x + w / 2} y={H - 12} textAnchor="middle" fontSize="11" fill="var(--muted)">{b.label}</text>}
            </g>
          );
        })}
      </svg>
      {hover && (
        <div className="sm-tip" style={{ left: hover.x, top: hover.y }}>
          <b>{hover.b.title}</b><br />Services {fmtINR(hover.b.services)} · Products {fmtINR(hover.b.products)}<br />Total <b>{fmtINR(hover.b.services + hover.b.products)}</b> · {hover.b.bills} bill{hover.b.bills === 1 ? '' : 's'}
        </div>
      )}
    </div>
  );
}

function MixDonut({ segments, centre, word }) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  const r = 46, C = 2 * Math.PI * r;
  let off = 0;
  return (
    <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
      <svg width="110" height="110" viewBox="0 0 120 120" aria-hidden="true">
        <circle cx="60" cy="60" r={r} fill="none" stroke="var(--surface-2)" strokeWidth="16" />
        {total > 0 && segments.map(sg => {
          const f = sg.value / total;
          const el = <circle key={sg.label} cx="60" cy="60" r={r} fill="none" stroke={sg.color} strokeWidth="16" strokeDasharray={`${f * C} ${C}`} strokeDashoffset={-off * C} transform="rotate(-90 60 60)" />;
          off += f; return el;
        })}
        <text x="60" y="58" textAnchor="middle" fontSize="18" fontWeight="600" fill="var(--ink)" fontFamily="Sora, sans-serif">{centre}</text>
        <text x="60" y="74" textAnchor="middle" fontSize="10" fill="var(--muted)">{word}</text>
      </svg>
      <div className="sm-small" style={{ display: 'grid', gap: 7 }}>
        {segments.map(sg => (
          <span key={sg.label}><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: sg.color, marginRight: 6 }} />{sg.label} <b className="num">{sg.value}</b> <span className="sm-muted">({total ? Math.round(sg.value / total * 100) : 0}%)</span></span>
        ))}
      </div>
    </div>
  );
}

function DashboardView({ ctx }) {
  const { bills, customers, enquiries, appointments, staffById, servicesById, settings, setActiveTab, refreshAll, lastLoadedAt, makeupBookings, backbarProducts, stockMoves, notify, customerFollowups, setCustomersNav } = ctx;
  const openCustomers = (nav) => { setCustomersNav(nav); setActiveTab('customers'); };
  const visitIdx = useMemo(() => customerVisitIndex(bills), [bills]);
  const [tick, setTick] = useState(0);
  useEffect(() => { const id = setInterval(() => setTick(t => t + 1), 60000); return () => clearInterval(id); }, []);
  const [rangeKey, setRangeKey] = useState('7');
  const todayStr = todayISO();
  const [customFrom, setCustomFrom] = useState(addDaysStr(todayStr, -13));
  const [customTo, setCustomTo] = useState(todayStr);
  const [refreshing, setRefreshing] = useState(false);
  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedDay, setSelectedDay] = useState(todayStr);
  const now = new Date();
  const nowMs = now.getTime() + tick * 0; // tick forces re-render each minute

  const range = dashRangeFor(rangeKey, todayStr, settings.cycleStartDay, customFrom, customTo);
  const rangeDays = daysBetweenInclusive(range.from, range.to);
  const prevTo = addDaysStr(range.from, -1), prevFrom = addDaysStr(range.from, -rangeDays);
  const inRange = (b, f, t) => { const d = billDayStr(b); return d >= f && d <= t; };
  const sel = bills.filter(b => inRange(b, range.from, range.to));
  const prev = bills.filter(b => inRange(b, prevFrom, prevTo));
  const gross = sel.reduce((s, b) => s + billGross(b), 0);
  const prevGross = prev.reduce((s, b) => s + billGross(b), 0);
  const pct = (a, p) => p > 0 ? (a - p) / p * 100 : null;
  const grossPct = pct(gross, prevGross), billsPct = pct(sel.length, prev.length);
  const newClients = newCustomersBetween(customers, visitIdx, range.from, range.to).length; // v18: first bill in range

  // chart buckets: one per day, or per week for long ranges
  const buckets = useMemo(() => {
    const byWeek = rangeDays > 62;
    const out = []; const idx = {};
    for (let i = 0; i < rangeDays; i++) {
      const ds = addDaysStr(range.from, i);
      const key = byWeek ? localDateStr(startOfWeek(parseLocalDate(ds))) : ds;
      if (idx[key] == null) {
        const d = parseLocalDate(ds);
        idx[key] = out.length;
        out.push({ key, services: 0, products: 0, bills: 0,
          label: byWeek ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : (rangeDays <= 7 ? d.toLocaleDateString('en-IN', { weekday: 'short' }) + ' ' + d.getDate() : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })),
          title: byWeek ? 'Week of ' + d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }) });
      }
    }
    sel.forEach(b => {
      const ds = billDayStr(b);
      const key = byWeek ? localDateStr(startOfWeek(parseLocalDate(ds))) : ds;
      const bk = out[idx[key]]; if (!bk) return;
      bk.services += b.total || 0; bk.products += billProductSales(b); bk.bills += 1;
    });
    return out;
  }, [bills, range.from, range.to]); // eslint-disable-line

  // service mix + client mix (in range)
  let reg = 0, prem = 0, combo = 0;
  sel.forEach(b => (b.items || []).forEach(it => { const c = (servicesById[it.serviceId] || {}).category; if (c === 'Premium') prem++; else if (c === 'Combo') combo++; else reg++; }));
  const custById = {}; customers.forEach(c => { custById[c.id] = c; });
  let fem = 0, male = 0, oth = 0;
  sel.forEach(b => { const g = (custById[b.customerId] || {}).gender; if (g === 'Female') fem++; else if (g === 'Male') male++; else oth++; });

  // top staff in range (net of discount, services only)
  const staffRev = {};
  sel.forEach(b => (b.items || []).forEach(it => { const sid = itemStaffId(it, b); staffRev[sid] = (staffRev[sid] || 0) + itemNetRevenue(it, b); }));
  const topStaff = Object.entries(staffRev).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const topMax = topStaff.length ? topStaff[0][1] : 1;
  const staffColors = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--muted)'];

  // chips
  const cycleNow = cycleRangeFor(todayStr, settings.cycleStartDay);
  const newThisCycle = newCustomersBetween(customers, visitIdx, cycleNow.from, cycleNow.to).length; // v18: first bill in this cycle
  const fuMap = followupsByCustomer(customerFollowups);
  const notReturnedCount = notReturnedCustomers(customers, visitIdx, NOT_RETURNED_DAYS, addDaysStr(todayStr, -NOT_RETURNED_WINDOW_DAYS), null, todayStr)
    .filter(c => { const h = fuMap[c.id]; return !(h && h.length && h[h.length - 1].status === 'Not interested'); }).length;
  const openEnquiries = (enquiries || []).filter(e => e.status !== 'Converted' && e.status !== 'Closed').length;

  // appointments week strip
  const weekStart = startOfWeek(now); weekStart.setDate(weekStart.getDate() + weekOffset * 7);
  const weekDates = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day, i) => { const d = new Date(weekStart); d.setDate(weekStart.getDate() + i); return { day, dateStr: localDateStr(d), dayNum: d.getDate() }; });
  const apptsByDay = {};
  (appointments || []).forEach(a => { const ds = (a.dateTime || '').slice(0, 10); if (ds) (apptsByDay[ds] = apptsByDay[ds] || []).push(a); });
  const weekTotal = weekDates.reduce((s, w) => s + (apptsByDay[w.dateStr] || []).length, 0);
  const dayList = (apptsByDay[selectedDay] || []).slice().sort((a, b) => a.dateTime.localeCompare(b.dateTime));

  const apptReminders = (appointments || [])
    .filter(a => a.status === 'Upcoming' && a.dateTime)
    .map(a => ({ ...a, dt: new Date(a.dateTime) }))
    .filter(a => { const h = (a.dt - now) / 3600000; return h >= 0 && h <= 2; })
    .sort((a, b) => a.dt - b.dt);
  const followUpsDue = (enquiries || [])
    .filter(e => e.followUpDate && e.followUpTime && e.status !== 'Converted' && e.status !== 'Closed')
    .map(e => ({ ...e, dt: new Date(`${e.followUpDate}T${e.followUpTime}`) }))
    .filter(e => (e.dt - now) / 3600000 <= 2)
    .sort((a, b) => a.dt - b.dt);

  // needs attention
  const inactiveCount = computeInactive(customers, bills, settings.inactiveDays).length;
  const birthdayCount = computeBirthdays(customers, settings.birthdayWindowDays).length;
  const weekEndStr = addDaysStr(todayStr, 7);
  const makeupDue = (makeupBookings || []).map(normalizeMakeup).filter(m => m.stage !== 'Closed' && m.eventDate && m.eventDate <= weekEndStr && makeupBalanceDue(m) > 0);
  const makeupDueAmt = makeupDue.reduce((s, m) => s + makeupBalanceDue(m), 0);
  const bb = computeBackbar(backbarProducts || [], stockMoves || [], bills, servicesById);
  const toReorder = (backbarProducts || []).filter(p => p.active !== false && bb.balance[p.id] <= (Number(p.reorderLevel) || 0)).length;
  const missingUsage = bb.missingBills.filter(m => billDayStr(m.bill) >= addDaysStr(todayStr, -6)).length;

  const doRefresh = async () => {
    setRefreshing(true);
    try { await refreshAll(); notify('Dashboard refreshed'); } catch (e) { notify('Could not refresh — check the connection'); }
    setRefreshing(false);
  };

  const hour = now.getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const fmtTime = dt => dt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

  return (
    <div className="sm-stack" data-testid="dashboard">
      <div className="sm-head" style={{ marginBottom: 0 }}>
        <div>
          <h1>{greet}{settings.salonName ? ', ' + settings.salonName : ''}</h1>
          <p>{range.label} · {fmtRange(range.from, range.to)}</p>
          <p className="sm-small sm-faint" style={{ marginTop: 2 }}>{minutesAgoLabel(lastLoadedAt, Date.now())}</p>
        </div>
        <div className="sm-toolbar">
          <Seg options={DASH_RANGES} value={rangeKey} onChange={setRangeKey} label="Timeline" />
          <button className="sm-btn" onClick={doRefresh} disabled={refreshing} title="Reload the latest data from the server">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" className={refreshing ? 'spin' : ''} aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2v3h-3" /></svg>
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>
      {rangeKey === 'custom' && (
        <div className="sm-toolbar" style={{ alignItems: 'flex-end' }}>
          <Field label="From"><input type="date" className={inputCls} value={customFrom} max={customTo} onChange={e => setCustomFrom(e.target.value)} /></Field>
          <Field label="To"><input type="date" className={inputCls} value={customTo} min={customFrom} onChange={e => setCustomTo(e.target.value)} /></Field>
        </div>
      )}

      <div className="sm-kpis">
        <div className="sm-kpi hero"><div className="l">Gross sales</div><div className="v" data-testid="kpi-gross">{fmtINR(gross)}</div><div className="d">{grossPct === null ? 'salon only, incl. GST' : `${grossPct >= 0 ? '▲' : '▼'} ${Math.abs(grossPct).toFixed(1)}% vs previous ${rangeDays === 1 ? 'day' : rangeDays + ' days'}`}</div></div>
        <div className="sm-kpi"><div className="l">Net sales</div><div className="v" data-testid="kpi-net">{fmtINR(gross * NET_FROM_GROSS_FACTOR)}</div><div className="d">after 4.7% GST rule</div></div>
        <div className="sm-kpi"><div className="l">Bills</div><div className="v">{sel.length}</div><div className="d">{billsPct === null ? 'in this range' : <span className={billsPct >= 0 ? 'sm-up' : 'sm-down'}>{billsPct >= 0 ? '▲' : '▼'} {Math.abs(billsPct).toFixed(1)}%</span>}</div></div>
        <div className="sm-kpi"><div className="l">Average bill</div><div className="v">{fmtINR(sel.length ? gross / sel.length : 0)}</div><div className="d">per visit</div></div>
        <div className="sm-kpi click" role="button" tabIndex={0} data-testid="kpi-new-clients" onClick={() => openCustomers({ tab: 'new', from: range.from, to: range.to })} onKeyDown={e => { if (e.key === 'Enter') openCustomers({ tab: 'new', from: range.from, to: range.to }); }}><div className="l">New clients</div><div className="v">{newClients}</div><div className="d">first visit in this range →</div></div>
      </div>

      <div className="sm-chips">
        <button className="sm-chip" onClick={() => openCustomers({ tab: 'all' })}><span className="ci" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>◎</span><div><b>{customers.length.toLocaleString('en-IN')}</b><span>Total Clients</span></div></button>
        <button className="sm-chip" data-testid="chip-new-customers" onClick={() => openCustomers({ tab: 'new', from: cycleNow.from, to: cycleNow.to })}><span className="ci" style={{ background: 'var(--good-soft)', color: 'var(--good)' }}>＋</span><div><b>{newThisCycle}</b><span>New This Month (from {parseLocalDate(cycleNow.from).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}) →</span></div></button>
        <button className="sm-chip" data-testid="chip-not-returned" onClick={() => openCustomers({ tab: 'notret' })}><span className="ci" style={{ background: 'var(--warn-soft)', color: 'var(--warn)' }}>↺</span><div><b>{notReturnedCount}</b><span>New clients not back in {NOT_RETURNED_DAYS}+ days →</span></div></button>
        <div className="sm-chip"><span className="ci" style={{ background: 'var(--gold-soft)', color: 'var(--gold)' }}>◆</span><div><b>{prem}</b><span>Premium Services (this range)</span></div></div>
        <button className="sm-chip" onClick={() => setActiveTab('enquiries')}><span className="ci" style={{ background: '#E6E9F5', color: 'var(--c4)' }}>?</span><div><b>{(enquiries || []).length}</b><span>Total Enquiries · {openEnquiries} open</span></div></button>
      </div>

      <div className="sm-grid2">
        <div className="sm-card">
          <div className="sm-card-h">
            <div><h2>Sales trend</h2><div className="sm-small sm-muted">Gross sale value per {rangeDays > 62 ? 'week' : 'day'}. Hover a bar for the exact amount.</div></div>
            <div className="sm-legend"><span><i style={{ background: 'var(--c1)' }} />Services</span><span><i style={{ background: 'var(--c2)' }} />Products</span></div>
          </div>
          {sel.length === 0 ? <EmptyState title="No bills in this range" sub="Pick a longer timeline, or create a bill to see it here." /> : <SalesChart buckets={buckets} />}
        </div>
        <div className="sm-card" style={{ display: 'grid', gap: 16, alignContent: 'start' }}>
          <div>
            <div className="sm-card-h" style={{ marginBottom: 8 }}><h2>Service Mix</h2><span className="sm-small sm-muted">services in range</span></div>
            <MixDonut centre={reg + prem + combo} word="services" segments={[{ label: 'Regular', value: reg, color: 'var(--c3)' }, { label: 'Premium', value: prem, color: 'var(--c1)' }, { label: 'Combo', value: combo, color: 'var(--c2)' }]} />
          </div>
          <div style={{ borderTop: '1px solid var(--line)', paddingTop: 14 }}>
            <div className="sm-card-h" style={{ marginBottom: 8 }}><h2>Client Mix</h2><span className="sm-small sm-muted">visits in range</span></div>
            <MixDonut centre={sel.length} word="visits" segments={[{ label: 'Female', value: fem, color: 'var(--c1)' }, { label: 'Male', value: male, color: 'var(--c4)' }, { label: 'Other / not set', value: oth, color: 'var(--c2)' }]} />
          </div>
        </div>
      </div>

      <div className="sm-card" data-testid="dash-week">
        <div className="sm-card-h">
          <div><h2>This Week's Appointments</h2><div className="sm-small sm-muted">{fmtRange(weekDates[0].dateStr, weekDates[6].dateStr)} · tap a day to see who's booked</div></div>
          <div className="sm-toolbar">
            <span className="sm-pill p-gold">{weekTotal} this week</span>
            <button className="sm-btn sm" onClick={() => setWeekOffset(w => w - 1)} aria-label="Previous week">‹</button>
            {weekOffset !== 0 && <button className="sm-btn sm" onClick={() => { setWeekOffset(0); setSelectedDay(todayStr); }}>This week</button>}
            <button className="sm-btn sm" onClick={() => setWeekOffset(w => w + 1)} aria-label="Next week">›</button>
          </div>
        </div>
        <div className="sm-week">
          {weekDates.map(wd => {
            const c = (apptsByDay[wd.dateStr] || []).length;
            return (
              <button key={wd.dateStr} data-testid={`day-${wd.dateStr}`} className={`sm-day ${wd.dateStr === todayStr ? 'today' : ''}`} aria-pressed={selectedDay === wd.dateStr ? 'true' : 'false'} onClick={() => setSelectedDay(wd.dateStr)}>
                <small>{wd.day}</small><b>{wd.dayNum}</b><em>{c} appt{c === 1 ? '' : 's'}</em>
              </button>
            );
          })}
        </div>
        <div style={{ marginTop: 10 }} data-testid="dash-day-list">
          {dayList.length === 0 ? <div className="sm-small sm-muted" style={{ padding: '8px 0' }}>Nothing booked on {parseLocalDate(selectedDay).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' })}.</div> :
            dayList.map(a => {
              const dt = new Date(a.dateTime);
              return (
                <div key={a.id} className="sm-row">
                  <span className="sm-time">{fmtTime(dt)}</span>
                  <div style={{ minWidth: 0 }}><b>{a.name}</b><div className="sm-small sm-muted">{a.phone || ''}{a.gender ? ' · ' + a.gender : ''}</div></div>
                  <span style={{ marginLeft: 'auto' }}><Badge tone={appointmentStatusTone(a.status)}>{a.status}</Badge></span>
                </div>
              );
            })}
        </div>
      </div>

      <div className="sm-grid3">
        <div className="sm-card" data-testid="dash-reminders">
          <div className="sm-card-h"><h2>Appointments — Reminder Due</h2><span className="sm-pill p-teal">within 2 hrs</span></div>
          {apptReminders.length === 0 ? <div className="sm-small sm-muted">Nothing starting in the next 2 hours.</div> :
            apptReminders.map(a => {
              const mins = Math.round((a.dt - now) / 60000); const t = fmtTime(a.dt);
              const msg = `Hi ${a.name}, just a reminder about your appointment today at ${t} — see you soon!`;
              return (
                <div key={a.id} className="sm-row">
                  <div style={{ minWidth: 0 }}><b>{a.name}</b><div className="sm-small" style={{ color: 'var(--c3)' }}>Starts at {t} ({mins <= 60 ? `in ${mins} min` : `in ${(mins / 60).toFixed(1)} hrs`})</div></div>
                  <a href={waLink(a.phone, msg)} target="_blank" rel="noreferrer" className="sm-btn wa" style={{ marginLeft: 'auto' }}>Send Reminder</a>
                </div>
              );
            })}
        </div>
        <div className="sm-card" data-testid="dash-followups">
          <div className="sm-card-h"><h2>Follow-Ups Due</h2>{followUpsDue.length > 0 ? <span className="sm-pill p-bad">{followUpsDue.length} due</span> : <span className="sm-pill p-o">Overdue + next 2 hrs</span>}</div>
          {followUpsDue.length === 0 ? <div className="sm-small sm-muted">Nothing due right now.</div> :
            followUpsDue.map(e => {
              const overdue = e.dt < now; const t = fmtTime(e.dt);
              const svcName = servicesById[e.serviceId] ? servicesById[e.serviceId].name : 'their enquiry';
              const msg = `Hi ${e.customerName}, following up on your enquiry about ${svcName} — happy to help you book a time whenever suits you!`;
              return (
                <div key={e.id} className="sm-row">
                  <div style={{ minWidth: 0 }}><b>{e.customerName}</b> <span className="sm-small sm-muted">· {svcName}</span>
                    <div className="sm-small" style={{ color: overdue ? 'var(--bad)' : 'var(--warn)' }}>{overdue ? `Overdue — was due ${t}` : `Due at ${t} (within 2 hrs)`}</div></div>
                  <a href={waLink(e.phone, msg)} target="_blank" rel="noreferrer" className="sm-btn wa" style={{ marginLeft: 'auto' }}>Send Reminder</a>
                </div>
              );
            })}
        </div>
        <div className="sm-card" data-testid="dash-attention">
          <div className="sm-card-h"><h2>Needs Attention</h2></div>
          <div className="sm-sum"><button className="sm-link" style={{ fontWeight: 500 }} onClick={() => setActiveTab('outreach')}>Inactive customers ({settings.inactiveDays || 45}+ days)</button><b>{inactiveCount}</b></div>
          <div className="sm-sum"><button className="sm-link" style={{ fontWeight: 500 }} onClick={() => setActiveTab('outreach')}>Birthdays in next {settings.birthdayWindowDays || 7} days</button><b>{birthdayCount}</b></div>
          <div className="sm-sum"><button className="sm-link" style={{ fontWeight: 500 }} onClick={() => setActiveTab('makeup')}>Makeup balances due this week</button><b>{fmtINR(makeupDueAmt)}</b></div>
          <div className="sm-sum"><button className="sm-link" style={{ fontWeight: 500 }} onClick={() => setActiveTab('stock')}>Back-bar products to reorder</button><b>{toReorder}</b></div>
          <div className="sm-sum"><button className="sm-link" style={{ fontWeight: 500 }} onClick={() => setActiveTab('stock')}>Bills this week missing product usage</button><b>{missingUsage}</b></div>
        </div>
      </div>

      <div className="sm-card">
        <div className="sm-card-h"><h2>Top Staff</h2><span className="sm-small sm-muted">{range.label} · services, after discount</span></div>
        {topStaff.length === 0 ? <div className="sm-small sm-muted">No bills in this range.</div> :
          <div>{topStaff.map(([sid, rev], i) => (
            <div key={sid} className="sm-bar-row" style={{ marginBottom: 4 }}>
              <span className="truncate">{i + 1}. {staffById[sid] ? staffById[sid].name : 'Unassigned'}</span>
              <div className="sm-track"><span style={{ width: `${rev / topMax * 100}%`, background: staffColors[i] }} /></div>
              <span className="num" style={{ textAlign: 'right' }}>{fmtINR(rev)}</span>
            </div>
          ))}</div>}
      </div>
    </div>
  );
}

/* ---------------- billing ---------------- */
function BillingView({ ctx }) {
  const { bills, servicesById, staffById, customersById } = ctx;
  const [modal, setModal] = useState(null); // null | 'new' | bill object
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [query, setQuery] = useState('');
  const [genderFilter, setGenderFilter] = useState('');
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 50;

  const q = query.trim().toLowerCase();
  const qDigits = normalizePhone(query);
  const filtered = bills.filter(b => {
    const bd = (b.date || '').slice(0, 10);
    if (fromDate && bd < fromDate) return false;
    if (toDate && bd > toDate) return false;
    const c = customersById[b.customerId];
    if (!matchesGender(c ? c.gender : '', genderFilter)) return false;
    if (q) {
      const name = c ? c.name.toLowerCase() : '';
      const phone = c ? normalizePhone(c.phone) : '';
      const inv = (b.invoiceNumber || '').toLowerCase();
      if (!(name.includes(q) || inv.includes(q) || (qDigits && phone.includes(qDigits)))) return false;
    }
    return true;
  });
  const sorted = [...filtered].sort((a, b) => new Date(b.date) - new Date(a.date));
  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageBills = sorted.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const filtering = fromDate || toDate || q || genderFilter;
  const reset = (setter) => (v) => { setter(v); setPage(1); };

  return (
    <div>
      <SectionHeader title="Billing" sub="Search by name, phone or invoice number. Filter by gender or date." action={
        <button onClick={() => setModal('new')} className="sm-btn pri">+ New Bill</button>
      } />
      <div className="sm-toolbar" style={{ marginBottom: 14, alignItems: 'flex-end' }}>
        <SearchBox value={query} onChange={reset(setQuery)} placeholder="Search name, phone or invoice…" label="Search bills" />
        <Seg options={GENDER_FILTERS} value={genderFilter} onChange={reset(setGenderFilter)} label="Gender" />
        <Field label="From"><input type="date" className={inputCls} value={fromDate} onChange={e => reset(setFromDate)(e.target.value)} /></Field>
        <Field label="To"><input type="date" className={inputCls} value={toDate} onChange={e => reset(setToDate)(e.target.value)} /></Field>
        {filtering && <button onClick={() => { setFromDate(''); setToDate(''); setQuery(''); setGenderFilter(''); setPage(1); }} className="sm-btn" style={{ marginBottom: 12 }}>Clear filters</button>}
      </div>
      <div className="sm-small sm-muted" style={{ marginBottom: 8 }} data-testid="bill-count">{sorted.length} bill{sorted.length === 1 ? '' : 's'}{filtering ? ' match' : ' total'} · {fmtINR(sorted.reduce((s, b) => s + billGross(b), 0))}</div>
      {bills.length === 0 ? <EmptyState title="No bills yet" sub="Create your first bill to start tracking revenue." /> : sorted.length === 0 ? <EmptyState title="No bills match" sub="Try a different name, number, gender or date range." /> : (
        <div className="sm-tbl">
          <table>
            <thead>
              <tr>
                <th>Invoice #</th><th>Date</th><th>Customer</th><th>Gender</th><th>Services (by Staff)</th><th>Notes</th><th className="r">Total</th><th>Payment</th>
              </tr>
            </thead>
            <tbody>
              {pageBills.map(b => {
                const c = customersById[b.customerId];
                return (
                  <tr key={b.id} className="click" onClick={() => setModal(b)}>
                    <td className="nw sm-muted num" style={{ fontSize: 12 }}>{b.invoiceNumber || '—'}</td>
                    <td className="nw">{fmtDate(b.date)}</td>
                    <td className="nw"><b>{c ? c.name : 'Deleted'}</b>{c && c.phone && <div className="sm-small sm-muted num">{c.phone}</div>}</td>
                    <td><GenderPill gender={c ? c.gender : ''} /></td>
                    <td style={{ minWidth: 200 }}>
                      <div className="flex flex-wrap gap-1">
                        {b.items.map((it, idx) => {
                          const svc = servicesById[it.serviceId];
                          const sid = itemStaffId(it, b);
                          const staffName = staffById[sid] ? staffById[sid].name : 'Unassigned';
                          return <Badge key={idx} tone={svc && svc.category === 'Premium' ? 'premium' : svc && svc.category === 'Combo' ? 'gold' : 'default'}>{svc ? svc.name : 'Service'} — {staffName}</Badge>;
                        })}
                      </div>
                    </td>
                    <td className="sm-small sm-muted" style={{ maxWidth: 220 }}>{b.notes || '—'}</td>
                    <td className="r nw"><b className="num">{fmtINR(billGross(b))}</b></td>
                    <td className="nw sm-muted">{billPaymentSummary(b)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {sorted.length > PAGE_SIZE && (
        <div className="flex items-center justify-between mt-3 text-sm">
          <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={safePage <= 1} className="sm-btn">← Previous</button>
          <span className="sm-muted">Page {safePage} of {totalPages}</span>
          <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={safePage >= totalPages} className="sm-btn">Next →</button>
        </div>
      )}
      {modal && <BillForm ctx={ctx} bill={modal === 'new' ? null : modal} onClose={() => setModal(null)} />}
    </div>
  );
}

/* ---------------- customer search picker ---------------- */
function CustomerPicker({ customers, value, onChange, placeholder }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const selected = customers.find(c => c.id === value);
  const q = query.trim().toLowerCase();
  const pool = q ? customers.filter(c => (c.phone || '').toLowerCase().includes(q) || c.name.toLowerCase().includes(q)) : customers;
  const matches = pool.slice(0, 8);

  return (
    <div className="relative">
      <input
        className={inputCls}
        placeholder={placeholder || 'Search by phone or name…'}
        value={open ? query : (selected ? `${selected.name} — ${selected.phone}` : '')}
        onChange={e => { setQuery(e.target.value); setOpen(true); if (value) onChange(''); }}
        onFocus={() => { setQuery(''); setOpen(true); }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {open && (
        <div className="absolute z-20 bg-white border border-stone-200 rounded-md mt-1 w-full max-h-52 overflow-y-auto shadow-lg">
          {matches.length === 0 ? (
            <div className="px-3 py-2 text-xs text-stone-400">No matches</div>
          ) : matches.map(c => (
            <div key={c.id} className="px-3 py-2 text-sm hover:bg-stone-50 cursor-pointer" onMouseDown={e => { e.preventDefault(); onChange(c.id); setQuery(''); setOpen(false); }}>
              <span className="font-medium text-stone-800">{c.name}</span> <span className="text-stone-400">— {c.phone}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const PAYMENT_MODES = ['Cash', 'Card', 'UPI-HDFC', 'UPI-PhonePe', 'Other'];

function applyStockDelta(stockEntries, oldProductsSold, newProductsSold) {
  const deltaMap = {};
  (oldProductsSold || []).forEach(p => { const k = `${p.entryId}_${p.productId}`; deltaMap[k] = (deltaMap[k] || 0) - p.quantitySold; });
  (newProductsSold || []).forEach(p => { const k = `${p.entryId}_${p.productId}`; deltaMap[k] = (deltaMap[k] || 0) + p.quantitySold; });
  let updated = stockEntries;
  Object.entries(deltaMap).forEach(([key, delta]) => {
    if (!delta) return;
    const [entryId, productId] = key.split('_');
    updated = updated.map(entry => entry.id !== entryId ? entry : {
      ...entry, products: entry.products.map(p => p.id === productId ? { ...p, quantity: p.quantity - delta } : p),
    });
  });
  return updated;
}

/* v18: searchable service picker for bills (the plain dropdown got too long) */
const SERVICE_GROUP_ORDER = ['Combo', 'Premium', 'Regular'];
function serviceGroup(s) { return SERVICE_GROUP_ORDER.includes(s.category) ? s.category : 'Regular'; }
function serviceLabel(s) { return `${s.name} (${fmtINR(s.price)})`; }
function highlightMatch(text, words) {
  if (!words.length) return text;
  const lower = text.toLowerCase(); const marks = new Array(text.length).fill(false);
  words.forEach(w => { let i = lower.indexOf(w); while (w && i !== -1) { for (let k = i; k < i + w.length; k++) marks[k] = true; i = lower.indexOf(w, i + w.length); } });
  const out = []; let buf = ''; let on = false;
  for (let i = 0; i < text.length; i++) {
    if (marks[i] !== on) { if (buf) out.push(on ? <mark key={i}>{buf}</mark> : buf); buf = ''; on = marks[i]; }
    buf += text[i];
  }
  if (buf) out.push(on ? <mark key="end">{buf}</mark> : buf);
  return out;
}
function ServicePicker({ services, value, onChange, popularIds }) {
  const selected = services.find(s => s.id === value) || null;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listRef = React.useRef(null);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  let shown, groups;
  if (!words.length) {
    const pop = (popularIds || []).map(id => services.find(s => s.id === id)).filter(Boolean);
    shown = pop.length ? pop : services.slice(0, 8);
    groups = [{ title: pop.length ? 'Most billed' : 'Services', items: shown }];
  } else {
    const hits = services.filter(s => { const n = (s.name || '').toLowerCase(); return words.every(w => n.includes(w)); });
    groups = SERVICE_GROUP_ORDER.map(g => ({ title: g, items: hits.filter(s => serviceGroup(s) === g) })).filter(g => g.items.length);
    shown = groups.flatMap(g => g.items);
  }
  const choose = (s) => { if (!s) return; onChange(s.id); setOpen(false); setQuery(''); };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive(a => Math.min(a + 1, shown.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') { if (open) { e.preventDefault(); choose(shown[active]); } }
    else if (e.key === 'Escape') { setOpen(false); setQuery(''); }
  };
  useEffect(() => { if (open && listRef.current) { const el = listRef.current.querySelector('.act'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); } }, [active, open]);
  let n = -1;
  return (
    <div className="sm-svc">
      <input className={inputCls} aria-label="Search service" placeholder="Search service…" autoComplete="off" role="combobox" aria-expanded={open ? 'true' : 'false'}
        value={open ? query : (selected ? serviceLabel(selected) : '')}
        onFocus={() => { setOpen(true); setQuery(''); setActive(0); }}
        onChange={e => { setQuery(e.target.value); setActive(0); setOpen(true); }}
        onBlur={() => setTimeout(() => { setOpen(false); setQuery(''); }, 120)}
        onKeyDown={onKey} />
      {open && (
        <div className="sm-svc-list" role="listbox" ref={listRef}>
          {shown.length === 0 ? <div className="sm-svc-empty">No service matches "{query}"</div> : groups.map(g => (
            <div key={g.title}>
              <div className="sm-svc-grp">{g.title}</div>
              {g.items.map(s => { n += 1; const i = n; return (
                <div key={s.id} role="option" aria-selected={i === active ? 'true' : 'false'} data-label={serviceLabel(s)} className={`sm-svc-opt${i === active ? ' act' : ''}`}
                  onMouseDown={e => { e.preventDefault(); choose(s); }} onMouseEnter={() => setActive(i)}>
                  <span>{highlightMatch(s.name, words)}</span><span className="sm-muted">{fmtINR(s.price)}</span>
                </div>); })}
            </div>
          ))}
          {!words.length && services.length > shown.length && <div className="sm-svc-empty">Type to search all {services.length} services</div>}
        </div>
      )}
    </div>
  );
}

function BillForm({ ctx, bill, onClose }) {
  const { customers, staff, services, bills, saveBills, saveCustomers, membershipPlans, stockEntries, refreshAll, notify, backbarProducts, stockMoves, servicesById } = ctx;
  const bbProducts = (backbarProducts || []).filter(p => p.active !== false);
  const bbById = {}; (backbarProducts || []).forEach(p => { bbById[p.id] = p; });
  const bbBalance = useMemo(() => computeBackbar(backbarProducts || [], stockMoves || [], bills.filter(b => !bill || b.id !== bill.id), servicesById).balance, [backbarProducts, stockMoves, bills]); // eslint-disable-line
  const [notes, setNotes] = useState(bill ? (bill.notes || '') : '');
  // v18: most-billed services show first in the empty service search
  const popularServiceIds = useMemo(() => {
    const count = {}; bills.forEach(b => (b.items || []).forEach(it => { if (it.serviceId) count[it.serviceId] = (count[it.serviceId] || 0) + 1; }));
    return Object.entries(count).sort((a, b) => b[1] - a[1]).map(([id]) => id).filter(id => services.some(s => s.id === id)).slice(0, 8);
  }, [bills, services]);
  const isNew = !bill;
  const [customerId, setCustomerId] = useState(bill ? bill.customerId : '');
  const [date, setDate] = useState(bill ? bill.date.slice(0, 10) : todayISO());
  const [items, setItems] = useState(bill
    ? bill.items.map(it => ({ ...it, staffId: it.staffId || bill.staffId || '', productsUsed: (it.productsUsed || []).map(u => ({ ...u })) })) // backfill old bills that only had a bill-level staff
    : [{ serviceId: '', price: 0, startTime: '', endTime: '', staffId: '', productsUsed: [] }]);
  const [discountPercent, setDiscountPercent] = useState(bill ? bill.discountPercent : 0);
  const [offerCodeText, setOfferCodeText] = useState(bill ? (bill.offerCode || '') : '');
  const [payments, setPayments] = useState(bill ? billPayments(bill).map(p => ({ ...p })) : [{ mode: 'Cash', amount: 0 }]);
  const [productAmount, setProductAmount] = useState(bill ? (bill.productAmount || 0) : 0);
  const makeupAdvance = bill ? (bill.makeupAdvance || 0) : 0;
  const linkedMakeupBookingId = bill ? (bill.linkedMakeupBookingId || '') : ''; // v17: makeup money is recorded on the booking; older bills keep their value read-only
  const [productsSold, setProductsSold] = useState(bill ? (bill.productsSold || []) : []);
  const [showNewCustomer, setShowNewCustomer] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustGender, setNewCustGender] = useState('');
  const [newCustDob, setNewCustDob] = useState('');

  const originalProductsSold = bill ? (bill.productsSold || []) : [];
  const availableRetail = [];
  stockEntries.forEach(entry => {
    (entry.products || []).filter(p => p.type === 'Retail').forEach(p => {
      const reservedByThisBill = originalProductsSold.find(x => x.entryId === entry.id && x.productId === p.id);
      const effectiveAvailable = p.quantity + (reservedByThisBill ? reservedByThisBill.quantitySold : 0);
      if (effectiveAvailable > 0) availableRetail.push({ entryId: entry.id, productId: p.id, name: p.product, salePrice: p.salePrice, landingPrice: p.landingPrice, effectiveAvailable });
    });
  });

  const updateProductSold = (idx, patch) => setProductsSold(productsSold.map((p, i) => i === idx ? { ...p, ...patch } : p));
  const selectProductSold = (idx, entryId, productId) => {
    const found = availableRetail.find(p => p.entryId === entryId && p.productId === productId);
    updateProductSold(idx, { entryId, productId, productName: found ? found.name : '', salePriceEach: found ? found.salePrice : 0, landingPriceEach: found ? found.landingPrice : 0, quantitySold: 1 });
  };
  const addProductSoldRow = () => setProductsSold([...productsSold, { entryId: '', productId: '', productName: '', quantitySold: 1, salePriceEach: 0, landingPriceEach: 0 }]);
  const removeProductSoldRow = (idx) => setProductsSold(productsSold.filter((_, i) => i !== idx));
  const productsSoldTotal = productsSold.reduce((s, p) => s + (p.salePriceEach || 0) * (p.quantitySold || 0), 0);


  const customer = customers.find(c => c.id === customerId);
  const activeMembership = !!(customer && customer.membershipPlanId && customer.membershipEnd && new Date(customer.membershipEnd) >= new Date());

  useEffect(() => {
    if (!isNew) return; // don't override a saved bill's discount when just viewing/editing it
    if (activeMembership && customer) {
      const plan = membershipPlans.find(p => p.id === customer.membershipPlanId);
      if (plan) setDiscountPercent(plan.discountPercent || 0);
    }
    // eslint-disable-next-line
  }, [customerId]);

  const itemsWithDuration = items.map(it => ({ ...it, durationMins: diffMinutes(it.startTime, it.endTime) }));
  const { subtotal, discountAmount, total } = calcBillTotals(itemsWithDuration, discountPercent);
  const grandTotal = total + (Number(productAmount) || 0) + (Number(makeupAdvance) || 0) + productsSoldTotal;
  const paymentsTotal = payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const remainingToAllocate = grandTotal - paymentsTotal;
  const updatePayment = (idx, patch) => setPayments(payments.map((p, i) => i === idx ? { ...p, ...patch } : p));
  const addPaymentRow = () => setPayments([...payments, { mode: 'Cash', amount: Math.max(0, remainingToAllocate) }]);
  const removePaymentRow = (idx) => setPayments(payments.filter((_, i) => i !== idx));
  useEffect(() => {
    // with a single payment row (the common case), auto-track the Grand Total
    // so this feels exactly as simple as the old single-payment-mode dropdown --
    // manual amount entry only kicks in once a second payment mode is added.
    if (payments.length === 1 && payments[0].amount !== grandTotal) {
      setPayments([{ ...payments[0], amount: grandTotal }]);
    }
    // eslint-disable-next-line
  }, [grandTotal, payments.length]);

  const updateItem = (idx, patch) => setItems(items.map((it, i) => i === idx ? { ...it, ...patch } : it));
  const selectService = (idx, serviceId) => {
    const svc = services.find(s => s.id === serviceId);
    // v17 (#11): pre-fill the products this service usually uses; staff change the amounts if needed
    const usual = svc && svc.usualProducts ? svc.usualProducts.filter(u => bbById[u.productId]).map(u => ({ productId: u.productId, qty: Number(u.qty) || 0 })) : [];
    updateItem(idx, { serviceId, price: svc ? svc.price : 0, productsUsed: usual });
  };
  const updateUsage = (idx, uIdx, patch) => setItems(items.map((it, i) => i === idx ? { ...it, productsUsed: (it.productsUsed || []).map((u, j) => j === uIdx ? { ...u, ...patch } : u) } : it));
  const addUsage = (idx) => setItems(items.map((it, i) => i === idx ? { ...it, productsUsed: [...(it.productsUsed || []), { productId: '', qty: 0 }] } : it));
  const removeUsage = (idx, uIdx) => setItems(items.map((it, i) => i === idx ? { ...it, productsUsed: (it.productsUsed || []).filter((_, j) => j !== uIdx) } : it));
  const addItemRow = () => setItems([...items, { serviceId: '', price: 0, startTime: '', endTime: '', staffId: items.length ? items[items.length - 1].staffId : '', productsUsed: [] }]);
  const removeItemRow = (idx) => setItems(items.filter((_, i) => i !== idx));

  const quickAddCustomer = () => {
    if (!newCustName.trim()) { notify('Enter a name for the new customer'); return; }
    const dup = findCustomerByPhone(customers, newCustPhone);
    if (dup) {
      notify(`${dup.name} already has this number — selected them instead`);
      setCustomerId(dup.id);
      setShowNewCustomer(false); setNewCustName(''); setNewCustPhone(''); setNewCustGender(''); setNewCustDob('');
      return;
    }
    const c = { id: uid(), name: newCustName.trim(), phone: newCustPhone.trim(), dob: newCustDob, gender: newCustGender, joinDate: todayISO(), membershipPlanId: '', membershipStart: '', membershipEnd: '' };
    saveCustomers([...customers, c]);
    setCustomerId(c.id);
    setShowNewCustomer(false); setNewCustName(''); setNewCustPhone(''); setNewCustGender(''); setNewCustDob('');
    notify('Customer added');
  };

  const submit = () => {
    if (!customerId) { notify('Select a customer'); return; }
    const validItems = itemsWithDuration.filter(it => it.serviceId);
    if (!validItems.length) { notify('Add at least one service'); return; }
    if (validItems.some(it => !it.staffId)) { notify('Select a staff member for every service'); return; }
    const validProductsSold = productsSold.filter(p => p.entryId && p.productId && p.quantitySold > 0);
    const validPayments = payments.filter(p => Number(p.amount) > 0);
    if (!validPayments.length) { notify('Enter at least one payment amount'); return; }
    if (Math.abs(remainingToAllocate) >= 0.5) { notify(`Payments must add up to the Grand Total (${fmtINR(remainingToAllocate)} still unallocated)`); return; }
    const record = {
      id: bill ? bill.id : uid(),
      date: new Date(date).toISOString(), customerId,
      staffId: validItems[0].staffId, // "primary" staff for this bill, kept for simple displays/backward-compat; per-item staffId below is the source of truth
      items: validItems.map(({ serviceId, price, durationMins, startTime, endTime, staffId, productsUsed }) => ({
        serviceId, price, durationMins, startTime, endTime, staffId,
        productsUsed: (productsUsed || []).filter(u => u.productId && Number(u.qty) > 0).map(u => ({ productId: u.productId, qty: Number(u.qty) })),
      })),
      notes: notes.trim(),
      subtotal, discountPercent: Number(discountPercent) || 0, discountAmount, total,
      productAmount: Number(productAmount) || 0, makeupAdvance: Number(makeupAdvance) || 0,
      linkedMakeupBookingId: Number(makeupAdvance) > 0 ? linkedMakeupBookingId : '',
      offerCode: offerCodeText.trim(),
      payments: validPayments, paymentMode: validPayments[0].mode, // paymentMode kept as a simple fallback for anything reading the old field
      productsSold: validProductsSold,
      retailProducts: validProductsSold.map(p => ({
        stockEntryId: p.entryId, productLineId: p.productId,
        quantity: Number(p.quantitySold) || 0, salePrice: Number(p.salePriceEach) || 0, landingPrice: Number(p.landingPriceEach) || 0,
      })),
    };
    if (!isNew) record.invoiceNumber = bill.invoiceNumber; // preserve on edit; server assigns a new one only when absent
    const savingRetail = validProductsSold.length > 0 || originalProductsSold.length > 0;
    const savingMakeupLink = record.linkedMakeupBookingId || (bill && bill.linkedMakeupBookingId);
    if (isNew) saveBills([...bills, record]);
    else saveBills(bills.map(b => b.id === record.id ? record : b));
    const missing = record.items.filter(it => serviceExpectsUsage(servicesById[it.serviceId]) && !it.productsUsed.length).map(it => servicesById[it.serviceId].name);
    if (savingRetail || savingMakeupLink) {
      // the server just reconciled stock quantities and/or the linked makeup booking's balance -- refresh to reflect it immediately
      setTimeout(() => { refreshAll().catch(() => {}); }, 400);
    }
    notify(missing.length ? `${isNew ? 'Bill saved' : 'Bill updated'} — product usage not entered for ${missing.join(', ')}` : (isNew ? 'Bill saved' : 'Bill updated'));
    onClose();
  };
  const removeBill = () => {
    if (!window.confirm(`Delete invoice ${bill.invoiceNumber || ''}? This cannot be undone.`)) return;
    saveBills(bills.filter(b => b.id !== bill.id));
    notify('Bill deleted');
    onClose();
  };

  return (
    <Modal title={isNew ? 'New Bill' : `Edit Bill${bill.invoiceNumber ? ' — ' + bill.invoiceNumber : ''}`} onClose={onClose} wide>
      <div className="grid grid-cols-2 gap-x-4">
        <Field label="Customer">
          {!showNewCustomer ? (
            <div className="flex gap-2">
              <div className="flex-1"><CustomerPicker customers={customers} value={customerId} onChange={setCustomerId} /></div>
              <button type="button" onClick={() => setShowNewCustomer(true)} className="text-xs px-2 rounded-md border border-stone-300 text-stone-600 whitespace-nowrap">+ New</button>
            </div>
          ) : (
            <div className="bg-stone-50 border border-stone-200 rounded-md p-2 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <input className={inputCls} placeholder="Name" value={newCustName} onChange={e => setNewCustName(e.target.value)} />
                <input className={inputCls} placeholder="Phone" value={newCustPhone} onChange={e => setNewCustPhone(e.target.value)} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select className={inputCls} value={newCustGender} onChange={e => setNewCustGender(e.target.value)}>
                  <option value="">Gender —</option>
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                  <option value="Other">Other</option>
                </select>
                <input type="date" className={inputCls} value={newCustDob} onChange={e => setNewCustDob(e.target.value)} placeholder="Birthday" />
              </div>
              <div className="flex gap-2 justify-end">
                <button type="button" onClick={() => setShowNewCustomer(false)} className="text-xs px-2 py-1 rounded-md border border-stone-300 text-stone-600">Cancel</button>
                <button type="button" onClick={quickAddCustomer} className="text-xs px-3 py-1 rounded-md bg-amber-700 text-white">Add Customer</button>
              </div>
            </div>
          )}
          {activeMembership && <div className="mt-1"><Badge tone="active">Member — discount auto-applied</Badge></div>}
        </Field>
        <Field label="Date"><input type="date" className={inputCls} value={date} onChange={e => setDate(e.target.value)} /></Field>
      </div>

      <div className="mt-2 mb-2 text-xs font-medium text-stone-500">Services — pick the staff member for each one (useful when two customers on one bill are attended by different staff)</div>
      <div className="space-y-2">
        {items.map((it, idx) => (
          <div key={idx} className="flex flex-wrap items-center gap-2 bg-stone-50 border border-stone-200 rounded-md p-2">
            <ServicePicker services={services} value={it.serviceId} onChange={id => selectService(idx, id)} popularIds={popularServiceIds} />
            <select className={inputCls} style={{ maxWidth: '150px' }} value={it.staffId} onChange={e => updateItem(idx, { staffId: e.target.value })}>
              <option value="">Staff…</option>
              {staff.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <input type="number" className="border border-stone-300 rounded-md px-2 py-2 text-sm" style={{ width: '90px' }} value={it.price} onChange={e => updateItem(idx, { price: Number(e.target.value) || 0 })} title="Price — edit for on-spot discounts" />
            <input type="time" className="border border-stone-300 rounded-md px-2 py-2 text-sm" value={it.startTime} onChange={e => updateItem(idx, { startTime: e.target.value })} />
            <span className="text-stone-400 text-xs">to</span>
            <input type="time" className="border border-stone-300 rounded-md px-2 py-2 text-sm" value={it.endTime} onChange={e => updateItem(idx, { endTime: e.target.value })} />
            <span className="text-xs text-stone-500 whitespace-nowrap">{diffMinutes(it.startTime, it.endTime) ? diffMinutes(it.startTime, it.endTime) + ' min' : ''}</span>
            <button type="button" onClick={() => removeItemRow(idx)} className="text-stone-400 hover:text-red-600 ml-auto text-sm">Remove</button>
            {it.serviceId && (bbProducts.length > 0 || (it.productsUsed || []).length > 0) && (
              <div className="sm-usage" data-testid={`usage-${idx}`}>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-stone-600">Products used{servicesById[it.serviceId] && servicesById[it.serviceId].category === 'Combo' ? ' · combo' : ''}</span>
                  {serviceExpectsUsage(servicesById[it.serviceId]) && !(it.productsUsed || []).some(u => u.productId && Number(u.qty) > 0) && <span className="sm-pill p-warn">Not entered yet</span>}
                </div>
                {(it.productsUsed || []).map((u, uIdx) => {
                  const p = bbById[u.productId];
                  const left = p ? bbBalance[p.id] : null;
                  return (
                    <div key={uIdx} className="sm-usage-row">
                      <select aria-label="Product used" className="sm-input" style={{ flex: '1 1 220px', width: 'auto' }} value={u.productId} onChange={e => updateUsage(idx, uIdx, { productId: e.target.value, qty: bbById[e.target.value] && bbById[e.target.value].unit === 'kits' ? 1 : u.qty })}>
                        <option value="">Select product…</option>
                        {['Kit', 'Consumable', 'Colour'].map(k => (
                          <optgroup key={k} label={BACKBAR_KIND_LABEL[k]}>
                            {bbProducts.filter(x => x.kind === k).map(x => <option key={x.id} value={x.id}>{x.name} · {fmtQty(bbBalance[x.id], x.unit)} left</option>)}
                          </optgroup>
                        ))}
                      </select>
                      <input aria-label="Quantity used" type="number" min="0" step="any" className="sm-input" style={{ width: 90 }} value={u.qty} onChange={e => updateUsage(idx, uIdx, { qty: e.target.value })} />
                      <span className="text-xs text-stone-500" style={{ width: 34 }}>{p ? unitShort(p.unit) : ''}</span>
                      {p && left != null && Number(u.qty) > left && <span className="sm-pill p-bad">{left <= 0 ? 'Out of stock — update Stock & Orders' : `Only ${fmtQty(left, p.unit)} in stock`}</span>}
                      <button type="button" onClick={() => removeUsage(idx, uIdx)} className="text-stone-400 hover:text-red-600 text-xs">Remove</button>
                    </div>
                  );
                })}
                <button type="button" onClick={() => addUsage(idx)} className="text-xs text-amber-700 mt-1">+ Add product used</button>
              </div>
            )}
          </div>
        ))}
      </div>
      <button type="button" onClick={addItemRow} className="mt-2 text-xs text-amber-700">+ Add another service</button>
      <div className="text-xs text-stone-400 mt-1">Tip: the price field next to each service is editable — adjust it directly for on-spot discounts.</div>

      <div className="grid grid-cols-2 gap-x-4 mt-4">
        <Field label="Discount %"><input type="number" min="0" max="100" className={inputCls} value={discountPercent} onChange={e => setDiscountPercent(e.target.value)} /></Field>
        <Field label="Offer Code (optional)"><input className={inputCls} value={offerCodeText} onChange={e => setOfferCodeText(e.target.value)} /></Field>
      </div>
      <Field label="Product Amount (₹, optional)"><input type="number" min="0" className={inputCls} value={productAmount} onChange={e => setProductAmount(e.target.value)} /></Field>
      {makeupAdvance > 0 && (
        <div className="sm-note mb-3">This older bill includes a makeup advance of {fmtINR(makeupAdvance)}. It stays on the bill so the payments still add up, but it is no longer counted in salon sales. New makeup payments are recorded on the booking under Makeup Bookings.</div>
      )}
      <div className="text-xs text-stone-400 -mt-2 mb-3">"Product Amount" is for anything not tracked in inventory. To sell a specific tracked product (and deduct it from stock automatically), use Retail Products Sold below.</div>

      <div className="mt-2 mb-2 text-xs font-medium text-stone-500">Retail Products Sold (deducts from stock automatically)</div>
      <div className="space-y-2">
        {productsSold.map((p, idx) => (
          <div key={idx} className="flex flex-wrap items-center gap-2 bg-stone-50 border border-stone-200 rounded-md p-2">
            <select className={inputCls} style={{ maxWidth: '220px' }} value={p.entryId && p.productId ? `${p.entryId}|${p.productId}` : ''}
              onChange={e => { const [entryId, productId] = e.target.value.split('|'); selectProductSold(idx, entryId, productId); }}>
              <option value="">Select product…</option>
              {availableRetail.map(r => <option key={`${r.entryId}|${r.productId}`} value={`${r.entryId}|${r.productId}`}>{r.name} ({fmtINR(r.salePrice)}, {r.effectiveAvailable} left)</option>)}
            </select>
            <input type="number" min="1" className="border border-stone-300 rounded-md px-2 py-2 text-sm" style={{ width: '80px' }} value={p.quantitySold} onChange={e => updateProductSold(idx, { quantitySold: Number(e.target.value) || 1 })} />
            <span className="text-xs text-stone-500 whitespace-nowrap">{p.quantitySold > 0 && p.salePriceEach > 0 ? fmtINR(p.quantitySold * p.salePriceEach) : ''}</span>
            <button type="button" onClick={() => removeProductSoldRow(idx)} className="text-stone-400 hover:text-red-600 ml-auto text-sm">Remove</button>
          </div>
        ))}
      </div>
      {availableRetail.length === 0
        ? <div className="text-xs text-stone-400 mb-3">No retail stock available — add some under Product Inventory.</div>
        : <button type="button" onClick={addProductSoldRow} className="text-xs text-amber-700 mb-3">+ Add a retail product sold</button>}

      <div className="border-t border-stone-200 mt-3 pt-3 text-sm space-y-1">
        <div className="flex justify-between text-stone-500"><span>Subtotal (services)</span><span>{fmtINR(subtotal)}</span></div>
        <div className="flex justify-between text-stone-500"><span>Discount</span><span>-{fmtINR(discountAmount)}</span></div>
        <div className="flex justify-between text-stone-800 font-medium text-base"><span>Total (services)</span><span>{fmtINR(total)}</span></div>
        {productsSoldTotal > 0 && (
          <div className="flex justify-between text-stone-500"><span>Retail products sold</span><span>{fmtINR(productsSoldTotal)}</span></div>
        )}
        <div className="flex justify-between text-stone-800 font-medium text-base pt-1 border-t border-stone-100">
          <span>Grand Total</span>
          <span>{fmtINR(grandTotal)}</span>
        </div>
        {isNew && <div className="text-xs text-stone-400">An invoice number is assigned automatically when you save.</div>}
      </div>

      <Field label="Notes"><textarea className={inputCls} rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder="e.g. sensitive skin, prefers Priya, patch test done" /></Field>

      <div className="mt-3 mb-2 text-xs font-medium text-stone-500">Payment{payments.length > 1 ? 's' : ''} — split across modes if needed</div>
      <div className="space-y-2">
        {payments.map((p, idx) => (
          <div key={idx} className="flex items-center gap-2">
            <select className={inputCls} style={{ maxWidth: '160px' }} value={p.mode} onChange={e => updatePayment(idx, { mode: e.target.value })}>
              {PAYMENT_MODES.map(m => <option key={m}>{m}</option>)}
            </select>
            <input type="number" min="0" className="border border-stone-300 rounded-md px-2 py-2 text-sm w-32" value={p.amount} onChange={e => updatePayment(idx, { amount: Number(e.target.value) || 0 })} />
            {payments.length > 1 && <button type="button" onClick={() => removePaymentRow(idx)} className="text-stone-400 hover:text-red-600 text-sm">Remove</button>}
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between mt-2 mb-3">
        <button type="button" onClick={addPaymentRow} className="text-xs text-amber-700">+ Split into another payment mode</button>
        <span className={`text-xs font-medium ${Math.abs(remainingToAllocate) < 0.5 ? 'text-emerald-700' : 'text-red-600'}`}>
          {Math.abs(remainingToAllocate) < 0.5 ? 'Fully allocated' : `Remaining to allocate: ${fmtINR(remainingToAllocate)}`}
        </span>
      </div>

      <div className="flex justify-between mt-5 pt-4 border-t border-stone-200">
        <div>{!isNew && <button onClick={removeBill} className="text-red-600 text-sm">Delete Bill</button>}</div>
        <div className="flex gap-2">
          <button onClick={onClose} className="px-4 py-2 text-sm rounded-md border border-stone-300 text-stone-600">Cancel</button>
          <button onClick={submit} className="px-4 py-2 text-sm rounded-md bg-amber-700 hover:bg-amber-800 text-white">{isNew ? 'Save Bill' : 'Update Bill'}</button>
        </div>
      </div>
    </Modal>
  );
}

/* ---------------- customers ---------------- */
const CUSTOMER_TABS = [{ value: 'all', label: 'All customers' }, { value: 'new', label: 'New customers' }, { value: 'notret', label: 'Not returned' }];
function CustomersView({ ctx }) {
  const { customers, bills, settings, customersNav, setCustomersNav } = ctx;
  // v18: the dashboard can open a specific tab (and date range); read it once, then clear it
  const [nav] = useState(customersNav || null);
  const [tab, setTab] = useState((customersNav && customersNav.tab) || 'all');
  useEffect(() => { if (customersNav) setCustomersNav(null); }, []); // eslint-disable-line
  const [query, setQuery] = useState('');
  const [genderFilter, setGenderFilter] = useState('');
  const [modal, setModal] = useState(null);
  const [lastVisitFrom, setLastVisitFrom] = useState('');
  const [lastVisitTo, setLastVisitTo] = useState('');
  // v18.1: stats for all customers in one pass; typing stays smooth (search runs just after the keystroke);
  // the table shows 100 rows at a time.
  const statsIdx = useMemo(() => customerStatsIndex(bills), [bills]);
  const q = useDeferredValue(query);
  const PAGE = 100;
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => { setLimit(PAGE); }, [q, genderFilter, lastVisitFrom, lastVisitTo]);
  const searched = useMemo(() => { const ql = q.toLowerCase(), qp = normalizePhone(q); return customers.filter(c => matchesGender(c.gender, genderFilter) && ((c.name + ' ' + (c.phone || '')).toLowerCase().includes(ql) || (qp && normalizePhone(c.phone).includes(qp)))); }, [customers, q, genderFilter]);
  const filtered = useMemo(() => searched.filter(c => {
    if (!lastVisitFrom && !lastVisitTo) return true;
    const stats = statsFor(statsIdx, c.id);
    if (!stats.lastVisit) return false;
    const lv = stats.lastVisit.slice(0, 10);
    if (lastVisitFrom && lv < lastVisitFrom) return false;
    if (lastVisitTo && lv > lastVisitTo) return false;
    return true;
  }), [searched, statsIdx, lastVisitFrom, lastVisitTo]);
  // v18.1: rows only re-draw when the results change, not on every keystroke
  const customerRows = useMemo(() => filtered.slice(0, limit).map(c => {
                const stats = statsFor(statsIdx, c.id);
                const inactive = stats.lastVisit
                  ? Math.floor((Date.now() - new Date(stats.lastVisit).getTime()) / 86400000) >= settings.inactiveDays
                  : Math.floor((Date.now() - new Date(c.joinDate).getTime()) / 86400000) >= settings.inactiveDays;
                const mStatus = membershipStatus(c);
                return (
                  <tr key={c.id} className="hover:bg-stone-50 cursor-pointer" onClick={() => setModal(c)}>
                    <td className="px-4 py-2 text-stone-800 font-medium whitespace-nowrap">{c.name}</td>
                    <td className="px-4 py-2 text-stone-500 whitespace-nowrap">{c.phone || '—'}</td>
                    <td className="px-4 py-2"><GenderPill gender={c.gender} /></td>
                    <td className="px-4 py-2">{mStatus !== 'None' ? <Badge tone={mStatus === 'Active' ? 'active' : 'danger'}>{mStatus}</Badge> : <span className="text-stone-300">—</span>}</td>
                    <td className="px-4 py-2 text-stone-500 whitespace-nowrap">
                      {fmtDate(stats.lastVisit)} {inactive && <Badge tone="warn">Inactive</Badge>}
                    </td>
                    <td className="px-4 py-2 text-right text-stone-600">{stats.totalVisits}</td>
                    <td className="px-4 py-2 text-right font-medium text-stone-800 whitespace-nowrap">{fmtINR(stats.totalSpend)}</td>
                    <td className="px-4 py-2 text-right text-stone-300">›</td>
                  </tr>
                );
              }), [filtered, limit, statsIdx, settings.inactiveDays]);
  return (
    <div>
      <SectionHeader title="Customers" sub={`${customers.length.toLocaleString('en-IN')} customers · ${customers.filter(c => c.gender === 'Female').length} female · ${customers.filter(c => c.gender === 'Male').length} male`} action={
        <button onClick={() => setModal('new')} className="sm-btn pri">+ New Customer</button>
      } />
      <div style={{ marginBottom: 16 }}><Seg options={CUSTOMER_TABS} value={tab} onChange={setTab} label="Customer list" /></div>
      {tab === 'new' && <NewCustomersPanel ctx={ctx} initialFrom={nav && nav.tab === 'new' ? nav.from : null} initialTo={nav && nav.tab === 'new' ? nav.to : null} onOpen={setModal} />}
      {tab === 'notret' && <NotReturnedPanel ctx={ctx} />}
      {tab === 'all' && <>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <SearchBox value={query} onChange={setQuery} placeholder="Search by name or phone…" label="Search customers" />
        <div style={{ marginBottom: 12 }}><Seg options={GENDER_FILTERS} value={genderFilter} onChange={setGenderFilter} label="Gender" /></div>
        <Field label="Last Visit From"><input type="date" className={inputCls} value={lastVisitFrom} onChange={e => setLastVisitFrom(e.target.value)} /></Field>
        <Field label="Last Visit To"><input type="date" className={inputCls} value={lastVisitTo} onChange={e => setLastVisitTo(e.target.value)} /></Field>
        {(lastVisitFrom || lastVisitTo) && <button onClick={() => { setLastVisitFrom(''); setLastVisitTo(''); }} className="text-xs px-3 py-2 rounded-md border border-stone-300 text-stone-600 h-10">Clear Dates</button>}
      </div>
      {customers.length === 0 ? <EmptyState title="No customers yet" sub="Add your first customer to get started." /> : filtered.length === 0 ? <EmptyState title="No customers match" sub="Try a different search or date range." /> : (
        <div className="bg-white rounded-lg border border-stone-200 overflow-hidden overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-stone-400 uppercase tracking-wide border-b border-stone-200">
                <th className="px-4 py-2 font-medium">Name</th>
                <th className="px-4 py-2 font-medium">Phone</th>
                <th className="px-4 py-2 font-medium">Gender</th>
                <th className="px-4 py-2 font-medium">Membership</th>
                <th className="px-4 py-2 font-medium">Last Visit</th>
                <th className="px-4 py-2 font-medium text-right">Visits</th>
                <th className="px-4 py-2 font-medium text-right">Spend</th>
                <th className="px-4 py-2 font-medium"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dotted divide-stone-200">
              {customerRows}
            </tbody>
          </table>
          {filtered.length > limit && <div style={{ padding: 12, textAlign: 'center', borderTop: '1px solid var(--line)' }}>
            <span className="sm-small sm-muted" style={{ marginRight: 12 }}>Showing {limit.toLocaleString('en-IN')} of {filtered.length.toLocaleString('en-IN')}</span>
            <button className="sm-btn" onClick={() => setLimit(l => l + PAGE * 2)}>Show more</button>
            <button className="sm-btn" style={{ marginLeft: 8 }} onClick={() => setLimit(filtered.length)}>Show all</button>
          </div>}
        </div>
      )}
      </>}
      {modal && <CustomerForm ctx={ctx} customer={modal === 'new' ? null : modal} onClose={() => setModal(null)} />}
    </div>
  );
}

/* ---------------- v18: new customers & not-returned lists ---------------- */
function NewCustomersPanel({ ctx, initialFrom, initialTo, onOpen }) {
  const { customers, bills, settings, servicesById, staffById, notify } = ctx;
  const todayStr = todayISO();
  const cyc = cycleRangeFor(todayStr, settings.cycleStartDay);
  const prevCyc = cycleRangeFor(addDaysStr(cyc.from, -1), settings.cycleStartDay);
  const presets = { cycle: cyc, prev: prevCyc, last30: { from: addDaysStr(todayStr, -29), to: todayStr } };
  const startFrom = initialFrom || cyc.from, startTo = initialTo || cyc.to;
  const matchPreset = (f, t) => Object.keys(presets).find(k => presets[k].from === f && presets[k].to === t) || 'custom';
  const [from, setFrom] = useState(startFrom);
  const [to, setTo] = useState(startTo);
  const [preset, setPreset] = useState(matchPreset(startFrom, startTo));
  const [gender, setGender] = useState('');
  const visitIdx = useMemo(() => customerVisitIndex(bills), [bills]);
  const choosePreset = (k) => { setPreset(k); if (presets[k]) { setFrom(presets[k].from); setTo(presets[k].to); } };
  const lo = from && to && from > to ? to : from, hi = from && to && from > to ? from : to;
  const all = (lo && hi) ? newCustomersBetween(customers, visitIdx, lo, hi) : [];
  const rows = all.filter(c => matchesGender(c.gender, gender)).map(c => {
    const e = visitIdx[c.id];
    return { c, e, firstTotal: e.firstBills.reduce((s, b) => s + (b.total || 0), 0), services: billServiceNames(e.firstBills, servicesById), staffNames: billStaffNames(e.firstBills, staffById) };
  }).sort((a, b) => a.e.first.localeCompare(b.e.first) || (a.c.name || '').localeCompare(b.c.name || ''));
  const female = rows.filter(r => r.c.gender === 'Female').length, male = rows.filter(r => r.c.gender === 'Male').length;
  const spend = rows.reduce((s, r) => s + r.firstTotal, 0);
  const cameBack = rows.filter(r => r.e.visits > 1).length;
  const exportCSV = () => {
    if (!rows.length) { notify('No new customers in this date range'); return; }
    const out = rows.map(r => ({
      Name: r.c.name, Phone: r.c.phone || '', Gender: r.c.gender || '', 'First visit': fmtDate(r.e.first),
      'Invoice': r.e.firstBills.map(b => b.invoiceNumber).filter(Boolean).join(' '), 'First bill (₹)': Math.round(r.firstTotal),
      Services: r.services, Staff: r.staffNames, Visits: r.e.visits, 'Came back': r.e.visits > 1 ? 'Yes' : 'Not yet', Notes: r.c.notes || '',
    }));
    downloadText(`new-customers-${lo}-to-${hi}.csv`, toCSV(out), 'text/csv');
  };
  return (
    <div data-testid="new-customers-panel">
      <div className="sm-filters">
        <div className="sm-lbl">First visit<Seg options={[{ value: 'cycle', label: 'This cycle' }, { value: 'prev', label: 'Previous cycle' }, { value: 'last30', label: 'Last 30 days' }, { value: 'custom', label: 'Custom' }]} value={preset} onChange={choosePreset} label="First visit range" /></div>
        <label className="sm-lbl">From<input type="date" className="sm-input" aria-label="New customers from" value={from} onChange={e => { setFrom(e.target.value); setPreset('custom'); }} /></label>
        <label className="sm-lbl">To<input type="date" className="sm-input" aria-label="New customers to" value={to} onChange={e => { setTo(e.target.value); setPreset('custom'); }} /></label>
        <div className="sm-lbl">Gender<Seg options={GENDER_FILTERS} value={gender} onChange={setGender} label="Gender" /></div>
        <button onClick={exportCSV} className="sm-btn pri" style={{ marginLeft: 'auto' }}>⤓ Export CSV</button>
      </div>
      <div className="sm-stats">
        <div><b data-testid="new-count">{rows.length}</b>new customers</div>
        <div><b>{female} F · {male} M</b>gender</div>
        <div><b>{fmtINR(spend)}</b>first-visit spend</div>
        <div><b>{cameBack}</b>already came back</div>
      </div>
      {rows.length === 0 ? <EmptyState title="No new customers in this range" sub="A new customer is someone whose first-ever bill falls between From and To." /> : (
        <div className="sm-tbl"><table>
          <thead><tr><th>Name</th><th>Phone</th><th>Gender</th><th>First visit</th><th className="r">First bill</th><th>Services</th><th>Staff</th><th className="r">Visits</th><th>Came back?</th></tr></thead>
          <tbody>{rows.map(r => (
            <tr key={r.c.id} className="click" onClick={() => onOpen(r.c)}>
              <td className="nw"><b>{r.c.name}</b></td>
              <td className="nw">{r.c.phone || '—'}</td>
              <td><GenderPill gender={r.c.gender} /></td>
              <td className="nw">{fmtDate(r.e.first)}</td>
              <td className="r nw">{fmtINR(r.firstTotal)}</td>
              <td style={{ minWidth: 160 }}>{r.services}</td>
              <td className="nw">{r.staffNames || '—'}</td>
              <td className="r">{r.e.visits}</td>
              <td>{r.e.visits > 1 ? <span className="sm-pill p-good">Yes</span> : <span className="sm-pill p-o">Not yet</span>}</td>
            </tr>))}</tbody>
        </table></div>
      )}
      <div className="sm-small sm-muted" style={{ marginTop: 10 }}>A new customer is someone whose first-ever bill falls between From and To. The CSV opens in Excel or Google Sheets.</div>
    </div>
  );
}

function NotReturnedPanel({ ctx }) {
  const { customers, bills, servicesById, staffById, notify, customerFollowups, saveCustomerFollowups, username, settings } = ctx;
  const todayStr = todayISO();
  const [minDays, setMinDays] = useState(NOT_RETURNED_DAYS);
  const [from, setFrom] = useState(addDaysStr(todayStr, -NOT_RETURNED_WINDOW_DAYS));
  const [to, setTo] = useState(todayStr);
  const [fuFilter, setFuFilter] = useState('all');
  const [selId, setSelId] = useState(null);
  const [status, setStatus] = useState(FOLLOWUP_STATUSES[0]);
  const [note, setNote] = useState('');
  const [callBack, setCallBack] = useState('');
  const panelRef = React.useRef(null);
  const visitIdx = useMemo(() => customerVisitIndex(bills), [bills]);
  const fuMap = followupsByCustomer(customerFollowups);
  const latest = id => { const h = fuMap[id]; return h && h.length ? h[h.length - 1] : null; };
  const base = notReturnedCustomers(customers, visitIdx, Number(minDays) || NOT_RETURNED_DAYS, from, to, todayStr).map(c => {
    const e = visitIdx[c.id];
    return { c, e, days: daysSinceStr(e.first, todayStr), last: latest(c.id), firstTotal: e.firstBills.reduce((s, b) => s + (b.total || 0), 0), services: billServiceNames(e.firstBills, servicesById), staffNames: billStaffNames(e.firstBills, staffById) };
  }).sort((a, b) => b.days - a.days);
  const rows = base.filter(r => fuFilter === 'all' || followupBucket(r.last && r.last.status) === fuFilter);
  const sel = base.find(r => r.c.id === selId) || null;
  const pick = (id) => {
    setSelId(id); setNote(''); setCallBack(''); setStatus(FOLLOWUP_STATUSES[0]);
    setTimeout(() => { if (panelRef.current && window.innerWidth < 900) panelRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 50);
  };
  const saveFollowup = () => {
    if (!sel) return;
    saveCustomerFollowups([...(customerFollowups || []), { id: uid(), customerId: sel.c.id, status, note: note.trim(), callBackDate: callBack, by: username || '', at: nowISO() }]);
    setNote(''); setCallBack('');
    notify('Follow-up saved');
  };
  const exportCSV = () => {
    if (!rows.length) { notify('No customers on this list'); return; }
    const out = rows.map(r => ({
      Name: r.c.name, Phone: r.c.phone || '', Gender: r.c.gender || '', 'First visit': fmtDate(r.e.first), 'Days since': r.days,
      Services: r.services, Staff: r.staffNames, 'First bill (₹)': Math.round(r.firstTotal),
      'Follow-up status': r.last ? r.last.status : 'Not contacted', Comment: r.last ? (r.last.note || '') : '', 'Call back on': r.last && r.last.callBackDate ? fmtDate(r.last.callBackDate) : '',
      By: r.last ? (r.last.by || '') : '', When: r.last ? fmtDateTime(r.last.at) : '', 'Follow-ups so far': (fuMap[r.c.id] || []).length,
    }));
    downloadText(`not-returned-${minDays}days-${todayStr}.csv`, toCSV(out), 'text/csv');
  };
  const salon = settings.salonName || 'our salon';
  const waMsg = sel ? `Hi ${sel.c.name}, thank you for visiting ${salon}! It's been a while since your ${sel.services ? sel.services.split(', ')[0] : 'visit'} with us. We'd love to see you again. Reply here to book a time that suits you.` : '';
  const history = sel ? (fuMap[sel.c.id] || []).slice().reverse() : [];
  return (
    <div data-testid="not-returned-panel">
      <div className="sm-filters">
        <label className="sm-lbl">Not back for at least
          <select className="sm-input" aria-label="Not back for at least" value={minDays} onChange={e => setMinDays(Number(e.target.value))}>{[25, 30, 45, 60, 90].map(d => <option key={d} value={d}>{d} days</option>)}</select>
        </label>
        <label className="sm-lbl">First visit from<input type="date" className="sm-input" aria-label="First visit from" value={from} onChange={e => setFrom(e.target.value)} /></label>
        <label className="sm-lbl">To<input type="date" className="sm-input" aria-label="First visit to" value={to} onChange={e => setTo(e.target.value)} /></label>
        <div className="sm-lbl">Follow-up<Seg options={[{ value: 'all', label: 'All' }, { value: 'none', label: 'Not contacted' }, { value: 'pending', label: 'In progress' }, { value: 'done', label: 'Closed' }]} value={fuFilter} onChange={setFuFilter} label="Follow-up filter" /></div>
        <button onClick={exportCSV} className="sm-btn pri" style={{ marginLeft: 'auto' }}>⤓ Export CSV</button>
      </div>
      <div className="sm-split">
        <div style={{ minWidth: 0 }}>
          {rows.length === 0 ? <div className="sm-card"><EmptyState title="Nobody on this list" sub={`New customers who came once and haven't been back for ${minDays}+ days show here.`} /></div> : (
            <div className="sm-tbl"><table>
              <thead><tr><th>Customer</th><th>First visit</th><th className="r">Days</th><th>Follow-up</th></tr></thead>
              <tbody>{rows.map(r => (
                <tr key={r.c.id} className={`click${selId === r.c.id ? ' sel' : ''}`} onClick={() => pick(r.c.id)}>
                  <td><b>{r.c.name}</b><div className="sm-small sm-muted">{r.c.phone || '—'}{r.services ? ` · ${r.services}` : ''}</div></td>
                  <td className="nw">{fmtDate(r.e.first)}</td>
                  <td className="r">{r.days}</td>
                  <td><span className={`sm-pill ${followupTone(r.last && r.last.status)}`}>{r.last ? r.last.status : 'Not contacted'}</span>
                    {r.last && r.last.callBackDate && <div className="sm-small sm-muted nw">Call back {fmtDate(r.last.callBackDate)}</div>}</td>
                </tr>))}</tbody>
            </table></div>
          )}
          <div className="sm-small sm-muted" style={{ marginTop: 10 }}>{base.length} customer{base.length === 1 ? '' : 's'} came once and haven't been back for {minDays}+ days. They drop off this list on their own when they get a second bill.</div>
        </div>
        <div className="sm-card" ref={panelRef} data-testid="followup-panel">
          {!sel ? <><h3 className="sm-h3" style={{ margin: 0 }}>Pick a customer</h3><div className="sm-small sm-muted" style={{ marginTop: 4 }}>Click a row to see and add follow-ups.</div></> : <>
            <h3 className="sm-h3" style={{ margin: 0 }}>{sel.c.name}</h3>
            <div className="sm-small sm-muted" style={{ marginTop: 4 }}>{sel.c.phone || 'No phone'} · first visit {fmtDate(sel.e.first)} ({sel.days} days ago){sel.services ? ` · ${sel.services}` : ''}{sel.staffNames ? ` with ${sel.staffNames}` : ''} · {fmtINR(sel.firstTotal)}</div>
            {sel.c.phone && <div className="sm-toolbar" style={{ marginTop: 12 }}>
              <a className="sm-btn wa" href={waLink(sel.c.phone, waMsg)} target="_blank" rel="noreferrer">WhatsApp</a>
              <a className="sm-btn" href={`tel:${(sel.c.phone || '').replace(/\s/g, '')}`}>Call</a>
            </div>}
            <div style={{ marginTop: 12 }}>
              <Field label="Status"><select className="sm-input" aria-label="Follow-up status" value={status} onChange={e => setStatus(e.target.value)}>{FOLLOWUP_STATUSES.map(x => <option key={x}>{x}</option>)}</select></Field>
              <Field label="Comment"><textarea className="sm-input" aria-label="Follow-up comment" rows={3} value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Said she'll come after Pongal for a facial" /></Field>
              <Field label="Call back on (optional)"><input type="date" className="sm-input" aria-label="Call back on" value={callBack} onChange={e => setCallBack(e.target.value)} /></Field>
              <button className="sm-btn pri" onClick={saveFollowup}>Save follow-up</button>
            </div>
            <div className="sm-hist" data-testid="followup-history">
              {history.length === 0 ? <div className="sm-muted">No follow-ups yet.</div> : history.map(h => (
                <div key={h.id}><span className={`sm-pill ${followupTone(h.status)}`}>{h.status}</span> {h.note || <span className="sm-muted">No comment</span>}
                  <small>{fmtDateTime(h.at)}{h.by ? ` · by ${h.by}` : ''}{h.callBackDate ? ` · call back ${fmtDate(h.callBackDate)}` : ''}</small></div>
              ))}
            </div>
          </>}
        </div>
      </div>
    </div>
  );
}

function CustomerForm({ ctx, customer, onClose }) {
  const { customers, saveCustomers, bills, membershipPlans, notify } = ctx;
  const isNew = !customer;
  const [name, setName] = useState(customer ? customer.name : '');
  const [phone, setPhone] = useState(customer ? customer.phone : '');
  const [dob, setDob] = useState(customer ? customer.dob : '');
  const [gender, setGender] = useState(customer ? customer.gender : '');
  const [membershipPlanId, setMembershipPlanId] = useState(customer ? customer.membershipPlanId : '');
  const [membershipStart, setMembershipStart] = useState(customer ? customer.membershipStart : '');
  const [membershipEnd, setMembershipEnd] = useState(customer ? customer.membershipEnd : '');

  const applyPlan = (planId) => {
    setMembershipPlanId(planId);
    const plan = membershipPlans.find(p => p.id === planId);
    if (plan) {
      const start = todayISO();
      const end = new Date(); end.setDate(end.getDate() + (plan.durationDays || 365));
      setMembershipStart(start);
      setMembershipEnd(localDateStr(end));
    } else {
      setMembershipStart(''); setMembershipEnd('');
    }
  };

  const stats = !isNew ? customerStats(customer.id, bills) : null;
  const history = !isNew ? bills.filter(b => b.customerId === customer.id).sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 8) : [];

  const submit = () => {
    if (!name.trim()) { notify('Enter a name'); return; }
    const dup = findCustomerByPhone(customers, phone, customer ? customer.id : null);
    if (dup) { notify(`${dup.name} already has this phone number — use their profile instead of creating a duplicate`); return; }
    const record = { id: customer ? customer.id : uid(), name: name.trim(), phone: (phone || '').trim(), dob: dob || '', gender: gender || '', joinDate: customer ? customer.joinDate : todayISO(), membershipPlanId: membershipPlanId || '', membershipStart: membershipStart || '', membershipEnd: membershipEnd || '' };
    if (isNew) saveCustomers([...customers, record]);
    else saveCustomers(customers.map(c => c.id === record.id ? record : c));
    notify(isNew ? 'Customer added' : 'Customer updated');
    onClose();
  };

  const remove = () => {
    if (!window.confirm(`Delete ${customer.name}? This cannot be undone.`)) return;
    saveCustomers(customers.filter(c => c.id !== customer.id));
    notify('Customer deleted');
    onClose();
  };

  return (
    <Modal title={isNew ? 'New Customer' : 'Edit Customer'} onClose={onClose} wide>
      {!isNew && stats && (
        <div className="grid grid-cols-3 gap-3 mb-4">
          <StatCard label="Total Visits" value={stats.totalVisits} />
          <StatCard label="Total Spend" value={fmtINR(stats.totalSpend)} />
          <StatCard label="Last Visit" value={fmtDate(stats.lastVisit)} />
        </div>
      )}
      <div className="grid grid-cols-2 gap-x-4">
        <Field label="Name"><input className={inputCls} value={name} onChange={e => setName(e.target.value)} /></Field>
        <Field label="Phone"><input className={inputCls} value={phone} onChange={e => setPhone(e.target.value)} placeholder="10-digit number" /></Field>
        <Field label="Date of Birth"><input type="date" className={inputCls} value={dob || ''} onChange={e => setDob(e.target.value)} /></Field>
        <Field label="Gender">
          <select className={inputCls} value={gender || ''} onChange={e => setGender(e.target.value)}>
            <option value="">—</option>
            <option value="Female">Female</option>
            <option value="Male">Male</option>
            <option value="Other">Other</option>
          </select>
        </Field>
      </div>
      <Field label="Membership Plan">
        <select className={inputCls} value={membershipPlanId || ''} onChange={e => applyPlan(e.target.value)}>
          <option value="">No membership</option>
          {membershipPlans.map(p => <option key={p.id} value={p.id}>{p.name} — {p.discountPercent}% off</option>)}
        </select>
      </Field>
      {membershipPlanId && (
        <div className="grid grid-cols-2 gap-x-4">
          <Field label="Start Date"><input type="date" className={inputCls} value={membershipStart || ''} onChange={e => setMembershipStart(e.target.value)} /></Field>
          <Field label="End Date"><input type="date" className={inputCls} value={membershipEnd || ''} onChange={e => setMembershipEnd(e.target.value)} /></Field>
        </div>
      )}
      {!isNew && history.length > 0 && (
        <div className="mt-4">
          <div className="text-xs font-medium text-stone-500 mb-2">Recent Visits</div>
          <div className="border border-stone-200 rounded-md divide-y divide-dotted divide-stone-200">
            {history.map(b => (
              <div key={b.id} className="flex justify-between px-3 py-2 text-sm">
                <span className="text-stone-600">{fmtDate(b.date)}</span>
                <span className="text-stone-500">{b.items.length} service{b.items.length > 1 ? 's' : ''}</span>
                <span className="font-medium">{fmtINR(b.total)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="flex justify-between mt-5 pt-4 border-t border-stone-200">
        <div>{!isNew && <button onClick={remove} className="text-red-600 text-sm">Delete</button>}</div>
        <div className="flex gap-2">
          <button onClick={onClose} className="px-4 py-2 text-sm rounded-md border border-stone-300 text-stone-600">Cancel</button>
          <button onClick={submit} className="px-4 py-2 text-sm rounded-md bg-amber-700 text-white">Save</button>
        </div>
      </div>
    </Modal>
  );
}

/* ---------------- staff ---------------- */
function StaffView({ ctx }) {
  const { staff, bills, servicesById, setActiveTab } = ctx;
  const [modal, setModal] = useState(null);
  const weekStart = startOfWeek(new Date()), weekEnd = endOfWeek(new Date());
  return (
    <div>
      <SectionHeader title="Staff" action={
        <button onClick={() => setModal('new')} className="bg-amber-700 hover:bg-amber-800 text-white text-sm px-3 py-2 rounded-md">+ New Staff</button>
      } />
      {staff.length === 0 ? <EmptyState title="No staff yet" sub="Add your team to start tracking performance." /> : (
        <div className="bg-white rounded-lg border border-stone-200 overflow-hidden overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-stone-400 uppercase tracking-wide border-b border-stone-200">
                <th className="px-4 py-2 font-medium">Name</th>
                <th className="px-4 py-2 font-medium">Role</th>
                <th className="px-4 py-2 font-medium text-right">Target Mon–Fri</th>
                <th className="px-4 py-2 font-medium text-right">Target Sat–Sun</th>
                <th className="px-4 py-2 font-medium text-right">Customers (wk)</th>
                <th className="px-4 py-2 font-medium text-right">Revenue (wk)</th>
                <th className="px-4 py-2 font-medium text-right">ABV (wk)</th>
                <th className="px-4 py-2 font-medium text-right">Premium % (wk)</th>
                <th className="px-4 py-2 font-medium"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dotted divide-stone-200">
              {staff.map(s => {
                const m = computeStaffMetrics(bills, s.id, weekStart, weekEnd, servicesById);
                return (
                  <tr key={s.id} className="hover:bg-stone-50 cursor-pointer" onClick={() => setModal(s)}>
                    <td className="px-4 py-2 text-stone-800 font-medium whitespace-nowrap">{s.name}</td>
                    <td className="px-4 py-2 text-stone-500 whitespace-nowrap">{s.role || '—'}</td>
                    <td className="px-4 py-2 text-right text-stone-600 whitespace-nowrap">{fmtINR(staffTargets(s).weekday)}</td>
                    <td className="px-4 py-2 text-right text-stone-600 whitespace-nowrap">{fmtINR(staffTargets(s).weekend)}</td>
                    <td className="px-4 py-2 text-right text-stone-600">{m.uniqueCustomers}</td>
                    <td className="px-4 py-2 text-right font-medium text-stone-800 whitespace-nowrap">{fmtINR(m.revenue)}</td>
                    <td className="px-4 py-2 text-right text-stone-600 whitespace-nowrap">{fmtINR(m.abv)}</td>
                    <td className="px-4 py-2 text-right text-stone-600">{m.premiumConversion.toFixed(0)}%</td>
                    <td className="px-4 py-2 text-right text-stone-300">›</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <button onClick={() => setActiveTab('reports')} className="mt-3 text-xs text-amber-700">View full weekly report →</button>
      {modal && <StaffForm ctx={ctx} staffMember={modal === 'new' ? null : modal} onClose={() => setModal(null)} />}
    </div>
  );
}
function StaffForm({ ctx, staffMember, onClose }) {
  const { staff, saveStaff, notify } = ctx;
  const isNew = !staffMember;
  const t = staffTargets(staffMember || {});
  const [name, setName] = useState(staffMember ? staffMember.name : '');
  const [role, setRole] = useState(staffMember ? staffMember.role : '');
  const [phone, setPhone] = useState(staffMember ? staffMember.phone : '');
  const [monthlyTarget, setMonthlyTarget] = useState(staffMember ? (staffMember.monthlyTarget || 0) : 0);
  const [weekdayTarget, setWeekdayTarget] = useState(staffMember ? t.weekday : 0);
  const [weekendTarget, setWeekendTarget] = useState(staffMember ? t.weekend : 0);
  const [incentivePercent, setIncentivePercent] = useState(staffMember ? (staffMember.incentivePercent || 5) : 5);
  const submit = () => {
    if (!name.trim()) { notify('Enter a name'); return; }
    const record = {
      ...(staffMember || {}),
      id: staffMember ? staffMember.id : uid(), name: name.trim(), role: (role || '').trim(), phone: (phone || '').trim(),
      monthlyTarget: Number(monthlyTarget) || 0,
      weekdayTarget: Number(weekdayTarget) || 0, weekendTarget: Number(weekendTarget) || 0,
      dailyTarget: Number(weekdayTarget) || 0, // kept for anything that still reads a single daily target
      incentivePercent: Number(incentivePercent) || 0,
      joinDate: staffMember ? staffMember.joinDate : todayISO(),
    };
    if (isNew) saveStaff([...staff, record]); else saveStaff(staff.map(s => s.id === record.id ? record : s));
    notify(isNew ? 'Staff added' : 'Staff updated');
    onClose();
  };
  const remove = () => {
    if (!window.confirm(`Remove ${staffMember.name}?`)) return;
    saveStaff(staff.filter(s => s.id !== staffMember.id));
    notify('Staff removed');
    onClose();
  };
  return (
    <Modal title={isNew ? 'New Staff' : 'Edit Staff'} onClose={onClose}>
      <Field label="Name"><input className={inputCls} value={name} onChange={e => setName(e.target.value)} /></Field>
      <Field label="Role"><input className={inputCls} value={role || ''} onChange={e => setRole(e.target.value)} placeholder="e.g. Senior Stylist" /></Field>
      <Field label="Phone"><input className={inputCls} value={phone || ''} onChange={e => setPhone(e.target.value)} /></Field>
      <Field label="Monthly Target (₹)"><input type="number" min="0" className={inputCls} value={monthlyTarget} onChange={e => setMonthlyTarget(e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-x-4">
        <Field label="Weekday Daily Target, Mon–Fri (₹)"><input type="number" min="0" className={inputCls} value={weekdayTarget} onChange={e => setWeekdayTarget(e.target.value)} /></Field>
        <Field label="Weekend Daily Target, Sat–Sun (₹)"><input type="number" min="0" className={inputCls} value={weekendTarget} onChange={e => setWeekendTarget(e.target.value)} /></Field>
      </div>
      <Field label="Incentive % (of daily net sales, if target met)"><input type="number" min="0" max="100" className={inputCls} value={incentivePercent} onChange={e => setIncentivePercent(e.target.value)} /></Field>
      <div className="sm-note">OT &amp; Incentives picks the weekday or weekend target automatically from the date.</div>
      <div className="flex justify-between mt-5 pt-4 border-t border-stone-200">
        <div>{!isNew && <button onClick={remove} className="text-red-600 text-sm">Remove</button>}</div>
        <div className="flex gap-2">
          <button onClick={onClose} className="sm-btn">Cancel</button>
          <button onClick={submit} className="sm-btn pri">Save</button>
        </div>
      </div>
    </Modal>
  );
}

/* ---------------- services ---------------- */
function ServicesView({ ctx }) {
  const { services, bills } = ctx;
  const [modal, setModal] = useState(null);
  const stats = computeServiceStats(bills, services);
  const maxRevenue = Math.max(1, ...stats.map(s => s.revenue));
  return (
    <div>
      <SectionHeader title="Services" action={
        <button onClick={() => setModal('new')} className="bg-amber-700 hover:bg-amber-800 text-white text-sm px-3 py-2 rounded-md">+ New Service</button>
      } />
      {services.length === 0 ? <EmptyState title="No services yet" sub="Add services to your catalog to start billing." /> : (
        <div className="bg-white rounded-lg border border-stone-200 divide-y divide-dotted divide-stone-200">
          {stats.map(s => (
            <div key={s.service.id} className="px-4 py-3 hover:bg-stone-50 cursor-pointer" onClick={() => setModal(s.service)}>
              <div className="flex items-center justify-between mb-1">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-stone-800 text-sm">{s.service.name}</span>
                  <Badge tone={s.service.category === 'Premium' ? 'premium' : s.service.category === 'Combo' ? 'gold' : 'default'}>{s.service.category}</Badge>
                </div>
                <div className="text-sm text-stone-600">{fmtINR(s.revenue)} · {s.count}x</div>
              </div>
              <div className="w-full bg-stone-100 rounded-full h-1.5">
                <div className="bg-amber-600 h-1.5 rounded-full" style={{ width: `${(s.revenue / maxRevenue) * 100}%` }}></div>
              </div>
              <div className="text-xs text-stone-400 mt-1">
                Price {fmtINR(s.service.price)} · Standard {s.service.standardMins || 0} min · Avg actual {s.avgMins.toFixed(0)} min
                {s.service.category === 'Combo' && Number(s.service.comboIncentive) > 0 && ` · combo incentive ${fmtINR(s.service.comboIncentive)}`}
                {(s.service.usualProducts || []).length > 0 && ` · uses ${(s.service.usualProducts || []).length} product${(s.service.usualProducts || []).length === 1 ? '' : 's'}`}
              </div>
            </div>
          ))}
        </div>
      )}
      {modal && <ServiceForm ctx={ctx} service={modal === 'new' ? null : modal} onClose={() => setModal(null)} />}
    </div>
  );
}
function ServiceForm({ ctx, service, onClose }) {
  const { services, saveServices, notify, backbarProducts } = ctx;
  const isNew = !service;
  const products = (backbarProducts || []).filter(p => p.active !== false);
  const byId = {}; (backbarProducts || []).forEach(p => { byId[p.id] = p; });
  const [name, setName] = useState(service ? service.name : '');
  const [category, setCategory] = useState(service ? service.category : 'Regular');
  const [price, setPrice] = useState(service ? service.price : '');
  const [standardMins, setStandardMins] = useState(service ? service.standardMins : '');
  const [comboIncentive, setComboIncentive] = useState(service ? (service.comboIncentive || '') : '');
  const [usual, setUsual] = useState(service ? (service.usualProducts || []).map(u => ({ ...u })) : []);
  const updUsual = (i, patch) => setUsual(usual.map((u, j) => j === i ? { ...u, ...patch } : u));
  const submit = () => {
    if (!name.trim() || !price) { notify('Enter a name and price'); return; }
    const record = {
      ...(service || {}),
      id: service ? service.id : uid(), name: name.trim(), category, price: Number(price), standardMins: Number(standardMins) || 0,
      comboIncentive: category === 'Combo' ? (Number(comboIncentive) || 0) : 0,
      usualProducts: usual.filter(u => u.productId && Number(u.qty) > 0).map(u => ({ productId: u.productId, qty: Number(u.qty) })),
    };
    if (isNew) saveServices([...services, record]); else saveServices(services.map(s => s.id === record.id ? record : s));
    notify(isNew ? 'Service added' : 'Service updated');
    onClose();
  };
  const remove = () => {
    if (!window.confirm(`Delete ${service.name}?`)) return;
    saveServices(services.filter(s => s.id !== service.id));
    notify('Service deleted');
    onClose();
  };
  return (
    <Modal title={isNew ? 'New Service' : 'Edit Service'} onClose={onClose}>
      <Field label="Name"><input className={inputCls} value={name} onChange={e => setName(e.target.value)} /></Field>
      <Field label="Price (₹)"><input type="number" className={inputCls} value={price} onChange={e => setPrice(e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-x-4">
        <Field label="Category">
          <select className={inputCls} value={category} onChange={e => setCategory(e.target.value)}>
            <option value="Regular">Regular</option>
            <option value="Premium">Premium</option>
            <option value="Combo">Combo</option>
          </select>
        </Field>
        <Field label="Standard Duration (min)"><input type="number" className={inputCls} value={standardMins} onChange={e => setStandardMins(e.target.value)} /></Field>
      </div>
      {category === 'Combo' && (
        <>
          <Field label="Combo Incentive per combo (₹)"><input type="number" min="0" className={inputCls} value={comboIncentive} onChange={e => setComboIncentive(e.target.value)} /></Field>
          <div className="sm-note mb-3">Paid to the staff who did the combo, only on days they miss their daily target. On days they meet it, they get the normal % incentive instead, which already includes this combo's value.</div>
        </>
      )}
      <div className="text-xs font-medium text-stone-500 mb-1">Products usually used</div>
      {products.length === 0 ? <div className="text-xs text-stone-400 mb-3">Add back-bar products under Stock &amp; Orders to set what this service uses.</div> : (
        <div className="sm-usage mb-3">
          {usual.length === 0 && <div className="text-xs text-stone-400">None set. These pre-fill the bill, so staff only adjust the amount.</div>}
          {usual.map((u, i) => (
            <div key={i} className="sm-usage-row">
              <select aria-label="Usual product" className="sm-input" style={{ flex: '1 1 180px', width: 'auto' }} value={u.productId} onChange={e => updUsual(i, { productId: e.target.value, qty: byId[e.target.value] && byId[e.target.value].unit === 'kits' ? 1 : u.qty })}>
                <option value="">Select product…</option>
                {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <input aria-label="Usual quantity" type="number" min="0" step="any" className="sm-input" style={{ width: 80 }} value={u.qty} onChange={e => updUsual(i, { qty: e.target.value })} />
              <span className="text-xs text-stone-500" style={{ width: 30 }}>{byId[u.productId] ? unitShort(byId[u.productId].unit) : ''}</span>
              <button type="button" className="text-xs text-stone-400 hover:text-red-600" onClick={() => setUsual(usual.filter((_, j) => j !== i))}>Remove</button>
            </div>
          ))}
          <button type="button" className="text-xs text-amber-700 mt-1" onClick={() => setUsual([...usual, { productId: '', qty: 0 }])}>+ Add product</button>
        </div>
      )}
      <div className="flex justify-between mt-5 pt-4 border-t border-stone-200">
        <div>{!isNew && <button onClick={remove} className="text-red-600 text-sm">Delete</button>}</div>
        <div className="flex gap-2">
          <button onClick={onClose} className="sm-btn">Cancel</button>
          <button onClick={submit} className="sm-btn pri">Save</button>
        </div>
      </div>
    </Modal>
  );
}

/* ---------------- memberships ---------------- */
function MembershipsView({ ctx }) {
  const { membershipPlans, customers } = ctx;
  const [modal, setModal] = useState(null);
  const members = customers.filter(c => c.membershipPlanId);
  const planName = (id) => { const p = membershipPlans.find(p => p.id === id); return p ? p.name : '—'; };
  return (
    <div>
      <SectionHeader title="Membership Plans" action={
        <button onClick={() => setModal('new')} className="bg-amber-700 hover:bg-amber-800 text-white text-sm px-3 py-2 rounded-md">+ New Plan</button>
      } />
      {membershipPlans.length === 0 ? <EmptyState title="No membership plans yet" sub="Create a plan to start enrolling members." /> : (
        <div className="bg-white rounded-lg border border-stone-200 overflow-hidden mb-8 overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-stone-400 uppercase tracking-wide border-b border-stone-200">
              <th className="px-4 py-2 font-medium">Plan</th><th className="px-4 py-2 font-medium">Duration</th><th className="px-4 py-2 font-medium">Price</th><th className="px-4 py-2 font-medium">Discount</th><th></th>
            </tr></thead>
            <tbody className="divide-y divide-dotted divide-stone-200">
              {membershipPlans.map(p => (
                <tr key={p.id} className="hover:bg-stone-50 cursor-pointer" onClick={() => setModal(p)}>
                  <td className="px-4 py-2 font-medium text-stone-800">{p.name}</td>
                  <td className="px-4 py-2 text-stone-600">{p.durationDays} days</td>
                  <td className="px-4 py-2 text-stone-600">{fmtINR(p.price)}</td>
                  <td className="px-4 py-2 text-stone-600">{p.discountPercent}%</td>
                  <td className="px-4 py-2 text-right text-stone-300">›</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <h2 className="text-xl text-stone-800 mb-4" style={displayFont}>Members</h2>
      {members.length === 0 ? <EmptyState title="No members yet" sub="Assign a plan to a customer from their profile." /> : (
        <div className="bg-white rounded-lg border border-stone-200 overflow-hidden overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-stone-400 uppercase tracking-wide border-b border-stone-200">
              <th className="px-4 py-2 font-medium">Customer</th><th className="px-4 py-2 font-medium">Plan</th><th className="px-4 py-2 font-medium">Ends</th><th className="px-4 py-2 font-medium">Status</th>
            </tr></thead>
            <tbody className="divide-y divide-dotted divide-stone-200">
              {members.map(c => (
                <tr key={c.id}>
                  <td className="px-4 py-2 text-stone-800">{c.name}</td>
                  <td className="px-4 py-2 text-stone-600">{planName(c.membershipPlanId)}</td>
                  <td className="px-4 py-2 text-stone-600">{fmtDate(c.membershipEnd)}</td>
                  <td className="px-4 py-2"><Badge tone={membershipStatus(c) === 'Active' ? 'active' : 'danger'}>{membershipStatus(c)}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {modal && <PlanForm ctx={ctx} plan={modal === 'new' ? null : modal} onClose={() => setModal(null)} />}
    </div>
  );
}
function PlanForm({ ctx, plan, onClose }) {
  const { membershipPlans, saveMembershipPlans, notify } = ctx;
  const isNew = !plan;
  const [name, setName] = useState(plan ? plan.name : '');
  const [durationDays, setDurationDays] = useState(plan ? plan.durationDays : 365);
  const [price, setPrice] = useState(plan ? plan.price : '');
  const [discountPercent, setDiscountPercent] = useState(plan ? plan.discountPercent : 10);
  const submit = () => {
    if (!name.trim()) { notify('Enter a plan name'); return; }
    const record = { id: plan ? plan.id : uid(), name: name.trim(), durationDays: Number(durationDays), price: Number(price) || 0, discountPercent: Number(discountPercent) || 0 };
    if (isNew) saveMembershipPlans([...membershipPlans, record]); else saveMembershipPlans(membershipPlans.map(p => p.id === record.id ? record : p));
    notify(isNew ? 'Plan added' : 'Plan updated');
    onClose();
  };
  const remove = () => {
    if (!window.confirm(`Delete ${plan.name}?`)) return;
    saveMembershipPlans(membershipPlans.filter(p => p.id !== plan.id));
    notify('Plan deleted');
    onClose();
  };
  return (
    <Modal title={isNew ? 'New Plan' : 'Edit Plan'} onClose={onClose}>
      <Field label="Plan Name"><input className={inputCls} value={name} onChange={e => setName(e.target.value)} /></Field>
      <div className="grid grid-cols-3 gap-x-4">
        <Field label="Duration (days)"><input type="number" className={inputCls} value={durationDays} onChange={e => setDurationDays(e.target.value)} /></Field>
        <Field label="Price (₹)"><input type="number" className={inputCls} value={price} onChange={e => setPrice(e.target.value)} /></Field>
        <Field label="Discount %"><input type="number" className={inputCls} value={discountPercent} onChange={e => setDiscountPercent(e.target.value)} /></Field>
      </div>
      <div className="flex justify-between mt-5 pt-4 border-t border-stone-200">
        <div>{!isNew && <button onClick={remove} className="text-red-600 text-sm">Delete</button>}</div>
        <div className="flex gap-2">
          <button onClick={onClose} className="px-4 py-2 text-sm rounded-md border border-stone-300 text-stone-600">Cancel</button>
          <button onClick={submit} className="px-4 py-2 text-sm rounded-md bg-amber-700 text-white">Save</button>
        </div>
      </div>
    </Modal>
  );
}

/* ---------------- enquiries ---------------- */
const ENQUIRY_STATUSES = ['Pending', 'Converted', 'Closed'];
const ENQUIRY_SOURCES = ['In-Salon', 'JustDial', 'Phone', 'Whatsapp', 'Instagram'];
function statusTone(status) {
  if (status === 'Converted') return 'active';
  if (status === 'Closed') return 'danger';
  return 'warn';
}
function EnquiriesView({ ctx }) {
  const { enquiries, services } = ctx;
  const [modal, setModal] = useState(null);
  const [statusFilter, setStatusFilter] = useState('');
  const servicesById = ctx.servicesById;
  const filtered = statusFilter ? enquiries.filter(e => e.status === statusFilter) : enquiries;
  const sorted = [...filtered].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return (
    <div>
      <SectionHeader title="Enquiries" action={
        <button onClick={() => setModal('new')} className="bg-amber-700 hover:bg-amber-800 text-white text-sm px-3 py-2 rounded-md">+ New Enquiry</button>
      } />
      <div className="mb-4 flex gap-2 flex-wrap">
        <button onClick={() => setStatusFilter('')} className={`text-xs px-3 py-1.5 rounded-full ${statusFilter === '' ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600'}`}>All</button>
        {ENQUIRY_STATUSES.map(s => (
          <button key={s} onClick={() => setStatusFilter(s)} className={`text-xs px-3 py-1.5 rounded-full ${statusFilter === s ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600'}`}>{s}</button>
        ))}
      </div>
      {enquiries.length === 0 ? <EmptyState title="No enquiries logged yet" sub="Track walk-in and phone enquiries here, even before they become a paid visit." /> : (
        <div className="bg-white rounded-lg border border-stone-200 overflow-hidden overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-stone-400 uppercase tracking-wide border-b border-stone-200">
                <th className="px-4 py-2 font-medium">Date</th>
                <th className="px-4 py-2 font-medium">Client</th>
                <th className="px-4 py-2 font-medium">Contact</th>
                <th className="px-4 py-2 font-medium">Location</th>
                <th className="px-4 py-2 font-medium">Service</th>
                <th className="px-4 py-2 font-medium">Follow-up</th>
                <th className="px-4 py-2 font-medium">Source</th>
                <th className="px-4 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dotted divide-stone-200">
              {sorted.map(e => (
                <tr key={e.id} className="hover:bg-stone-50 cursor-pointer" onClick={() => setModal(e)}>
                  <td className="px-4 py-2 text-stone-600 whitespace-nowrap">{fmtDate(e.date)}</td>
                  <td className="px-4 py-2 text-stone-800 font-medium whitespace-nowrap">{e.customerName}</td>
                  <td className="px-4 py-2 text-stone-500 whitespace-nowrap">{e.phone || '—'}</td>
                  <td className="px-4 py-2 text-stone-600 whitespace-nowrap">{e.location || '—'}</td>
                  <td className="px-4 py-2 text-stone-600 whitespace-nowrap">{(servicesById[e.serviceId] && servicesById[e.serviceId].name) || e.serviceInterested || '—'}</td>
                  <td className="px-4 py-2 text-stone-500 whitespace-nowrap">{e.followUpDate ? fmtDate(e.followUpDate) + (e.followUpTime ? ' ' + e.followUpTime : '') : '—'}</td>
                  <td className="px-4 py-2 text-stone-500 whitespace-nowrap">{e.source || '—'}</td>
                  <td className="px-4 py-2"><Badge tone={statusTone(e.status)}>{e.status}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {modal && <EnquiryForm ctx={ctx} enquiry={modal === 'new' ? null : modal} onClose={() => setModal(null)} />}
    </div>
  );
}
function EnquiryForm({ ctx, enquiry, onClose }) {
  const { enquiries, saveEnquiries, services, notify } = ctx;
  const isNew = !enquiry;
  const [customerName, setCustomerName] = useState(enquiry ? enquiry.customerName : '');
  const [phone, setPhone] = useState(enquiry ? enquiry.phone : '');
  const [location, setLocation] = useState(enquiry ? enquiry.location : '');
  const [date, setDate] = useState(enquiry ? enquiry.date : todayISO());
  const [serviceId, setServiceId] = useState(enquiry ? enquiry.serviceId : '');
  const [notes, setNotes] = useState(enquiry ? enquiry.notes : '');
  const [followUpDate, setFollowUpDate] = useState(enquiry ? enquiry.followUpDate : '');
  const [followUpTime, setFollowUpTime] = useState(enquiry ? (enquiry.followUpTime || '') : '');
  const [source, setSource] = useState(enquiry ? enquiry.source : ENQUIRY_SOURCES[0]);
  const [status, setStatus] = useState(enquiry ? enquiry.status : 'Pending');

  const submit = () => {
    if (!customerName.trim()) { notify('Enter a client name'); return; }
    const record = {
      id: enquiry ? enquiry.id : uid(), customerName: customerName.trim(), phone: (phone || '').trim(),
      location: location.trim(), date, serviceId, notes: notes.trim(), followUpDate, followUpTime, source, status,
    };
    if (isNew) saveEnquiries([...enquiries, record]); else saveEnquiries(enquiries.map(e => e.id === record.id ? record : e));
    notify(isNew ? 'Enquiry logged' : 'Enquiry updated');
    onClose();
  };
  const remove = () => {
    if (!window.confirm('Delete this enquiry?')) return;
    saveEnquiries(enquiries.filter(e => e.id !== enquiry.id));
    notify('Enquiry deleted');
    onClose();
  };

  return (
    <Modal title={isNew ? 'New Enquiry' : 'Edit Enquiry'} onClose={onClose} wide>
      <div className="grid grid-cols-2 gap-x-4">
        <Field label="Client Name"><input className={inputCls} value={customerName} onChange={e => setCustomerName(e.target.value)} /></Field>
        <Field label="Contact Number"><input className={inputCls} value={phone} onChange={e => setPhone(e.target.value)} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-x-4">
        <Field label="Location"><input className={inputCls} value={location} onChange={e => setLocation(e.target.value)} placeholder="e.g. Anna Nagar" /></Field>
        <Field label="Enquiry Date"><input type="date" className={inputCls} value={date} onChange={e => setDate(e.target.value)} /></Field>
      </div>
      <Field label="Enquiry For Which Service">
        <select className={inputCls} value={serviceId} onChange={e => setServiceId(e.target.value)}>
          <option value="">Select service…</option>
          {services.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </Field>
      <Field label="Notes"><textarea className={inputCls} rows={3} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Add updates as the enquiry progresses" /></Field>
      <div className="grid grid-cols-4 gap-x-4">
        <Field label="Follow-up Date"><input type="date" className={inputCls} value={followUpDate || ''} onChange={e => setFollowUpDate(e.target.value)} /></Field>
        <Field label="Follow-up Time"><input type="time" className={inputCls} value={followUpTime || ''} onChange={e => setFollowUpTime(e.target.value)} /></Field>
        <Field label="Source of Enquiry">
          <select className={inputCls} value={source} onChange={e => setSource(e.target.value)}>
            {ENQUIRY_SOURCES.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </Field>
        <Field label="Lead Status">
          <select className={inputCls} value={status} onChange={e => setStatus(e.target.value)}>
            {ENQUIRY_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </Field>
      </div>
      <div className="text-xs text-stone-400 -mt-3 mb-3">Set both date and time to get a "Follow-Ups Due" reminder on the Dashboard within 2 hours of this time.</div>
      <div className="flex justify-between mt-5 pt-4 border-t border-stone-200">
        <div>{!isNew && <button onClick={remove} className="text-red-600 text-sm">Delete</button>}</div>
        <div className="flex gap-2">
          <button onClick={onClose} className="px-4 py-2 text-sm rounded-md border border-stone-300 text-stone-600">Cancel</button>
          <button onClick={submit} className="px-4 py-2 text-sm rounded-md bg-amber-700 text-white">Save</button>
        </div>
      </div>
    </Modal>
  );
}

/* ---------------- appointments ---------------- */
const APPOINTMENT_SOURCES = ['In-Salon', 'JustDial', 'Phone', 'Whatsapp', 'Instagram'];
const APPOINTMENT_STATUSES = ['Upcoming', 'Completed', 'Cancelled', 'No-show'];
function appointmentStatusTone(status) {
  if (status === 'Completed') return 'active';
  if (status === 'Cancelled' || status === 'No-show') return 'danger';
  return 'premium';
}
function AppointmentsView({ ctx }) {
  const { appointments } = ctx;
  const [modal, setModal] = useState(null);
  const [showPast, setShowPast] = useState(false);
  const now = new Date();
  const upcoming = appointments.filter(a => new Date(a.dateTime) >= now && a.status === 'Upcoming');
  const others = appointments.filter(a => !(new Date(a.dateTime) >= now && a.status === 'Upcoming'));
  const list = (showPast ? [...upcoming, ...others] : upcoming).sort((a, b) => new Date(a.dateTime) - new Date(b.dateTime));
  return (
    <div>
      <SectionHeader title="Appointments" action={
        <button onClick={() => setModal('new')} className="bg-amber-700 hover:bg-amber-800 text-white text-sm px-3 py-2 rounded-md">+ New Appointment</button>
      } />
      <div className="mb-4">
        <button onClick={() => setShowPast(v => !v)} className="text-xs px-3 py-1.5 rounded-full bg-stone-100 text-stone-600">{showPast ? 'Showing all' : 'Showing upcoming only'} — click to toggle</button>
      </div>
      {appointments.length === 0 ? <EmptyState title="No appointments yet" sub="Book a customer in for a future visit here." /> : (
        <div className="bg-white rounded-lg border border-stone-200 overflow-hidden overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-stone-400 uppercase tracking-wide border-b border-stone-200">
                <th className="px-4 py-2 font-medium">Date &amp; Time</th>
                <th className="px-4 py-2 font-medium">Name</th>
                <th className="px-4 py-2 font-medium">Contact</th>
                <th className="px-4 py-2 font-medium">WhatsApp</th>
                <th className="px-4 py-2 font-medium">Gender</th>
                <th className="px-4 py-2 font-medium">Source</th>
                <th className="px-4 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dotted divide-stone-200">
              {list.map(a => (
                <tr key={a.id} className="hover:bg-stone-50 cursor-pointer" onClick={() => setModal(a)}>
                  <td className="px-4 py-2 text-stone-600 whitespace-nowrap">{fmtDateTime(a.dateTime)}</td>
                  <td className="px-4 py-2 text-stone-800 font-medium whitespace-nowrap">{a.name}</td>
                  <td className="px-4 py-2 text-stone-500 whitespace-nowrap">{a.phone || '—'}</td>
                  <td className="px-4 py-2 text-stone-500 whitespace-nowrap">{a.whatsapp || '—'}</td>
                  <td className="px-4 py-2 text-stone-600">{a.gender || '—'}</td>
                  <td className="px-4 py-2 text-stone-500 whitespace-nowrap">{a.source || '—'}</td>
                  <td className="px-4 py-2"><Badge tone={appointmentStatusTone(a.status)}>{a.status}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {modal && <AppointmentForm ctx={ctx} appointment={modal === 'new' ? null : modal} onClose={() => setModal(null)} />}
    </div>
  );
}
function AppointmentForm({ ctx, appointment, onClose }) {
  const { appointments, saveAppointments, notify } = ctx;
  const isNew = !appointment;
  const [name, setName] = useState(appointment ? appointment.name : '');
  const [phone, setPhone] = useState(appointment ? appointment.phone : '');
  const [whatsapp, setWhatsapp] = useState(appointment ? appointment.whatsapp : '');
  const [dateTime, setDateTime] = useState(appointment ? appointment.dateTime : '');
  const [gender, setGender] = useState(appointment ? appointment.gender : '');
  const [source, setSource] = useState(appointment ? appointment.source : APPOINTMENT_SOURCES[0]);
  const [status, setStatus] = useState(appointment ? appointment.status : 'Upcoming');

  const submit = () => {
    if (!name.trim()) { notify('Enter a name'); return; }
    if (!dateTime) { notify('Pick an appointment date and time'); return; }
    const record = { id: appointment ? appointment.id : uid(), name: name.trim(), phone: (phone || '').trim(), whatsapp: (whatsapp || '').trim(), dateTime, gender, source, status };
    if (isNew) saveAppointments([...appointments, record]); else saveAppointments(appointments.map(a => a.id === record.id ? record : a));
    notify(isNew ? 'Appointment booked' : 'Appointment updated');
    onClose();
  };
  const remove = () => {
    if (!window.confirm('Delete this appointment?')) return;
    saveAppointments(appointments.filter(a => a.id !== appointment.id));
    notify('Appointment deleted');
    onClose();
  };
  const sameAsPhone = () => setWhatsapp(phone);

  return (
    <Modal title={isNew ? 'New Appointment' : 'Edit Appointment'} onClose={onClose}>
      <Field label="Name"><input className={inputCls} value={name} onChange={e => setName(e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-x-4">
        <Field label="Contact Number"><input className={inputCls} value={phone} onChange={e => setPhone(e.target.value)} /></Field>
        <Field label="WhatsApp Number">
          <div className="flex gap-2">
            <input className={inputCls} value={whatsapp} onChange={e => setWhatsapp(e.target.value)} />
            <button type="button" onClick={sameAsPhone} className="text-xs px-2 rounded-md border border-stone-300 text-stone-600 whitespace-nowrap">Same</button>
          </div>
        </Field>
      </div>
      <Field label="Appointment Date &amp; Time"><input type="datetime-local" className={inputCls} value={dateTime} onChange={e => setDateTime(e.target.value)} /></Field>
      <div className="grid grid-cols-3 gap-x-4">
        <Field label="Gender">
          <select className={inputCls} value={gender} onChange={e => setGender(e.target.value)}>
            <option value="">—</option>
            <option value="Female">Female</option>
            <option value="Male">Male</option>
            <option value="Other">Other</option>
          </select>
        </Field>
        <Field label="Source">
          <select className={inputCls} value={source} onChange={e => setSource(e.target.value)}>
            {APPOINTMENT_SOURCES.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </Field>
        <Field label="Status">
          <select className={inputCls} value={status} onChange={e => setStatus(e.target.value)}>
            {APPOINTMENT_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </Field>
      </div>
      <div className="flex justify-between mt-5 pt-4 border-t border-stone-200">
        <div>{!isNew && <button onClick={remove} className="text-red-600 text-sm">Delete</button>}</div>
        <div className="flex gap-2">
          <button onClick={onClose} className="px-4 py-2 text-sm rounded-md border border-stone-300 text-stone-600">Cancel</button>
          <button onClick={submit} className="px-4 py-2 text-sm rounded-md bg-amber-700 text-white">Save</button>
        </div>
      </div>
    </Modal>
  );
}

/* ---------------- attendance ---------------- */
const ATTENDANCE_STATUSES = ['Present', 'Absent', 'Half Day', 'On Leave', 'Week Off'];

function getAttendanceMapForDate(attendance, date, staffList) {
  const map = {};
  staffList.forEach(s => { map[s.id] = 'Present'; });
  attendance.filter(a => a.date === date).forEach(a => { map[a.staffId] = a.status; });
  return map;
}

function AttendanceView({ ctx }) {
  const { staff, attendance, saveAttendance, notify } = ctx;
  const [date, setDate] = useState(todayISO());
  const [draft, setDraft] = useState(() => getAttendanceMapForDate(attendance, todayISO(), staff));
  const [fromDate, setFromDate] = useState(() => { const d = new Date(); d.setDate(d.getDate() - 6); return localDateStr(d); });
  const [toDate, setToDate] = useState(todayISO());

  if (staff.length === 0) {
    return (
      <div>
        <SectionHeader title="Attendance" />
        <EmptyState title="Add staff first" sub="Attendance is marked per staff member — add your team under Staff, then come back here." />
      </div>
    );
  }

  const savedForDate = getAttendanceMapForDate(attendance, date, staff);
  const hasUnsavedChanges = JSON.stringify(draft) !== JSON.stringify(savedForDate);

  const loadDate = (newDate) => {
    setDate(newDate);
    setDraft(getAttendanceMapForDate(attendance, newDate, staff));
  };
  const handleDateChange = (newDate) => {
    if (hasUnsavedChanges && !window.confirm(`You have unsaved changes for ${fmtDate(date)}. Switch dates and lose them?`)) return;
    loadDate(newDate);
  };

  const setStatus = (staffId, status) => setDraft(prev => ({ ...prev, [staffId]: status }));
  const markAllPresent = () => { const all = {}; staff.forEach(s => { all[s.id] = 'Present'; }); setDraft(all); };

  const saveAttendanceForDate = () => {
    const others = attendance.filter(a => a.date !== date);
    const existingForDate = attendance.filter(a => a.date === date);
    const newRecords = staff.map(s => {
      const existing = existingForDate.find(a => a.staffId === s.id);
      return { id: existing ? existing.id : uid(), staffId: s.id, date, status: draft[s.id] || 'Present' };
    });
    saveAttendance([...others, ...newRecords]);
    notify(`Attendance saved for ${fmtDate(date)}`);
  };

  const counts = ATTENDANCE_STATUSES.reduce((acc, st) => {
    acc[st] = Object.values(draft).filter(v => v === st).length;
    return acc;
  }, {});

  const pillClass = (st, isActive) => {
    if (!isActive) return 'bg-white text-stone-500 border-stone-300 hover:bg-stone-50';
    if (st === 'Present') return 'bg-emerald-600 text-white border-emerald-600';
    if (st === 'Absent') return 'bg-red-600 text-white border-red-600';
    if (st === 'On Leave') return 'bg-amber-600 text-white border-amber-600';
    if (st === 'Week Off') return 'bg-rose-600 text-white border-rose-600';
    return 'bg-stone-700 text-white border-stone-700';
  };

  const exportAttendanceCSV = () => {
    const from = new Date(fromDate); const to = new Date(toDate); to.setHours(23, 59, 59, 999);
    const staffById2 = {}; staff.forEach(s => { staffById2[s.id] = s; });
    const rows = attendance
      .filter(a => { const d = new Date(a.date); return d >= from && d <= to; })
      .map(a => ({ Staff: staffById2[a.staffId] ? staffById2[a.staffId].name : 'Unknown', Role: staffById2[a.staffId] ? staffById2[a.staffId].role : '', Date: fmtDate(a.date), Status: a.status }))
      .sort((a, b) => a.Date.localeCompare(b.Date));
    if (!rows.length) { notify('No attendance marked in that date range yet'); return; }
    downloadText(`attendance-${fromDate}-to-${toDate}.csv`, toCSV(rows), 'text/csv');
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <h2 className="text-xl text-stone-800" style={displayFont}>Attendance</h2>
        <div className="flex items-center gap-2">
          <input type="date" value={date} onChange={e => handleDateChange(e.target.value)} className={inputCls} style={{ width: '160px' }} />
          <button onClick={markAllPresent} className="text-xs px-3 py-1.5 rounded-md border border-stone-300 text-stone-600 hover:bg-stone-50">Mark All Present</button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
        <StatCard label="Present" value={counts['Present'] || 0} tone="accent" />
        <StatCard label="Absent" value={counts['Absent'] || 0} />
        <StatCard label="Half Day" value={counts['Half Day'] || 0} />
        <StatCard label="On Leave" value={counts['On Leave'] || 0} />
        <StatCard label="Week Off" value={counts['Week Off'] || 0} />
      </div>

      <div className="bg-white rounded-lg border border-stone-200 overflow-hidden mb-6">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-stone-400 uppercase tracking-wide border-b border-stone-200">
              <th className="px-4 py-2 font-medium">Staff</th>
              <th className="px-4 py-2 font-medium">Role</th>
              <th className="px-4 py-2 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-dotted divide-stone-200">
            {staff.map(s => (
              <tr key={s.id}>
                <td className="px-4 py-3 font-medium text-stone-800 whitespace-nowrap">{s.name}</td>
                <td className="px-4 py-3 text-stone-500 whitespace-nowrap">{s.role}</td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1.5">
                    {ATTENDANCE_STATUSES.map(st => (
                      <button key={st} onClick={() => setStatus(s.id, st)}
                        className={`text-xs px-2.5 py-1 rounded-full border transition ${pillClass(st, draft[s.id] === st)}`}>
                        {st}
                      </button>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between mb-6">
        <div className={`text-xs ${hasUnsavedChanges ? 'text-amber-700 font-medium' : 'text-stone-400'}`}>
          {hasUnsavedChanges ? `Unsaved changes for ${fmtDate(date)}` : `Saved for ${fmtDate(date)}`}
        </div>
        <button onClick={saveAttendanceForDate} className="text-sm px-4 py-2 rounded-md bg-amber-700 text-white">Save Attendance</button>
      </div>

      <div className="bg-white rounded-lg border border-stone-200 p-4">
        <div className="text-sm font-medium text-stone-700 mb-3">Export Attendance Report</div>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="From"><input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className={inputCls} /></Field>
          <Field label="To"><input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className={inputCls} /></Field>
          <button onClick={exportAttendanceCSV} className="text-sm px-3 py-2 rounded-md bg-amber-700 text-white h-10">Export CSV</button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- shift roster ---------------- */
function getMonday(d) {
  const dt = new Date(d);
  const day = dt.getDay();
  const diff = (day === 0 ? -6 : 1 - day);
  dt.setDate(dt.getDate() + diff);
  dt.setHours(0, 0, 0, 0);
  return dt;
}
const ROSTER_DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
function getWeekDatesFromOffset(weekOffset) {
  const monday = getMonday(new Date());
  monday.setDate(monday.getDate() + weekOffset * 7);
  return ROSTER_DAY_LABELS.map((label, i) => {
    const dt = new Date(monday);
    dt.setDate(monday.getDate() + i);
    return { day: label, date: dt, dateStr: localDateStr(dt) };
  });
}

const SHIFTS = [
  { code: '10-7', label: '10 AM – 7 PM' },
  { code: '11-8', label: '11 AM – 8 PM' },
  { code: '12-9', label: '12 PM – 9 PM' },
];
const SHIFT_CODES = SHIFTS.map(s => s.code);
function normalizeShiftStatus(status) {
  // Existing rosters saved before shift-tracking only ever stored 'Working' or
  // 'Week Off' -- treat a legacy 'Working' as the first shift so old data
  // still displays sensibly without needing a migration.
  if (status === 'Week Off') return 'Week Off';
  if (SHIFT_CODES.includes(status)) return status;
  return SHIFT_CODES[0];
}
function shiftLabel(status) {
  if (status === 'Week Off') return 'Week Off';
  const s = SHIFTS.find(s => s.code === normalizeShiftStatus(status));
  return s ? s.label : status;
}

function RosterView({ ctx }) {
  const { staff, roster, saveRoster, notify } = ctx;
  const [weekOffset, setWeekOffset] = useState(0);
  const [showShare, setShowShare] = useState(false);

  if (staff.length === 0) {
    return (
      <div>
        <SectionHeader title="Weekly Shift Roster" />
        <EmptyState title="Add staff first" sub="Assign shifts and week-offs per staff member — add your team under Staff, then come back here." />
      </div>
    );
  }

  const weekDates = getWeekDatesFromOffset(weekOffset);
  const getStatus = (staffId, dateStr) => {
    const rec = roster.find(r => r.staffId === staffId && r.date === dateStr);
    return normalizeShiftStatus(rec ? rec.status : SHIFT_CODES[0]);
  };
  const weekOffCount = (staffId) => weekDates.filter(wd => getStatus(staffId, wd.dateStr) === 'Week Off').length;

  const setShift = (staffId, dateStr, status) => {
    const existing = roster.find(r => r.staffId === staffId && r.date === dateStr);
    const newRoster = existing
      ? roster.map(r => r.id === existing.id ? { ...r, status } : r)
      : [...roster, { id: uid(), staffId, date: dateStr, status }];
    saveRoster(newRoster);
  };

  const autoAssign = () => {
    const weekDateStrs = weekDates.map(wd => wd.dateStr);
    const kept = roster.filter(r => !weekDateStrs.includes(r.date));
    const generated = [];
    staff.forEach((s, i) => {
      weekDates.forEach((wd, di) => {
        const status = (di === (i + 1) % 7) ? 'Week Off' : SHIFT_CODES[i % SHIFT_CODES.length];
        generated.push({ id: uid(), staffId: s.id, date: wd.dateStr, status });
      });
    });
    saveRoster([...kept, ...generated]);
    notify('Shifts auto-assigned — review and adjust as needed');
  };

  const exportRosterCSV = () => {
    const rows = staff.map(s => {
      const row = { Staff: s.name, Role: s.role };
      weekDates.forEach(wd => { row[`${wd.day} (${fmtDate(wd.dateStr)})`] = shiftLabel(getStatus(s.id, wd.dateStr)); });
      row['Week Offs'] = weekOffCount(s.id);
      return row;
    });
    downloadText(`shift-roster-week-of-${weekDates[0].dateStr}.csv`, toCSV(rows), 'text/csv');
  };

  const scheduleMessage = (s) => {
    const lines = weekDates.map(wd => `${wd.day} ${fmtDate(wd.dateStr)}: ${shiftLabel(getStatus(s.id, wd.dateStr))}`).join('\n');
    return `Hi ${s.name}, here's your schedule for the week of ${fmtDate(weekDates[0].dateStr)} – ${fmtDate(weekDates[6].dateStr)}:\n${lines}`;
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <h2 className="text-xl text-stone-800" style={displayFont}>Weekly Shift Roster</h2>
        <div className="flex items-center gap-2 text-sm">
          <button onClick={() => setWeekOffset(w => w - 1)} className="px-2 py-1 rounded border border-stone-300">←</button>
          <span className="text-stone-600">Week of {fmtDate(weekDates[0].dateStr)} – {fmtDate(weekDates[6].dateStr)}</span>
          <button onClick={() => setWeekOffset(w => w + 1)} className="px-2 py-1 rounded border border-stone-300">→</button>
        </div>
      </div>

      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <div className="flex items-center gap-3 text-xs text-stone-500 flex-wrap">
          {SHIFTS.map(s => <span key={s.code} className="flex items-center gap-1"><span className="w-3 h-3 rounded-full bg-white border border-stone-300 inline-block"></span> {s.code} ({s.label})</span>)}
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-full bg-rose-600 inline-block"></span> Week Off</span>
        </div>
        <div className="flex gap-2 flex-wrap">
          <button onClick={autoAssign} className="text-xs px-3 py-1.5 rounded-md border border-stone-300 text-stone-600 hover:bg-stone-50">Auto-Assign Shifts</button>
          <button onClick={exportRosterCSV} className="text-xs px-3 py-1.5 rounded-md border border-stone-300 text-stone-600 hover:bg-stone-50">Export CSV</button>
          <button onClick={() => setShowShare(true)} className="text-xs px-3 py-1.5 rounded-md bg-amber-700 text-white">Publish &amp; Share</button>
        </div>
      </div>

      <div className="bg-white rounded-lg border border-stone-200 overflow-hidden overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-stone-400 uppercase tracking-wide border-b border-stone-200">
              <th className="px-4 py-2 font-medium whitespace-nowrap">Staff</th>
              {weekDates.map(wd => (
                <th key={wd.dateStr} className="px-2 py-2 font-medium text-center whitespace-nowrap">
                  <div>{wd.day}</div>
                  <div className="text-stone-400 normal-case font-normal">{fmtDate(wd.dateStr)}</div>
                </th>
              ))}
              <th className="px-3 py-2 font-medium text-center whitespace-nowrap">Week Offs</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-dotted divide-stone-200">
            {staff.map(s => {
              const count = weekOffCount(s.id);
              return (
                <tr key={s.id}>
                  <td className="px-4 py-3 font-medium text-stone-800 whitespace-nowrap">{s.name}</td>
                  {weekDates.map(wd => {
                    const status = getStatus(s.id, wd.dateStr);
                    const isOff = status === 'Week Off';
                    return (
                      <td key={wd.dateStr} className="px-1.5 py-2 text-center">
                        <select
                          value={status}
                          onChange={e => setShift(s.id, wd.dateStr, e.target.value)}
                          title={shiftLabel(status)}
                          className={`w-full rounded-md py-1.5 text-xs font-medium text-center transition border cursor-pointer ${isOff ? 'bg-rose-600 text-white border-rose-600' : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'}`}>
                          {SHIFTS.map(sh => <option key={sh.code} value={sh.code}>{sh.code}</option>)}
                          <option value="Week Off">OFF</option>
                        </select>
                      </td>
                    );
                  })}
                  <td className="px-3 py-2 text-center">
                    {count === 1 ? <Badge tone="active">1 ✓</Badge> : count === 0 ? <Badge tone="danger">0 ⚠</Badge> : <Badge tone="warn">{count}</Badge>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="text-xs text-stone-400 mt-3">Pick a shift (10-7, 11-8, 12-9) or Week Off for each day. "Auto-Assign" staggers shifts and days off across staff.</div>


      {showShare && (
        <Modal title="Publish & Share via WhatsApp" onClose={() => setShowShare(false)}>
          <p className="text-sm text-stone-500 mb-4">
            Sends each employee their own schedule for the week of {fmtDate(weekDates[0].dateStr)} – {fmtDate(weekDates[6].dateStr)}.
            WhatsApp needs one message per person, so send each individually below.
          </p>
          <div className="divide-y divide-dotted divide-stone-200 border border-stone-200 rounded-md">
            {staff.map(s => (
              <div key={s.id} className="flex items-center justify-between px-3 py-2">
                <div>
                  <div className="text-sm font-medium text-stone-800">{s.name}</div>
                  <div className="text-xs text-stone-400">{s.phone || 'No phone on file'} · {weekOffCount(s.id)} day{weekOffCount(s.id) === 1 ? '' : 's'} off</div>
                </div>
                {s.phone ? (
                  <a href={waLink(s.phone, scheduleMessage(s))} target="_blank" rel="noreferrer" className="text-xs px-3 py-1.5 rounded-md bg-emerald-600 text-white">Send via WhatsApp</a>
                ) : <span className="text-xs text-stone-300">No phone</span>}
              </div>
            ))}
          </div>
          <div className="flex justify-end mt-4">
            <button onClick={() => setShowShare(false)} className="px-4 py-2 text-sm rounded-md border border-stone-300 text-stone-600">Done</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ---------------- makeup bookings ---------------- */
const MAKEUP_TYPES = ['Bride', 'Groom', 'Party'];
const MAKEUP_STAGES = ['Enquiry', 'Confirmed', 'Trial done', 'Event done', 'Balance collected', 'Closed'];
const MAKEUP_FEATURES = ['HD makeup', 'Hairstyle', 'Flowers', 'Jewellery', 'Saree draping', 'Trial session', 'Reception look'];
const MAKEUP_PAY_MODES = ['Cash', 'UPI', 'Card', 'Bank transfer'];
const MAKEUP_PAY_TYPES = ['Advance', 'Part payment', 'Balance', 'Full payment'];
function makeupBalance(price, advance) { return Math.max(0, (Number(price) || 0) - (Number(advance) || 0)); }
function makeupTypeTone(type) {
  if (type === 'Bride') return 'premium';
  if (type === 'Groom') return 'male';
  return 'gold';
}
// v17: bookings saved before the stage/payment-ledger redesign are read into the new shape
// without changing what was stored, until the booking is next saved.
function normalizeMakeup(m) {
  const legacy = !m.stage;
  let payments = Array.isArray(m.payments) ? m.payments : null;
  if (!payments) {
    payments = (Number(m.advanceReceived) || 0) > 0
      ? [{ id: 'legacy-' + m.id, date: '', type: 'Advance', amount: Number(m.advanceReceived) || 0, mode: '', collectedBy: '', notes: 'Recorded before the payment ledger was added' }]
      : [];
  }
  const paid = payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const features = Array.isArray(m.features) ? m.features : [
    ...(m.flower ? ['Flowers'] : []), ...(m.jewel ? ['Jewellery'] : []), ...((Number(m.sareeDrapingCount) || 0) > 0 ? ['Saree draping'] : []),
  ];
  let stage = m.stage;
  if (legacy) stage = paid <= 0 ? 'Enquiry' : (paid >= (Number(m.price) || 0) && (Number(m.price) || 0) > 0 ? 'Balance collected' : 'Confirmed');
  return {
    ...m, stage, payments, paid, features,
    eventDate: m.eventDate || '', eventTime: m.eventTime || '',
    trialDate: m.trialDate || m.trialCompletionDate || '',
    servicesIncluded: typeof m.servicesIncluded === 'string' ? m.servicesIncluded : (m.servicesList || ''),
    packageNotes: m.packageNotes || '', photosLink: m.photosLink || '', rating: Number(m.rating) || 0, review: m.review || '',
    legacyDateTime: m.eventDate ? '' : (m.dateTime || ''),
  };
}
function makeupBalanceDue(m) { return Math.max(0, (Number(m.price) || 0) - (m.paid != null ? m.paid : normalizeMakeup(m).paid)); }
function makeupEventLabel(m) {
  if (m.eventDate) return fmtDate(m.eventDate) + (m.eventTime ? ', ' + m.eventTime : '');
  return m.legacyDateTime || 'Date not set';
}
// What stops a booking moving to the next stage (empty string = allowed)
function makeupStageBlocker(m, nextStage) {
  const bal = makeupBalanceDue(m);
  if (nextStage === 'Confirmed' && m.paid <= 0) return 'Record the advance payment to confirm this booking.';
  if ((nextStage === 'Balance collected' || nextStage === 'Closed') && !(Number(m.price) > 0)) return 'Set the package price first.';
  if ((nextStage === 'Balance collected' || nextStage === 'Closed') && bal > 0) return `Collect the balance of ${fmtINR(bal)} first (use Record payment).`;
  if (nextStage === 'Closed' && !m.rating) return "Add the client's rating below to close.";
  return '';
}

function MakeupBookingsView({ ctx }) {
  const { makeupBookings, staffById, focusMakeupId, setFocusMakeupId } = ctx;
  const [typeFilter, setTypeFilter] = useState('');
  const [query, setQuery] = useState('');
  const [modal, setModal] = useState(null);
  const [showAllClosed, setShowAllClosed] = useState(false);
  const all = makeupBookings.map(normalizeMakeup);
  useEffect(() => {
    if (!focusMakeupId) return;
    const found = makeupBookings.find(m => m.id === focusMakeupId);
    if (found) setModal(found);
    setFocusMakeupId(null);
    // eslint-disable-next-line
  }, [focusMakeupId]);
  const q = query.trim().toLowerCase();
  const filtered = all.filter(m => (!typeFilter || m.type === typeFilter) && (!q || (m.clientName || '').toLowerCase().includes(q) || (m.bookingId || '').toLowerCase().includes(q) || normalizePhone(m.phone).includes(normalizePhone(query) || '~')));
  const open = all.filter(m => m.stage !== 'Closed');
  const collected = open.reduce((s, m) => s + m.paid, 0);
  const due = open.reduce((s, m) => s + makeupBalanceDue(m), 0);
  const rated = all.filter(m => m.rating > 0);
  const avgRating = rated.length ? rated.reduce((s, m) => s + m.rating, 0) / rated.length : 0;
  const sortKey = m => m.eventDate || '9999';

  return (
    <div>
      <SectionHeader title="Makeup Bookings" sub="Every booking moves left to right, from first enquiry to a closed booking with the client's review." action={
        <button onClick={() => setModal('new')} className="sm-btn pri">+ New Booking</button>
      } />
      <div className="sm-kpis" style={{ gridTemplateColumns: 'repeat(4,minmax(0,1fr))', marginBottom: 16 }}>
        <div className="sm-kpi"><div className="l">Open bookings</div><div className="v">{open.length}</div></div>
        <div className="sm-kpi"><div className="l">Collected on open bookings</div><div className="v">{fmtINR(collected)}</div></div>
        <div className="sm-kpi"><div className="l">Balance to collect</div><div className="v" style={{ color: 'var(--warn)' }}>{fmtINR(due)}</div></div>
        <div className="sm-kpi"><div className="l">Average review</div><div className="v">{rated.length ? avgRating.toFixed(1) : '—'} {rated.length > 0 && <span style={{ color: 'var(--gold-bright)' }}>★</span>}</div><div className="d">{rated.length} review{rated.length === 1 ? '' : 's'}</div></div>
      </div>
      <div className="sm-toolbar" style={{ marginBottom: 14 }}>
        <SearchBox value={query} onChange={setQuery} placeholder="Search client, phone or booking ID…" label="Search bookings" />
        <Seg options={[{ value: '', label: 'All' }, ...MAKEUP_TYPES.map(t => ({ value: t, label: t }))]} value={typeFilter} onChange={setTypeFilter} label="Type" />
      </div>
      {makeupBookings.length === 0 ? <EmptyState title="No makeup bookings yet" sub="Add a Bride, Groom or Party booking as soon as a client enquires." /> : (
        <div className="sm-pipe" data-testid="makeup-pipeline">
          {MAKEUP_STAGES.map(stage => {
            let items = filtered.filter(m => m.stage === stage).sort((a, b) => stage === 'Closed' ? sortKey(b).localeCompare(sortKey(a)) : sortKey(a).localeCompare(sortKey(b)));
            const total = items.length;
            if (stage === 'Closed' && !showAllClosed) items = items.slice(0, 8);
            return (
              <div key={stage} className="sm-col" data-testid={`stage-${stage}`}>
                <h3><span>{stage}</span><span className="sm-muted">{total}</span></h3>
                {items.length === 0 && <div className="sm-small sm-muted" style={{ padding: 4 }}>None</div>}
                {items.map(m => {
                  const bal = makeupBalanceDue(m);
                  return (
                    <button key={m.id} className="sm-mk" onClick={() => setModal(makeupBookings.find(x => x.id === m.id))}>
                      <span className="sm-small sm-muted num">{m.bookingId || 'New'}</span>
                      <b>{m.clientName}</b>
                      <Badge tone={makeupTypeTone(m.type)}>{m.type}</Badge> <span className="sm-muted">{makeupEventLabel(m)}{m.location ? ' · ' + m.location : ''}</span>
                      <div style={{ marginTop: 6 }} className="num">
                        {stage === 'Closed' ? <span style={{ color: 'var(--gold-bright)' }}>{'★'.repeat(m.rating)}<span style={{ color: 'var(--line-2)' }}>{'★'.repeat(5 - m.rating)}</span></span>
                          : bal > 0 ? <span style={{ color: 'var(--warn)' }}>Balance {fmtINR(bal)}</span> : <span style={{ color: 'var(--good)' }}>{Number(m.price) > 0 ? 'Fully paid' : 'Price not set'}</span>}
                      </div>
                      {staffById[m.makeupArtistId] && <div className="sm-small sm-muted">Artist: {staffById[m.makeupArtistId].name}</div>}
                    </button>
                  );
                })}
                {stage === 'Closed' && total > 8 && <button className="sm-btn ghost sm" onClick={() => setShowAllClosed(v => !v)}>{showAllClosed ? 'Show fewer' : `Show all ${total}`}</button>}
              </div>
            );
          })}
        </div>
      )}
      {modal && <MakeupBookingForm ctx={ctx} booking={modal === 'new' ? null : modal} onClose={() => setModal(null)} />}
    </div>
  );
}

function MakeupBookingForm({ ctx, booking, onClose }) {
  const { makeupBookings, saveMakeupBookings, staff, notify, username } = ctx;
  const isNew = !booking;
  const init = booking ? normalizeMakeup(booking) : null;
  const [type, setType] = useState(init ? init.type : 'Bride');
  const [stage, setStage] = useState(init ? init.stage : 'Enquiry');
  const [clientName, setClientName] = useState(init ? init.clientName : '');
  const [phone, setPhone] = useState(init ? (init.phone || '') : '');
  const [eventDate, setEventDate] = useState(init ? init.eventDate : '');
  const [eventTime, setEventTime] = useState(init ? init.eventTime : '');
  const [venue, setVenue] = useState(init ? (init.venue || '') : '');
  const [location, setLocation] = useState(init ? (init.location || '') : '');
  const [trialDate, setTrialDate] = useState(init ? init.trialDate : '');
  const [makeupArtistId, setMakeupArtistId] = useState(init ? (init.makeupArtistId || '') : '');
  const [features, setFeatures] = useState(init ? init.features : []);
  const [sareeDrapingCount, setSareeDrapingCount] = useState(init ? (init.sareeDrapingCount || 0) : 0);
  const [makeupSessionCount, setMakeupSessionCount] = useState(init ? (init.makeupSessionCount || 1) : 1);
  const [servicesIncluded, setServicesIncluded] = useState(init ? init.servicesIncluded : '');
  const [packageNotes, setPackageNotes] = useState(init ? init.packageNotes : '');
  const [price, setPrice] = useState(init ? (init.price || '') : '');
  const [payments, setPayments] = useState(init ? init.payments.map(p => ({ ...p })) : []);
  const [photosLink, setPhotosLink] = useState(init ? init.photosLink : '');
  const [rating, setRating] = useState(init ? init.rating : 0);
  const [review, setReview] = useState(init ? init.review : '');
  const [payForm, setPayForm] = useState(null);

  const collectors = [...staff.map(s => s.name), ...(username ? [`${username} (owner)`] : [])];
  const paid = payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const bal = Math.max(0, (Number(price) || 0) - paid);
  const live = { price, paid, rating, payments };
  const stageIdx = MAKEUP_STAGES.indexOf(stage);
  const nextStage = MAKEUP_STAGES[stageIdx + 1];
  const blocker = nextStage ? makeupStageBlocker(live, nextStage) : '';

  const buildRecord = (overrides = {}) => {
    const st = overrides.stage || stage;
    return {
      ...(booking || {}),
      id: booking ? booking.id : uid(), type, stage: st, clientName: clientName.trim(), phone: (phone || '').trim(),
      eventDate, eventTime, venue: venue.trim(), location: location.trim(), trialDate, makeupArtistId,
      dateTime: eventDate ? `${fmtDate(eventDate)}${eventTime ? ' ' + eventTime : ''}` : (booking ? booking.dateTime || '' : ''),
      features, sareeDrapingCount: Number(sareeDrapingCount) || 0, makeupSessionCount: Number(makeupSessionCount) || 0,
      servicesIncluded: servicesIncluded.trim(), packageNotes: packageNotes.trim(),
      price: Number(price) || 0, payments: overrides.payments || payments,
      advanceReceived: (overrides.payments || payments).reduce((s, p) => s + (Number(p.amount) || 0), 0),
      balanceAmount: Math.max(0, (Number(price) || 0) - (overrides.payments || payments).reduce((s, p) => s + (Number(p.amount) || 0), 0)),
      photosLink: photosLink.trim(), rating, review: review.trim(),
      closedAt: st === 'Closed' ? (booking && booking.closedAt) || todayISO() : '',
      flower: features.includes('Flowers'), jewel: features.includes('Jewellery'),
    };
  };
  const persist = (record, msg, close) => {
    if (isNew) saveMakeupBookings([...makeupBookings, record]);
    else saveMakeupBookings(makeupBookings.map(m => m.id === record.id ? record : m));
    notify(msg);
    if (close) onClose();
  };
  const submit = () => {
    if (!clientName.trim()) { notify('Enter the client name'); return; }
    persist(buildRecord(), isNew ? 'Makeup booking added' : 'Makeup booking updated', true);
  };
  const advance = () => {
    if (!clientName.trim()) { notify('Enter the client name'); return; }
    if (blocker) { notify(blocker); return; }
    setStage(nextStage);
    if (!isNew) persist(buildRecord({ stage: nextStage }), `Moved to ${nextStage}`, false);
  };
  const back = () => { if (stageIdx > 0) setStage(MAKEUP_STAGES[stageIdx - 1]); };
  const savePayment = () => {
    const amt = Number(payForm.amount) || 0;
    if (amt <= 0) { notify('Enter the amount received'); return; }
    if (!payForm.collectedBy) { notify('Select who collected the payment'); return; }
    if ((Number(price) || 0) > 0 && amt > bal + 0.5) { notify(`That is more than the balance of ${fmtINR(bal)}`); return; }
    const next = [...payments, { id: uid(), date: payForm.date, type: payForm.type, amount: amt, mode: payForm.mode, collectedBy: payForm.collectedBy, notes: payForm.notes.trim() }];
    const newPaid = next.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    let st = stage;
    if (st === 'Enquiry') st = 'Confirmed';
    if (st === 'Event done' && (Number(price) || 0) > 0 && newPaid >= Number(price)) st = 'Balance collected';
    setPayments(next); setStage(st); setPayForm(null);
    if (!isNew && clientName.trim()) persist(buildRecord({ payments: next, stage: st }), `Payment of ${fmtINR(amt)} recorded`, false);
    else notify('Payment added — save the booking to keep it');
  };
  const removePayment = (id) => {
    if (!window.confirm('Remove this payment?')) return;
    setPayments(payments.filter(p => p.id !== id));
  };
  const remove = () => {
    if (!window.confirm(`Delete this ${type.toLowerCase()} makeup booking for ${clientName}?`)) return;
    saveMakeupBookings(makeupBookings.filter(m => m.id !== booking.id));
    notify('Booking deleted');
    onClose();
  };
  const toggleFeature = f => setFeatures(features.includes(f) ? features.filter(x => x !== f) : [...features, f]);

  return (
    <Modal title={isNew ? 'New Makeup Booking' : `${booking.bookingId ? booking.bookingId + ' · ' : ''}${init.clientName}`} onClose={onClose} wide>
      <div className="sm-card" style={{ boxShadow: 'none', marginBottom: 14 }}>
        <div className="sm-steps">
          {MAKEUP_STAGES.map((st, j) => (
            <div key={st} className={`sm-step ${j < stageIdx || stage === 'Closed' ? 'done' : j === stageIdx ? 'cur' : ''}`}><span className="dot">{j < stageIdx || stage === 'Closed' ? '✓' : j + 1}</span>{st}</div>
          ))}
        </div>
        <div className="flex items-center justify-end gap-3 flex-wrap mt-3">
          {stageIdx > 0 && <button type="button" className="sm-btn ghost sm" onClick={back}>Move back</button>}
          {nextStage ? (
            <>
              {blocker && <span className="sm-small" style={{ color: 'var(--warn)' }}>{blocker}</span>}
              <button type="button" className="sm-btn pri" onClick={advance} disabled={!!blocker} data-testid="advance-stage">Move to “{nextStage}”</button>
            </>
          ) : <span className="sm-small" style={{ color: 'var(--good)' }}>Closed{init && init.closedAt ? ' on ' + fmtDate(init.closedAt) : ''}. Balance ₹0, review recorded.</span>}
        </div>
      </div>

      <div className="flex gap-2 mb-4">
        {MAKEUP_TYPES.map(t => (
          <button key={t} type="button" onClick={() => setType(t)} className={`flex-1 text-sm py-2 rounded-md border ${type === t ? 'bg-amber-700 text-white border-amber-700' : 'bg-white text-stone-600 border-stone-300'}`}>{t}</button>
        ))}
      </div>

      <div className="sm-h3">Client &amp; event</div>
      <div className="grid grid-cols-2 gap-x-4">
        <Field label="Client Name"><input className={inputCls} value={clientName} onChange={e => setClientName(e.target.value)} /></Field>
        <Field label="Contact Number"><input className={inputCls} value={phone} onChange={e => setPhone(e.target.value)} /></Field>
        <Field label="Event Date"><input type="date" className={inputCls} value={eventDate} onChange={e => setEventDate(e.target.value)} /></Field>
        <Field label="Event Time"><input type="time" className={inputCls} value={eventTime} onChange={e => setEventTime(e.target.value)} /></Field>
        <Field label="Function Venue"><input className={inputCls} value={venue} onChange={e => setVenue(e.target.value)} /></Field>
        <Field label="Location"><input className={inputCls} value={location} onChange={e => setLocation(e.target.value)} /></Field>
        <Field label="Trial Date"><input type="date" className={inputCls} value={trialDate} onChange={e => setTrialDate(e.target.value)} /></Field>
        <Field label="Makeup Artist Assigned">
          <select className={inputCls} value={makeupArtistId} onChange={e => setMakeupArtistId(e.target.value)}>
            <option value="">Select staff…</option>
            {staff.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
      </div>
      {init && init.legacyDateTime && <div className="sm-note mb-3">Date as entered before: {init.legacyDateTime}. Set the Event Date above so it shows on the dashboard.</div>}

      <div className="sm-h3" style={{ marginTop: 6 }}>Package: features &amp; services</div>
      <div className="sm-checks mb-3">
        {MAKEUP_FEATURES.map(f => <label key={f}><input type="checkbox" checked={features.includes(f)} onChange={() => toggleFeature(f)} /> {f}</label>)}
      </div>
      <div className="grid grid-cols-2 gap-x-4">
        <Field label="No. of Sarees to Drape"><input type="number" min="0" className={inputCls} value={sareeDrapingCount} onChange={e => setSareeDrapingCount(e.target.value)} /></Field>
        <Field label="No. of Makeup Sessions"><input type="number" min="0" className={inputCls} value={makeupSessionCount} onChange={e => setMakeupSessionCount(e.target.value)} /></Field>
      </div>
      <Field label="Services Included"><input className={inputCls} value={servicesIncluded} onChange={e => setServicesIncluded(e.target.value)} placeholder="e.g. Bridal facial, Mehendi (both hands), Manicure" /></Field>
      <Field label="Package Notes"><textarea className={inputCls} rows={2} value={packageNotes} onChange={e => setPackageNotes(e.target.value)} placeholder="Anything else agreed with the client" /></Field>
      <div className="grid grid-cols-2 gap-x-4">
        <Field label="Price of Package (₹)"><input type="number" min="0" className={inputCls} value={price} onChange={e => setPrice(e.target.value)} /></Field>
        <Field label="Balance (auto)"><input className={inputCls} value={fmtINR(bal)} disabled style={{ backgroundColor: 'var(--surface-2)', fontWeight: 600, color: bal > 0 ? 'var(--warn)' : 'var(--good)' }} /></Field>
      </div>

      <div className="flex items-center justify-between" style={{ marginTop: 6, marginBottom: 8 }}>
        <div className="sm-h3" style={{ margin: 0 }}>Payments</div>
        {!payForm && (bal > 0 || !(Number(price) > 0)) && <button type="button" className="sm-btn sm" onClick={() => setPayForm({ date: todayISO(), amount: bal || '', mode: 'Cash', type: payments.length ? 'Balance' : 'Advance', collectedBy: '', notes: '' })}>+ Record payment</button>}
      </div>
      {payForm && (
        <div className="sm-note mb-3" data-testid="payment-form">
          <div className="grid grid-cols-3 gap-x-3">
            <Field label="Date Received"><input type="date" className={inputCls} value={payForm.date} onChange={e => setPayForm({ ...payForm, date: e.target.value })} /></Field>
            <Field label="Amount (₹)"><input type="number" min="0" className={inputCls} value={payForm.amount} onChange={e => setPayForm({ ...payForm, amount: e.target.value })} /></Field>
            <Field label="Mode">
              <select className={inputCls} value={payForm.mode} onChange={e => setPayForm({ ...payForm, mode: e.target.value })}>{MAKEUP_PAY_MODES.map(x => <option key={x}>{x}</option>)}</select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-x-3">
            <Field label="Collected By">
              <select className={inputCls} value={payForm.collectedBy} onChange={e => setPayForm({ ...payForm, collectedBy: e.target.value })}>
                <option value="">Who collected it…</option>
                {collectors.map(x => <option key={x}>{x}</option>)}
              </select>
            </Field>
            <Field label="Payment Type">
              <select className={inputCls} value={payForm.type} onChange={e => setPayForm({ ...payForm, type: e.target.value })}>{MAKEUP_PAY_TYPES.map(x => <option key={x}>{x}</option>)}</select>
            </Field>
          </div>
          <Field label="Payment Notes"><textarea className={inputCls} rows={2} value={payForm.notes} onChange={e => setPayForm({ ...payForm, notes: e.target.value })} placeholder="e.g. Collected in cash at the venue, handed to the owner the same evening" /></Field>
          <div className="flex justify-end gap-2">
            <button type="button" className="sm-btn" onClick={() => setPayForm(null)}>Cancel</button>
            <button type="button" className="sm-btn pri" onClick={savePayment}>Save Payment</button>
          </div>
        </div>
      )}
      <div className="sm-tbl mb-2">
        <table>
          <thead><tr><th>Date</th><th>Type</th><th>Mode</th><th>Collected by</th><th>Notes</th><th className="r">Amount</th><th></th></tr></thead>
          <tbody>
            {payments.length === 0 && <tr><td colSpan={7} className="sm-muted">No payments yet. Record the advance to confirm the booking.</td></tr>}
            {payments.map(p => (
              <tr key={p.id}>
                <td className="nw">{p.date ? fmtDate(p.date) : '—'}</td><td className="nw">{p.type}</td><td className="nw">{p.mode || '—'}</td><td className="nw">{p.collectedBy || '—'}</td>
                <td className="sm-small sm-muted" style={{ minWidth: 140 }}>{p.notes || '—'}</td>
                <td className="r nw num">{fmtINR(p.amount)}</td>
                <td className="r"><button type="button" className="text-xs text-stone-400 hover:text-red-600" onClick={() => removePayment(p.id)} aria-label="Remove payment">Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="sm-sum mb-4"><span>Paid {fmtINR(paid)} of {fmtINR(Number(price) || 0)}</span><b style={{ color: bal > 0 ? 'var(--warn)' : 'var(--good)' }}>{bal > 0 ? fmtINR(bal) + ' due' : (Number(price) > 0 ? 'Fully paid' : '—')}</b></div>

      <Field label="Function Photos (Google Drive link)"><input className={inputCls} value={photosLink} onChange={e => setPhotosLink(e.target.value)} placeholder="https://drive.google.com/…" /></Field>
      {photosLink && /^https?:\/\//.test(photosLink) && <div className="-mt-2 mb-3"><a className="sm-link sm-small" href={photosLink} target="_blank" rel="noreferrer">Open photos folder ↗</a></div>}

      <div className="sm-h3" style={{ marginTop: 6 }}>Closure &amp; review</div>
      <div className="sm-stars mb-2" role="group" aria-label="Client rating">
        {[1, 2, 3, 4, 5].map(k => <button key={k} type="button" aria-label={`${k} star${k > 1 ? 's' : ''}`} onClick={() => setRating(k === rating ? 0 : k)}>{k <= rating ? '★' : '☆'}</button>)}
      </div>
      <Field label="Client Review"><textarea className={inputCls} rows={2} value={review} onChange={e => setReview(e.target.value)} placeholder="What the client said after the event" /></Field>
      <div className="sm-note">A booking can be closed only when the balance is ₹0 and a rating is given.</div>

      <div className="flex justify-between mt-5 pt-4 border-t border-stone-200">
        <div>{!isNew && <button onClick={remove} className="text-red-600 text-sm">Delete</button>}</div>
        <div className="flex gap-2">
          <button onClick={onClose} className="sm-btn">Cancel</button>
          <button onClick={submit} className="sm-btn pri">Save</button>
        </div>
      </div>
    </Modal>
  );
}

/* ---------------- v17: back-bar stock & purchase orders ---------------- */
const BACKBAR_KIND_LABEL = { Kit: 'Kits', Consumable: 'Consumables', Colour: 'Hair colour & developer' };
const BACKBAR_REASONS = ['Spilled / wasted', 'Expired', 'Damaged', 'Used for staff training', 'Found extra stock', 'Count correction'];
function unitShort(unit) { return unit === 'kits' ? 'kit' : unit || ''; }
function fmtQty(q, unit) {
  const n = Math.round((Number(q) || 0) * 10) / 10;
  if (unit === 'kits') return `${n} kit${n === 1 ? '' : 's'}`;
  return `${n.toLocaleString('en-IN')} ${unit || ''}`.trim();
}
function costPerUnit(p) { const ps = Number(p.packSize) || 1; return (Number(p.costPerPack) || 0) / ps; }
function serviceExpectsUsage(svc) { return !!(svc && (svc.usualProducts || []).length); }
// Balance = opening + purchases + adjustments (stock moves) - everything used on bills.
// Usage is read straight from bills, so editing or deleting a bill corrects stock automatically.
function computeBackbar(products, moves, bills, servicesById) {
  const balance = {}, used28 = {}, usage = [], missingBills = [];
  products.forEach(p => { balance[p.id] = 0; used28[p.id] = 0; });
  moves.forEach(m => { if (balance[m.productId] != null) balance[m.productId] += Number(m.qty) || 0; });
  const since = addDaysStr(todayISO(), -27);
  bills.forEach(b => {
    const day = (b.date || '').slice(0, 10);
    (b.items || []).forEach(it => {
      const svc = servicesById[it.serviceId];
      const list = it.productsUsed || [];
      if (!list.length && serviceExpectsUsage(svc)) missingBills.push({ bill: b, item: it, service: svc });
      list.forEach(u => {
        const q = Number(u.qty) || 0;
        if (balance[u.productId] != null) balance[u.productId] -= q;
        if (used28[u.productId] != null && day >= since) used28[u.productId] += q;
        usage.push({ date: day, bill: b, item: it, service: svc, staffId: itemStaffId(it, b), productId: u.productId, qty: q });
      });
    });
  });
  return { balance, used28, usage, missingBills };
}
function stockLevel(p, bal) {
  const lvl = Number(p.reorderLevel) || 0;
  if (bal <= 0) return { label: 'Out', tone: 'danger' };
  if (bal <= lvl) return { label: 'Reorder', tone: 'danger' };
  if (bal <= lvl * 1.5) return { label: 'Running low', tone: 'warn' };
  return { label: 'OK', tone: 'active' };
}
function suggestPacks(p, bal, weekly) {
  const ps = Number(p.packSize) || 1;
  const need = Math.max((Number(p.reorderLevel) || 0) * 2 - bal, weekly * 4 - bal, ps);
  return Math.max(1, Math.ceil(need / ps));
}

function StockView({ ctx }) {
  const { backbarProducts, stockMoves, purchaseOrders, bills, servicesById, staffById, notify, saveBackbarProducts, saveStockMoves, savePurchaseOrders, username, staff } = ctx;
  const [tab, setTab] = useState('levels');
  const [kind, setKind] = useState('');
  const [query, setQuery] = useState('');
  const [modal, setModal] = useState(null); // {type:'product'|'adjust'|'receive'|'po', data}
  const products = backbarProducts || [];
  const bb = useMemo(() => computeBackbar(products, stockMoves || [], bills, servicesById), [products, stockMoves, bills, servicesById]);
  const byId = {}; products.forEach(p => { byId[p.id] = p; });
  const weekly = id => (bb.used28[id] || 0) / 4;
  const active = products.filter(p => p.active !== false);
  const lowList = active.filter(p => bb.balance[p.id] <= (Number(p.reorderLevel) || 0));
  const in60 = addDaysStr(todayISO(), 60);
  const expiring = active.filter(p => p.expiry && p.expiry <= in60);
  const weekAgo = addDaysStr(todayISO(), -6);
  const missingWeek = bb.missingBills.filter(m => (m.bill.date || '').slice(0, 10) >= weekAgo);
  const cycle = cycleRangeFor(todayISO(), ctx.settings.cycleStartDay);
  const cycleCost = bb.usage.filter(u => u.date >= cycle.from && u.date <= cycle.to).reduce((s, u) => s + u.qty * (byId[u.productId] ? costPerUnit(byId[u.productId]) : 0), 0);
  const recorder = username ? `${username} (owner)` : '';

  const q = query.trim().toLowerCase();
  const shown = products.filter(p => (!kind || p.kind === kind) && (!q || (p.name || '').toLowerCase().includes(q) || (p.vendor || '').toLowerCase().includes(q)))
    .sort((a, b) => (a.active === false) - (b.active === false) || (a.kind || '').localeCompare(b.kind || '') || a.name.localeCompare(b.name));

  return (
    <div>
      <SectionHeader title="Stock & Orders" sub="Back-bar products used in services: kits by count, everything else by grams or ml. Retail products you sell stay under Product Inventory." action={
        <div className="sm-toolbar">
          <button className="sm-btn" onClick={() => setModal({ type: 'adjust' })} disabled={!products.length}>Record wastage / adjustment</button>
          <button className="sm-btn pri" onClick={() => setModal({ type: 'product' })}>+ Add Product</button>
        </div>
      } />
      <div className="sm-chips" style={{ marginBottom: 16 }}>
        <button className="sm-chip" onClick={() => setTab('reorder')}><span className="ci" style={{ background: 'var(--bad-soft)', color: 'var(--bad)' }}>!</span><div><b>{lowList.length}</b><span>At or below reorder level</span></div></button>
        <div className="sm-chip"><span className="ci" style={{ background: 'var(--warn-soft)', color: 'var(--warn)' }}>⌛</span><div><b>{expiring.length}</b><span>Expiring in 60 days</span></div></div>
        <button className="sm-chip" onClick={() => setTab('usage')}><span className="ci" style={{ background: 'var(--gold-soft)', color: 'var(--gold)' }}>✎</span><div><b>{missingWeek.length}</b><span>Services this week without usage</span></div></button>
        <div className="sm-chip"><span className="ci" style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}>₹</span><div><b>{fmtINR(cycleCost)}</b><span>Back-bar used this cycle</span></div></div>
      </div>
      <div style={{ marginBottom: 14 }}>
        <Seg value={tab} onChange={setTab} label="Stock sections" options={[{ value: 'levels', label: 'Stock levels' }, { value: 'usage', label: 'Usage log' }, { value: 'reorder', label: 'Reorder & purchase orders' }, { value: 'count', label: 'Stock count' }, { value: 'staff', label: 'Usage by staff' }]} />
      </div>

      {tab === 'levels' && (
        products.length === 0 ? (
          <div className="sm-card">
            <EmptyState title="No back-bar products yet" sub="Add each kit, cream, colour and developer once, with its pack size, reorder level and what you have today. After that, every bill deducts what was used." />
            <div style={{ textAlign: 'center' }}><button className="sm-btn pri" onClick={() => setModal({ type: 'product' })}>+ Add your first product</button></div>
          </div>
        ) : (
          <div className="sm-stack" style={{ gap: 12 }}>
            <div className="sm-toolbar">
              <SearchBox value={query} onChange={setQuery} placeholder="Search product or vendor…" label="Search stock" />
              <Seg value={kind} onChange={setKind} label="Kind" options={[{ value: '', label: 'All' }, { value: 'Kit', label: 'Kits' }, { value: 'Consumable', label: 'Consumables' }, { value: 'Colour', label: 'Hair colour & developer' }]} />
            </div>
            <div className="sm-tbl">
              <table>
                <thead><tr><th>Product</th><th>Kind</th><th className="r">In stock</th><th>Level</th><th className="r">Used / week</th><th className="r">Lasts about</th><th>Expiry</th><th>Vendor</th></tr></thead>
                <tbody>
                  {shown.map(p => {
                    const bal = bb.balance[p.id]; const lv = stockLevel(p, bal); const wk = weekly(p.id);
                    const days = wk > 0 ? Math.max(0, Math.floor(bal / wk * 7)) : null;
                    const pct = Math.max(0, Math.min(100, bal / Math.max(1, (Number(p.reorderLevel) || 0) * 3) * 100));
                    return (
                      <tr key={p.id} className="click" onClick={() => setModal({ type: 'product', data: p })} style={p.active === false ? { opacity: .55 } : null}>
                        <td><b>{p.name}</b>{p.usedFor && <div className="sm-small sm-muted">{p.usedFor}</div>}{p.active === false && <div className="sm-small sm-muted">Not in use</div>}</td>
                        <td><Badge tone={p.kind === 'Kit' ? 'gold' : p.kind === 'Colour' ? 'premium' : 'male'}>{p.kind === 'Colour' ? 'Colour' : p.kind}</Badge></td>
                        <td className="r nw"><b className="num" data-testid={`bal-${p.id}`}>{fmtQty(bal, p.unit)}</b>{p.unit !== 'kits' && <div><span className="sm-tank"><span style={{ width: `${pct}%`, background: lv.tone === 'danger' ? 'var(--bad)' : 'var(--c3)' }} /></span></div>}</td>
                        <td className="nw"><Badge tone={lv.tone}>{lv.label}</Badge><div className="sm-small sm-muted">at {fmtQty(p.reorderLevel, p.unit)}</div></td>
                        <td className="r nw sm-muted num">{wk ? fmtQty(wk, p.unit) : '—'}</td>
                        <td className="r nw num">{days == null ? '—' : days < 7 ? <span style={{ color: 'var(--bad)' }}>{days} days</span> : `${days} days`}</td>
                        <td className="nw">{p.expiry ? <>{fmtDate(p.expiry)} {p.expiry <= in60 && <Badge tone="warn">soon</Badge>}</> : '—'}</td>
                        <td className="nw sm-muted">{p.vendor || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}

      {tab === 'usage' && <StockUsageTab bb={bb} byId={byId} staffById={staffById} stockMoves={stockMoves || []} missingWeek={missingWeek} />}
      {tab === 'reorder' && <StockReorderTab ctx={ctx} bb={bb} byId={byId} lowList={lowList} weekly={weekly} setModal={setModal} />}
      {tab === 'count' && <StockCountTab ctx={ctx} bb={bb} products={active} recorder={recorder} />}
      {tab === 'staff' && <StockStaffTab bb={bb} byId={byId} staff={staff} servicesById={servicesById} />}

      {modal && modal.type === 'product' && <BackbarProductForm ctx={ctx} product={modal.data} balance={modal.data ? bb.balance[modal.data.id] : 0} recorder={recorder} onClose={() => setModal(null)} />}
      {modal && modal.type === 'adjust' && <StockAdjustForm ctx={ctx} bb={bb} recorder={recorder} onClose={() => setModal(null)} />}
      {modal && modal.type === 'receive' && <ReceivePOForm ctx={ctx} po={modal.data} byId={byId} recorder={recorder} onClose={() => setModal(null)} />}
    </div>
  );
}

function StockUsageTab({ bb, byId, staffById, stockMoves, missingWeek }) {
  const [days, setDays] = useState('7');
  const from = addDaysStr(todayISO(), -(Number(days) - 1));
  const rows = [
    ...bb.usage.filter(u => u.date >= from).map(u => ({ key: 'u' + u.bill.id + u.productId + Math.random(), date: u.date, ref: u.bill.invoiceNumber || 'Bill', what: u.service ? u.service.name : 'Service', who: staffById[u.staffId] ? staffById[u.staffId].name : '—', productId: u.productId, qty: -u.qty, kind: 'Used' })),
    ...stockMoves.filter(m => (m.date || '') >= from).map(m => ({ key: m.id, date: m.date, ref: m.poNumber || m.type, what: m.reason || (m.type === 'purchase' ? 'Received' : m.type === 'opening' ? 'Opening stock' : m.type === 'count' ? 'Stock count' : 'Adjustment'), who: m.by || '—', productId: m.productId, qty: Number(m.qty) || 0, kind: m.type, notes: m.notes })),
  ].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <div className="sm-stack" style={{ gap: 12 }}>
      {missingWeek.length > 0 && (
        <div className="sm-card" data-testid="missing-usage">
          <div className="sm-card-h"><h2>Services this week without product usage</h2><Badge tone="warn">{missingWeek.length}</Badge></div>
          <div className="sm-small sm-muted" style={{ marginBottom: 8 }}>Open the bill under Billing and fill in what was used, so stock stays right.</div>
          {missingWeek.slice(0, 20).map((m, i) => <div key={i} className="sm-sum"><span>{fmtDate(m.bill.date)} · {m.bill.invoiceNumber || 'Bill'} · {m.service.name}</span><span className="sm-muted">{staffById[itemStaffId(m.item, m.bill)] ? staffById[itemStaffId(m.item, m.bill)].name : ''}</span></div>)}
        </div>
      )}
      <div className="sm-toolbar"><Seg value={days} onChange={setDays} label="Period" options={[{ value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }]} /></div>
      {rows.length === 0 ? <EmptyState title="Nothing recorded in this period" sub="Product usage from bills, purchases and adjustments show here." /> : (
        <div className="sm-tbl">
          <table>
            <thead><tr><th>Date</th><th>Reference</th><th>Service / reason</th><th>By</th><th>Product</th><th className="r">Change</th><th className="r">Cost</th></tr></thead>
            <tbody>
              {rows.map(r => {
                const p = byId[r.productId];
                return (
                  <tr key={r.key}>
                    <td className="nw">{fmtDate(r.date)}</td><td className="nw sm-muted num">{r.ref}</td>
                    <td>{r.what}{r.notes && <div className="sm-small sm-muted">{r.notes}</div>}</td><td className="nw">{r.who}</td>
                    <td>{p ? p.name : 'Deleted product'}</td>
                    <td className="r nw num" style={{ color: r.qty < 0 ? 'var(--bad)' : 'var(--good)' }}>{r.qty > 0 ? '+' : '−'}{p ? fmtQty(Math.abs(r.qty), p.unit) : Math.abs(r.qty)}</td>
                    <td className="r nw num sm-muted">{p && r.kind === 'Used' ? fmtINR(Math.abs(r.qty) * costPerUnit(p)) : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function StockReorderTab({ ctx, bb, byId, lowList, weekly, setModal }) {
  const { purchaseOrders, savePurchaseOrders, notify } = ctx;
  const [qty, setQty] = useState({});
  const byVendor = {};
  lowList.forEach(p => { const v = p.vendor || 'No vendor set'; (byVendor[v] = byVendor[v] || []).push(p); });
  const packsFor = p => qty[p.id] != null ? qty[p.id] : suggestPacks(p, bb.balance[p.id], weekly(p.id));
  const createPO = (vendor, list) => {
    const items = list.map(p => ({ productId: p.id, name: p.name, packs: Number(packsFor(p)) || 0, packSize: Number(p.packSize) || 1, unit: p.unit, costPerPack: Number(p.costPerPack) || 0, receivedPacks: 0 })).filter(i => i.packs > 0);
    if (!items.length) { notify('Enter at least one quantity to order'); return; }
    const vendorPhone = (list.find(p => p.vendorPhone) || {}).vendorPhone || '';
    savePurchaseOrders([...(purchaseOrders || []), { id: uid(), vendor, vendorPhone, date: todayISO(), items, status: 'Draft' }]);
    notify(`Purchase order created for ${vendor}`);
  };
  const setStatus = (po, status) => savePurchaseOrders(purchaseOrders.map(x => x.id === po.id ? { ...x, status, sentOn: status === 'Sent' ? todayISO() : x.sentOn } : x));
  const removePO = po => { if (window.confirm(`Delete ${po.poNumber || 'this purchase order'}?`)) savePurchaseOrders(purchaseOrders.filter(x => x.id !== po.id)); };
  const poValue = po => po.items.reduce((s, i) => s + i.packs * i.costPerPack, 0);
  const poMessage = po => `Hello, please supply the following for ${ctx.settings.salonName || 'our salon'} (${po.poNumber || 'PO'}):\n` + po.items.map(i => `- ${i.name}: ${i.packs} ${i.unit === 'kits' ? 'kit' : 'pack'}${i.packs === 1 ? '' : 's'}`).join('\n') + '\nThank you.';
  const pos = [...(purchaseOrders || [])].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const statusTone = s => s === 'Received' ? 'active' : s === 'Part received' ? 'warn' : s === 'Sent' ? 'gold' : 'default';
  return (
    <div className="sm-stack" style={{ gap: 16 }}>
      <div className="sm-card">
        <div className="sm-card-h"><div><h2>Suggested reorder</h2><div className="sm-small sm-muted">Products at or below their reorder level, grouped by vendor. Suggested amounts cover about 4 weeks of use.</div></div></div>
        {lowList.length === 0 ? <div className="sm-small sm-muted">Nothing needs reordering right now.</div> :
          Object.entries(byVendor).map(([vendor, list]) => (
            <div key={vendor} style={{ border: '1px solid var(--line)', borderRadius: 12, padding: '12px 14px', marginBottom: 10 }}>
              <div className="sm-card-h" style={{ marginBottom: 6 }}><b>{vendor}</b><button className="sm-btn pri sm" onClick={() => createPO(vendor, list)}>Create purchase order</button></div>
              {list.map(p => (
                <div key={p.id} className="sm-sum" style={{ alignItems: 'center' }}>
                  <span>{p.name} <span className="sm-small sm-muted">· {fmtQty(bb.balance[p.id], p.unit)} left{weekly(p.id) ? `, ~${fmtQty(weekly(p.id), p.unit)}/week` : ''}</span></span>
                  <span className="nw">Order <input aria-label={`Order quantity for ${p.name}`} type="number" min="0" className="sm-input" style={{ width: 70, display: 'inline-block', padding: '4px 8px' }} value={packsFor(p)} onChange={e => setQty({ ...qty, [p.id]: e.target.value })} /> {p.unit === 'kits' ? 'kits' : `packs of ${fmtQty(p.packSize, p.unit)}`}</span>
                </div>
              ))}
            </div>
          ))}
      </div>
      <div className="sm-card">
        <div className="sm-card-h"><h2>Purchase orders</h2></div>
        {pos.length === 0 ? <div className="sm-small sm-muted">No purchase orders yet. Create one from the suggestions above.</div> : (
          <div className="sm-tbl">
            <table>
              <thead><tr><th>PO</th><th>Vendor</th><th>Raised</th><th>Items</th><th className="r">Value</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {pos.map(po => (
                  <tr key={po.id}>
                    <td className="nw num">{po.poNumber || '—'}</td><td className="nw">{po.vendor}</td><td className="nw">{fmtDate(po.date)}</td>
                    <td style={{ minWidth: 200 }}>{po.items.map(i => `${i.name} ×${i.packs}${i.receivedPacks ? ` (${i.receivedPacks} in)` : ''}`).join(', ')}{po.invoiceNo && <div className="sm-small sm-muted">Invoice {po.invoiceNo}{po.invoiceAmount ? ` · ${fmtINR(po.invoiceAmount)}` : ''}{po.paymentStatus ? ` · ${po.paymentStatus}` : ''}</div>}</td>
                    <td className="r nw num">{fmtINR(poValue(po))}</td>
                    <td className="nw"><Badge tone={statusTone(po.status)}>{po.status}</Badge></td>
                    <td className="nw r">
                      <div className="flex gap-1 justify-end flex-wrap">
                        {po.status === 'Draft' && <a className="sm-btn sm" href={waLink(po.vendorPhone || '', poMessage(po))} target="_blank" rel="noreferrer" onClick={() => setStatus(po, 'Sent')}>Send on WhatsApp</a>}
                        {po.status === 'Draft' && <button className="sm-btn sm" onClick={() => setStatus(po, 'Sent')}>Mark sent</button>}
                        {po.status !== 'Received' && <button className="sm-btn sm pri" onClick={() => setModal({ type: 'receive', data: po })}>Receive</button>}
                        {po.status === 'Draft' && <button className="sm-btn sm danger" onClick={() => removePO(po)}>Delete</button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="sm-note" style={{ marginTop: 12 }}>Receiving a purchase order adds the stock (packs × pack size) and records the vendor's invoice number, amount and payment status on the order.</div>
      </div>
    </div>
  );
}

function StockCountTab({ ctx, bb, products, recorder }) {
  const { stockMoves, saveStockMoves, notify } = ctx;
  const [actual, setActual] = useState({});
  const [by, setBy] = useState(recorder);
  const changes = products.filter(p => actual[p.id] !== undefined && actual[p.id] !== '' && Math.abs(Number(actual[p.id]) - bb.balance[p.id]) > 0.001);
  const save = () => {
    if (!changes.length) { notify('Enter the actual amount for at least one product that differs'); return; }
    const date = todayISO();
    const moves = changes.map(p => ({ id: uid(), date, productId: p.id, qty: Number(actual[p.id]) - bb.balance[p.id], type: 'count', reason: 'Stock count', by, notes: `Counted ${fmtQty(Number(actual[p.id]), p.unit)}, system said ${fmtQty(bb.balance[p.id], p.unit)}` }));
    saveStockMoves([...(stockMoves || []), ...moves]);
    setActual({});
    notify(`Stock count saved — ${moves.length} product${moves.length === 1 ? '' : 's'} corrected`);
  };
  if (!products.length) return <EmptyState title="No products to count" sub="Add back-bar products first." />;
  return (
    <div className="sm-card">
      <div className="sm-card-h">
        <div><h2>Stock count · {fmtDate(todayISO())}</h2><div className="sm-small sm-muted">Weigh opened tubs and count kits, then enter what's actually there. Leave a row blank if it matches. Differences are saved as adjustments.</div></div>
        <div className="sm-toolbar">
          <input className="sm-input" style={{ width: 180 }} aria-label="Counted by" value={by} onChange={e => setBy(e.target.value)} placeholder="Counted by" />
          <button className="sm-btn pri" onClick={save}>Save Count</button>
        </div>
      </div>
      <div className="sm-tbl">
        <table>
          <thead><tr><th>Product</th><th className="r">System says</th><th>Actual</th><th className="r">Difference</th></tr></thead>
          <tbody>
            {products.map(p => {
              const a = actual[p.id]; const diff = a === undefined || a === '' ? null : Number(a) - bb.balance[p.id];
              return (
                <tr key={p.id}>
                  <td>{p.name}</td><td className="r nw num">{fmtQty(bb.balance[p.id], p.unit)}</td>
                  <td className="nw"><input aria-label={`Actual ${p.name}`} type="number" min="0" step="any" className="sm-input" style={{ width: 110, display: 'inline-block' }} value={a === undefined ? '' : a} onChange={e => setActual({ ...actual, [p.id]: e.target.value })} /> {unitShort(p.unit)}</td>
                  <td className="r nw num" style={{ color: diff == null || Math.abs(diff) < 0.001 ? 'var(--muted)' : diff < 0 ? 'var(--bad)' : 'var(--good)' }}>{diff == null ? '' : (diff > 0 ? '+' : diff < 0 ? '−' : '') + fmtQty(Math.abs(diff), p.unit)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function StockStaffTab({ bb, byId, staff, servicesById }) {
  const since = addDaysStr(todayISO(), -29);
  const map = {}; // key service|product -> {svc, product, usual, byStaff:{sid:{sum,n}}}
  bb.usage.filter(u => u.date >= since && u.service).forEach(u => {
    const key = u.service.id + '|' + u.productId;
    const usual = ((u.service.usualProducts || []).find(x => x.productId === u.productId) || {}).qty;
    const row = map[key] || (map[key] = { svc: u.service, product: byId[u.productId], usual, byStaff: {} });
    const st = row.byStaff[u.staffId] || (row.byStaff[u.staffId] = { sum: 0, n: 0 });
    st.sum += u.qty; st.n += 1;
  });
  const rows = Object.values(map).filter(r => r.product);
  const staffIds = staff.map(s => s.id).filter(id => rows.some(r => r.byStaff[id]));
  if (!rows.length) return <EmptyState title="No product usage in the last 30 days" sub="Once bills record products used, you'll see each staff member's average here." />;
  return (
    <div className="sm-card">
      <div className="sm-card-h"><div><h2>Average used per service, by staff</h2><div className="sm-small sm-muted">Last 30 days. Red means more than 25% above the service's usual amount.</div></div></div>
      <div className="sm-tbl">
        <table>
          <thead><tr><th>Service · product</th><th className="r">Usual</th>{staffIds.map(id => <th key={id} className="r">{staff.find(s => s.id === id).name}</th>)}</tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.svc.id + r.product.id}>
                <td>{r.svc.name} · <span className="sm-muted">{r.product.name}</span></td>
                <td className="r nw num">{r.usual ? fmtQty(r.usual, r.product.unit) : '—'}</td>
                {staffIds.map(id => {
                  const st = r.byStaff[id]; if (!st) return <td key={id} className="r sm-faint">—</td>;
                  const avg = st.sum / st.n; const over = r.usual && avg > r.usual * 1.25;
                  return <td key={id} className="r nw num">{over ? <Badge tone="danger">{fmtQty(avg, r.product.unit)}</Badge> : fmtQty(avg, r.product.unit)}<div className="sm-small sm-faint">{st.n}×</div></td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function BackbarProductForm({ ctx, product, balance, recorder, onClose }) {
  const { backbarProducts, saveBackbarProducts, stockMoves, saveStockMoves, notify } = ctx;
  const isNew = !product;
  const [name, setName] = useState(product ? product.name : '');
  const [kind, setKind] = useState(product ? product.kind : 'Consumable');
  const [unit, setUnit] = useState(product ? product.unit : 'g');
  const [packSize, setPackSize] = useState(product ? product.packSize : '');
  const [reorderLevel, setReorderLevel] = useState(product ? product.reorderLevel : '');
  const [costPerPack, setCostPerPack] = useState(product ? (product.costPerPack || '') : '');
  const [vendor, setVendor] = useState(product ? (product.vendor || '') : '');
  const [vendorPhone, setVendorPhone] = useState(product ? (product.vendorPhone || '') : '');
  const [usedFor, setUsedFor] = useState(product ? (product.usedFor || '') : '');
  const [expiry, setExpiry] = useState(product ? (product.expiry || '') : '');
  const [opening, setOpening] = useState('');
  const [activeFlag, setActiveFlag] = useState(product ? product.active !== false : true);
  const effUnit = kind === 'Kit' ? 'kits' : unit === 'kits' ? 'g' : unit;
  const submit = () => {
    if (!name.trim()) { notify('Enter the product name'); return; }
    if (effUnit !== 'kits' && !(Number(packSize) > 0)) { notify('Enter the pack size, e.g. 500 for a 500 g tub'); return; }
    const record = {
      ...(product || {}), id: product ? product.id : uid(), name: name.trim(), kind, unit: effUnit,
      packSize: effUnit === 'kits' ? 1 : Number(packSize), reorderLevel: Number(reorderLevel) || 0, costPerPack: Number(costPerPack) || 0,
      vendor: vendor.trim(), vendorPhone: vendorPhone.trim(), usedFor: usedFor.trim(), expiry, active: activeFlag,
    };
    if (isNew) {
      saveBackbarProducts([...(backbarProducts || []), record]);
      if (Number(opening) > 0) saveStockMoves([...(stockMoves || []), { id: uid(), date: todayISO(), productId: record.id, qty: Number(opening), type: 'opening', reason: 'Opening stock', by: recorder }]);
    } else saveBackbarProducts(backbarProducts.map(p => p.id === record.id ? record : p));
    notify(isNew ? 'Product added' : 'Product updated');
    onClose();
  };
  return (
    <Modal title={isNew ? 'New Back-bar Product' : `Edit — ${product.name}`} onClose={onClose}>
      <Field label="Product Name"><input className={inputCls} value={name} onChange={e => setName(e.target.value)} placeholder="e.g. L'Oréal Hair Spa cream 500 g" /></Field>
      <Field label="Kind">
        <select className={inputCls} value={kind} onChange={e => setKind(e.target.value)}>
          <option value="Kit">Kit (single-use, counted)</option>
          <option value="Consumable">Consumable (cream, gel, pack…)</option>
          <option value="Colour">Hair colour or developer</option>
        </select>
      </Field>
      {kind !== 'Kit' && (
        <div className="grid grid-cols-2 gap-x-4">
          <Field label="Measured In">
            <select className={inputCls} value={effUnit} onChange={e => setUnit(e.target.value)}><option value="g">grams (g)</option><option value="ml">millilitres (ml)</option></select>
          </Field>
          <Field label={`Pack Size (${effUnit})`}><input type="number" min="0" className={inputCls} value={packSize} onChange={e => setPackSize(e.target.value)} placeholder={kind === 'Colour' ? '60' : '500'} /></Field>
        </div>
      )}
      <div className="grid grid-cols-2 gap-x-4">
        <Field label={`Reorder Level (${unitShort(effUnit)})`}><input type="number" min="0" className={inputCls} value={reorderLevel} onChange={e => setReorderLevel(e.target.value)} /></Field>
        <Field label={`Cost per ${effUnit === 'kits' ? 'Kit' : 'Pack'} (₹)`}><input type="number" min="0" className={inputCls} value={costPerPack} onChange={e => setCostPerPack(e.target.value)} /></Field>
      </div>
      {isNew ? (
        <Field label={`In Stock Today (${unitShort(effUnit)})`}><input type="number" min="0" step="any" className={inputCls} value={opening} onChange={e => setOpening(e.target.value)} placeholder={effUnit === 'kits' ? 'e.g. 7' : 'e.g. 1380 (2 full tubs + an opened one)'} /></Field>
      ) : (
        <div className="sm-note mb-3">In stock now: <b>{fmtQty(balance, effUnit)}</b>. To correct it, use Stock count or Record wastage / adjustment.</div>
      )}
      <div className="grid grid-cols-2 gap-x-4">
        <Field label="Vendor"><input className={inputCls} value={vendor} onChange={e => setVendor(e.target.value)} /></Field>
        <Field label="Vendor WhatsApp"><input className={inputCls} value={vendorPhone} onChange={e => setVendorPhone(e.target.value)} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-x-4">
        <Field label="Used For"><input className={inputCls} value={usedFor} onChange={e => setUsedFor(e.target.value)} placeholder="e.g. Hair spa" /></Field>
        <Field label="Expiry (earliest)"><input type="date" className={inputCls} value={expiry} onChange={e => setExpiry(e.target.value)} /></Field>
      </div>
      {!isNew && <label className="flex items-center gap-2 text-sm text-stone-600 mb-2"><input type="checkbox" checked={activeFlag} onChange={e => setActiveFlag(e.target.checked)} /> In use (untick to hide it from bills without losing its history)</label>}
      <div className="flex justify-end gap-2 mt-5 pt-4 border-t border-stone-200">
        <button onClick={onClose} className="sm-btn">Cancel</button>
        <button onClick={submit} className="sm-btn pri">Save</button>
      </div>
    </Modal>
  );
}

function StockAdjustForm({ ctx, bb, recorder, onClose }) {
  const { backbarProducts, stockMoves, saveStockMoves, notify, staff } = ctx;
  const products = (backbarProducts || []).filter(p => p.active !== false);
  const [productId, setProductId] = useState(products[0] ? products[0].id : '');
  const [direction, setDirection] = useState('remove');
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState(BACKBAR_REASONS[0]);
  const [notes, setNotes] = useState('');
  const [by, setBy] = useState(recorder);
  const p = products.find(x => x.id === productId);
  const submit = () => {
    if (!p || !(Number(qty) > 0)) { notify('Pick a product and enter the quantity'); return; }
    const signed = direction === 'remove' ? -Number(qty) : Number(qty);
    saveStockMoves([...(stockMoves || []), { id: uid(), date: todayISO(), productId, qty: signed, type: 'adjustment', reason, notes: notes.trim(), by }]);
    notify(`Adjustment saved: ${direction === 'remove' ? '−' : '+'}${fmtQty(qty, p.unit)} ${p.name}`);
    onClose();
  };
  return (
    <Modal title="Wastage / Adjustment" onClose={onClose}>
      <Field label="Product">
        <select className={inputCls} value={productId} onChange={e => setProductId(e.target.value)}>
          {products.map(x => <option key={x.id} value={x.id}>{x.name} · {fmtQty(bb.balance[x.id], x.unit)} in stock</option>)}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-x-4">
        <Field label="Change">
          <select className={inputCls} value={direction} onChange={e => setDirection(e.target.value)}><option value="remove">Remove from stock</option><option value="add">Add to stock</option></select>
        </Field>
        <Field label={`Quantity (${p ? unitShort(p.unit) : ''})`}><input type="number" min="0" step="any" className={inputCls} value={qty} onChange={e => setQty(e.target.value)} /></Field>
      </div>
      <Field label="Reason"><select className={inputCls} value={reason} onChange={e => setReason(e.target.value)}>{BACKBAR_REASONS.map(r => <option key={r}>{r}</option>)}</select></Field>
      <Field label="Notes"><textarea className={inputCls} rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder="e.g. Tub dropped while opening" /></Field>
      <Field label="Recorded By">
        <select className={inputCls} value={by} onChange={e => setBy(e.target.value)}>
          {recorder && <option>{recorder}</option>}
          {staff.map(s => <option key={s.id}>{s.name}</option>)}
        </select>
      </Field>
      <div className="flex justify-end gap-2 mt-5 pt-4 border-t border-stone-200">
        <button onClick={onClose} className="sm-btn">Cancel</button>
        <button onClick={submit} className="sm-btn pri">Save Adjustment</button>
      </div>
    </Modal>
  );
}

function ReceivePOForm({ ctx, po, byId, recorder, onClose }) {
  const { purchaseOrders, savePurchaseOrders, stockMoves, saveStockMoves, notify } = ctx;
  const [got, setGot] = useState(() => { const o = {}; po.items.forEach(i => { o[i.productId] = Math.max(0, i.packs - (i.receivedPacks || 0)); }); return o; });
  const [invoiceNo, setInvoiceNo] = useState(po.invoiceNo || '');
  const [invoiceAmount, setInvoiceAmount] = useState(po.invoiceAmount || '');
  const [paymentStatus, setPaymentStatus] = useState(po.paymentStatus || 'Paid');
  const [expiry, setExpiry] = useState('');
  const submit = () => {
    const date = todayISO();
    const moves = []; let any = false;
    const items = po.items.map(i => {
      const n = Number(got[i.productId]) || 0;
      if (n > 0) { any = true; moves.push({ id: uid(), date, productId: i.productId, qty: n * (Number(i.packSize) || 1), type: 'purchase', reason: `Received on ${po.poNumber || 'PO'}`, poNumber: po.poNumber || '', by: recorder }); }
      return { ...i, receivedPacks: (i.receivedPacks || 0) + n };
    });
    if (!any) { notify('Enter how many packs arrived'); return; }
    const allIn = items.every(i => i.receivedPacks >= i.packs);
    savePurchaseOrders(purchaseOrders.map(x => x.id === po.id ? { ...x, items, status: allIn ? 'Received' : 'Part received', receivedOn: date, invoiceNo: invoiceNo.trim(), invoiceAmount: Number(invoiceAmount) || 0, paymentStatus } : x));
    saveStockMoves([...(stockMoves || []), ...moves]);
    if (expiry) ctx.saveBackbarProducts(ctx.backbarProducts.map(p => moves.some(m => m.productId === p.id) && (!p.expiry || expiry < p.expiry) ? { ...p, expiry } : p));
    notify(allIn ? `${po.poNumber || 'Order'} received — stock updated` : `Part delivery recorded for ${po.poNumber || 'the order'}`);
    onClose();
  };
  return (
    <Modal title={`Receive ${po.poNumber || 'Purchase Order'} · ${po.vendor}`} onClose={onClose} wide>
      <div className="sm-tbl mb-3">
        <table>
          <thead><tr><th>Item</th><th className="r">Ordered</th><th className="r">Already in</th><th>Received now</th><th>Adds to stock</th></tr></thead>
          <tbody>
            {po.items.map(i => (
              <tr key={i.productId}>
                <td>{i.name}</td><td className="r num">{i.packs}</td><td className="r num">{i.receivedPacks || 0}</td>
                <td><input aria-label={`Received ${i.name}`} type="number" min="0" className="sm-input" style={{ width: 80 }} value={got[i.productId]} onChange={e => setGot({ ...got, [i.productId]: e.target.value })} /></td>
                <td className="num">+{fmtQty((Number(got[i.productId]) || 0) * (Number(i.packSize) || 1), i.unit || (byId[i.productId] || {}).unit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid grid-cols-2 gap-x-4">
        <Field label="Vendor Invoice No."><input className={inputCls} value={invoiceNo} onChange={e => setInvoiceNo(e.target.value)} /></Field>
        <Field label="Invoice Amount (₹)"><input type="number" min="0" className={inputCls} value={invoiceAmount} onChange={e => setInvoiceAmount(e.target.value)} /></Field>
        <Field label="Payment"><select className={inputCls} value={paymentStatus} onChange={e => setPaymentStatus(e.target.value)}><option>Paid</option><option>Due</option></select></Field>
        <Field label="Expiry (earliest, optional)"><input type="date" className={inputCls} value={expiry} onChange={e => setExpiry(e.target.value)} /></Field>
      </div>
      <div className="flex justify-end gap-2 mt-5 pt-4 border-t border-stone-200">
        <button onClick={onClose} className="sm-btn">Cancel</button>
        <button onClick={submit} className="sm-btn pri">Mark Received &amp; Add Stock</button>
      </div>
    </Modal>
  );
}

/* ---------------- product inventory ---------------- */
function calcMargin(landing, sale) {
  const s = Number(sale) || 0;
  if (!s) return 0;
  return ((s - (Number(landing) || 0)) / s) * 100;
}
function monthsUntil(dateStr) {
  if (!dateStr) return 999;
  const d = new Date(dateStr); const now = new Date();
  return (d.getFullYear() - now.getFullYear()) * 12 + (d.getMonth() - now.getMonth());
}

function InventoryView({ ctx }) {
  const [tab, setTab] = useState('add');
  return (
    <div>
      <SectionHeader title="Product Inventory" />
      <div className="flex gap-2 mb-5">
        <button onClick={() => setTab('add')} className={`text-sm px-3 py-1.5 rounded-full ${tab === 'add' ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600'}`}>Add Stock</button>
        <button onClick={() => setTab('current')} className={`text-sm px-3 py-1.5 rounded-full ${tab === 'current' ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600'}`}>Current Stock</button>
      </div>
      {tab === 'add' ? <AddStockView ctx={ctx} onSaved={() => setTab('current')} /> : <CurrentStockView ctx={ctx} />}
    </div>
  );
}

function AddStockView({ ctx, onSaved }) {
  const { stockEntries, saveStockEntries, notify } = ctx;
  const [vendorName, setVendorName] = useState('');
  const [vendorContact, setVendorContact] = useState('');
  const [gstNumber, setGstNumber] = useState('');
  const [invoiceAmount, setInvoiceAmount] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(todayISO());
  const [paymentStatus, setPaymentStatus] = useState('Completed');
  const [dueDate, setDueDate] = useState('');
  const [products, setProducts] = useState([{ id: uid(), product: '', volumeMl: '', type: 'Retail', landingPrice: '', salePrice: '', quantity: '', expiryDate: '' }]);

  const updateProduct = (id, patch) => setProducts(products.map(p => p.id === id ? { ...p, ...patch } : p));
  const addRow = () => setProducts([...products, { id: uid(), product: '', volumeMl: '', type: 'Retail', landingPrice: '', salePrice: '', quantity: '', expiryDate: '' }]);
  const removeRow = (id) => setProducts(products.filter(p => p.id !== id));

  const save = () => {
    if (!vendorName.trim()) { notify('Enter a vendor name'); return; }
    const validProducts = products.filter(p => p.product.trim());
    if (!validProducts.length) { notify('Add at least one product'); return; }
    const entry = {
      id: uid(), vendorName: vendorName.trim(), vendorContact: vendorContact.trim(), gstNumber: gstNumber.trim(),
      invoiceAmount: Number(invoiceAmount) || 0, purchaseDate, paymentStatus, dueDate,
      products: validProducts.map(p => ({ ...p, landingPrice: Number(p.landingPrice) || 0, salePrice: Number(p.salePrice) || 0, quantity: Number(p.quantity) || 0 })),
    };
    saveStockEntries([...stockEntries, entry]);
    notify('Stock entry saved');
    onSaved && onSaved();
  };

  return (
    <div>
      <div className="bg-white rounded-lg border border-stone-200 p-4 mb-6">
        <div className="text-sm font-medium text-stone-700 mb-3">Vendor / Invoice Details</div>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-x-4">
          <Field label="Vendor Name"><input className={inputCls} value={vendorName} onChange={e => setVendorName(e.target.value)} /></Field>
          <Field label="Contact Number"><input className={inputCls} value={vendorContact} onChange={e => setVendorContact(e.target.value)} /></Field>
          <Field label="GST Number"><input className={inputCls} value={gstNumber} onChange={e => setGstNumber(e.target.value)} /></Field>
          <Field label="Invoice Amount (₹)"><input type="number" className={inputCls} value={invoiceAmount} onChange={e => setInvoiceAmount(e.target.value)} /></Field>
          <Field label="Date of Purchase"><input type="date" className={inputCls} value={purchaseDate} onChange={e => setPurchaseDate(e.target.value)} /></Field>
          <Field label="Payment Status">
            <select className={inputCls} value={paymentStatus} onChange={e => setPaymentStatus(e.target.value)}>
              <option value="Completed">Completed</option>
              <option value="Due">Due — enter date</option>
            </select>
          </Field>
        </div>
        {paymentStatus === 'Due' && (
          <Field label="Due Date"><input type="date" className={inputCls} value={dueDate || ''} onChange={e => setDueDate(e.target.value)} /></Field>
        )}
      </div>

      <div className="text-sm font-medium text-stone-700 mb-3">Products in This Invoice</div>
      <div className="space-y-3 mb-4">
        {products.map(p => {
          const margin = calcMargin(p.landingPrice, p.salePrice);
          return (
            <div key={p.id} className="bg-white rounded-lg border border-stone-200 p-3">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <Field label="Product"><input className={inputCls} value={p.product} onChange={e => updateProduct(p.id, { product: e.target.value })} /></Field>
                <Field label="Volume (ml)"><input type="number" className={inputCls} value={p.volumeMl} onChange={e => updateProduct(p.id, { volumeMl: e.target.value })} /></Field>
                <Field label="Type">
                  <select className={inputCls} value={p.type} onChange={e => updateProduct(p.id, { type: e.target.value })}>
                    <option value="Retail">Retail</option>
                    <option value="Salon Use">Salon Use</option>
                  </select>
                </Field>
                <Field label="Quantity"><input type="number" className={inputCls} value={p.quantity} onChange={e => updateProduct(p.id, { quantity: e.target.value })} /></Field>
                <Field label="Landing Price (₹)"><input type="number" className={inputCls} value={p.landingPrice} onChange={e => updateProduct(p.id, { landingPrice: e.target.value })} /></Field>
                <Field label="Sale Price (₹)"><input type="number" className={inputCls} value={p.salePrice} onChange={e => updateProduct(p.id, { salePrice: e.target.value })} /></Field>
                <Field label="Margin % (auto)"><input className={inputCls} value={margin.toFixed(1) + '%'} disabled style={{ backgroundColor: '#f5f5f4' }} /></Field>
                <Field label="Expiry Date"><input type="date" className={inputCls} value={p.expiryDate} onChange={e => updateProduct(p.id, { expiryDate: e.target.value })} /></Field>
              </div>
              <button onClick={() => removeRow(p.id)} className="text-xs text-red-600 mt-2">Remove row</button>
            </div>
          );
        })}
      </div>
      <button onClick={addRow} className="text-xs text-amber-700 mb-6">+ Add another product</button>

      <div className="flex justify-end">
        <button onClick={save} className="px-4 py-2 text-sm rounded-md bg-amber-700 text-white">Save Stock Entry</button>
      </div>
    </div>
  );
}

function CurrentStockView({ ctx }) {
  const { stockEntries, saveStockEntries, notify } = ctx;
  const [subTab, setSubTab] = useState('retail');
  const [modal, setModal] = useState(null); // { entryId, product } | null
  const wantType = subTab === 'retail' ? 'Retail' : 'Salon Use';
  const rows = [];
  stockEntries.forEach(entry => {
    (entry.products || []).filter(p => p.type === wantType).forEach(p => {
      rows.push({ entryId: entry.id, invoiceNumber: entry.invoiceNumber, product: p });
    });
  });
  const expiringSoon = rows.filter(r => monthsUntil(r.product.expiryDate) <= 10);

  const saveProduct = (entryId, updatedProduct) => {
    const newEntries = stockEntries.map(entry => {
      if (entry.id !== entryId) return entry;
      return { ...entry, products: entry.products.map(p => p.id === updatedProduct.id ? updatedProduct : p) };
    });
    saveStockEntries(newEntries);
    notify('Product updated');
  };

  const removeProduct = (entryId, productId) => {
    const newEntries = stockEntries
      .map(entry => entry.id === entryId ? { ...entry, products: entry.products.filter(p => p.id !== productId) } : entry)
      .filter(entry => entry.products.length > 0); // drop the whole invoice if it's now empty
    saveStockEntries(newEntries);
    notify('Product removed from stock');
  };

  return (
    <div>
      <div className="flex gap-2 mb-4">
        <button onClick={() => setSubTab('retail')} className={`text-sm px-3 py-1.5 rounded-full ${subTab === 'retail' ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600'}`}>Available Stock (Retail)</button>
        <button onClick={() => setSubTab('salon')} className={`text-sm px-3 py-1.5 rounded-full ${subTab === 'salon' ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600'}`}>Available Stock (Salon Use)</button>
      </div>
      {expiringSoon.length > 0 && (
        <div className="bg-amber-50 text-amber-800 text-sm px-4 py-3 rounded-lg mb-4">
          ⚠ {expiringSoon.length} product(s) expiring within 10 months.
        </div>
      )}
      {rows.length === 0 ? <EmptyState title="No stock in this category yet" sub="Add stock under the Add Stock tab — it appears here immediately." /> : (
        <div className="bg-white rounded-lg border border-stone-200 overflow-hidden overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-stone-400 uppercase tracking-wide border-b border-stone-200">
              <th className="px-4 py-2 font-medium">Invoice #</th><th className="px-4 py-2 font-medium">Product</th><th className="px-4 py-2 font-medium text-right">Available Stock</th>
              <th className="px-4 py-2 font-medium text-right">Sale Price</th><th className="px-4 py-2 font-medium">Expiry Date</th><th className="px-4 py-2 font-medium"></th>
            </tr></thead>
            <tbody className="divide-y divide-dotted divide-stone-200">
              {rows.map((r, i) => {
                const soon = monthsUntil(r.product.expiryDate) <= 10;
                return (
                  <tr key={r.product.id || i} className="hover:bg-stone-50 cursor-pointer" onClick={() => setModal({ entryId: r.entryId, product: r.product })}>
                    <td className="px-4 py-2 font-mono text-xs text-stone-500 whitespace-nowrap">{r.invoiceNumber || '—'}</td>
                    <td className="px-4 py-2 font-medium text-stone-800 whitespace-nowrap">{r.product.product}</td>
                    <td className="px-4 py-2 text-right text-stone-600">{r.product.quantity}</td>
                    <td className="px-4 py-2 text-right text-stone-600 whitespace-nowrap">{r.product.salePrice ? fmtINR(r.product.salePrice) : '—'}</td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      <span className={soon ? 'text-amber-700 font-medium' : 'text-stone-600'}>{r.product.expiryDate ? fmtDate(r.product.expiryDate) : '—'}</span>
                      {soon && <Badge tone="warn"> Expiring soon</Badge>}
                    </td>
                    <td className="px-4 py-2 text-right text-stone-300">›</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="text-xs text-stone-400 mt-3">Click any row to edit its details, adjust quantity, or remove it entirely (e.g. once a product is finished). Selling a product through Billing's Products Sold section reduces this quantity automatically.</div>
      {modal && (
        <StockProductForm
          entryId={modal.entryId}
          product={modal.product}
          onSave={(updated) => { saveProduct(modal.entryId, updated); setModal(null); }}
          onRemove={() => { removeProduct(modal.entryId, modal.product.id); setModal(null); }}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}

function StockProductForm({ product, onSave, onRemove, onClose }) {
  const [name, setName] = useState(product.product);
  const [volumeMl, setVolumeMl] = useState(product.volumeMl);
  const [type, setType] = useState(product.type);
  const [landingPrice, setLandingPrice] = useState(product.landingPrice);
  const [salePrice, setSalePrice] = useState(product.salePrice);
  const [quantity, setQuantity] = useState(product.quantity);
  const [expiryDate, setExpiryDate] = useState(product.expiryDate || '');
  const margin = calcMargin(landingPrice, salePrice);

  const save = () => {
    onSave({ ...product, product: name.trim(), volumeMl, type, landingPrice: Number(landingPrice) || 0, salePrice: Number(salePrice) || 0, quantity: Number(quantity) || 0, expiryDate });
  };
  const remove = () => {
    if (!window.confirm(`Remove "${name}" from stock? Use this once a product is finished or discontinued.`)) return;
    onRemove();
  };

  return (
    <Modal title={`Edit — ${product.product}`} onClose={onClose}>
      <div className="grid grid-cols-2 gap-x-4">
        <Field label="Product"><input className={inputCls} value={name} onChange={e => setName(e.target.value)} /></Field>
        <Field label="Volume (ml)"><input type="number" className={inputCls} value={volumeMl} onChange={e => setVolumeMl(e.target.value)} /></Field>
      </div>
      <Field label="Type">
        <select className={inputCls} value={type} onChange={e => setType(e.target.value)}>
          <option value="Retail">Retail</option>
          <option value="Salon Use">Salon Use</option>
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-x-4">
        <Field label="Landing Price (₹)"><input type="number" className={inputCls} value={landingPrice} onChange={e => setLandingPrice(e.target.value)} /></Field>
        <Field label="Sale Price (₹)"><input type="number" className={inputCls} value={salePrice} onChange={e => setSalePrice(e.target.value)} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-x-4">
        <Field label="Margin % (auto)"><input className={inputCls} value={margin.toFixed(1) + '%'} disabled style={{ backgroundColor: '#f5f5f4' }} /></Field>
        <Field label="Quantity Available"><input type="number" className={inputCls} value={quantity} onChange={e => setQuantity(e.target.value)} /></Field>
      </div>
      <Field label="Expiry Date"><input type="date" className={inputCls} value={expiryDate} onChange={e => setExpiryDate(e.target.value)} /></Field>
      <div className="flex justify-between mt-5 pt-4 border-t border-stone-200">
        <button onClick={remove} className="text-red-600 text-sm">Remove from Stock</button>
        <div className="flex gap-2">
          <button onClick={onClose} className="px-4 py-2 text-sm rounded-md border border-stone-300 text-stone-600">Cancel</button>
          <button onClick={save} className="px-4 py-2 text-sm rounded-md bg-amber-700 text-white">Save</button>
        </div>
      </div>
    </Modal>
  );
}

function ManageProductsView({ ctx }) {
  const { stockEntries, saveStockEntries, notify } = ctx;
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');

  const rows = [];
  stockEntries.forEach(entry => {
    (entry.products || []).forEach(p => {
      rows.push({ entryId: entry.id, invoiceNumber: entry.invoiceNumber, vendorName: entry.vendorName, product: p });
    });
  });
  const filtered = rows.filter(r => {
    if (typeFilter && r.product.type !== typeFilter) return false;
    if (search && !r.product.product.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const markOver = (entryId, productId, productName) => {
    if (!window.confirm(`Mark "${productName}" as over? It will be removed from Current Stock immediately.`)) return;
    const newEntries = stockEntries
      .map(entry => entry.id === entryId ? { ...entry, products: entry.products.filter(p => p.id !== productId) } : entry)
      .filter(entry => entry.products.length > 0);
    saveStockEntries(newEntries);
    notify(`${productName} marked as over and removed from stock`);
  };

  return (
    <div>
      <SectionHeader title="Manage Products" />
      <div className="text-xs text-stone-400 mb-4">Every product currently in stock, across all vendors — Retail and Salon Use. Use "Mark as Over" the moment something runs out (e.g. a spa cream finishing mid-use), so Current Stock always reflects what's actually on the shelf.</div>
      <div className="flex flex-wrap gap-2 mb-4">
        <input className={inputCls} style={{ maxWidth: 260 }} placeholder="Search products…" value={search} onChange={e => setSearch(e.target.value)} />
        <button onClick={() => setTypeFilter('')} className={`text-xs px-3 py-1.5 rounded-full ${typeFilter === '' ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600'}`}>All</button>
        <button onClick={() => setTypeFilter('Retail')} className={`text-xs px-3 py-1.5 rounded-full ${typeFilter === 'Retail' ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600'}`}>Retail</button>
        <button onClick={() => setTypeFilter('Salon Use')} className={`text-xs px-3 py-1.5 rounded-full ${typeFilter === 'Salon Use' ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600'}`}>Salon Use</button>
      </div>
      {filtered.length === 0 ? <EmptyState title="No products match" sub="Add stock under Product Inventory first." /> : (
        <div className="bg-white rounded-lg border border-stone-200 overflow-hidden overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-stone-400 uppercase tracking-wide border-b border-stone-200">
              <th className="px-4 py-2 font-medium">Product</th><th className="px-4 py-2 font-medium">Type</th><th className="px-4 py-2 font-medium">Vendor</th>
              <th className="px-4 py-2 font-medium">Invoice #</th><th className="px-4 py-2 font-medium text-right">Stock Left</th><th className="px-4 py-2 font-medium"></th>
            </tr></thead>
            <tbody className="divide-y divide-dotted divide-stone-200">
              {filtered.map(r => (
                <tr key={r.product.id}>
                  <td className="px-4 py-2 font-medium text-stone-800 whitespace-nowrap">{r.product.product}</td>
                  <td className="px-4 py-2"><Badge tone={r.product.type === 'Retail' ? 'active' : 'default'}>{r.product.type}</Badge></td>
                  <td className="px-4 py-2 text-stone-600 whitespace-nowrap">{r.vendorName || '—'}</td>
                  <td className="px-4 py-2 font-mono text-xs text-stone-500 whitespace-nowrap">{r.invoiceNumber || '—'}</td>
                  <td className="px-4 py-2 text-right text-stone-600">{r.product.quantity}</td>
                  <td className="px-4 py-2 text-right">
                    <button onClick={() => markOver(r.entryId, r.product.id, r.product.product)} className="text-xs text-red-600">Mark as Over</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function fmtMonthLabel(m) {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}
function monthBounds(ym) {
  const [y, m] = ym.split('-').map(Number);
  return { from: localDateStr(new Date(y, m - 1, 1)), to: localDateStr(new Date(y, m, 0)) };
}
function defaultLiability(month, staffList) {
  return { id: uid(), month, rent: 0, eb: 0, salaries: staffList.map(s => ({ staffId: s.id, name: s.name, amount: 0 })), salonExpenses: 0, ot: 0, incentive: 0, royalty: 0 };
}

function AdminPLView({ ctx }) {
  const { staff, pnlLiabilities, savePnlLiabilities, notify, settings, saveSettings, makeupBookings, setActiveTab, setFocusMakeupId } = ctx;
  const startDay = Number(settings.cycleStartDay) || 11;
  const todayStr = todayISO();
  const [preset, setPreset] = useState('cycle');
  const [range, setRange] = useState(() => cycleRangeFor(todayStr, startDay));
  const [dayInput, setDayInput] = useState(String(startDay));
  const [income, setIncome] = useState(null);
  const [loading, setLoading] = useState(false);
  const key = `${range.from}_${range.to}`;
  const calMonth = (() => { const mb = monthBounds(range.from.slice(0, 7)); return mb.from === range.from && mb.to === range.to ? range.from.slice(0, 7) : null; })();
  const findSaved = () => pnlLiabilities.find(l => l.month === key) || (calMonth ? pnlLiabilities.find(l => l.month === calMonth) : null);
  const [draft, setDraft] = useState(() => findSaved() || { ...defaultLiability(key, staff), from: range.from, to: range.to });

  useEffect(() => {
    if (!range.from || !range.to || range.from > range.to) return;
    setLoading(true);
    fetchPnlIncomeRange(range.from, range.to).then(setIncome).catch(() => notify('Could not load P&L income data')).finally(() => setLoading(false));
    const found = findSaved();
    setDraft(found ? { ...found } : { ...defaultLiability(key, staff), from: range.from, to: range.to });
    // eslint-disable-next-line
  }, [range.from, range.to]);

  const choose = (p) => {
    setPreset(p);
    if (p === 'cycle') setRange(cycleRangeFor(todayStr, startDay));
    if (p === 'prev') setRange(cycleRangeFor(addDaysStr(cycleRangeFor(todayStr, startDay).from, -1), startDay));
    if (p === 'month') setRange(monthBounds(todayStr.slice(0, 7)));
  };
  const shift = (dir) => {
    if (preset === 'month') { const [y, m] = range.from.split('-').map(Number); setRange(monthBounds(localDateStr(new Date(y, m - 1 + dir, 1)).slice(0, 7))); return; }
    if (preset === 'cycle' || preset === 'prev') { setRange(cycleRangeFor(dir < 0 ? addDaysStr(range.from, -1) : addDaysStr(range.to, 1), startDay)); return; }
    const n = daysBetweenInclusive(range.from, range.to);
    setRange({ from: addDaysStr(range.from, dir * n), to: addDaysStr(range.to, dir * n) });
  };
  const saveStartDay = () => {
    const d = Math.min(28, Math.max(1, Number(dayInput) || 1));
    setDayInput(String(d));
    saveSettings({ ...settings, cycleStartDay: d });
    if (preset === 'cycle') setRange(cycleRangeFor(todayStr, d));
    notify(`Working month now starts on day ${d}`);
  };

  const updateField = (field, value) => setDraft(prev => ({ ...prev, [field]: Number(value) || 0 }));
  const updateSalary = (staffId, value) => setDraft(prev => ({ ...prev, salaries: prev.salaries.map(s => s.staffId === staffId ? { ...s, amount: Number(value) || 0 } : s) }));
  const saveLiability = () => {
    const rec = { ...draft, month: draft.month && draft.month.length === 7 && calMonth === draft.month ? draft.month : key, from: range.from, to: range.to };
    const others = pnlLiabilities.filter(l => l.id !== rec.id);
    savePnlLiabilities([...others, rec]);
    notify(`Costs saved for ${fmtRange(range.from, range.to)}`);
  };

  const totalSalary = draft.salaries.reduce((s, x) => s + (x.amount || 0), 0);
  const totalLiability = draft.rent + draft.eb + totalSalary + draft.salonExpenses + draft.ot + draft.incentive + draft.royalty;
  const totalNetSales = income ? income.netSalonSales + income.productSalesMargin : 0;
  const profitLoss = totalNetSales - totalLiability;
  const days = daysBetweenInclusive(range.from, range.to);
  const daysSoFar = todayStr < range.from ? 0 : todayStr > range.to ? days : daysBetweenInclusive(range.from, todayStr);

  const makeupRows = [];
  (makeupBookings || []).map(normalizeMakeup).forEach(m => m.payments.forEach(p => { if (p.date && p.date >= range.from && p.date <= range.to) makeupRows.push({ m, p }); }));
  makeupRows.sort((a, b) => a.p.date.localeCompare(b.p.date));
  const makeupTotal = makeupRows.reduce((s, r) => s + (Number(r.p.amount) || 0), 0);
  const openBooking = (id) => { setFocusMakeupId(id); setActiveTab('makeup'); };

  const exportCSV = () => {
    if (!income) return;
    const rows = [
      { Item: 'Period', Amount: fmtRange(range.from, range.to) },
      { Item: 'Net Salon Sales', Amount: income.netSalonSales },
      { Item: 'Product Sales Margin', Amount: income.productSalesMargin },
      { Item: 'Total Net Sales', Amount: totalNetSales },
      { Item: 'Rent', Amount: draft.rent },
      { Item: 'EB / Electricity', Amount: draft.eb },
      ...draft.salaries.map(s => ({ Item: `Salary — ${s.name}`, Amount: s.amount })),
      { Item: 'Salon Expenses', Amount: draft.salonExpenses },
      { Item: 'OT', Amount: draft.ot },
      { Item: 'Incentive', Amount: draft.incentive },
      { Item: 'Royalty', Amount: draft.royalty },
      { Item: 'Total Liability', Amount: totalLiability },
      { Item: profitLoss >= 0 ? 'Profit' : 'Loss', Amount: Math.round(Math.abs(profitLoss)) },
      { Item: 'Makeup payments received (not in salon P&L)', Amount: makeupTotal },
      ...makeupRows.map(r => ({ Item: `  ${r.m.bookingId || 'Makeup'} — ${r.m.clientName} — ${r.p.type} ${r.p.date}`, Amount: r.p.amount })),
    ];
    downloadText(`pnl-${range.from}-to-${range.to}.csv`, toCSV(rows), 'text/csv');
  };

  return (
    <div>
      <SectionHeader title="Profit & Loss" sub="Pick any start and end date. Shortcuts cover your working month." action={<div className="sm-toolbar"><Badge tone="danger">Admin Only</Badge><button onClick={exportCSV} disabled={!income} className="sm-btn">Export CSV</button></div>} />
      <div className="sm-card" style={{ marginBottom: 16 }}>
        <div className="sm-toolbar" style={{ alignItems: 'flex-end' }}>
          <div style={{ marginBottom: 12 }}><Seg value={preset} onChange={choose} label="Period" options={[{ value: 'cycle', label: 'Current cycle' }, { value: 'prev', label: 'Previous cycle' }, { value: 'month', label: 'Calendar month' }, { value: 'custom', label: 'Custom' }]} /></div>
          <Field label="From"><input type="date" className={inputCls} value={range.from} max={range.to} onChange={e => { setPreset('custom'); setRange({ ...range, from: e.target.value }); }} /></Field>
          <Field label="To"><input type="date" className={inputCls} value={range.to} min={range.from} onChange={e => { setPreset('custom'); setRange({ ...range, to: e.target.value }); }} /></Field>
          <div className="flex gap-1" style={{ marginBottom: 12 }}>
            <button className="sm-btn" onClick={() => shift(-1)} aria-label="Previous period">←</button>
            <button className="sm-btn" onClick={() => shift(1)} aria-label="Next period">→</button>
          </div>
          <Field label="Working Month Starts On Day">
            <div className="flex gap-2"><input type="number" min="1" max="28" className={inputCls} style={{ width: 80 }} value={dayInput} onChange={e => setDayInput(e.target.value)} />
              {String(startDay) !== String(dayInput) && <button className="sm-btn sm" onClick={saveStartDay}>Save</button>}</div>
          </Field>
        </div>
        <div className="sm-small sm-muted" data-testid="pnl-range">Showing {fmtRange(range.from, range.to)} ({days} day{days === 1 ? '' : 's'}{daysSoFar < days ? `, ${daysSoFar} so far` : ''})</div>
      </div>

      {loading && !income ? <div className="text-sm text-stone-400">Loading…</div> : income && (
        <>
          <div className="sm-grid2e" style={{ marginBottom: 16 }}>
            <div className="sm-card">
              <div className="sm-card-h"><h2>Income — salon services &amp; products</h2></div>
              <div className="sm-sum"><span>Net Salon Sales</span><b>{fmtINR(income.netSalonSales)}</b></div>
              <div className="sm-sum"><span>Product Sales — Margin Only</span><b>{fmtINR(income.productSalesMargin)}</b></div>
              <div className="sm-small sm-muted" style={{ margin: '4px 0 8px' }}>{income.productsSoldCount} unit(s) sold — profit margin shown, not the full sale value. {income.billCount} bill(s).</div>
              <div className="sm-sum"><b>Total Net Sales</b><b style={{ color: 'var(--good)', fontSize: '1.1rem' }} data-testid="pnl-total-net">{fmtINR(totalNetSales)}</b></div>
              <div className="sm-small sm-muted" style={{ marginTop: 8 }}>Salon only. Makeup money is listed separately below and is not part of this profit.</div>
            </div>

            <div className="sm-card">
              <div className="sm-card-h"><h2>Costs for this period</h2></div>
              <div className="grid grid-cols-2 gap-x-4">
                <Field label="Rent (₹)"><input type="number" className={inputCls} value={draft.rent} onChange={e => updateField('rent', e.target.value)} /></Field>
                <Field label="EB / Electricity (₹)"><input type="number" className={inputCls} value={draft.eb} onChange={e => updateField('eb', e.target.value)} /></Field>
              </div>
              <div className="text-xs font-medium text-stone-500 mb-1">Salary Breakup</div>
              <div className="space-y-1 mb-3">
                {draft.salaries.map(s => (
                  <div key={s.staffId} className="flex items-center gap-2">
                    <span className="text-sm text-stone-600 w-24 truncate">{s.name}</span>
                    <input type="number" aria-label={`Salary ${s.name}`} className={inputCls} value={s.amount} onChange={e => updateSalary(s.staffId, e.target.value)} />
                  </div>
                ))}
                {draft.salaries.length === 0 && <div className="text-xs text-stone-400">Add staff first to break down salaries.</div>}
              </div>
              <div className="grid grid-cols-2 gap-x-4">
                <Field label="Salon Expenses (₹)"><input type="number" className={inputCls} value={draft.salonExpenses} onChange={e => updateField('salonExpenses', e.target.value)} /></Field>
                <Field label="OT (₹)"><input type="number" className={inputCls} value={draft.ot} onChange={e => updateField('ot', e.target.value)} /></Field>
                <Field label="Incentive (₹)"><input type="number" className={inputCls} value={draft.incentive} onChange={e => updateField('incentive', e.target.value)} /></Field>
                <Field label="Royalty (₹)"><input type="number" className={inputCls} value={draft.royalty} onChange={e => updateField('royalty', e.target.value)} /></Field>
              </div>
              <button onClick={saveLiability} className="sm-btn pri">Save Liability Figures</button>
              <div className="sm-sum" style={{ marginTop: 12 }}><b>Total Liability</b><b style={{ color: 'var(--bad)', fontSize: '1.1rem' }}>{fmtINR(totalLiability)}</b></div>
              <div className="sm-small sm-muted">Costs are saved for exactly this date range, so a cycle and a calendar month keep separate figures.</div>
            </div>
          </div>

          <div className="sm-kpi hero" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 16, background: profitLoss >= 0 ? undefined : 'linear-gradient(140deg,#8F2418,#B42318)' }}>
            <div><div className="l">Salon {profitLoss >= 0 ? 'Profit' : 'Loss'} for {fmtRange(range.from, range.to)}</div><div className="d">Total Net Sales ({fmtINR(totalNetSales)}) − Total Liability ({fmtINR(totalLiability)})</div></div>
            <div className="v" data-testid="pnl-result">{fmtINR(Math.abs(profitLoss))}</div>
          </div>

          <div className="sm-card" data-testid="pnl-makeup">
            <div className="sm-card-h">
              <div><h2>Makeup payments received</h2><div className="sm-small sm-muted">In this date range. For reference only, not counted in salon profit. Click a booking ID to open it.</div></div>
              <b style={{ fontFamily: 'var(--f-display)', fontSize: '1.15rem' }}>{fmtINR(makeupTotal)}</b>
            </div>
            {makeupRows.length === 0 ? <div className="sm-small sm-muted">No makeup payments in this period.</div> : (
              <div className="sm-tbl">
                <table>
                  <thead><tr><th>Booking ID</th><th>Client</th><th>Received on</th><th>Type</th><th>Mode</th><th>Collected by</th><th className="r">Amount</th></tr></thead>
                  <tbody>
                    {makeupRows.map((r, i) => (
                      <tr key={i}>
                        <td className="nw"><button className="sm-link num" onClick={() => openBooking(r.m.id)}>{r.m.bookingId || 'Open'}</button></td>
                        <td className="nw">{r.m.clientName}</td><td className="nw">{fmtDate(r.p.date)}</td><td className="nw">{r.p.type}</td><td className="nw">{r.p.mode || '—'}</td><td className="nw">{r.p.collectedBy || '—'}</td>
                        <td className="r nw num">{fmtINR(r.p.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/* ---------------- expenses ---------------- */
function ExpensesView({ ctx }) {
  const { expenses, saveExpenses, notify } = ctx;
  const [modal, setModal] = useState(null);
  const [fromDate, setFromDate] = useState(() => { const d = new Date(); d.setDate(1); return localDateStr(d); });
  const [toDate, setToDate] = useState(todayISO());

  const inRange = expenses.filter(e => e.date >= fromDate && e.date <= toDate);
  const sorted = [...inRange].sort((a, b) => b.date.localeCompare(a.date));
  const total = inRange.reduce((s, e) => s + (e.amount || 0), 0);
  const byCategory = {};
  inRange.forEach(e => { byCategory[e.category] = (byCategory[e.category] || 0) + (e.amount || 0); });
  const topCategories = Object.entries(byCategory).sort((a, b) => b[1] - a[1]).slice(0, 4);

  const exportCSV = () => {
    if (!sorted.length) { notify('No expenses in this date range'); return; }
    const rows = sorted.map(e => ({ Date: fmtDate(e.date), Category: e.category, Amount: e.amount, 'Payment Mode': e.mode, Recipient: e.recipient, Description: e.description }));
    downloadText(`expenses-${fromDate}-to-${toDate}.csv`, toCSV(rows), 'text/csv');
  };

  return (
    <div>
      <SectionHeader title="Expenses" action={<button onClick={() => setModal('new')} className="bg-amber-700 hover:bg-amber-800 text-white text-sm px-3 py-2 rounded-md">+ New Expense</button>} />
      <div className="flex flex-wrap items-end gap-3 mb-4">
        <Field label="From"><input type="date" className={inputCls} value={fromDate} onChange={e => setFromDate(e.target.value)} /></Field>
        <Field label="To"><input type="date" className={inputCls} value={toDate} onChange={e => setToDate(e.target.value)} /></Field>
        <button onClick={exportCSV} className="text-sm px-3 py-2 rounded-md border border-stone-300 text-stone-600 h-10">Export CSV</button>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
        <StatCard label="Total in Range" value={fmtINR(total)} tone="accent" />
        {topCategories.map(([cat, amt]) => <StatCard key={cat} label={cat} value={fmtINR(amt)} />)}
      </div>
      {sorted.length === 0 ? <EmptyState title="No expenses in this range" sub="Log rent, utilities, supplies, and other costs to track them here." /> : (
        <div className="bg-white rounded-lg border border-stone-200 overflow-hidden overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-stone-400 uppercase tracking-wide border-b border-stone-200">
              <th className="px-4 py-2 font-medium">Date</th><th className="px-4 py-2 font-medium">Category</th><th className="px-4 py-2 font-medium text-right">Amount</th>
              <th className="px-4 py-2 font-medium">Payment Mode</th><th className="px-4 py-2 font-medium">Recipient</th><th className="px-4 py-2 font-medium">Description</th>
            </tr></thead>
            <tbody className="divide-y divide-dotted divide-stone-200">
              {sorted.map(e => (
                <tr key={e.id} className="hover:bg-stone-50 cursor-pointer" onClick={() => setModal(e)}>
                  <td className="px-4 py-2 text-stone-600 whitespace-nowrap">{fmtDate(e.date)}</td>
                  <td className="px-4 py-2 text-stone-800 font-medium whitespace-nowrap">{e.category}</td>
                  <td className="px-4 py-2 text-right text-stone-800 whitespace-nowrap">{fmtINR(e.amount)}</td>
                  <td className="px-4 py-2 text-stone-600 whitespace-nowrap">{e.mode}</td>
                  <td className="px-4 py-2 text-stone-600 whitespace-nowrap">{e.recipient}</td>
                  <td className="px-4 py-2 text-stone-500">{e.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {modal && <ExpenseForm ctx={ctx} expense={modal === 'new' ? null : modal} onClose={() => setModal(null)} />}
    </div>
  );
}

function ExpenseForm({ ctx, expense, onClose }) {
  const { expenses, saveExpenses, notify } = ctx;
  const isNew = !expense;
  const [date, setDate] = useState(expense ? expense.date : todayISO());
  const [category, setCategory] = useState(expense ? expense.category : '');
  const [amount, setAmount] = useState(expense ? expense.amount : '');
  const [mode, setMode] = useState(expense ? expense.mode : '');
  const [recipient, setRecipient] = useState(expense ? expense.recipient : '');
  const [description, setDescription] = useState(expense ? expense.description : '');

  const submit = () => {
    if (!category.trim()) { notify('Enter a category'); return; }
    if (!amount || Number(amount) <= 0) { notify('Enter an amount'); return; }
    const record = { id: expense ? expense.id : uid(), date, category: category.trim(), amount: Number(amount), mode: mode.trim(), recipient: recipient.trim(), description: description.trim() };
    if (isNew) saveExpenses([...expenses, record]);
    else saveExpenses(expenses.map(e => e.id === record.id ? record : e));
    notify(isNew ? 'Expense added' : 'Expense updated');
    onClose();
  };
  const remove = () => {
    if (!window.confirm('Delete this expense?')) return;
    saveExpenses(expenses.filter(e => e.id !== expense.id));
    notify('Expense deleted');
    onClose();
  };

  return (
    <Modal title={isNew ? 'New Expense' : 'Edit Expense'} onClose={onClose}>
      <div className="grid grid-cols-2 gap-x-4">
        <Field label="Date"><input type="date" className={inputCls} value={date} onChange={e => setDate(e.target.value)} /></Field>
        <Field label="Category"><input className={inputCls} value={category} onChange={e => setCategory(e.target.value)} placeholder="e.g. Rent, Utilities, Supplies" /></Field>
      </div>
      <div className="grid grid-cols-2 gap-x-4">
        <Field label="Amount Paid (₹)"><input type="number" min="0" className={inputCls} value={amount} onChange={e => setAmount(e.target.value)} /></Field>
        <Field label="Mode of Payment"><input className={inputCls} value={mode} onChange={e => setMode(e.target.value)} placeholder="e.g. Cash, UPI, Bank Transfer" /></Field>
      </div>
      <Field label="Recipient Name"><input className={inputCls} value={recipient} onChange={e => setRecipient(e.target.value)} /></Field>
      <Field label="Description"><textarea className={inputCls} rows={2} value={description} onChange={e => setDescription(e.target.value)} /></Field>
      <div className="flex justify-between mt-5 pt-4 border-t border-stone-200">
        <div>{!isNew && <button onClick={remove} className="text-red-600 text-sm">Delete</button>}</div>
        <div className="flex gap-2">
          <button onClick={onClose} className="px-4 py-2 text-sm rounded-md border border-stone-300 text-stone-600">Cancel</button>
          <button onClick={submit} className="px-4 py-2 text-sm rounded-md bg-amber-700 text-white">Save</button>
        </div>
      </div>
    </Modal>
  );
}

/* ---------------- payroll: OT & incentives ---------------- */
function PayrollView({ ctx }) {
  const { staff, bills, payrollRecords, savePayrollRecords, notify, servicesById } = ctx;
  const [selectedStaff, setSelectedStaff] = useState(staff.length ? staff[0].id : '');
  const [date, setDate] = useState(todayISO());
  const [clockIn, setClockIn] = useState('10:00');
  const [clockOut, setClockOut] = useState('19:00');
  const [fromDate, setFromDate] = useState(() => { const d = new Date(); d.setDate(1); return localDateStr(d); });
  const [toDate, setToDate] = useState(todayISO());

  if (staff.length === 0) {
    return (
      <div>
        <SectionHeader title="OT & Incentives" />
        <EmptyState title="Add staff first" sub="Daily Target and Incentive % are set per staff member under Staff." />
      </div>
    );
  }

  const person = staff.find(s => s.id === selectedStaff) || staff[0];
  const minutesWorked = diffMinutes(clockIn, clockOut) || 0;
  const { otMinutes, otPay } = calcOT(minutesWorked);
  const grossSales = staffGrossSalesForDate(bills, person.id, date);
  const netSales = staffNetSalesForDate(bills, person.id, date);
  const weekend = isWeekendDate(date);
  const target = staffTargetForDate(person, date);
  const targetMet = netSales >= target;
  const incentive = calcIncentive(netSales, target, person.incentivePercent);
  const combos = staffCombosForDate(bills, person.id, date, servicesById);
  const comboIncentive = calcComboIncentive(targetMet, combos);
  const alreadySaved = payrollRecords.find(r => r.staffId === person.id && r.date === date);

  const saveRecord = () => {
    const record = {
      id: alreadySaved ? alreadySaved.id : uid(), staffId: person.id, date, clockIn, clockOut,
      minutesWorked, otMinutes, otPay, dailyGrossSales: grossSales, dailyNetSales: netSales, dailyTarget: target, targetType: weekend ? 'Weekend' : 'Weekday',
      incentivePercent: person.incentivePercent || 0, incentivePay: incentive, comboCount: combos.length, comboIncentive,
    };
    if (alreadySaved) savePayrollRecords(payrollRecords.map(r => r.id === record.id ? record : r));
    else savePayrollRecords([...payrollRecords, record]);
    notify(`Payroll saved for ${person.name} — ${fmtDate(date)}`);
  };

  const historyRows = payrollRecords
    .filter(r => r.date >= fromDate && r.date <= toDate)
    .sort((a, b) => b.date.localeCompare(a.date));
  const staffById2 = {}; staff.forEach(s => { staffById2[s.id] = s; });

  const exportCSV = () => {
    if (!historyRows.length) { notify('No saved payroll records in this range'); return; }
    const rows = historyRows.map(r => ({
      Date: fmtDate(r.date), Staff: staffById2[r.staffId] ? staffById2[r.staffId].name : 'Unknown',
      'Clock In': r.clockIn, 'Clock Out': r.clockOut, 'OT Minutes': r.otMinutes, 'OT Pay': r.otPay,
      'Net Sales': r.dailyNetSales.toFixed(0), 'Daily Target': r.dailyTarget, 'Target Type': r.targetType || '', 'Incentive Pay': r.incentivePay,
      'Combos': r.comboCount || 0, 'Combo Incentive': r.comboIncentive || 0,
      'Total OT + Incentive': r.otPay + r.incentivePay + (r.comboIncentive || 0),
    }));
    downloadText(`payroll-${fromDate}-to-${toDate}.csv`, toCSV(rows), 'text/csv');
  };

  return (
    <div>
      <SectionHeader title="OT & Incentives" />
      <div className="text-xs text-stone-400 mb-4">OT: ₹50/hour beyond a 9-hour day, prorated by the minute, only once overtime reaches 30 minutes. Net Sales: that day's sales by the staff member minus GST (Gross − 4.7%, same as Reports). Incentive: their % of Net Sales when Net Sales meet the day's target (weekday target Mon–Fri, weekend target Sat–Sun). Combo incentive: the fixed amount set on each Combo service, paid only on days the target is missed.</div>

      <div className="bg-white rounded-lg border border-stone-200 p-4 mb-6">
        <div className="text-sm font-medium text-stone-700 mb-3">Daily Calculator</div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-x-4">
          <Field label="Staff">
            <select className={inputCls} value={selectedStaff} onChange={e => setSelectedStaff(e.target.value)}>
              {staff.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Date"><input type="date" className={inputCls} value={date} onChange={e => setDate(e.target.value)} /></Field>
          <Field label="Clock In"><input type="time" className={inputCls} value={clockIn} onChange={e => setClockIn(e.target.value)} /></Field>
          <Field label="Clock Out"><input type="time" className={inputCls} value={clockOut} onChange={e => setClockOut(e.target.value)} /></Field>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4">
          <StatCard label="Hours Worked" value={(minutesWorked / 60).toFixed(1) + 'h'} />
          <StatCard label="OT Pay" value={fmtINR(otPay)} tone="accent" />
          <StatCard label={`Net Sales (${fmtDate(date)})`} value={fmtINR(netSales)} sub={`Gross ${fmtINR(grossSales)} − GST ${fmtINR(grossSales - netSales)}`} />
          <StatCard label="Incentive Earned" value={fmtINR(incentive)} tone={incentive > 0 ? 'good' : 'default'} sub={target ? `${weekend ? 'Weekend' : 'Weekday'} target: ${fmtINR(target)} · ${targetMet ? 'met' : 'missed'}` : 'No daily target set'} />
        </div>
        <div className="sm-card mt-3" style={{ boxShadow: 'none' }} data-testid="combo-panel">
          <div className="sm-sum"><span>Combo services done</span><b>{combos.length}</b></div>
          {combos.map((c, i) => <div key={i} className="sm-sum sm-small"><span className="sm-muted">{c.name}{c.invoiceNumber ? ` · ${c.invoiceNumber}` : ''}</span><span>{fmtINR(c.amount)}</span></div>)}
          <div className="sm-sum"><span>Combo incentive {combos.length > 0 && targetMet ? <span className="sm-muted sm-small">(not paid: target met, % incentive applies)</span> : null}</span><b data-testid="combo-incentive">{fmtINR(comboIncentive)}</b></div>
        </div>
        <div className="mt-4 pt-4 border-t border-stone-200 flex items-center justify-between flex-wrap gap-2">
          <span className="text-sm font-medium text-stone-700">Total OT + Incentive for {person.name} on {fmtDate(date)}</span>
          <div className="flex items-center gap-3">
            <span className="text-xl font-medium text-amber-700" style={displayFont}>{fmtINR(otPay + incentive + comboIncentive)}</span>
            <button onClick={saveRecord} className="text-sm px-4 py-2 rounded-md bg-amber-700 text-white">{alreadySaved ? 'Update Saved Record' : 'Save to Payroll'}</button>
          </div>
        </div>
      </div>

      <div className="flex items-end justify-between flex-wrap gap-3 mb-3">
        <div className="text-sm font-medium text-stone-700">Saved Payroll History</div>
        <div className="flex items-end gap-2">
          <Field label="From"><input type="date" className={inputCls} value={fromDate} onChange={e => setFromDate(e.target.value)} /></Field>
          <Field label="To"><input type="date" className={inputCls} value={toDate} onChange={e => setToDate(e.target.value)} /></Field>
          <button onClick={exportCSV} className="text-sm px-3 py-2 rounded-md border border-stone-300 text-stone-600 h-10">Export CSV</button>
        </div>
      </div>
      {historyRows.length === 0 ? <EmptyState title="No saved payroll records in this range" sub="Use the calculator above and click Save to Payroll." /> : (
        <div className="bg-white rounded-lg border border-stone-200 overflow-hidden overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-stone-400 uppercase tracking-wide border-b border-stone-200">
              <th className="px-4 py-2 font-medium">Date</th><th className="px-4 py-2 font-medium">Staff</th><th className="px-4 py-2 font-medium text-right">OT Pay</th>
              <th className="px-4 py-2 font-medium text-right">Net Sales</th><th className="px-4 py-2 font-medium text-right">Incentive</th><th className="px-4 py-2 font-medium text-right">Combo</th><th className="px-4 py-2 font-medium text-right">Total</th>
            </tr></thead>
            <tbody className="divide-y divide-dotted divide-stone-200">
              {historyRows.map(r => (
                <tr key={r.id}>
                  <td className="px-4 py-2 text-stone-600 whitespace-nowrap">{fmtDate(r.date)}</td>
                  <td className="px-4 py-2 text-stone-800 font-medium whitespace-nowrap">{staffById2[r.staffId] ? staffById2[r.staffId].name : 'Unknown'}</td>
                  <td className="px-4 py-2 text-right text-stone-600">{fmtINR(r.otPay)}</td>
                  <td className="px-4 py-2 text-right text-stone-600">{fmtINR(r.dailyNetSales)}</td>
                  <td className="px-4 py-2 text-right text-stone-600">{fmtINR(r.incentivePay)}</td>
                  <td className="px-4 py-2 text-right text-stone-600">{fmtINR(r.comboIncentive || 0)}</td>
                  <td className="px-4 py-2 text-right font-medium text-stone-800">{fmtINR(r.otPay + r.incentivePay + (r.comboIncentive || 0))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ---------------- outreach ---------------- */
function OutreachView({ ctx }) {
  const { customers, bills, settings, offerCodes, saveOfferCodes, outreachLog, saveOutreachLog, notify } = ctx;
  const inactiveList = computeInactive(customers, bills, settings.inactiveDays);
  const birthdayList = computeBirthdays(customers, settings.birthdayWindowDays);

  const findCode = (customerId, type) => offerCodes.find(o => o.customerId === customerId && o.type === type && !o.used);

  const sendMessage = (customer, type) => {
    let codeEntry = findCode(customer.id, type);
    if (!codeEntry) {
      codeEntry = { id: uid(), code: generateCode(type === 'inactive' ? 'BACK' : 'BDAY'), type, customerId: customer.id, discountPercent: type === 'inactive' ? 15 : 20, createdDate: nowISO(), used: false };
      saveOfferCodes([...offerCodes, codeEntry]);
    }
    const msg = type === 'inactive'
      ? inactiveMessage(settings.salonName, customer.name, codeEntry.code, codeEntry.discountPercent)
      : birthdayMessage(settings.salonName, customer.name, codeEntry.code, codeEntry.discountPercent);
    window.open(waLink(customer.phone, msg), '_blank');
    saveOutreachLog([...outreachLog, { id: uid(), customerId: customer.id, type, date: nowISO(), code: codeEntry.code }]);
    notify('WhatsApp opened — review and hit send');
  };

  return (
    <div>
      <SectionHeader title="Outreach" />
      <div className="bg-white rounded-lg border border-stone-200 p-4 mb-6">
        <div className="text-sm font-medium text-stone-700 mb-3">Inactive Customers ({inactiveList.length}) — no visit in {settings.inactiveDays}+ days</div>
        {inactiveList.length === 0 ? <div className="text-sm text-stone-400">Everyone's been in recently. Nice work.</div> : (
          <div className="divide-y divide-dotted divide-stone-200">
            {inactiveList.map(c => (
              <div key={c.id} className="flex items-center justify-between py-2 gap-2">
                <div>
                  <div className="text-sm font-medium text-stone-800">{c.name}</div>
                  <div className="text-xs text-stone-400">{c.phone || 'No phone on file'} · {c.daysSince} days inactive</div>
                </div>
                <button disabled={!c.phone} onClick={() => sendMessage(c, 'inactive')} className="text-xs px-3 py-1.5 rounded-md bg-amber-700 text-white disabled:opacity-40 whitespace-nowrap">Send Offer</button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="bg-white rounded-lg border border-stone-200 p-4">
        <div className="text-sm font-medium text-stone-700 mb-3">Upcoming Birthdays ({birthdayList.length}) — next {settings.birthdayWindowDays} days</div>
        {birthdayList.length === 0 ? <div className="text-sm text-stone-400">No birthdays coming up in this window.</div> : (
          <div className="divide-y divide-dotted divide-stone-200">
            {birthdayList.map(c => (
              <div key={c.id} className="flex items-center justify-between py-2 gap-2">
                <div>
                  <div className="text-sm font-medium text-stone-800">{c.name}</div>
                  <div className="text-xs text-stone-400">{c.phone || 'No phone on file'} · {c.daysAway === 0 ? 'Today!' : `in ${c.daysAway} days`}</div>
                </div>
                <button disabled={!c.phone} onClick={() => sendMessage(c, 'birthday')} className="text-xs px-3 py-1.5 rounded-md bg-rose-600 text-white disabled:opacity-40 whitespace-nowrap">Send Wish</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------------- reports ---------------- */
function DateRangeControls({ fromDate, toDate, setFromDate, setToDate }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm no-print mb-4">
      <span className="text-stone-500">From</span>
      <input type="date" className="border border-stone-300 rounded-md px-2 py-1 text-sm" value={fromDate} onChange={e => setFromDate(e.target.value)} />
      <span className="text-stone-500">To</span>
      <input type="date" className="border border-stone-300 rounded-md px-2 py-1 text-sm" value={toDate} onChange={e => setToDate(e.target.value)} />
    </div>
  );
}

function ReportsView({ ctx }) {
  const { bills, staff, services, customers, enquiries, appointments, servicesById, staffById, customersById } = ctx;
  const [subTab, setSubTab] = useState('sales');
  const [fromDate, setFromDate] = useState(() => { const d = new Date(); return localDateStr(new Date(d.getFullYear(), d.getMonth(), 1)); });
  const [toDate, setToDate] = useState(todayISO());
  const [expandedService, setExpandedService] = useState(null);
  const [billModal, setBillModal] = useState(null);

  const billsInRange = bills.filter(b => inDateRange(b.date, fromDate, toDate));
  const rangeLabel = `${fmtDate(fromDate)} – ${fmtDate(toDate)}`;

  // ---- Funnel: Enquiry -> Appointment -> Bill ----
  // No explicit link exists between these three entities, so this matches by
  // normalized phone number -- the best available signal without a schema change.
  const enquiriesInRange = enquiries.filter(e => inDateRange(e.date, fromDate, toDate));
  const enquiryPhones = [...new Set(enquiriesInRange.map(e => normalizePhone(e.phone)).filter(Boolean))];
  const appointmentPhoneSet = new Set(appointments.map(a => normalizePhone(a.phone)).filter(Boolean));
  const customerPhoneById = {}; customers.forEach(c => { customerPhoneById[c.id] = normalizePhone(c.phone); });
  const billedPhoneSet = new Set(bills.map(b => customerPhoneById[b.customerId]).filter(Boolean));
  const funnelEnquiries = enquiryPhones.length;
  const funnelAppointments = enquiryPhones.filter(p => appointmentPhoneSet.has(p)).length;
  const funnelBills = enquiryPhones.filter(p => billedPhoneSet.has(p)).length;

  // ---- No-Show & Cancellation Analytics (by Appointments' Source) ----
  const APPT_SOURCES = ['In-Salon', 'JustDial', 'Phone', 'Whatsapp', 'Instagram'];
  const noShowRows = APPT_SOURCES.map(source => {
    const forSource = appointments.filter(a => a.source === source);
    const total = forSource.length;
    const noShow = forSource.filter(a => a.status === 'No-show').length;
    const cancelled = forSource.filter(a => a.status === 'Cancelled').length;
    return { source, total, noShow, cancelled, noShowPct: total ? (noShow / total * 100) : 0, cancelPct: total ? (cancelled / total * 100) : 0 };
  }).filter(r => r.total > 0);

  // ---- 8.1 Total Sales Report ----
  const serviceAmountTotal = billsInRange.reduce((s, b) => s + (b.total || 0), 0);
  const productAmountTotal = billsInRange.reduce((s, b) => s + billProductSales(b), 0);
  // v17: makeup money is no longer part of salon sales; shown separately from the bookings' payment ledger
  const makeupAdvanceTotal = (ctx.makeupBookings || []).map(normalizeMakeup).reduce((s, m) => s + m.payments.filter(p => p.date && inDateRange(p.date, fromDate, toDate)).reduce((a, p) => a + (Number(p.amount) || 0), 0), 0);
  const grossSalesTotal = serviceAmountTotal + productAmountTotal;
  const netSalesTotal = grossSalesTotal * NET_FROM_GROSS_FACTOR;
  const exportSalesCSV = () => {
    downloadText(`total-sales-${fromDate}-to-${toDate}.csv`, toCSV([{
      'From': fromDate, 'To': toDate, 'Service Amount': serviceAmountTotal.toFixed(0), 'Product Amount': productAmountTotal.toFixed(0),
      'Makeup Received (not in salon sales)': makeupAdvanceTotal.toFixed(0), 'Gross Sale (incl. GST)': grossSalesTotal.toFixed(0), 'Net Sale (excl. GST)': netSalesTotal.toFixed(0),
    }]), 'text/csv');
  };

  // ---- 8.2 Bill Summary Report ----
  // ---- Product Sales: date-wise, from real retail product sales on bills ----
  const productSalesRows = useMemo(() => {
    const stockProductNameByKey = {};
    (ctx.stockEntries || []).forEach(entry => {
      (entry.products || []).forEach(prod => {
        stockProductNameByKey[`${entry.id}::${prod.id}`] = prod.product;
      });
    });
    const rows = [];
    billsInRange.forEach(b => {
      (b.retailProducts || []).forEach(rp => {
        const name = stockProductNameByKey[`${rp.stockEntryId}::${rp.productLineId}`] || 'Deleted Product';
        const qty = rp.quantity || 0;
        const saleValue = (rp.salePrice || 0) * qty;
        const margin = ((rp.salePrice || 0) - (rp.landingPrice || 0)) * qty;
        rows.push({ date: b.date, invoiceNumber: b.invoiceNumber, product: name, quantity: qty, saleValue, margin });
      });
    });
    return rows.sort((a, b) => new Date(b.date) - new Date(a.date));
  }, [billsInRange, ctx.stockEntries]);
  const productSalesTotals = productSalesRows.reduce((acc, r) => ({
    quantity: acc.quantity + r.quantity, saleValue: acc.saleValue + r.saleValue, margin: acc.margin + r.margin,
  }), { quantity: 0, saleValue: 0, margin: 0 });
  const exportProductSalesCSV = () => {
    const rows = productSalesRows.map(r => ({
      Date: fmtDate(r.date), 'Invoice #': r.invoiceNumber || '—', Product: r.product,
      Quantity: r.quantity, 'Sale Value': r.saleValue.toFixed(0), Margin: r.margin.toFixed(0),
    }));
    downloadText(`product-sales-${fromDate}-to-${toDate}.csv`, toCSV(rows), 'text/csv');
  };

  const billSummaryRows = [...billsInRange].sort((a, b) => new Date(b.date) - new Date(a.date)).map(b => {
    const distinctStaffNames = [...new Set((b.items || []).map(it => { const sid = itemStaffId(it, b); return staffById[sid] ? staffById[sid].name : null; }).filter(Boolean))];
    return {
      invoiceNumber: b.invoiceNumber || '—',
      customer: customersById[b.customerId] ? customersById[b.customerId].name : 'Deleted',
      phone: customersById[b.customerId] ? customersById[b.customerId].phone : '',
      staffName: distinctStaffNames.length ? distinctStaffNames.join(', ') : 'Deleted',
      gross: billGross(b), net: billNet(b), date: b.date,
      servicesText: b.items.map(it => (servicesById[it.serviceId] ? servicesById[it.serviceId].name : 'Service')).join(', '),
      paymentMode: billPaymentSummary(b),
      billRef: b,
    };
  });
  const exportBillSummaryCSV = () => {
    const rows = billSummaryRows.map(r => ({
      'Invoice #': r.invoiceNumber, Customer: r.customer, Contact: r.phone, 'Service Provider': r.staffName,
      'Gross (incl. GST)': r.gross.toFixed(0), 'Net (excl. GST)': r.net.toFixed(0), Date: fmtDate(r.date), Services: r.servicesText, Payment: r.paymentMode,
    }));
    downloadText(`bill-summary-${fromDate}-to-${toDate}.csv`, toCSV(rows), 'text/csv');
  };

  // ---- 9. Service Provider Report ----
  const rangeStart = new Date(fromDate); rangeStart.setHours(0, 0, 0, 0);
  const rangeEnd = new Date(toDate); rangeEnd.setHours(23, 59, 59, 999);
  const staffRows = staff.map(s => {
    const m = computeStaffMetrics(bills, s.id, rangeStart, rangeEnd, servicesById);
    // Bill-level extras (Product Amount, Makeup Advance) aren't tied to a specific service/staff,
    // so attribute them once per bill to that bill's primary (first item's) staff -- avoids double-
    // counting the same rupees against two different staff when a bill is split across services.
    let extras = 0, productSale = 0;
    billsInRange.forEach(b => {
      if (!b.items || !b.items.length) return;
      if (itemStaffId(b.items[0], b) !== s.id) return;
      extras += billProductSales(b);
      productSale += (b.productAmount || 0);
    });
    const gross = m.revenue + extras;
    const net = gross * NET_FROM_GROSS_FACTOR;
    const target = prorateTarget(s.monthlyTarget, fromDate, toDate);
    const achievedPct = target > 0 ? (gross / target * 100) : null;
    return { staff: s, ...m, gross, net, productSale, target, achievedPct };
  });
  const exportServiceProviderCSV = () => {
    const rows = staffRows.map(r => ({
      Staff: r.staff.name, Target: r.target.toFixed(0), Achieved: r.gross.toFixed(0),
      'Achieved %': r.achievedPct === null ? 'No target set' : r.achievedPct.toFixed(1),
      'Gross Sales': r.gross.toFixed(0), 'Net Sales': r.net.toFixed(0), 'Product Sale': r.productSale.toFixed(0),
      'Clients Attended': r.uniqueCustomers, ABV: r.abv.toFixed(0),
    }));
    downloadText(`service-provider-${fromDate}-to-${toDate}.csv`, toCSV(rows), 'text/csv');
  };

  // ---- 11. Service Performance + premium customer drill-down ----
  const serviceStats = computeServiceStats(bills, services);
  const maxServiceRevenue = Math.max(1, ...serviceStats.map(s => s.revenue));
  const customersForService = (serviceId) => bills.flatMap(b => b.items
    .filter(it => it.serviceId === serviceId)
    .map(it => ({
      name: customersById[b.customerId] ? customersById[b.customerId].name : 'Deleted',
      phone: customersById[b.customerId] ? customersById[b.customerId].phone : '',
      date: b.date,
    })))
    .sort((a, b) => new Date(b.date) - new Date(a.date));

  // ---- 10. Customer Report (age + gender) ----
  const ageStats = computeAgeBracketStats(bills, customers, servicesById);
  const eligibleAge = ageStats.filter(a => a.bracket !== 'Unknown' && a.bills > 0);
  const opportunity = eligibleAge.length ? eligibleAge.reduce((a, b) => a.premiumPct <= b.premiumPct ? a : b) : null;
  const genderStats = computeGenderStats(bills, customers);
  const customerRows = customers.map(c => ({ name: c.name, phone: c.phone, age: getAge(c.dob), gender: c.gender || 'Unknown' }));
  const exportCustomerReportCSV = () => {
    const rows = customerRows.map(r => ({ Name: r.name, Contact: r.phone, Age: r.age === null ? '' : r.age, Gender: r.gender }));
    downloadText('customer-report.csv', toCSV(rows), 'text/csv');
  };

  const REPORT_TABS = [
    { key: 'sales', label: 'Total Sales' },
    { key: 'bills', label: 'Bill Summary' },
    { key: 'staff', label: 'Service Provider' },
    { key: 'services', label: 'Service Performance' },
    { key: 'customers', label: 'Customer Report' },
    { key: 'products', label: 'Product Sales' },
    { key: 'funnel', label: 'Enquiry→Bill Funnel' },
    { key: 'noshow', label: 'No-Show Analytics' },
  ];

  return (
    <div>
      <SectionHeader title="Reports" />
      <div className="flex gap-2 mb-3 no-print flex-wrap">
        {REPORT_TABS.map(t => (
          <button key={t.key} onClick={() => setSubTab(t.key)} className={`text-sm px-3 py-1.5 rounded-full ${subTab === t.key ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600'}`}>{t.label}</button>
        ))}
      </div>

      {(subTab === 'sales' || subTab === 'bills' || subTab === 'staff') && (
        <DateRangeControls fromDate={fromDate} toDate={toDate} setFromDate={setFromDate} setToDate={setToDate} />
      )}

      {subTab === 'sales' && (
        <div>
          <div className="mb-3 text-sm text-stone-600">{rangeLabel}</div>
          <div className="flex justify-end mb-3 no-print gap-2">
            <button onClick={exportSalesCSV} className="text-xs px-3 py-1.5 rounded-md border border-stone-300 text-stone-600">Export CSV</button>
            <button onClick={() => window.print()} className="text-xs px-3 py-1.5 rounded-md border border-stone-300 text-stone-600">Print</button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <StatCard label="Service Amount" value={fmtINR(serviceAmountTotal)} />
            <StatCard label="Product Sales" value={fmtINR(productAmountTotal)} sub="untracked + retail products sold" />
            <StatCard label="Makeup Received" value={fmtINR(makeupAdvanceTotal)} sub="separate, not in salon sales" />
            <StatCard label="Gross Sale (incl. GST)" value={fmtINR(grossSalesTotal)} tone="accent" />
            <StatCard label="Net Sale (excl. GST)" value={fmtINR(netSalesTotal)} />
          </div>
          <div className="text-xs text-stone-400 mt-3">GST applied at 5%. Net sale = Gross sale − 4.7% of Gross sale, per your salon's calculation.</div>
        </div>
      )}

      {subTab === 'bills' && (
        <div>
          <div className="mb-3 text-sm text-stone-600">{rangeLabel} · {billSummaryRows.length} bill{billSummaryRows.length === 1 ? '' : 's'}</div>
          <div className="flex justify-end mb-3 no-print gap-2">
            <button onClick={exportBillSummaryCSV} className="text-xs px-3 py-1.5 rounded-md border border-stone-300 text-stone-600">Export CSV</button>
            <button onClick={() => window.print()} className="text-xs px-3 py-1.5 rounded-md border border-stone-300 text-stone-600">Print</button>
          </div>
          {billSummaryRows.length === 0 ? <EmptyState title="No bills in this date range" /> : (
            <div className="bg-white rounded-lg border border-stone-200 overflow-hidden overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-stone-400 uppercase tracking-wide border-b border-stone-200">
                  <th className="px-4 py-2 font-medium">Invoice #</th><th className="px-4 py-2 font-medium">Customer</th><th className="px-4 py-2 font-medium">Contact</th>
                  <th className="px-4 py-2 font-medium">Service Provider</th><th className="px-4 py-2 font-medium text-right">Gross</th><th className="px-4 py-2 font-medium text-right">Net</th>
                  <th className="px-4 py-2 font-medium">Date</th><th className="px-4 py-2 font-medium">Service</th><th className="px-4 py-2 font-medium">Payment</th>
                </tr></thead>
                <tbody className="divide-y divide-dotted divide-stone-200">
                  {billSummaryRows.map((r, i) => (
                    <tr key={i} className="hover:bg-stone-50 cursor-pointer" onClick={() => setBillModal(r.billRef)}>
                      <td className="px-4 py-2 font-mono text-xs text-stone-500 whitespace-nowrap">{r.invoiceNumber}</td>
                      <td className="px-4 py-2 text-stone-800 font-medium whitespace-nowrap">{r.customer}</td>
                      <td className="px-4 py-2 text-stone-500 whitespace-nowrap">{r.phone}</td>
                      <td className="px-4 py-2 text-stone-600 whitespace-nowrap">{r.staffName}</td>
                      <td className="px-4 py-2 text-right font-medium text-stone-800 whitespace-nowrap">{fmtINR(r.gross)}</td>
                      <td className="px-4 py-2 text-right text-stone-600 whitespace-nowrap">{fmtINR(r.net)}</td>
                      <td className="px-4 py-2 text-stone-600 whitespace-nowrap">{fmtDate(r.date)}</td>
                      <td className="px-4 py-2 text-stone-600">{r.servicesText}</td>
                      <td className="px-4 py-2 text-stone-500 whitespace-nowrap">{r.paymentMode}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="text-xs text-stone-400 mt-3">Click any row to edit or delete that bill.</div>
        </div>
      )}
      {billModal && <BillForm ctx={ctx} bill={billModal} onClose={() => setBillModal(null)} />}

      {subTab === 'staff' && (
        <div>
          <div className="mb-3 text-sm text-stone-600">{rangeLabel}</div>
          <div className="flex justify-end mb-3 no-print gap-2">
            <button onClick={exportServiceProviderCSV} className="text-xs px-3 py-1.5 rounded-md border border-stone-300 text-stone-600">Export CSV</button>
            <button onClick={() => window.print()} className="text-xs px-3 py-1.5 rounded-md border border-stone-300 text-stone-600">Print</button>
          </div>
          {staffRows.length === 0 ? <EmptyState title="No staff to report on" /> : (
            <div className="bg-white rounded-lg border border-stone-200 overflow-hidden overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-stone-400 uppercase tracking-wide border-b border-stone-200">
                  <th className="px-4 py-2 font-medium">Staff</th><th className="px-4 py-2 font-medium text-right">Target</th><th className="px-4 py-2 font-medium text-right">Achieved</th>
                  <th className="px-4 py-2 font-medium text-right">Achieved %</th><th className="px-4 py-2 font-medium text-right">Gross</th><th className="px-4 py-2 font-medium text-right">Net</th>
                  <th className="px-4 py-2 font-medium text-right">Product Sale</th><th className="px-4 py-2 font-medium text-right">Clients</th><th className="px-4 py-2 font-medium text-right">ABV</th>
                </tr></thead>
                <tbody className="divide-y divide-dotted divide-stone-200">
                  {staffRows.map(r => (
                    <tr key={r.staff.id}>
                      <td className="px-4 py-2 font-medium text-stone-800 whitespace-nowrap">{r.staff.name}</td>
                      <td className="px-4 py-2 text-right text-stone-600 whitespace-nowrap">{r.target > 0 ? fmtINR(r.target) : '—'}</td>
                      <td className="px-4 py-2 text-right font-medium text-stone-800 whitespace-nowrap">{fmtINR(r.gross)}</td>
                      <td className={`px-4 py-2 text-right whitespace-nowrap ${r.achievedPct !== null && r.achievedPct >= 100 ? 'text-emerald-600' : 'text-stone-600'}`}>{r.achievedPct === null ? 'No target' : r.achievedPct.toFixed(0) + '%'}</td>
                      <td className="px-4 py-2 text-right text-stone-600 whitespace-nowrap">{fmtINR(r.gross)}</td>
                      <td className="px-4 py-2 text-right text-stone-600 whitespace-nowrap">{fmtINR(r.net)}</td>
                      <td className="px-4 py-2 text-right text-stone-600 whitespace-nowrap">{fmtINR(r.productSale)}</td>
                      <td className="px-4 py-2 text-right text-stone-600">{r.uniqueCustomers}</td>
                      <td className="px-4 py-2 text-right text-stone-600 whitespace-nowrap">{fmtINR(r.abv)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="text-xs text-stone-400 mt-3">Target is the staff's Monthly Target (set in Staff → Edit) prorated to the number of days in the selected range.</div>
        </div>
      )}

      {subTab === 'services' && (
        <div className="bg-white rounded-lg border border-stone-200 divide-y divide-dotted divide-stone-200">
          {serviceStats.length === 0 ? <EmptyState title="No service data yet" /> : serviceStats.map(s => (
            <div key={s.service.id} className="px-4 py-3">
              <div className="flex items-center justify-between mb-1 cursor-pointer" onClick={() => setExpandedService(expandedService === s.service.id ? null : s.service.id)}>
                <div className="flex items-center gap-2">
                  <span className="font-medium text-stone-800 text-sm">{s.service.name}</span>
                  <Badge tone={s.service.category === 'Premium' ? 'premium' : s.service.category === 'Combo' ? 'gold' : 'default'}>{s.service.category}</Badge>
                </div>
                <span className="text-sm text-stone-600">{fmtINR(s.revenue)} · {s.count} bookings {expandedService === s.service.id ? '▲' : '▼'}</span>
              </div>
              <div className="w-full bg-stone-100 rounded-full h-1.5">
                <div className="bg-amber-600 h-1.5 rounded-full" style={{ width: `${(s.revenue / maxServiceRevenue) * 100}%` }}></div>
              </div>
              {expandedService === s.service.id && (
                <div className="mt-3 border border-stone-200 rounded-md divide-y divide-dotted divide-stone-200">
                  <div className="px-3 py-1.5 text-xs font-medium text-stone-500 bg-stone-50">Customers who took this service — useful for a premium customer list</div>
                  {customersForService(s.service.id).map((c, i) => (
                    <div key={i} className="flex justify-between px-3 py-2 text-sm">
                      <span className="text-stone-800">{c.name}</span>
                      <span className="text-stone-500">{c.phone}</span>
                      <span className="text-stone-500">{fmtDate(c.date)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {subTab === 'customers' && (
        <div>
          <div className="flex justify-end mb-3 no-print">
            <button onClick={exportCustomerReportCSV} className="text-xs px-3 py-1.5 rounded-md border border-stone-300 text-stone-600">Export CSV</button>
          </div>
          {opportunity && (
            <div className="bg-amber-50 text-amber-800 text-sm px-4 py-3 rounded-lg mb-4">
              <strong>{opportunity.bracket}</strong> has the lowest premium-service conversion ({opportunity.premiumPct.toFixed(0)}%) — an opportunity to upsell this group.
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
            <div>
              <div className="text-xs font-medium text-stone-500 mb-2">By Age Bracket</div>
              <div className="bg-white rounded-lg border border-stone-200 overflow-hidden overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-stone-400 uppercase tracking-wide border-b border-stone-200">
                    <th className="px-3 py-2 font-medium">Bracket</th><th className="px-3 py-2 font-medium text-right">Bills</th><th className="px-3 py-2 font-medium text-right">Revenue</th><th className="px-3 py-2 font-medium text-right">Premium %</th>
                  </tr></thead>
                  <tbody className="divide-y divide-dotted divide-stone-200">
                    {ageStats.map(a => (
                      <tr key={a.bracket}>
                        <td className="px-3 py-2 text-stone-800">{a.bracket}</td>
                        <td className="px-3 py-2 text-right text-stone-600">{a.bills}</td>
                        <td className="px-3 py-2 text-right font-medium text-stone-800">{fmtINR(a.revenue)}</td>
                        <td className="px-3 py-2 text-right text-stone-600">{a.premiumPct.toFixed(0)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div>
              <div className="text-xs font-medium text-stone-500 mb-2">By Gender</div>
              <div className="bg-white rounded-lg border border-stone-200 overflow-hidden overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-stone-400 uppercase tracking-wide border-b border-stone-200">
                    <th className="px-3 py-2 font-medium">Gender</th><th className="px-3 py-2 font-medium text-right">Visits</th><th className="px-3 py-2 font-medium text-right">Revenue</th>
                  </tr></thead>
                  <tbody className="divide-y divide-dotted divide-stone-200">
                    {genderStats.map(g => (
                      <tr key={g.gender}>
                        <td className="px-3 py-2 text-stone-800">{g.gender}</td>
                        <td className="px-3 py-2 text-right text-stone-600">{g.visits}</td>
                        <td className="px-3 py-2 text-right font-medium text-stone-800">{fmtINR(g.revenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          <div className="text-xs font-medium text-stone-500 mb-2">Customer List</div>
          <div className="bg-white rounded-lg border border-stone-200 overflow-hidden overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-stone-400 uppercase tracking-wide border-b border-stone-200">
                <th className="px-4 py-2 font-medium">Name</th><th className="px-4 py-2 font-medium">Contact</th><th className="px-4 py-2 font-medium text-right">Age</th><th className="px-4 py-2 font-medium">Gender</th>
              </tr></thead>
              <tbody className="divide-y divide-dotted divide-stone-200">
                {customerRows.map((r, i) => (
                  <tr key={i}>
                    <td className="px-4 py-2 text-stone-800 font-medium whitespace-nowrap">{r.name}</td>
                    <td className="px-4 py-2 text-stone-500 whitespace-nowrap">{r.phone}</td>
                    <td className="px-4 py-2 text-right text-stone-600">{r.age === null ? '—' : r.age}</td>
                    <td className="px-4 py-2 text-stone-600">{r.gender}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'products' && (
        <div>
          <div className="flex items-center justify-between mb-3">
            <div className="text-sm text-stone-600">{rangeLabel} · {productSalesRows.length} sale{productSalesRows.length === 1 ? '' : 's'}</div>
            {productSalesRows.length > 0 && <button onClick={exportProductSalesCSV} className="text-xs px-3 py-1.5 rounded-md border border-stone-300 text-stone-600 hover:bg-stone-50">Export CSV</button>}
          </div>
          {productSalesRows.length === 0 ? <EmptyState title="No tracked product sales in this range" sub="Sales recorded via Billing's Retail Products Sold section will show here." /> : (
            <>
              <div className="grid grid-cols-3 gap-3 mb-4">
                <StatCard label="Units Sold" value={productSalesTotals.quantity} />
                <StatCard label="Sale Value" value={fmtINR(productSalesTotals.saleValue)} tone="accent" />
                <StatCard label="Margin" value={fmtINR(productSalesTotals.margin)} />
              </div>
              <div className="bg-white rounded-lg border border-stone-200 overflow-hidden overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-stone-400 uppercase tracking-wide border-b border-stone-200">
                    <th className="px-4 py-2 font-medium">Date</th><th className="px-4 py-2 font-medium">Invoice #</th><th className="px-4 py-2 font-medium">Product</th>
                    <th className="px-4 py-2 font-medium text-right">Quantity</th><th className="px-4 py-2 font-medium text-right">Sale Value</th><th className="px-4 py-2 font-medium text-right">Margin</th>
                  </tr></thead>
                  <tbody className="divide-y divide-dotted divide-stone-200">
                    {productSalesRows.map((r, i) => (
                      <tr key={i}>
                        <td className="px-4 py-2 text-stone-600 whitespace-nowrap">{fmtDate(r.date)}</td>
                        <td className="px-4 py-2 text-stone-500 font-mono text-xs whitespace-nowrap">{r.invoiceNumber || '—'}</td>
                        <td className="px-4 py-2 text-stone-800 font-medium whitespace-nowrap">{r.product}</td>
                        <td className="px-4 py-2 text-right text-stone-600">{r.quantity}</td>
                        <td className="px-4 py-2 text-right text-stone-800 whitespace-nowrap">{fmtINR(r.saleValue)}</td>
                        <td className="px-4 py-2 text-right text-emerald-700 whitespace-nowrap">{fmtINR(r.margin)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <div className="text-xs text-stone-400 mt-3">Shows tracked retail products sold via Billing's Retail Products Sold section — not the general "Product Amount" field, which isn't tied to a specific product.</div>
        </div>
      )}

      {subTab === 'funnel' && (
        <div>
          <div className="text-xs text-stone-400 mb-4">Matches enquiries to appointments and bills by phone number, since these aren't directly linked records — the best available signal without changing how they're entered.</div>
          <div className="bg-white rounded-lg border border-stone-200 p-6 mb-6">
            <div className="space-y-4">
              {[
                { label: 'Enquiries', count: funnelEnquiries, tone: 'bg-stone-700' },
                { label: 'Appointments Booked', count: funnelAppointments, tone: 'bg-amber-700' },
                { label: 'Bills (Converted)', count: funnelBills, tone: 'bg-emerald-700' },
              ].map((s, i, arr) => (
                <div key={s.label}>
                  <div className="flex justify-between text-sm mb-1">
                    <span className="font-medium text-stone-700">{s.label}</span>
                    <span className="text-stone-600">{s.count}</span>
                  </div>
                  <div className="w-full bg-stone-100 rounded-full h-8">
                    <div className={`${s.tone} h-8 rounded-full flex items-center justify-end pr-3 text-white text-xs font-medium transition-all`} style={{ width: `${funnelEnquiries ? (s.count / funnelEnquiries) * 100 : 0}%`, minWidth: s.count ? '40px' : '0' }}>
                      {i > 0 && arr[i - 1].count > 0 && `${((s.count / arr[i - 1].count) * 100).toFixed(0)}%`}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            <StatCard label="Enquiry → Appointment" value={funnelEnquiries ? `${((funnelAppointments / funnelEnquiries) * 100).toFixed(0)}%` : '—'} tone="accent" />
            <StatCard label="Appointment → Bill" value={funnelAppointments ? `${((funnelBills / funnelAppointments) * 100).toFixed(0)}%` : '—'} tone="accent" />
            <StatCard label="Overall Conversion" value={funnelEnquiries ? `${((funnelBills / funnelEnquiries) * 100).toFixed(0)}%` : '—'} tone="accent" />
          </div>
        </div>
      )}

      {subTab === 'noshow' && (
        <div>
          <div className="text-xs text-stone-400 mb-4">Based on Appointments' Source and Status fields.</div>
          {noShowRows.length === 0 ? <EmptyState title="No appointment data yet" sub="No-show and cancellation rates will appear here once appointments are logged." /> : (
            <>
              {(() => {
                const worst = [...noShowRows].sort((a, b) => (b.noShowPct + b.cancelPct) - (a.noShowPct + a.cancelPct))[0];
                return worst && (worst.noShowPct + worst.cancelPct) > 0 ? (
                  <div className="bg-amber-50 text-amber-800 text-sm px-4 py-3 rounded-lg mb-4">
                    <strong>{worst.source}</strong> has the highest combined no-show + cancellation rate ({(worst.noShowPct + worst.cancelPct).toFixed(0)}%) — worth tightening confirmation follow-up for that channel.
                  </div>
                ) : null;
              })()}
              <div className="bg-white rounded-lg border border-stone-200 overflow-hidden overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-stone-400 uppercase tracking-wide border-b border-stone-200">
                    <th className="px-4 py-2 font-medium">Source</th><th className="px-4 py-2 font-medium text-right">Total</th><th className="px-4 py-2 font-medium text-right">No-Shows</th>
                    <th className="px-4 py-2 font-medium text-right">No-Show %</th><th className="px-4 py-2 font-medium text-right">Cancelled</th><th className="px-4 py-2 font-medium text-right">Cancel %</th>
                  </tr></thead>
                  <tbody className="divide-y divide-dotted divide-stone-200">
                    {noShowRows.map(r => (
                      <tr key={r.source}>
                        <td className="px-4 py-2 font-medium text-stone-800 whitespace-nowrap">{r.source}</td>
                        <td className="px-4 py-2 text-right text-stone-600">{r.total}</td>
                        <td className="px-4 py-2 text-right text-stone-600">{r.noShow}</td>
                        <td className="px-4 py-2 text-right"><Badge tone={r.noShowPct >= 25 ? 'danger' : r.noShowPct > 0 ? 'warn' : 'active'}>{r.noShowPct.toFixed(0)}%</Badge></td>
                        <td className="px-4 py-2 text-right text-stone-600">{r.cancelled}</td>
                        <td className="px-4 py-2 text-right"><Badge tone={r.cancelPct >= 15 ? 'danger' : r.cancelPct > 0 ? 'warn' : 'active'}>{r.cancelPct.toFixed(0)}%</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
function TeamAccessCard({ ctx }) {
  const { notify } = ctx;
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const addUser = async () => {
    if (!username.trim()) { notify('Enter a username'); return; }
    if (password.length < 6) { notify('Password must be at least 6 characters'); return; }
    setBusy(true);
    try {
      await apiAddUser(username.trim(), password);
      notify(`${username.trim()} can now log in`);
      setUsername(''); setPassword('');
    } catch (e) {
      notify(e.message || 'Could not add that login');
    } finally { setBusy(false); }
  };

  return (
    <div className="bg-white rounded-lg border border-stone-200 p-4 mb-6">
      <div className="text-sm font-medium text-stone-700 mb-2">Team Access</div>
      <div className="text-sm text-stone-500 mb-3">
        Everyone who logs in — you, your manager, family — sees and edits the same live data. Add a login for each person below; there's no limit.
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-x-4">
        <Field label="Username"><input className={inputCls} value={username} onChange={e => setUsername(e.target.value)} /></Field>
        <Field label="Password"><input type="password" className={inputCls} value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 6 characters" /></Field>
      </div>
      <button onClick={addUser} disabled={busy} className="text-sm px-4 py-2 rounded-md bg-amber-700 text-white disabled:opacity-50">Add Login</button>
    </div>
  );
}

/* ---------------- AI assistant ---------------- */
function AssistantView({ ctx }) {
  const { notify } = ctx;
  const [provider, setProvider] = useState('claude');
  const [claudeConfigured, setClaudeConfigured] = useState(null); // null = checking
  const [geminiConfigured, setGeminiConfigured] = useState(null);
  const [displayMessages, setDisplayMessages] = useState([]);
  const [chatHistory, setChatHistory] = useState([]); // provider-specific history shape, passed through as-is
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const scrollRef = React.useRef(null);

  useEffect(() => {
    (async () => {
      try {
        const status = await apiFetch('/api/assistant/status');
        setClaudeConfigured(!!status.claudeConfigured);
        setGeminiConfigured(!!status.geminiConfigured);
      } catch (e) {
        setClaudeConfigured(false);
        setGeminiConfigured(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [displayMessages, sending]);

  const switchProvider = (p) => {
    if (p === provider) return;
    setProvider(p);
    setChatHistory([]);       // each provider's history shape is different -- a switch starts a fresh conversation
    setDisplayMessages([]);
  };

  const send = async () => {
    const message = input.trim();
    if (!message || sending) return;
    setInput('');
    setDisplayMessages(m => [...m, { role: 'user', text: message }]);
    setSending(true);
    try {
      const res = await apiFetch('/api/assistant', { method: 'POST', body: JSON.stringify({ message, history: chatHistory, provider }) });
      setChatHistory(res.history || []);
      setDisplayMessages(m => [...m, { role: 'assistant', text: res.answer }]);
    } catch (e) {
      if (e instanceof AuthError) { notify('Session expired — please log in again'); }
      else setDisplayMessages(m => [...m, { role: 'assistant', text: `Sorry — ${e.message || 'something went wrong'}.` }]);
    } finally {
      setSending(false);
    }
  };

  const suggestions = [
    "Get me Kavya's report for last week",
    'What premium services has Ramesh done?',
    'Which age group is visiting the most?',
    'Show me new enquiries',
  ];

  if (claudeConfigured === null || geminiConfigured === null) {
    return <div className="text-sm text-stone-400">Checking assistant setup…</div>;
  }

  const currentlyConfigured = provider === 'gemini' ? geminiConfigured : claudeConfigured;
  const providerToggle = (
    <div className="flex items-center gap-2 mb-4">
      <span className="text-xs text-stone-400">Assistant:</span>
      <button onClick={() => switchProvider('claude')} className={`text-xs px-3 py-1.5 rounded-full border ${provider === 'claude' ? 'bg-amber-700 text-white border-amber-700' : 'border-stone-300 text-stone-600'}`}>Claude</button>
      <button onClick={() => switchProvider('gemini')} className={`text-xs px-3 py-1.5 rounded-full border ${provider === 'gemini' ? 'bg-amber-700 text-white border-amber-700' : 'border-stone-300 text-stone-600'}`}>Gemini</button>
    </div>
  );

  if (!currentlyConfigured) {
    return (
      <div>
        <SectionHeader title="Assistant" />
        {providerToggle}
        <div className="bg-white rounded-lg border border-stone-200 p-6">
          <div className="text-sm font-medium text-stone-700 mb-2">{provider === 'gemini' ? 'Gemini' : 'Claude'} isn't set up yet</div>
          {provider === 'gemini' ? (
            <>
              <p className="text-sm text-stone-500 mb-3">
                The Gemini assistant needs an API key on the server. On the server
                computer, create a file named <span className="font-mono text-xs bg-stone-100 px-1 rounded">gemini-api-key.txt</span> inside
                the <span className="font-mono text-xs bg-stone-100 px-1 rounded">data</span> folder next to <span className="font-mono text-xs bg-stone-100 px-1 rounded">server.py</span>, paste your key into it, save, and restart the server.
              </p>
              <p className="text-xs text-stone-400">Get a key at aistudio.google.com. Gemini has a free usage tier with rate limits — this is billed (or rate-limited) on your own Google account, not Anthropic's.</p>
            </>
          ) : (
            <>
              <p className="text-sm text-stone-500 mb-3">
                The AI assistant needs an Anthropic API key on the server. On the server
                computer, create a file named <span className="font-mono text-xs bg-stone-100 px-1 rounded">anthropic-api-key.txt</span> inside
                the <span className="font-mono text-xs bg-stone-100 px-1 rounded">data</span> folder next to <span className="font-mono text-xs bg-stone-100 px-1 rounded">server.py</span>, paste your key into it, save, and restart the server.
              </p>
              <p className="text-xs text-stone-400">Get a key at console.anthropic.com. Each question costs a small amount — this is billed to your Anthropic account, not free.</p>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col" style={{ height: 'calc(100vh - 140px)' }}>
      {providerToggle}
      <SectionHeader title="Assistant" />
      <div ref={scrollRef} className="flex-1 overflow-y-auto bg-white rounded-lg border border-stone-200 p-4 mb-3">
        {displayMessages.length === 0 && (
          <div>
            <div className="text-sm text-stone-400 mb-3">Ask about your staff, services, customers, or enquiries. Try one of these:</div>
            <div className="flex flex-col gap-2 items-start">
              {suggestions.map((s, i) => (
                <button key={i} onClick={() => setInput(s)} className="text-sm text-left px-3 py-2 rounded-md bg-stone-50 border border-stone-200 text-stone-600 hover:bg-stone-100">{s}</button>
              ))}
            </div>
          </div>
        )}
        <div className="space-y-3">
          {displayMessages.map((m, i) => (
            <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[80%] rounded-lg px-3 py-2 text-sm whitespace-pre-wrap ${m.role === 'user' ? 'bg-amber-700 text-white' : 'bg-stone-100 text-stone-800'}`}>{m.text}</div>
            </div>
          ))}
          {sending && (
            <div className="flex justify-start">
              <div className="max-w-[80%] rounded-lg px-3 py-2 text-sm bg-stone-100 text-stone-400">Thinking…</div>
            </div>
          )}
        </div>
      </div>
      <div className="flex gap-2 no-print">
        <input
          className={inputCls}
          placeholder="Ask a question…"
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && !e.shiftKey && send()}
          disabled={sending}
        />
        <button onClick={send} disabled={sending || !input.trim()} className="px-4 py-2 text-sm rounded-md bg-amber-700 hover:bg-amber-800 text-white disabled:opacity-50 whitespace-nowrap">Send</button>
      </div>
    </div>
  );
}

function BackupView({ ctx }) {
  const { settings, saveSettings, runBackup, restoreFromFile, customers, bills, notify } = ctx;
  const [salonName, setSalonName] = useState(settings.salonName || '');
  const [inactiveDays, setInactiveDays] = useState(settings.inactiveDays || 45);
  const [birthdayWindowDays, setBirthdayWindowDays] = useState(settings.birthdayWindowDays || 7);

  const saveSettingsForm = () => {
    saveSettings({ ...settings, salonName: salonName.trim(), inactiveDays: Number(inactiveDays) || 45, birthdayWindowDays: Number(birthdayWindowDays) || 7 });
    notify('Settings saved');
  };

  const exportCustomersCSV = () => {
    const idx = customerStatsIndex(bills);
    const rows = customers.map(c => {
      const stats = statsFor(idx, c.id);
      return { Name: c.name, Phone: c.phone, DOB: c.dob, 'Age Bracket': getAgeBracket(c.dob), Membership: membershipStatus(c), 'Last Visit': stats.lastVisit ? fmtDate(stats.lastVisit) : '', Visits: stats.totalVisits, 'Total Spend': stats.totalSpend.toFixed(0) };
    });
    downloadText('customers.csv', toCSV(rows), 'text/csv');
  };
  const exportBillsCSV = () => {
    const rows = bills.map(b => ({ Date: fmtDate(b.date), CustomerId: b.customerId, StaffId: b.staffId, Services: b.items.length, Subtotal: b.subtotal.toFixed(0), 'Discount %': b.discountPercent, Total: b.total.toFixed(0), Payment: b.paymentMode }));
    downloadText('bills.csv', toCSV(rows), 'text/csv');
  };
  const downloadCopy = () => {
    downloadJSON(`salon-backup-${todayISO()}.json`, { customers, staff: ctx.staff, services: ctx.services, bills, membershipPlans: ctx.membershipPlans, offerCodes: ctx.offerCodes, outreachLog: ctx.outreachLog, settings });
  };

  return (
    <div>
      <SectionHeader title="Backup & Settings" />
      <TeamAccessCard ctx={ctx} />
      <div className="bg-white rounded-lg border border-stone-200 p-4 mb-6">
        <div className="text-sm font-medium text-stone-700 mb-2">Backups</div>
        <div className="text-sm text-stone-500 mb-3">
          Every change saves to the server immediately. Last dated backup:{' '}
          <strong className="text-stone-700">{settings.lastBackupISO ? fmtDateTime(settings.lastBackupISO) : 'Never'}</strong>.
          {' '}A timestamped copy is written into the server's <span className="font-mono text-xs">data/backups</span> folder automatically, once a day.
        </div>
        <div className="bg-stone-50 border border-stone-200 rounded-md p-3 text-xs text-stone-500 mb-3">
          If the server's data folder is inside a Google Drive Desktop sync folder on that computer, both the live database and every dated backup reach Drive automatically — no extra step.
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => runBackup(false)} className="text-sm px-3 py-2 rounded-md bg-amber-700 text-white">Back Up Now</button>
          <button onClick={downloadCopy} className="text-sm px-3 py-2 rounded-md border border-stone-300 text-stone-600">Download a Copy</button>
          <label className="text-sm px-3 py-2 rounded-md border border-stone-300 text-stone-600 cursor-pointer">
            Restore from File
            <input type="file" accept="application/json" className="hidden" onChange={e => e.target.files[0] && restoreFromFile(e.target.files[0])} />
          </label>
        </div>
      </div>

      <div className="bg-white rounded-lg border border-stone-200 p-4 mb-6">
        <div className="text-sm font-medium text-stone-700 mb-3">Export Data</div>
        <div className="flex flex-wrap gap-2">
          <button onClick={exportCustomersCSV} className="text-sm px-3 py-2 rounded-md border border-stone-300 text-stone-600">Export Customers (CSV)</button>
          <button onClick={exportBillsCSV} className="text-sm px-3 py-2 rounded-md border border-stone-300 text-stone-600">Export Bills (CSV)</button>
        </div>
      </div>

      <div className="bg-white rounded-lg border border-stone-200 p-4">
        <div className="text-sm font-medium text-stone-700 mb-3">Settings</div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-x-4">
          <Field label="Salon Name"><input className={inputCls} value={salonName} onChange={e => setSalonName(e.target.value)} /></Field>
          <Field label="Inactive after (days)"><input type="number" className={inputCls} value={inactiveDays} onChange={e => setInactiveDays(e.target.value)} /></Field>
          <Field label="Birthday reminder window (days)"><input type="number" className={inputCls} value={birthdayWindowDays} onChange={e => setBirthdayWindowDays(e.target.value)} /></Field>
        </div>
        <button onClick={saveSettingsForm} className="mt-2 text-sm px-4 py-2 rounded-md bg-amber-700 text-white">Save Settings</button>
      </div>
    </div>
  );
}

/* ---------------- app root ---------------- */
const EMPTY_SETTINGS = { salonName: 'My Salon', inactiveDays: 45, birthdayWindowDays: 7, cycleStartDay: 11, lastBackupISO: null };

function App() {
  const [authPhase, setAuthPhase] = useState('checking'); // checking | setup | login | ready
  const [username, setUsername] = useState('');
  const [role, setRole] = useState('staff');

  const [activeTab, setActiveTab] = useState('dashboard');
  const [customers, setCustomers] = useState([]);
  const [staff, setStaff] = useState([]);
  const [services, setServices] = useState([]);
  const [bills, setBills] = useState([]);
  const [membershipPlans, setMembershipPlans] = useState([]);
  const [offerCodes, setOfferCodes] = useState([]);
  const [outreachLog, setOutreachLog] = useState([]);
  const [enquiries, setEnquiries] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [attendance, setAttendance] = useState([]);
  const [roster, setRoster] = useState([]);
  const [makeupBookings, setMakeupBookings] = useState([]);
  const [stockEntries, setStockEntries] = useState([]);
  const [pnlLiabilities, setPnlLiabilities] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [payrollRecords, setPayrollRecords] = useState([]);
  const [backbarProducts, setBackbarProducts] = useState([]);
  const [stockMoves, setStockMoves] = useState([]);
  const [purchaseOrders, setPurchaseOrders] = useState([]);
  const [customerFollowups, setCustomerFollowups] = useState([]); // v18
  const [customersNav, setCustomersNav] = useState(null); // v18: dashboard deep-links into a Customers tab
  const [focusMakeupId, setFocusMakeupId] = useState(null); // v17: P&L booking-ID links open that booking
  const [lastLoadedAt, setLastLoadedAt] = useState(null);
  const [settings, setSettings] = useState(EMPTY_SETTINGS);
  const [toast, setToast] = useState(null);

  const notify = (msg) => { setToast(msg); setTimeout(() => setToast(null), 3000); };

  const handleAuthError = () => {
    authToken = null;
    setAuthPhase('login');
    notify('Session expired — please log in again');
  };

  const loadEverything = async () => {
    const data = await fetchAll();
    setCustomers(data.customers || []);
    setStaff(data.staff || []);
    setServices(data.services || []);
    setBills(data.bills || []);
    setMembershipPlans(data.membershipPlans || []);
    setOfferCodes(data.offerCodes || []);
    setOutreachLog(data.outreachLog || []);
    setEnquiries(data.enquiries || []);
    setAppointments(data.appointments || []);
    setAttendance(data.attendance || []);
    setRoster(data.roster || []);
    setMakeupBookings(data.makeupBookings || []);
    setStockEntries(data.stockEntries || []);
    setPnlLiabilities(data.pnlLiabilities || []);
    setExpenses(data.expenses || []);
    setPayrollRecords(data.payrollRecords || []);
    setBackbarProducts(data.backbarProducts || []);
    setStockMoves(data.stockMoves || []);
    setPurchaseOrders(data.purchaseOrders || []);
    setCustomerFollowups(data.customerFollowups || []);
    setSettings({ ...EMPTY_SETTINGS, ...(data.settings || {}) });
    setLastLoadedAt(Date.now());
  };

  useEffect(() => {
    (async () => {
      try {
        const status = await fetchBootstrapStatus();
        setAuthPhase(status.needsSetup ? 'setup' : 'login');
      } catch (e) {
        setAuthPhase('login');
      }
    })();
  }, []);

  const onAuthed = async (loggedInUsername, loggedInRole) => {
    setUsername(loggedInUsername || '');
    setRole(loggedInRole || 'staff');
    try {
      await loadEverything();
      setAuthPhase('ready');
    } catch (e) {
      if (e instanceof AuthError) handleAuthError();
      else notify('Could not load data from the server');
    }
  };

  const logout = async () => {
    await apiLogout();
    setCustomers([]); setStaff([]); setServices([]); setBills([]);
    setMembershipPlans([]); setOfferCodes([]); setOutreachLog([]); setEnquiries([]); setAppointments([]); setAttendance([]); setRoster([]); setMakeupBookings([]); setStockEntries([]); setPnlLiabilities([]); setExpenses([]); setPayrollRecords([]); setBackbarProducts([]); setStockMoves([]); setPurchaseOrders([]); setSettings(EMPTY_SETTINGS);
    setAuthPhase('login');
  };

  const withAuthHandling = async (fn) => {
    try { await fn(); }
    catch (e) {
      if (e instanceof AuthError) handleAuthError();
      else { console.error(e); notify(e.message || 'Could not save — check the connection'); }
    }
  };

  const saveEntity = (table, old, setter, arr) => {
    setter(arr);
    withAuthHandling(async () => {
      try {
        const updates = await diffAndSync(table, old, arr);
        if (updates.length) {
          setter(current => current.map(r => {
            const u = updates.find(x => x.id === r.id);
            return u ? { ...r, ...u } : r;
          }));
        }
      } catch (e) {
        setter(old); // roll back the optimistic update so rejected records don't linger in the UI
        throw e;
      }
    });
  };

  const saveCustomers = (arr) => saveEntity('customers', customers, setCustomers, arr);
  const saveStaff = (arr) => saveEntity('staff', staff, setStaff, arr);
  const saveServices = (arr) => saveEntity('services', services, setServices, arr);
  const saveBills = (arr) => saveEntity('bills', bills, setBills, arr);
  const saveMembershipPlans = (arr) => saveEntity('membershipPlans', membershipPlans, setMembershipPlans, arr);
  const saveOfferCodes = (arr) => saveEntity('offerCodes', offerCodes, setOfferCodes, arr);
  const saveOutreachLog = (arr) => saveEntity('outreachLog', outreachLog, setOutreachLog, arr);
  const saveEnquiries = (arr) => saveEntity('enquiries', enquiries, setEnquiries, arr);
  const saveAppointments = (arr) => saveEntity('appointments', appointments, setAppointments, arr);
  const saveAttendance = (arr) => saveEntity('attendance', attendance, setAttendance, arr);
  const saveRoster = (arr) => saveEntity('roster', roster, setRoster, arr);
  const saveMakeupBookings = (arr) => saveEntity('makeupBookings', makeupBookings, setMakeupBookings, arr);
  const saveStockEntries = (arr) => saveEntity('stockEntries', stockEntries, setStockEntries, arr);
  const savePnlLiabilities = (arr) => saveEntity('pnlLiabilities', pnlLiabilities, setPnlLiabilities, arr);
  const saveExpenses = (arr) => saveEntity('expenses', expenses, setExpenses, arr);
  const savePayrollRecords = (arr) => saveEntity('payrollRecords', payrollRecords, setPayrollRecords, arr);
  const saveBackbarProducts = (arr) => saveEntity('backbarProducts', backbarProducts, setBackbarProducts, arr);
  const saveStockMoves = (arr) => saveEntity('stockMoves', stockMoves, setStockMoves, arr);
  const savePurchaseOrders = (arr) => saveEntity('purchaseOrders', purchaseOrders, setPurchaseOrders, arr);
  const saveCustomerFollowups = (arr) => saveEntity('customerFollowups', customerFollowups, setCustomerFollowups, arr);
  const saveSettings = (obj) => {
    const old = settings;
    setSettings(obj);
    withAuthHandling(async () => {
      try {
        const updated = await apiUpdateSettings(obj);
        setSettings(updated);
      } catch (e) {
        setSettings(old);
        throw e;
      }
    });
  };

  const runBackup = async (auto) => {
    await withAuthHandling(async () => {
      const out = await apiBackupNow();
      setSettings(s => ({ ...s, lastBackupISO: out.backedUpAt }));
      notify(auto ? 'Daily backup saved on the server' : 'Backup saved on the server');
    });
  };

  const restoreFromFile = (file) => {
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const data = JSON.parse(e.target.result);
        if (!window.confirm('This replaces all current data with this backup file, for everyone. Continue?')) return;
        await withAuthHandling(async () => {
          await diffAndSync('customers', customers, data.customers || []);
          await diffAndSync('staff', staff, data.staff || []);
          await diffAndSync('services', services, data.services || []);
          await diffAndSync('bills', bills, data.bills || []);
          await diffAndSync('membershipPlans', membershipPlans, data.membershipPlans || []);
          await diffAndSync('offerCodes', offerCodes, data.offerCodes || []);
          await diffAndSync('outreachLog', outreachLog, data.outreachLog || []);
          await diffAndSync('enquiries', enquiries, data.enquiries || []);
          await diffAndSync('appointments', appointments, data.appointments || []);
          await diffAndSync('attendance', attendance, data.attendance || []);
          await diffAndSync('roster', roster, data.roster || []);
          await diffAndSync('makeupBookings', makeupBookings, data.makeupBookings || []);
          await diffAndSync('stockEntries', stockEntries, data.stockEntries || []);
          await diffAndSync('pnlLiabilities', pnlLiabilities, data.pnlLiabilities || []);
          await diffAndSync('expenses', expenses, data.expenses || []);
          await diffAndSync('payrollRecords', payrollRecords, data.payrollRecords || []);
          if (data.backbarProducts) await diffAndSync('backbarProducts', backbarProducts, data.backbarProducts);
          if (data.stockMoves) await diffAndSync('stockMoves', stockMoves, data.stockMoves);
          if (data.purchaseOrders) await diffAndSync('purchaseOrders', purchaseOrders, data.purchaseOrders);
          if (data.customerFollowups) await diffAndSync('customerFollowups', customerFollowups, data.customerFollowups);
          if (data.settings) await apiUpdateSettings(data.settings);
          await loadEverything();
          notify('Data restored');
        });
      } catch (err) { notify('Could not read that file — is it a valid backup?'); }
    };
    reader.readAsText(file);
  };

  useEffect(() => {
    if (authPhase !== 'ready') return;
    const last = settings.lastBackupISO ? new Date(settings.lastBackupISO) : null;
    const due = !last || (Date.now() - last.getTime()) > 24 * 60 * 60 * 1000;
    if (due && (customers.length || staff.length || services.length || bills.length)) {
      runBackup(true);
    }
    // eslint-disable-next-line
  }, [authPhase]);

  const servicesById = useMemo(() => { const o = {}; services.forEach(s => { o[s.id] = s; }); return o; }, [services]);
  const staffById = useMemo(() => { const o = {}; staff.forEach(s => { o[s.id] = s; }); return o; }, [staff]);
  const customersById = useMemo(() => { const o = {}; customers.forEach(c => { o[c.id] = c; }); return o; }, [customers]);

  if (authPhase === 'checking') {
    return <div className="min-h-screen flex items-center justify-center bg-stone-50 text-stone-500 text-sm">Connecting…</div>;
  }
  if (authPhase === 'setup') {
    return <SetupScreen onDone={onAuthed} />;
  }
  if (authPhase === 'login') {
    return <LoginScreen onDone={onAuthed} />;
  }

  const ctx = {
    customers, staff, services, bills, membershipPlans, offerCodes, outreachLog, enquiries, appointments, attendance, roster, makeupBookings, stockEntries, pnlLiabilities, expenses, payrollRecords, settings, role, username,
    backbarProducts, stockMoves, purchaseOrders, saveBackbarProducts, saveStockMoves, savePurchaseOrders,
    saveCustomers, saveStaff, saveServices, saveBills, saveMembershipPlans, saveOfferCodes, saveOutreachLog, saveEnquiries, saveAppointments, saveAttendance, saveRoster, saveMakeupBookings, saveStockEntries, savePnlLiabilities, saveExpenses, savePayrollRecords, saveSettings,
    servicesById, staffById, customersById, notify, setActiveTab, runBackup, restoreFromFile, refreshAll: loadEverything, lastLoadedAt,
    focusMakeupId, setFocusMakeupId,
    customerFollowups, saveCustomerFollowups, customersNav, setCustomersNav,
  };

  return (
    <div className="sm-app">
      <div className="sm-shell">
        <Sidebar activeTab={activeTab} setActiveTab={setActiveTab} salonName={settings.salonName} username={username} role={role} onLogout={logout} />
        <main className="sm-main"><div className="sm-wrap">
          {activeTab === 'dashboard' && <DashboardView ctx={ctx} />}
          {activeTab === 'billing' && <BillingView ctx={ctx} />}
          {activeTab === 'customers' && <CustomersView ctx={ctx} />}
          {activeTab === 'staff' && <StaffView ctx={ctx} />}
          {activeTab === 'services' && <ServicesView ctx={ctx} />}
          {activeTab === 'memberships' && <MembershipsView ctx={ctx} />}
          {activeTab === 'enquiries' && <EnquiriesView ctx={ctx} />}
          {activeTab === 'appointments' && <AppointmentsView ctx={ctx} />}
          {activeTab === 'attendance' && <AttendanceView ctx={ctx} />}
          {activeTab === 'roster' && <RosterView ctx={ctx} />}
          {activeTab === 'makeup' && <MakeupBookingsView ctx={ctx} />}
          {activeTab === 'inventory' && <InventoryView ctx={ctx} />}
          {activeTab === 'manage-products' && <ManageProductsView ctx={ctx} />}
          {activeTab === 'expenses' && <ExpensesView ctx={ctx} />}
          {activeTab === 'payroll' && <PayrollView ctx={ctx} />}
          {activeTab === 'admin-pnl' && (role === 'admin' ? <AdminPLView ctx={ctx} /> : <div className="text-sm text-stone-500">Admin access required.</div>)}
          {activeTab === 'outreach' && <OutreachView ctx={ctx} />}
          {activeTab === 'reports' && <ReportsView ctx={ctx} />}
          {activeTab === 'assistant' && <AssistantView ctx={ctx} />}
          {activeTab === 'backup' && <BackupView ctx={ctx} />}
          {activeTab === 'stock' && <StockView ctx={ctx} />}
        </div></main>
      </div>
      {toast && <div className="fixed bottom-4 right-4 bg-stone-900 text-white text-sm px-4 py-2 rounded-lg shadow-lg no-print z-50">{toast}</div>}
    </div>
  );
}

