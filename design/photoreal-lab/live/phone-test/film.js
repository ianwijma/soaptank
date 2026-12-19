/* film.js: WebGL2 pieces of the phone speed test (classic script, no libraries, no requests).
   Derived from ../bubble-lab.js (shared walls, giant arena bubble, guns, particles, mode physics), restyled to the
   chosen "Soap film" look (out/round2/bubbles/L1.png): a thin, clear, calm film, blue for the player, pink for enemies.
   This shader is meant to be ported into the game, so it is kept small and documented.

   Units: game px (the game's 550x450 stage). The view shows the game's scale and may show more around it
   (a phone held upright sees more above and below); setView() picks the part of the world that is drawn.
   Two ways of drawing bubbles: "Live film" (the film shader per bubble) and "Sprites" (two pre-made sprites).
   Rendering only: no game rules here. */
"use strict";
var SoapGL = (function () {
const W = 550, H = 450, MAXB = 16, TAU = Math.PI * 2;

/* ------------------------------------------------------------ util */
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
function wrapA(a) { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; }
function turnToward(cur, tgt, maxd) { let d = wrapA(tgt - cur); if (d > maxd) d = maxd; else if (d < -maxd) d = -maxd; return cur + d; }

/* ------------------------------------------------------------ cluster layouts (local frame, +x = gun side) */
const SPECS = { // [radius, parent, angle deg]
  player: [[28.8, -1, 0], [22.5, 0, 125], [22.5, 0, -125], [12.6, 0, 180], [12.6, 0, 62], [12.6, 0, -62], [7, 1, 40], [7, 2, -40]],
  enemy: [[22.5, -1, 0], [12.6, 0, 80], [12.6, 0, -80], [7, 0, 180], [7, 1, 20]],
  stress: [[28.8, -1, 0], [22.5, 0, 125], [22.5, 0, -125], [12.6, 0, 180], [12.6, 0, 62], [12.6, 0, -62], [7, 1, 40], [7, 2, -40], [7, 3, 110], [7, 4, -20]]
};
const LAYOUT = {};
(function () {
  for (const k in SPECS) {
    const P = [];
    SPECS[k].forEach(([r, par, ang]) => {
      if (par < 0) { P.push({ r, x: 0, y: 0 }); return; }
      const q = P[par], a = ang * Math.PI / 180, d = (r + q.r) * 0.9;
      P.push({ r, x: q.x + Math.cos(a) * d, y: q.y + Math.sin(a) * d });
    });
    const link = [];
    for (let i = 0; i < P.length; i++) { link.push([]); for (let j = 0; j < P.length; j++) {
      const d = Math.hypot(P[i].x - P[j].x, P[i].y - P[j].y); link[i][j] = i !== j && d < (P[i].r + P[j].r) * 1.12; } }
    for (let it = 0; it < 80; it++) { // relax: linked pairs overlap ~10%, others do not
      for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
        const dx = P[j].x - P[i].x, dy = P[j].y - P[i].y, d = Math.hypot(dx, dy) || 1e-3, tg = 0.9 * (P[i].r + P[j].r);
        let e = 0; if (link[i][j]) e = d - tg; else if (d < tg) e = d - tg;
        const wi = i === 0 ? 0 : 1, wj = 1, s = e * 0.35 / (wi + wj);
        P[i].x += dx / d * s * wi; P[i].y += dy / d * s * wi; P[j].x -= dx / d * s * wj; P[j].y -= dy / d * s * wj;
      } }
    LAYOUT[k] = P;
  }
})();

/* ------------------------------------------------------------ render-only bubble state + shape modes (live film only) */
function mkRS(seed) { return { a: new Float32Array(6), v: new Float32Array(6), ox: 0, oy: 0, ovx: 0, ovy: 0, swell: 0, swv: 0,
  rAge: -1, rAmp: 0, rC: 1, rS: 0, dentA: 0, dentC: 1, dentS: 0, stress: 0, seed: (seed * 0.6180339) % 1 }; }
function kick(rs, m, amp, ang, n) { rs.v[m] += amp * Math.cos(n * ang); rs.v[m + 1] += amp * Math.sin(n * ang); }
function wN(n, R) { const r = Math.max(R, 3); return Math.min(1.4, 15.8 * Math.sqrt(n * (n - 1) * (n + 2) / (r * r * r))); }
function stepRS(rs, R, f0, f1, f2, f3, tr, ax, ay, rnd) {
  const a = rs.a, v = rs.v;
  for (let m = 0; m < 6; m++) {
    const n = 2 + (m >> 1), w = wN(n, R), g = 0.05 * (n - 1);
    let F = m === 0 ? f0 : m === 1 ? f1 : m === 2 ? f2 : m === 3 ? f3 : 0;
    if (rs.stress > 0.05) F += (rnd() - 0.5) * tr * (n === 2 ? 1 : 1.6);
    v[m] += -w * w * a[m] - g * v[m] + F; a[m] = clamp(a[m] + v[m], -0.18, 0.18);
  }
  const Tx = -ax * R * 0.6, Ty = -ay * R * 0.6;
  rs.ovx += 0.08 * (Tx - rs.ox) - 0.25 * rs.ovx; rs.ovy += 0.08 * (Ty - rs.oy) - 0.25 * rs.ovy;
  rs.ox += rs.ovx; rs.oy += rs.ovy;
  const ol = Math.hypot(rs.ox, rs.oy); if (ol > 3) { rs.ox *= 3 / ol; rs.oy *= 3 / ol; }
  rs.swv += -0.15 * rs.swell - 0.2 * rs.swv; rs.swell += rs.swv;
  if (rs.rAge >= 0) { rs.rAge++; if (rs.rAge > 90) rs.rAge = -1; }
  rs.dentA = 0;
}
function zeroRS(r) { r.a.fill(0); r.v.fill(0); r.ox = r.oy = r.ovx = r.ovy = 0; r.swell = r.swv = 0; r.rAge = -1; r.rAmp = 0; r.dentA = 0; r.stress = 0; }
function gunTilt(rs, phi) {
  const a = rs.a;
  const f = a[0] * Math.cos(2 * phi) + a[1] * Math.sin(2 * phi) + a[2] * Math.cos(3 * phi) + a[3] * Math.sin(3 * phi) + a[4] * Math.cos(4 * phi) + a[5] * Math.sin(4 * phi);
  const df = -2 * a[0] * Math.sin(2 * phi) + 2 * a[1] * Math.cos(2 * phi) - 3 * a[2] * Math.sin(3 * phi) + 3 * a[3] * Math.cos(3 * phi) - 4 * a[4] * Math.sin(4 * phi) + 4 * a[5] * Math.cos(4 * phi);
  gunTilt.f = f; gunTilt.rot = clamp(df * 0.7, -0.3, 0.3);
}

/* ------------------------------------------------------------ particles (droplets + tiny bubbles), game px */
function makeParticles(ND, NT) {
  const P = { ND, NT,
    DX: new Float32Array(ND), DY: new Float32Array(ND), DVX: new Float32Array(ND), DVY: new Float32Array(ND), DL: new Float32Array(ND), DM: new Float32Array(ND), DS: new Float32Array(ND),
    TX: new Float32Array(NT), TY: new Float32Array(NT), TVX: new Float32Array(NT), TVY: new Float32Array(NT), TR: new Float32Array(NT), TL: new Float32Array(NT), TM: new Float32Array(NT), TS: new Float32Array(NT),
    dHead: 0, tHead: 0 };
  P.spawnDrop = function (x, y, vx, vy, size, life) { const i = P.dHead++ % ND; P.DX[i] = x; P.DY[i] = y; P.DVX[i] = vx; P.DVY[i] = vy; P.DS[i] = size; P.DL[i] = P.DM[i] = life; };
  P.spawnTiny = function (x, y, vx, vy, r, life, seed) { const i = P.tHead++ % NT; P.TX[i] = x; P.TY[i] = y; P.TVX[i] = vx; P.TVY[i] = vy; P.TR[i] = r; P.TL[i] = P.TM[i] = life; P.TS[i] = seed; };
  P.clear = function () { P.DL.fill(0); P.TL.fill(0); };
  P.update = function () {
    for (let i = 0; i < ND; i++) { if (P.DL[i] <= 0) continue; P.DL[i]--; P.DX[i] += P.DVX[i]; P.DY[i] += P.DVY[i]; P.DVX[i] *= 0.94; P.DVY[i] *= 0.94; }
    for (let i = 0; i < NT; i++) { if (P.TL[i] <= 0) continue; P.TL[i]--; P.TX[i] += P.TVX[i]; P.TY[i] += P.TVY[i]; P.TVX[i] *= 0.97; P.TVY[i] *= 0.97; }
  };
  return P;
}

/* ------------------------------------------------------------ GLSL */
const VS_QUAD = `#version 300 es
layout(location=0) in vec2 aC;
void main(){gl_Position=vec4(aC,0.,1.);}`;

// game px -> clip space. uView = view centre x, y and half size w, h in game px (y points down in game px)
const VIEW = `uniform vec4 uView;
vec4 toClip(vec2 px){return vec4((px.x-uView.x)/uView.z,(uView.y-px.y)/uView.w,0.,1.);}`;

const COMMON = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uTime;
uniform sampler2D uBg; uniform sampler2D uBlur;   // the reef as seen on screen, sharp and blurred (screen uv)
`;

const FS_BLUR = `#version 300 es
precision highp float;
uniform sampler2D uSrc; uniform vec2 uDir; uniform vec2 uOut; out vec4 oC;
void main(){
  vec2 st=gl_FragCoord.xy/uOut;
  vec2 d=uDir/vec2(textureSize(uSrc,0)); vec4 s=texture(uSrc,st)*.2270270270;
  s+=(texture(uSrc,st+d*1.3846153846)+texture(uSrc,st-d*1.3846153846))*.3162162162;
  s+=(texture(uSrc,st+d*3.2307692308)+texture(uSrc,st-d*3.2307692308))*.0702702703;
  oC=vec4(s.rgb,1.);}`;

// opaque copy (the reef) and premultiplied copy (the baked arena edge)
const FS_BLIT = `#version 300 es
precision highp float;uniform sampler2D uSrc;uniform vec2 uRes;uniform float uOpaque;out vec4 oC;
void main(){vec4 c=texture(uSrc,gl_FragCoord.xy/uRes);oC=uOpaque>.5?vec4(c.rgb,1.):c;}`;

// the reef image, cover-fitted to the screen once per resize (uCover = scale and offset of screen uv into image uv)
const FS_COVER = `#version 300 es
precision highp float;uniform sampler2D uSrc;uniform vec2 uRes;uniform vec4 uCover;out vec4 oC;
void main(){vec2 st=gl_FragCoord.xy/uRes;oC=vec4(texture(uSrc,st*uCover.xy+uCover.zw).rgb,1.);}`;

/* ---- the "Soap film" shading, shared by bubbles, tiny bubbles and bullets ----
   A thin clear film seen from above: mostly the reef behind it, lensed a little, with
     - a faint body tint in the team colour that grows towards the rim (light passes more film at a slant),
     - a Fresnel rim in the team colour and a crisp 1 px edge line,
     - two small window highlights (top left, bottom right): the soft studio light of L1,
     - interference colour only as a faint sheen near the rim; it grows when the bubble is about to pop (film thins).
   No noise, no loops: 2 texture reads and about 45 ALU per covered pixel. */
const SHADE = `
vec3 teamCol(float t){return t<0.?vec3(.80,.88,.95):mix(vec3(.42,.70,1.),vec3(1.,.52,.78),t);}
vec3 interf(float th,float c){vec3 s=sin(8.357*th*c/vec3(650.,532.,450.));return s*s;}   // 8.357 = 2 pi * 1.33
// q: position in the bubble / its radius; rn = |q|; R in px; tint: 0 player, 1 enemy, -1 neutral
void soap(vec2 q,float rn,float R,float seed,float stress,float tint,vec2 uv,out vec3 refl,out vec3 refr,out float T){
  rn=min(rn,.999);float nz=sqrt(1.-rn*rn),fr=1.-nz;
  float F=.03+.97*fr*fr*fr*fr;                                  // Schlick, n = 1.33
  vec3 tc=teamCol(tint);
  vec2 off=vec2(-q.x,q.y)*.022*clamp(R/30.,.3,1.4)*fr;         // weak lens: stronger towards the rim
  refr=mix(texture(uBg,uv+off).rgb,texture(uBlur,uv+off*1.6).rgb,.35+.4*fr);
  refr*=mix(vec3(1.),tc*1.15,.16+.36*fr*fr);                     // body tint
  float rim=smoothstep(.72,1.,rn);
  float edge=exp(-pow((1.-rn)*R/1.1,2.));                        // crisp edge line, about 1 px
  float th=300.+70.*sin(seed*6.28+atan(q.y,q.x)*2.+uTime*.004);  // calm: slow drift only
  th*=1.-.55*stress;
  vec3 I=interf(th,nz);vec3 sheen=(I-dot(I,vec3(.333)))*(.10+.45*stress)*rim;
  vec2 w1=(q-vec2(-.40,-.44))/vec2(.17,.11),w2=(q-vec2(.46,.44))/vec2(.07,.05);
  float hl=exp(-dot(w1,w1)*1.6)*.85+exp(-dot(w2,w2)*1.6)*.30;
  refl=tc*rim*rim*.32+mix(vec3(.88,.94,1.),tc,.4)*edge*.26+sheen+vec3(hl)*(.6+.4*nz);
  refl*=1.+.6*stress;
  T=1.-F*.55;
}
`;

const VS_BUB = `#version 300 es
layout(location=0) in vec2 aC; uniform vec4 uRect; out vec2 vPx;
${VIEW}
void main(){vec2 px=mix(uRect.xy,uRect.zw,aC*.5+.5);vPx=px;gl_Position=toClip(px);}`;

/* one draw per tank: up to 16 bubbles, 6 vec4 each (96 uniform vectors, well under WebGL2's 224).
   Cost per bubble: one quad over the tank's box; per covered pixel a shape test per bubble of that tank
   (about 35 ALU, more while a ripple runs) plus soap() once (3 texture reads with the wall's bg read, about 45 ALU).
   A bubble of radius R costs about (3R)^2 x res^2 pixels of that. The load ramp measures it on the phone:
   16.7 ms / (bubbles at 55 fps) is the frame time one bubble takes. */
const FS_BUB = COMMON + SHADE + `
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
  soap(q,rn,a1.z,rp1.w,a1.w,rv1.w,uv,refl,refr,T);
  vec3 tc=teamCol(rv1.w);
  vec3 add=vec3(0.);
  if(uWalls>.5&&i2>=0){   // shared wall where two bubbles of one tank meet, a brighter Plateau junction where three meet
    vec2 c2=uB[i2*6].xy;float cd=length(c2-a1.xy)+1e-3;
    float dist=abs(p1-p2)/(2.*cd);float in2=clamp(.5-p2/(2.*R2),0.,1.);
    float wall=(1.-smoothstep(.4,1.4,dist))*in2;
    float junc=0.;
    if(i3>=0){vec2 c3=uB[i3*6].xy;float cd3=length(c3-a1.xy)+1e-3;float dist3=abs(p1-p3)/(2.*cd3);
      junc=wall*(1.-smoothstep(.8,3.2,dist3))*clamp(.5-p3/(2.*R3),0.,1.);}
    add+=mix(vec3(.85,.92,1.),tc,.45)*wall*.38+vec3(.95,1.,1.)*junc*.45;
  }
  if(rp1.x>=0.&&rp1.x<42.){vec2 imp=a1.xy+a1.z*rv1.xy;float dd=length(vPx-imp);float g=(dd-1.5*rp1.x)/2.8;
    add+=mix(vec3(.85,.92,1.),tc,.5)*exp(-g*g)*(1.-rp1.x/42.)*.5*(.4+.6*rn);}
  if(rp1.z>=0.){vec2 O=a1.xy+a1.z*u51.zw;float hd=length(vPx-O)-holeR(rp1.z,a1.z);
    cov*=smoothstep(0.,1.,hd);
    add+=vec3(.9,.95,1.)*(1.-smoothstep(0.,3.6,hd))*.9;}
  vec3 bg0=texture(uBg,uv).rgb;
  if(uLayer>.5)oC=vec4(max(refl+add+(refr-bg0)*T,0.)*cov,cov*(1.-T));
  else oC=vec4(max(refr*T+refl+add,0.)*cov,cov);
}`;

/* the arena edge (the field's giant bubble), as in journeys-final: the film adds light softly near the edge and
   never clips, a pale faint sheen, a thin crisp edge line, a slight lens just outside. Wobble, bump, ripples and
   rupture keep the lab's shape maths. Pixels further than 64 px from the edge are discarded early. */
const FS_GIANT = COMMON + SHADE + `
uniform vec4 uG; uniform vec4 uM; uniform vec4 uBump; uniform vec4 uRip[4]; uniform vec4 uRup;
in vec2 vPx; out vec4 oC;
float angDist(float c1,float s1,float a){return acos(clamp(c1*cos(a)+s1*sin(a),-1.,1.));}
void main(){
  vec2 d=vPx-uG.xy;float len=length(d)+1e-4;
  if(abs(len-uG.z)>uG.z*.08+64.)discard;
  float c1=d.x/len,s1=d.y/len;
  float c2=c1*c1-s1*s1,s2=2.*c1*s1,c3=c2*c1-s2*s1,s3=s2*c1+c2*s1;
  float R=uG.z*(1.+uM.x*c2+uM.y*s2+uM.z*c3+uM.w*s3);
  float adb=acos(clamp(c1*uBump.x+s1*uBump.y,-1.,1.));
  float bw=exp(-.5*pow(adb*uG.z/uBump.w,3.4));
  R+=uBump.z*bw;
  for(int i=0;i<4;i++){
    vec4 rp=uRip[i];if(rp.y<0.)continue;
    float ar=angDist(c1,s1,rp.x)*uG.z;
    float fr=1.-smoothstep(4.5*rp.y,4.5*rp.y+40.,ar);
    R+=rp.z*exp(-rp.y/40.)*sin(.11*ar-.55*rp.y)*fr;}
  float hole=1.;
  if(uRup.y>=0.){float ah=angDist(c1,s1,uRup.x);float dh=(ah-uRup.y)*uG.z;if(dh<0.)discard;hole=smoothstep(0.,1.,dh);}
  float x=len-R;                                   // < 0 inside the field
  vec2 uv=gl_FragCoord.xy/uRes;vec2 dir=d/len;
  float inner=exp(-max(-x,0.)/26.)*smoothstep(1.5,-.5,x); // soft light band inside the edge
  float outer=exp(-max(x,0.)/7.)*step(0.,x);              // short lens just outside
  vec3 bg=mix(texture(uBg,uv).rgb,texture(uBlur,uv-dir*vec2(1.,-1.)*.006*outer).rgb,outer*.8);
  float th=320.+60.*sin(atan(d.y,d.x)*3.+uG.w);
  vec3 I=interf(th*(1.-.5*uRup.z*bw),.9);
  vec3 add=vec3(.62,.76,.90)*inner*.34+(I-dot(I,vec3(.333)))*inner*.12;
  vec3 col=1.-(1.-bg)*exp(-add*1.1);               // soft add: lighter near the edge, never white
  col+=vec3(.86,.93,1.)*exp(-x*x/1.6)*.30;         // crisp edge line
  float a=clamp(max(inner,outer)*1.6,0.,1.)*hole;
  if(a<=.002)discard;
  oC=vec4(col*a,a);
}`;

/* live film bullets and tiny bubbles */
const VS_SPR = `#version 300 es
layout(location=0) in vec2 aC; layout(location=1) in vec4 iA; layout(location=2) in vec4 iB;
out vec2 vL; out vec4 vB; out float vSeed; out float vR;
${VIEW}
void main(){float e=iA.z+1.6;vec2 px=iA.xy+aC*e;vL=aC*e/iA.z;vB=iB;vSeed=iA.w;vR=iA.z;gl_Position=toClip(px);}`;
const FS_SPR = COMMON + SHADE + `
in vec2 vL; in vec4 vB; in float vSeed; in float vR; out vec4 oC;
void main(){
  float len=length(vL);
  if(vB.x<.5){float a=exp(-len*len*1.5)*vB.y;oC=vec4(vec3(.78,.92,1.)*a,a*.5);return;}
  float cov=clamp((1.-len)*vR+.5,0.,1.);if(cov<=0.)discard;
  vec2 uv=gl_FragCoord.xy/uRes;vec3 refl,refr;float T;
  soap(vL,len,vR,vSeed,vB.z,vB.w,uv,refl,refr,T);
  float al=cov*vB.y;oC=vec4(max(refr*T+refl,0.)*al,al);
}`;

/* the Core gun: a short silver barrel lying inside its bubble (coil rings in the middle, a darker muzzle at the
   film), with a small square plate at its back. kind 0 = barrel, kind 1 = plate. */
const VS_GUN = `#version 300 es
layout(location=0) in vec2 aC; layout(location=1) in vec4 iA; layout(location=2) in vec4 iB;
out vec2 vLoc; flat out vec4 vA; flat out vec4 vB;
${VIEW}
void main(){vec2 loc=aC*(iB.xy+1.);vLoc=loc;vA=iA;vB=iB;float c=cos(iA.z),s=sin(iA.z);
  vec2 px=iA.xy+vec2(loc.x*c-loc.y*s,loc.x*s+loc.y*c);gl_Position=toClip(px);}`;
const FS_GUN = `#version 300 es
precision highp float;
in vec2 vLoc; flat in vec4 vA; flat in vec4 vB; out vec4 oC;
void main(){
  vec2 h=vB.xy;float rad=vA.w<.5?min(h.y,1.4):min(h.y*.3,1.);
  vec2 qd=abs(vLoc)-h+rad;float dist=length(max(qd,0.))+min(max(qd.x,qd.y),0.)-rad;
  float cov=clamp(.5-dist,0.,1.);if(cov<=0.)discard;
  float v=clamp(vLoc.y/h.y,-1.,1.),u=vLoc.x/h.x;
  vec2 perp=vec2(-sin(vA.z),cos(vA.z));
  float ls=dot(perp,normalize(vec2(-.5,-.6)));
  vec3 col;
  if(vA.w<.5){
    float cyl=sqrt(max(1.-v*v,0.));
    float diff=max(dot(vec2(v,cyl),normalize(vec2(ls*.9,.55))),0.);
    float st=exp(-pow((v-ls*.55)/.16,2.))*.9+exp(-pow((v+ls*.7)/.10,2.))*.22;
    col=vec3(.56,.59,.64)*(.22+.85*diff)+vec3(1.)*st*(.6+.4*cyl);
    float coil=step(-.45,u)*step(u,.35)*smoothstep(.25,.5,abs(fract(u*h.x/2.6)-.5)*2.);
    col*=1.-.45*coil;                                       // coil rings
    col*=1.-.40*smoothstep(.80,.86,u);                      // muzzle
    col+=vec3(.3)*exp(-pow((u-.80)/.025,2.))*.5;            // muzzle lip
  }else{
    float b=smoothstep(.62,.82,max(abs(u),abs(v)));
    col=mix(vec3(.60,.63,.68),vec3(.22,.24,.28),b);
    col*=1.-.55*step(abs(u),.5)*smoothstep(.12,.05,abs(abs(v)-.22));  // the two marks of the plate
    col+=vec3(.25)*exp(-pow((v+ls*.6)/.3,2.))*.3;
  }
  float al=vB.z*cov;oC=vec4(col*al,al);
}`;

/* ---- the two pre-made sprites per bubble ("Sprites" way of drawing) ----
   Baked once into one 512x256 atlas with the same soap() look: tile 0 = film body, tile 1 = rim + highlights.
   Drawing then is one instanced quad per layer for ALL bubbles: no film maths, no background lookups. */
const FS_BAKE = COMMON + SHADE + `
uniform vec2 uTile; uniform float uLayer; out vec4 oC;
void main(){
  vec2 p=(gl_FragCoord.xy-uTile)/128.-1.; vec2 q=vec2(p.x,-p.y);
  float rn0=length(q);float cov=clamp((1.-rn0)*128.+.5,0.,1.);
  if(cov<=0.){oC=vec4(0.);return;}
  float rn=min(rn0,.999);float nz=sqrt(1.-rn*rn),fr=1.-nz;
  if(uLayer<.5){   // body: the team tint as a faint veil (white here; the sprite pass tints it)
    float a=clamp(.10+.34*fr*fr,0.,.5)*cov;
    oC=vec4(vec3(1.)*a,a);
  }else{           // rim, edge line and window highlights, the same as soap()
    float rim=smoothstep(.72,1.,rn),edge=exp(-pow((1.-rn)*128./1.1,2.));
    vec2 w1=(q-vec2(-.40,-.44))/vec2(.17,.11),w2=(q-vec2(.46,.44))/vec2(.07,.05);
    float hl=exp(-dot(w1,w1)*1.6)*.85+exp(-dot(w2,w2)*1.6)*.30;
    vec3 col=vec3(rim*rim*.32)+vec3(edge*.26)+vec3(hl);
    float a=clamp(dot(col,vec3(.3333))*.8,0.,1.);
    oC=vec4(min(col,vec3(1.5))*cov,a*cov);
  }
}`;
const VS_ST = `#version 300 es
layout(location=0) in vec2 aC; layout(location=1) in vec4 iA; layout(location=2) in vec4 iB;
uniform float uPass; out vec2 vUv; out vec4 vB; out float vSeed;
${VIEW}
void main(){
  float e=iA.z*1.12+.6; vec2 px=iA.xy+aC*e;
  float a=uPass>.5?iB.y:0.; float c=cos(a),s=sin(a);
  vec2 r=vec2(aC.x*c-aC.y*s,aC.x*s+aC.y*c);
  vUv=vec2(uPass*.5+(r.x*.5+.5)*.5,.5-r.y*.5);
  vB=iB;vSeed=iA.w;gl_Position=toClip(px);}`;
const FS_ST = `#version 300 es
precision highp float;
uniform sampler2D uAtlas; uniform float uPass; in vec2 vUv; in vec4 vB; in float vSeed; out vec4 oC;
void main(){
  vec4 c=texture(uAtlas,vUv);
  vec3 tc=vB.z<0.?vec3(.80,.88,.95):mix(vec3(.42,.70,1.),vec3(1.,.52,.78),vB.z);
  c.rgb*=uPass<.5?tc:mix(vec3(1.),tc,.6);
  oC=c*vB.x;
}`;

/* ------------------------------------------------------------ GL renderer */
function createRenderer(cv, opts) {
  opts = opts || {};
  const gl = cv.getContext('webgl2', { antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: false, alpha: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL2 is not available in this browser');
  function mkShader(type, src, name) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader ' + name + ' did not compile: ' + (gl.getShaderInfoLog(s) || '(no log)').slice(0, 400)); return s; }
  function mkProg(name, vs, fs) { const p = gl.createProgram(); gl.attachShader(p, mkShader(gl.VERTEX_SHADER, vs, name + '.vs')); gl.attachShader(p, mkShader(gl.FRAGMENT_SHADER, fs, name + '.fs')); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('program ' + name + ' did not link: ' + (gl.getProgramInfoLog(p) || '(no log)').slice(0, 400));
    const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const inf = gl.getActiveUniform(p, i); u[inf.name.replace('[0]', '')] = gl.getUniformLocation(p, inf.name); }
    return { p, u }; }
  const P = { blur: mkProg('blur', VS_QUAD, FS_BLUR), blit: mkProg('blit', VS_QUAD, FS_BLIT), cover: mkProg('cover', VS_QUAD, FS_COVER),
    bub: mkProg('bubble', VS_BUB, FS_BUB), spr: mkProg('tiny', VS_SPR, FS_SPR), gun: mkProg('gun', VS_GUN, FS_GUN),
    giant: mkProg('arena', VS_BUB, FS_GIANT), bake: mkProg('bake', VS_QUAD, FS_BAKE), st: mkProg('sprites', VS_ST, FS_ST) };
  const quadBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  function mkVAO(instBuf) { const v = gl.createVertexArray(); gl.bindVertexArray(v);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    if (instBuf) { gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribDivisor(1, 1);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(2, 1); }
    gl.bindVertexArray(null); return v; }
  const NSPR = opts.maxSprites || 2000, NGUN = opts.maxGuns || 1000, NST = opts.maxSt || 1400;
  const sprData = new Float32Array(NSPR * 8), gunData = new Float32Array(NGUN * 8), stData = new Float32Array(NST * 8);
  const sprBuf = gl.createBuffer(), gunBuf = gl.createBuffer(), stBuf = gl.createBuffer();
  for (const [b, d] of [[sprBuf, sprData], [gunBuf, gunData], [stBuf, stData]]) { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, d.byteLength, gl.DYNAMIC_DRAW); }
  const vaoQuad = mkVAO(null), vaoSpr = mkVAO(sprBuf), vaoGun = mkVAO(gunBuf), vaoSt = mkVAO(stBuf);
  function mkTex(w, h, filter) { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter || gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; }
  function mkFBO(tex, what) { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error('framebuffer for ' + what + ' is incomplete (status ' + st + ')');
    return f; }
  function drawQuad() { gl.bindVertexArray(vaoQuad); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }

  // view: centre and half size in game px; res: canvas px per game px
  const r = { gl, P, UB: new Float32Array(MAXB * 24), BW: W, BH: H, res: 1, drawCalls: 0, view: [W / 2, H / 2, W / 2, H / 2] };
  let texSrc = null, srcW = 1, srcH = 1, texScreen = null, texA = null, texB = null, texArena = null, fboScreen = null, fboA = null, fboB = null, fboArena = null, texAtlas = null, fboAtlas = null;
  let screenDirty = true, arenaDirty = true, arenaG = null;
  function setViewUniform(pr) { gl.uniform4f(pr.u.uView, r.view[0], r.view[1], r.view[2], r.view[3]); }

  // the canvas shows viewW x viewH game px around (cx, cy), at res canvas px per game px
  r.setView = function (cx, cy, viewW, viewH, res) {
    r.view = [cx, cy, viewW / 2, viewH / 2]; r.res = res;
    const bw = Math.max(2, Math.round(viewW * res)), bh = Math.max(2, Math.round(viewH * res));
    if (bw === r.BW && bh === r.BH && texScreen) { screenDirty = arenaDirty = true; return; }
    r.BW = bw; r.BH = bh; cv.width = bw; cv.height = bh;
    for (const t of [texScreen, texA, texB, texArena]) if (t) gl.deleteTexture(t);
    for (const f of [fboScreen, fboA, fboB, fboArena]) if (f) gl.deleteFramebuffer(f);
    const hw = bw >> 1, hh = bh >> 1;
    texScreen = mkTex(bw, bh); texA = mkTex(hw, hh); texB = mkTex(hw, hh); texArena = mkTex(bw, bh);
    fboScreen = mkFBO(texScreen, 'the reef'); fboA = mkFBO(texA, 'blur A'); fboB = mkFBO(texB, 'blur B'); fboArena = mkFBO(texArena, 'the arena edge');
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    screenDirty = true; arenaDirty = true;
  };
  // img: an <img> of the reef. It is cover-fitted to the view (no stretching, no mirrored tiles).
  r.loadReef = function (img) {
    while (gl.getError()) { /* clear older errors */ }
    if (texSrc) gl.deleteTexture(texSrc);
    texSrc = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, texSrc);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const err = gl.getError(); if (err) throw new Error('the reef texture did not upload (GL error ' + err + ', image ' + img.width + 'x' + img.height + ')');
    srcW = img.width; srcH = img.height;
    screenDirty = true; arenaDirty = true;
  };
  function buildScreen() { // the reef is still: fit it and blur it once per resize (half-res, 2 separable passes)
    gl.disable(gl.BLEND);
    const ia = srcW / srcH, va = r.BW / r.BH;
    const sx = va > ia ? 1 : va / ia, sy = va > ia ? ia / va : 1;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboScreen); gl.viewport(0, 0, r.BW, r.BH);
    gl.useProgram(P.cover.p); gl.uniform1i(P.cover.u.uSrc, 0); gl.uniform2f(P.cover.u.uRes, r.BW, r.BH); gl.uniform4f(P.cover.u.uCover, sx, sy, (1 - sx) / 2, (1 - sy) / 2);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texSrc); drawQuad();
    const hw = r.BW >> 1, hh = r.BH >> 1;
    gl.useProgram(P.blur.p); gl.uniform1i(P.blur.u.uSrc, 0); gl.uniform2f(P.blur.u.uOut, hw, hh); gl.viewport(0, 0, hw, hh);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboA); gl.bindTexture(gl.TEXTURE_2D, texScreen); gl.uniform2f(P.blur.u.uDir, 2.4, 0); drawQuad();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboB); gl.bindTexture(gl.TEXTURE_2D, texA); gl.uniform2f(P.blur.u.uDir, 0, 2.4); drawQuad();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, r.BW, r.BH);
    screenDirty = false;
  }
  function bindScene() {
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texScreen);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texB);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, texAtlas);
  }
  // pass 1: the reef (opaque), then premultiplied blending for everything else. Sets every state it needs,
  // so another renderer may use the same context in between (the journey does).
  r.beginFrame = function () {
    r.drawCalls = 0;
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.SCISSOR_TEST);
    if (screenDirty) buildScreen();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, r.BW, r.BH);
    gl.disable(gl.BLEND); bindScene();
    gl.useProgram(P.blit.p); gl.uniform1i(P.blit.u.uSrc, 0); gl.uniform2f(P.blit.u.uRes, r.BW, r.BH); gl.uniform1f(P.blit.u.uOpaque, 1);
    drawQuad(); r.drawCalls++;
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  };

  // live film: 6 vec4 per bubble. tint: 0 player (blue), 1 enemy (pink)
  r.fillBubble = function (slot, bb, rs, scale, rupAge, tint) {
    const o = slot * 24, UB = r.UB;
    UB[o] = bb.x + rs.ox; UB[o + 1] = bb.y + rs.oy; UB[o + 2] = bb.R * scale; UB[o + 3] = rs.stress;
    UB[o + 4] = rs.a[0]; UB[o + 5] = rs.a[1]; UB[o + 6] = rs.a[2]; UB[o + 7] = rs.a[3];
    UB[o + 8] = rs.a[4]; UB[o + 9] = rs.a[5]; UB[o + 10] = rs.swell;
    UB[o + 11] = rs.stress > 0.12 ? 0.03 * Math.pow(rs.stress, 1.2) : 0;
    UB[o + 12] = rs.rAge; UB[o + 13] = rs.rAmp; UB[o + 14] = rupAge; UB[o + 15] = rs.seed;
    UB[o + 16] = rs.rC; UB[o + 17] = rs.rS; UB[o + 18] = rs.dentA; UB[o + 19] = tint || 0;
    UB[o + 20] = rs.dentC; UB[o + 21] = rs.dentS; UB[o + 22] = Math.cos(bb.popAngle || 0); UB[o + 23] = Math.sin(bb.popAngle || 0);
  };
  r.bubBegin = function (time, walls, layer) {
    const pr = P.bub; gl.useProgram(pr.p); gl.bindVertexArray(vaoQuad); setViewUniform(pr);
    gl.uniform2f(pr.u.uRes, r.BW, r.BH); gl.uniform1f(pr.u.uTime, time); gl.uniform1i(pr.u.uBg, 0); gl.uniform1i(pr.u.uBlur, 1);
    gl.uniform1f(pr.u.uWalls, walls); gl.uniform1f(pr.u.uLayer, layer);
  };
  r.bubDraw = function (n, x0, y0, x1, y1) {
    const v = r.view; if (x1 < v[0] - v[2] || x0 > v[0] + v[2] || y1 < v[1] - v[3] || y0 > v[1] + v[3]) return;  // off screen
    const pr = P.bub; gl.uniform1i(pr.u.uCount, n); gl.uniform4fv(pr.u.uB, r.UB, 0, n * 24);
    gl.uniform4f(pr.u.uRect, x0, y0, x1, y1); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); r.drawCalls++;
  };

  // the Core gun (both ways of drawing)
  let gunN = 0;
  r.gunBegin = function () { gunN = 0; };
  function gunPush(x, y, ang, kind, hl, hw, alpha) { const o = gunN * 8; gunData[o] = x; gunData[o + 1] = y; gunData[o + 2] = ang; gunData[o + 3] = kind; gunData[o + 4] = hl; gunData[o + 5] = hw; gunData[o + 6] = alpha; gunN++; }
  // ox, oy: the host bubble's centre; R: its radius; off: recoil (px, negative = back)
  r.gunAssembly = function (ox, oy, ang, R, sc, off, alpha) {
    if (gunN >= NGUN - 2) return;
    const dx = Math.cos(ang), dy = Math.sin(ang);
    const back = -0.42 * R + off, tip = 1.02 * R + off, hl = (tip - back) / 2, mid = (tip + back) / 2, hw = Math.max(1.6, 0.15 * R);
    const ps = Math.max(2.2, 0.2 * R);
    gunPush(ox + dx * (back - ps * 0.4), oy + dy * (back - ps * 0.4), ang, 1, ps, ps, alpha);
    gunPush(ox + dx * mid, oy + dy * mid, ang, 0, hl, hw, alpha);
  };
  r.gunFlush = function () {
    if (!gunN) return;
    gl.useProgram(P.gun.p); gl.bindVertexArray(vaoGun); setViewUniform(P.gun);
    gl.bindBuffer(gl.ARRAY_BUFFER, gunBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, gunData, 0, gunN * 8);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, gunN); r.drawCalls++;
  };

  // live film sprites: kind 0 droplet glow, kind 1 film bubble. tint: 0 player, 1 enemy, -1 neutral
  let sprN = 0;
  r.sprBegin = function () { sprN = 0; };
  r.sprPush = function (x, y, rad, seed, kind, alpha, stress, tint) { if (sprN >= NSPR) return; const o = sprN * 8; sprData[o] = x; sprData[o + 1] = y; sprData[o + 2] = rad; sprData[o + 3] = seed; sprData[o + 4] = kind; sprData[o + 5] = alpha; sprData[o + 6] = stress || 0; sprData[o + 7] = tint == null ? -1 : tint; sprN++; };
  r.sprFlush = function (time) {
    if (!sprN) return;
    const pr = P.spr; gl.useProgram(pr.p); gl.bindVertexArray(vaoSpr); setViewUniform(pr);
    gl.uniform2f(pr.u.uRes, r.BW, r.BH); gl.uniform1f(pr.u.uTime, time); gl.uniform1i(pr.u.uBg, 0); gl.uniform1i(pr.u.uBlur, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, sprBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, sprData, 0, sprN * 8);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, sprN); r.drawCalls++;
  };

  // arena edge: the giant film bubble. g: {cx,cy,R,seed,m:[4],bump:[ang,amp,sigma],rip:[null x4],rup:[origin,hole,thin]}
  const _rip = new Float32Array(16);
  r.drawGiant = function (time, g) {
    const pr = P.giant; gl.useProgram(pr.p); gl.bindVertexArray(vaoQuad); setViewUniform(pr);
    gl.uniform2f(pr.u.uRes, r.BW, r.BH); gl.uniform1f(pr.u.uTime, time); gl.uniform1i(pr.u.uBg, 0); gl.uniform1i(pr.u.uBlur, 1);
    gl.uniform4f(pr.u.uG, g.cx, g.cy, g.R, g.seed);
    gl.uniform4f(pr.u.uM, g.m[0], g.m[1], g.m[2], g.m[3]);
    gl.uniform4f(pr.u.uBump, Math.cos(g.bump[0]), Math.sin(g.bump[0]), g.bump[1], Math.max(g.bump[2], 1));
    for (let i = 0; i < 4; i++) { const q = g.rip[i]; _rip[i * 4] = q ? q[0] : 0; _rip[i * 4 + 1] = q ? q[1] : -1; _rip[i * 4 + 2] = q ? q[2] : 0; _rip[i * 4 + 3] = 0; }
    gl.uniform4fv(pr.u.uRip, _rip);
    gl.uniform4f(pr.u.uRup, g.rup[0], g.rup[1], g.rup[2], 0);
    const v = r.view; gl.uniform4f(pr.u.uRect, v[0] - v[2], v[1] - v[3], v[0] + v[2], v[1] + v[3]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); r.drawCalls++;
  };

  // ---- Sprites way of drawing ----
  r.bakeAtlas = function () {
    if (texAtlas) return;
    texAtlas = mkTex(512, 256); fboAtlas = mkFBO(texAtlas, 'the sprite atlas');
    gl.bindFramebuffer(gl.FRAMEBUFFER, fboAtlas); gl.viewport(0, 0, 512, 256);
    gl.disable(gl.BLEND); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    const pr = P.bake; gl.useProgram(pr.p); gl.uniform2f(pr.u.uRes, 256, 256); gl.uniform1f(pr.u.uTime, 0);
    for (let layer = 0; layer < 2; layer++) {
      gl.viewport(layer * 256, 0, 256, 256);
      gl.uniform2f(pr.u.uTile, layer * 256, 0); gl.uniform1f(pr.u.uLayer, layer); drawQuad();
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, r.BW, r.BH);
    gl.bindTexture(gl.TEXTURE_2D, texAtlas); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  };
  // the arena edge for the Sprites way: drawn once into a texture, then one copy per frame
  r.setArena = function (g) { arenaG = g; arenaDirty = true; };
  r.arenaBlit = function () {
    if (arenaDirty && arenaG) {
      if (screenDirty) buildScreen();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fboArena); gl.viewport(0, 0, r.BW, r.BH);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); bindScene();
      r.drawGiant(100, arenaG);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, r.BW, r.BH); arenaDirty = false;
    }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texArena);
    gl.useProgram(P.blit.p); gl.uniform1i(P.blit.u.uSrc, 0); gl.uniform2f(P.blit.u.uRes, r.BW, r.BH); gl.uniform1f(P.blit.u.uOpaque, 0);
    drawQuad(); r.drawCalls++;
    gl.bindTexture(gl.TEXTURE_2D, texScreen);
  };
  let stN = 0;
  r.stBegin = function () { stN = 0; };
  // x,y,R,seed | alpha, light angle, tint (0 player, 1 enemy, -1 neutral)
  r.stPush = function (x, y, R, seed, alpha, ang, tint) { if (stN >= NST) return; const o = stN * 8; stData[o] = x; stData[o + 1] = y; stData[o + 2] = R; stData[o + 3] = seed; stData[o + 4] = alpha; stData[o + 5] = ang; stData[o + 6] = tint; stN++; };
  r.stFlush = function () {
    if (!stN) return;
    const pr = P.st; gl.useProgram(pr.p); gl.bindVertexArray(vaoSt); setViewUniform(pr);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, texAtlas); gl.uniform1i(pr.u.uAtlas, 2);
    gl.bindBuffer(gl.ARRAY_BUFFER, stBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, stData, 0, stN * 8);
    for (let pass = 0; pass < 2; pass++) { gl.uniform1f(pr.u.uPass, pass); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, stN); r.drawCalls++; }
  };
  r.bubbleCountDrawn = () => stN;
  // the journey draws into the same canvas with the same context: afterwards every cached size is rebuilt
  r.invalidate = function () { screenDirty = true; arenaDirty = true; };
  return r;
}

return { W, H, MAXB, TAU, mulberry32, clamp, wrapA, turnToward, SPECS, LAYOUT, mkRS, zeroRS, kick, wN, stepRS, gunTilt, makeParticles, createRenderer };
})();
