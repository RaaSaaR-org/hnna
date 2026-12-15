import{$ as e,A as t,E as n,Et as r,I as i,N as a,O as o,W as s,ct as c,kt as l,lt as u,nt as d,q as f,tt as p,vt as m,x as h,xt as g,y as _}from"./three-KSFl8jkg.js";import"./robot-BZBN5-aJ.js";var v=.0345,y=v*.94;function b(e,t=6){let n=(t*Math.min(devicePixelRatio||1,1.75)).toFixed(1);e.traverse(e=>{if(!(e instanceof c)||!(e.material instanceof u))return;let t=e.material;t.onBeforeCompile=e=>{e.vertexShader=e.vertexShader.replace(`#include <fog_vertex>`,`#include <fog_vertex>\n\tgl_PointSize = min(gl_PointSize, ${n});`),e.fragmentShader=e.fragmentShader.replace(`#include <alphatest_fragment>`,`{ float pd = length(gl_PointCoord - 0.5); if (pd > 0.5) discard; diffuseColor.a *= smoothstep(0.5, 0.3, pd); }
#include <alphatest_fragment>`)},t.customProgramCacheKey=()=>`hnna-round-dust-${n}`,t.needsUpdate=!0})}function x(){let t=new i,n=new e(new g(v,32,24),new p({color:`#d8401f`,roughness:.38,clearcoat:.6,clearcoatRoughness:.25,emissive:`#3a0a00`,emissiveIntensity:.4}));n.scale.y=.94;let r=new e(new o(.0018,.0024,.016,6),new d({color:`#4a3020`}));r.position.set(.002,.036,0),r.rotation.z=-.25;let a=new e(new g(.008,8,6),new d({color:`#4c7d2a`,roughness:.6}));return a.scale.set(1.4,.25,.7),a.position.set(.01,.04,0),t.add(n,r,a),t}function S(){let t=new i,n=new d({color:`#aeb5bb`,roughness:.42,metalness:.05}),a=new e(new o(.098,.07,.012,48),n);a.position.y=.006;let s=new e(new r(.094,.0045,8,64),n);return s.rotation.x=Math.PI/2,s.position.y=.012,t.add(a,s),t}function C(n,r,a,o=.95,c=.55){let l=new i,u=new d({color:`#2b2a2d`,roughness:.82,metalness:.05}),p=new d({color:`#1a1e22`,roughness:.5,metalness:.6}),m=new e(new _(o,.026,c),u);m.position.set(r,n-.013,a),l.add(m);let h=new f(new t(new _(o,.026,c)),new s({color:`#ff6700`,transparent:!0,opacity:.35}));h.position.copy(m.position),l.add(h);let g=n-.026;for(let t of[-1,1])for(let n of[-1,1]){let i=new e(new _(.03,g,.03),p);i.position.set(r+t*(o/2-.04),g/2,a+n*(c/2-.04)),l.add(i)}return l}function w(e=16e3,t=1){let r=[],i=(e,t)=>e+Math.random()*(t-e),o=(e,t,n)=>r.push(e+i(-.01,.01),t+i(-.01,.01),n+i(-.01,.01)),s=t=>Math.round(e*t);for(let e=0;e<s(.38);e++){let e=Math.random()**.7*6.5,t=Math.random()*Math.PI*2;o(Math.cos(t)*e,0,Math.sin(t)*e)}for(let e=0;e<s(.2);e++)o(i(-6,6),i(0,3.6),-4.2);for(let e=0;e<s(.1);e++)o(-5.5,i(0,3.6),i(-4.2,4));for(let e=0;e<s(.1);e++)o(5.5,i(0,3.6),i(-4.2,4));for(let e of[-3.6,3.4]){for(let t=0;t<s(.05);t++){let t=Math.floor(i(0,4))*.55+.2;o(e+i(-.9,.9),t,-3.2+i(-.3,.3))}for(let t=0;t<s(.012);t++)o(e+(Math.random()<.5?-.9:.9),i(0,2),-3.2+i(-.3,.3))}for(let e=0;e<s(.04);e++)o(i(-3.4,-1.8),.9,i(1.2,2));for(let e=0;e<s(.03);e++){let e=Math.floor(i(0,3));e===0?o(i(2.2,3),i(0,1.6),1.6):e===1?o(2.2,i(0,1.6),i(1.6,2.4)):o(i(2.2,3),1.6,i(1.6,2.4))}for(let e=0;e<s(.04);e++)o(i(-5.5,5.5),3.6,Math.round(i(-2,2))*2);let u=new h;u.setAttribute(`position`,new a(r,3));let d={uRadius:{value:0},uOpacity:{value:0},uSize:{value:2.2*t},uOrigin:{value:new l(0,1.2,0)},uA:{value:new n(`#2dd4bf`)},uB:{value:new n(`#ff6700`)}},f=new m({uniforms:d,transparent:!0,depthWrite:!1,blending:2,vertexShader:`
      uniform float uRadius; uniform float uSize; uniform vec3 uOrigin;
      varying float vEdge; varying float vInside; varying float vH;
      void main() {
        float d = distance(position, uOrigin);
        vInside = step(d, uRadius);
        vEdge = 1.0 - smoothstep(0.0, 0.35, abs(d - uRadius));
        vH = position.y;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = uSize * (1.0 + vEdge * 1.5) * (4.0 / max(0.5, -mv.z));
        gl_Position = projectionMatrix * mv;
      }`,fragmentShader:`
      uniform float uOpacity; uniform vec3 uA; uniform vec3 uB;
      varying float vEdge; varying float vInside; varying float vH;
      void main() {
        vec2 c = gl_PointCoord - 0.5; if (dot(c, c) > 0.25) discard;
        float a = (vInside * 0.55 + vEdge) * uOpacity;
        if (a < 0.01) discard;
        // two solid colors, no blend: teal points, orange scan front
        vec3 col = vEdge > 0.5 ? uB : uA;
        gl_FragColor = vec4(col, a);
      }`}),p=new c(u,f);return p.frustumCulled=!1,{object:p,uniforms:d,dispose(){u.dispose(),f.dispose()}}}export{C as a,w as i,x as n,b as o,S as r,y as t};