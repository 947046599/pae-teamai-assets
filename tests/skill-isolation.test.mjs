import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(TEST_DIR, '..');
const INFERENCE_ROOT = path.join(ROOT, 'skills', 'inference');

function walk(directory) {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...walk(fullPath));
    else files.push(fullPath);
  }
  return files;
}

test('each skill has self-contained runtime/test code and valid SKILL.md frontmatter', () => {
  const skills = fs.readdirSync(INFERENCE_ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  assert.deepEqual(skills, [
    'pae-calculator',
    'pae-host',
    'pae-html-workbench',
    'pae-workload',
  ]);

  for (const skill of skills) {
    const skillRoot = path.join(INFERENCE_ROOT, skill);
    const skillRootPrefix = `${skillRoot}${path.sep}`;
    const skillDoc = fs.readFileSync(path.join(skillRoot, 'SKILL.md'), 'utf8');
    const name = skillDoc.match(/^---\r?\n[\s\S]*?^name:\s*(.+)$/m)?.[1]?.trim();
    const description = skillDoc.match(/^---\r?\n[\s\S]*?^description:\s*(.+)$/m)?.[1]?.trim();
    assert.equal(name, skill, `${skill} frontmatter name mismatch`);
    assert.ok(description, `${skill} frontmatter description is empty`);

    const codeFiles = walk(skillRoot).filter((filePath) =>
      filePath.endsWith('.mjs') && !filePath.includes(`${path.sep}vendor${path.sep}`));
    for (const filePath of codeFiles) {
      const source = fs.readFileSync(filePath, 'utf8');
      assert.ok(!source.includes('manifest/'), `${filePath} references root manifest`);
      assert.ok(!source.includes('REPO_ROOT'), `${filePath} references repository root`);
      const importPattern = /(?:from\s+|import\s*\()\s*['"](\.{1,2}\/[^'"]+)['"]/g;
      for (const match of source.matchAll(importPattern)) {
        const resolved = path.resolve(path.dirname(filePath), match[1]);
        assert.ok(
          resolved.startsWith(skillRootPrefix),
          `${filePath} imports outside skill: ${match[1]}`,
        );
      }
    }
  }
});
