import * as T from "./vendor/three.module.min.js"; // Three.js r160，取自 npm 的 three@0.160.0。源码 https://github.com/mrdoob/three.js/tree/r160
// MUSE 用 Three.js 搭了展墙、拱门、灯光和停靠位置。透过门洞先看到下一幅画的参观方式参考 https://museo.chat/#/exhibition/sss/3d
const WIDTH=9.6, NEAR=6.8, FAR=-6.9, PARTITION=-1.48, OPENING=.46, RADIUS=1.23, SPRING=2.1, HEIGHT=4.46;
const FRONT_FACE=PARTITION+.31, BACK_FACE=PARTITION-.31;
const chair={x:1.44,z:.62,halfX:.34,halfZ:.91};

export function mountGallery(host,works,onSelect,title){
  const renderer=new T.WebGLRenderer({antialias:true,alpha:false,powerPreference:"low-power"});
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.65));
  renderer.outputColorSpace=T.SRGBColorSpace;
  renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.06;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate=false;
  const canvas=renderer.domElement;
  host.replaceChildren(canvas);canvas.tabIndex=0;
  canvas.setAttribute("aria-label","可漫游的两间展厅。拖动转头、方向键移动，也可用下方的作品名称走近画作。");
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(55,1,.055,42);
  scene.background=new T.Color(0x202a2a);
  const resources=new Set(),targets=[],stops=[],batches=new Map(),keys=new Set();
  let active=true,dirty=true,frame=0,last=0,yaw=0,pitch=0,route=[],pointer=null;
  const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
  function own(item){resources.add(item);return item;}
  const unit=own(new T.BoxGeometry(1,1,1));
  const mat=(color,roughness=.82,metalness=0)=>own(new T.MeshStandardMaterial({color,roughness,metalness}));
  const basic=color=>own(new T.MeshBasicMaterial({color,toneMapped:false}));
  function mesh(geo,material,x,y,z,parent=scene){
    const obj=new T.Mesh(geo,material);obj.position.set(x,y,z);parent.add(obj);return obj;
  }
  // Repeated woodwork and mouldings share geometry, material and draw calls.
  const stamp=new T.Object3D();
  function box(x,y,z,w,h,d,material){
    stamp.position.set(x,y,z);stamp.scale.set(w,h,d);stamp.updateMatrix();
    if(!batches.has(material))batches.set(material,[]);
    batches.get(material).push(stamp.matrix.clone());
  }
  function brushTexture(){
    const c=document.createElement("canvas");c.width=c.height=256;
    const ctx=c.getContext("2d"),pixels=ctx.createImageData(256,256);
    let seed=740;
    for(let i=0;i<pixels.data.length;i+=4){
      seed=(1664525*seed+1013904223)>>>0;const v=233+(seed>>>26)*.34;
      pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=v;pixels.data[i+3]=255;
    }
    ctx.putImageData(pixels,0,0);
    const t=own(new T.CanvasTexture(c));t.colorSpace=T.SRGBColorSpace;t.wrapS=t.wrapT=T.RepeatWrapping;t.repeat.set(4,2);return t;
  }
  const pigment=brushTexture();
  const teal=mat(0x3b5555),clay=mat(0x734b3d),oak=mat(0x3f2e25),ink=mat(0x282b29),brass=mat(0xba9253,.39,.36);
  const stone=mat(0xa99980),soffit=mat(0xd2c4a9),ceiling=mat(0xc7bdad),dado=mat(0x293d3b),panelTrim=mat(0x45564f);
  teal.map=clay.map=pigment;
  scene.add(new T.HemisphereLight(0xfff0dc,0xb4a18a,.96));
  const bounce=new T.DirectionalLight(0xffedcf,.54);bounce.position.set(-1,4,3);scene.add(bounce);
  // 木地板的三张贴图取自 Dimitrios Savva 的 CC0 材质 Wood Floor。下载 https://polyhaven.com/a/wood_floor
  const floorMat=mat(0x887360,.78);
  const floor=mesh(own(new T.PlaneGeometry(WIDTH,NEAR-FAR)),floorMat,0,0,(NEAR+FAR)/2);
  floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;
  const loader=new T.TextureLoader();
  function floorTexture(file,colour){
    const t=own(loader.load("/art/oak-"+file+".jpg",()=>{if(active){dirty=true;}}));
    if(colour)t.colorSpace=T.SRGBColorSpace;
    t.wrapS=t.wrapT=T.RepeatWrapping;t.repeat.set(WIDTH/2.15,(NEAR-FAR)/2.15);
    t.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());return t;
  }
  floorMat.map=floorTexture("color",true);floorMat.normalMap=floorTexture("normal",false);
  floorMat.normalScale.set(.27,.27);floorMat.roughnessMap=floorTexture("roughness",false);
  floorMat.color.set(0xd1bb9e);floorMat.roughness=.83;

  function wallRun(alongX,at,from,to,height,paint,inside){
    const length=to-from,mid=(from+to)/2;
    function slab(y,h,depth,inset,m){
      if(alongX)box(mid,y,at+inside*inset,length,h,depth,m);
      else box(at+inside*inset,y,mid,depth,h,length,m);
    }
    slab(height/2,height,.12,0,paint);
    slab(.12,.24,.15,.045,oak);slab(.24,.045,.16,.06,panelTrim);
    slab(.63,.037,.09,.048,panelTrim);slab(.68,.017,.07,.049,paint);
    slab(height-.25,.08,.16,.045,stone);slab(height-.16,.14,.20,.055,soffit);
    slab(height-.055,.065,.28,.065,ceiling);
  }
  for(const sign of [-1,1]){
    wallRun(false,sign*WIDTH/2,FRONT_FACE,NEAR,HEIGHT,teal,-sign);
    wallRun(false,sign*WIDTH/2,FAR,FRONT_FACE,HEIGHT,clay,-sign);
  }
  wallRun(true,NEAR,-WIDTH/2,WIDTH/2,HEIGHT,teal,-1);
  wallRun(true,FAR,-WIDTH/2,WIDTH/2,HEIGHT,clay,1);
  const lo=OPENING-RADIUS,hi=OPENING+RADIUS;
  for(const [from,to] of [[-WIDTH/2,lo],[hi,WIDTH/2]]){
    const mid=(to+from)/2,w=to-from;
    box(mid,HEIGHT/2,PARTITION,w,HEIGHT,.62,stone);
    wallRun(true,FRONT_FACE,from,to,HEIGHT,teal,1);
    wallRun(true,BACK_FACE,from,to,HEIGHT,clay,-1);
  }
  function extrude(shape,depth,m,z){
    const g=own(new T.ExtrudeGeometry(shape,{depth,bevelEnabled:false,curveSegments:48}));
    const o=mesh(g,m,OPENING,0,z);o.receiveShadow=true;return o;
  }
  const bridge=new T.Shape();
  bridge.moveTo(-RADIUS,SPRING);bridge.lineTo(-RADIUS,HEIGHT);bridge.lineTo(RADIUS,HEIGHT);
  bridge.lineTo(RADIUS,SPRING);bridge.absarc(0,SPRING,RADIUS,0,Math.PI,false);
  extrude(bridge,.61,stone,BACK_FACE);
  extrude(bridge,.025,teal,FRONT_FACE+.039);extrude(bridge,.025,clay,BACK_FACE-.068);
  // Layered stone reveals give the arch a visible thickness from either side.
  function archBand(r,width,depth,m,z){
    const s=new T.Shape();s.moveTo(r,SPRING);s.absarc(0,SPRING,r,0,Math.PI,false);
    s.lineTo(-r-width,SPRING);s.absarc(0,SPRING,r+width,Math.PI,0,true);s.closePath();
    extrude(s,depth,m,z);
    for(const side of [-1,1])box(OPENING+side*(r+width/2),SPRING/2,z+depth/2,width,SPRING,depth,m);
  }
  for(const [z,sign] of [[FRONT_FACE,1],[BACK_FACE,-1]]){
    box(OPENING,HEIGHT-.25,z+sign*.045,RADIUS*2+.012,.08,.16,stone);
    box(OPENING,HEIGHT-.16,z+sign*.055,RADIUS*2+.012,.14,.20,soffit);
    box(OPENING,HEIGHT-.055,z+sign*.065,RADIUS*2+.012,.065,.28,ceiling);
  }
  const portalWood=mat(0x55453a,.54),portalEdge=mat(0x89765c,.48);
  for(const z of [FRONT_FACE+.045,BACK_FACE-.18]){
    archBand(RADIUS-.025,.142,.105,portalWood,z);
    archBand(RADIUS+.108,.042,.135,portalEdge,z);
    archBand(RADIUS+.15,.033,.077,oak,z);
    for(const side of [-1,1]){
      box(OPENING+side*(RADIUS+.055),SPRING,z+.08,.24,.058,.19,portalEdge);
      box(OPENING+side*(RADIUS+.055),.16,z+.065,.25,.32,.18,portalWood);
    }
  }
  // The threshold and both side faces remain visible while walking through.
  box(OPENING,.009,PARTITION,RADIUS*2,.016,.64,stone);
  box(0,HEIGHT+.08,(FAR+NEAR)/2,WIDTH+.15,.16,NEAR-FAR+.17,ceiling);
  // Raised panels repeat down the side galleries, giving parallax to a turn.
  for(const side of [-1,1]){
    const x=side*(WIDTH/2-.068);
    for(const z of [-5.8,-4.2,-2.6,-.3,1.35,3,4.65,6.1]){
      for(const edge of [-.60,.60])box(x,.385,z+edge,.025,.35,.030,panelTrim);
      for(const y of [.213,.558])box(x,y,z,.025,.025,1.22,panelTrim);
    }
    for(const z of [.20,3.65,6.1]){
      box(side*(WIDTH/2-.115),2.24,z,.14,3.97,.24,teal);
      box(side*(WIDTH/2-.14),.21,z,.20,.42,.34,oak);
      box(side*(WIDTH/2-.135),4.10,z,.23,.13,.37,stone);
    }
  }
  const ceilingLight=basic(0xf4e2bb);
  function roofBay(z,length){
    box(0,HEIGHT-.055,z,4.04,.075,length,stone);
    box(0,HEIGHT-.101,z,3.81,.035,length-.21,soffit);
    box(0,HEIGHT-.123,z,3.47,.025,length-.44,ceilingLight);
    for(let i=1;i<6;i++)box(0,HEIGHT-.158,z-length/2+.21+i*(length-.42)/6,3.62,.06,.064,stone);
    box(0,HEIGHT-.158,z,.055,.06,length-.42,stone);
  }
  roofBay(2.55,6.25);roofBay(-4.28,3.36);
  for(const z of [-5.95,-2.65,-.4,1.18,3.85,5.89]){
    for(const side of [-1,1]){
      box(side*3.32,HEIGHT-.095,z,2.78,.14,.09,soffit);
      box(side*4.55,HEIGHT-.22,z,.40,.19,.14,stone);
    }
  }
  function cone(start,end,intensity,angle,shadow=false){
    const spot=new T.SpotLight(0xffe0b3,intensity,11,angle,.67,2);
    spot.position.copy(start);spot.target.position.copy(end);scene.add(spot,spot.target);
    if(shadow){spot.castShadow=true;spot.shadow.mapSize.set(1024,1024);spot.shadow.bias=-.00025;spot.shadow.normalBias=.012;}
    const direction=end.clone().sub(start).normalize();
    const head=mesh(own(new T.CylinderGeometry(.058,.083,.22,14)),ink,start.x,start.y,start.z);
    head.quaternion.setFromUnitVectors(new T.Vector3(0,-1,0),direction);
    const glint=mesh(own(new T.CircleGeometry(.054,14)),ceilingLight,0,-.112,0,head);glint.rotation.x=Math.PI/2;
    box(start.x,HEIGHT-.16,start.z,.032,.32,.032,ink);
  }
  const left=[-2.51,FRONT_FACE+.13,0],far=[.45,FAR+.13,0],right=[3.13,FRONT_FACE+.13,0];
  const anchors=works.length===1?[far]:[left,far,right,[-WIDTH/2+.13,1.53,Math.PI/2],[WIDTH/2-.13,-4.28,-Math.PI/2]];
  // Each light is aimed in wall-local coordinates so it follows hanging position.
  function pictureLamp(x,z,angle,strength,shadow){
    const n=new T.Vector3(Math.sin(angle),0,Math.cos(angle));
    const end=new T.Vector3(x,1.58,z);
    const start=end.clone().addScaledVector(n,1.76);start.y=HEIGHT-.36;
    cone(start,end,strength,.60,shadow);
  }
  anchors.slice(0,works.length).forEach(([x,z,a],i)=>pictureLamp(x,z,a,i===1?68:69,i===0));
  const titleX=works.length<3?3.12:-3.18;
  if(works.length<3)pictureLamp(titleX,FRONT_FACE+.13,0,29,false);
  const distantGlow=new T.PointLight(0xffcd96,21,8);distantGlow.position.set(0,3.35,-4.9);scene.add(distantGlow);
  const foregroundGlow=new T.PointLight(0xf4d5bb,19,9);foregroundGlow.position.set(.2,3.65,2.8);scene.add(foregroundGlow);
  const passageLight=new T.PointLight(0xffdeae,4.8,4);passageLight.position.set(OPENING,2.63,PARTITION+.25);scene.add(passageLight);
  const sofaWood=mat(0x45352e,.46),leather=mat(0x633c32,.57),piping=mat(0x826051,.62);
  const bx=chair.x,bz=chair.z;
  for(const x of [bx-.235,bx+.235])for(const z of [bz-.70,bz+.70]){
    const foot=mesh(own(new T.CylinderGeometry(.048,.031,.34,10)),sofaWood,x,.18,z);
    foot.castShadow=true;box(x,.046,z,.073,.048,.073,brass);
  }
  box(bx,.34,bz,.56,.09,1.68,sofaWood);
  const seatShape=new T.Shape(),sw=.33,sd=.86,r=.11;
  seatShape.moveTo(-sw+r,-sd);seatShape.lineTo(sw-r,-sd);seatShape.quadraticCurveTo(sw,-sd,sw,-sd+r);
  seatShape.lineTo(sw,sd-r);seatShape.quadraticCurveTo(sw,sd,sw-r,sd);seatShape.lineTo(-sw+r,sd);
  seatShape.quadraticCurveTo(-sw,sd,-sw,sd-r);seatShape.lineTo(-sw,-sd+r);seatShape.quadraticCurveTo(-sw,-sd,-sw+r,-sd);
  const seatGeo=own(new T.ExtrudeGeometry(seatShape,{depth:.092,bevelEnabled:true,bevelSegments:3,steps:1,bevelSize:.035,bevelThickness:.031}));
  const seat=mesh(seatGeo,leather,bx,.39,bz);seat.rotation.x=-Math.PI/2;seat.castShadow=true;
  const seam=new T.LineLoop(own(new T.BufferGeometry().setFromPoints(seatShape.getPoints(10))),own(new T.LineBasicMaterial({color:piping.color})));
  seam.position.set(bx,.474,bz);seam.rotation.x=-Math.PI/2;scene.add(seam);
  function printed(width,height,rows,{paper=null,inkColor="#e6cf9f",size=1024}={}){
    const c=document.createElement("canvas");c.width=size;c.height=Math.round(size*height/width);
    const ctx=c.getContext("2d");if(paper){ctx.fillStyle=paper;ctx.fillRect(0,0,c.width,c.height);}
    ctx.fillStyle=inkColor;
    for(const [text,y,font] of rows){ctx.font=font;ctx.fillText(text,size*.06,c.height*y,size*.88);}
    const tex=own(new T.CanvasTexture(c));tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4;
    const m=own(new T.MeshBasicMaterial({map:tex,transparent:!paper,depthWrite:!!paper,toneMapped:false}));
    return mesh(own(new T.PlaneGeometry(width,height)),m,0,0,0);
  }
  const wallRows=works.length===2?[
    [works[0].artist||works[0].name,.29,'74px "Songti SC",Georgia,serif'],[works[0].date||"",.42,'39px sans-serif'],
    [works[1].artist||works[1].name,.71,'74px "Songti SC",Georgia,serif'],[works[1].date||"",.84,'39px sans-serif']
  ]:[[title,.54,'136px "Songti SC",Georgia,serif'],[works.length+" 件作品",.76,'38px sans-serif']];
  const wallTitle=printed(1.9,1.06,wallRows);
  if(works.length<3){wallTitle.position.set(titleX,2.0,FRONT_FACE+.09);}
  else{wallTitle.position.set(-WIDTH/2+.084,2.02,3.7);wallTitle.rotation.y=Math.PI/2;}
  const ebony=mat(0x3a2a21,.54),gold=mat(0xb4935a,.45,.24),shadowGold=mat(0x725635,.51,.18),highlightGold=mat(0xdbc58e,.47,.18);
  const shadowCanvas=document.createElement("canvas");shadowCanvas.width=shadowCanvas.height=128;
  const sh=shadowCanvas.getContext("2d");sh.shadowBlur=7;sh.shadowColor="#000";sh.fillStyle="#080706";sh.fillRect(11,11,106,106);
  const shadowMapTexture=own(new T.CanvasTexture(shadowCanvas));
  const cast=own(new T.MeshBasicMaterial({map:shadowMapTexture,transparent:true,opacity:.43,depthWrite:false,toneMapped:false}));
  function addHanging(work,index){
    const [x,z,angle]=anchors[index],y=1.88;
    const group=new T.Group();group.position.set(x,y,z);group.rotation.y=angle;scene.add(group);
    const shadow=mesh(own(new T.PlaneGeometry(1,1)),cast,.045,-.046,.005,group);
    const layers=[[.155,.029,.042,ebony],[.128,.052,.033,gold],[.104,.075,.032,shadowGold],
      [.081,.093,.019,highlightGold],[.063,.104,.025,shadowGold],[.034,.118,.019,gold],[.017,.129,.015,ebony]]
      .map(([rim,depth,thick,m])=>({rim,obj:mesh(unit,m,0,0,depth,group),thick}));
    const paint=own(new T.MeshBasicMaterial({color:0x6d6655,toneMapped:false}));
    const painting=mesh(own(new T.PlaneGeometry(1,1)),paint,0,0,.140,group);
    painting.userData.index=index;targets.push(painting);
    const label=printed(.35,.12,[[work.name,.46,'100px "Songti SC",serif'],[[work.artist,work.date].filter(Boolean).join(' · '),.74,'48px sans-serif']],{paper:"#d4cbb4",inkColor:"#302d28"});
    group.add(label);
    function fit(ratio){
      const h=Math.min(1.92,2.30/ratio),w=h*ratio;
      painting.scale.set(w,h,1);
      layers.forEach(({rim,obj,thick})=>obj.scale.set(w+rim,h+rim,thick));
      label.position.set(w/2+.27,-h/2+.06,.015);shadow.scale.set((w+.20)*1.18,(h+.20)*1.17,1);dirty=true;
    }
    fit(.74);
    const image=new Image();image.onload=()=>{if(!active)return;const t=own(new T.Texture(image));t.colorSpace=T.SRGBColorSpace;t.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());t.needsUpdate=true;paint.map=t;paint.color.set(0xffffff);paint.needsUpdate=true;fit(image.naturalWidth/image.naturalHeight);};
    image.src="/api/museum/image?id="+work.id;
    stops.push({centre:new T.Vector3(x,y,z),normal:new T.Vector3(Math.sin(angle),0,Math.cos(angle))});
  }
  works.forEach(addHanging);
  for(const [material,matrices] of batches){
    const batch=new T.InstancedMesh(unit,material,matrices.length);matrices.forEach((m,i)=>batch.setMatrixAt(i,m));
    batch.receiveShadow=true;batch.castShadow=true;scene.add(batch);own(batch);
  }
  // Soft contact shadows ground the seat even on a browser without a shadow framebuffer.
  const contactCanvas=document.createElement("canvas");contactCanvas.width=contactCanvas.height=128;
  const contactCtx=contactCanvas.getContext("2d");
  const fade=contactCtx.createRadialGradient(64,64,0,64,64,64);
  fade.addColorStop(0,"rgba(17,12,8,.68)");fade.addColorStop(.48,"rgba(18,13,9,.46)");
  fade.addColorStop(1,"rgba(18,13,9,0)");contactCtx.fillStyle=fade;contactCtx.fillRect(0,0,128,128);
  const occlusion=own(new T.MeshBasicMaterial({map:own(new T.CanvasTexture(contactCanvas)),transparent:true,depthWrite:false,toneMapped:false}));
  function contactShadow(x,z,w,d){
    const m=mesh(own(new T.PlaneGeometry(w,d)),occlusion,x,.012,z);m.rotation.x=-Math.PI/2;
  }
  contactShadow(bx+.03,bz+.04,1.20,2.35);
  for(const x of [bx-.235,bx+.235])for(const z of [bz-.70,bz+.70])contactShadow(x,z,.18,.21);
  renderer.shadowMap.needsUpdate=true;
  const ray=new T.Raycaster();  // 点中画框后，用展墙中的作品序号通知 room.js，画旁的对话会拿到相应的馆藏编号。
  const eye=1.61;
  const clamp=T.MathUtils.clamp;
  function free(x,z){
    if(x<-WIDTH/2+.24||x>WIDTH/2-.24||z<FAR+.23||z>NEAR-.24)return false;
    if(z>BACK_FACE-.15&&z<FRONT_FACE+.15&&Math.abs(x-OPENING)>RADIUS-.21)return false;
    return Math.abs(x-chair.x)>chair.halfX+.14||Math.abs(z-chair.z)>chair.halfZ+.14;
  }
  function angleTo(pos,aim){
    const d=aim.clone().sub(pos);return [Math.atan2(-d.x,-d.z),Math.atan2(d.y,Math.hypot(d.x,d.z))];
  }
  function segment(pos,aim,duration){return {pos,aim,duration};}
  function travel(pos,aim,snap=false){
    route=[];
    if(snap||reduced){
      camera.position.copy(pos);[yaw,pitch]=angleTo(pos,aim);dirty=true;return;
    }
    const here=camera.position,front=here.z>=PARTITION,nextFront=pos.z>=PARTITION;
    if(front!==nextFront){
      const sign=front?1:-1;
      const entry=new T.Vector3(OPENING,eye,PARTITION+sign*.86),exit=new T.Vector3(OPENING,eye,PARTITION-sign*.86);
      route.push(segment(entry,exit,420),segment(exit,pos,340));
    }
    route.push(segment(pos,aim,480));dirty=true;
  }
  function overview(snap=false){
    const narrow=camera.aspect<.84;
    travel(new T.Vector3(narrow?-.76:.78,eye,narrow?5.38:5.96),new T.Vector3(narrow?-1.24:-.45,1.78,-2.60),snap);
  }
  function approach(i){
    const stop=stops[i];if(!stop)return;
    const pos=stop.centre.clone().addScaledVector(stop.normal,camera.aspect<.85?3.48:2.92);
    pos.y=eye;travel(pos,stop.centre);
  }
  function move(side,forward){
    route=[];
    const dx=side*Math.cos(yaw)-forward*Math.sin(yaw),dz=-side*Math.sin(yaw)-forward*Math.cos(yaw);
    // Small steps keep touch buttons and fast wheels from crossing a solid wall.
    const n=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.12));
    for(let i=0;i<n;i++){
      const p=camera.position;
      if(free(p.x+dx/n,p.z))p.x+=dx/n;
      if(free(p.x,p.z+dz/n))p.z+=dz/n;
    }
    dirty=true;
  }
  function resize(){
    const {width,height}=host.getBoundingClientRect();if(!width||!height)return;
    renderer.setSize(width,height,false);camera.aspect=width/height;camera.fov=camera.aspect<.84?68:55;
    camera.updateProjectionMatrix();dirty=true;
  }
  const ro=new ResizeObserver(resize);ro.observe(host);resize();overview(true);
  function draw(now){
    if(!active)return;
    const dt=Math.min(.05,(now-last)/1000);last=now;
    if(route.length){
      const leg=route[0];
      if(leg.start===undefined){
        leg.start=now;leg.from=camera.position.clone();leg.a=yaw;leg.p=pitch;
        const [a,p]=angleTo(leg.pos,leg.aim);leg.dy=Math.atan2(Math.sin(a-yaw),Math.cos(a-yaw));leg.dp=p-pitch;
      }
      const t=Math.min(1,(now-leg.start)/leg.duration),v=t*t*(3-2*t);
      camera.position.lerpVectors(leg.from,leg.pos,v);yaw=leg.a+leg.dy*v;pitch=leg.p+leg.dp*v;
      dirty=true;if(t===1)route.shift();
    }
    if(keys.size){
      const v=dt*2.7,f=Number(keys.has("w")||keys.has("arrowup"))-Number(keys.has("s")||keys.has("arrowdown"));
      const s=Number(keys.has("d"))-Number(keys.has("a")),r=Number(keys.has("arrowleft"))-Number(keys.has("arrowright"));
      if(r){yaw+=r*dt*1.5;route=[];dirty=true;}if(f||s)move(v*s,v*f);
    }
    if(dirty){camera.rotation.set(pitch,yaw,0,"YXZ");renderer.render(scene,camera);dirty=false;}
    frame=requestAnimationFrame(draw);
  }
  const events=new AbortController(),listen=(where,type,fn,opts={})=>where.addEventListener(type,fn,{...opts,signal:events.signal});
  listen(canvas,"pointerdown",e=>{if(pointer||e.button>0)return;canvas.focus({preventScroll:true});canvas.setPointerCapture(e.pointerId);pointer={id:e.pointerId,x:e.clientX,y:e.clientY,drag:0};});
  listen(canvas,"pointermove",e=>{
    if(pointer?.id!==e.pointerId)return;
    const dx=e.clientX-pointer.x,dy=e.clientY-pointer.y;pointer.drag+=Math.hypot(dx,dy);pointer.x=e.clientX;pointer.y=e.clientY;
    if(pointer.drag>4){route=[];yaw-=dx*.004;pitch=clamp(pitch-dy*.003,-.6,.73);dirty=true;}
  });
  listen(canvas,"pointerup",e=>{
    if(pointer?.id!==e.pointerId)return;const click=pointer.drag<7;pointer=null;if(!click)return;
    const r=canvas.getBoundingClientRect();ray.setFromCamera(new T.Vector2(2*(e.clientX-r.left)/r.width-1,1-2*(e.clientY-r.top)/r.height),camera);
    const hit=ray.intersectObjects(targets)[0];if(!hit)return;
    // A click on the far wall only reaches it through the arch.
    const start=camera.position,pt=hit.point;
    if((start.z-PARTITION)*(pt.z-PARTITION)<0){
      for(const plane of [FRONT_FACE,BACK_FACE]){
        const t=(plane-start.z)/(pt.z-start.z),x=start.x+(pt.x-start.x)*t-OPENING,y=start.y+(pt.y-start.y)*t;
        if(Math.abs(x)>RADIUS||y>SPRING+Math.sqrt(Math.max(0,RADIUS*RADIUS-x*x)))return;
      }
    }
    onSelect(hit.object.userData.index);
  });
  listen(canvas,"pointercancel",()=>{pointer=null;});
  const allowed=new Set(["w","a","s","d","arrowup","arrowdown","arrowleft","arrowright"]);
  listen(canvas,"keydown",e=>{const k=e.key.toLowerCase();if(allowed.has(k)){e.preventDefault();keys.add(k);}});
  listen(window,"keyup",e=>keys.delete(e.key.toLowerCase()));listen(canvas,"blur",()=>keys.clear());listen(window,"blur",()=>keys.clear());
  listen(canvas,"wheel",e=>{if(Math.abs(e.deltaY)>Math.abs(e.deltaX)){e.preventDefault();move(0,clamp(-e.deltaY*.008,-.6,.6));}},{passive:false});
  frame=requestAnimationFrame(draw);
  return {overview,approach,move,dispose(){
    active=false;cancelAnimationFrame(frame);events.abort();ro.disconnect();
    resources.forEach(r=>r.dispose());scene.traverse(o=>o.shadow?.map?.dispose());renderer.dispose();renderer.forceContextLoss();host.replaceChildren();
  }};
}
