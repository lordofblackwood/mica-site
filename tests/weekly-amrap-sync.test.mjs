import test from 'node:test';
import assert from 'node:assert/strict';
import { amrapSnapshot } from '../src/public/micaos/weekly-amrap-history.mjs';
import { encryptSnapshot, decryptSnapshot, syncAmrap } from '../src/public/micaos/weekly-amrap-sync.mjs';

const code = 'pl1_' + 'A'.repeat(43);
const log = (writer, sets) => amrapSnapshot(Object.entries(sets).map(([name, reps]) => ({
  id: 'sbd-' + name, unit: 'lb',
  sets: [{ date: '2026-12-16', week: '2026-12-14', weight: 27500, reps }]
})), writer);

function relay() {
  let body, version = 0;
  const state = {
    async fetcher(url, init) {
      if (init.method !== 'PUT') return body
        ? Response.json({...body, snapshotEtag: JSON.stringify(String(version))})
        : Response.json({error:'Not connected'}, {status:404});
      if (state.race) {
        body = await encryptSnapshot(code, state.race);
        version++;
        state.race = null;
      }
      if (body ? init.headers['If-Match'] !== JSON.stringify(String(version))
               : init.headers['If-None-Match'] !== '*') return new Response(null,{status:412});
      body = JSON.parse(init.body);
      version++;
      return new Response(null,{status:204});
    },
    read: () => decryptSnapshot(code, body, 'amrap'),
    version: () => version,
  };
  return state;
}

test('different devices combine sets, deduplicate, and preserve concurrent edits', async () => {
  const r = relay();
  await syncAmrap(code, log('a',{squat:8}), r);
  r.race = log('c',{squat:8,bench:10});
  const phone = log('b',{deadlift:9});
  const result = await syncAmrap(code, phone, r);
  assert.equal(result.synced,true);
  assert.equal((await r.read()).events.length,3);
  await syncAmrap(code, phone, r);
  assert.equal(r.version(),3);
  await syncAmrap(code, log('b',{deadlift:12}), {...r, previous:result.baseline});
  assert.deepEqual((await r.read()).events.map(e=>e.reps),[8,10,12]);
});

test('conflicts do not block new sets and choices apply only to the reviewed values', async () => {
  const r = relay();
  await syncAmrap(code, log('a',{squat:8}), r);
  const local = log('b',{squat:12,deadlift:9});
  const result = await syncAmrap(code,local,r);
  assert.equal(result.synced,false);
  assert.deepEqual((await r.read()).events.map(e=>e.reps),[8,9]);
  const [{local:{id}, pair}] = result.conflicts;
  const choices = new Map([[id,{pair,use:'remote'}]]);
  const kept = await syncAmrap(code,local,{...r,choices});
  assert.equal((await syncAmrap(code,local,{...r,previous:kept.baseline})).synced,true);
  choices.set(id,{pair,use:'local'});
  r.race = log('c',{squat:7,deadlift:9});
  const retry = await syncAmrap(code,local,{...r,choices});
  assert.equal(retry.synced,false);
  assert.equal((await r.read()).events[0].reps,7);
  choices.set(id,{pair:retry.conflicts[0].pair,use:'local'});
  assert.equal((await syncAmrap(code,local,{...r,choices})).synced,true);
  assert.equal((await r.read()).events[0].reps,12);
});
