#!/usr/bin/env python3
"""Homologação local de navegador: dados fictícios, IndexedDB real, zero acesso externo."""
import argparse
import base64
import csv
import functools
import io
import json
import http.server
import pathlib
import shutil
import subprocess
import threading
import zipfile
from urllib.parse import urlparse

ROOT = pathlib.Path(__file__).resolve().parents[1]
FAKE_REMOTE = """
'use strict';
globalThis.AUDIT_REMOTE = Object.freeze({
  configured: false,
  getAccess: async () => ({canAudit:true, active:true, admin:false, role:'AUDITOR', offline:false, userId:'AUDITOR-FICTICIO'}),
  sessionUser: async () => ({id:'AUDITOR-FICTICIO', email:'teste@example.invalid'}),
  ownerKey: async () => 'AUDITOR-FICTICIO',
  onAuthStateChange() {},
  listActiveOccupancy: async () => [],
  listMyParticipation: async () => [],
  listPrivateHistory: async () => [],
  listAccessibleAudits: async () => [],
  listAuditParticipationRequests: async () => []
});
"""

class LocalHandler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if urlparse(self.path).path == "/supabase-config.js":
            self.send_response(200)
            self.send_header("Content-Type", "application/javascript")
            self.end_headers()
            self.wfile.write(b"globalThis.SUPABASE_CONFIG = {};")
        else:
            super().do_GET()

    def end_headers(self):
        # Restringe inclusive requisições iniciadas dentro do service worker.
        self.send_header("Content-Security-Policy", "connect-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'")
        super().end_headers()

    def log_message(self, *_args):
        pass

def run_browser(browser, origin, viewport, mobile):
    from playwright.sync_api import expect
    context = browser.new_context(viewport=viewport, is_mobile=mobile,
                                  has_touch=mobile, service_workers="block")
    try:
        def isolate(route):
            url = urlparse(route.request.url)
            if f"{url.scheme}://{url.netloc}" != origin:
                route.abort()
            elif url.path == "/audit-remote.js":
                route.fulfill(status=200, content_type="application/javascript", body=FAKE_REMOTE)
            else:
                route.continue_()
        context.route("**/*", isolate)
        page = context.new_page()
        alerts, errors = [], []
        def dismiss(dialog):
            alerts.append(dialog.message)
            dialog.dismiss()
        page.on("dialog", dismiss)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(origin + "/", wait_until="domcontentloaded")
        page.wait_for_function("globalThis.AUDIT_APP && globalThis.AUDIT_STORAGE && globalThis.CAMPUS_INSIGHTS")
        assert page.evaluate("AUDIT_REMOTE.configured === false")
        plan = page.evaluate("""() => {
          const plan = CJV_SAMPLE_PLAN.build(AUDIT_DATA.environments);
          return {
            validated: plan.validated,
            selected: plan.selected.map(e => e.environmentId),
            representatives: plan.representativeGroups.map(g => g.selected?.environmentId),
            pending: plan.pendingIdentification.map(e => e.environmentId),
            registry: AUDIT_DATA.environments
          };
        }""")
        assert plan["validated"]
        assert plan["representatives"] == ["BLOCO-A-SALA-2", "BLOCO-C-SALA-12", "BLOCO-D-SALA-18"]
        assert not set(plan["selected"]).intersection(plan["pending"])
        assert "BLOCO-G-SALA-30" in plan["pending"]
        assert not any(e["blockId"] in ("bloco-j", "bloco-k") or str(e["roomNumber"]) == "29"
                       for e in plan["registry"])
        room = next(e["mapId"] for e in plan["registry"] if e["environmentId"] == "BLOCO-A-SALA-2")

        def open_room(map_id=room):
            page.locator(f'.map-feature[data-id="{map_id}"]').press("Enter")
            page.locator(".audit-action:visible").click()
            expect(page.locator("#auditModal")).to_be_visible()
            expect(page.locator("#auditContent .audit-step-count")).to_be_visible(timeout=10000)
        open_room()
        expect(page.locator(".audit-step-count")).to_contain_text("Etapa 1 de 3")
        page.locator('[name="inspector"]').fill("DADO FICTÍCIO PARA TESTE")
        page.locator("[data-next]").click()
        expect(page.locator(".audit-step-count")).to_contain_text("Etapa 2 de 3")
        for name, value in {"total":"10", "led":"11", "fluorescent":"4",
                            "other":"0", "working":"9", "defective":"1"}.items():
            page.locator(f'[name="{name}"]').fill(value)
        page.locator("[data-next]").click()
        expect(page.locator(".audit-step-count")).to_contain_text("Etapa 2 de 3")
        assert alerts, "A quantidade inválida não gerou alerta."
        context.set_offline(True)
        page.locator('[name="led"]').fill("6")
        # Fecha, recarrega e recupera o registro no IndexedDB real.
        page.get_by_role("button", name="Fechar auditoria", exact=True).click()
        expect(page.locator("#auditModal")).to_be_hidden(timeout=10000)
        context.set_offline(False)
        page.reload(wait_until="domcontentloaded")
        open_room()
        expect(page.locator(".audit-step-count")).to_contain_text("Etapa 2 de 3")
        expect(page.locator('[name="total"]')).to_have_value("10")
        expect(page.locator('[name="led"]')).to_have_value("6")
        page.locator("[data-review-confirm]").check()
        page.locator("[data-next]").click()
        expect(page.locator(".audit-step-count")).to_contain_text("Etapa 3 de 3")
        expect(page.locator("[data-complete]")).to_have_text("Concluir coleta")
        expect(page.locator("[data-evidence]")).to_be_visible()
        photo = None
        if not mobile:
            photo = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j9ioAAAAASUVORK5CYII=")
            page.locator("[data-evidence]").set_input_files({
                "name": "DADO FICTÍCIO PARA TESTE.png", "mimeType": "image/png", "buffer": photo
            })
        page.locator("[data-complete]").click()
        expect(page.locator("#auditContent")).to_contain_text("Auditoria concluída", timeout=10000)
        record = page.evaluate("""async () => {
          const records = await AUDIT_STORAGE.listAudits();
          return records.find(r => r.status === 'COMPLETED');
        }""")
        assert record and record["collectionScope"] == "lighting"
        assert record["isPublic"] is False and record["syncState"] == "LOCAL_ONLY"
        assert record["data"]["lighting"]["led"] == "6"
        assert "airConditioning" not in record["data"] and "equipment" not in record["data"]
        assert record["data"]["identification"]["inspector"] == "DADO FICTÍCIO PARA TESTE"
        await_metrics = page.evaluate("""async () => {
          await CAMPUS_INSIGHTS.refresh();
          return CAMPUS_INSIGHTS.summarizeLighting(await AUDIT_STORAGE.listAudits());
        }""")
        assert await_metrics["ledShare"] == 60 and await_metrics["workingShare"] == 90
        assert len(record["evidenceIds"]) == int(photo is not None)
        if photo is not None:
            page.reload(wait_until="domcontentloaded")
            stored_photo = page.evaluate("""async id => {
              const evidence = await AUDIT_STORAGE.getEvidence(id);
              return Array.from(new Uint8Array(await evidence.blob.arrayBuffer()));
            }""", record["evidenceIds"][0])
            assert bytes(stored_photo) == photo
        else:
            page.locator("[data-done]").click()
        page.evaluate("CAMPUS_INSIGHTS.refresh()")
        expect(page.locator("#indicatorCoverage")).to_contain_text(f"1/{len(plan['selected'])} ambiente(s)")
        page.locator("#lightingCompletedResults > summary").click()
        page.locator("#lightingSampleControl > summary").click()
        groups = page.locator("#lightingSampleGroups").text_content().splitlines()
        assert len(groups) == 3 and "Sala 2" in groups[0] and "avaliado" in groups[0], groups
        for button, expected_column, expected_value in [
            ("#lightingExportRooms", "ID ambiente", "BLOCO-A-SALA-2"),
            ("#lightingExportSummary", "Nível", "Conjunto")
        ]:
            with page.expect_download() as download:
                page.locator(button).click()
            path = pathlib.Path(download.value.path())
            content = path.read_text(encoding="utf-8-sig")
            rows = list(csv.DictReader(content.splitlines(), delimiter=";"))
            assert rows[0][expected_column] == expected_value
            assert "sem extrapolação para o campus" in rows[0]["Limite metodológico"]
            assert "Amostra não definida" not in content and "DADO FICTÍCIO PARA TESTE" not in content

        legacy = next(e for e in plan["registry"] if e["environmentId"] == "BLOCO-C-SALA-12")
        page.evaluate("""async environment => {
          await AUDIT_STORAGE.saveAudit({
            auditId: 'AUDIT-FICTICIO-LEGADO', environmentId: environment.environmentId,
            ownerId: 'AUDITOR-FICTICIO', status: 'IN_PROGRESS', currentStep: 2,
            syncState: 'LOCAL_ONLY', mutationId: 'MUTACAO-FICTICIA',
            data: {identification: {inspector: 'DADO FICTÍCIO PARA TESTE'},
              airConditioning: {notes: 'DADO FICTÍCIO PARA TESTE'}},
            evidenceIds: [], nonConformities: [], reviewedSteps: {}
          });
        }""", legacy)
        open_room(legacy["mapId"])
        expect(page.locator(".audit-step-count")).to_contain_text("Etapa 3 de 9")
        expect(page.locator('[name="notes"]')).to_have_value("DADO FICTÍCIO PARA TESTE")
        assert not errors, f"Erros JavaScript: {errors}"
        evidence_check = "foto preservada" if photo else "conclusão sem foto"
        print(f"PASS: {viewport['width']}x{viewport['height']} — coleta, retomada, legado, amostra, CSV e {evidence_check}")
    finally:
        context.close()

def run_offline_pwa(browser, origin):
    from playwright.sync_api import expect
    context = browser.new_context()
    try:
        page = context.new_page()
        page.goto(origin + "/manifest.webmanifest")
        page.evaluate("""async () => {
          await caches.open('campus-auditoria-versao-anterior-ficticia');
          await caches.open('cache-ficticio-de-outro-aplicativo');
        }""")
        page.goto(origin + "/", wait_until="domcontentloaded")
        page.wait_for_function("navigator.serviceWorker.controller !== null", timeout=10000)
        keys = page.evaluate("() => caches.keys()")
        assert "campus-auditoria-versao-anterior-ficticia" not in keys
        assert "cache-ficticio-de-outro-aplicativo" in keys
        context.set_offline(True)
        response = page.reload(wait_until="domcontentloaded")
        assert response and response.from_service_worker
        page.wait_for_function("globalThis.CAMPUS_INSIGHTS && globalThis.CJV_SAMPLE_PLAN")
        expect(page.locator("#mapViewport")).to_be_visible()
        assert page.evaluate("AUDIT_REMOTE.configured === false")
        print("PASS: PWA instalada, cache anterior removido e mapa reaberto sem rede")
    finally:
        context.close()


def run_backup_restore(browser, origin):
    from playwright.sync_api import expect

    def open_test_page(context):
        def isolate(route):
            url = urlparse(route.request.url)
            if f"{url.scheme}://{url.netloc}" != origin:
                route.abort()
            elif url.path == "/audit-remote.js":
                route.fulfill(content_type="application/javascript", body=FAKE_REMOTE)
            else:
                route.continue_()

        context.route("**/*", isolate)
        page = context.new_page()
        page.on("dialog", lambda dialog: dialog.accept())
        page.goto(origin + "/", wait_until="domcontentloaded")
        assert page.evaluate("AUDIT_REMOTE.configured === false")
        return page

    photo = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j9ioAAAAASUVORK5CYII=")
    source_context = browser.new_context(service_workers="block")
    target_context = browser.new_context(service_workers="block")
    try:
        source = open_test_page(source_context)
        source.evaluate("""async bytes => {
          const base = {ownerId:'AUDITOR-FICTICIO', status:'DRAFT', syncState:'PENDING',
            mutationId:'MUTACAO-FICTICIA', serverRevision:4, evidenceIds:[],
            data:{identification:{inspector:'DADO FICTÍCIO PARA TESTE'}}};
          const completed = {...base, auditId:'COLETA-FICTICIA', environmentId:'BLOCO-A-SALA-2',
            collectionScope:'lighting', status:'COMPLETED', syncState:'SYNCED',
            lastSyncedAt:'2026-12-10T12:00:00Z', evidenceIds:['FOTO-FICTICIA'],
            data:{...base.data, lighting:{total:'10',led:'6'}}};
          await AUDIT_STORAGE.saveAudit(completed);
          await AUDIT_STORAGE.saveAudit({...base, auditId:'RASCUNHO-FICTICIO',
            environmentId:'BLOCO-C-SALA-12', collectionScope:'lighting', evidenceIds:['FOTO-AUSENTE']});
          await AUDIT_STORAGE.saveAudit({...base, auditId:'LEGADO-FICTICIO',
            environmentId:'BLOCO-D-SALA-18', status:'IN_PROGRESS'});
          await AUDIT_STORAGE.saveAudit({...base, auditId:'OUTRA-CONTA-FICTICIA',
            environmentId:'BLOCO-D-SALA-18', ownerId:'OUTRO-AUDITOR-FICTICIO'});
          await AUDIT_STORAGE.saveEvidence({evidenceId:'FOTO-FICTICIA', auditId:completed.auditId,
            mimeType:'image/png', syncState:'SYNCED', blob:new Blob([new Uint8Array(bytes)], {type:'image/png'})});
          await AUDIT_STORAGE.saveConflict({conflictId:'CONFLITO-FICTICIO', sourceAuditId:completed.auditId,
            ownerId:base.ownerId, resolutionState:'UNRESOLVED',
            localSnapshot:completed, remoteSnapshot:{...completed, serverRevision:5}});
        }""", list(photo))
        with source.expect_download() as download:
            source.locator("#exportAuditBackupBtn").evaluate("(button) => button.click()")
        assert "PARCIAL" in download.value.suggested_filename
        archive = pathlib.Path(download.value.path()).read_bytes()
        with zipfile.ZipFile(io.BytesIO(archive)) as zip_file:
            assert zip_file.testzip() is None
            photo_path = "fotografias/COLETA-FICTICIA/FOTO-FICTICIA.png"
            assert set(zip_file.namelist()) == {"manifest.json", photo_path}
            assert zip_file.read(photo_path) == photo
            manifest = json.loads(zip_file.read("manifest.json"))
        assert len(manifest["audits"]) == 3 and manifest["incomplete"]
        assert manifest["missingLocalEvidenceRecordCount"] == 1
        assert all(audit["ownerId"] == "AUDITOR-FICTICIO" for audit in manifest["audits"])

        target = open_test_page(target_context)
        assert target.evaluate("AUDIT_STORAGE.listAudits()") == []
        status = target.locator("#restoreAuditBackupStatus")

        def restore(payload, message):
            target.locator("#restoreAuditBackupInput").set_input_files({
                "name": "DADO-FICTICIO-PARA-TESTE.zip", "mimeType": "application/zip", "buffer": payload
            })
            expect(status).to_contain_text(message)

        restore(archive, "3 auditoria(s) nova(s), 1 fotografia(s) recuperada(s)")
        expect(status).to_contain_text("1 foto(s) sem arquivo no backup")
        target.reload(wait_until="domcontentloaded")
        snapshot = """async () => {
          const state = await AUDIT_STORAGE.readBackupSnapshot();
          const evidence = await Promise.all(state.evidence.map(async ({blob, ...info}) =>
            ({...info, bytes:blob ? Array.from(new Uint8Array(await blob.arrayBuffer())) : null})));
          return {...state, evidence};
        }"""
        restored = target.evaluate(snapshot)
        records = {audit["auditId"]: audit for audit in restored["audits"]}
        assert {key: audit["status"] for key, audit in records.items()} == {
            "COLETA-FICTICIA": "COMPLETED", "RASCUNHO-FICTICIO": "DRAFT", "LEGADO-FICTICIO": "IN_PROGRESS"
        }
        assert all(audit["syncState"] == "CONFLICT" and audit["lastSyncedAt"] is None
                   and audit["serverRevision"] == 4 for audit in records.values())
        assert records["COLETA-FICTICIA"]["collectionScope"] == "lighting"
        assert target.evaluate("""async () => AUDIT_DATA.stepsFor(
            await AUDIT_STORAGE.getAudit('LEGADO-FICTICIO')).length""") == 9
        evidence = {item["evidenceId"]: item for item in restored["evidence"]}
        assert evidence["FOTO-AUSENTE"]["syncState"] == "ERROR"
        assert evidence["FOTO-FICTICIA"]["auditId"] == "COLETA-FICTICIA"
        assert bytes(evidence["FOTO-FICTICIA"]["bytes"]) == photo
        assert restored["conflicts"][0]["conflictId"] == "CONFLITO-FICTICIO"
        assert restored["conflicts"][0]["resolutionState"] == "UNRESOLVED"

        def rebuilt_manifest(change):
            updated = json.loads(json.dumps(manifest))
            change(updated)
            return bytes(target.evaluate("""async ({updated, path, bytes}) => {
              const archive = await AUDIT_BACKUP.buildZip([
                {name:'manifest.json', blob:new Blob([JSON.stringify(updated)])},
                {name:path, blob:new Blob([new Uint8Array(bytes)])}
              ]);
              return Array.from(new Uint8Array(await archive.arrayBuffer()));
            }""", {"updated": updated, "path": photo_path, "bytes": list(photo)}))

        divergent = rebuilt_manifest(lambda data: data["audits"][0]["data"]["lighting"].update(total="99"))
        restore(divergent, "3 auditoria(s) existente(s) preservada(s)")
        restore(rebuilt_manifest(lambda data: data["audits"].append(data["audits"][0])), "duplicado")
        restore(rebuilt_manifest(lambda data: data["audits"][0].update(ownerId="OUTRO-AUDITOR-FICTICIO")),
                "outra conta ou dispositivo legado")
        restore(b"ZIP ficticio invalido", "Restauração não efetuada")
        damaged = archive.replace(photo, bytes([photo[0] ^ 1]) + photo[1:], 1)
        assert damaged != archive
        restore(damaged, "CRC")
        assert target.evaluate(snapshot) == restored
        target.evaluate("""async () => {
          const photo = await AUDIT_STORAGE.getEvidence('FOTO-FICTICIA');
          await AUDIT_STORAGE.saveEvidence({...photo, auditId:'LEGADO-FICTICIO'});
        }""")
        collision = target.evaluate(snapshot)
        restore(archive, "já está vinculado a outra auditoria")
        assert target.evaluate(snapshot) == collision
        print("PASS: backup ZIP real, restauração em novo IndexedDB e rejeição de entradas inválidas")
    finally:
        source_context.close()
        target_context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--chromium", default=shutil.which("chromium") or shutil.which("chromium-browser"))
    parser.add_argument("--sem-regressao", action="store_true", help="Executa somente os testes no navegador.")
    args = parser.parse_args()
    from playwright.sync_api import sync_playwright
    regression = 0
    if not args.sem_regressao:
        tests = sorted(str(p) for p in (ROOT / "tests").glob("*.test.cjs"))
        regression = subprocess.run(["node", "--test", *tests], cwd=ROOT, check=False).returncode
    handler = functools.partial(LocalHandler, directory=str(ROOT))
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        origin = f"http://127.0.0.1:{server.server_port}"
        try:
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(headless=True, executable_path=args.chromium)
                try:
                    run_browser(browser, origin, {"width":1280,"height":800}, False)
                    run_browser(browser, origin, {"width":390,"height":844}, True)
                    run_offline_pwa(browser, origin)
                    run_backup_restore(browser, origin)
                finally:
                    browser.close()
        finally:
            server.shutdown()
            thread.join()
    if regression:
        raise SystemExit(regression)
    print("Homologação local concluída. Supabase real e Android físico não foram testados.")

if __name__ == "__main__":
    main()
