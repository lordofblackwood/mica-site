const key = 'micaos.weekly-amrap.v1';
const lifts = document.querySelector('#lifts');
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

function nextLoad(lift, set) {
  if (!set) return lift.start;
  if (set.reps < 12) return set.weight;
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
  const week = weekOf(new Date());
  lifts.replaceChildren();
  for (const lift of data) {
    const last = lift.sets.at(-1);
    const current = last?.week === week ? last : null;
    const weight = current?.weight ?? nextLoad(lift, last);
    const load = value => (value / 100) + ' ' + lift.unit;
    const card = node('section', '');
    card.append(node('h2', lift.name), node('p', load(weight), 'weight'));
    if (current) {
      card.append(node('p', 'Logged ' + current.reps + ' reps this week. Next week: ' + load(nextLoad(lift, current)) + '.'));
    } else if (last) {
      card.append(node('p', 'Last set: ' + load(last.weight) + ' × ' + last.reps + ' on ' + last.date + '.'));
    }
    if (!current && lift.progression === 'plates') {
      card.append(node('p', '12+ reps moves you to ' + load(nextPlateWeight(weight)) + ' next week.'));
    }
    const form = node('form', '');
    form.dataset.id = lift.id;
    form.dataset.week = week;
    const label = node('label', 'Reps completed');
    const input = node('input', '');
    Object.assign(input, {name:'reps', type:'number', inputMode:'numeric', required:true, min:'0', max:'999', step:'1', value:current?.reps ?? ''});
    label.append(input);
    form.append(label, node('button', current ? 'Update set' : 'Log set'));
    card.append(form);
    if (last) {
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
  const reps = Number(new FormData(form).get('reps'));
  const now = new Date();
  const week = weekOf(now);
  if (week !== form.dataset.week) {
    render();
    status.textContent = 'A new week has started. Check your weight before logging.';
    return;
  }
  await save(data => {
    const lift = data.find(item => item.id === form.dataset.id);
    const last = lift.sets.at(-1);
    if (last?.week === week) last.reps = reps;
    else lift.sets.push({week, date:dateKey(now), weight:nextLoad(lift, last), reps});
    return lift.name + ' saved.';
  });
});

function refresh() {
  try { render(); }
  catch { status.textContent = 'Could not read your workout log on this device.'; }
}
refresh();
setup.open = !lifts.children.length;
window.addEventListener('storage', event => { if (event.key === key || event.key === null) refresh(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
