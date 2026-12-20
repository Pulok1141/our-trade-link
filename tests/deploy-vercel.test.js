'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { deploy } = require('../tools/deploy-vercel');

const TOKEN = 'test-token-not-real';
const SHA = 'e44163c191882fff980d7b35da0a06b0703c4d76';
const SITE = 'https://ourtradelink.vercel.app/';

/** A pretend Vercel API: records every call and answers like the real one. */
function fakeVercel({ states = ['BUILDING', 'READY'], liveAfter = 1, failProject = false, authError = false } = {}) {
  const calls = [];
  let polls = 0;
  let siteChecks = 0;
  const reply = (status, body) => ({ ok: status < 400, status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
  async function fetch(url, init = {}) {
    calls.push({ url, method: init.method || 'GET', headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : undefined });
    if (url.startsWith(SITE)) {
      siteChecks++;
      return reply(200, '<script src="js/app.js?v=' + (siteChecks > liveAfter ? SHA.slice(0, 8) : 'old00000') + '"></script>');
    }
    const u = new URL(url);
    if (authError) return reply(403, { error: { code: 'forbidden', message: 'Not authorized' } });
    if (u.pathname === '/v2/user') return reply(200, { user: { defaultTeamId: 'team_main' } });
    if (u.pathname === '/v2/teams') return reply(200, { teams: [{ id: 'team_main' }, { id: 'team_other' }] });
    if (u.pathname === '/v9/projects/our-trade-link') {
      return failProject || u.searchParams.get('teamId') !== 'team_main'
        ? reply(404, { error: { code: 'not_found', message: 'Project not found' } })
        : reply(200, { id: 'prj_test', name: 'our-trade-link' });
    }
    if (u.pathname === '/v13/deployments' && init.method === 'POST') return reply(200, { id: 'dpl_test', readyState: 'QUEUED' });
    if (u.pathname === '/v13/deployments/dpl_test') return reply(200, { id: 'dpl_test', readyState: states[Math.min(polls++, states.length - 1)] });
    return reply(404, { error: { message: 'unexpected ' + u.pathname } });
  }
  return { fetch, calls };
}

const quiet = { log: () => {}, wait: async () => {} };

test('vercel: with no token it only leaves a note, and contacts nobody', async () => {
  const v = fakeVercel();
  const notes = [];
  const r = await deploy({ token: '', sha: SHA, repository: 'Pulok1141/our-trade-link', fetch: v.fetch, log: (m) => notes.push(m) });
  assert.deepStrictEqual(r, { skipped: true });
  assert.strictEqual(v.calls.length, 0);
  assert.match(notes[0], /VERCEL_TOKEN is not set/);
});

test('vercel: publishes this exact commit from the GitHub repository, waits, then checks the live site', async () => {
  const v = fakeVercel({ states: ['BUILDING', 'BUILDING', 'READY'], liveAfter: 2 });
  const r = await deploy({ token: TOKEN, sha: SHA, repository: 'Pulok1141/our-trade-link', site: SITE, fetch: v.fetch, ...quiet });
  assert.deepStrictEqual(r, { state: 'READY', release: 'e44163c1', deployment: 'dpl_test' });

  const post = v.calls.find((c) => c.method === 'POST');
  assert.ok(post.url.startsWith('https://api.vercel.com/v13/deployments?teamId=team_main&'));
  assert.deepStrictEqual(post.body, {
    name: 'our-trade-link', project: 'prj_test', target: 'production',
    gitSource: { type: 'github', org: 'Pulok1141', repo: 'our-trade-link', ref: 'main', sha: SHA },
  });
  // every Vercel call carries the token as a Bearer header, never in the address
  for (const c of v.calls.filter((c) => c.url.startsWith('https://api.vercel.com'))) {
    assert.strictEqual(c.headers.Authorization, 'Bearer ' + TOKEN);
    assert.ok(!c.url.includes(TOKEN));
  }
  assert.strictEqual(v.calls.filter((c) => c.url.includes('/v13/deployments/dpl_test')).length, 3);
  assert.strictEqual(v.calls.filter((c) => c.url.startsWith(SITE)).length, 3);
});

test('vercel: a failed build, a missing project and a refused token are reported, without showing the token', async () => {
  await assert.rejects(
    deploy({ token: TOKEN, sha: SHA, repository: 'Pulok1141/our-trade-link', fetch: fakeVercel({ states: ['BUILDING', 'ERROR'] }).fetch, ...quiet }),
    /build ended with ERROR/);
  await assert.rejects(
    deploy({ token: TOKEN, sha: SHA, repository: 'Pulok1141/our-trade-link', fetch: fakeVercel({ failProject: true }).fetch, ...quiet }),
    /project "our-trade-link" was not found/);
  await assert.rejects(
    deploy({ token: TOKEN, sha: SHA, repository: 'Pulok1141/our-trade-link', fetch: fakeVercel({ authError: true }).fetch, ...quiet }),
    (e) => /Vercel said: Not authorized/.test(e.message) && !e.message.includes(TOKEN));
  await assert.rejects(
    deploy({ token: TOKEN, sha: SHA, repository: 'Pulok1141/our-trade-link', site: SITE, sitePolls: 2, fetch: fakeVercel({ liveAfter: 99 }).fetch, ...quiet }),
    /does not serve release e44163c1/);
});

test('vercel: refuses a short commit id or a malformed repository name', async () => {
  const v = fakeVercel();
  await assert.rejects(deploy({ token: TOKEN, sha: 'e44163c', repository: 'Pulok1141/our-trade-link', fetch: v.fetch, ...quiet }), /full commit id/);
  await assert.rejects(deploy({ token: TOKEN, sha: SHA, repository: 'our-trade-link', fetch: v.fetch, ...quiet }), /owner\/name/);
  assert.strictEqual(v.calls.length, 0);
});
