'use strict';

/* ── PHASE DEFINITIONS ── */
const PHASES = [
  {
    key: 'menstruation',
    name: 'Menstruasi',
    color: '#D85A30',
    bg: '#FAECE7',
    textColor: '#993C1D',
    desc: 'Lapisan rahim luruh. Istirahat cukup, perbanyak cairan.',
    getDur: () => 5
  },
  {
    key: 'follicular',
    name: 'Folikuler',
    color: '#378ADD',
    bg: '#E6F1FB',
    textColor: '#185FA5',
    desc: 'Energi meningkat, estrogen naik. Waktu baik untuk memulai hal baru.',
    getDur: (c) => Math.max(3, c - 5 - 3 - 14)
  },
  {
    key: 'ovulation',
    name: 'Ovulasi',
    color: '#1D9E75',
    bg: '#E1F5EE',
    textColor: '#0F6E56',
    desc: 'Masa paling subur. Energi dan kepercayaan diri memuncak.',
    getDur: () => 3
  },
  {
    key: 'luteal',
    name: 'Luteal',
    color: '#BA7517',
    bg: '#FAEEDA',
    textColor: '#854F0B',
    desc: 'Progesteron dominan. Perhatikan gejala PMS menjelang akhir fase.',
    getDur: () => 14
  }
];

/* ── HELPERS ── */
function today() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

function addDays(date, n) {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}

function diffDays(a, b) {
  return Math.round((b - a) / 86400000);
}

function inRange(d, from, to) {
  return d >= from && d <= to;
}

function fmtShort(d) {
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
}

function fmtLong(d) {
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
}

/* ── BUILD PHASE SCHEDULE (3 cycles) ── */
function buildSchedule(startDate, cycleLen) {
  const schedule = [];
  let cursor = new Date(startDate);

  for (let cycle = 0; cycle < 3; cycle++) {
    let offset = 0;
    for (const p of PHASES) {
      const dur = p.getDur(cycleLen);
      const from = addDays(cursor, offset);
      const to = addDays(from, dur - 1);
      schedule.push({ ...p, from, to, dur, cycle });
      offset += dur;
    }
    cursor = addDays(cursor, cycleLen);
  }

  return schedule;
}

function getCurrentPhase(schedule) {
  const t = today();
  return schedule.find(p => p.cycle === 0 && inRange(t, p.from, p.to)) || null;
}

function getCycleDay(schedule) {
  const t = today();
  const first = schedule.find(p => p.key === 'menstruation' && p.cycle === 0);
  if (!first) return '—';
  const d = diffDays(first.from, t) + 1;
  return d >= 1 ? d : '—';
}

function getNextCycleStart(startDate, cycleLen) {
  const t = today();
  let next = new Date(startDate);
  while (next <= t) next = addDays(next, cycleLen);
  return next;
}

/* ── SETUP SCREEN LOGIC ── */
let cycleLen = 28;
const MIN_CYCLE = 21, MAX_CYCLE = 40;
const CYCLE_STORAGE_KEY = 'cycleData';
const CYCLE_STORAGE_BACKUP_KEY = 'cycleDataBackup';

function sanitizeCycleData(raw) {
  if (!raw || !raw.startDate) return null;

  const parsedDate = new Date(raw.startDate);
  if (Number.isNaN(parsedDate.getTime())) return null;
  parsedDate.setHours(0, 0, 0, 0);

  const parsedLen = Number.parseInt(raw.cycleLen, 10);
  const safeCycleLen = Number.isFinite(parsedLen)
    ? Math.min(MAX_CYCLE, Math.max(MIN_CYCLE, parsedLen))
    : 28;

  return {
    startDate: parsedDate.toISOString(),
    cycleLen: safeCycleLen
  };
}

function readCycleDataFromLocalStorage() {
  const raw = localStorage.getItem(CYCLE_STORAGE_BACKUP_KEY);
  if (!raw) return null;

  try {
    return sanitizeCycleData(JSON.parse(raw));
  } catch {
    return null;
  }
}

function persistCycleData(rawData, done) {
  const cleanData = sanitizeCycleData(rawData);
  if (!cleanData) {
    done(new Error('Data siklus tidak valid.'));
    return;
  }

  chrome.storage.local.set({ [CYCLE_STORAGE_KEY]: cleanData }, () => {
    if (chrome.runtime.lastError) {
      done(new Error(chrome.runtime.lastError.message));
      return;
    }

    localStorage.setItem(CYCLE_STORAGE_BACKUP_KEY, JSON.stringify(cleanData));

    chrome.storage.sync.set({ [CYCLE_STORAGE_BACKUP_KEY]: cleanData }, () => {
      done(null, cleanData);
    });
  });
}

function loadPersistedCycleData(done) {
  chrome.storage.local.get(CYCLE_STORAGE_KEY, (localResult) => {
    const localData = sanitizeCycleData(localResult[CYCLE_STORAGE_KEY]);
    if (localData) {
      localStorage.setItem(CYCLE_STORAGE_BACKUP_KEY, JSON.stringify(localData));
      done(localData);
      return;
    }

    chrome.storage.sync.get(CYCLE_STORAGE_BACKUP_KEY, (syncResult) => {
      const syncData = sanitizeCycleData(syncResult[CYCLE_STORAGE_BACKUP_KEY]);
      if (syncData) {
        chrome.storage.local.set({ [CYCLE_STORAGE_KEY]: syncData });
        localStorage.setItem(CYCLE_STORAGE_BACKUP_KEY, JSON.stringify(syncData));
        done(syncData);
        return;
      }

      const fallback = readCycleDataFromLocalStorage();
      if (fallback) {
        chrome.storage.local.set({ [CYCLE_STORAGE_KEY]: fallback });
      }
      done(fallback);
    });
  });
}

function clearPersistedCycleData(done) {
  chrome.storage.local.remove(CYCLE_STORAGE_KEY, () => {
    chrome.storage.sync.remove(CYCLE_STORAGE_BACKUP_KEY, () => {
      localStorage.removeItem(CYCLE_STORAGE_BACKUP_KEY);
      done();
    });
  });
}

function initSetup() {
  const inputDate = document.getElementById('inputDate');
  const cycleNum = document.getElementById('cycleNum');
  const btnMinus = document.getElementById('cycleMinus');
  const btnPlus = document.getElementById('cyclePlus');
  const btnStart = document.getElementById('btnStart');

  // Default date = today
  inputDate.valueAsDate = today();
  cycleNum.textContent = cycleLen;

  btnMinus.addEventListener('click', () => {
    if (cycleLen > MIN_CYCLE) { cycleLen--; cycleNum.textContent = cycleLen; }
  });
  btnPlus.addEventListener('click', () => {
    if (cycleLen < MAX_CYCLE) { cycleLen++; cycleNum.textContent = cycleLen; }
  });

  btnStart.addEventListener('click', () => {
    const dateVal = inputDate.value;
    if (!dateVal) { inputDate.focus(); return; }
    const startDate = new Date(dateVal);
    startDate.setHours(0, 0, 0, 0);
    const data = { startDate: startDate.toISOString(), cycleLen };
    persistCycleData(data, (err, savedData) => {
      if (err) {
        alert('Data gagal disimpan. Coba lagi.');
        return;
      }
      showMain(savedData);
    });
  });
}

/* ── MAIN SCREEN LOGIC ── */
let calView = new Date(today().getFullYear(), today().getMonth(), 1);
let activeSchedule = null;
let activeCycleLen = 28;

function showMain(data) {
  document.getElementById('screen-setup').classList.remove('active');
  document.getElementById('screen-main').classList.add('active');

  const startDate = new Date(data.startDate);
  activeCycleLen = data.cycleLen;
  activeSchedule = buildSchedule(startDate, activeCycleLen);

  renderHero();
  renderBar();
  renderCards();
  renderUpcoming();
  renderCal();
  renderLegend();
}

function renderHero() {
  const cur = getCurrentPhase(activeSchedule);
  const cycleDay = getCycleDay(activeSchedule);

  const heroName = document.getElementById('heroName');
  const heroDay = document.getElementById('heroDay');
  const heroCycleDay = document.getElementById('heroCycleDay');
  const heroDoc = document.getElementById('heroDoc');
  const hero = document.getElementById('phaseHero');

  if (cur) {
    const dayInPhase = diffDays(cur.from, today()) + 1;
    heroName.textContent = cur.name;
    heroDay.textContent = `Hari ke-${dayInPhase} dari ${cur.dur}`;
    heroDoc.style.background = cur.color;
    hero.style.background = cur.bg;
    hero.style.borderBottom = `1px solid ${cur.color}22`;
  } else {
    heroName.textContent = 'Di luar rentang';
    heroDay.textContent = 'Input ulang tanggal';
    heroDoc.style.background = '#ccc';
    hero.style.background = '#fff';
  }

  heroCycleDay.textContent = cycleDay !== '—'
    ? `${cycleDay} / ${activeCycleLen}`
    : '—';
}

function renderBar() {
  const bar = document.getElementById('phaseBar');
  const cur = getCurrentPhase(activeSchedule);
  bar.innerHTML = PHASES.map(p => {
    const dur = p.getDur(activeCycleLen);
    const pct = (dur / activeCycleLen * 100).toFixed(1);
    const isActive = cur && cur.key === p.key;
    return `<div class="bar-seg" style="flex:${pct};background:${isActive ? p.color : p.bg};"></div>`;
  }).join('');
}

function renderCards() {
  const grid = document.getElementById('phaseGrid');
  const cur = getCurrentPhase(activeSchedule);
  const cycle0 = activeSchedule.filter(p => p.cycle === 0);

  grid.innerHTML = cycle0.map(p => {
    const active = cur && cur.key === p.key;
    return `<div class="phase-card${active ? ' active' : ''}" style="--card-color:${p.color};--card-bg:${p.bg};">
      ${active ? `<div class="pc-badge">Sekarang</div>` : ''}
      <div class="pc-header">
        <div class="pc-dot" style="background:${p.color};"></div>
        <div class="pc-name" style="color:${active ? p.color : ''}">${p.name}</div>
      </div>
      <div class="pc-dates">${fmtShort(p.from)} – ${fmtShort(p.to)}</div>
      <div class="pc-desc">${p.desc}</div>
    </div>`;
  }).join('');
}

function renderUpcoming() {
  const list = document.getElementById('upcomingList');
  const t = today();
  const upcoming = activeSchedule
    .filter(p => p.from > t)
    .slice(0, 3);

  list.innerHTML = upcoming.map(p => {
    const days = diffDays(t, p.from);
    return `<div class="upcoming-item">
      <div class="up-left">
        <div class="up-dot" style="background:${p.color};"></div>
        <div>
          <div class="up-name">${p.name}</div>
          <div class="up-date">${fmtShort(p.from)} – ${fmtShort(p.to)}</div>
        </div>
      </div>
      <div class="up-days" style="background:${p.bg};color:${p.textColor};">
        ${days} hari
      </div>
    </div>`;
  }).join('');
}

function renderCal() {
  const grid = document.getElementById('calGrid');
  const monthLabel = document.getElementById('calMonth');
  const year = calView.getFullYear();
  const month = calView.getMonth();

  monthLabel.textContent = new Date(year, month, 1)
    .toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });

  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const t = today();

  let html = '';
  for (let i = 0; i < firstDay; i++) {
    html += `<div class="cal-cell empty"></div>`;
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const date = new Date(year, month, d);
    const phase = activeSchedule.find(p => inRange(date, p.from, p.to));
    const isToday = date.toDateString() === t.toDateString();

    let bg = 'transparent';
    let color = '#555';
    if (phase) { bg = phase.bg; color = phase.textColor; }

    html += `<div class="cal-cell${isToday ? ' today' : ''}" 
      style="background:${bg};color:${color};" 
      title="${phase ? phase.name : ''}">${d}</div>`;
  }

  grid.innerHTML = html;
}

function renderLegend() {
  const leg = document.getElementById('calLegend');
  leg.innerHTML = PHASES.map(p =>
    `<div class="leg-item">
      <div class="leg-dot" style="background:${p.color};"></div>
      ${p.name}
    </div>`
  ).join('') + `<div class="leg-item">
    <div style="width:6px;height:6px;border-radius:50%;outline:2px solid #1a1a1a;outline-offset:-1px;"></div>
    Hari ini
  </div>`;
}

/* ── CALENDAR NAV ── */
document.getElementById('calPrev').addEventListener('click', () => {
  calView.setMonth(calView.getMonth() - 1);
  renderCal();
});
document.getElementById('calNext').addEventListener('click', () => {
  calView.setMonth(calView.getMonth() + 1);
  renderCal();
});

/* ── SETTINGS ── */
function resetCycleData() {
  const confirmed = window.confirm('Hapus semua data siklus yang tersimpan?');
  if (!confirmed) return;

  clearPersistedCycleData(() => {
    document.getElementById('screen-main').classList.remove('active');
    document.getElementById('screen-setup').classList.add('active');
    cycleLen = 28;
    document.getElementById('cycleNum').textContent = cycleLen;
    document.getElementById('inputDate').valueAsDate = today();
  });
}

const btnSettings = document.getElementById('btnSettings');
if (btnSettings) {
  btnSettings.addEventListener('click', resetCycleData);
}

/* ── INIT ── */
initSetup();

loadPersistedCycleData((savedData) => {
  if (savedData) {
    showMain(savedData);
  }
});
