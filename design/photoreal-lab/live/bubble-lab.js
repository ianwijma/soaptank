/* bubble-lab.js: shared by index.html and transition.html (classic script, works from file://).
   Contents: util/PRNG, cluster layouts, GLSL (film, environment, bubble, giant film, background),
   shape-mode physics for one bubble, particle pools, GL renderer helpers.
   Rendering only: no game rules here. */
"use strict";
var BL=(function(){
const W=550,H=450,MAXB=16,TAU=Math.PI*2;

/* ------------------------------------------------------------ util */
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
function wrapA(a){while(a>Math.PI)a-=TAU;while(a<-Math.PI)a+=TAU;return a;}
function turnToward(cur,tgt,maxd){let d=wrapA(tgt-cur);if(d>maxd)d=maxd;else if(d<-maxd)d=-maxd;return cur+d;}

/* ------------------------------------------------------------ cluster layouts (local frame, +x = gun side) */
const SPECS={ // [radius, parent, angle deg]
  player:[[28.8,-1,0],[22.5,0,125],[22.5,0,-125],[12.6,0,180],[12.6,0,62],[12.6,0,-62],[7,1,40],[7,2,-40]],
  enemy:[[22.5,-1,0],[12.6,0,80],[12.6,0,-80],[7,0,180],[7,1,20]],
  stress:[[28.8,-1,0],[22.5,0,125],[22.5,0,-125],[12.6,0,180],[12.6,0,62],[12.6,0,-62],[7,1,40],[7,2,-40],[7,3,110],[7,4,-20]]
};
const LAYOUT={};
(function(){
  for(const k in SPECS){
    const P=[];
    SPECS[k].forEach(([r,par,ang],i)=>{
      if(par<0){P.push({r,x:0,y:0});return;}
      const q=P[par],a=ang*Math.PI/180,d=(r+q.r)*0.9;
      P.push({r,x:q.x+Math.cos(a)*d,y:q.y+Math.sin(a)*d});
    });
    const link=[];
    for(let i=0;i<P.length;i++){link.push([]);for(let j=0;j<P.length;j++){
      const d=Math.hypot(P[i].x-P[j].x,P[i].y-P[j].y);link[i][j]=i!==j&&d<(P[i].r+P[j].r)*1.12;}}
    for(let it=0;it<80;it++){ // relax: linked pairs overlap ~10%, others do not
      for(let i=0;i<P.length;i++)for(let j=i+1;j<P.length;j++){
        const dx=P[j].x-P[i].x,dy=P[j].y-P[i].y,d=Math.hypot(dx,dy)||1e-3,tg=0.9*(P[i].r+P[j].r);
        let e=0;if(link[i][j])e=d-tg;else if(d<tg)e=d-tg;
        const wi=i===0?0:1,wj=1,s=e*0.35/(wi+wj);
        P[i].x+=dx/d*s*wi;P[i].y+=dy/d*s*wi;P[j].x-=dx/d*s*wj;P[j].y-=dy/d*s*wj;
      }}
    LAYOUT[k]=P;
  }
})();

/* ------------------------------------------------------------ render-only bubble state + shape modes */
function mkRS(seed){return{a:new Float32Array(6),v:new Float32Array(6),ox:0,oy:0,ovx:0,ovy:0,swell:0,swv:0,
  rAge:-1,rAmp:0,rC:1,rS:0,dentA:0,dentC:1,dentS:0,stress:0,seed:(seed*0.6180339)%1};}
function kick(rs,m,amp,ang,n){rs.v[m]+=amp*Math.cos(n*ang);rs.v[m+1]+=amp*Math.sin(n*ang);}
// Lamb frequency, tuned so a 22.5 px bubble rings mode 2 with a ~15 frame period
function wN(n,R){const r=Math.max(R,3);return Math.min(1.4,15.8*Math.sqrt(n*(n-1)*(n+2)/(r*r*r)));}
// one frame of: damped mode oscillators (n=2,3,4), water-drag offset spring, swell spring, ripple clock
// f0,f1 = n=2 forcing (cos,sin), f2,f3 = n=3 forcing; tr = tremble noise amplitude; ax,ay = tank acceleration
function stepRS(rs,R,f0,f1,f2,f3,tr,ax,ay,rnd){
  const a=rs.a,v=rs.v;
  for(let m=0;m<6;m++){
    const n=2+(m>>1),w=wN(n,R),g=0.05*(n-1);
    let F=m===0?f0:m===1?f1:m===2?f2:m===3?f3:0;
    if(rs.stress>0.05)F+=(rnd()-0.5)*tr*(n===2?1:1.6);
    v[m]+=-w*w*a[m]-g*v[m]+F;a[m]=clamp(a[m]+v[m],-0.18,0.18);
  }
  const Tx=-ax*R*0.6,Ty=-ay*R*0.6; // bigger bubbles lag more
  rs.ovx+=0.08*(Tx-rs.ox)-0.25*rs.ovx;rs.ovy+=0.08*(Ty-rs.oy)-0.25*rs.ovy;
  rs.ox+=rs.ovx;rs.oy+=rs.ovy;
  const ol=Math.hypot(rs.ox,rs.oy);if(ol>3){rs.ox*=3/ol;rs.oy*=3/ol;}
  rs.swv+=-0.15*rs.swell-0.2*rs.swv;rs.swell+=rs.swv;
  if(rs.rAge>=0){rs.rAge++;if(rs.rAge>90)rs.rAge=-1;}
  rs.dentA=0;
}
function zeroRS(r){r.a.fill(0);r.v.fill(0);r.ox=r.oy=r.ovx=r.ovy=0;r.swell=r.swv=0;r.rAge=-1;r.rAmp=0;r.dentA=0;r.stress=0;}
// gun pose: returns rotation + radial scale from the host bubble's modes at the gun angle
function gunTilt(rs,phi){
  const a=rs.a;
  const f=a[0]*Math.cos(2*phi)+a[1]*Math.sin(2*phi)+a[2]*Math.cos(3*phi)+a[3]*Math.sin(3*phi)+a[4]*Math.cos(4*phi)+a[5]*Math.sin(4*phi);
  const df=-2*a[0]*Math.sin(2*phi)+2*a[1]*Math.cos(2*phi)-3*a[2]*Math.sin(3*phi)+3*a[3]*Math.cos(3*phi)-4*a[4]*Math.sin(4*phi)+4*a[5]*Math.cos(4*phi);
  gunTilt.f=f;gunTilt.rot=clamp(df*0.7,-0.3,0.3);
}

/* ------------------------------------------------------------ particles (droplets + tiny bubbles), world coordinates */
function makeParticles(ND,NT){
  const P={ND,NT,
    DX:new Float32Array(ND),DY:new Float32Array(ND),DVX:new Float32Array(ND),DVY:new Float32Array(ND),DL:new Float32Array(ND),DM:new Float32Array(ND),DS:new Float32Array(ND),
    TX:new Float32Array(NT),TY:new Float32Array(NT),TVX:new Float32Array(NT),TVY:new Float32Array(NT),TR:new Float32Array(NT),TL:new Float32Array(NT),TM:new Float32Array(NT),TS:new Float32Array(NT),
    dHead:0,tHead:0};
  P.spawnDrop=function(x,y,vx,vy,size,life){const i=P.dHead++%ND;P.DX[i]=x;P.DY[i]=y;P.DVX[i]=vx;P.DVY[i]=vy;P.DS[i]=size;P.DL[i]=P.DM[i]=life;};
  P.spawnTiny=function(x,y,vx,vy,r,life,seed){const i=P.tHead++%NT;P.TX[i]=x;P.TY[i]=y;P.TVX[i]=vx;P.TVY[i]=vy;P.TR[i]=r;P.TL[i]=P.TM[i]=life;P.TS[i]=seed;};
  P.clear=function(){P.DL.fill(0);P.TL.fill(0);};
  P.update=function(){
    for(let i=0;i<ND;i++){if(P.DL[i]<=0)continue;P.DL[i]--;P.DX[i]+=P.DVX[i];P.DY[i]+=P.DVY[i];P.DVX[i]*=0.94;P.DVY[i]*=0.94;}
    for(let i=0;i<NT;i++){if(P.TL[i]<=0)continue;P.TL[i]--;P.TX[i]+=P.TVX[i];P.TY[i]+=P.TVY[i];P.TVX[i]*=0.97;P.TVY[i]*=0.97;}
  };
  P.fill=function(r,ox,oy){ // push into the renderer's sprite batch, shifted by camera (ox,oy)
    for(let i=0;i<NT;i++)if(P.TL[i]>0)r.sprPush(P.TX[i]-ox,P.TY[i]-oy,P.TR[i],P.TS[i],1,Math.min(1,P.TL[i]/30),0);
  };
  P.fillDrops=function(r,ox,oy){
    for(let i=0;i<ND;i++)if(P.DL[i]>0)r.sprPush(P.DX[i]-ox,P.DY[i]-oy,P.DS[i],0,0,clamp(P.DL[i]/(P.DM[i]*0.6),0,1),0);
  };
  return P;
}

/* ------------------------------------------------------------ GLSL */
const VS_QUAD=`#version 300 es
layout(location=0) in vec2 aC;
void main(){gl_Position=vec4(aC,0.,1.);}`;

const COMMON=`#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uTime;
uniform sampler2D uBg; uniform sampler2D uBlur;
float hash21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<3;i++){s+=a*vnoise(p);p=p*2.03+vec2(17.1,9.2);a*=.5;}return s;}
`;

const FS_BG=COMMON+`
uniform vec2 uCam; uniform vec3 uDark; // uDark: enabled, world x of first step, world x of second step
out vec4 oC;
float caustic(vec2 px,float time){
  vec2 p=mod(px/260.*6.28318,6.28318)-250.;vec2 i=p;float c=1.,inten=.005;
  for(int n=0;n<5;n++){float t=time*(1.-(3.5/float(n+1)));
    i=p+vec2(cos(t-i.x)+sin(t+i.y),sin(t-i.y)+cos(t+i.x));
    c+=1./length(vec2(p.x/(sin(i.x+t)/inten),p.y/(cos(i.y+t)/inten)));}
  c/=5.;c=1.17-pow(c,1.4);return pow(abs(c),8.);}
void main(){
  vec2 px=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);vec2 uv=px/uRes;float t=uTime*0.012;
  vec2 pw=px+uCam;                                   // world pixel
  vec2 p=pw/95.;
  float sand=fbm(p*1.2+3.);
  float rock=smoothstep(.57,.70,fbm(p*.5+vec2(7.,2.)));
  vec3 col=mix(vec3(.02,.13,.19),vec3(.06,.33,.38),sand);
  col=mix(col,vec3(.008,.03,.05),rock*.9);
  float rays=pow(max(0.,sin((pw.x*.8+pw.y*.45)*.017+fbm(p*.5+t*.4)*5.+t*2.)),3.)*.55
            +pow(max(0.,sin((pw.x*.35-pw.y*.7)*.02+fbm(p*.4+9.-t*.3)*4.-t*1.5)),4.)*.4;
  col+=vec3(.04,.18,.2)*rays*(1.-uv.y*.5);
  float c=caustic(pw,uTime*0.018+23.);
  col+=vec3(.35,.85,.9)*c*(.25+.75*(1.-rock))*.42;
  col*=1.-.55*dot(uv-.5,uv-.5)*2.;
  // deeper fields are darker: one step per giant-bubble boundary along world x
  float dk=uDark.x*(.5*smoothstep(uDark.y-40.,uDark.y+40.,pw.x)+.5*smoothstep(uDark.z-40.,uDark.z+40.,pw.x));
  col*=(1.-.5*dk)*mix(vec3(1.),vec3(.75,.88,1.1),dk);
  oC=vec4(col,1.);
}`;

const FS_BLUR=`#version 300 es
precision highp float;
uniform sampler2D uSrc; uniform vec2 uDir; uniform vec2 uOut; out vec4 oC;
void main(){
  vec2 st=gl_FragCoord.xy/uOut;
  vec2 d=uDir/vec2(textureSize(uSrc,0)); vec4 s=texture(uSrc,st)*.2270270270;
  s+=(texture(uSrc,st+d*1.3846153846)+texture(uSrc,st-d*1.3846153846))*.3162162162;
  s+=(texture(uSrc,st+d*3.2307692308)+texture(uSrc,st-d*3.2307692308))*.0702702703;
  oC=vec4(s.rgb,1.);}`;

const FS_BLIT=`#version 300 es
precision highp float;uniform sampler2D uSrc;uniform vec2 uRes;out vec4 oC;
void main(){oC=vec4(texture(uSrc,gl_FragCoord.xy/uRes).rgb,1.);}`;

/* shared film / environment / dome shading */
const SHADE=`
vec3 filmColor(vec2 q,float rn,float seed,float stress){
  vec2 sp=q*1.6+vec2(seed*7.3,seed*3.1);
  vec2 w=vec2(fbm(sp+vec2(uTime*.012,0.)),fbm(sp.yx+vec2(0.,-uTime*.010)));
  sp+=(w-.5)*1.5;
  float ang=uTime*.004+seed*6.;
  float n1=fbm(sp*1.3+vec2(cos(ang),sin(ang))*1.5);
  float th=470.+950.*(n1-.5);
  th+=300.*pow(rn,3.);                                 // thick band near the rim
  float cyc=.5+.5*sin(uTime*.011+seed*9.);             // drain cycle: cap thins over time
  th*=1.-.5*cyc*(1.-rn*rn);
  th*=1.-.92*stress;                                   // stress: film drains
  float bf=fbm(sp*.9+11.3);
  float blk=smoothstep(.66-.3*stress,.74-.3*stress,bf)*(.25+.75*cyc);
  th*=1.-.95*blk;                                      // black-film patches
  vec3 lam=vec3(650.,532.,450.);
  vec3 I=.5-.5*cos(12.566*1.33*th/lam);
  return mix(I,vec3(dot(I,vec3(.33))),.55*stress);
}
vec3 envMap(vec3 r){
  vec3 c=r.z>0.?mix(vec3(.30,.48,.72),vec3(.62,.78,.95),clamp(r.z,0.,1.)):vec3(.025,.08,.12);
  c+=vec3(.50,.66,.82)*exp(-abs(r.z)*5.)*.55;
  vec2 wq=r.xy-vec2(-.40,-.48);
  float inw=smoothstep(0.,.025,.19-abs(wq.x))*smoothstep(0.,.025,.15-abs(wq.y))*step(0.,r.z);
  float bars=1.-.85*(smoothstep(.014,0.,abs(wq.x))+smoothstep(.014,0.,abs(wq.y)));
  c+=vec3(2.6,2.7,2.8)*inw*bars;
  c+=vec3(.55,.68,.85)*smoothstep(.28,0.,length(r.xy-vec2(.5,.52)))*.55*step(0.,r.z);
  return c;
}
// q: dome position (|q|=rn), qf: coordinates for the film noise
void shadeBubble2(vec2 q,vec2 qf,float rn,float R,float seed,float stress,vec2 uv,out vec3 refl,out vec3 refr,out float T){
  rn=min(rn,.995);float nz=sqrt(1.-rn*rn);
  vec3 r=vec3(2.*nz*q,2.*nz*nz-1.);
  vec3 env=envMap(r);
  vec3 film=filmColor(qf,rn,seed,stress);
  vec2 off=vec2(-q.x,q.y)*.03*clamp(R/30.,.3,1.4);
  refr=mix(texture(uBg,uv+off*.6).rgb,texture(uBlur,uv+off).rgb,.5);
  float Rf=.07+.9*pow(1.-nz,3.);
  vec3 L1=normalize(vec3(-.5,-.55,.67)),L2=normalize(vec3(.5,.55,.45));
  float spec=pow(max(dot(r,L1),0.),260.)*4.+pow(max(dot(r,L2),0.),120.)*.8;
  vec2 qd=normalize(q+vec2(1e-4));
  float rb=.3+.9*smoothstep(-.6,1.,dot(qd,vec2(-.7,-.7)))+.4*smoothstep(0.,1.,dot(qd,vec2(.7,.7)));
  vec3 rim=pow(1.-nz,2.4)*vec3(.5,.65,.85)*rb*(film*1.5+.3);   // bright Fresnel rim, brighter toward the light
  vec3 chroma=(film-vec3(dot(film,vec3(.3333))))*.28*(.3+.7*smoothstep(0.,1.,rn));   // swirling interference colour
  refl=env*Rf*(film*2.+.15)*1.1+rim+chroma+vec3(spec)*(.5+.5*film);
  T=1.-Rf*.8;
}
void shadeBubble(vec2 q,float rn,float R,float seed,float stress,vec2 uv,out vec3 refl,out vec3 refr,out float T){
  shadeBubble2(q,q,rn,R,seed,stress,uv,refl,refr,T);
}
`;

const VS_BUB=`#version 300 es
layout(location=0) in vec2 aC; uniform vec4 uRect; out vec2 vPx;
void main(){vec2 px=mix(uRect.xy,uRect.zw,aC*.5+.5);vPx=px;gl_Position=vec4(px.x/${W}.*2.-1.,1.-px.y/${H}.*2.,0.,1.);}`;

const FS_BUB=COMMON+SHADE+`
uniform int uCount; uniform vec4 uB[96]; uniform float uWalls; uniform float uLayer;
in vec2 vPx; out vec4 oC;
float holeR(float age,float r){return 1.5+2.1*r*pow(clamp(age/12.,0.,1.),1.4);}
float radiusAt(int i,vec2 d,float len){
  vec4 a=uB[i*6],m=uB[i*6+1],n=uB[i*6+2],rp=uB[i*6+3],rv=uB[i*6+4],u5=uB[i*6+5];
  float c1=d.x/len,s1=d.y/len;
  float c2=c1*c1-s1*s1,s2=2.*c1*s1,c3=c2*c1-s2*s1,s3=s2*c1+c2*s1,c4=c2*c2-s2*s2,s4=2.*s2*c2;
  float f=1.+m.x*c2+m.y*s2+m.z*c3+m.w*s3+n.x*c4+n.y*s4+n.z;
  if(n.w>0.){float c8=c4*c4-s4*s4,s8=2.*s4*c4,c6=c3*c3-s3*s3,s6=2.*s3*c3;
    float ph=uTime*1.9+rp.w*10.,ph2=uTime*1.3+rp.w*5.;
    f+=n.w*(c8*cos(ph)+s8*sin(ph)+.7*(c6*cos(ph2)+s6*sin(ph2)));}
  if(rp.x>=0.){float ad=acos(clamp(c1*rv.x+s1*rv.y,-1.,1.));float k=8.,om=k*1.5/a.z;
    float fr=step(ad,1.5*rp.x/a.z+.35);
    f+=rp.y*exp(-rp.x/22.)*sin(k*ad-om*rp.x)*fr;}
  if(rv.z>0.){float ad=acos(clamp(c1*u5.x+s1*u5.y,-1.,1.));f-=rv.z*exp(-ad*ad/(2.*.45*.45));}
  return a.z*f;
}
void main(){
  float p1=1e9,p2=1e9,p3=1e9,R1=1.,R2=1.,R3=1.;int i1=-1,i2=-1,i3=-1;
  for(int i=0;i<16;i++){
    if(i>=uCount)break;
    vec4 a=uB[i*6];vec2 d=vPx-a.xy;float d2=dot(d,d);float lim=a.z*1.5+8.;
    if(d2>lim*lim)continue;
    float len=sqrt(d2)+1e-4;float R=radiusAt(i,d,len);
    vec4 rp=uB[i*6+3];
    if(rp.z>=0.){vec4 u5=uB[i*6+5];vec2 O=a.xy+a.z*u5.zw;if(length(vPx-O)<holeR(rp.z,a.z))continue;}
    float p=d2-R*R;
    if(p<p1){p3=p2;i3=i2;R3=R2;p2=p1;i2=i1;R2=R1;p1=p;i1=i;R1=R;}
    else if(p<p2){p3=p2;i3=i2;R3=R2;p2=p;i2=i;R2=R;}
    else if(p<p3){p3=p;i3=i;R3=R;}
  }
  if(i1<0)discard;
  float cov=clamp(.5-p1/(2.*R1),0.,1.);if(cov<=0.)discard;
  vec4 a1=uB[i1*6],rp1=uB[i1*6+3],rv1=uB[i1*6+4],u51=uB[i1*6+5];
  vec2 d1=vPx-a1.xy;float len1=length(d1)+1e-4;float rn=len1/R1;vec2 q=d1/R1;
  vec2 uv=gl_FragCoord.xy/uRes;
  vec3 refl,refr;float T;
  shadeBubble(q,rn,a1.z,rp1.w,a1.w,uv,refl,refr,T);
  vec3 film=filmColor(q,min(rn,.99),rp1.w,a1.w);
  vec3 add=vec3(0.);
  if(uWalls>.5&&i2>=0){ // shared wall = radical line between the two nearest bubbles; brighter where three meet
    vec2 c2=uB[i2*6].xy;float cd=length(c2-a1.xy)+1e-3;
    float dist=abs(p1-p2)/(2.*cd);float in2=clamp(.5-p2/(2.*R2),0.,1.);
    float wall=(1.-smoothstep(.5,1.7,dist))*in2;
    float junc=0.;
    if(i3>=0){vec2 c3=uB[i3*6].xy;float cd3=length(c3-a1.xy)+1e-3;float dist3=abs(p1-p3)/(2.*cd3);
      junc=wall*(1.-smoothstep(.8,3.2,dist3))*clamp(.5-p3/(2.*R3),0.,1.);}
    vec3 wc=vec3(.60,.70,.80)+film*.9;
    add+=wc*wall*.55+vec3(.95,1.,1.)*junc*.75;
  }
  if(rp1.x>=0.&&rp1.x<42.){vec2 imp=a1.xy+a1.z*rv1.xy;float dd=length(vPx-imp);float g=(dd-1.5*rp1.x)/2.8;
    add+=(vec3(.55,.7,.95)*.7+film*.5)*exp(-g*g)*(1.-rp1.x/42.)*.8*(.4+.6*rn);}
  if(rp1.z>=0.){vec2 O=a1.xy+a1.z*u51.zw;float hd=length(vPx-O)-holeR(rp1.z,a1.z);
    cov*=smoothstep(0.,1.,hd);
    add+=(vec3(.9,.95,1.)+film)*(1.-smoothstep(0.,3.6,hd))*1.1;}
  vec3 bg0=texture(uBg,uv).rgb;
  if(uLayer>.5)oC=vec4(max(refl+add+(refr-bg0)*T,0.)*cov,cov*(1.-T));
  else oC=vec4(max(refr*T+refl+add,0.)*cov,cov);
}`;

/* giant bubble (arena): a huge thin-film rim seen from inside/outside, full-view quad */
const FS_GIANT=COMMON+SHADE+`
uniform vec4 uG;       // cx, cy (view px), radius, seed
uniform vec4 uM;       // slow modes n=2,3 (cos,sin)
uniform vec4 uBump;    // cos, sin of bump angle, amplitude px (+ outward, - inward), sigma px
uniform vec4 uRip[4];  // angle, age (<0 none), amplitude px, 0
uniform vec4 uRup;     // origin angle, hole half-angle (<0 none), thinning 0..1, bump-thin gain
in vec2 vPx; out vec4 oC;
float angDist(float c1,float s1,float a){return acos(clamp(c1*cos(a)+s1*sin(a),-1.,1.));}
void main(){
  vec2 d=vPx-uG.xy;float len=length(d)+1e-4;float c1=d.x/len,s1=d.y/len;
  float c2=c1*c1-s1*s1,s2=2.*c1*s1,c3=c2*c1-s2*s1,s3=s2*c1+c2*s1;
  float R=uG.z*(1.+uM.x*c2+uM.y*s2+uM.z*c3+uM.w*s3);
  // tank push: wide flat-topped bump that wraps round the tank
  float adb=acos(clamp(c1*uBump.x+s1*uBump.y,-1.,1.));
  float arc=adb*uG.z/uBump.w;
  float bw=exp(-.5*pow(arc,3.4));
  R+=uBump.z*bw;
  for(int i=0;i<4;i++){ // ripples run along the rim in both directions
    vec4 rp=uRip[i];if(rp.y<0.)continue;
    float ar=angDist(c1,s1,rp.x)*uG.z;
    float fr=1.-smoothstep(4.5*rp.y,4.5*rp.y+40.,ar);
    R+=rp.z*exp(-rp.y/40.)*sin(.11*ar-.55*rp.y)*fr;}
  float hole=1.;float edge=0.;
  if(uRup.y>=0.){float ah=angDist(c1,s1,uRup.x);float dh=(ah-uRup.y)*uG.z;
    if(dh<0.)discard;
    hole=smoothstep(0.,1.,dh);edge=(1.-smoothstep(0.,9.,dh))*(1.-smoothstep(5.,13.,abs(len-R)));}
  float bwid=8.;
  float x=(len-(R-bwid))/bwid;                 // 0 inner edge of the band, 1 at the rim
  float covB=smoothstep(0.,1.,x)*(1.-smoothstep(1.,1.+1.2/bwid,x));
  float haze=.05*smoothstep(-2.,0.,x)*(1.-smoothstep(0.,.2,x));
  float outer=(1.-smoothstep(0.,10.,len-R))*step(R,len);
  vec2 uv=gl_FragCoord.xy/uRes;
  vec2 dir=d/len;
  float rn=mix(.80,.995,clamp(x,0.,1.));
  vec2 q=rn*dir;
  float thin=clamp(uRup.z*bw,0.,1.);
  vec3 refl,refr,fl;float T;
  shadeBubble2(q,vPx/150.,rn,40.,uG.w,thin,uv,refl,refr,T);
  vec3 film=filmColor(vPx/150.,rn,uG.w,thin);
  vec3 bg0=texture(uBg,uv).rgb;
  vec3 col;float al;
  // band: fresnel rim; haze: very faint iridescence over the whole interior
  float cov=clamp(covB+haze,0.,1.);
  vec3 rr=refl*(covB+haze*.4)+vec3(.9,.95,1.)*film*edge*.9*hole+(.8*edge*vec3(.8,.9,1.));
  // faint lens: water beyond the rim is refracted a little
  vec3 lens=(texture(uBlur,uv+dir*vec2(1.,-1.)*.012).rgb-bg0)*(.8*outer*(1.-bw*0.)+covB);
  oC=vec4(max(rr*hole+lens*hole,0.),clamp(cov*(1.-T)*hole,0.,1.));
}`;

const VS_SPR=`#version 300 es
layout(location=0) in vec2 aC; layout(location=1) in vec4 iA; layout(location=2) in vec4 iB;
out vec2 vL; out vec4 vB; out float vSeed; out float vR;
void main(){float e=iA.z+1.6;vec2 px=iA.xy+aC*e;vL=aC*e/iA.z;vB=iB;vSeed=iA.w;vR=iA.z;
  gl_Position=vec4(px.x/${W}.*2.-1.,1.-px.y/${H}.*2.,0.,1.);}`;
const FS_SPR=COMMON+SHADE+`
in vec2 vL; in vec4 vB; in float vSeed; in float vR; out vec4 oC;
void main(){
  float len=length(vL);
  if(vB.x<.5){float a=exp(-len*len*1.5)*vB.y;oC=vec4(vec3(.78,.92,1.)*a,a*.5);return;}
  float cov=clamp((1.-len)*vR+.5,0.,1.);if(cov<=0.)discard;
  vec2 uv=gl_FragCoord.xy/uRes;vec3 refl,refr;float T;
  shadeBubble(vL,min(len,.99),vR,vSeed,vB.z,uv,refl,refr,T);
  float al=cov*vB.y;oC=vec4(max(refr*T+refl,0.)*al,al);
}`;

const VS_GUN=`#version 300 es
layout(location=0) in vec2 aC; layout(location=1) in vec4 iA; layout(location=2) in vec4 iB;
out vec2 vLoc; flat out vec4 vA; flat out vec4 vB;
void main(){vec2 loc=aC*(iB.xy+1.);vLoc=loc;vA=iA;vB=iB;float c=cos(iA.z),s=sin(iA.z);
  vec2 px=iA.xy+vec2(loc.x*c-loc.y*s,loc.x*s+loc.y*c);
  gl_Position=vec4(px.x/${W}.*2.-1.,1.-px.y/${H}.*2.,0.,1.);}`;
const FS_GUN=`#version 300 es
precision highp float;
in vec2 vLoc; flat in vec4 vA; flat in vec4 vB; out vec4 oC;
void main(){
  vec2 h=vB.xy;float rad=min(h.y,1.2);
  vec2 qd=abs(vLoc)-h+rad;float dist=length(max(qd,0.))+min(max(qd.x,qd.y),0.)-rad;
  float cov=clamp(.5-dist,0.,1.);if(cov<=0.)discard;
  float v=clamp(vLoc.y/h.y,-1.,1.),u=vLoc.x/h.x;
  vec2 perp=vec2(-sin(vA.z),cos(vA.z));
  float ls=dot(perp,normalize(vec2(-.5,-.6)));     // light across the barrel axis
  vec3 col;
  if(vA.w<.5){ // barrel: anisotropic stripe highlights on brushed steel
    float cyl=sqrt(max(1.-v*v,0.));
    float diff=max(dot(vec2(v,cyl),normalize(vec2(ls*.9,.55))),0.);
    float st=exp(-pow((v-ls*.62)/.17,2.))*.95+exp(-pow((v+ls*.7)/.10,2.))*.28;
    col=vec3(.50,.53,.58)*(.18+.95*diff)+vec3(1.)*st*(.65+.35*cyl)+vec3(.35,.55,.8)*exp(-pow((v+ls*.7)/.2,2.))*.15;
    col*=1.-.35*smoothstep(.9,1.,u);                 // muzzle shadow
    col*=1.-.30*step(u,-.62);                        // dark collar at the base
    col+=vec3(.25)*exp(-pow((u-.78)/.03,2.))*.4;
  }else{ // dark strap with a faint sheen and stitches
    float sh=exp(-pow((v-ls*.5)/.35,2.))*.18;
    col=vec3(.10,.12,.16)+vec3(.5,.6,.8)*sh*1.6;
    col+=vec3(.2)*step(.5,fract(u*h.x*.35))*smoothstep(.6,.5,abs(abs(v)-.62))*.18;
  }
  float al=vB.z*cov;oC=vec4(col*al,al);
}`;

/* ------------------------------------------------------------ GL renderer */
function createRenderer(cv,opts){
  opts=opts||{};
  const gl=cv.getContext('webgl2',{antialias:false,premultipliedAlpha:true,preserveDrawingBuffer:true,alpha:false});
  if(!gl)throw new Error('no webgl2');
  function mkShader(type,src){const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s)+'\n'+src.split('\n').map((l,i)=>(i+1)+': '+l).join('\n'));return s;}
  function mkProg(vs,fs){const p=gl.createProgram();gl.attachShader(p,mkShader(gl.VERTEX_SHADER,vs));gl.attachShader(p,mkShader(gl.FRAGMENT_SHADER,fs));gl.linkProgram(p);
    if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p));
    const u={};const n=gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);
    for(let i=0;i<n;i++){const inf=gl.getActiveUniform(p,i);u[inf.name.replace('[0]','')]=gl.getUniformLocation(p,inf.name);}
    return{p,u};}
  const P={bg:mkProg(VS_QUAD,FS_BG),blur:mkProg(VS_QUAD,FS_BLUR),blit:mkProg(VS_QUAD,FS_BLIT),
    bub:mkProg(VS_BUB,FS_BUB),spr:mkProg(VS_SPR,FS_SPR),gun:mkProg(VS_GUN,FS_GUN),giant:mkProg(VS_BUB,FS_GIANT)};
  const quadBuf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
  function mkVAO(instBuf){const v=gl.createVertexArray();gl.bindVertexArray(v);
    gl.bindBuffer(gl.ARRAY_BUFFER,quadBuf);gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
    if(instBuf){gl.bindBuffer(gl.ARRAY_BUFFER,instBuf);
      gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,4,gl.FLOAT,false,32,0);gl.vertexAttribDivisor(1,1);
      gl.enableVertexAttribArray(2);gl.vertexAttribPointer(2,4,gl.FLOAT,false,32,16);gl.vertexAttribDivisor(2,1);}
    gl.bindVertexArray(null);return v;}
  const NSPR=opts.maxSprites||5200,NGUN=100;
  const sprData=new Float32Array(NSPR*8),gunData=new Float32Array(NGUN*8);
  const sprBuf=gl.createBuffer(),gunBuf=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,sprBuf);gl.bufferData(gl.ARRAY_BUFFER,sprData.byteLength,gl.DYNAMIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER,gunBuf);gl.bufferData(gl.ARRAY_BUFFER,gunData.byteLength,gl.DYNAMIC_DRAW);
  const vaoQuad=mkVAO(null),vaoSpr=mkVAO(sprBuf),vaoGun=mkVAO(gunBuf);
  function mkTex(w,h){const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);return t;}
  function mkFBO(tex){const f=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);return f;}
  const HW=W>>1,HH=H>>1;
  const texBg=mkTex(W,H),texA=mkTex(HW,HH),texB=mkTex(HW,HH);
  const fboBg=mkFBO(texBg),fboA=mkFBO(texA),fboB=mkFBO(texB);
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  function drawQuad(){gl.bindVertexArray(vaoQuad);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);}
  const r={gl,P,UB:new Float32Array(MAXB*24)};

  // pass 1-3: procedural underwater -> half-res blur (2 separable passes) -> composite, then enable premultiplied blending
  r.beginScene=function(time,camX,camY,dark){
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER,fboBg);gl.viewport(0,0,W,H);
    gl.useProgram(P.bg.p);gl.uniform2f(P.bg.u.uRes,W,H);gl.uniform1f(P.bg.u.uTime,time);gl.uniform2f(P.bg.u.uCam,camX||0,camY||0);
    if(dark)gl.uniform3f(P.bg.u.uDark,1,dark[0],dark[1]);else gl.uniform3f(P.bg.u.uDark,0,0,0);
    drawQuad();
    gl.useProgram(P.blur.p);gl.uniform1i(P.blur.u.uSrc,0);gl.uniform2f(P.blur.u.uOut,HW,HH);gl.viewport(0,0,HW,HH);
    gl.bindFramebuffer(gl.FRAMEBUFFER,fboA);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texBg);gl.uniform2f(P.blur.u.uDir,1.6,0);drawQuad();
    gl.bindFramebuffer(gl.FRAMEBUFFER,fboB);gl.bindTexture(gl.TEXTURE_2D,texA);gl.uniform2f(P.blur.u.uDir,0,1.6);drawQuad();
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,W,H);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,texBg);
    gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,texB);
    gl.useProgram(P.blit.p);gl.uniform1i(P.blit.u.uSrc,0);gl.uniform2f(P.blit.u.uRes,W,H);drawQuad();
    gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  };

  // bubble uniform packing: 6 vec4 per bubble
  r.fillBubble=function(slot,bb,rs,scale,rupAge){
    const o=slot*24,UB=r.UB;
    UB[o]=bb.x+rs.ox;UB[o+1]=bb.y+rs.oy;UB[o+2]=bb.R*scale;UB[o+3]=rs.stress;
    UB[o+4]=rs.a[0];UB[o+5]=rs.a[1];UB[o+6]=rs.a[2];UB[o+7]=rs.a[3];
    UB[o+8]=rs.a[4];UB[o+9]=rs.a[5];UB[o+10]=rs.swell;
    UB[o+11]=rs.stress>0.12?0.03*Math.pow(rs.stress,1.2):0;
    UB[o+12]=rs.rAge;UB[o+13]=rs.rAmp;UB[o+14]=rupAge;UB[o+15]=rs.seed;
    UB[o+16]=rs.rC;UB[o+17]=rs.rS;UB[o+18]=rs.dentA;UB[o+19]=0;
    UB[o+20]=rs.dentC;UB[o+21]=rs.dentS;UB[o+22]=Math.cos(bb.popAngle||0);UB[o+23]=Math.sin(bb.popAngle||0);
  };
  r.bubBegin=function(time,walls,layer){
    const pr=P.bub;gl.useProgram(pr.p);gl.bindVertexArray(vaoQuad);
    gl.uniform2f(pr.u.uRes,W,H);gl.uniform1f(pr.u.uTime,time);gl.uniform1i(pr.u.uBg,0);gl.uniform1i(pr.u.uBlur,1);
    gl.uniform1f(pr.u.uWalls,walls);gl.uniform1f(pr.u.uLayer,layer);
  };
  r.bubDraw=function(n,x0,y0,x1,y1){
    const pr=P.bub;gl.uniform1i(pr.u.uCount,n);gl.uniform4fv(pr.u.uB,r.UB,0,n*24);
    gl.uniform4f(pr.u.uRect,x0,y0,x1,y1);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
  };

  // metal guns: oriented quads, strap first, barrel after
  let gunN=0;
  r.gunBegin=function(){gunN=0;};
  function gunPush(x,y,ang,kind,hl,hw,alpha){const o=gunN*8;gunData[o]=x;gunData[o+1]=y;gunData[o+2]=ang;gunData[o+3]=kind;gunData[o+4]=hl;gunData[o+5]=hw;gunData[o+6]=alpha;gunN++;}
  r.gunAssembly=function(ox,oy,ang,R,sc,off,alpha){ // origin = host centre
    if(gunN>=NGUN-2)return;
    const dx=Math.cos(ang),dy=Math.sin(ang),sd=0.5*R,chord=Math.sqrt(Math.max(R*R-sd*sd,1));
    gunPush(ox+dx*sd,oy+dy*sd,ang+Math.PI/2,1,chord*0.78,2.4*sc,alpha);
    gunPush(ox+dx*(sd+9*sc+off),oy+dy*(sd+9*sc+off),ang,0,9*sc,2.5*sc,alpha);
  };
  r.gunFlush=function(){
    if(!gunN)return;
    gl.useProgram(P.gun.p);gl.bindVertexArray(vaoGun);
    gl.bindBuffer(gl.ARRAY_BUFFER,gunBuf);gl.bufferSubData(gl.ARRAY_BUFFER,0,gunData,0,gunN*8);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,gunN);
  };

  // sprites: kind 0 droplet glow, kind 1 film bubble (bullets, tiny bubbles)
  let sprN=0;
  r.sprBegin=function(){sprN=0;};
  r.sprPush=function(x,y,rad,seed,kind,alpha,extra){if(sprN>=NSPR)return;const o=sprN*8;sprData[o]=x;sprData[o+1]=y;sprData[o+2]=rad;sprData[o+3]=seed;sprData[o+4]=kind;sprData[o+5]=alpha;sprData[o+6]=extra;sprN++;};
  r.sprFlush=function(time){
    if(!sprN)return;
    const pr=P.spr;gl.useProgram(pr.p);gl.bindVertexArray(vaoSpr);
    gl.uniform2f(pr.u.uRes,W,H);gl.uniform1f(pr.u.uTime,time);gl.uniform1i(pr.u.uBg,0);gl.uniform1i(pr.u.uBlur,1);
    gl.bindBuffer(gl.ARRAY_BUFFER,sprBuf);gl.bufferSubData(gl.ARRAY_BUFFER,0,sprData,0,sprN*8);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,sprN);
  };

  // giant bubble film. g: {cx,cy,R,seed,m:[4],bump:[ang,amp,sigma],rip:[[ang,age,amp]x4],rup:[origin,hole,thin]}
  const _rip=new Float32Array(16);
  r.drawGiant=function(time,g){
    const pr=P.giant;gl.useProgram(pr.p);gl.bindVertexArray(vaoQuad);
    gl.uniform2f(pr.u.uRes,W,H);gl.uniform1f(pr.u.uTime,time);gl.uniform1i(pr.u.uBg,0);gl.uniform1i(pr.u.uBlur,1);
    gl.uniform4f(pr.u.uG,g.cx,g.cy,g.R,g.seed);
    gl.uniform4f(pr.u.uM,g.m[0],g.m[1],g.m[2],g.m[3]);
    gl.uniform4f(pr.u.uBump,Math.cos(g.bump[0]),Math.sin(g.bump[0]),g.bump[1],Math.max(g.bump[2],1));
    for(let i=0;i<4;i++){const q=g.rip[i];_rip[i*4]=q?q[0]:0;_rip[i*4+1]=q?q[1]:-1;_rip[i*4+2]=q?q[2]:0;_rip[i*4+3]=0;}
    gl.uniform4fv(pr.u.uRip,_rip);
    gl.uniform4f(pr.u.uRup,g.rup[0],g.rup[1],g.rup[2],0);
    gl.uniform4f(pr.u.uRect,0,0,W,H);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
  };
  return r;
}

return{W,H,MAXB,TAU,mulberry32,clamp,wrapA,turnToward,SPECS,LAYOUT,mkRS,zeroRS,kick,wN,stepRS,gunTilt,makeParticles,createRenderer};
})();
