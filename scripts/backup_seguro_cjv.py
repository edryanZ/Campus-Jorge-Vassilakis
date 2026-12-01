#!/usr/bin/env python3
"""Backup criptografado do CJV a partir de um computador autorizado.

Somente leitura no banco; nenhum dado pessoal é enviado ao GitHub.
Requer PostgreSQL client tools (pg_dump, pg_restore, psql) e age instalados.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from datetime import datetime, timezone

EXPECTED_PROJECT = "ebzsxyxuezugfaumyorn"
BUCKET = "audit-evidence"


def safe_object_path(name: str) -> Path:
    if not isinstance(name, str) or not name or name.startswith("/") or "\\" in name:
        raise ValueError("Nome de objeto Storage inválido")
    parts = name.split("/")
    if any(part in ("", ".", "..") or ":" in part or "\x00" in part for part in parts):
        raise ValueError("Caminho Storage inseguro")
    if any(any(ord(c) < 32 for c in part) for part in parts) or not re.fullmatch(r"[A-Za-z0-9._/-]+", name):
        raise ValueError("Nome de objeto fora do padrão seguro do CJV")
    return Path(*parts)


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        while block := stream.read(1024 * 1024):
            digest.update(block)
    return digest.hexdigest()


def require_environment(source: dict[str, str]) -> tuple[dict[str, str], str]:
    keys = {"PGHOST": "CJV_PGHOST", "PGPORT": "CJV_PGPORT",
            "PGUSER": "CJV_PGUSER", "PGDATABASE": "CJV_PGDATABASE"}
    pg = {name: source.get(env_name, "").strip() for name, env_name in keys.items()}
    pgpass = source.get("PGPASSFILE", "").strip()
    recipient = source.get("CJV_AGE_RECIPIENT", "").strip()
    if any(not value for value in pg.values()) or not pgpass or not recipient:
        raise ValueError("Defina CJV_PGHOST, CJV_PGPORT, CJV_PGUSER, CJV_PGDATABASE, PGPASSFILE e CJV_AGE_RECIPIENT")
    if EXPECTED_PROJECT not in (pg["PGHOST"] + pg["PGUSER"]):
        raise ValueError("Conexão não parece pertencer ao Supabase do CJV: operação cancelada")
    if pg["PGDATABASE"] != "postgres" or not pg["PGPORT"].isdigit():
        raise ValueError("Confirme banco postgres e porta numérica")
    if not Path(pgpass).is_file():
        raise ValueError("Arquivo PGPASSFILE não encontrado; não forneça senha no código")
    if not recipient.startswith("age1") or len(recipient) < 40:
        raise ValueError("Destinatário age inválido")
    pg["PGPASSFILE"] = pgpass
    for key in ("PGPASSWORD", "PGSERVICE", "PGSERVICEFILE"):
        pg.pop(key, None)
    return pg, recipient


def run_checked(args: list[str], env: dict[str, str], *, capture: bool = True) -> subprocess.CompletedProcess[str]:
    try:
        result = subprocess.run(args, env=env, text=True, capture_output=capture, check=False, timeout=900)
    except subprocess.TimeoutExpired as error:
        raise RuntimeError(f"Tempo excedido no comando {args[0]}; backup abortado") from error
    except OSError as error:
        raise RuntimeError(f"Ferramenta não iniciou: {args[0]}") from error
    if result.returncode:
        # Não incluir stdout/stderr: pg_dump pode ecoar dados ou detalhes de conexão.
        raise RuntimeError(f"Falha no comando {args[0]} (código {result.returncode}); revise a conexão e as permissões")
    return result


def psql_lines(sql: str, env: dict[str, str]) -> list[str]:
    result = run_checked(["psql", "--no-psqlrc", "--no-align", "--tuples-only",
                          "--set", "ON_ERROR_STOP=1", "--command", sql], env)
    return [line for line in result.stdout.splitlines() if line.strip()]


def current_counts(env: dict[str, str]) -> dict[str, int]:
    sql = """SELECT json_build_object(
      'audits',(SELECT count(*) FROM public.audits),
      'audit_revisions',(SELECT count(*) FROM public.audit_revisions),
      'audit_evidence',(SELECT count(*) FROM public.audit_evidence),
      'profiles',(SELECT count(*) FROM public.profiles),
      'audit_participation_requests',(SELECT count(*) FROM public.audit_participation_requests),
      'storage_objects',(SELECT count(*) FROM storage.objects WHERE bucket_id='audit-evidence')
    )::text"""
    lines = psql_lines(sql, env)
    if len(lines) != 1:
        raise RuntimeError("Resposta inesperada ao conferir contagens")
    data = json.loads(lines[0])
    if set(data) != {"audits", "audit_revisions", "audit_evidence", "profiles", "audit_participation_requests", "storage_objects"}:
        raise RuntimeError("Contagens incompletas")
    return {key: int(value) for key, value in data.items()}


def listed_objects(env: dict[str, str]) -> list[dict[str, str | None]]:
    sql = """SELECT row_to_json(s)::text FROM (
      SELECT name,metadata->>'size' AS size
      FROM storage.objects WHERE bucket_id='audit-evidence' ORDER BY name
    ) AS s"""
    data = [json.loads(line) for line in psql_lines(sql, env)]
    names: set[str] = set()
    for entry in data:
        name = entry["name"]
        safe_object_path(name)
        if name in names:
            raise RuntimeError("Objeto Storage duplicado")
        names.add(name)
    return data


def check_storage(files: list[dict[str, str | None]], directory: Path | None) -> list[dict[str, str | int]]:
    if files and directory is None:
        raise RuntimeError("O Storage possui arquivos: informe --storage-dir com TODOS os arquivos baixados")
    if directory is not None and not directory.is_dir():
        raise ValueError("Pasta de objetos Storage não encontrada")
    matched = []
    for item in files:
        name = item["name"]
        rel = safe_object_path(name)
        path = directory.joinpath(rel) if directory is not None else None
        if path is None or not path.is_file() or path.is_symlink():
            raise RuntimeError(f"Arquivo do Storage ausente: {name}")
        actual = path.stat().st_size
        remote_size = item.get("size")
        if remote_size not in (None, "") and actual != int(remote_size):
            raise RuntimeError(f"Tamanho de objeto Storage divergente: {name}")
        matched.append({"name": name, "size": actual, "sha256": sha256_file(path)})
    return matched


def assert_outside_repository(output_dir: Path) -> None:
    repo = Path(__file__).resolve().parent.parent
    try:
        output_dir.resolve().relative_to(repo)
    except ValueError:
        return
    raise ValueError("A pasta de backup não pode ficar dentro do repositório Git")


def make_backup(output_dir: Path, storage_dir: Path | None, env_source: dict[str, str]) -> tuple[Path, Path]:
    pg, recipient = require_environment(env_source)
    tools = ("psql", "pg_dump", "pg_restore", "age")
    missing = [name for name in tools if shutil.which(name) is None]
    if missing:
        raise RuntimeError("Instale as ferramentas: " + ", ".join(missing))
    output_dir = output_dir.expanduser().resolve()
    assert_outside_repository(output_dir)
    output_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    if storage_dir is not None:
        storage_dir = storage_dir.expanduser().resolve()
        if storage_dir == output_dir or output_dir in storage_dir.parents:
            raise ValueError("A pasta de fotografias não deve estar dentro da pasta de saída")
    env = dict(os.environ)
    env.pop("PGPASSWORD", None)
    env.update(pg)
    env["PGSSLMODE"] = "require"
    env["PGCONNECT_TIMEOUT"] = "12"
    before = current_counts(env)
    objects = listed_objects(env)
    if len(objects) != before["storage_objects"]:
        raise RuntimeError("Contagem de arquivos do Storage mudou; tente novamente com banco estável")
    files = check_storage(objects, storage_dir)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    name = f"cjv-backup-{stamp}"
    encrypted = output_dir / f"{name}.tar.gz.age"
    receipt = output_dir / f"{name}.recibo.json"
    if encrypted.exists() or receipt.exists():
        raise RuntimeError("Já existe backup com este identificador")
    with tempfile.TemporaryDirectory(prefix=".tmp-cjv-", dir=output_dir) as tmp:
        stage = Path(tmp)
        dump = stage / "postgres-completo.dump"
        run_checked(["pg_dump", "--format=custom", "--file", str(dump)], env)
        if dump.stat().st_size < 128:
            raise RuntimeError("O dump do PostgreSQL está incompleto")
        contents = run_checked(["pg_restore", "--list", str(dump)], env).stdout
        for item in ("public audits", "public audit_evidence", "public audit_revisions"):
            if item not in contents:
                raise RuntimeError(f"Dump sem a tabela obrigatória: {item}")
        after = current_counts(env)
        after_objects = listed_objects(env)
        if before != after or objects != after_objects:
            raise RuntimeError("Banco ou Storage mudaram durante o backup; nenhum arquivo será liberado")
        manifest = {
            "format": "CJV_SECURE_BACKUP_V1", "created_at_utc": stamp,
            "postgres_sha256": sha256_file(dump), "postgres_bytes": dump.stat().st_size,
            "counts": before, "bucket": BUCKET, "storage_files": files,
            "notes": ["Cópia criptografada; restore somente em ambiente de teste.",
                      "pg_dump não inclui objetos binários do Supabase Storage: os arquivos foram anexados separadamente.",
                      "Credenciais, segredos de Auth/SMTP e papéis globais requerem configuração separada."]
        }
        manifest_path = stage / "manifest.json"
        manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf8")
        archive = stage / "backup.tar.gz"
        with tarfile.open(archive, "w:gz") as tar:
            tar.add(dump, arcname="postgres-completo.dump", recursive=False)
            tar.add(manifest_path, arcname="manifest.json", recursive=False)
            for item in files:
                tar.add(storage_dir.joinpath(safe_object_path(item["name"])),
                        arcname="storage/audit-evidence/" + item["name"], recursive=False)
        try:
            run_checked(["age", "-r", recipient, "-o", str(encrypted), str(archive)], env)
            if not encrypted.is_file() or encrypted.stat().st_size < 128:
                raise RuntimeError("Arquivo criptografado incompleto")
            data = {"format": "CJV_SECURE_BACKUP_RECEIPT_V1", "created_at_utc": stamp,
                    "file": encrypted.name, "sha256": sha256_file(encrypted),
                    "encrypted_bytes": encrypted.stat().st_size, "counts": before,
                    "objects_checked": len(files), "restoration_test": "PENDING"}
            receipt.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf8")
        except Exception:
            encrypted.unlink(missing_ok=True)
            receipt.unlink(missing_ok=True)
            raise
    return encrypted, receipt


def main() -> int:
    parser = argparse.ArgumentParser(description="Backup criptografado de banco e fotos do CJV")
    parser.add_argument("--output-dir", required=True, type=Path, help="Pasta fora do Git (preferencialmente disco criptografado)")
    parser.add_argument("--storage-dir", type=Path, help="Fotos do bucket audit-evidence baixadas antes, mantendo os caminhos originais")
    args = parser.parse_args()
    try:
        archive, receipt = make_backup(args.output_dir, args.storage_dir, dict(os.environ))
    except (ValueError, RuntimeError, OSError, subprocess.SubprocessError) as error:
        print(f"BACKUP NÃO CONCLUÍDO: {error}", file=sys.stderr)
        return 1
    print("BACKUP CRIPTOGRAFADO GERADO: " + str(archive))
    print("RECIBO DE INTEGRIDADE: " + str(receipt))
    print("PENDENTE: testar descriptografia e restauração em banco isolado; não testar no Supabase de produção.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

