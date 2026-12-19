import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile() && entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

test('all backend API routes derive caller user_id from verified session auth and never from request body', () => {
  const apiDir = path.resolve('D:\\Businesses\\Game-Adda\\Website\\gameadda-backend\\src\\app\\api');
  const files = walk(apiDir);
  assert.ok(files.length > 0, 'Expected API route files');

  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    // Ensure no route reads body.user_id / body.userId / parsed.data.userId / parsed.data.user_id
    assert.doesNotMatch(src, /body\.(user_id|userId)\b/, `Unsafe body user_id read in ${file}`);
    assert.doesNotMatch(src, /parsed\.data\.(user_id|userId)\b/, `Unsafe parsed.data user_id read in ${file}`);
  }
});

test('matchmaking route uses single-transaction enter_matchmaking_atomic RPC', () => {
  const mmRoute = fs.readFileSync(
    path.resolve('D:\\Businesses\\Game-Adda\\Website\\gameadda-backend\\src\\app\\api\\multiplayer\\matchmaking\\route.js'),
    'utf8'
  );
  assert.match(mmRoute, /rpc\('enter_matchmaking_atomic'/);
  assert.match(mmRoute, /p_user_id:\s*auth\.user\.id/);
});
