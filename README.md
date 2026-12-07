# 3D-AIRTWIN · C-101 centrifugal air compressor

AirTwin is a local digital twin prototype for a single-stage centrifugal air compressor driven by an electric motor. It replays hourly readings, estimates isentropic efficiency and excess electrical input power, and flags events for operator review. The interactive 3D model and trend plots follow the same replay clock.

[Architecture and equations](docs/ARCHITECTURE.md) · [Pilot roadmap](docs/ROADMAP.md)

![C-101 compressor skid with the casing highlighted between the motor and suction line](docs/C101.jpg)

## Quick start

Use Python 3.10 or later and a current web browser. The application runs offline with no third-party Python packages.

On Windows, select **Code → Download ZIP**, extract the archive, and open PowerShell in the folder containing `app.py`.

```powershell
py app.py
```

On Linux or macOS, clone the repository and start the server.

```bash
git clone https://github.com/ymesbah-blip/3D-AIRTWIN.git
cd 3D-AIRTWIN
python3 app.py
```

Open [the dashboard](http://127.0.0.1:8080). If the port is in use, add `--port 8081` and open the address printed in the terminal. Press Ctrl+C to stop the server.

## Review an efficiency loss event

1. The dashboard opens at hour 122 in **Efficiency degradation**. Estimated isentropic efficiency is 73.1% against an 80.4% baseline. Estimated excess electrical input power is 23.7 kW.
2. Drag the skid to rotate it. Use +, −, or ↺ to adjust the view. Select **Motor**, **Compressor**, or **Discharge** for the corresponding readings. The component buttons also work without WebGL.
3. Move the slider to hour 90. If the trend continues, the estimated loss will reach 6 percentage points (pp) in about 18 hours. Start playback or select **First alert**. Playback pauses at hour 108.
4. Enter your initials and select **Approve** or **Reject**. Open **Decision log** to review the recorded evidence. Each event accepts one decision.
5. Select **Discharge temperature bias** and jump to the first alert. The energy balance check fails at hour 70. Performance estimates resume at hour 135.

## Investigate multiple events in v1.1

Select **Multi-event replay** and click **End**. The energy summary shows **1,551.0 kWh of estimated excess electrical energy** over **154 of 167 elapsed hours**. The remaining 13 hours are excluded because one or both readings in each interval failed validation.

- Open **Review queue** to see all events in this replay, including those after the slider position. Select an event to load its readings, component, and trend. Reviewed events reopen at the decision hour. Filter by **Pending only** to find unresolved events.
- Turn on **Flow** for direction arrows on the suction and discharge piping. The arrows indicate the modeled flow path. They do not measure air velocity.
- Choose **Excess input power** to inspect the estimated penalty in kW. The energy summary integrates valid intervals from hour 0 to the selected hour.
- Click **Export readings · CSV** for a local report through the selected hour. It includes sensor readings, derived values, event codes, coverage, and running totals. Operator names and decision text are excluded. The report contains extra columns and cannot be imported directly as sensor data.

## Synthetic data and validation

Each scenario contains 168 hourly samples. All five use the same pseudorandom noise sequence (seed 41) to isolate the effect of each disturbance.

| Dataset | Simulated condition | First alert |
|---|---|---|
| [normal.csv](data/normal.csv) | Variable load, suction temperature, and measurement noise | None |
| [drift.csv](data/drift.csv) | Efficiency loss increases by 0.075 pp/h after hour 24 | Hour 108 |
| [vibration.csv](data/vibration.csv) | RMS vibration velocity increases by 0.06 mm/s per hour after hour 52 | Hour 101 |
| [bias.csv](data/bias.csv) | +14 °C discharge temperature bias from hours 70 through 134 | Hour 70 |
| [week.csv](data/week.csv) | Vibration at hours 18–29, temperature bias at hours 48–59, then a 0.10 pp/h loss after hour 64 | Hours 18, 48, and 125 |

For the degradation scenario, Kalman filtering reduces the root mean square error in efficiency loss from **0.462 to 0.241 pp**. The simulated loss reaches 6 pp at hour 104, **4 hours before** the alert. The generator and estimator share model assumptions. Field performance remains unverified.

## Project files

| Path | Purpose |
|---|---|
| [twin.py](twin.py) | Scenario generator, input validation, energy balance, Kalman filter, forecast, and review rules |
| [app.py](app.py) | Local HTTP server, JSON API, and SQLite decision log |
| [web](web) | US English dashboard, Canvas plots, and WebGL model |
| [data/truth.csv](data/truth.csv) | Injected efficiency loss for validation only |
| [tests](tests) | Model and API tests |
| [check_browser.py](check_browser.py) | Optional Chromium integration test |

## Replay your own data

Create a `local` folder and save your CSV there. Match the column order in `normal.csv` and provide consecutive hourly samples starting at zero. See the [input specification](docs/ARCHITECTURE.md#input-specification) for units and ranges.

```bash
python app.py --csv local/readings.csv --db local/trial.sqlite
```

The default database is `journal.sqlite`. To start a separate log, use `--db another.sqlite`. Keep the existing database to retain earlier decisions. Running `python twin.py` overwrites the six bundled CSV files.

## Tests

```bash
python -m unittest discover -s tests -v
```

For the optional browser test, install Playwright and Chromium. The test uses a temporary database and checks WebGL, operator decisions, persistence, and playback on a narrow screen.

```bash
python -m pip install playwright==1.56.0
python -m playwright install chromium
python check_browser.py
```

**Scope.** The model assumes dry air and fixed speed. Thresholds are illustrative. The application has no plant connection, equipment control, user authentication, or automatic root cause diagnosis. Keep private readings in `local/` and check files before sharing.
