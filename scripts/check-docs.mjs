// Repository documentation checks; no application dependencies or network access.
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const required = [
  'AGENTS.md', 'README.md', 'LICENSE', 'CONTRIBUTING.md',
  'CODE_OF_CONDUCT.md', 'SECURITY.md', 'CHANGELOG.md',
  'docs/PRODUCT_SPEC.md', 'docs/ARCHITECTURE.md', 'docs/ROADMAP.md',
  'docs/DECISIONS.md', 'docs/TESTING.md', 'docs/BENCHMARKS.md',
  'docs/PROGRESS.md', 'docs/ENVIRONMENT.md', 'docs/SKILLS.md',
  'docs/DEVELOPMENT.md', 'docs/SECURITY_DESIGN.md', 'docs/RELEASING.md',
  '.editorconfig', '.gitattributes', '.gitignore',
  '.github/ISSUE_TEMPLATE/bug_report.md',
  '.github/ISSUE_TEMPLATE/feature_request.md',
  '.github/pull_request_template.md',
];
const errors = [];
const files = [];

/** Collect repository text files without traversing Git or generated dependencies. */
async function walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (['.git', 'node_modules', 'target', 'dist', 'binaries', 'gen', 'release-workers', 'artifacts', 'reports', 'coverage'].includes(entry.name)) continue;
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) await walk(filename);
    else if (entry.isFile() && (entry.name.endsWith('.md') || ['LICENSE', '.editorconfig', '.gitattributes', '.gitignore'].includes(entry.name))) files.push(filename);
  }
}

await walk(root);
const relative = files.map((file) => path.relative(root, file).split(path.sep).join('/'));
for (const name of required) {
  if (!relative.includes(name)) errors.push(`Missing required file: ${name}`);
}

let links = 0;
for (const filename of files) {
  const name = path.relative(root, filename);
  const buffer = await readFile(filename);
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    errors.push(`Invalid UTF-8: ${name}`);
    continue;
  }
  if (!text.endsWith('\n')) errors.push(`Missing final newline: ${name}`);
  if (text.includes('\r')) errors.push(`Expected LF line endings: ${name}`);
  if (/^(<{7}|={7}|>{7})(?: |$)/m.test(text)) errors.push(`Conflict marker: ${name}`);
  if (/[\t ]+$/m.test(text)) errors.push(`Trailing whitespace: ${name}`);
  if (!filename.endsWith('.md')) continue;
  const prose = text.replace(/```[\s\S]*?```/g, '');
  for (const match of prose.matchAll(/\[[^\]\n]+\]\(([^)\s]+)\)/g)) {
    const href = match[1];
    if (/^[a-z][a-z\d+.-]*:/i.test(href) || href.startsWith('#')) continue;
    const destination = path.resolve(path.dirname(filename), decodeURIComponent(href.split('#')[0]));
    links++;
    try {
      await stat(destination);
    } catch {
      errors.push(`Broken local link in ${name}: ${href}`);
    }
  }
}

const editor = await readFile(path.join(root, '.editorconfig'), 'utf8').catch(() => '');
for (const setting of ['root = true', 'charset = utf-8', 'end_of_line = lf', 'insert_final_newline = true']) {
  if (!editor.includes(setting)) errors.push(`Missing editor setting: ${setting}`);
}
const attributes = await readFile(path.join(root, '.gitattributes'), 'utf8').catch(() => '');
if (attributes.trim() !== '* text=auto eol=lf') errors.push('Unexpected Git text normalization policy');
const license = await readFile(path.join(root, 'LICENSE'), 'utf8').catch(() => '');
for (const section of ['Apache License', 'Version 2.0, January 2004', '9. Accepting Warranty', 'END OF TERMS AND CONDITIONS']) {
  if (!license.includes(section)) errors.push(`Missing Apache license section: ${section}`);
}

if (errors.length) {
  for (const error of errors) console.error(error);
  process.exitCode = 1;
} else {
  console.log(`PASS: ${required.length} required files; ${files.length} documentation/convention files; ${links} local links; UTF-8/LF/whitespace, configuration and license markers.`);
}
