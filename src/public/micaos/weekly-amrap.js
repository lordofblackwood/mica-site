import { AMRAP_KEY as key, amrapSnapshot } from './weekly-amrap-history.mjs';
import { cleanCode, syncAmrap } from './weekly-amrap-sync.mjs';
const lifts = document.querySelector('#lifts');
const dateInput = document.querySelector('#workout-date');
const returnToday = document.querySelector('#return-today');
let selectedDate = null;
const setup = document.querySelector('#setup');
const add = document.querySelector('#add');
const status = document.querySelector('#status');

const program = [
  {id: 'sbd-squat', name: 'Squat', start: 27500, aliases: ['squat', 'back squat', 'barbell squat']},
  {id: 'sbd-bench', name: 'Bench press', start: 13500, aliases: ['bench', 'bench press', 'barbell bench press']},
  {id: 'sbd-deadlift', name: 'Deadlift', start: 27500, aliases: ['deadlift', 'conventional deadlift', 'barbell deadlift']}
];

// Weights are stored in hundredths. A 45 lb bar gains 90 lb per pair
// of full plates, with a pair of 25s between full-plate milestones.
function nextPlateWeight(weight) {
  if (weight < 13500) return 13500;
  const fullPlateWeight = 13500 + Math.floor((weight - 13500) / 9000) * 9000;
  const halfStep = fullPlateWeight + 5000;
  return weight < halfStep ? halfStep : fullPlateWeight + 9000;
}

function dateKey(date) {
  const pad = value => String(value).padStart(2, '0');
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
}

function weekOf(date) {
  const monday = new Date(date);
  monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
  return dateKey(monday);
}

function repTarget(lift) {
  return lift.id === 'sbd-squat' || lift.id === 'sbd-deadlift' ? 8 : 12;
}

function nextLoad(lift, set) {
  if (!set) return lift.start;
  if (set.reps < repTarget(lift)) return set.weight;
  return lift.progression === 'plates' ? nextPlateWeight(set.weight) : set.weight + lift.increment;
}

function read() {
  const others = JSON.parse(localStorage.getItem(key) ?? '[]');
  const mainLifts = program.map(preset => {
    let index = others.findIndex(lift => lift.id === preset.id);
    if (index < 0) {
      index = others.findIndex(lift => lift.unit === 'lb' && preset.aliases.includes(lift.name.trim().toLowerCase()));
    }
    const saved = index < 0 ? {sets: []} : others.splice(index, 1)[0];
    return {...saved, id: preset.id, name: preset.name, unit: 'lb', start: preset.start, progression: 'plates'};
  });
  return mainLifts.concat(others);
}

function node(tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

function render() {
  const data = read();
  const today = dateKey(new Date());
  const day = selectedDate ?? today;
  dateInput.max = today;
  dateInput.value = day;
  returnToday.hidden = selectedDate === null;
  lifts.replaceChildren();
  if (!dateInput.validity.valid) return;
  const week = weekOf(new Date(day + 'T12:00:00'));
  for (const lift of data) {
    const last = [...lift.sets].reverse().find(set => set.week < week);
    const current = lift.sets.find(set => set.week === week);
    const weight = current?.weight ?? nextLoad(lift, last);
    const load = value => (value / 100) + ' ' + lift.unit;
    const card = node('section', '');
    card.append(node('h2', lift.name), node('p', load(weight), 'weight'));
    if (current) {
      card.append(node('p', 'Logged ' + current.reps + ' reps on ' + current.date + '. Following week: ' + load(nextLoad(lift, current)) + '.'));
    } else if (last) {
      card.append(node('p', 'Last set: ' + load(last.weight) + ' × ' + last.reps + ' on ' + last.date + '.'));
    }
    const form = node('form', '');
    form.dataset.id = lift.id;
    form.dataset.week = week;
    form.dataset.day = day;
    const label = node('label', 'Reps completed');
    const input = node('input', '');
    Object.assign(input, {name:'reps', type:'number', inputMode:'numeric', required:true, min:'0', max:'999', step:'1', value:current?.reps ?? ''});
    label.append(input);
    const loadLabel = node('label', 'Weight lifted (' + lift.unit + ')');
    const loadInput = node('input', '');
    Object.assign(loadInput, {name:'weight', type:'number', inputMode:'decimal',
      required:true, min:lift.progression === 'plates' ? '.01' : '0', max:'10000', step:'.01', value:weight / 100});
    loadLabel.append(loadInput);
    form.append(loadLabel, label, node('button', current ? 'Update set' : 'Log set'));
    const comparison = node('p', '');
    comparison.setAttribute('role', 'status');
    const progression = node('p', '');
    function updateLoadContext() {
      const entered = Math.round(loadInput.valueAsNumber * 100);
      const valid = loadInput.validity.valid && Number.isSafeInteger(entered);
      let best;
      if (valid) {
        for (const set of lift.sets) {
          if (set.week >= week || set.weight !== entered) continue;
          if (!best || set.reps > best.reps || (set.reps === best.reps && set.date > best.date)) best = set;
        }
      }
      comparison.hidden = !valid || !last;
      comparison.textContent = comparison.hidden ? '' : best
        ? 'Previous best at ' + load(entered) + ': ' + best.reps + (best.reps === 1 ? ' rep' : ' reps') + ' on ' + best.date + '.'
        : 'No earlier sets at ' + load(entered) + '.';
      progression.hidden = !valid || Boolean(current) || lift.progression !== 'plates';
      progression.textContent = progression.hidden ? '' : 'Hit ' + repTarget(lift) + '+ reps at ' + load(entered) + ' to move up to ' + load(nextPlateWeight(entered)) + ' next week.';
    }
    loadInput.addEventListener('input', updateLoadContext);
    updateLoadContext();
    card.append(progression, form, comparison);
    if (lift.sets.length) {
      const history = node('details', '', 'history');
      const list = node('ul', '');
      for (const set of [...lift.sets].reverse()) list.append(node('li', set.date + ' · ' + load(set.weight) + ' × ' + set.reps));
      history.append(node('summary', 'Set history (' + lift.sets.length + ')'), list);
      card.append(history);
    }
    lifts.append(card);
  }
}

async function save(change) {
  function write() {
    const data = read();
    const message = change(data);
    localStorage.setItem(key, JSON.stringify(data));
    render();
    status.textContent = message;
    requestSync();
  }
  try {
    if (navigator.locks) await navigator.locks.request(key, write);
    else write();
    return true;
  } catch {
    status.textContent = 'Could not save on this device. Your previous log is still in storage.';
    return false;
  }
}

add.addEventListener('submit', async event => {
  event.preventDefault();
  const fields = new FormData(add);
  const name = fields.get('lift').trim();
  if (!name) {
    status.textContent = 'Enter an exercise name.';
    return;
  }
  const lift = {id:crypto.randomUUID(), name, unit:fields.get('unit'),
    start:Math.round(Number(fields.get('weight')) * 100),
    increment:Math.round(Number(fields.get('increment')) * 100), sets:[]};
  if (await save(data => {
    data.push(lift);
    return name + ' added.';
  })) {
    add.reset();
    setup.open = false;
  }
});

lifts.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  const fields = new FormData(form);
  const reps = Number(fields.get('reps'));
  const weight = Math.round(Number(fields.get('weight')) * 100);
  const day = selectedDate ?? dateKey(new Date());
  const week = form.dataset.week;
  if (!Number.isInteger(reps) || reps < 0 || reps > 999 || !Number.isSafeInteger(weight) || weight < 0 || weight > 1000000) return;
  if (!dateInput.validity.valid || day !== form.dataset.day || day > dateKey(new Date())) {
    render();
    status.textContent = 'Check your workout date and weight before logging.';
    return;
  }
  await save(data => {
    const lift = data.find(item => item.id === form.dataset.id);
    const existing = lift.sets.find(set => set.week === week);
    if (lift.progression === 'plates' && weight <= 0) throw new Error('Enter a positive weight.');
    if (existing) Object.assign(existing, {reps, weight});
    else {
      lift.sets.push({week, date:day, weight, reps});
      lift.sets.sort((a, b) => a.week.localeCompare(b.week));
    }
    return lift.name + ' saved.';
  });
});

dateInput.addEventListener('change', () => {
  selectedDate = dateInput.value === dateKey(new Date()) ? null : dateInput.value;
  status.textContent = '';
  refresh();
  dateInput.reportValidity();
});
returnToday.addEventListener('click', () => {
  selectedDate = null;
  status.textContent = '';
  refresh();
  dateInput.focus();
});

function refresh() {
  try { render(); }
  catch { status.textContent = 'Could not read your workout log on this device.'; }
}
const pairKey = 'micaos.weekly-amrap.pairing.v1';
const writerKey = 'micaos.weekly-amrap.writer.v1';
const syncForm = document.querySelector('#powerlevel-sync');
const disconnect = document.querySelector('#powerlevel-disconnect');
const syncStatus = document.querySelector('#powerlevel-status');
let running = false;
let pending = false;
const baselineKey = 'micaos.weekly-amrap.synced.v1';
const review = document.createElement('div');
syncStatus.after(review);
const choices = new Map();
let activeCode;

function showConflicts(conflicts) {
  review.replaceChildren();
  for (const {local, saved, pair} of conflicts) {
    review.append(node('p', local.name + ' · Week of ' + local.id.split(':').pop()));
    for (const [use, label, set] of [['local', 'This device', local], ['remote', 'Powerlevel', saved]]) {
      const button = node('button', label + ' · ' + set.date + ' · ' + set.weight + ' lb × ' + set.reps);
      button.type = 'button';
      button.style.margin = '0 .5rem .5rem 0';
      button.onclick = () => {
        choices.set(local.id, {pair, use});
        requestSync();
      };
      review.append(button);
    }
  }
}

async function requestSync() {
  pending = true;
  if (running) return;
  running = true;
  try {
    while (pending) {
      pending = false;
      const code = localStorage.getItem(pairKey);
      if (activeCode !== code) {
        activeCode = code;
        choices.clear();
      }
      review.replaceChildren();
      disconnect.hidden = !code;
      syncForm.hidden = Boolean(code);
      // The page styles its forms; a hidden form must stay out of layout.
      syncForm.style.display = code ? 'none' : '';
      if (!code) {
        syncStatus.textContent = 'Not connected. Sets are saved on this device.';
        continue;
      }
      const uploadLatest = async () => {
        if (localStorage.getItem(pairKey) !== code) return;
        let writer = localStorage.getItem(writerKey);
        if (!writer) {
          writer = crypto.randomUUID();
          localStorage.setItem(writerKey, writer);
        }
        const snapshot = amrapSnapshot(read(), writer);
        const connection = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('amrap-baseline:' + code));
        const fingerprint = btoa(String.fromCharCode(...new Uint8Array(connection)));
        const saved = JSON.parse(localStorage.getItem(baselineKey) || 'null');
        const previous = saved?.fingerprint === fingerprint ? saved.baseline : {};
        syncStatus.textContent = 'Syncing to Powerlevel…';
        const result = await syncAmrap(code, snapshot, { previous, choices });
        if (localStorage.getItem(pairKey) !== code) return;
        choices.clear();
        if (result.baseline) localStorage.setItem(baselineKey, JSON.stringify({fingerprint, baseline: result.baseline}));
        if (result.conflicts?.length) {
          syncStatus.textContent = 'Choose which set to keep in Powerlevel for each week below. Your device log stays unchanged.';
          showConflicts(result.conflicts);
          return;
        }
        syncStatus.textContent = result.synced
          ? 'Powerlevel sync complete. Your local log is unchanged.'
          : 'Connection saved. Log an SBD set to start syncing.';
      };
      try {
        if (navigator.locks) await navigator.locks.request('micaos-weekly-amrap-sync', uploadLatest);
        else await uploadLatest();
      } catch (error) {
        if (localStorage.getItem(pairKey) === code)
          syncStatus.textContent = navigator.onLine
            ? `${error.message} Your local log is unchanged.`
            : 'Offline. Your sets are saved here and will sync when you reopen online.';
      }
    }
  } catch {
    syncStatus.textContent = 'Could not access the connection on this device.';
  } finally {
    running = false;
  }
}

syncForm.addEventListener('submit', event => {
  event.preventDefault();
  try {
    localStorage.setItem(pairKey, cleanCode(new FormData(syncForm).get('code')));
    localStorage.removeItem(baselineKey);
    syncForm.reset();
    requestSync();
  } catch (error) {
    syncStatus.textContent = error.message;
  }
});
disconnect.addEventListener('click', () => {
  try {
    localStorage.removeItem(pairKey);
    localStorage.removeItem(baselineKey);
    requestSync();
  } catch {
    syncStatus.textContent = 'Could not remove the connection on this device.';
  }
});
window.addEventListener('online', requestSync);
window.addEventListener('storage', event => {
  if (event.key === key || event.key === pairKey || event.key === null) requestSync();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) requestSync();
});
requestSync();
refresh();
setup.open = !lifts.children.length;
window.addEventListener('storage', event => { if (event.key === key || event.key === null) refresh(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
