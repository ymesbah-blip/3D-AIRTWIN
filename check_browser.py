"""Optional Chromium integration test with a disposable audit log."""
import csv
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from app import Server


def check(url):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=['--enable-unsafe-swiftshader',
                                           '--use-angle=swiftshader'])
        page = browser.new_page(viewport={'width': 1440, 'height': 960})
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(url)
        item = page.locator
        expect(item('#status')).to_have_text('Efficiency loss')
        expect(item("html")).to_have_attribute("lang", "en-US")
        expect(item("#metrics")).to_contain_text("73.1")
        expect(item("#metrics")).to_contain_text("Isentropic efficiency")
        expect(item('#fallback')).to_be_hidden()
        before = item('#machine').screenshot()
        item('#flow').click()
        expect(item('#flow')).to_have_attribute('aria-pressed', 'true')
        assert item('#machine').screenshot() != before
        item('#plus').click()
        item('#reset').click()
        item('.pin').nth(0).click()
        expect(item('#detail')).to_contain_text('M-101')
        item('#operator').fill('TEST')
        item('[value=approve]').click()
        expect(item('#count')).to_have_text('1')
        page.reload()
        expect(item('#record')).to_contain_text('TEST')
        item('#case').select_option('bias')
        item('#jump').click()
        expect(item('#quality')).to_contain_text('suspended')
        item('#operator').fill('TEST')
        item('[value=reject]').click()
        expect(item('#count')).to_have_text('2')
        item('#log').click()
        expect(item('#entries article')).to_have_count(2)
        item('#close').click()
        item('#case').select_option('week')
        expect(item('#excessEnergy')).to_have_text('—')
        item('#end').click()
        expect(item('#coverage')).to_have_text('154 / 167 h')
        expect(item('#excessEnergy')).to_have_text('1,551.0 kWh')
        item('#signal').select_option('extra_kw')
        item('#queue').click()
        expect(item('#eventRows button')).to_have_count(3)
        item('#eventRows button').nth(1).click()
        expect(item('#clock')).to_have_text('H 48 / 167')
        expect(item('#signal')).to_have_value('balance')
        item('#operator').fill('SAMPLE_NAME')
        item('[value=reject]').click()
        expect(item('#queue')).to_contain_text('2 pending')
        item('#queue').click()
        item('#queueFilter').select_option('pending')
        expect(item('#eventRows button')).to_have_count(2)
        item('#closeQueue').click()
        with page.expect_download() as download:
            item('#export').click()
        report = download.value.path().read_text()
        rows = list(csv.DictReader(report.splitlines()))
        assert len(rows) == 49 and rows[-1]['hour'] == '48'
        assert rows[-1]['valid'] == 'false' and rows[-1]['excess_kw'] == ''
        assert rows[-1]['excess_kwh'] == rows[-2]['excess_kwh']
        assert rows[-1]['covered_h'] == '47' and rows[0]['input_kwh'] == ''
        assert 'SAMPLE_NAME' not in report
        page.set_viewport_size({'width': 375, 'height': 800})
        item('#case').select_option('normal')
        item('#play').click()
        expect(item('#clock')).not_to_have_text('H 0 / 167')
        item('#play').click()
        expect(item('#review')).to_be_hidden()
        expect(item('#error')).to_be_empty()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        assert not errors, errors
        browser.close()


if __name__ == '__main__':
    with TemporaryDirectory() as tmp, Server(0, Path(tmp) / 'test.sqlite') as srv:
        worker = Thread(target=srv.serve_forever)
        worker.start()
        try:
            check(f'http://127.0.0.1:{srv.server_port}')
        finally:
            srv.shutdown()
            worker.join()
