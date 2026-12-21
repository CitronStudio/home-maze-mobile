// dist/ を gh-pages ブランチに置いて GitHub Pages に公開する（npm run deploy）。
// GitHub Actions を使わない方式。gh-pages ブランチは毎回ビルド結果だけの 1 コミットに置き換える。
import { execSync } from 'node:child_process';
import { mkdtempSync, cpSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const run = (cmd, cwd) => execSync(cmd, { cwd, stdio: 'inherit' });
const out = (cmd) => execSync(cmd).toString().trim();

const remote = out('git remote get-url origin');
const name = out('git config user.name');
const email = out('git config user.email');
const rev = out('git rev-parse --short HEAD');

const dir = mkdtempSync(join(tmpdir(), 'hm-pages-'));
try {
  cpSync('dist', dir, { recursive: true });
  writeFileSync(join(dir, '.nojekyll'), '');
  run('git init -q -b gh-pages', dir);
  run(`git -c user.name="${name}" -c user.email="${email}" add -A`, dir);
  run(`git -c user.name="${name}" -c user.email="${email}" commit -q -m "deploy ${rev}"`, dir);
  run(`git push -f "${remote}" gh-pages`, dir);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
