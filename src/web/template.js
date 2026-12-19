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
fetch('/api/stats').then((r) => r.json()).then((d) => {
  document.getElementById('statsOut').textContent = JSON.stringify(d, null, 2);
}).catch(() => {});
</script>`;
}

export function renderPlaygroundHtml(version = '1.0.0') {
  const styles = renderStyles();
  const body = renderControls(`<label>TTL ms <input id="ttl" placeholder="0"></label>`);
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
  <p class="sub">Embedded LSM-tree inspection panel running over node:http</p>
${body}
${script}
</body>
</html>`;
}
