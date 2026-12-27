// Run with node --test scripts/test-todo-graph.mjs on Windows. No SDK, credentials or live requests.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const bridge = readFileSync(new URL("../src-tauri/src/todo_graph.ps1", import.meta.url), "utf8");
const start = bridge.indexOf("    if(!(Test-Path -LiteralPath $modulePath)");
const end = bridge.indexOf("    $lists=Read-Pages $base $true");
assert.ok(start > 0 && end > start);
const script = bridge.slice(0, start) + bridge.slice(end);
const offline = script.replace("Invoke-MgGraphRequest @parameters", "Invoke-TestResponse @parameters");
assert.doesNotMatch(offline, /Invoke-MgGraphRequest|Connect-MgGraph -TenantId|Import-Module/);

const mock = `
Add-Type -AssemblyName System.Net.Http
function Invoke-TestResponse($Uri,$Method,$Headers,$Body) {
  $result = [Net.Http.HttpResponseMessage]::new()
  if ($Uri.AbsolutePath -eq '/v1.0/me/todo/lists' -and $Method -eq 'GET') {
    $data = @{value=@(@{id='example';displayName='Tasks';wellknownListName='defaultList'})}
  } elseif ($Uri.AbsolutePath -eq '/v1.0/me/todo/lists/example/tasks/item') {
    $data = @{id='item';title='Original';status='notStarted';'@odata.etag'='current';lastModifiedDateTime='stamp'}
    if ($Method -eq 'PATCH') {
      if ($Headers['If-Match'] -ne 'current') {throw 'request'}
      $data.title = (ConvertFrom-Json -InputObject $Body).title
      $data.'@odata.etag' = 'next'
    } elseif ($Method -eq 'DELETE') {
      if ($Headers['If-Match'] -ne 'current') {throw 'request'}
      $result.StatusCode = 204
      return $result
    } elseif ($Method -ne 'GET') {throw 'request'}
  } else {throw 'request'}
  $result.Content=[Net.Http.StringContent]::new((ConvertTo-Json -InputObject $data -Depth 6))
  return $result
}
`;

function run(request) {
  const shell = join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const result = spawnSync(shell, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", mock + offline], {
    encoding: "utf8", windowsHide: true, timeout: 20000, input: JSON.stringify(request),
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test("PowerShell verifies account and task revisions before writing", { skip: process.platform !== "win32" }, () => {
  const account = createHash("sha256").update("example").digest("base64");
  const base = { list: "example", id: "item", method: "DELETE" };
  const title = "Résumé 🎯 — 'quoted' $value";
  const request = {
    action: "write", account, operations: [
      { ...base, key: "stale", etag: "old" },
      { ...base, key: "stale-time", modified: "old" },
      { ...base, key: "unknown" },
      { ...base, key: "edit", etag: "current", method: "PATCH", body: { title } },
      { ...base, key: "delete", etag: "current" },
    ],
  };
  assert.deepEqual(run({ ...request, account: "other" }), { error: "account" });
  const { results } = run(request);
  assert.deepEqual(results.slice(0, 3).map((r) => r.error), ["conflict", "conflict", "conflict"]);
  assert.equal(results[3].task.text, title);
  assert.equal(results[3].task.etag, "next");
  assert.deepEqual(results[4], { key: "delete", deleted: true });
});
