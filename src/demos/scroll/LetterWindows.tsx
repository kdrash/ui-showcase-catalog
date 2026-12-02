import { useEffect, useRef } from 'react'
import type { MouseEvent as ReactMouseEvent } from 'react'
import { useGoogleFonts } from '../_shared/fonts'

/**
 * Letter Windows: a flat paper wall with giant letters cut clean through it.
 * Behind the wall a WebGL2 raymarched world (dunes, studio forms, sea, rings, sky) changes per section,
 * and the inner wall of each cut (the paper thickness) shifts with scroll and pointer.
 *
 * Cut-outs are drawn with Canvas 2D (paper fill, then `destination-out` text) instead of SVG masks:
 * huge SVG masks were silently dropped by Firefox's GPU renderer. The paper outside each word box is a
 * large box-shadow on a 1px-inset pseudo-element, clipped by the panel, so there is no seam.
 */

const ROOT = 'lw-root'
const PAPER = '#ebe6dc'
const FACE = '#d3cab9'
const CUT_FONT = '900 expanded 100px Archivo, system-ui, sans-serif'

const CSS = `
.${ROOT}{--paper:${PAPER};--ink:#171613;--mute:#6f695f;--rule:rgba(23,22,19,.17);
  --g:clamp(16px,3.4cqw,48px);--serif:"Instrument Serif",Georgia,"Times New Roman",serif;--sans:"Archivo",system-ui,sans-serif;
  --ease:cubic-bezier(.2,.7,.1,1);
  position:relative;overflow:hidden;width:100%;height:100%;container:lw/size;background:#141826;
  color:var(--ink);font:400 15.5px/1.62 var(--sans);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
.${ROOT} *{box-sizing:border-box;margin:0;padding:0}
.${ROOT} a{color:inherit}
.${ROOT} ::selection{background:var(--ink);color:var(--paper)}
.${ROOT} :focus-visible{outline:2px solid var(--ink);outline-offset:3px}
.${ROOT}:focus-visible{outline:none}

.${ROOT} .lw-world{position:absolute;inset:0;z-index:0;
  background:radial-gradient(60% 50% at 30% 30%,rgba(246,170,110,.9),rgba(246,170,110,0) 70%),
    radial-gradient(50% 60% at 80% 80%,rgba(80,96,150,.9),rgba(80,96,150,0) 70%),linear-gradient(160deg,#3a2e3c,#141826 70%)}
.${ROOT} .lw-world canvas{display:block;width:100%;height:100%;opacity:0;transition:opacity 1.2s var(--ease)}
.${ROOT} .lw-world.on canvas{opacity:1}
.${ROOT} .lw-scroll{position:absolute;inset:0;z-index:1;overflow-y:auto;overflow-x:hidden;scroll-behavior:smooth;outline:none}
/* the scrollbar gutter is not covered by any panel: give it the paper colour so the world does not leak there */
.${ROOT} .lw-scroll.thin-scroll{scrollbar-color:#b9b2a5 var(--paper)}

.${ROOT} .lw-panel{position:relative;overflow:clip;isolation:isolate;padding-inline:var(--g)}
/* the cut: its pseudo-element paints the paper over the whole panel (clipped by the panel); the canvas paints the word box */
.${ROOT} .lw-cut{display:block;width:100%;position:relative;z-index:-1;pointer-events:none}
.${ROOT} .lw-cut::before{content:"";position:absolute;inset:1px;box-shadow:0 0 0 6000px var(--paper)}
.${ROOT} .lw-cut canvas{display:block;position:relative;width:100%;height:100%}

.${ROOT} .lw-label{font:600 11px/1.4 var(--sans);letter-spacing:.2em;text-transform:uppercase;color:var(--mute)}
.${ROOT} .lw-label b{font-weight:600;color:var(--ink)}
.${ROOT} .lw-rowline{display:flex;justify-content:space-between;align-items:baseline;gap:24px;padding-block:22px 18px;border-top:1px solid var(--rule)}

.${ROOT} .lw-top{display:flex;justify-content:space-between;align-items:center;padding-block:26px}
.${ROOT} .lw-logo{font:900 19px/1 var(--sans);font-stretch:125%;letter-spacing:-.02em;text-decoration:none}
.${ROOT} .lw-top nav{display:flex;gap:28px}
.${ROOT} .lw-top nav a{font:600 11px var(--sans);letter-spacing:.2em;text-decoration:none;color:var(--mute);transition:color .3s}
.${ROOT} .lw-top nav a:hover{color:var(--ink)}

.${ROOT} .lw-hero{min-height:100cqh;display:flex;flex-direction:column}
.${ROOT} .lw-hero > .lw-panel:first-child{flex:1;display:flex;flex-direction:column;justify-content:space-between}
.${ROOT} .lw-hero-row{display:grid;grid-template-columns:var(--first,37%) 1fr;gap:0 clamp(24px,3cqw,48px);align-items:end;padding-bottom:clamp(8px,1.3cqw,18px)}
.${ROOT} .lw-hero-row .lw-cut{align-self:end}
.${ROOT} .lw-hero-copy{padding-bottom:.2em}
.${ROOT} .lw-hero-copy h1{font:400 13px/1.3 var(--sans);letter-spacing:.2em;text-transform:uppercase;margin-bottom:6px}
.${ROOT} .lw-role{font:600 11px/1.5 var(--sans);letter-spacing:.2em;color:var(--mute)}
.${ROOT} .lw-lead{font:400 clamp(22px,2.3cqw,31px)/1.18 var(--serif);margin-top:18px;max-width:22em;letter-spacing:-.005em}
.${ROOT} .lw-hero-foot{display:flex;justify-content:space-between;align-items:center;gap:20px;padding-block:clamp(20px,2.4cqw,34px) clamp(28px,4cqw,52px)}
.${ROOT} .lw-cta{display:flex;gap:10px;flex-wrap:wrap}
.${ROOT} .lw-btn{display:inline-flex;align-items:center;gap:10px;min-height:46px;padding:0 22px;border:1px solid var(--ink);border-radius:999px;font:600 12px var(--sans);letter-spacing:.16em;text-transform:uppercase;text-decoration:none;transition:background .35s var(--ease),color .35s var(--ease)}
.${ROOT} .lw-btn.lw-dark{background:var(--ink);color:var(--paper)}
.${ROOT} .lw-btn.lw-dark:hover{background:transparent;color:var(--ink)}
.${ROOT} .lw-btn:not(.lw-dark):hover{background:var(--ink);color:var(--paper)}

.${ROOT} .lw-svc-head{padding-top:clamp(70px,10cqw,150px)}
.${ROOT} .lw-svc{display:grid;grid-template-columns:minmax(0,7fr) minmax(0,5fr);gap:0 clamp(28px,4cqw,64px);align-items:end;padding-block:clamp(26px,3.4cqw,48px)}
.${ROOT} .lw-svc.lw-flip{grid-template-columns:minmax(0,5fr) minmax(0,7fr)}
.${ROOT} .lw-svc.lw-flip .lw-cut{order:2}
.${ROOT} .lw-svc .lw-txt{padding-bottom:.3em;max-width:30em}
.${ROOT} .lw-svc .lw-k{display:block;margin-bottom:14px}
.${ROOT} .lw-svc h3{font:400 clamp(32px,3.6cqw,50px)/1.02 var(--serif);letter-spacing:-.01em}
.${ROOT} .lw-svc p{color:var(--mute);margin-top:16px;max-width:34em}
.${ROOT} .lw-svc.lw-last{padding-bottom:clamp(60px,9cqw,140px)}

.${ROOT} .lw-how-head{padding-top:clamp(40px,6cqw,90px)}
.${ROOT} .lw-how-cut{padding-block:clamp(10px,1.6cqw,22px) clamp(28px,3.6cqw,52px)}
.${ROOT} .lw-how{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:0 clamp(20px,2.6cqw,40px);padding-bottom:clamp(80px,11cqw,170px)}
.${ROOT} .lw-how > div{border-top:1px solid var(--ink);padding-top:18px}
.${ROOT} .lw-how .lw-n{font:600 11px var(--sans);letter-spacing:.2em;color:var(--mute);display:block;margin-bottom:28px}
.${ROOT} .lw-how h3{font:400 clamp(23px,2cqw,28px)/1.1 var(--serif);margin-bottom:10px}
.${ROOT} .lw-how p{color:var(--mute);font-size:14.5px}

.${ROOT} .lw-about-cut{padding-block:clamp(10px,1.6cqw,22px) clamp(30px,4cqw,60px)}
.${ROOT} .lw-about{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:28px clamp(28px,5cqw,80px);padding-bottom:clamp(80px,11cqw,170px)}
.${ROOT} .lw-about > p{font:400 clamp(24px,2.4cqw,33px)/1.18 var(--serif);letter-spacing:-.005em}
.${ROOT} .lw-about ul{list-style:none;border-top:1px solid var(--ink);counter-reset:lwli}
.${ROOT} .lw-about li{display:grid;grid-template-columns:38px 1fr;padding:13px 0 14px;border-bottom:1px solid var(--rule)}
.${ROOT} .lw-about li::before{content:counter(lwli,decimal-leading-zero);counter-increment:lwli;font:600 11px/2.2 var(--sans);letter-spacing:.12em;color:var(--mute)}

.${ROOT} .lw-contact-head{padding-top:clamp(40px,6cqw,90px)}
.${ROOT} .lw-big{font:400 clamp(34px,5cqw,74px)/1.02 var(--serif);letter-spacing:-.015em;max-width:15em;padding-block:clamp(20px,3cqw,40px) clamp(24px,3cqw,44px)}
.${ROOT} .lw-big em{font-style:italic}
.${ROOT} .lw-links{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0 clamp(20px,2.6cqw,40px);padding-top:clamp(28px,3.6cqw,52px)}
.${ROOT} .lw-links > div{border-top:1px solid var(--ink);padding-top:16px}
.${ROOT} .lw-links span{display:block;margin-bottom:8px}
.${ROOT} .lw-links a{font:500 clamp(15px,1.4cqw,18px) var(--sans);text-decoration:none;background:linear-gradient(var(--ink),var(--ink)) 0 100%/0 1px no-repeat;transition:background-size .5s var(--ease);overflow-wrap:anywhere}
.${ROOT} .lw-links a:hover{background-size:100% 1px}
.${ROOT} .lw-footer{display:flex;justify-content:space-between;gap:20px;padding-block:clamp(60px,9cqw,120px) 30px}

@container lw (max-width:760px){
  .${ROOT} .lw-top nav{gap:18px}
  .${ROOT} .lw-hero-row{grid-template-columns:1fr;padding-bottom:6px}
  .${ROOT} .lw-hero{min-height:0}
  .${ROOT} .lw-hero > .lw-panel:first-child{justify-content:flex-start}
  .${ROOT} .lw-hero-copy{order:-1;padding:clamp(40px,9cqh,90px) 0 clamp(56px,12cqh,120px)}
  .${ROOT} .lw-hero-foot{flex-direction:column;align-items:flex-start}
  .${ROOT} .lw-svc,.${ROOT} .lw-svc.lw-flip{grid-template-columns:1fr}
  .${ROOT} .lw-svc .lw-cut{width:62%}
  .${ROOT} .lw-svc.lw-flip .lw-cut{order:0;margin-left:auto}
  .${ROOT} .lw-svc .lw-txt{padding-top:20px}
  .${ROOT} .lw-how{grid-template-columns:1fr 1fr;gap:34px 18px}
  .${ROOT} .lw-how .lw-n{margin-bottom:14px}
  .${ROOT} .lw-about{grid-template-columns:1fr}
  .${ROOT} .lw-links{grid-template-columns:1fr;gap:18px}
}
@container lw (max-width:420px){
  .${ROOT} .lw-top nav{display:none}
  .${ROOT} .lw-how{grid-template-columns:1fr}
}
@media (prefers-reduced-motion:reduce){
  .${ROOT} .lw-scroll{scroll-behavior:auto}
  .${ROOT} .lw-world canvas{transition:none}
}
`

const FRAG = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uScene;
uniform vec2 uLocal;
uniform vec2 uPtr;
out vec4 fragColor;

int SC; float T; float DR;

vec3 L(vec3 c){return pow(c,vec3(2.2));}
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float sdBox(vec3 p,vec3 b){vec3 q=abs(p)-b;return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.);}
float sdTorus(vec3 p,vec2 t){vec2 q=vec2(length(p.xz)-t.x,p.y);return length(q)-t.y;}
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  float a=h21(i),b=h21(i+vec2(1,0)),c=h21(i+vec2(0,1)),d=h21(i+vec2(1,1));
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*vnoise(p);p=rot(.6)*p*2.03+vec2(1.7,9.2);a*=.5;}return s;}
mat3 cam(vec3 ro,vec3 ta){vec3 f=normalize(ta-ro),r=normalize(cross(vec3(0,1,0),f)),u=cross(f,r);return mat3(r,u,f);}

float map(vec3 p){
  if(SC==1){
    float d=1e9;
    vec3 a=p-vec3(-2.15,.05+.14*sin(T*.55),6.2);
    d=min(d,length(a)-1.1);
    vec3 b=p-vec3(.35,.5+.12*sin(T*.45+2.),8.);
    b.yz*=rot(1.1+T*.19); b.xy*=rot(.5+T*.11);
    d=min(d,sdTorus(b,vec2(1.1,.36)));
    vec3 c=p-vec3(2.75,-.1+.12*sin(T*.62+4.),6.6);
    c.xz*=rot(T*.16+.4); c.xy*=rot(.55);
    d=min(d,sdBox(c,vec3(.66))-.17);
    return d;
  } else {
    float d=1e9;
    for(int i=0;i<5;i++){
      float fi=float(i);
      vec3 q=p;
      q.yz*=rot(T*(.07+.025*fi)+fi*1.3+1.);
      q.xz*=rot(T*(.05+.02*fi)+fi*2.1);
      d=min(d,sdTorus(q,vec2(1.25+fi*.78,.13+.025*fi)));
    }
    return d;
  }
}
vec3 nrm(vec3 p){vec2 e=vec2(.0015,0);return normalize(vec3(map(p+e.xyy)-map(p-e.xyy),map(p+e.yxy)-map(p-e.yxy),map(p+e.yyx)-map(p-e.yyx)));}
float march(vec3 ro,vec3 rd,float tmax){float t=0.;for(int i=0;i<STEPS;i++){float h=map(ro+rd*t);if(h<.0012*t+.0004||t>tmax)break;t+=h*.8;}return t;}
float sshadow(vec3 ro,vec3 rd,float k){float r=1.,t=.04;for(int i=0;i<SSTEPS;i++){float h=map(ro+rd*t);r=min(r,k*h/t);t+=clamp(h,.05,.6);if(r<.004||t>16.)break;}return clamp(r,0.,1.);}
float ao(vec3 p,vec3 n){float o=0.,s=1.;for(int i=1;i<=4;i++){float h=.08*float(i);o+=(h-map(p+n*h))*s;s*=.72;}return clamp(1.-1.8*o,0.,1.);}

float dune(vec2 x){
  float ph=x.x*.21+1.9*sin(x.y*.085+x.x*.04)+.7*sin(x.y*.21);
  float h=1.25*pow(1.-abs(sin(ph)),1.5);
  float ph2=x.x*.5+x.y*.27+1.2*sin(x.y*.31-x.x*.12);
  h+=.32*pow(1.-abs(sin(ph2)),2.);
  return h;
}
vec3 scene0(vec2 uv){
  vec3 ro=vec3(T*.12+uPtr.x*.6,2.45+uPtr.y*.3,T*.55+DR*4.);
  vec3 rd=cam(ro,ro+vec3(.28-uPtr.x*.12,.035+uPtr.y*.04,1.))*normalize(vec3(uv,1.5));
  vec3 sun=normalize(vec3(-.9,.09,.42));
  float sd=max(dot(rd,sun),0.);
  vec3 hz=L(vec3(.98,.55,.32)), zen=L(vec3(.16,.1,.22));
  vec3 sky=mix(hz,L(vec3(.62,.3,.36)),smoothstep(0.,.07,rd.y));
  sky=mix(sky,zen,smoothstep(.05,.3,rd.y));
  sky+=L(vec3(1.,.78,.5))*(pow(sd,7.)*.5+pow(sd,600.)*6.);
  vec3 col=sky;
  if(rd.y<.02){
    float t=.5,hit=0.;
    for(int i=0;i<STEPS;i++){
      vec3 p=ro+rd*t; float d=p.y-dune(p.xz);
      if(d<.002*t){hit=1.;break;}
      t+=max(d*.55,.01*t); if(t>140.)break;
    }
    if(hit>.5){
      vec3 p=ro+rd*t; vec2 e=vec2(.03+t*.002,0);
      vec3 n=normalize(vec3(dune(p.xz-e.xy)-dune(p.xz+e.xy),2.*e.x,dune(p.xz-e.yx)-dune(p.xz+e.yx)));
      float rip=sin(p.x*5.+p.z*2.+sin(p.z*1.3)*2.)*exp(-t*.25);
      n=normalize(n+vec3(.06*rip,0,.03*rip));
      float sh=1.,st=.12;
      for(int i=0;i<SSTEPS;i++){vec3 q=p+sun*st;float dd=q.y-dune(q.xz);sh=min(sh,10.*dd/st);st+=max(.08,dd*.5);if(sh<.01||st>30.)break;}
      sh=clamp(sh,0.,1.);
      float dif=max(dot(n,sun),0.)*sh;
      vec3 sand=L(vec3(.84,.56,.38));
      vec3 c=sand*(L(vec3(1.,.74,.48))*dif*3.6+L(vec3(.3,.2,.4))*(.35+.65*n.y)*.42);
      col=mix(c,mix(hz,L(vec3(1.,.78,.55)),pow(sd,3.)),1.-exp(-t*.022));
    }
  }
  return col;
}

vec3 scene1(vec2 uv){
  SC=1;
  float d=clamp(DR,-1.,3.);
  vec3 ro=vec3(uPtr.x*.9,.75+uPtr.y*.4,-3.6+d*.5);
  vec3 ta=vec3(.25-uPtr.x*.2,.55,6.8);
  vec3 rd=cam(ro,ta)*normalize(vec3(uv,1.5));
  vec3 key=normalize(vec3(-.65,.72,-.25));
  vec3 bg=mix(L(vec3(.2,.25,.36)),L(vec3(.07,.09,.15)),clamp(rd.y*1.8+.35,0.,1.));
  float t=march(ro,rd,30.);
  bool hitO=t<30.;
  float tf=rd.y<0.?(-1.35-ro.y)/rd.y:1e9;
  vec3 col=bg;
  if(hitO||tf<1e8){
    bool fl=!hitO||tf<t;
    float tt=fl?tf:t;
    vec3 p=ro+rd*tt,n=fl?vec3(0,1,0):nrm(p);
    float sh=sshadow(p+n*.02,key,10.);
    float a=fl?clamp(.35+.65*map(p)/1.1,0.,1.):ao(p,n);
    float dif=max(dot(n,key),0.)*sh;
    vec3 alb=fl?L(vec3(.24,.28,.37)):L(vec3(.93,.88,.81));
    float fre=pow(1.-max(dot(n,-rd),0.),4.);
    vec3 c=alb*(L(vec3(1.,.83,.64))*dif*3.+L(vec3(.24,.32,.48))*(.55+.45*n.y)*a*.9);
    c+=L(vec3(.55,.66,.85))*fre*.35*a*(fl?.2:1.);
    c+=L(vec3(1.,.9,.75))*pow(max(dot(reflect(rd,n),key),0.),42.)*sh*(fl?.15:.9);
    col=mix(c,bg,1.-exp(-max(tt-9.,0.)*.09));
  }
  return col;
}

float wave(vec2 x){
  float h=.2*sin(dot(x,vec2(.6,.8))*.9+T*.9);
  h+=.12*sin(dot(x,vec2(-.75,.45))*1.6+T*1.25);
  h+=.06*sin(dot(x,vec2(.25,-.95))*3.3+T*2.);
  h+=.05*vnoise(x*1.8+vec2(T*.35,T*.2));
  h+=.025*vnoise(x*4.5-vec2(0.,T*.6));
  return h;
}
vec3 sky2(vec3 rd,vec3 sun){
  float y=max(rd.y,0.);
  vec3 c=mix(L(vec3(.98,.5,.3)),L(vec3(.55,.3,.44)),smoothstep(0.,.14,y));
  c=mix(c,L(vec3(.14,.15,.3)),smoothstep(.12,.62,y));
  float s=max(dot(rd,sun),0.);
  c+=L(vec3(1.,.7,.42))*(pow(s,900.)*3.+pow(s,24.)*.3);
  return c;
}
vec3 scene2(vec2 uv){
  vec3 ro=vec3(uPtr.x*.5,1.25+uPtr.y*.35,T*.55+DR*3.);
  vec3 rd=cam(ro,ro+vec3(-uPtr.x*.1,-.1,1.))*normalize(vec3(uv,1.55));
  vec3 sun=normalize(vec3(.2,.065,1.));
  vec3 col=sky2(rd,sun);
  if(rd.y<-.001){
    float t=-ro.y/rd.y;
    vec2 x=(ro+rd*t).xz;
    float e=.03+t*.002;
    float fade=exp(-t*.018);
    vec3 n=normalize(vec3(-(wave(x+vec2(e,0))-wave(x-vec2(e,0)))/(2.*e)*fade,1.,-(wave(x+vec2(0,e))-wave(x-vec2(0,e)))/(2.*e)*fade));
    vec3 r=reflect(rd,n); r.y=abs(r.y);
    float fr=.02+.98*pow(1.-max(dot(n,-rd),0.),5.);
    vec3 water=L(vec3(.05,.1,.15))*(.55+.45*n.y)+L(vec3(.1,.18,.2))*max(n.z,0.)*.2;
    col=mix(water,sky2(r,sun),fr);
    col=mix(col,sky2(normalize(vec3(rd.x,.002,rd.z)),sun),1.-exp(-t*.011));
  }
  return col;
}

vec3 scene3(vec2 uv){
  SC=3;
  float d=clamp(DR,-1.,3.);
  vec3 ro=vec3(uPtr.x*1.4,uPtr.y*.9+.3,-9.2+d*.9);
  vec3 rd=cam(ro,vec3(0.))*normalize(vec3(uv,1.6));
  vec3 bg=mix(L(vec3(.09,.09,.17)),L(vec3(.03,.03,.07)),clamp(length(uv)*1.1,0.,1.));
  bg+=L(vec3(.6,.32,.22))*pow(max(1.-length(uv-vec2(.1,-.05))*1.1,0.),3.)*.35;
  float t=march(ro,rd,30.);
  vec3 col=bg;
  if(t<30.){
    vec3 p=ro+rd*t,n=nrm(p);
    vec3 key=normalize(vec3(.5,.8,-.4));
    vec3 r=reflect(rd,n);
    vec3 env=mix(L(vec3(.08,.08,.16)),L(vec3(1.,.72,.46)),smoothstep(-.3,.75,r.y));
    env+=L(vec3(.5,.6,.95))*smoothstep(.4,.9,-r.x)*.4;
    float fre=.35+.65*pow(1.-max(dot(n,-rd),0.),3.);
    vec3 alb=L(vec3(1.,.8,.52));
    vec3 c=alb*(env*fre*1.3+max(dot(n,key),0.)*.35*L(vec3(1.,.85,.7)));
    c+=L(vec3(1.,.92,.8))*pow(max(dot(r,key),0.),60.)*1.6;
    col=mix(c,bg,1.-exp(-max(t-5.,0.)*.06));
  }
  return col;
}

vec3 scene4(vec2 uv){
  vec3 ro=vec3(uPtr.x*.6,0.,T*.9+DR*5.);
  vec3 rd=cam(ro,ro+vec3(-uPtr.x*.15,.62+uPtr.y*.15,1.))*normalize(vec3(uv,1.35));
  vec3 sun=normalize(vec3(-.95,.45,.35));
  float y=max(rd.y,0.);
  vec3 col=mix(L(vec3(.42,.6,.84)),L(vec3(.04,.14,.46)),smoothstep(0.,.55,y));
  float s=max(dot(rd,sun),0.);
  col+=L(vec3(1.,.85,.65))*pow(s,10.)*.3;
  for(int k=1;k>=0;k--){
    float h=7.+7.*float(k);
    if(rd.y>.02){
      float t=(h-ro.y)/rd.y;
      vec2 q=(ro+rd*t).xz*(.06-.02*float(k))+vec2(T*.012,float(k)*3.1);
      float f=fbm(q);
      float den=smoothstep(.47,.66,f);
      float f2=fbm(q+sun.xz*.09);
      float lit=clamp(.55+(f-f2)*3.5,0.,1.);
      vec3 cc=mix(L(vec3(.5,.62,.86)),L(vec3(1.,.97,.93)),lit);
      cc+=L(vec3(1.,.8,.6))*pow(s,6.)*.4*(1.-den);
      float fade=exp(-t*.0055);
      col=mix(col,cc,den*fade*.95);
    }
  }
  return col;
}

vec3 render(int id,vec2 uv){
  if(id==0) return scene0(uv)*.78;
  if(id==1) return scene1(uv)*1.15;
  if(id==2) return scene2(uv)*.88;
  if(id==3) return scene3(uv)*1.2;
  return scene4(uv)*.92;
}
vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}

void main(){
  vec2 uv=(gl_FragCoord.xy-.5*uRes)/min(uRes.y,uRes.x*1.35);
  T=uTime;
  float s=clamp(uScene,0.,4.);
  int i0=int(floor(s)); float f=s-float(i0);
  DR=uLocal.x;
  vec3 col=render(i0,uv);
  if(f>.002){ DR=uLocal.y; col=mix(col,render(min(i0+1,4),uv),smoothstep(0.,1.,f)); }
  col=aces(col*1.1);
  col=pow(col,vec3(1./2.2));
  col*=1.-.18*dot(uv,uv);
  col+=(h21(gl_FragCoord.xy+fract(T)*91.)-.5)/180.;
  fragColor=vec4(col,1.);
}`

type CutState = {
  wrap: HTMLElement
  el: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  off: HTMLCanvasElement
  octx: CanvasRenderingContext2D
  word: string
  /** ink box of the word at 100px: left, ascent, width, height */
  l: number
  a: number
  w: number
  h: number
  top: number
  hpx: number
  cx: number
  sx: number
  sy: number
  vis: boolean
}

/** A word cut through the paper. The aspect ratio is corrected once the font is measured. */
function Cut({ word, ratio }: { word: string; ratio: number }) {
  return (
    <div className="lw-cut" data-w={word} style={{ aspectRatio: String(ratio) }} aria-hidden="true">
      <canvas />
    </div>
  )
}

const prevent = (e: ReactMouseEvent) => e.preventDefault()

export function LetterWindows() {
  useGoogleFonts('family=Archivo:wdth,wght@62..125,100..900&family=Instrument+Serif:ital@0;1')
  const rootRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const worldRef = useRef<HTMLDivElement>(null)

  const go = (sel: string) => (e: ReactMouseEvent) => {
    e.preventDefault()
    const sc = scrollRef.current
    if (!sc) return
    const el = sel ? sc.querySelector<HTMLElement>(sel) : null
    const top = el ? el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop : 0
    sc.scrollTo({ top })
  }

  useEffect(() => {
    const root = rootRef.current
    const scroller = scrollRef.current
    const world = worldRef.current
    if (!root || !scroller || !world) return
    let alive = true
    const RM = window.matchMedia('(prefers-reduced-motion: reduce)')
    const coarse = window.matchMedia('(pointer: coarse)').matches
    let small = coarse || scroller.clientWidth <= 760
    const dpr = () => Math.min(window.devicePixelRatio || 1, 2)

    /* ---------- 1. the cut-outs (Canvas 2D) ---------- */
    const setFont = (c: CanvasRenderingContext2D) => {
      c.font = CUT_FONT
      try {
        ;(c as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '-2px'
      } catch {
        /* older engines: no letter-spacing, slightly wider word */
      }
    }
    const cuts: CutState[] = []
    root.querySelectorAll<HTMLElement>('.lw-cut').forEach((wrap) => {
      const el = wrap.querySelector('canvas')
      const ctx = el?.getContext('2d')
      const off = document.createElement('canvas')
      const octx = off.getContext('2d')
      if (!el || !ctx || !octx) return
      cuts.push({ wrap, el, ctx, off, octx, word: wrap.dataset.w ?? '', l: 0, a: 0, w: 0, h: 0, top: 0, hpx: 0, cx: 0, sx: 0, sy: 0, vis: false })
    })

    function measureWords() {
      const c = document.createElement('canvas').getContext('2d')
      if (!c) return
      setFont(c)
      const widths: Record<string, number> = {}
      for (const g of cuts) {
        const m = c.measureText(g.word)
        const l = m.actualBoundingBoxLeft, r = m.actualBoundingBoxRight
        const a = m.actualBoundingBoxAscent, d = m.actualBoundingBoxDescent
        if (!(r > 10 && a > 10)) continue
        g.l = l; g.a = a; g.w = l + r; g.h = a + d
        g.wrap.style.aspectRatio = `${g.w.toFixed(2)} / ${g.h.toFixed(2)}`
        widths[g.word] = g.w
      }
      const row = root?.querySelector<HTMLElement>('.lw-hero-row')
      if (row && widths.NOA && widths.HARTWELL) row.style.setProperty('--first', ((100 * widths.NOA) / widths.HARTWELL).toFixed(3) + '%')
    }

    function drawCut(g: CutState) {
      const { el, ctx, off, octx } = g
      const W = el.width, H = el.height
      if (W < 2 || H < 2 || !g.w) return
      const k = W / g.w
      const ky = H / g.h
      const d = dpr()
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.globalCompositeOperation = 'source-over'
      ctx.clearRect(0, 0, W, H)
      ctx.fillStyle = PAPER
      ctx.fillRect(0, 0, W, H)
      // the hole
      setFont(ctx)
      ctx.globalCompositeOperation = 'destination-out'
      ctx.setTransform(k, 0, 0, ky, g.l * k, g.a * ky)
      ctx.fillStyle = '#000'
      ctx.fillText(g.word, 0, 0)
      // the inner wall: the word minus the word shifted towards the eye
      if (off.width !== W || off.height !== H) { off.width = W; off.height = H }
      octx.setTransform(1, 0, 0, 1, 0, 0)
      octx.globalCompositeOperation = 'source-over'
      octx.clearRect(0, 0, W, H)
      setFont(octx)
      octx.fillStyle = FACE
      octx.setTransform(k, 0, 0, ky, g.l * k, g.a * ky)
      octx.fillText(g.word, 0, 0)
      octx.globalCompositeOperation = 'destination-out'
      octx.setTransform(k, 0, 0, ky, g.l * k + g.sx * d, g.a * ky + g.sy * d)
      octx.fillText(g.word, 0, 0)
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.globalCompositeOperation = 'source-over'
      ctx.drawImage(off, 0, 0)
    }
    function sizeCut(g: CutState) {
      const d = dpr()
      const W = Math.max(2, Math.round(g.el.clientWidth * d)), H = Math.max(2, Math.round(g.el.clientHeight * d))
      if (g.el.width !== W || g.el.height !== H) { g.el.width = W; g.el.height = H }
      drawCut(g)
    }

    /* ---------- 2. geometry cache (no per-frame layout reads) ---------- */
    const panels = Array.from(root.querySelectorAll<HTMLElement>('[data-scene]'))
    let vw = scroller.clientWidth, vh = scroller.clientHeight
    const bounds = [0, 0, 0, 0, 0]
    function measure() {
      vw = scroller!.clientWidth; vh = scroller!.clientHeight
      small = coarse || vw <= 760
      const sr = scroller!.getBoundingClientRect()
      const y0 = scroller!.scrollTop
      for (let s = 1; s <= 4; s++) {
        // the world switches when the first cut-out of a section rises to ~75% of the view
        const p = panels.find((el) => Number(el.dataset.scene) === s)
        const c = p?.querySelector('.lw-cut')
        bounds[s] = c ? c.getBoundingClientRect().top - sr.top + y0 - vh * 0.25 : 1e9
      }
      bounds[1] = Math.max(bounds[1], vh * 0.75 + 1) // always opens on the first world
      for (const g of cuts) {
        const r = g.wrap.getBoundingClientRect()
        g.top = r.top - sr.top + y0; g.hpx = r.height; g.cx = r.left - sr.left + r.width / 2
      }
      update(true)
    }

    /* ---------- 3. scroll + pointer state ---------- */
    let scene = 0, localA = 0, localB = 0
    const ptr = { x: 0, y: 0, tx: 0, ty: 0 }
    function computeScene() {
      const yc = scroller!.scrollTop + vh * 0.5, w = vh * 0.25
      let s = 0
      for (let i = 1; i <= 4; i++) {
        const t = Math.min(1, Math.max(0, (yc - (bounds[i] - w)) / (2 * w)))
        s += t * t * (3 - 2 * t)
      }
      scene = s
      const i0 = Math.min(4, Math.floor(s))
      localA = (yc - bounds[i0]) / vh
      localB = i0 < 4 ? (yc - bounds[i0 + 1]) / vh : 0
    }
    function updateFaces(force: boolean) {
      const DEPTH = small ? 9 : 17 // wall thickness in px at the edge of the view
      const sy = scroller!.scrollTop, eyeY = vh * (0.5 + ptr.y * 0.22), eyeX = vw * (0.5 + ptr.x * 0.22)
      for (const g of cuts) {
        const top = g.top - sy
        g.vis = top < vh && top + g.hpx > 0
        if (!g.vis && !force) continue
        const cy = top + g.hpx / 2
        const dy = Math.max(-1, Math.min(1, (eyeY - cy) / vh)) * DEPTH
        const dx = Math.max(-1, Math.min(1, (eyeX - g.cx) / vw)) * DEPTH * 0.9
        if (!force && Math.abs(dx - g.sx) < 0.08 && Math.abs(dy - g.sy) < 0.08) continue
        g.sx = dx; g.sy = dy
        drawCut(g)
      }
    }
    function update(force: boolean) { computeScene(); updateFaces(force); requestDraw() }
    const onScroll = () => update(false)
    scroller.addEventListener('scroll', onScroll, { passive: true })
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || small || RM.matches) return
      const r = root!.getBoundingClientRect()
      ptr.tx = ((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1
      ptr.ty = -(((e.clientY - r.top) / Math.max(1, r.height)) * 2 - 1)
      requestDraw()
    }
    root.addEventListener('pointermove', onPointer, { passive: true })

    /* ---------- 4. the world (raw WebGL2 raymarcher, no three.js) ---------- */
    const canvas = document.createElement('canvas')
    world.appendChild(canvas)
    let scale = small ? 0.5 : 0.72
    let gl: WebGL2RenderingContext | null = null
    let prog: WebGLProgram | null = null
    let buf: WebGLBuffer | null = null
    const shaders: WebGLShader[] = []
    const U: Record<string, WebGLUniformLocation | null> = {}
    try {
      gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false })
    } catch {
      gl = null
    }
    const compile = (g: WebGL2RenderingContext, type: number, src: string) => {
      const s = g.createShader(type)
      if (!s) return null
      g.shaderSource(s, src); g.compileShader(s)
      shaders.push(s)
      if (!g.getShaderParameter(s, g.COMPILE_STATUS)) { console.warn(g.getShaderInfoLog(s)); return null }
      return s
    }
    if (gl) {
      const fsrc = FRAG.replace('#version 300 es', `#version 300 es\n#define STEPS ${small ? 56 : 88}\n#define SSTEPS ${small ? 16 : 30}`)
      const vs = compile(gl, gl.VERTEX_SHADER, '#version 300 es\nin vec2 p;void main(){gl_Position=vec4(p,0.,1.);}')
      const fs = compile(gl, gl.FRAGMENT_SHADER, fsrc)
      if (vs && fs) {
        prog = gl.createProgram()
        if (prog) {
          gl.attachShader(prog, vs); gl.attachShader(prog, fs)
          gl.bindAttribLocation(prog, 0, 'p'); gl.linkProgram(prog)
          if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { gl.deleteProgram(prog); prog = null }
        }
      }
      if (prog) {
        gl.useProgram(prog)
        buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf)
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
        for (const n of ['uRes', 'uTime', 'uScene', 'uLocal', 'uPtr']) U[n] = gl.getUniformLocation(prog, n)
      } else gl = null
    }
    const onLost = (e: Event) => { e.preventDefault(); prog = null; world.classList.remove('on') }
    canvas.addEventListener('webglcontextlost', onLost)

    function resizeGL() {
      if (!gl) return
      const d = dpr()
      const w = Math.max(2, Math.round(root!.clientWidth * d * scale))
      const h = Math.max(2, Math.round(root!.clientHeight * d * scale))
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
      gl.viewport(0, 0, w, h)
      requestDraw()
    }

    /* ---------- 5. loop: only while on screen, a cut is visible, and motion is allowed ---------- */
    let raf = 0, last = 0, clock = 7.0, drawn = 0, slow = 0, inView = true
    const anyVisible = () => cuts.some((g) => g.vis)
    function requestDraw() { if (!raf && alive && gl && prog && inView && !document.hidden) raf = requestAnimationFrame(frame) }
    function frame(now: number) {
      raf = 0
      if (!gl || !prog) return
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0.016
      last = now
      const moving = !RM.matches
      if (moving) clock += dt
      ptr.x += (ptr.tx - ptr.x) * 0.06; ptr.y += (ptr.ty - ptr.y) * 0.06
      if (Math.abs(ptr.tx - ptr.x) > 0.002 || Math.abs(ptr.ty - ptr.y) > 0.002) updateFaces(false)
      if (anyVisible()) {
        gl.uniform2f(U.uRes, canvas.width, canvas.height)
        gl.uniform1f(U.uTime, clock)
        gl.uniform1f(U.uScene, scene)
        gl.uniform2f(U.uLocal, localA, localB)
        gl.uniform2f(U.uPtr, ptr.x, ptr.y)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        if (!drawn++) world!.classList.add('on')
        // adaptive resolution: slow frames → fewer pixels (the world is soft anyway)
        if (moving && dt > 0.026) {
          if (++slow > 20 && scale > 0.34) { scale *= 0.85; slow = 0; resizeGL() }
        } else slow = Math.max(0, slow - 1)
      } else last = 0
      if (moving && anyVisible()) requestDraw()
      else last = 0
    }
    const onVis = () => { last = 0; if (!document.hidden) requestDraw() }
    document.addEventListener('visibilitychange', onVis)
    RM.addEventListener('change', requestDraw)
    const io = new IntersectionObserver(([e]) => {
      inView = e.isIntersecting
      if (inView) { last = 0; requestDraw() } else if (raf) { cancelAnimationFrame(raf); raf = 0 }
    })
    io.observe(root)

    let rT = 0
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        const g = cuts.find((c) => c.el === e.target)
        if (g) sizeCut(g)
      }
      window.clearTimeout(rT)
      rT = window.setTimeout(() => { if (alive) { resizeGL(); measure() } }, 120)
    })
    ro.observe(scroller)
    for (const g of cuts) ro.observe(g.el)

    const fit = () => {
      if (!alive) return
      measureWords()
      for (const g of cuts) sizeCut(g)
      measure()
    }
    fit()
    resizeGL()
    Promise.all([document.fonts.load(CUT_FONT, 'NOAHRTWEL0123BUK'), document.fonts.ready]).then(fit, fit)
    document.fonts.addEventListener('loadingdone', fit)

    return () => {
      alive = false
      if (raf) cancelAnimationFrame(raf)
      window.clearTimeout(rT)
      scroller.removeEventListener('scroll', onScroll)
      root.removeEventListener('pointermove', onPointer)
      document.removeEventListener('visibilitychange', onVis)
      document.fonts.removeEventListener('loadingdone', fit)
      RM.removeEventListener('change', requestDraw)
      io.disconnect()
      ro.disconnect()
      canvas.removeEventListener('webglcontextlost', onLost)
      if (gl) {
        if (buf) gl.deleteBuffer(buf)
        if (prog) gl.deleteProgram(prog)
        for (const s of shaders) gl.deleteShader(s)
        gl.getExtension('WEBGL_lose_context')?.loseContext()
      }
      canvas.remove()
      world.classList.remove('on')
    }
  }, [])

  return (
    <div ref={rootRef} className={ROOT}>
      <style>{CSS}</style>
      <div ref={worldRef} className="lw-world" aria-hidden="true" />
      <div ref={scrollRef} className="lw-scroll thin-scroll" tabIndex={0}>
        <div className="lw-hero">
          <section className="lw-panel" data-scene="0">
            <header className="lw-top">
              <a className="lw-logo" href="#" aria-label="Noa Hartwell, home" onClick={go('')}>NH.</a>
              <nav>
                <a href="#" onClick={go('[data-id="services"]')}>SERVICES</a>
                <a href="#" onClick={go('[data-id="about"]')}>ABOUT</a>
                <a href="#" onClick={go('[data-id="contact"]')}>CONTACT</a>
              </nav>
            </header>
            <div className="lw-hero-row">
              <Cut word="NOA" ratio={3.65} />
              <div className="lw-hero-copy">
                <h1>Noa Hartwell</h1>
                <div className="lw-role">AI CONSULTANT &amp; ENGINEER · REMOTE</div>
                <p className="lw-lead">I help teams put AI to real work — from AI agents and generative AI apps to hands-on training.</p>
              </div>
            </div>
          </section>
          <section className="lw-panel" data-scene="0">
            <Cut word="HARTWELL" ratio={10} />
            <div className="lw-hero-foot">
              <div className="lw-cta">
                <a className="lw-btn lw-dark" href="mailto:hello@example.com" onClick={prevent}>Email me</a>
                <a className="lw-btn" href="#" onClick={prevent}>LinkedIn</a>
              </div>
            </div>
          </section>
        </div>

        <section className="lw-panel" data-id="services" data-scene="1">
          <div className="lw-rowline lw-svc-head"><h2 className="lw-label"><b>WHAT I DO</b></h2></div>
          <div className="lw-svc">
            <Cut word="01" ratio={2.07} />
            <div className="lw-txt"><span className="lw-label lw-k">01</span><h3>AI agents</h3><p>Assistants that handle real tasks: reviewing documents, answering questions from your data, and coordinating multi-step work.</p></div>
          </div>
        </section>
        <section className="lw-panel" data-scene="1">
          <div className="lw-svc lw-flip">
            <Cut word="02" ratio={2.14} />
            <div className="lw-txt"><span className="lw-label lw-k">02</span><h3>Generative AI apps</h3><p>LLM apps and content pipelines that generate text, images, and video. From a quick proof of concept to a working tool — cloud, or local models when your data must stay in-house.</p></div>
          </div>
        </section>
        <section className="lw-panel" data-scene="1">
          <div className="lw-svc lw-last">
            <Cut word="03" ratio={2.16} />
            <div className="lw-txt"><span className="lw-label lw-k">03</span><h3>AI training for teams</h3><p>Practical workshops so your staff can use AI tools safely and effectively in their daily work.</p></div>
          </div>
        </section>

        <section className="lw-panel" data-scene="2">
          <div className="lw-rowline lw-how-head"><h2 className="lw-label"><b>HOW I WORK</b></h2></div>
          <div className="lw-how-cut"><Cut word="HOW" ratio={4.3} /></div>
          <div className="lw-how">
            <div><span className="lw-n">I</span><h3>Remote-first</h3><p>Async by default, with a weekly call.</p></div>
            <div><span className="lw-n">II</span><h3>On-site when it matters</h3><p>Kickoffs and workshops in person.</p></div>
            <div><span className="lw-n">III</span><h3>Plain language</h3><p>No jargon. You always know what is being built and why.</p></div>
            <div><span className="lw-n">IV</span><h3>Start small</h3><p>A short consultation, then a small PoC before any big commitment.</p></div>
          </div>
        </section>

        <section className="lw-panel" data-id="about" data-scene="3">
          <div className="lw-rowline"><h2 className="lw-label"><b>ABOUT</b></h2></div>
          <div className="lw-about-cut"><Cut word="ABOUT" ratio={6.47} /></div>
          <div className="lw-about">
            <p>Software engineer working in tech since 2018. Currently building multi-agent LLM applications end-to-end.</p>
            <ul>
              <li>Built two multi-agent LLM apps solo</li>
              <li>Tech lead for a local-LLM desktop app</li>
              <li>LLM-based code analysis for a legacy modernization project</li>
              <li>Earlier: AIOps platform, web and mobile apps</li>
            </ul>
          </div>
        </section>

        <section className="lw-panel" data-id="contact" data-scene="4">
          <div className="lw-rowline lw-contact-head"><h2 className="lw-label"><b>CONTACT</b></h2></div>
          <p className="lw-big">Have an idea, or not sure where AI fits in your business? <em>Let&apos;s talk.</em></p>
          <Cut word="TALK" ratio={4.88} />
          <div className="lw-links">
            <div><span className="lw-label">EMAIL</span><a href="mailto:hello@example.com" onClick={prevent}>hello@example.com</a></div>
            <div><span className="lw-label">LINKEDIN</span><a href="#" onClick={prevent}>linkedin.com/in/example</a></div>
            <div><span className="lw-label">GITHUB</span><a href="#" onClick={prevent}>github.com/example</a></div>
          </div>
          <footer className="lw-label lw-footer">© 2026 Noa Hartwell</footer>
        </section>
      </div>
    </div>
  )
}
