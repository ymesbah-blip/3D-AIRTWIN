import {scene} from "./scene.js";

import {eventList, downloadReport} from "./report.js";

const $ = id => document.getElementById(id);
const fmt = (x,n=1) => x==null ? "—" : x.toFixed(n);
const pins = [...document.querySelectorAll(".pin")];
const parts = [...$("parts").children];
const zones = {ok:-1, inspect:2, quality:3, bearing:2};
const states = {ok:"Normal", inspect:"Efficiency loss", quality:"Data quality", bearing:"Vibration"};
const labels = {approve:"Approved", reject:"Rejected"};
let render = ()=>{}, dataset, logs, timer, part=2, saving=false;

async function api(path, options) {
  const response = await fetch("/api/"+path,options);
  const result = await response.json();
  if (!response.ok) throw Error(result);
  return result;
}

function series(){return dataset.series[$("case").value]}
function sample(){return series().rows[Number($("time").value)]}

function plot(){
  const canvas=$("plot"), ctx=canvas.getContext("2d");
  const w=canvas.clientWidth,h=canvas.clientHeight,d=devicePixelRatio;
  canvas.width=w*d;
  canvas.height=h*d;
  ctx.scale(d,d);
  const key=$("signal").value, rows=series().rows.slice(0,sample().hour+1);
  const limits={loss:[6],balance:[-5,5],power_kw:[],extra_kw:[],vib_mm_s:[4.5]}[key];
  const lines=[];
  if(key==="loss") lines.push(["raw","#8097af","Unfiltered"]);
  if(key==="power_kw") lines.push(["base_kw","#8097af","Baseline"]);
  lines.push([key,"#62e4c0",key==="loss"?"Kalman estimate":key==="extra_kw"?"Estimated":key==="balance"?"Calculated":"Measured"]);
  const tags=lines.map(([,color,name])=>[color,name]);
  if(limits.length) tags.push(["#ffc078","Threshold "+limits.map(v=>fmt(v,1)).join(" / ")]);
  $("legend").innerHTML=tags.map(([color,name])=>
    '<span style="color:'+color+'">━ &nbsp;'+name+'</span>').join("");

  let min=Math.min(0,...limits),max=Math.max(1,...limits);
  for(const row of rows) for(const [k] of lines){
    if(row[k]!=null){min=Math.min(min,row[k]);max=Math.max(max,row[k])}
  }
  const step=Math.max(1,Math.ceil((max-min)/4));
  min=Math.floor(min/step)*step;
  max=Math.ceil(max/step)*step;
  const last=series().rows.length-1;
  const x=i=>37+(w-61)*i/Math.max(1,last);
  const y=v=>h-25-(h-40)*(v-min)/(max-min);
  function rule(v,color){
    ctx.strokeStyle=color;
    ctx.beginPath();
    ctx.moveTo(x(0),y(v));
    ctx.lineTo(w-23,y(v));
    ctx.stroke();
  }
  ctx.font="11px monospace";
  ctx.fillStyle="#a5bac9";
  for(let v=min;v<=max;v+=step){
    rule(v,"#2b3b49");
    ctx.textAlign="right";
    ctx.fillText(v,30,y(v)+4);
  }
  ctx.textAlign="center";
  for(const i of new Set([0,1,2,3,4].map(j=>Math.round(last*j/4))))
    ctx.fillText(i+" h",x(i),h-4);
  ctx.setLineDash([5,5]);
  limits.forEach(v=>rule(v,"#ffc078"));
  ctx.setLineDash([]);
  for(const [k,color] of lines){
    ctx.strokeStyle=color;
    ctx.lineWidth=k===key?2.3:1;
    ctx.beginPath();
    let joined=false;
    rows.forEach((row,i)=>{
      if(row[k]==null){joined=false;return}
      ctx[joined?"lineTo":"moveTo"](x(i),y(row[k]));
      joined=true;
    });
    ctx.stroke();
    if(joined){
      ctx.fillStyle=color;
      ctx.beginPath();
      ctx.arc(x(sample().hour),y(sample()[k]),3,0,2*Math.PI);
      ctx.fill();
    }
  }
}

const kwh = new Intl.NumberFormat("en-US",{maximumFractionDigits:1,minimumFractionDigits:1});
const formatEnergy = value => value===null ? "—" : kwh.format(value)+" kWh";
let events=[], decisions=new Map();

function refreshQueue(){
  const key=$("case").value;
  decisions=new Map(logs.filter(r=>r.scenario===key && r.version===series().version)
    .map(r=>[r.start,r]));
  const pending=events.filter(e=>!decisions.has(e.start)).length;
  $("queue").textContent="Review queue · "+pending+" pending in full replay";
  $("queueInfo").textContent=series().label+" · Full replay, including later events. Select an event to inspect its readings.";
  const box=$("eventRows");
  box.replaceChildren();
  for(const event of events){
    const decision=decisions.get(event.start);
    if(decision && $("queueFilter").value==="pending") continue;
    const button=document.createElement("button");
    button.textContent="H "+event.start+"–"+event.end+" · "+states[event.code]+" · "+
      (decision?labels[decision.choice]:"Pending");
    button.onclick=()=>{
      $("events").close();
      seek(decision?.hour ?? event.start);
      $("stage").scrollIntoView({block:"start"});
    };
    box.append(button);
  }
  if(!box.childElementCount) box.textContent=events.length?"No pending events.":"No events in this replay.";
}

function seek(hour){
  pause();
  $("time").value=hour;
  const code=sample().code;
  if(code!=="ok"){
    part=zones[code];
    $("signal").value={bearing:"vib_mm_s",quality:"balance",inspect:"loss"}[code];
  }
  update();
}

function showEnergy(hour){
  const t=series().energy[hour];
  $("through").textContent="H "+hour;
  $("inputEnergy").textContent=formatEnergy(t.input_kwh);
  $("excessEnergy").textContent=formatEnergy(t.excess_kwh);
  $("coverage").textContent=t.covered_h+" / "+hour+" h";
  $("coverageNote").textContent=t.excluded_h+" h excluded. Both totals require valid readings at both ends of each hour.";
  $("coverageNote").classList.toggle("warning",t.excluded_h>0);
}

function update(command){
  const s=sample();
  showEnergy(s.hour);
  $("clock").textContent="H "+s.hour+" / "+$("time").max;
  $("status").textContent=states[s.code];
  $("status").classList.toggle("warning",s.code!=="ok");
  $("quality").classList.toggle("warning",!s.valid);
  $("quality").textContent=(s.valid?"✓ Checks passed":"! Estimates suspended")+
    " · Energy balance residual "+fmt(s.balance)+"%";

  const cells=[
    ["Isentropic efficiency (est.)",s.eta_pct,"%",1],
    ["Efficiency loss (est.)",s.loss,"pp",2],
    ["Electrical input power",s.power_kw,"kW",1],
    ["Excess power (est.)",s.extra_kw,"kW",1],
    ["Mass flow rate",s.flow_kg_s,"kg/s",2],
    ["RMS vibration velocity",s.vib_mm_s,"mm/s",2],
  ];
  $("metrics").innerHTML=cells.map(([name,value,unit,digits])=>
    '<div class="metric">'+name+'<div class="value">'+fmt(value,digits)+
    ' <span class="unit">'+unit+'</span></div></div>').join("");
  $("detail").textContent=[
    "M-101   ·   Input "+fmt(s.power_kw)+" kW   ·   Baseline "+fmt(s.base_kw)+" kW",
    "C-101   ·   Suction "+fmt(s.p1_bar_a,3)+" bar abs / "+fmt(s.t1_c)+" °C   ·   Pressure ratio "+fmt(s.p2_bar_a/s.p1_bar_a,2),
    "PT / TT-102   ·   Discharge "+fmt(s.p2_bar_a,3)+" bar abs / "+fmt(s.t2_c)+" °C",
  ][part-1];
  for(const list of [pins,parts]) list.forEach((b,i)=>b.classList.toggle("selected",i===part-1));
  render(zones[s.code],part,command);
  const record=decisions.get(s.start);
  $("action").textContent=dataset.actions[s.code];
  $("episode").textContent=s.code==="ok"?"":"Since H "+s.start;
  $("reason").textContent={
    ok:s.eta_h==null?"No review threshold reached. No time-to-threshold estimate available.":
       "Efficiency loss is projected to reach 6 percentage points in about "+s.eta_h+" h if the 24-hour trend continues.",
    inspect:"Estimated efficiency is "+fmt(s.loss,2)+" percentage points below the baseline of "+fmt(s.ref_pct)+"%. Cause unconfirmed.",
    quality:"Energy balance residual outside ±5% or isentropic efficiency outside 50–100%. Check the readings before assessing performance.",
    bearing:"Bearing vibration velocity is "+fmt(s.vib_mm_s,2)+" mm/s RMS. Cause unconfirmed.",
  }[s.code];
  $("record").textContent=record?labels[record.choice]+" · "+record.operator+" · H "+record.hour:"";
  $("review").hidden=s.code==="ok" || !!record || saving;
  $("count").textContent=logs.length;
  plot();
}

function pause(){
  clearInterval(timer);
  timer=null;
  $("play").textContent="▶";
}

function start(){
  const slider=$("time");
  if(slider.value===slider.max) slider.value=0;
  update();
  $("play").textContent="Ⅱ";
  timer=setInterval(()=>{
    const previous=sample().code;
    slider.stepUp();
    if(slider.value===slider.max || (sample().code!=="ok" && previous!==sample().code)){
      pause();
      if(sample().code!=="ok") return seek(sample().hour);
    }
    update();
  },1000/Number($("speed").value));
}

function select(hour=0){
  pause();
  const key=$("case").value;
  $("source").textContent=key==="custom"?"REPLAY · LOCAL CSV":"SIMULATION · SYNTHETIC DATA";
  $("signal").value=({bias:"balance",vibration:"vib_mm_s"})[key]||"loss";
  $("time").max=series().rows.length-1;
  $("time").value=hour;
  part=key==="bias"?3:2;
  events=eventList(series().rows);
  refreshQueue();
  const first=events[0];
  $("jump").disabled=!first;
  $("jump").onclick=()=>seek(first.start);
  update();
}

async function save(e){
  e.preventDefault();
  pause();
  if(saving || !e.submitter) return;
  saving=true;
  $("error").textContent="";
  const body=JSON.stringify({scenario:$("case").value,version:series().version,
    hour:sample().hour,choice:e.submitter.value,operator:$("operator").value});
  update();
  try{
    await api("log",{method:"POST",headers:{"Content-Type":"application/json"},body});
  }catch(err){$("error").textContent=err.message}
  try{logs=await api("log")}
  catch(err){$("error").textContent="Reload the decision log. "+err.message}
  saving=false;
  refreshQueue();
  update();
}

async function journal(){
  pause();
  try{
    logs=await api("log");
    refreshQueue();
    update();
    $("entries").textContent=logs.length?"":"No decisions recorded.";
    for(const r of logs){
      const el=document.createElement("article");
      const s=JSON.parse(r.evidence);
      el.textContent=[labels[r.choice]+" · "+r.operator+" · "+r.utc+" UTC",
        r.display_action+" · H "+r.hour,
        (dataset.series[r.scenario]?.label || r.scenario)+" · "+r.version.slice(0,8),
        "Efficiency loss "+fmt(s.loss,2)+" pp · RMS velocity "+fmt(s.vib_mm_s,2)+" mm/s · Balance residual "+fmt(s.balance)+"%"].join("\n");
      $("entries").append(el);
    }
    $("history").showModal();
  }catch(err){$("error").textContent=err.message}
}

try{
  dataset=await api("replay");
  logs=await api("log");
  try{render=scene($("machine"),pins)}
  catch(err){
    console.warn(err);
    pins.forEach(pin=>pin.hidden=true);
    $("tools").hidden=true;
    $("fallback").hidden=false;
  }
  for(const [key,s] of Object.entries(dataset.series)) $("case").add(new Option(s.label,key));
  $("case").value=dataset.series.custom?"custom":"drift";
  $("case").onchange=()=>select();
  $("play").onclick=()=>timer?pause():start();
  $("speed").onchange=()=>{if(timer){pause();start()}};
  $("time").oninput=()=>{pause();update()};
  $("signal").onchange=plot;
  $("review").onsubmit=save;
  $("operator").onfocus=pause;
  $("log").onclick=journal;
  $("queue").onclick=async()=>{
    pause();
    try{
      logs=await api("log");
      refreshQueue();
      update();
      $("events").showModal();
    }catch(err){$("error").textContent=err.message}
  };
  $("queueFilter").onchange=refreshQueue;
  $("closeQueue").onclick=()=>$("events").close();
  $("end").onclick=()=>seek(series().rows.length-1);
  $("export").onclick=()=>{
    pause();
    downloadReport($("case").value, series(), sample().hour);
  };
  $("flow").onclick=()=>{
    const enabled=$("flow").getAttribute("aria-pressed")!=="true";
    $("flow").setAttribute("aria-pressed",String(enabled));
    update(enabled?"flowOn":"flowOff");
  };
  $("close").onclick=()=>$("history").close();
  for(const list of [pins,parts]) list.forEach((b,i)=>b.onclick=()=>{part=i+1;update()});
  for(const id of ["plus","minus","reset"]) $(id).onclick=()=>update(id);
  select(dataset.series.custom?0:122);
  new ResizeObserver(plot).observe($("plot"));
}catch(err){$("error").textContent="Unable to load the dashboard. "+err.message}
