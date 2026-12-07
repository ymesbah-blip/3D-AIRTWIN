// Only server-controlled identifiers and readings enter the export.
// Operator names and decision text are deliberately excluded.
const signals = {
  hour:"hour", p1_bar_a:"p1_bar_a", p2_bar_a:"p2_bar_a", t1_c:"t1_c",
  t2_c:"t2_c", flow_kg_s:"flow_kg_s", power_kw:"power_kw", vib_mm_s:"vib_mm_s",
  balance_pct:"balance", valid:"valid", baseline_eff_pct:"ref_pct",
  efficiency_pct:"eta_pct", loss_pp:"loss", baseline_kw:"base_kw",
  excess_kw:"extra_kw", time_to_threshold_h:"eta_h", review_code:"code"
};
const totals = ["covered_h","excluded_h","input_kwh","excess_kwh"];

export function downloadReport(key, series, hour) {
  const records = [["scenario","version",...Object.keys(signals),"event_start_h",...totals]];
  for (const row of series.rows.slice(0,hour+1)) {
    const energy = series.energy[row.hour];
    records.push([key,series.version,...Object.values(signals).map(field=>row[field]),
      row.code==="ok"?null:row.start,...totals.map(field=>energy[field])]);
  }
  const csv = records.map(row=>row.join(",")).join("\r\n")+"\r\n";
  const url = URL.createObjectURL(new Blob([csv], {type:"text/csv;charset=utf-8"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = "C101-"+key+"-H"+hour+".csv";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}

export function eventList(rows) {
  const events = [];
  for (const row of rows) {
    if (row.code==="ok") continue;
    if (row.hour===row.start) events.push({start:row.start,code:row.code});
    events[events.length-1].end=row.hour;
  }
  return events;
}
