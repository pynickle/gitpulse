"""Unit tests for Flutter Android packaging and release-notes scripts."""

from __future__ import annotations

import base64
import contextlib
import hashlib
import io
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock
import zipfile

import flutter_release_notes
import package_android


def _run_package_android(
    argv: list[str], env: dict[str, str] | None = None
) -> tuple[int, str, str]:
    stdout = io.StringIO()
    stderr = io.StringIO()
    patch_ctx = (
        mock.patch.dict(os.environ, env, clear=False)
        if env is not None
        else contextlib.nullcontext()
    )
    with patch_ctx, contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
        try:
            package_android.main(argv)
        except SystemExit as exc:
            code = exc.code if isinstance(exc.code, int) else 1
            if isinstance(exc.code, str):
                stderr.write(exc.code)
            return code, stdout.getvalue(), stderr.getvalue()
    return 0, stdout.getvalue(), stderr.getvalue()


class SplitApkVersionCodeTests(unittest.TestCase):
    def test_uses_flutter_abi_multipliers(self) -> None:
        code, stdout, _ = _run_package_android(["version-code", "--build-number", "7"])
        self.assertEqual(code, 0)
        self.assertEqual(
            json.loads(stdout),
            {
                "arm64-v8a": 2007,
                "armeabi-v7a": 1007,
                "x86_64": 4007,
            },
        )


class ReleaseVersionValidationTests(unittest.TestCase):
    def test_accepts_matching_flutter_tag_and_rejects_oversized_build_number(self) -> None:
        with tempfile.TemporaryDirectory(prefix="gitpulse-flutter-version-") as tmp:
            root = Path(tmp)
            output = root / "github-output.txt"
            (root / "pubspec.yaml").write_text(
                "name: gitpulse\nversion: 1.2.3+9\n", encoding="utf-8"
            )

            code, _, _ = _run_package_android(
                ["--root", str(root), "validate-version"],
                env={
                    "GITHUB_OUTPUT": str(output),
                    "GITHUB_REF_NAME": "flutter-v1.2.3",
                    "GITHUB_REF_TYPE": "tag",
                },
            )
            self.assertEqual(code, 0)
            self.assertEqual(
                output.read_text(encoding="utf-8"),
                "version=1.2.3\nbuild_number=9\n",
            )

            (root / "pubspec.yaml").write_text(
                "name: gitpulse\nversion: 1.2.3+2099996001\n", encoding="utf-8"
            )
            code, _, stderr = _run_package_android(["--root", str(root), "validate-version"])
            self.assertNotEqual(code, 0)
            self.assertIn("2099996000", stderr)

    def test_rejects_tag_that_does_not_match_pubspec(self) -> None:
        with tempfile.TemporaryDirectory(prefix="gitpulse-flutter-tag-") as tmp:
            root = Path(tmp)
            (root / "pubspec.yaml").write_text(
                "name: gitpulse\nversion: 1.2.3+9\n", encoding="utf-8"
            )

            code, _, stderr = _run_package_android(
                ["--root", str(root), "validate-version"],
                env={
                    "GITHUB_REF_NAME": "flutter-v9.9.9",
                    "GITHUB_REF_TYPE": "tag",
                },
            )
            self.assertNotEqual(code, 0)
            self.assertIn("flutter-v1.2.3", stderr)


class AndroidSigningPropertiesTests(unittest.TestCase):
    def test_escapes_gradle_special_characters_and_writes_private_keystore(self) -> None:
        with tempfile.TemporaryDirectory(prefix="gitpulse-android-signing-") as tmp:
            root = Path(tmp)
            keystore_path = root / "release.jks"
            code, _, _ = _run_package_android(
                ["--root", str(root), "write-signing"],
                env={
                    "EXPECTED_CERT_SHA256": "ab",
                    "GITPULSE_ANDROID_KEY_ALIAS": "release",
                    "GITPULSE_ANDROID_KEY_PASSWORD": "secret",
                    "GITPULSE_ANDROID_KEYSTORE_PATH": str(keystore_path),
                    "GITPULSE_ANDROID_STORE_PASSWORD": "a=b:c\\d\ne",
                    "KEYSTORE_BASE64": base64.b64encode(b"keystore-bytes").decode("ascii"),
                },
            )
            self.assertEqual(code, 0)
            self.assertEqual(keystore_path.read_bytes(), b"keystore-bytes")
            properties = (root / "android" / "key.properties").read_text(encoding="utf-8")
            self.assertIn("storePassword=a\\=b\\:c\\\\d\\ne\n", properties)


class ReleaseAssetsTests(unittest.TestCase):
    def test_requires_three_split_apks_symbol_archive_and_checksums(self) -> None:
        with tempfile.TemporaryDirectory(prefix="gitpulse-release-assets-") as tmp:
            directory = Path(tmp) / "distributions"
            directory.mkdir()
            for name in [
                *package_android.release_binary_names("1.2.3"),
                package_android.symbols_archive_name("1.2.3"),
            ]:
                path = directory / name
                path.write_bytes(name.encode("utf-8"))
                package_android.write_checksum(path)

            code, _, _ = _run_package_android(
                ["assert-assets", "--dir", str(directory), "--version", "1.2.3"]
            )
            self.assertEqual(code, 0)

            (directory / "GitPulse-flutter-v1.2.3-android.apk").write_bytes(b"universal")
            code, _, stderr = _run_package_android(
                ["assert-assets", "--dir", str(directory), "--version", "1.2.3"]
            )
            self.assertNotEqual(code, 0)
            self.assertIn("GitPulse-flutter-v1.2.3-android.apk", stderr)

    def test_reads_only_abi_directories_stored_in_apk(self) -> None:
        with tempfile.TemporaryDirectory(prefix="gitpulse-apk-abis-") as tmp:
            apk = Path(tmp) / "sample.apk"
            with zipfile.ZipFile(apk, "w") as archive:
                archive.writestr("lib/arm64-v8a/libapp.so", b"arm64")
                archive.writestr("lib/x86_64/", b"")

            self.assertEqual(package_android.abis_in_apk(apk), {"arm64-v8a"})


class DartDebugSymbolArchiveTests(unittest.TestCase):
    def _create_fixture(self, root: Path) -> None:
        (root / "pubspec.yaml").write_text("version: 1.2.3+9\n", encoding="utf-8")
        dist = root / "build" / "distributions"
        symbols = root / "build" / "symbols"
        dist.mkdir(parents=True)
        symbols.mkdir()
        for abi, platform in package_android.SYMBOL_PLATFORMS.items():
            apk = dist / f"GitPulse-flutter-v1.2.3-android-{abi}.apk"
            apk.write_bytes(abi.encode("utf-8"))
            package_android.write_checksum(apk)
            (symbols / f"app.{platform}.symbols").write_bytes(
                f"symbols-{abi}".encode("utf-8")
            )

    def _package_symbols(self, root: Path) -> tuple[int, str, str]:
        return _run_package_android(
            ["--root", str(root), "package-symbols"],
            env={
                "GITHUB_SHA": "a" * 40,
                "GITHUB_RUN_ID": "12345",
                "GITHUB_RUN_ATTEMPT": "2",
            },
        )

    def test_archives_all_abi_symbols_with_build_identity_and_apk_hashes(self) -> None:
        with tempfile.TemporaryDirectory(prefix="gitpulse-dart-symbols-") as tmp:
            root = Path(tmp)
            self._create_fixture(root)

            code, _, _ = self._package_symbols(root)
            self.assertEqual(code, 0)

            directory = root / "build" / "distributions"
            archive_path = directory / "GitPulse-flutter-v1.2.3-android-symbols.zip"
            with zipfile.ZipFile(archive_path) as archive:
                manifest = json.loads(archive.read("manifest.json"))
                files = {
                    name: archive.read(name).decode("utf-8")
                    for name in archive.namelist()
                    if name != "manifest.json"
                }

            self.assertEqual(manifest["version"], "1.2.3")
            self.assertEqual(manifest["build_number"], 9)
            self.assertEqual(manifest["commit"], "a" * 40)
            self.assertEqual(manifest["run_id"], "12345")
            self.assertEqual(manifest["run_attempt"], "2")

            platforms = {
                "arm64-v8a": "android-arm64",
                "armeabi-v7a": "android-arm",
                "x86_64": "android-x64",
            }
            self.assertEqual(sorted(manifest["abis"].keys()), sorted(platforms.keys()))
            self.assertEqual(len(files), 3)
            for abi, platform in platforms.items():
                name = f"app.{platform}.symbols"
                self.assertEqual(files[name], f"symbols-{abi}")
                self.assertEqual(
                    manifest["abis"][abi],
                    {
                        "apk": f"GitPulse-flutter-v1.2.3-android-{abi}.apk",
                        "apk_sha256": hashlib.sha256(abi.encode("utf-8")).hexdigest(),
                        "symbols": name,
                        "symbols_sha256": hashlib.sha256(
                            f"symbols-{abi}".encode("utf-8")
                        ).hexdigest(),
                    },
                )

            code, _, _ = _run_package_android(
                ["assert-assets", "--dir", str(directory), "--version", "1.2.3"]
            )
            self.assertEqual(code, 0)

            # The release validator must reject a corrupt diagnostic archive too.
            archive_path.write_bytes(b"corrupt")
            code, _, stderr = _run_package_android(
                ["assert-assets", "--dir", str(directory), "--version", "1.2.3"]
            )
            self.assertNotEqual(code, 0)
            self.assertIn("Checksum does not match", stderr)

    def test_rejects_missing_or_empty_symbols_before_creating_archive(self) -> None:
        for state in ("missing", "empty"):
            with self.subTest(state=state):
                with tempfile.TemporaryDirectory(prefix="gitpulse-dart-symbols-") as tmp:
                    root = Path(tmp)
                    self._create_fixture(root)
                    symbol = root / "build" / "symbols" / "app.android-arm.symbols"
                    if state == "missing":
                        symbol.unlink()
                    else:
                        symbol.write_text("", encoding="utf-8")

                    code, _, stderr = self._package_symbols(root)
                    self.assertNotEqual(code, 0)
                    self.assertIn(
                        "Missing or empty Dart debug symbols: app.android-arm.symbols",
                        stderr,
                    )
                    self.assertFalse(
                        (
                            root
                            / "build"
                            / "distributions"
                            / "GitPulse-flutter-v1.2.3-android-symbols.zip"
                        ).exists()
                    )


class ReleaseDownloadTableTests(unittest.TestCase):
    def test_links_shipped_android_apks_and_omits_universal_apk(self) -> None:
        with tempfile.TemporaryDirectory(prefix="gitpulse-release-notes-") as tmp:
            root = Path(tmp)
            notes = root / "notes.md"
            body = root / "body.md"
            notes.write_text("## Changes\n\n- Timeline filters\n", encoding="utf-8")

            flutter_release_notes.main(
                [
                    "--version",
                    "1.2.3",
                    "--notes",
                    str(notes),
                    "--output",
                    str(body),
                    "--repository",
                    "pynickle/gitpulse",
                ]
            )

            rendered = body.read_text(encoding="utf-8")
            self.assertIn("## Changes", rendered)
            self.assertIn("Download for Android, by device ABI:", rendered)
            for filename in (
                "GitPulse-flutter-v1.2.3-android-arm64-v8a.apk",
                "GitPulse-flutter-v1.2.3-android-armeabi-v7a.apk",
                "GitPulse-flutter-v1.2.3-android-x86_64.apk",
            ):
                self.assertIn(
                    f"https://github.com/pynickle/gitpulse/releases/download/flutter-v1.2.3/{filename}",
                    rendered,
                )
            self.assertIn('alt="APK ARMv8"', rendered)
            self.assertIn('alt="APK ARMv7"', rendered)
            self.assertIn('alt="APK x64"', rendered)
            self.assertNotIn("GitPulse-flutter-v1.2.3-android.apk", rendered)
            self.assertNotIn("windows", rendered)


if __name__ == "__main__":
    unittest.main()
