/* Hero background: domain-warped fbm "ink in water", earth pigments only.
   Reacts to pointer (a slow lamp), scroll progress (ink sinks) and scroll velocity (turbulence). */
(function () {
  const canvas = document.getElementById("gl");
  if (!canvas) return;
  const gl = canvas.getContext("webgl", { antialias: false, alpha: false, powerPreference: "high-performance" });
  if (!gl) { canvas.style.background = "radial-gradient(80% 60% at 30% 30%, #2a1a12, #0d0c0a)"; return; }

  const vs = `attribute vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }`;
  const fs = `
  precision highp float;
  uniform vec2 uRes; uniform float uTime; uniform vec2 uMouse; uniform float uScroll; uniform float uVel;
  float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
  float noise(vec2 p){
    vec2 i = floor(p), f = fract(p);
    vec2 u = f*f*(3.-2.*f);
    return mix(mix(hash(i), hash(i+vec2(1,0)), u.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), u.x), u.y);
  }
  float fbm(vec2 p){
    float v = 0., a = .5;
    mat2 r = mat2(.8,.6,-.6,.8);
    for(int i=0;i<5;i++){ v += a*noise(p); p = r*p*2.02 + 3.1; a *= .5; }
    return v;
  }
  void main(){
    vec2 uv = gl_FragCoord.xy / uRes.xy;
    vec2 p = (gl_FragCoord.xy - .5*uRes.xy) / uRes.y;
    float t = uTime*.035;
    p *= 1.6 + uScroll*.9;
    p.y += uScroll*.8;

    vec2 q = vec2(fbm(p + vec2(0., t)), fbm(p + vec2(5.2, 1.3) - t));
    vec2 r = vec2(fbm(p + 3.5*q + vec2(1.7, 9.2) + .15*t + uVel*.6), fbm(p + 3.5*q + vec2(8.3, 2.8) - .12*t));
    float f = fbm(p + 3.8*r);

    vec3 ink    = vec3(.051,.047,.039);
    vec3 umber  = vec3(.16,.105,.075);
    vec3 kumkum = vec3(.816,.392,.227);
    vec3 haldi  = vec3(.84,.65,.29);
    vec3 neel   = vec3(.19,.22,.32);

    vec3 col = mix(ink, umber, smoothstep(.25,.85,f));
    col = mix(col, neel, smoothstep(.4,1.,length(q))*.35);
    col = mix(col, kumkum, pow(smoothstep(.55,.98,f*r.x*1.55),2.)*.75);
    col = mix(col, haldi, pow(smoothstep(.7,1.,r.y*f*1.7),3.)*.35);

    vec2 m = (uMouse - .5*uRes.xy)/uRes.y;
    vec2 pm = (gl_FragCoord.xy - .5*uRes.xy)/uRes.y;
    float lamp = exp(-3.2*length(pm - m));
    col += lamp*vec3(.11,.07,.04)*(.6+f);

    float vig = smoothstep(1.25,.25,length(uv-.5)*1.4);
    col *= vig;
    col *= 1. - uScroll*.75;
    gl_FragColor = vec4(col,1.);
  }`;

  function sh(type, src) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.warn(gl.getShaderInfoLog(s));
    return s;
  }
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(prog); gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "p");
  gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = (n) => gl.getUniformLocation(prog, n);
  const uRes = U("uRes"), uTime = U("uTime"), uMouse = U("uMouse"), uScroll = U("uScroll"), uVel = U("uVel");

  // render below native res: the image is soft by nature, and fill-rate is the bottleneck
  const scale = Math.min(devicePixelRatio, 2) * (innerWidth < 800 ? 0.45 : 0.6);
  function resize() {
    canvas.width = Math.floor(canvas.clientWidth * scale);
    canvas.height = Math.floor(canvas.clientHeight * scale);
    gl.viewport(0, 0, canvas.width, canvas.height);
  }
  resize(); addEventListener("resize", resize);

  const mouse = { x: canvas.width * 0.7, y: canvas.height * 0.6, tx: canvas.width * 0.7, ty: canvas.height * 0.6 };
  addEventListener("pointermove", (e) => {
    const r = canvas.getBoundingClientRect();
    mouse.tx = (e.clientX - r.left) * scale;
    mouse.ty = (r.height - (e.clientY - r.top)) * scale;
  });

  const state = { scroll: 0, visible: true };
  if (document.getElementById("hero")) ScrollTrigger.create({
    trigger: "#hero", start: "top top", end: "bottom top",
    onUpdate: (s) => (state.scroll = s.progress),
    onToggle: (s) => (state.visible = s.isActive),
  });

  const t0 = performance.now();
  function frame() {
    if (state.visible) {
      mouse.x += (mouse.tx - mouse.x) * 0.04;
      mouse.y += (mouse.ty - mouse.y) * 0.04;
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, NK.reduce ? 20 : (performance.now() - t0) / 1000);
      gl.uniform2f(uMouse, mouse.x, mouse.y);
      gl.uniform1f(uScroll, state.scroll);
      gl.uniform1f(uVel, Math.abs(NK.vel.v));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    if (!NK.reduce) requestAnimationFrame(frame);
  }
  frame();
})();
