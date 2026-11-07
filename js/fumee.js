/* Àtagbà — fumée or qui suit la souris dans l'ouverture de l'accueil.
   Simulation de fluide sur la carte graphique (méthode « stable fluids » de
   Jos Stam, dans l'esprit de WebGL-Fluid-Simulation de Pavel Dobryakov, MIT).

   Garde-fous terrain : seulement sur ordinateur avec souris, jamais sur
   téléphone, coupée si « réduire les animations » est activé, démarrée après
   le chargement, mise en pause hors écran ou onglet caché. */
(function () {
  "use strict";

  var mq = function (q) { return window.matchMedia && matchMedia(q).matches; };
  if (!mq("(hover: hover) and (pointer: fine)") || mq("(prefers-reduced-motion: reduce)") || innerWidth < 900) return;

  function demarrer() {
    var canvas = document.getElementById("fumee");
    if (!canvas) return;
    var zone = canvas.parentElement;

    var gl = canvas.getContext("webgl", { alpha: true, depth: false, stencil: false, antialias: false, premultipliedAlpha: true });
    if (!gl) return;
    var hf = gl.getExtension("OES_texture_half_float");
    var hfLin = gl.getExtension("OES_texture_half_float_linear");
    if (!hf) return;
    var TYPE = hf.HALF_FLOAT_OES;
    var FILTRE = hfLin ? gl.LINEAR : gl.NEAREST;

    var CFG = { sim: 128, dye: 512, dissipationDye: 2.2, dissipationVit: 1.4, pression: 0.8, iter: 18, tourbillon: 22, rayon: 0.22, force: 5200 };

    // ---------- shaders ----------
    var VS = "precision highp float;attribute vec2 p;varying vec2 uv,l,r,t,b;uniform vec2 px;" +
      "void main(){uv=p*.5+.5;l=uv-vec2(px.x,0.);r=uv+vec2(px.x,0.);t=uv+vec2(0.,px.y);b=uv-vec2(0.,px.y);gl_Position=vec4(p,0.,1.);}";
    var FS = {
      splat: "precision highp float;varying vec2 uv;uniform sampler2D T;uniform float ratio,rad;uniform vec3 col;uniform vec2 pt;" +
        "void main(){vec2 d=uv-pt;d.x*=ratio;vec3 s=exp(-dot(d,d)/rad)*col;gl_FragColor=vec4(texture2D(T,uv).xyz+s,1.);}",
      advect: "precision highp float;varying vec2 uv;uniform sampler2D V,S;uniform vec2 px;uniform float dt,dis;" +
        "void main(){vec2 c=uv-dt*texture2D(V,uv).xy*px;gl_FragColor=texture2D(S,c)/(1.+dis*dt);}",
      diverg: "precision mediump float;varying vec2 uv,l,r,t,b;uniform sampler2D V;" +
        "void main(){float L=texture2D(V,l).x,R=texture2D(V,r).x,T=texture2D(V,t).y,B=texture2D(V,b).y;gl_FragColor=vec4(.5*(R-L+T-B),0.,0.,1.);}",
      curl: "precision mediump float;varying vec2 uv,l,r,t,b;uniform sampler2D V;" +
        "void main(){float L=texture2D(V,l).y,R=texture2D(V,r).y,T=texture2D(V,t).x,B=texture2D(V,b).x;gl_FragColor=vec4(.5*(R-L-T+B),0.,0.,1.);}",
      vorti: "precision highp float;varying vec2 uv,l,r,t,b;uniform sampler2D V,C;uniform float k,dt;" +
        "void main(){float L=texture2D(C,l).x,R=texture2D(C,r).x,T=texture2D(C,t).x,B=texture2D(C,b).x,c=texture2D(C,uv).x;" +
        "vec2 f=.5*vec2(abs(T)-abs(B),abs(R)-abs(L));f/=length(f)+1e-4;f*=k*c;f.y*=-1.;gl_FragColor=vec4(texture2D(V,uv).xy+f*dt,0.,1.);}",
      clear: "precision mediump float;varying vec2 uv;uniform sampler2D T;uniform float v;void main(){gl_FragColor=v*texture2D(T,uv);}",
      press: "precision mediump float;varying vec2 uv,l,r,t,b;uniform sampler2D P,D;" +
        "void main(){float L=texture2D(P,l).x,R=texture2D(P,r).x,T=texture2D(P,t).x,B=texture2D(P,b).x,d=texture2D(D,uv).x;gl_FragColor=vec4((L+R+B+T-d)*.25,0.,0.,1.);}",
      grad: "precision mediump float;varying vec2 uv,l,r,t,b;uniform sampler2D P,V;" +
        "void main(){float L=texture2D(P,l).x,R=texture2D(P,r).x,T=texture2D(P,t).x,B=texture2D(P,b).x;gl_FragColor=vec4(texture2D(V,uv).xy-vec2(R-L,T-B),0.,1.);}",
      show: "precision highp float;varying vec2 uv;uniform sampler2D T;" +
        "void main(){vec3 c=texture2D(T,uv).rgb;float a=clamp(max(c.r,max(c.g,c.b)),0.,1.);gl_FragColor=vec4(min(c,vec3(1.)),a);}"
    };

    function compile(type, src) {
      var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
    }
    var vs = compile(gl.VERTEX_SHADER, VS);
    var P = {};
    for (var n in FS) {
      var fs = compile(gl.FRAGMENT_SHADER, FS[n]);
      if (!vs || !fs) return;
      var pr = gl.createProgram(); gl.attachShader(pr, vs); gl.attachShader(pr, fs);
      gl.bindAttribLocation(pr, 0, "p"); gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return;
      var u = {}, nb = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS);
      for (var i = 0; i < nb; i++) { var nom = gl.getActiveUniform(pr, i).name; u[nom] = gl.getUniformLocation(pr, nom); }
      P[n] = { pr: pr, u: u };
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, -1, 1, 1, 1, 1, -1]), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array([0, 1, 2, 0, 2, 3]), gl.STATIC_DRAW);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(0);

    function cible(w, h) {
      gl.activeTexture(gl.TEXTURE0);
      var tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, FILTRE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, FILTRE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, TYPE, null);
      var fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.viewport(0, 0, w, h); gl.clear(gl.COLOR_BUFFER_BIT);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("fbo");
      return { tex: tex, fb: fb, w: w, h: h, lie: function (id) { gl.activeTexture(gl.TEXTURE0 + id); gl.bindTexture(gl.TEXTURE_2D, tex); return id; } };
    }
    function double(w, h) {
      var a = cible(w, h), b = cible(w, h);
      return { get lit() { return a; }, get ecrit() { return b; }, w: w, h: h, echange: function () { var x = a; a = b; b = x; } };
    }
    function taille(base) {
      var r = gl.drawingBufferWidth / gl.drawingBufferHeight;
      return r > 1 ? [Math.round(base * r), base] : [base, Math.round(base / r)];
    }

    var vit, dye, divg, crl, pres;
    function initCibles() {
      var s = taille(CFG.sim), d = taille(CFG.dye);
      vit = double(s[0], s[1]); dye = double(d[0], d[1]);
      divg = cible(s[0], s[1]); crl = cible(s[0], s[1]); pres = double(s[0], s[1]);
    }
    function dessine(dest) {
      if (dest) { gl.viewport(0, 0, dest.w, dest.h); gl.bindFramebuffer(gl.FRAMEBUFFER, dest.fb); }
      else { gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight); gl.bindFramebuffer(gl.FRAMEBUFFER, null); }
      gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
    }
    function use(p) { gl.useProgram(p.pr); return p.u; }

    function redim() {
      var dpr = Math.min(devicePixelRatio || 1, 1.5);
      var w = Math.floor(zone.clientWidth * dpr), h = Math.floor(zone.clientHeight * dpr);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; initCibles(); }
    }
    try { redim(); } catch (err) { return; }

    // teintes or et ambre du logo
    function couleur() {
      var h = 0.07 + Math.random() * 0.06, s = 0.85, v = 1;
      var i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
      var c = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
      var k = 0.16; return [c[0] * k, c[1] * k, c[2] * k];
    }

    function splat(x, y, dx, dy, col) {
      gl.disable(gl.BLEND);
      var u = use(P.splat);
      gl.uniform1i(u.T, vit.lit.lie(0)); gl.uniform1f(u.ratio, canvas.width / canvas.height);
      gl.uniform2f(u.pt, x, y); gl.uniform3f(u.col, dx, dy, 0); gl.uniform1f(u.rad, CFG.rayon / 100);
      dessine(vit.ecrit); vit.echange();
      gl.uniform1i(u.T, dye.lit.lie(0)); gl.uniform3f(u.col, col[0], col[1], col[2]);
      dessine(dye.ecrit); dye.echange();
    }

    function pas(dt) {
      gl.disable(gl.BLEND);
      var u = use(P.curl);
      gl.uniform2f(u.px, 1 / vit.w, 1 / vit.h); gl.uniform1i(u.V, vit.lit.lie(0)); dessine(crl);
      u = use(P.vorti);
      gl.uniform2f(u.px, 1 / vit.w, 1 / vit.h); gl.uniform1i(u.V, vit.lit.lie(0)); gl.uniform1i(u.C, crl.lie(1));
      gl.uniform1f(u.k, CFG.tourbillon); gl.uniform1f(u.dt, dt); dessine(vit.ecrit); vit.echange();
      u = use(P.diverg);
      gl.uniform2f(u.px, 1 / vit.w, 1 / vit.h); gl.uniform1i(u.V, vit.lit.lie(0)); dessine(divg);
      u = use(P.clear);
      gl.uniform1i(u.T, pres.lit.lie(0)); gl.uniform1f(u.v, CFG.pression); dessine(pres.ecrit); pres.echange();
      u = use(P.press);
      gl.uniform2f(u.px, 1 / vit.w, 1 / vit.h); gl.uniform1i(u.D, divg.lie(0));
      for (var i = 0; i < CFG.iter; i++) { gl.uniform1i(u.P, pres.lit.lie(1)); dessine(pres.ecrit); pres.echange(); }
      u = use(P.grad);
      gl.uniform2f(u.px, 1 / vit.w, 1 / vit.h); gl.uniform1i(u.P, pres.lit.lie(0)); gl.uniform1i(u.V, vit.lit.lie(1));
      dessine(vit.ecrit); vit.echange();
      u = use(P.advect);
      gl.uniform2f(u.px, 1 / vit.w, 1 / vit.h); gl.uniform1i(u.V, vit.lit.lie(0)); gl.uniform1i(u.S, vit.lit.lie(0));
      gl.uniform1f(u.dt, dt); gl.uniform1f(u.dis, CFG.dissipationVit); dessine(vit.ecrit); vit.echange();
      gl.uniform1i(u.V, vit.lit.lie(0)); gl.uniform1i(u.S, dye.lit.lie(1)); gl.uniform1f(u.dis, CFG.dissipationDye);
      dessine(dye.ecrit); dye.echange();
    }

    function affiche() {
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.enable(gl.BLEND);
      gl.clearColor(0, 0, 0, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.clear(gl.COLOR_BUFFER_BIT);
      var u = use(P.show); gl.uniform2f(u.px, 1 / canvas.width, 1 / canvas.height);
      gl.uniform1i(u.T, dye.lit.lie(0)); dessine(null);
    }

    // ---------- souris ----------
    var souris = { x: 0, y: 0, dx: 0, dy: 0, bouge: false, col: couleur() };
    zone.addEventListener("mousemove", function (ev) {
      var r = canvas.getBoundingClientRect();
      var x = (ev.clientX - r.left) / r.width, y = 1 - (ev.clientY - r.top) / r.height;
      souris.dx = (x - souris.x) * CFG.force; souris.dy = (y - souris.y) * CFG.force;
      souris.x = x; souris.y = y; souris.bouge = true;
    });
    setInterval(function () { souris.col = couleur(); }, 900);

    // ---------- boucle, en pause hors écran ----------
    var visible = true, dernier = performance.now(), rafId = null;
    function boucle(t) {
      rafId = null;
      if (!visible || document.hidden) return;
      var dt = Math.min((t - dernier) / 1000, 1 / 60); dernier = t;
      redim();
      if (souris.bouge) { splat(souris.x, souris.y, souris.dx, souris.dy, souris.col); souris.bouge = false; }
      pas(dt); affiche();
      rafId = requestAnimationFrame(boucle);
    }
    function relance() { if (!rafId && visible && !document.hidden) { dernier = performance.now(); rafId = requestAnimationFrame(boucle); } }
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (e) { visible = e[0].isIntersecting; relance(); }).observe(zone);
    }
    document.addEventListener("visibilitychange", relance);
    relance();
  }

  var go = function () { ("requestIdleCallback" in window) ? requestIdleCallback(demarrer, { timeout: 1500 }) : setTimeout(demarrer, 300); };
  if (document.readyState === "complete") go(); else addEventListener("load", go);
})();
