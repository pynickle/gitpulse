const LANGUAGE_BY_EXTENSION: Record<string, string> = {
  js: 'javascript',
  jsx: 'jsx',
  ts: 'typescript',
  tsx: 'tsx',
  py: 'python',
  rb: 'ruby',
  rs: 'rust',
  go: 'go',
  java: 'java',
  kt: 'kotlin',
  swift: 'swift',
  c: 'c',
  cpp: 'cpp',
  h: 'c',
  hpp: 'cpp',
  cs: 'csharp',
  php: 'php',
  css: 'css',
  scss: 'scss',
  sass: 'sass',
  less: 'less',
  html: 'html',
  htm: 'html',
  xml: 'xml',
  json: 'json',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'toml',
  md: 'markdown',
  sh: 'bash',
  bash: 'bash',
  zsh: 'bash',
  fish: 'bash',
  sql: 'sql',
  graphql: 'graphql',
  gql: 'graphql',
  dockerfile: 'dockerfile',
  vue: 'vue',
  svelte: 'svelte',
  astro: 'astro',
  prisma: 'prisma',
  lua: 'lua',
  r: 'r',
  dart: 'dart',
  ex: 'elixir',
  exs: 'elixir',
  erl: 'erlang',
  hs: 'haskell',
  clj: 'clojure',
  scala: 'scala',
  groovy: 'groovy',
  tex: 'latex',
  tf: 'hcl',
  zig: 'zig',
  nim: 'nim',
  v: 'v',
  vala: 'vala',
};

/** A NUL in this prefix is GitHub's own signal that a blob is binary. */
const BINARY_SNIFF_BYTES = 8000;

export function decodeRepoFileBase64(content: string | null | undefined): Uint8Array<ArrayBuffer> {
  if (!content) return new Uint8Array();

  try {
    const binary = atob(content);
    const bytes = new Uint8Array(binary.length);

    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }

    return bytes;
  } catch {
    return new Uint8Array();
  }
}

export function decodeRepoFileText(bytes: Uint8Array): string {
  if (!bytes.length) return '';

  try {
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
}

export function isBinaryRepoFile(bytes: Uint8Array): boolean {
  if (!bytes.length) return false;

  const limit = Math.min(BINARY_SNIFF_BYTES, bytes.length);
  for (let index = 0; index < limit; index += 1) {
    if (bytes[index] === 0) return true;
  }

  return false;
}

export function formatRepoFileSize(bytes: number): string {
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function resolveRepoFileLanguage(extension: string): string {
  return LANGUAGE_BY_EXTENSION[extension.toLowerCase()] || 'text';
}

export function repoFileExtension(path: string): string {
  if (!path) return '';
  const parts = path.split('.');
  return parts.length > 1 ? parts[parts.length - 1]!.toLowerCase() : '';
}
