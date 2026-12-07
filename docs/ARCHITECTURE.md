# AirTwin architecture and compressor model

C-101 is a simulated single-stage centrifugal air compressor driven by electric motor M-101. In the default view, air enters through the suction line on the right and exits through the overhead discharge line. Highlighting identifies the area under review. The geometry is illustrative.

## Data flow

```mermaid
flowchart TD
    S[Scenario generator] --> F[Sensor readings]
    S --> T[Injected loss]
    T --> X[Accuracy tests]
    U[Local CSV] --> M[Input validation]
    F --> M
    M --> B[Energy and efficiency checks]
    B -->|Pass| K[Kalman filter and trend]
    B -->|Fail| R[Review rules]
    K --> R
    K --> E[Energy integration]
    B --> E
    E --> API
    K --> X
    R --> API[Local Python server]
    API --> UI[Dashboard and 3D model]
    UI --> D[Operator decision]
    D --> API
    API <--> DB[SQLite decision log]
```

At startup, the server processes each series in chronological order. Each estimate uses only the current and preceding samples. The browser receives the full series to support seeking and jumping to the first alert. Plots stop at the selected hour. The application has no live telemetry or control interface.

## Input specification

Use a small UTF-8 CSV file with comma-separated fields, decimal points, and the column order below. Each row represents a steady operating point. Missing fields, nonnumeric or nonfinite values, and gaps in the hourly sequence invalidate the file. These ranges define the simulation domain.

| Column | Measurement | Accepted range |
|---|---|---|
| hour | Elapsed time, h | Consecutive integers starting at 0 |
| p1_bar_a | Absolute suction pressure, bar | 0.8–1.2 |
| p2_bar_a | Absolute discharge pressure, bar | Discharge-to-suction pressure ratio of 1.6–2.5 |
| t1_c | Suction temperature, °C | 0–50 |
| t2_c | Discharge temperature upstream of any cooler, °C | At least 20 °C above suction, up to 220 °C |
| flow_kg_s | Air mass flow rate, kg/s | 1.8–3.0 |
| power_kw | Motor electrical input power (real power), kW | 50–600 |
| vib_mm_s | Root mean square (RMS) vibration velocity at the compressor bearing, mm/s | 0–30 |

Use total pressure and total temperature, or static readings where the difference is negligible. Convert gauge pressure to absolute pressure and volumetric flow to mass flow before import. Fault labels and injected loss values are excluded from estimation.

## Thermodynamic model

The model assumes dry ideal air, adiabatic compression, fixed speed, constant specific heat at constant pressure (1.005 kJ/kg·K), a specific heat ratio of 1.4, and an electrical-to-gas power transfer efficiency of 0.95. The isentropic temperature rise follows the [NASA Glenn compressor work relation](https://www.grc.nasa.gov/www/k-12/BGP/compth.html). The healthy efficiency curve, noise levels, and review thresholds are synthetic.

```text
r = p2 / p1
dTs = (t1 + 273.15) * (r^(2/7) - 1)
dT = t2 - t1
eta_obs = dTs / dT
eta_ref = 0.81 - 0.075 * (flow - 2.4)^2
z = 100 * (eta_ref - eta_obs)
P_ref = 1.005 * flow * dTs / (0.95 * eta_ref)
balance_pct = 100 * (1.005 * flow * dT / (0.95 * power_kw) - 1)
```

Isentropic efficiency is the ratio of the ideal temperature rise to the measured rise. The baseline efficiency depends on mass flow. A decrease from 80% to 74% is a loss of 6 percentage points (pp).

The energy balance residual compares the rate of enthalpy rise in the air with the estimated power delivered to the gas. If the residual falls outside ±5% or observed efficiency falls outside 50–100%, the model withholds efficiency, loss, excess power, and time-to-threshold estimates. It resets the filter and trend history. These checks cannot isolate a faulty sensor and may miss correlated errors or pressure bias.

## State estimation

A scalar Kalman filter tracks efficiency loss x using a random walk model. Initial loss is 0 pp and initial variance V is 4 pp². Process variance is 0.04 pp² per hourly step. Measurement variance is 0.32 pp².

```text
V_pred = V + 0.04
K = V_pred / (V_pred + 0.32)
x = x + K * (z - x)
V = (1 - K) * V_pred
eta_est = eta_ref - x / 100
extra_kw = P_ref * max(0, x) / (100 * eta_est)
```

Small negative loss estimates can arise from measurement noise and remain visible. Estimated excess power is the nonnegative increase in electrical input power relative to a healthy compressor at the same operating point. It does not quantify cumulative energy use or guaranteed savings.

## Energy accounting

The API returns a separate energy array aligned with the hourly rows. Energy summaries do not enter the replay fingerprint, so adding them does not invalidate existing decisions.

For each one-hour interval, both endpoint samples must pass the energy and efficiency checks. For an eligible interval, add the following trapezoidal increments to the running totals.

```text
input_kwh  += (power_kw[h-1] + power_kw[h]) / 2 × 1 h
excess_kwh += (extra_kw[h-1] + extra_kw[h]) / 2 × 1 h
```

Both totals use the same coverage. Before the first valid interval they are null. Across gaps they hold their last values. There is no extrapolation or gap filling. At hour h, covered_h + excluded_h = h. In the multi-event replay, 12 invalid readings exclude 13 intervals, including the intervals on either side of the gap.

The totals approximate energy from hourly samples. Short transients are unresolved. Clipping negative excess power to zero can produce a positive excess estimate even in the healthy scenario. Do not interpret it as recoverable savings.

## Event navigation and reporting

The browser groups contiguous non-normal readings by event start hour and matches decisions by scenario, replay fingerprint, and start hour. The queue indexes the entire selected replay for navigation. Trends, energy accounting, and CSV export stop at the slider position.

The CSV uses decimal points, blank fields for missing values, and unrounded numerical results. Each row includes the replay fingerprint. Review codes are ok (normal), bearing (vibration), quality (invalid measurements), and inspect (efficiency loss). The valid flag describes the measurement checks independently of the review code. Downloads include local sensor readings when a custom file is selected. Review the report before sharing.

## Forecast and review rules

Linear regression estimates the slope over 24 consecutive valid hourly samples. The forecast is available when loss is at least 2 pp but below 6 pp, the slope exceeds 0.025 pp/h, and the projected crossing is within 72 hours. The model assumes a constant slope and rounds up to the next whole hour. This projection does not predict equipment failure or establish an optimal maintenance interval.

| Priority | Review | Entry condition | Clearing condition |
|---|---|---|---|
| 1 | Vibration | RMS velocity ≥ 4.5 mm/s | RMS velocity < 4.0 mm/s |
| 2 | Data quality | Energy balance or efficiency check fails | Both checks pass |
| 3 | Performance | Estimated efficiency loss ≥ 6 pp | Estimated loss < 5.5 pp |

The highest-priority active condition determines the recommendation. The data quality indicator remains visible during vibration alerts. Each change of recommendation code starts a new event. Separate entry and clearing thresholds provide hysteresis while the same review remains active. Efficiency loss alone cannot establish fouling, and elevated vibration alone cannot establish bearing damage.

## API and decision log

| Request | Payload or result |
|---|---|
| GET /api/replay | Scenarios, derived readings, replay fingerprints, and recommendations |
| GET /api/log | Decisions, newest first, with evidence captured at the selected hour |
| POST /api/log | JSON fields scenario, version, hour, operator, and choice |

The server accepts approve or reject, validates the event and hour, and retrieves evidence from its own series. It returns 201 on success, 400 for invalid input, and 409 for a duplicate or version conflict.

A unique key combines the scenario, a SHA-256 fingerprint of the computed series and original action identifiers, and the event start hour. The decision timestamp is stored in UTC separately from the replay hour. For legacy records, the API preserves the original wording in action and supplies its US English equivalent in display_action. No database migration is required.

## Operating limits

Operator names are self-reported. The local database can be edited outside the application. Use a trusted workstation. The model excludes startup transients, unstable flow, speed changes, and humidity. Field evaluation requires a calibrated performance map and independent measurements.
