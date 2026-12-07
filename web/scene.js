// Orthographic WebGL renderer. Dimensions are illustrative, Y is vertical.
export function scene(canvas, pins) {
  const gl = canvas.getContext("webgl", {antialias:true});
  if (!gl) throw Error("WebGL unavailable");
  const program = gl.createProgram();
  function shader(type, source) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(program,s);
  }
  shader(gl.VERTEX_SHADER, `
    attribute vec3 pos, normal, color;
    attribute float zone;
    uniform vec3 right, up, eye;
    varying vec3 n,c,p;
    varying float id;
    void main(){
      p=pos; n=normal; c=color; id=zone;
      vec3 v=pos-vec3(0.,1.65,0.);
      gl_Position=vec4(dot(v,right),dot(v,up),-dot(v,eye)/60.,1.);
    }`);
  shader(gl.FRAGMENT_SHADER, `
    precision highp float;
    varying vec3 n,c,p;
    varying float id;
    uniform vec3 eye;
    uniform float alert,focus;
    void main(){
      vec3 N=normalize(n), light=normalize(vec3(-.35,1.,.5));
      vec3 base=c;
      if(abs(id-alert)<.1) base=mix(c,vec3(1.,.47,.13),.74);
      float spec=pow(max(dot(N,normalize(eye+light)),0.),36.);
      float edge=pow(1.-abs(dot(N,eye)),3.);
      vec3 rgb=base*(.48+.62*max(dot(N,light),0.)+.14*N.y)
               +vec3(.27)*spec+vec3(.08,.16,.19)*edge;
      if(abs(id-focus)<.1) rgb+=vec3(.1,.45,.38)*(.22+edge);
      if(p.y<-.01){
        vec2 cells=abs(fract(p.xz+.5)-.5);
        float grid=1.-smoothstep(.003,.024,min(cells.x,cells.y));
        float fade=exp(-.016*dot(p.xz,p.xz));
        vec2 d=max(abs(p.xz)-vec2(5.,1.64),0.);
        rgb=(vec3(.054,.11,.15)+fade*(vec3(.065,.11,.14)+grid*.07))
             *(1.-.78*exp(-2.*length(d)));
      }
      gl_FragColor=vec4(rgb,1.);
    }`);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);

  const add=(a,b)=>a.map((x,i)=>x+b[i]);
  const scale=(a,s)=>a.map(x=>x*s);
  const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
  const cross=([x,y,z],[u,v,w])=>[y*w-z*v,z*u-x*w,x*v-y*u];
  const unit=a=>scale(a,1/Math.hypot(...a));
  const X=[1,0,0], Y=[0,1,0], Z=[0,0,1];
  const mesh=[];
  let group=0;
  function vertex(p,n,c){mesh.push(...p,...n,...c,group)}
  function box(x,y,z,w,h,d,c){
    const axes=[X,Y,Z], size=[w,h,d];
    axes.forEach((a,i)=>{
      const j=(i+1)%3,k=(i+2)%3;
      for(const sign of [-1,1]){
        const normal=scale(a,sign);
        const mid=add([x,y,z],scale(normal,size[i]/2));
        for(const q of [0,1,3,0,3,2]){
          vertex(add(mid,add(scale(axes[j],((q&1)-.5)*size[j]),
                            scale(axes[k],((q>>1)-.5)*size[k]))),normal,c);
        }
      }
    });
  }
  // Sweep a circular section between points with optional taper.
  function pipe(a,b,r,c,end=r,steps=48){
    const v=add(b,scale(a,-1)), axis=unit(v);
    const u=unit(cross(axis,Math.abs(axis[2])>.9?Y:Z)), w=cross(axis,u);
    let last;
    for(let i=0;i<=steps;i++){
      const angle=i*2*Math.PI/steps;
      const radial=add(scale(u,Math.cos(angle)),scale(w,Math.sin(angle)));
      const n=unit(add(radial,scale(axis,(r-end)/Math.hypot(...v))));
      const A=add(a,scale(radial,r)), B=add(b,scale(radial,end));
      if(last){
        const [L,R,m]=last;
        for(const p of [a,A,L]) vertex(p,scale(axis,-1),c);
        for(const p of [b,B,R]) vertex(p,axis,c);
        for(const [p,t] of [[L,m],[A,n],[B,n],[L,m],[B,n],[R,m]]) vertex(p,t,c);
      }
      last=[A,B,n];
    }
  }
  const steel=[.61,.74,.79], dark=[.13,.24,.32], teal=[.04,.61,.58];
  const gold=[1,.65,.17], ivory=[.81,.87,.84], black=[.05,.1,.14];
  const axial=(a,b,r,c,e=r)=>pipe([a,1.62,0],[b,1.62,0],r,c,e);
  function flange(x,y,z,r,c){
    pipe([x-.07,y,z],[x+.07,y,z],r,c);
    for(let i=0;i<12;i++){
      const t=i*Math.PI/6, a=y+r*.9*Math.cos(t), b=z+r*.9*Math.sin(t);
      pipe([x-.11,a,b],[x+.11,a,b],.042,steel,.042,6);
    }
  }

  // Skid, beams, feet and anchors.
  box(0,-.1,0,70,.1,70,dark);
  box(0,.28,0,10,.15,3.26,dark);
  for(const z of [-1.45,1.45]){
    box(0,.14,z,10,.25,.15,black);
    box(0,.045,z,10,.08,.37,dark);
    for(const x of [-4.8,-2,0,2,4.8]){
      box(x,.19,z,.12,.25,.32,steel);
      pipe([x,.35,z],[x,.42,z],.075,steel,.075,6);
    }
  }
  for(const x of [-3.6,-1.6,1.05,1.9,4.25]){
    box(x,.41,0,.42,.11,2.15,steel);
    box(x,.82,0,.27,.74,x>3?.45:1.38,dark);
  }

  group=1; // Motor and cooling fins
  axial(-4.44,-3.8,.85,teal,.97);
  axial(-3.85,-1.24,.85,teal);
  for(let i=0;i<40;i++){
    const t=i*Math.PI/20;
    box(-2.56,1.62+.87*Math.cos(t),.87*Math.sin(t),2.3,.08,.08,teal);
  }
  flange(-1.27,1.62,0,.95,teal);
  axial(-1.2,-.88,.76,teal,.38);
  box(-2.55,2.57,0,.98,.45,.77,teal);
  box(-2.55,2.82,0,1.05,.07,.84,steel);
  box(-2.55,1.76,.93,.68,.25,.04,ivory);
  for(let i=0;i<4;i++) box(-2.55,1.69+i*.045,.957,.5,.01,.012,dark);
  group=0;
  axial(-.9,.46,.34,gold);
  for(let i=0;i<7;i++) axial(-.72+i*.15,-.68+i*.15,.35,dark);

  group=2; // Compressor casing and inlet
  axial(.37,1.05,.43,steel,.78);
  axial(.92,1.28,.87,teal,1.17);
  axial(1.28,1.92,1.17,teal);
  flange(1.92,1.62,0,1.25,teal);
  axial(1.99,2.48,1,teal,.55);
  group=0;
  axial(2.45,5.22,.47,steel);
  for(const x of [2.59,2.74,4.2,5.19]) flange(x,1.62,0,.61,dark);
  axial(5.26,5.28,.44,black);
  axial(3.22,3.38,.48,teal);

  group=3; // Tangential discharge, elbow and manifold
  pipe([1.57,1.68,-.84],[1.57,3.19,-.84],.31,ivory);
  for(const y of [2.66,2.79]) pipe([1.57,y,-.84],[1.57,y+.11,-.84],.43,dark);
  const elbow=t=>[.97+.60*Math.cos(t),3.19+.60*Math.sin(t),-.84];
  for(let i=0;i<20;i++) pipe(elbow((i-.3)*Math.PI/40),elbow((i+1.3)*Math.PI/40),.31,ivory);
  pipe([.97,3.79,-.84],[-4.85,3.79,-.84],.31,ivory);
  for(const x of [.62,-2.9,-4.8]) flange(x,3.79,-.84,.45,dark);
  pipe([-.94,3.79,-.84],[-.75,3.79,-.84],.316,gold);
  group=0;
  box(-4.65,1.93,-.84,.13,3.12,.16,dark);
  box(-4.65,3.45,-.84,.24,.13,.63,steel);

  // Fixed direction markers on both sides of the straight pipe runs.
  // Suction and discharge both travel toward -X on this skid.
  const equipmentCount=mesh.length/10;
  group=4;
  function flowMarker(x,y,z,r){
    const ink=[.025,.18,.24];
    for(const side of [-1,1]){
      const face=z+side*(r+.025);
      pipe([x+.40,y,face],[x,y,face],.042,ink);
      pipe([x,y,face],[x-.23,y,face],.14,ink,.005);
    }
  }
  for(const x of [3.67,4.62]) flowMarker(x,1.62,0,.47);
  for(const x of [-4,-2,-.17]) flowMarker(x,3.79,-.84,.31);
  let showFlow=false;

  const buffer=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(mesh),gl.STATIC_DRAW);
  ["pos","normal","color","zone"].forEach((name,i)=>{
    const loc=gl.getAttribLocation(program,name);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc,i===3?1:3,gl.FLOAT,false,40,i*12);
  });
  let angle=.47, tilt=.34, zoom=1, alert=-1, focus=-1;
  const location=name=>gl.getUniformLocation(program,name);
  function draw(){
    const w=canvas.clientWidth, h=canvas.clientHeight;
    const pixels=Math.min(devicePixelRatio,2);
    if(canvas.width!==Math.round(w*pixels)||canvas.height!==Math.round(h*pixels)){
      canvas.width=Math.round(w*pixels);
      canvas.height=Math.round(h*pixels);
    }
    gl.viewport(0,0,canvas.width,canvas.height);
    gl.clearColor(.054,.11,.15,1);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    const eye=[Math.sin(angle)*Math.cos(tilt),Math.sin(tilt),Math.cos(angle)*Math.cos(tilt)];
    const side=unit(cross(Y,eye));
    const size=Math.min(w/12,h/(7.8+4*Math.max(0,tilt-.39)))*zoom;
    const right=scale(side,2*size/w), up=scale(cross(eye,side),2*size/h);
    for(const [name,v] of Object.entries({eye,right,up})) gl.uniform3fv(location(name),v);
    gl.uniform1f(location("alert"),alert);
    gl.uniform1f(location("focus"),focus);
    gl.drawArrays(gl.TRIANGLES,0,showFlow?mesh.length/10:equipmentCount);
    [[-2.65,2.1,.8],[1.64,2,.98],[.4,3.95,-.84]].forEach((a,i)=>{
      const rel=add(a,[0,-1.65,0]);
      pins[i].style.left=(1+dot(right,rel))*50+"%";
      pins[i].style.top=canvas.offsetTop+(1-dot(up,rel))*h/2+"px";
    });
  }
  canvas.onpointerdown=e=>canvas.setPointerCapture(e.pointerId);
  canvas.onpointermove=e=>{
    if(!canvas.hasPointerCapture(e.pointerId)) return;
    angle-=e.movementX*.009;
    tilt=Math.min(1.3,Math.max(.12,tilt+e.movementY*.006));
    draw();
  };
  new ResizeObserver(draw).observe(canvas);
  return (warning,selected,command)=>{
    alert=warning;
    focus=selected;
    if(command==="flowOn") showFlow=true;
    if(command==="flowOff") showFlow=false;
    if(command==="reset"){angle=.47;tilt=.34;zoom=1}
    if(command==="plus") zoom=Math.min(2,zoom*1.18);
    if(command==="minus") zoom=Math.max(.7,zoom/1.18);
    draw();
  };
}
