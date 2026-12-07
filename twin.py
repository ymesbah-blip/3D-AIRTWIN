"""C-101 | Dry air, single-stage, quasi-steady, electrically driven."""
import csv
import math
from pathlib import Path
import random
from statistics import linear_regression

DATA = Path(__file__).parent / 'data'
CASES = dict(normal='Normal operation', drift='Efficiency degradation',
             vibration='Elevated vibration', bias='Discharge temperature bias',
             week='Multi-event replay')
FIELDS = ['hour', 'p1_bar_a', 'p2_bar_a', 't1_c', 't2_c',
          'flow_kg_s', 'power_kw', 'vib_mm_s']
CP, GAMMA, DRIVE = 1.005, 1.4, 0.95
LIMIT = 6.0  # absolute efficiency points, demo only


def ideal_rise(t1, ratio):
    return (273.15 + t1) * (ratio ** ((GAMMA - 1) / GAMMA) - 1)


def reference(flow):
    return 0.81 - 0.075 * (flow - 2.4)**2


def generate(case, seed=41):
    if case not in CASES:
        raise ValueError(case)
    rng = random.Random(seed)
    for h in range(168):
        flow = 2.4 + 0.37 * math.sin(h / 6) + 0.08 * math.cos(h / 3)
        t1 = 28 + 5 * math.sin(math.pi * h / 12)
        ratio = 2.08 - 0.24 * (flow - 2.4)
        loss = max(0, h - 24) * 0.075 if case == 'drift' else 0
        if case == 'week':
            loss = max(0, h - 64) * 0.10
        rise = ideal_rise(t1, ratio) / (reference(flow) - loss / 100)
        bias = 14 if case == 'bias' and 70 <= h < 135 else 0
        vib = 1.45 + (max(0, h - 52) * 0.06 if case == 'vibration' else 0)
        if case == 'week':
            vib += 3.9 if 18 <= h < 30 else 0
            bias = 14 if 48 <= h < 60 else 0
        values = [0.985, 0.985 * ratio, t1, t1 + rise + bias, flow,
                  CP * flow * rise / DRIVE, vib]
        noise = [0.0004, 0.001, 0.12, 0.55, 0.004, 0.8, 0.12]
        obs = [round(x + rng.gauss(0, s), 5) for x, s in zip(values, noise)]
        yield dict(zip(FIELDS, [h, *obs])), round(loss, 4)


def export():
    DATA.mkdir(exist_ok=True)
    with (DATA / 'truth.csv').open('w', newline='') as truth:
        labels = csv.writer(truth, lineterminator='\n')
        labels.writerow(['scenario', 'hour', 'loss_pp'])
        for case in CASES:
            with (DATA / f'{case}.csv').open('w', newline='') as f:
                w = csv.DictWriter(f, FIELDS, lineterminator='\n')
                w.writeheader()
                for row, loss in generate(case):
                    w.writerow(row)
                    labels.writerow([case, row['hour'], loss])


def measure(row, hour):
    if set(row) != set(FIELDS):
        raise ValueError('unexpected columns')
    x = [float(row[key]) for key in FIELDS]
    h, p1, p2, t1, t2, flow, power, vib = x
    if not (all(map(math.isfinite, x)) and h == hour and
            0.8 <= p1 <= 1.2 and 1.6 <= p2/p1 <= 2.5 and
            0 <= t1 <= 50 and t1 + 20 <= t2 <= 220 and
            1.8 <= flow <= 3 and 50 <= power <= 600 and 0 <= vib <= 30):
        raise ValueError('invalid hour or value outside demo domain')
    rise = ideal_rise(t1, p2 / p1)
    eta = rise / (t2 - t1)
    balance = 100 * (CP * flow * (t2 - t1) / (DRIVE * power) - 1)
    base_kw = CP * flow * rise / (DRIVE * reference(flow))
    return dict(zip(FIELDS, x), balance=balance, base_kw=base_kw,
                ref_pct=100 * reference(flow), raw=100 * (reference(flow) - eta),
                valid=abs(balance) <= 5 and 0.5 <= eta <= 1)


def replay(rows):
    """Causal scalar Kalman estimate. Invalid energy balance breaks the trend."""
    loss, variance = 0., 4.
    recent = []
    previous = None
    for hour, row in enumerate(rows):
        try:
            s = measure(row, hour)
        except (ValueError, TypeError, OverflowError) as e:
            raise ValueError(f'hour {hour}: {e}') from e
        s.update(hour=hour, loss=None, eta_pct=None, extra_kw=None, eta_h=None)
        if s['valid']:
            variance += 0.04
            gain = variance / (variance + 0.32)
            loss += gain * (s['raw'] - loss)
            variance *= 1 - gain
            eff = s['ref_pct'] - loss
            s.update(loss=loss, eta_pct=eff,
                     extra_kw=s['base_kw'] * max(0, loss) / eff)
            recent = (recent + [loss])[-24:]
            if len(recent) == 24 and 2 <= loss < LIMIT:
                slope = linear_regression(range(24), recent).slope
                if slope > 0.025 and (LIMIT - loss) / slope <= 72:
                    s['eta_h'] = math.ceil((LIMIT - loss) / slope)
        else:
            recent.clear()
            loss, variance = 0., 4.
            s['raw'] = None

        if s['vib_mm_s'] >= (4.0 if previous == 'bearing' else 4.5):
            code = 'bearing'
        elif not s['valid']:
            code = 'quality'
        elif loss >= (5.5 if previous == 'inspect' else LIMIT):
            code = 'inspect'
        else:
            code = 'ok'
        if code != previous:
            start = hour
        previous = code
        yield dict(s, code=code, start=start)


def energy_history(rows):
    """Integrate kW over adjacent valid hourly samples. Never bridge a gap."""
    covered = 0
    energy = excess = 0.
    previous = None
    for row in rows:
        if previous is not None and previous['valid'] and row['valid']:
            energy += (previous['power_kw'] + row['power_kw']) / 2
            excess += (previous['extra_kw'] + row['extra_kw']) / 2
            covered += 1
        yield dict(covered_h=covered, excluded_h=row['hour'] - covered,
                   input_kwh=energy if covered else None,
                   excess_kwh=excess if covered else None)
        previous = row


def load_csv(path):
    with path.open(newline='', encoding='utf-8-sig') as f:
        reader = csv.DictReader(f)
        if reader.fieldnames != FIELDS:
            raise ValueError(f'{path}: expected {FIELDS}')
        output = list(replay(reader))
        if not output:
            raise ValueError(f'{path}: empty data')
        return output


if __name__ == '__main__':
    export()
