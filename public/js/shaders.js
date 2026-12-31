// How the city looks. "uDay" goes from 0 (night) to 1 (day), so changing the theme is a sunrise.
const NOISE = `
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }`;
const AIR = `
uniform float uDay; uniform vec3 uEye;
vec3 haze(){ return mix(vec3(.0065,.0115,.034),vec3(.80,.86,.95),uDay); }
float fog(vec3 w){ float d=max(0.,distance(w,uEye)-34.); return 1.-exp(-pow(d*mix(.021,.0165,uDay),1.6)); }`;
const SHADOW = `
uniform sampler2DShadow uShadow; uniform mat4 uLight; uniform vec3 uSun;
float lit(vec3 w,vec3 n){ vec4 q=uLight*vec4(w+n*.09,1.); vec3 s=q.xyz/q.w*.5+.5;
  if(any(lessThan(s,vec3(0)))||any(greaterThan(s,vec3(1)))) return 1.;
  float r=0.; for(int i=0;i<4;i++){ vec2 o=vec2(i&1,i>>1)*2.-1.; r+=texture(uShadow,vec3(s.xy+o*.0006,s.z-.0008)); } return r*.25; }`;

// iMeta: kind (0 waiting, 1 moving forward, 2 closed, 3 scenery), application number, a random seed, when it appears.
export const BOX_VS = `
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN;
layout(location=2) in vec3 iPos; layout(location=3) in vec3 iSize; layout(location=4) in vec4 iMeta;
uniform mat4 uVP; uniform float uTime,uHover,uMirror;
out vec3 vW,vN,vL; out vec3 vSize; flat out vec4 vMeta;
void main(){
  float g=clamp((uTime-iMeta.w)/.75,0.,1.); g=1.-pow(1.-g,4.);
  float on=step(abs(iMeta.y-uHover),.5)*step(iMeta.x,2.5);
  vec3 s=iSize*mix(1.,1.09,on); s.y=iSize.y; s*=iMeta.x>2.5?vec3(1,g,1):vec3(g);
  vec3 w=iPos+aP*s; if(iMeta.x<2.5) w.y+=(1.-g)*3.5;
  vW=w; vN=aN; vL=aP; vSize=s; vMeta=iMeta;
  if(uMirror>.5) w.y=-w.y;
  gl_Position=uVP*vec4(w,1.); if(g<=0.) gl_Position=vec4(2,2,2,1);
}`;
export const BOX_FS = `
in vec3 vW,vN,vL,vSize; flat in vec4 vMeta; out vec4 o;
uniform float uTime,uHover,uOnly,uMirror; ${NOISE}${AIR}${SHADOW}
void main(){
  float k=vMeta.x; bool side=abs(vN.y)<.5;
  float wide=abs(vN.x)>.5?vSize.z:vSize.x, along=(abs(vN.x)>.5?vL.z:vL.x)+.5;
  float n=k>2.5?max(3.,floor(wide*2.2)):7., tall=k>2.5?floor(vSize.y*2.1):1.;
  vec2 c=vec2(along*n,vL.y*tall), i=floor(c), f=fract(c), w=fwidth(c)*.75+.001;
  vec2 e=smoothstep(vec2(.09,.2)-w,vec2(.09,.2)+w,f)*(1.-smoothstep(vec2(.91,.9)-w,vec2(.91,.9)+w,f));
  float far=clamp(1.-max(w.x,w.y)*1.4,0.,1.), glass=side?mix(.6,e.x*e.y,far):0.;
  float r=hash(i+vMeta.z*17.3+vN.xz*3.1), r2=hash(i*1.7+vMeta.z*5.1);
  vec3 v=normalize(uEye-vW); float fres=pow(1.-max(dot(v,vN),0.),4.);
  float sun=max(dot(vN,uSun),0.), sh=uMirror>.5?1.:lit(vW,vN), low=smoothstep(0.,3.5,vW.y);

  // Night: dark stone, and the windows are the light.
  vec3 stone=vec3(.011,.016,.036)*(k>2.5?.8:1.25);
  vec3 night=stone+vec3(.035,.052,.12)*(sun*sh*.38+(vN.y>.5?.05:0.))+vec3(.04,.07,.18)*fres*.45;
  vec3 glow=k<.5?vec3(.045,.125,.62)*(r<.6?.45+r2*r2*1.5:.13)
          :k<1.5?vec3(1.,.56,.13)*(2.5+r2*1.5)
          :k<2.5?vec3(.020,.028,.055)*(r<.12?3.2:1.)
          :vec3(.10,.15,.34)*(r<.10?.55:.03);
  night+=glow*glass;
  if(k>.5&&k<1.5&&!side) night+=vec3(1.,.5,.1)*.30;

  // Day: a white model on an architect's table. Only the glass has color.
  vec3 clay=k>2.5?vec3(.86,.89,.94):vec3(.95,.96,.98);
  vec3 tint=k<.5?mix(vec3(.24,.43,.95),vec3(.42,.58,1.),r):k<1.5?mix(vec3(1.,.62,.04),vec3(1.,.74,.16),r):k<2.5?vec3(.66,.71,.80):vec3(.77,.82,.90);
  vec3 base=mix(clay,tint,glass*(k>2.5?.35:.95));
  if(k<1.5&&!side) base=mix(base,tint,.12);
  float shade=mix(.70,1.13,sun*sh)+(vN.y>.5?.07:0.);
  vec3 day=base*shade*mix(vec3(.90,.93,1.),vec3(1.),sh)*mix(.86,1.,low)+fres*glass*.18;

  vec3 col=mix(night,day,uDay);
  float me=step(k,2.5)*step(abs(vMeta.y-uHover),.5);
  col=mix(col,mix(col*1.5+vec3(.32,.40,.72),col*.9+vec3(.10,.12,.2),uDay),me);
  if(uOnly>-.5&&k<2.5&&abs(k-uOnly)>.5) col=mix(col,mix(stone*1.6,vec3(.90,.92,.95)*shade,uDay),.88);
  if(k<2.5) col*=mix(.55+.45*smoothstep(0.,.12,vL.y),1.,step(.5,abs(vN.y)));
  o=vec4(mix(col,haze(),fog(vW)),1.);
}`;
export const DEPTH_FS = `in vec3 vW; out vec4 o; void main(){ o=vec4(1.); }`;

export const GROUND_VS = `layout(location=0) in vec2 aQ; uniform mat4 uVP; out vec3 vW;
void main(){ vW=vec3(aQ.x*260.,0.,aQ.y*260.-90.); gl_Position=uVP*vec4(vW,1.); }`;
export const GROUND_FS = `
in vec3 vW; out vec4 o; uniform sampler2D uReflect; uniform vec2 uRes,uCell; uniform float uTime,uQuay; ${NOISE}${AIR}${SHADOW}
float box(vec2 p,vec2 b,float r){ vec2 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
void main(){
  vec2 uv=gl_FragCoord.xy/uRes; bool sea=vW.z>uQuay; float d=distance(vW,uEye);
  vec2 cell=mod(vW.xz+uCell*.5,uCell)-uCell*.5; float lot=box(cell,uCell*.5-vec2(.62,.62),.22), aa=fwidth(lot);
  float block=1.-smoothstep(-aa,aa,lot), curb=1.-smoothstep(0.,aa*1.6,abs(lot)-.015);
  vec2 wob=vec2(0); float spread=.010;
  if(sea){ float a=noise(vW.xz*vec2(.9,2.6)+vec2(uTime*.25,uTime*.55)),b=noise(vW.xz*vec2(2.3,6.1)-vec2(uTime*.4,-uTime*.7));
    wob=(vec2(a,b)-.5)*vec2(.018,.05)*clamp(26./d,.15,1.); spread=.022; }
  vec3 r=vec3(0); float s=0.;
  for(int i=-4;i<=4;i++){ float q=float(i)/4., g=exp(-q*q*2.); r+=texture(uReflect,uv+wob+vec2(q*.0016,q*spread)).rgb*g; s+=g; } r/=s;
  float fres=mix(.18,.95,pow(1.-clamp(normalize(uEye-vW).y,0.,1.),2.6)), sh=lit(vW,vec3(0,1,0));
  vec3 night=sea?vec3(.004,.009,.026):mix(vec3(.010,.015,.034),vec3(.016,.023,.050),block)+curb*vec3(.02,.03,.07);
  night+=r*fres*(sea?.92:mix(.62,.40,block));
  vec3 day=sea?mix(vec3(.72,.82,.96),r,.35+.35*fres):mix(vec3(.84,.88,.94),vec3(.93,.95,.985),block)*mix(vec3(.72,.77,.88),vec3(1.),sh)+curb*.02;
  if(!sea) day=mix(day,r,.10*fres);
  float edge=1.-smoothstep(0.,.22,abs(vW.z-uQuay)); day=mix(day,vec3(.97),edge); night+=edge*vec3(.03,.045,.1);
  o=vec4(mix(mix(night,day,uDay),haze(),fog(vW)),1.);
}`;

export const CAR_VS = `layout(location=0) in vec3 aC; layout(location=1) in float aT; uniform mat4 uVP; uniform float uScale,uMirror; out float vT; out float vF;
void main(){ vec3 p=aC; if(uMirror>.5) p.y=-p.y; gl_Position=uVP*vec4(p,1.); gl_PointSize=uScale/gl_Position.w; vT=aT; vF=clamp(1.-(gl_Position.w-30.)/55.,0.,1.); }`;
export const CAR_FS = `in float vT,vF; out vec4 o; uniform float uDay;
void main(){ float d=length(gl_PointCoord-.5); float a=smoothstep(.5,0.,d); a*=a; vec3 c=vT<.5?vec3(1.,.90,.72)*1.5:vec3(1.,.20,.12)*1.1; o=vec4(c*a*vF*(1.-uDay),0.); }`;

export const BEAM_VS = `layout(location=0) in vec2 aQ; uniform mat4 uVP; uniform vec3 uAt,uRight; uniform float uTall; out vec2 vQ;
void main(){ vQ=aQ; vec3 w=uAt+uRight*aQ.x*mix(.55,1.7,aQ.y*.5+.5)+vec3(0,(aQ.y*.5+.5)*uTall,0); gl_Position=uVP*vec4(w,1.); }`;
export const BEAM_FS = `in vec2 vQ; out vec4 o; uniform float uDay,uTime;
void main(){ float y=vQ.y*.5+.5, a=pow(max(0.,1.-abs(vQ.x)),2.2)*pow(1.-y,1.5)*(.9+.1*sin(uTime*1.3+y*5.)); vec3 c=vec3(1.,.62,.20)*a;
  o=mix(vec4(c*1.15,0.),vec4(vec3(1.,.74,.26)*a*.75,a*.75),uDay); }`;

export const FULL_VS = `layout(location=0) in vec2 aQ; out vec2 vU; void main(){ vU=aQ*.5+.5; gl_Position=vec4(aQ,.99999,1.); }`;
export const SKY_FS = `in vec2 vU; out vec4 o; uniform mat4 uInv; uniform float uTime; ${NOISE}${AIR}
void main(){ vec4 a=uInv*vec4(vU*2.-1.,1.,1.); vec3 d=normalize(a.xyz/a.w-uEye); float h=max(d.y,0.);
  vec3 night=mix(haze(),vec3(.0016,.0028,.009),smoothstep(0.,.34,h)); night+=vec3(.010,.012,.034)*smoothstep(0.,.06,h)*exp(-h*9.);
  vec2 g=vec2(atan(d.x,-d.z)*52.,d.y*62.), c=floor(g); float r=hash(c); vec2 q=fract(g)-.5-(vec2(hash(c+3.),hash(c+7.))-.5)*.7;
  night+=step(.93,r)*smoothstep(.07,0.,length(q))*vec3(.55,.65,.95)*(.35+.65*hash(c+11.))*(.75+.25*sin(uTime*(1.+r*2.)+r*90.))*smoothstep(.05,.22,h);
  vec3 day=mix(haze(),vec3(.62,.76,.97),smoothstep(0.,.55,h));
  o=vec4(mix(night,day,uDay),1.); }`;
export const DOWN_FS = `in vec2 vU; out vec4 o; uniform sampler2D uTex; uniform vec2 uPx; uniform float uFirst;
void main(){ vec3 c=vec3(0); for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++){ vec3 t=min(texture(uTex,vU+vec2(x,y)*uPx).rgb,vec3(12.)); if(uFirst>.5){ float l=max(t.r,max(t.g,t.b)); t*=smoothstep(.55,1.5,l); } c+=t*(x==0?2.:1.)*(y==0?2.:1.); } o=vec4(c/16.,1.); }`;
export const FINAL_FS = `in vec2 vU; out vec4 o; uniform sampler2D uTex,uB0,uB1,uB2,uB3; uniform float uDay,uTime; ${NOISE}
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
void main(){ vec3 c=texture(uTex,vU).rgb, b=texture(uB0,vU).rgb*.5+texture(uB1,vU).rgb*.6+texture(uB2,vU).rgb*.7+texture(uB3,vU).rgb*.7;
  vec3 n=pow(aces((c+b*.55)*1.12),vec3(1./2.2)); vec3 d=pow(clamp(c,0.,1.),vec3(.96));
  vec3 r=mix(n,d,uDay); r+=(hash(gl_FragCoord.xy+fract(uTime)*61.)-.5)/160.; o=vec4(r,1.); }`;
