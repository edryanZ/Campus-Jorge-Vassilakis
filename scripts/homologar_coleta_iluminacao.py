#!/usr/bin/env python3
"""Homologação local de navegador: dados fictícios, IndexedDB real, zero acesso externo."""
import argparse
import functools
import http.server
import pathlib
import shutil
import subprocess
import threading
from urllib.parse import urlparse

ROOT = pathlib.Path(__file__).resolve().parents[1]
FAKE_REMOTE = """
'use strict';
globalThis.AUDIT_REMOTE = Object.freeze({
  configured: false,
  getAccess: async () => ({canAudit:true, active:true, admin:false, role:'AUDITOR', offline:false}),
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
            elif url.path == "/supabase-config.js":
                route.fulfill(status=200, content_type="application/javascript", body="globalThis.SUPABASE_CONFIG = {};")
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
        room = page.evaluate("""() => {
          const ids = new Set(AUDIT_DATA.environments.filter(e => e.roomNumber).map(e => e.mapId));
          return [...document.querySelectorAll('.map-feature[data-id]')].find(el => {
            const rect = el.getBoundingClientRect();
            return ids.has(el.dataset.id) && rect.width > 0 && rect.height > 0 &&
              getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
          })?.dataset.id;
        }""")
        if not room:
            raise AssertionError("Nenhuma sala renderizada disponível para o teste.")
        # Usa a função real de seleção do mapa e o botão real do painel.
        def open_room():
            page.evaluate("(id) => selectLocation(id)", room)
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
        page.locator('[name="led"]').fill("6")
        # Fecha, recarrega e recupera o registro no IndexedDB real.
        page.locator(".audit-close").click()
        expect(page.locator("#auditModal")).to_be_hidden(timeout=10000)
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
        assert not errors, f"Erros JavaScript: {errors}"
        print(f"PASS: {viewport['width']}x{viewport['height']} — formulário, erro, retomada, IndexedDB e indicadores")
    finally:
        context.close()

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
