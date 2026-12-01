"""Testes locais do gerador; nunca conecta ao Supabase real."""
import contextlib
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "backup_seguro_cjv.py"
spec = importlib.util.spec_from_file_location("cjv_secure_backup", SCRIPT)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


class SafeBackupTests(unittest.TestCase):
    def test_rejects_traversal(self):
        for text in ("../secret", "a/../secret", "/absolute", "a\\b", "./file", "a//file", "a/\x00b", "C:/token"):
            with self.subTest(name=text), self.assertRaises(ValueError):
                mod.safe_object_path(text)

    def test_allows_nested_storage_path(self):
        self.assertEqual(str(mod.safe_object_path("owner/audit/photo.webp")), str(Path("owner/audit/photo.webp")))

    def test_refuses_wrong_supabase_project(self):
        with tempfile.TemporaryDirectory() as t:
            secret = Path(t) / "pgpass"
            secret.touch()
            source = self.env(secret)
            source["CJV_PGUSER"] = "postgres.outro-projeto"
            with self.assertRaisesRegex(ValueError, "não parece pertencer"):
                mod.require_environment(source)

    @staticmethod
    def env(pgpass):
        return {
            "CJV_PGHOST": "aws-0-us-east-1.pooler.supabase.com", "CJV_PGPORT": "5432",
            "CJV_PGUSER": "postgres.ebzsxyxuezugfaumyorn", "CJV_PGDATABASE": "postgres",
            "PGPASSFILE": str(pgpass), "CJV_AGE_RECIPIENT": "age1" + "q" * 59
        }

    def test_refuses_missing_password_file(self):
        e = self.env("/inexistente/pgpass")
        with self.assertRaisesRegex(ValueError, "PGPASSFILE"):
            mod.require_environment(e)

    def test_refuses_missing_storage_files(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaisesRegex(RuntimeError, "ausente"):
                mod.check_storage([{"name": "a/photo.jpg", "size": "15"}], Path(d))

    def test_refuses_wrong_storage_size(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "a" / "photo.jpg"
            path.parent.mkdir()
            path.write_bytes(b"pic")
            with self.assertRaisesRegex(RuntimeError, "Tamanho"):
                mod.check_storage([{"name": "a/photo.jpg", "size": "50"}], Path(d))

    def test_storage_hash(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "owner" / "audit" / "photo.jpg"
            path.parent.mkdir(parents=True)
            path.write_bytes(b"DADO FICTICIO PARA TESTE")
            got = mod.check_storage([{"name": "owner/audit/photo.jpg", "size": str(path.stat().st_size)}], Path(d))
            self.assertEqual(got[0]["sha256"], mod.sha256_file(path))

    def test_successful_simulated_backup_is_encrypted_and_has_receipt(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            pgpass = root / "pgpass"
            pgpass.write_text("DADO FICTICIO PARA TESTE", encoding="utf8")
            storage = root / "storage"
            photo = storage / "owner" / "audit" / "photo.jpg"
            photo.parent.mkdir(parents=True)
            photo.write_bytes(b"DADO FICTICIO PARA TESTE: imagem")
            counts = {"audits": 3, "audit_revisions": 44, "audit_evidence": 1,
                      "profiles": 2, "audit_participation_requests": 0, "storage_objects": 1}
            objects = [{"name": "owner/audit/photo.jpg", "size": str(photo.stat().st_size)}]

            def fake_run(args, *, env, text, capture_output, check, timeout):
                command = args[0]
                if command == "psql":
                    sql = args[-1]
                    return subprocess.CompletedProcess(args, 0, json.dumps(objects[0]) + "\n" if "row_to_json" in sql else json.dumps(counts) + "\n", "")
                if command == "pg_dump":
                    Path(args[args.index("--file") + 1]).write_bytes(b"FAKEPGDMP" * 100)
                    return subprocess.CompletedProcess(args, 0, "", "")
                if command == "pg_restore":
                    return subprocess.CompletedProcess(args, 0, "TABLE public audits\nTABLE public audit_evidence\nTABLE public audit_revisions\n", "")
                if command == "age":
                    Path(args[args.index("-o") + 1]).write_bytes(b"ENCRYPTED TEST DATA" * 20)
                    return subprocess.CompletedProcess(args, 0, "", "")
                raise AssertionError("Comando inesperado")

            with patch.object(mod.shutil, "which", return_value="/bin/fake"), patch.object(mod.subprocess, "run", side_effect=fake_run):
                archive, receipt = mod.make_backup(root / "secure", storage, self.env(pgpass))
            self.assertTrue(archive.is_file())
            self.assertTrue(receipt.is_file())
            body = json.loads(receipt.read_text(encoding="utf8"))
            self.assertEqual(body["counts"], counts)
            self.assertEqual(body["objects_checked"], 1)
            self.assertEqual(body["restoration_test"], "PENDING")
            self.assertEqual(body["sha256"], mod.sha256_file(archive))
            self.assertEqual(len(list((root / "secure").glob(".tmp-cjv-*"))), 0)

    def test_failed_encryption_removes_partial_ciphertext(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            pgpass = root / "pgpass"
            pgpass.touch()
            counts = {"storage_objects": 0}
            def fake_run(args, *, env, text, capture_output, check, timeout):
                command = args[0]
                if command == "pg_dump":
                    Path(args[args.index("--file") + 1]).write_bytes(b"FAKEPGDMP" * 100)
                    return subprocess.CompletedProcess(args, 0, "", "")
                if command == "pg_restore":
                    return subprocess.CompletedProcess(args, 0, "TABLE public audits\nTABLE public audit_evidence\nTABLE public audit_revisions\n", "")
                if command == "age":
                    Path(args[args.index("-o") + 1]).write_bytes(b"unfinished")
                    return subprocess.CompletedProcess(args, 1, "", "")
                raise AssertionError(command)
            with patch.object(mod.shutil, "which", return_value="/bin/fake"), patch.object(mod, "current_counts", return_value=counts), patch.object(mod, "listed_objects", return_value=[]), patch.object(mod.subprocess, "run", side_effect=fake_run):
                with self.assertRaisesRegex(RuntimeError, "Falha no comando age"):
                    mod.make_backup(root / "output", None, self.env(pgpass))
            self.assertFalse(list((root / "output").glob("*.age")))
            self.assertFalse(list((root / "output").glob("*.recibo.json")))

    def test_failed_dump_produces_no_backup_or_receipt(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            pgpass = root / "pgpass"
            pgpass.touch()
            with patch.object(mod.shutil, "which", return_value="/bin/fake"), patch.object(mod, "current_counts", return_value={"storage_objects": 0}), patch.object(mod, "listed_objects", return_value=[]), patch.object(mod, "run_checked", side_effect=RuntimeError("falha simulada")):
                with self.assertRaisesRegex(RuntimeError, "falha simulada"):
                    mod.make_backup(root / "output", None, self.env(pgpass))
            self.assertFalse(list((root / "output").glob("*.age")))

if __name__ == "__main__":
    unittest.main()

