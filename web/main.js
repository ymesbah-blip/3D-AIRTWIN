import {scene} from "./scene.js";

const $ = id => document.getElementById(id);
const fmt = (x,n=1) => x==null ? "—" : x.toFixed(n).replace(".",",");
const pins = [...document.querySelectorAll(".pin")];
const parts = [...$("parts").children];
const zones = {ok:-1, inspect:2, quality:3, bearing:2};
const states = {ok:"Stable", inspect:"Rendement", quality:"Mesures", bearing:"Vibration"};
const labels = {approve:"Approuvé", reject:"Rejeté"};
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
  const limits={loss:[6],balance:[-5,5],power_kw:[],vib_mm_s:[4.5]}[key];
  const lines=[];
  if(key==="loss") lines.push(["raw","#8097af","Brut"]);
  if(key==="power_kw") lines.push(["base_kw","#8097af","Référence"]);
  lines.push([key,"#62e4c0",key==="loss"?"Kalman":key==="balance"?"Calcul":"Mesure"]);
  const tags=lines.map(([,color,name])=>[color,name]);
  if(limits.length) tags.push(["#ffc078","Seuil "+limits.map(v=>fmt(v,1)).join(" / ")]);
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

function update(command){
  const s=sample(), key=$("case").value;
  $("clock").textContent="H "+s.hour+" / "+$("time").max;
  $("status").textContent=states[s.code];
  $("status").classList.toggle("warning",s.code!=="ok");
  $("quality").classList.toggle("warning",!s.valid);
  $("quality").textContent=(s.valid?"✓ Bilan cohérent":"! Estimation suspendue")+
    " · Écart énergétique "+fmt(s.balance)+" %";

  const cells=[
    ["Rendement estimé",s.eta_pct,"%",1],
    ["Perte estimée",s.loss,"points",2],
    ["Puissance absorbée",s.power_kw,"kW",1],
    ["Surpuissance estimée",s.extra_kw,"kW",1],
    ["Débit massique",s.flow_kg_s,"kg/s",2],
    ["Vibration RMS",s.vib_mm_s,"mm/s",2],
  ];
  $("metrics").innerHTML=cells.map(([name,value,unit,digits])=>
    '<div class="metric">'+name+'<div class="value">'+fmt(value,digits)+
    ' <span class="unit">'+unit+'</span></div></div>').join("");
  $("detail").textContent=[
    "M-101   ·   Mesure "+fmt(s.power_kw)+" kW   ·   Référence "+fmt(s.base_kw)+" kW",
    "C-101   ·   Entrée "+fmt(s.p1_bar_a,3)+" bar abs / "+fmt(s.t1_c)+" °C   ·   Rapport "+fmt(s.p2_bar_a/s.p1_bar_a,2),
    "PT / TT-102   ·   Sortie "+fmt(s.p2_bar_a,3)+" bar abs / "+fmt(s.t2_c)+" °C",
  ][part-1];
  for(const list of [pins,parts]) list.forEach((b,i)=>b.classList.toggle("selected",i===part-1));
  render(zones[s.code],part,command);
  const record=logs.find(r=>r.scenario===key && r.version===series().version && r.start===s.start);
  $("action").textContent=dataset.actions[s.code];
  $("episode").textContent=s.code==="ok"?"":"Depuis H "+s.start;
  $("reason").textContent={
    ok:s.eta_h==null?"Aucun seuil de revue atteint. Projection indisponible ou hors horizon.":
       "Seuil de 6 points projeté dans environ "+s.eta_h+" h si la pente des 24 dernières heures persiste.",
    inspect:"Perte de "+fmt(s.loss,2)+" points par rapport au rendement de référence de "+fmt(s.ref_pct)+" %. Cause à confirmer.",
    quality:"Écart énergétique supérieur à ±5 % ou rendement hors plage. Le capteur en cause reste à identifier.",
    bearing:"Vibration de "+fmt(s.vib_mm_s,2)+" mm/s RMS sur le palier. Cause à confirmer.",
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
      if(zones[sample().code]>0) part=zones[sample().code];
    }
    update();
  },1000/Number($("speed").value));
}

function select(hour=0){
  pause();
  const key=$("case").value;
  $("source").textContent=key==="custom"?"RELECTURE · CSV LOCAL":"SIMULATION · DONNÉES SYNTHÉTIQUES";
  $("signal").value=({bias:"balance",vibration:"vib_mm_s"})[key]||"loss";
  $("time").max=series().rows.length-1;
  $("time").value=hour;
  part=key==="bias"?3:2;
  const first=series().rows.find(s=>s.code!=="ok");
  $("jump").disabled=!first;
  $("jump").onclick=()=>{pause();$("time").value=first.hour;part=zones[first.code];update()};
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
  catch(err){$("error").textContent="Rechargez le journal. "+err.message}
  saving=false;
  update();
}

async function journal(){
  pause();
  try{
    logs=await api("log");
    update();
    $("entries").textContent=logs.length?"":"Aucune décision enregistrée.";
    for(const r of logs){
      const el=document.createElement("article");
      const s=JSON.parse(r.evidence);
      el.textContent=[labels[r.choice]+" · "+r.operator+" · "+r.utc+" UTC",
        r.action+" · H "+r.hour,
        (dataset.series[r.scenario]?.label || r.scenario)+" · "+r.version.slice(0,8),
        "Perte "+fmt(s.loss,2)+" pts · Vibration "+fmt(s.vib_mm_s,2)+" mm/s · Bilan "+fmt(s.balance)+" %"].join("\n");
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
  $("close").onclick=()=>$("history").close();
  for(const list of [pins,parts]) list.forEach((b,i)=>b.onclick=()=>{part=i+1;update()});
  for(const id of ["plus","minus","reset"]) $(id).onclick=()=>update(id);
  select(dataset.series.custom?0:122);
  new ResizeObserver(plot).observe($("plot"));
}catch(err){$("error").textContent="Chargement impossible. "+err.message}
