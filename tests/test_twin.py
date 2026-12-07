import csv
import math
import unittest
from statistics import mean

from twin import CASES, DATA, energy_history, generate, ideal_rise, load_csv, replay


class TwinTests(unittest.TestCase):
    def test_ideal_rise(self):
        self.assertAlmostEqual(ideal_rise(26.85, 2), 65.704, delta=.01)
        self.assertEqual(ideal_rise(30, 1), 0)

    def test_fixtures_and_truth(self):
        with (DATA / 'truth.csv').open() as f:
            truth = list(csv.DictReader(f))
        self.assertEqual(len(truth), 840)
        for key in CASES:
            pairs = list(generate(key))
            expected = [(int(r['hour']), float(r['loss_pp']))
                        for r in truth if r['scenario'] == key]
            self.assertEqual([(r['hour'], y) for r, y in pairs], expected)
            self.assertEqual(list(replay(r for r, _ in pairs)),
                             load_csv(DATA / f'{key}.csv'))

    def test_normal(self):
        rows = load_csv(DATA / 'normal.csv')
        self.assertEqual({r['code'] for r in rows}, {'ok'})
        self.assertTrue(all(r['eta_h'] is None for r in rows))

    def test_drift_accuracy(self):
        for seed in (41, 7, 92, 16, 208):
            data, actual = zip(*generate('drift', seed))
            rows = list(replay(data))
            def rmse(key):
                return math.sqrt(mean((s[key]-y)**2 for s, y in zip(rows, actual)))
            self.assertLess(rmse('loss'), min(rmse('raw'), .45))
            self.assertGreater(rows[-1]['extra_kw'], 20)

    def test_forecast_uses_only_past(self):
        rows = [r for r, _ in generate('drift')]
        full = list(replay(rows))
        self.assertEqual(list(replay(rows[:91])), full[:91])
        self.assertAlmostEqual(90 + full[90]['eta_h'], 104, delta=10)
        self.assertEqual(full[108]['code'], 'inspect')
        self.assertIsNone(full[108]['eta_h'])

    def test_bias_and_recovery(self):
        rows = load_csv(DATA / 'bias.csv')
        for r in rows[70:135]:
            self.assertEqual(r['code'], 'quality')
            for k in ['raw', 'loss', 'eta_pct', 'eta_h', 'extra_kw']:
                self.assertIsNone(r[k])
        self.assertEqual(rows[135]['code'], 'ok')

    def test_vibration_priority_and_hysteresis(self):
        r = next(generate('normal'))[0]
        data = [dict(r, hour=i, vib_mm_s=v, t2_c=r['t2_c']+14)
                for i, v in enumerate([4.7, 4.2, 3.9])]
        self.assertEqual([s['code'] for s in replay(data)], ['bearing','bearing','quality'])

    def test_bad_readings(self):
        r = next(generate('normal'))[0]
        for changes in [dict(p1_bar_a=0), dict(t1_c='NaN'), dict(hour=2),
                        dict(t2_c=None), dict(flow_kg_s='inf'), dict(loss_pp=0)]:
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                list(replay([dict(r, **changes)]))

    def test_energy_gaps_and_prefix(self):
        rows = [dict(hour=h, valid=x is not None, extra_kw=x, power_kw=100+h)
                for h, x in enumerate([None, 0, 4, None, 6, 10])]
        totals = list(energy_history(rows))
        self.assertIsNone(totals[0]['input_kwh'])
        self.assertIsNone(totals[1]['excess_kwh'])
        self.assertEqual(totals[2]['excess_kwh'], 2)
        self.assertEqual(totals[4]['excess_kwh'], 2)
        self.assertEqual(totals[5], dict(covered_h=2, excluded_h=3,
                                         input_kwh=206, excess_kwh=10))
        self.assertEqual(totals[:3], list(energy_history(rows[:3])))

    def test_week(self):
        rows = load_csv(DATA / 'week.csv')
        events = [(s['hour'], s['code']) for s in rows
                  if s['start'] == s['hour'] and s['code'] != 'ok']
        self.assertEqual(events, [(18, 'bearing'), (48, 'quality'), (125, 'inspect')])
        totals = list(energy_history(rows))[-1]
        self.assertEqual(totals['covered_h'], 154)
        self.assertEqual(totals['excluded_h'], 13)
        self.assertAlmostEqual(totals['excess_kwh'], 1550.957, places=2)
