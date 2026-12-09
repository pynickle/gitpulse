import { describe, expect, test } from 'bun:test';

import { getReleaseAssetVisual } from '../app/utils/getReleaseAssetVisual';

const asset = (name: string, content_type?: string) => ({ name, content_type });

describe('getReleaseAssetVisual', () => {
  test('matches suffixes case-insensitively and prefers the longest compound suffix', () => {
    const archPkg = getReleaseAssetVisual(asset('gitpulse-x86_64.pkg.tar.zst'));
    const tarArchive = getReleaseAssetVisual(asset('gitpulse-linux.tar.zst'));
    const checksum = getReleaseAssetVisual(asset('CHECKSUMS.txt.sha256'));
    const upperExe = getReleaseAssetVisual(asset('GitPulse-Setup.EXE'));

    expect(archPkg).toMatchObject({ tone: 'installer', suffix: 'pkg.tar.zst' });
    expect(tarArchive).toMatchObject({ tone: 'archive', suffix: 'tar.zst' });
    expect(checksum).toMatchObject({ tone: 'check', suffix: 'sha256' });
    expect(upperExe).toMatchObject({ tone: 'installer', suffix: 'exe' });
  });

  test('reads bare checksum manifests and signature sidecars as check artifacts', () => {
    for (const name of [
      'build.zip.minisig',
      'build.zip.sig',
      'build.zip.asc',
      'build.zip.sha256sum',
    ]) {
      expect(getReleaseAssetVisual(asset(name)).tone).toBe('check');
    }
    for (const name of ['SHA256SUMS', 'checksums.txt', 'SHA512SUMS.txt']) {
      expect(getReleaseAssetVisual(asset(name, 'text/plain')).tone).toBe('check');
    }
  });

  test('lets the filename suffix beat a disagreeing content type', () => {
    expect(getReleaseAssetVisual(asset('gitpulse-1.0.0.zip', 'application/pdf'))).toMatchObject({
      tone: 'archive',
      suffix: 'zip',
    });
  });

  test('falls back to content type without reporting a suffix when the name has none', () => {
    const zip = getReleaseAssetVisual(asset('latest', 'application/zip'));
    const png = getReleaseAssetVisual(asset('preview', 'image/png; charset=binary'));

    expect(zip.tone).toBe('archive');
    expect(zip.suffix).toBeUndefined();
    expect(png.tone).toBe('media');
    expect(png.suffix).toBeUndefined();
  });

  test('falls back to unknown when neither filename nor content type identifies the asset', () => {
    expect(getReleaseAssetVisual(asset('gitpulse-1.0.0.unknownext')).tone).toBe('unknown');
    const license = getReleaseAssetVisual(asset('LICENSE', 'application/octet-stream'));
    expect(license.tone).toBe('unknown');
    expect(license.suffix).toBeUndefined();
  });
});
