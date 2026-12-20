// Plain developer web inspector for VaultKV (no external assets or frameworks)
function renderStyles() {
  return `<style>
  body { font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; margin: 24px; max-width: 880px; background: #f6f6f2; color: #1e2226; }
  h1 { font-size: 20px; margin: 0 0 6px; }
  p.sub { margin: 0 0 18px; color: #57606a; font-size: 13px; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
  fieldset { background: #ffffff; border: 1px solid #d0d7de; padding: 12px 14px; margin: 0 0 14px; }
  legend { font-weight: 600; font-size: 13px; padding: 0 6px; }
  label { display: block; font-size: 13px; margin: 6px 0; }
  input { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; padding: 5px 7px; border: 1px solid #afb8c1; width: 100%; box-sizing: border-box; margin-top: 3px; }
  button { font-size: 13px; padding: 6px 12px; border: 1px solid #8c959f; background: #eaeef2; color: #1e2226; cursor: pointer; margin: 6px 6px 0 0; }
  button:hover { background: #dfe5eb; }
  pre {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12px; background: #ffffff; border: 1px solid #d0d7de;
    padding: 10px; overflow: auto; max-height: 260px; margin: 6px 0 0;
  }
  table { width: 100%; border-collapse: collapse; font-family: ui-monospace, monospace; font-size: 12px; margin-top: 8px; }
  th, td { border: 1px solid #d0d7de; padding: 5px 8px; text-align: left; }
  th { background: #f0f2f4; }
</style>`;
}


function renderControls(ttlHtml) {
  return `  <div class="grid">
    <fieldset>
      <legend>Write / Update Key</legend>
      <form id="setForm">
        <label>Key <input id="kSet" required placeholder="user:1"></label>
        <label>Value <input id="vSet" required placeholder='{"role":"admin"}'></label>
        ${ttlHtml}
        <button type="submit">SET Key</button>
      </form>
    </fieldset>
    <fieldset>
      <legend>Lookup / Delete</legend>
      <label>Key <input id="kGet" placeholder="user:1"></label>
      <button type="button" id="btnGet">GET Key</button>
      <button type="button" id="btnDel">DEL Key</button>
      <pre id="lookupOut">idle</pre>
    </fieldset>
  </div>
  <fieldset>
    <legend>Prefix Scan &amp; Compaction</legend>
    <label>Prefix <input id="prefixInput" placeholder="user: (blank = all keys)"></label>
    <button type="button" id="btnScan">SCAN Keys</button>
    <button type="button" id="btnCompact">Run COMPACT</button>
    <button type="button" id="btnStats">Refresh STATS</button>
    <div id="scanWrap"></div>
  </fieldset>
  <fieldset>
    <legend>Engine Telemetry</legend>
    <pre id="statsOut">loading...</pre>
  </fieldset>`;
}


function renderClientScript() {
  return `<script>
const outLookup = document.getElementById('lookupOut');
const outStats = document.getElementById('statsOut');
const scanWrap = document.getElementById('scanWrap');

async function req(url, opts) {
  const res = await fetch(url, opts);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
  return data;
}

async function refreshStats() {
  try {
    const st = await req('/api/stats');
    outStats.textContent = JSON.stringify(st, null, 2);
  } catch (err) {
    outStats.textContent = 'error: ' + err.message;
  }
}

function renderTable(items) {
  scanWrap.textContent = '';
  if (!items || items.length === 0) {
    const p = document.createElement('p');
    p.textContent = '(no matching keys)';
    scanWrap.appendChild(p);
    return;
  }
  const tbl = document.createElement('table');
  const hdr = document.createElement('tr');
  for (const h of ['Key', 'Value', 'Seq']) {
    const th = document.createElement('th');
    th.textContent = h;
    hdr.appendChild(th);
  }
  tbl.appendChild(hdr);
  for (const row of items) {
    const tr = document.createElement('tr');
    for (const val of [row.key, row.value, String(row.seq)]) {
      const td = document.createElement('td');
      td.textContent = val;
      tr.appendChild(td);
    }
    tbl.appendChild(tr);
  }
  scanWrap.appendChild(tbl);
}

document.getElementById('setForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const key = document.getElementById('kSet').value;
  const value = document.getElementById('vSet').value;
  const ttlRaw = document.getElementById('ttl').value.trim();
  const ttlMs = ttlRaw ? Number.parseInt(ttlRaw, 10) : 0;
  try {
    const res = await req('/api/set', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key, value, ttlMs })
    });
    outLookup.textContent = JSON.stringify(res, null, 2);
    await refreshStats();
  } catch (err) {
    outLookup.textContent = 'error: ' + err.message;
  }
});

document.getElementById('btnGet').addEventListener('click', async () => {
  const key = document.getElementById('kGet').value;
  try {
    const res = await req('/api/get?key=' + encodeURIComponent(key));
    outLookup.textContent = JSON.stringify(res, null, 2);
  } catch (err) {
    outLookup.textContent = 'error: ' + err.message;
  }
});

document.getElementById('btnDel').addEventListener('click', async () => {
  const key = document.getElementById('kGet').value;
  try {
    const res = await req('/api/del?key=' + encodeURIComponent(key), { method: 'DELETE' });
    outLookup.textContent = JSON.stringify(res, null, 2);
    await refreshStats();
  } catch (err) {
    outLookup.textContent = 'error: ' + err.message;
  }
});

document.getElementById('btnScan').addEventListener('click', async () => {
  const prefix = document.getElementById('prefixInput').value;
  try {
    const res = await req('/api/scan?prefix=' + encodeURIComponent(prefix) + '&limit=50');
    renderTable(res.items);
  } catch (err) {
    scanWrap.textContent = 'error: ' + err.message;
  }
});

document.getElementById('btnCompact').addEventListener('click', async () => {
  try {
    const res = await req('/api/compact', { method: 'POST' });
    outLookup.textContent = JSON.stringify(res, null, 2);
    await refreshStats();
  } catch (err) {
    outLookup.textContent = 'error: ' + err.message;
  }
});

document.getElementById('btnStats').addEventListener('click', refreshStats);
refreshStats();
</script>`;
}

export function renderPlaygroundHtml(version = '1.0.0') {
  const styles = renderStyles();
  const body = renderControls(`<label>TTL ms <input id="ttl" type="number" min="0" placeholder="0"></label>`);
  const script = renderClientScript();
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>VaultKV Playground</title>
${styles}
</head>
<body>
  <h1>VaultKV Local Playground (v${version})</h1>
  <p class="sub">Embedded LSM-tree inspection panel over node:http (zero dependencies)</p>
${body}
${script}
</body>
</html>`;
}
