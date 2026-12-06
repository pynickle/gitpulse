import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { isSupportedGitVersion, parseGitVersion } from '../../server/utils/git-availability';

let verifiedHostGit = false;

export type HostGitVersionProbe = () => { exitCode: number; stdout: string; stderr: string };

const defaultGitVersionProbe: HostGitVersionProbe = () => {
  const result = Bun.spawnSync(['git', '--version'], { stderr: 'pipe' });
  return {
    exitCode: result.exitCode,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  };
};

/**
 * Codifies `git >= 2.40` as the sole external host CLI prerequisite for the root
 * test suite, failing fast with an actionable diagnostic if missing or outdated.
 */
export function assertHostGitVersion(probe?: HostGitVersionProbe): void {
  if (!probe && verifiedHostGit) return;
  let result: { exitCode: number; stdout: string; stderr: string };
  try {
    result = (probe ?? defaultGitVersionProbe)();
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `GitPulse root tests require git >= 2.40 on PATH, but running \`git --version\` failed: ${detail}`,
      { cause: error }
    );
  }
  if (result.exitCode !== 0) {
    throw new Error(
      `GitPulse root tests require git >= 2.40 on PATH, but running \`git --version\` failed: ${result.stderr.trim() || `exit ${result.exitCode}`}`
    );
  }
  const output = result.stdout.trim();
  const parsed = parseGitVersion(output);
  if (!isSupportedGitVersion(parsed)) {
    throw new Error(
      `GitPulse root tests require git >= 2.40 on PATH, but found "${output || 'unknown'}". Upgrade Git before running the root test suite.`
    );
  }
  if (!probe) verifiedHostGit = true;
}

function buildIsolatedGitEnv(globalConfig: string): Record<string, string> {
  const base: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !/^git_/i.test(key)) {
      base[key] = value;
    }
  }
  base.GIT_CONFIG_NOSYSTEM = '1';
  base.GIT_CONFIG_GLOBAL = globalConfig;
  base.GIT_TERMINAL_PROMPT = '0';
  return base;
}

async function createGitSandbox(repoDirName: string) {
  assertHostGitVersion();
  const root = await mkdtemp(join(tmpdir(), 'gitpulse-test-repo-'));
  const cwd = join(root, repoDirName);
  const globalConfig = join(root, 'empty-gitconfig');
  const emptyHooks = join(root, 'empty-hooks');
  await Promise.all([mkdir(cwd), mkdir(emptyHooks), writeFile(globalConfig, '')]);

  const env = buildIsolatedGitEnv(globalConfig);
  const normalizedHooks = emptyHooks.replaceAll('\\', '/');

  const runGit = async (...args: string[]) => {
    const proc = Bun.spawn(['git', ...args], { cwd, env, stdout: 'pipe', stderr: 'pipe' });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    if (exitCode !== 0) throw new Error(stderr);
    return stdout.trim();
  };

  const cleanup = async () => {
    await rm(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  };

  return { root, cwd, env, normalizedHooks, runGit, cleanup };
}

export interface StackFixtureRepo {
  cwd: string;
  git: (...args: string[]) => Promise<string>;
  commit: (file: string, content: string, title: string) => Promise<string>;
  cleanup: () => Promise<void>;
}

/**
 * Creates an isolated temporary Git repository whose prefix (`gitpulse-test-repo-`)
 * never overlaps `TEMP_DIR_PREFIX` (`gitpulse-stack-`), with host global/system Git
 * configs, templates, hooks, and `core.autocrlf` disabled.
 */
export async function createStackFixtureRepo(): Promise<StackFixtureRepo> {
  const { cwd, normalizedHooks, runGit, cleanup } = await createGitSandbox('repo');

  await runGit('init', '--quiet', '--template=', '-b', 'main');
  await appendFile(
    join(cwd, '.git', 'config'),
    [
      '[user]',
      '\tname = Stack fixture',
      '\temail = fixture@example.test',
      '[commit]',
      '\tgpgsign = false',
      '[core]',
      '\tautocrlf = false',
      `\thooksPath = ${normalizedHooks}`,
      '[receive]',
      '\tdenyCurrentBranch = ignore',
      '',
    ].join('\n')
  );

  const commit = async (file: string, content: string, title: string) => {
    await writeFile(join(cwd, file), content + '\n');
    await runGit('add', '--', file);
    await runGit('commit', '--quiet', '-m', title);
    return runGit('rev-parse', 'HEAD');
  };

  return { cwd, git: runGit, commit, cleanup };
}

export interface FastImportCommit {
  branch: string;
  mark: number;
  from?: number;
  merge?: number;
  message: string;
  author?: { name: string; email: string };
  files?: Record<string, string>;
}

export interface BareStackFixtureRepo {
  cwd: string;
  marks: Record<number, string>;
  git: (...args: string[]) => Promise<string>;
  cleanup: () => Promise<void>;
}

const utf8Encoder = new TextEncoder();

function encodeFastImportStream(commits: readonly FastImportCommit[]): string {
  const chunks: string[] = [];
  let timestamp = 1_700_000_000;
  for (const commit of commits) {
    timestamp += 60;
    const authorName = commit.author?.name ?? 'Stack fixture';
    const authorEmail = commit.author?.email ?? 'fixture@example.test';
    const messageBytes = utf8Encoder.encode(commit.message).byteLength;
    chunks.push(
      `commit refs/heads/${commit.branch}\n`,
      `mark :${commit.mark}\n`,
      `author ${authorName} <${authorEmail}> ${timestamp} +0000\n`,
      `committer Stack fixture <fixture@example.test> ${timestamp} +0000\n`,
      `data ${messageBytes}\n${commit.message}\n`
    );
    if (commit.from !== undefined) chunks.push(`from :${commit.from}\n`);
    if (commit.merge !== undefined) chunks.push(`merge :${commit.merge}\n`);
    if (commit.files) {
      for (const [filePath, rawContent] of Object.entries(commit.files)) {
        const content = `${rawContent}\n`;
        const contentBytes = utf8Encoder.encode(content).byteLength;
        chunks.push(`M 100644 inline ${filePath}\ndata ${contentBytes}\n${content}\n`);
      }
    }
    chunks.push('\n');
  }
  chunks.push('done\n');
  return chunks.join('');
}

/**
 * Builds a real bare Git remote in two Git spawns (`git init --bare` + `git fast-import`)
 * and returns every exported commit SHA keyed by its numeric mark.
 */
export async function createBareStackFixture(
  commits: readonly FastImportCommit[]
): Promise<BareStackFixtureRepo> {
  const { root, cwd, env, normalizedHooks, runGit, cleanup } = await createGitSandbox('remote.git');
  const marksFile = join(root, 'marks.txt');

  await runGit('init', '--bare', '--quiet', '--template=', '-b', 'main');
  await appendFile(
    join(cwd, 'config'),
    ['[core]', '\tautocrlf = false', `\thooksPath = ${normalizedHooks}`, ''].join('\n')
  );

  const stream = encodeFastImportStream(commits);
  const importer = Bun.spawn(['git', 'fast-import', '--quiet', `--export-marks=${marksFile}`], {
    cwd,
    env,
    stdin: new TextEncoder().encode(stream),
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [importStderr, importExit] = await Promise.all([
    new Response(importer.stderr).text(),
    importer.exited,
  ]);
  if (importExit !== 0) throw new Error(`git fast-import failed: ${importStderr}`);

  const marks: Record<number, string> = {};
  const marksText = await readFile(marksFile, 'utf8');
  for (const line of marksText.split(/\r?\n/)) {
    const match = /^:(\d+)\s+([0-9a-f]{40})$/.exec(line.trim());
    if (match) marks[Number(match[1])] = match[2]!;
  }

  return { cwd, marks, git: runGit, cleanup };
}
