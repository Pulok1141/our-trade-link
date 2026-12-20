/*!
 * Publishes the newest version of the website on Vercel (https://ourtradelink.vercel.app).
 * GitHub runs this after every change, once all tests pass (see .github/workflows/pages.yml).
 *  - Vercel builds the commit straight from the public GitHub repository (vercel.json runs tools/build-static.js)
 *  - it waits for the build, then checks that the website really serves the new release
 * Needs the VERCEL_TOKEN secret in the GitHub repository. Without it, it says so and stops without an error,
 * so GitHub Pages keeps publishing as usual. The token is never printed.
 */
'use strict';

const API = 'https://api.vercel.com';
const DONE = ['READY', 'ERROR', 'CANCELED'];

async function deploy(opts) {
  const {
    token, sha, repository, ref = 'main', project = 'our-trade-link', site,
    fetch = globalThis.fetch, log = console.log,
    wait = (ms) => new Promise((r) => setTimeout(r, ms)),
    pollMs = 5000, maxPolls = 120, sitePolls = 24,
  } = opts;

  if (!token) {
    log('::notice::VERCEL_TOKEN is not set in this repository, so the Vercel copy was not updated. ' +
      'Add it under Settings > Secrets and variables > Actions to update Vercel automatically.');
    return { skipped: true };
  }
  if (!/^[0-9a-f]{40}$/i.test(String(sha || ''))) throw new Error('GITHUB_SHA must be a full commit id');
  const [org, repo] = String(repository || '').split('/');
  if (!org || !repo) throw new Error('GITHUB_REPOSITORY must look like owner/name');

  async function call(method, path, body) {
    const res = await fetch(API + path, {
      method,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch (e) { data = {}; }
    if (!res.ok) {
      const why = (data.error && (data.error.message || data.error.code)) || ('HTTP ' + res.status);
      const err = new Error('Vercel said: ' + why + ' (' + method + ' ' + path.split('?')[0] + ')');
      err.status = res.status;
      throw err;
    }
    return data;
  }

  // find the team that holds the project (the token may belong to one or several teams)
  const me = await call('GET', '/v2/user');
  const teamIds = [me.user && me.user.defaultTeamId];
  try {
    const t = await call('GET', '/v2/teams');
    (t.teams || []).forEach((x) => teamIds.push(x.id));
  } catch (e) { /* a token limited to one team may not list teams */ }
  let team = null;
  let projectId = null;
  for (const id of [...new Set(teamIds.filter(Boolean)), '']) {
    try {
      const p = await call('GET', '/v9/projects/' + encodeURIComponent(project) + (id ? '?teamId=' + encodeURIComponent(id) : ''));
      team = id; projectId = p.id; break;
    } catch (e) {
      if (e.status !== 404 && e.status !== 403) throw e;
    }
  }
  if (!projectId) throw new Error('The Vercel project "' + project + '" was not found for this VERCEL_TOKEN');
  const q = team ? '?teamId=' + encodeURIComponent(team) : '';

  const release = sha.slice(0, 8).toLowerCase();
  const created = await call('POST', '/v13/deployments' + (q ? q + '&' : '?') + 'skipAutoDetectionConfirmation=1', {
    name: project,
    project: projectId,
    target: 'production',
    gitSource: { type: 'github', org, repo, ref, sha },
  });
  log('Vercel is building release ' + release + ' (deployment ' + created.id + ')');

  let state = created.readyState || created.status;
  for (let i = 0; !DONE.includes(state); i++) {
    if (i >= maxPolls) throw new Error('The Vercel build took too long (still ' + state + ')');
    await wait(pollMs);
    const d = await call('GET', '/v13/deployments/' + encodeURIComponent(created.id) + q);
    state = d.readyState || d.status;
  }
  if (state !== 'READY') throw new Error('The Vercel build ended with ' + state + '. Open the project on vercel.com to see its build log.');
  log('Vercel build ready');

  if (site) {
    for (let i = 0; i < sitePolls; i++) {
      try {
        const res = await fetch(site + (site.includes('?') ? '&' : '?') + 'release=' + release, { headers: { 'Cache-Control': 'no-cache' } });
        const html = await res.text();
        if (res.ok && html.includes('?v=' + release)) {
          log('Live: ' + site + ' now serves release ' + release);
          return { state, release, deployment: created.id };
        }
      } catch (e) { /* try again */ }
      await wait(pollMs);
    }
    throw new Error(site + ' does not serve release ' + release + ' yet');
  }
  return { state, release, deployment: created.id };
}

module.exports = { deploy };

if (require.main === module) {
  deploy({
    token: process.env.VERCEL_TOKEN,
    sha: process.env.GITHUB_SHA,
    repository: process.env.GITHUB_REPOSITORY,
    ref: process.env.GITHUB_REF_NAME || 'main',
    project: process.env.VERCEL_PROJECT || 'our-trade-link',
    site: process.env.VERCEL_SITE || 'https://ourtradelink.vercel.app/',
  }).catch((e) => {
    console.error('::error::' + e.message);
    process.exit(1);
  });
}
