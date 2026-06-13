/* AI Collapse — Cinematic Smart-City Digital Twin background.
   Multi-layer, parallax, glowing road grid with directional traffic flow,
   ambient neon lighting, fog, data pulses, emergency overlays, and
   crisis-driven color state shifts (green → amber → red).
   Public API: window.City.start() / .stop() / .setIntensity(0..1) / .pulse() */
(() => {
  const canvas = document.getElementById('city-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');

  let W = 0, H = 0, dpr = 1;
  let running = false, t = 0, intensity = 0;
  let mouseX = 0, mouseY = 0, parX = 0, parY = 0;

  // Layers (offscreen pre-rendered for performance)
  const farLayer  = document.createElement('canvas');
  const midLayer  = document.createElement('canvas');
  const fogLayer  = document.createElement('canvas');

  // Dynamic entities
  const roads = [];         // {a:{x,y}, b:{x,y}, dir:'h'|'v', lanes}
  const intersections = []; // {x,y}
  const cars = [];          // travel along roads
  const buildings = [];     // for mid layer
  const farBuildings = [];  // distant silhouette
  const pulses = [];        // data network pulses
  const zones = [];         // emergency outage / flashing zones
  const haze = [];          // floating particles

  // Iso projection helpers
  const ISO = { tw: 64, th: 32 };
  function iso(gx, gy) {
    return {
      x: (gx - gy) * ISO.tw * 0.5,
      y: (gx + gy) * ISO.th * 0.5,
    };
  }

  // Crisis color palette interpolated from intensity
  function palette() {
    const i = intensity;
    // green-cyan -> amber -> red
    const stops = [
      { p:0.00, r: 30, g:220, b:200 }, // calm cyan
      { p:0.45, r:255, g:190, b: 60 }, // amber
      { p:1.00, r:255, g: 60, b: 70 }, // red alert
    ];
    let a = stops[0], b = stops[stops.length-1];
    for (let k=0;k<stops.length-1;k++){
      if (i >= stops[k].p && i <= stops[k+1].p){ a=stops[k]; b=stops[k+1]; break; }
    }
    const t = (i - a.p) / Math.max(0.0001,(b.p - a.p));
    return {
      r: a.r + (b.r-a.r)*t | 0,
      g: a.g + (b.g-a.g)*t | 0,
      b: a.b + (b.b-a.b)*t | 0,
    };
  }
  function rgba(c, a){ return `rgba(${c.r},${c.g},${c.b},${a})`; }

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = canvas.width = innerWidth * dpr;
    H = canvas.height = innerHeight * dpr;
    canvas.style.width = innerWidth + 'px';
    canvas.style.height = innerHeight + 'px';
    [farLayer, midLayer, fogLayer].forEach(c => { c.width = W; c.height = H; });
    seed();
    bakeFar();
    bakeMid();
    bakeFog();
  }

  function seed() {
    roads.length = intersections.length = cars.length = 0;
    buildings.length = farBuildings.length = pulses.length = zones.length = haze.length = 0;

    // Camera origin for iso grid
    const cx = W * 0.5;
    const cy = H * 0.58;
    const GRID = 12; // grid radius
    const TW = ISO.tw * dpr, TH = ISO.th * dpr;

    // Build a network of streets between grid intersections.
    // Streets every 2 cells (super-blocks), so blocks of 2x2 cells hold buildings.
    const step = 2;
    for (let gx = -GRID; gx <= GRID; gx += step) {
      for (let gy = -GRID; gy <= GRID; gy += step) {
        const p = iso(gx, gy);
        intersections.push({ x: cx + p.x*dpr, y: cy + p.y*dpr, gx, gy });
      }
    }
    // Horizontal-grid roads (constant gy)
    for (let gy = -GRID; gy <= GRID; gy += step) {
      const a = iso(-GRID, gy), b = iso(GRID, gy);
      roads.push({
        ax: cx + a.x*dpr, ay: cy + a.y*dpr,
        bx: cx + b.x*dpr, by: cy + b.y*dpr,
        dir: 'h', gy
      });
    }
    // Vertical-grid roads (constant gx)
    for (let gx = -GRID; gx <= GRID; gx += step) {
      const a = iso(gx, -GRID), b = iso(gx, GRID);
      roads.push({
        ax: cx + a.x*dpr, ay: cy + a.y*dpr,
        bx: cx + b.x*dpr, by: cy + b.y*dpr,
        dir: 'v', gx
      });
    }

    // Mid buildings inside blocks
    for (let gx = -GRID; gx < GRID; gx += step) {
      for (let gy = -GRID; gy < GRID; gy += step) {
        // 1–2 buildings per block
        const n = 1 + (Math.random()<0.55?1:0);
        for (let k=0;k<n;k++){
          const ox = gx + 0.4 + Math.random()*1.2;
          const oy = gy + 0.4 + Math.random()*1.2;
          const p = iso(ox, oy);
          const h = (24 + Math.random()*120) * dpr;
          const footprint = (10 + Math.random()*16) * dpr;
          buildings.push({
            x: cx + p.x*dpr, y: cy + p.y*dpr,
            w: footprint, d: footprint*0.9, h,
            hue: 195 + Math.random()*30,
            windows: 3 + (Math.random()*4|0),
            flicker: Math.random()*10,
            outage: 0, // raised during crisis
            gx: ox, gy: oy,
          });
        }
      }
    }
    buildings.sort((a,b)=>a.y-b.y);

    // Far silhouette skyline
    for (let i=0;i<140;i++){
      const x = Math.random()*W;
      const h = (10 + Math.random()*90) * dpr;
      const w = (12 + Math.random()*40) * dpr;
      farBuildings.push({ x, w, h });
    }

    // Cars travel along roads, direction is fixed per road -> "directional flow"
    for (let i=0;i<160;i++) spawnCar();

    // Atmospheric haze particles
    for (let i=0;i<70;i++){
      haze.push({
        x: Math.random()*W,
        y: H*0.45 + Math.random()*H*0.5,
        r: (40 + Math.random()*120)*dpr,
        vx: (Math.random()*0.2 - 0.1)*dpr,
        a: 0.02 + Math.random()*0.05,
      });
    }
  }

  function spawnCar(road) {
    const r = road || roads[(Math.random()*roads.length)|0];
    const u = Math.random();
    // each road has 2 lanes (opposite directions)
    const lane = Math.random() < 0.5 ? 1 : -1;
    cars.push({
      road: r, u,
      speed: (0.0006 + Math.random()*0.0014) * (lane>0?1:-1),
      lane,
      warm: Math.random()<0.5, // warm = headlights white/yellow, cool = tail red
      size: 1.6 + Math.random()*1.2,
    });
  }

  // ---------- Pre-baked static layers ----------

  function bakeFog() {
    const g = fogLayer.getContext('2d');
    g.clearRect(0,0,W,H);
    // soft horizontal fog band over the city horizon
    const grad = g.createLinearGradient(0, H*0.35, 0, H*0.85);
    grad.addColorStop(0,   'rgba(120,170,210,0.00)');
    grad.addColorStop(0.45,'rgba(120,170,210,0.10)');
    grad.addColorStop(1,   'rgba(10,20,40,0.0)');
    g.fillStyle = grad;
    g.fillRect(0,0,W,H);
  }

  function bakeFar() {
    const g = farLayer.getContext('2d');
    g.clearRect(0,0,W,H);
    // deep sky gradient
    const sky = g.createLinearGradient(0,0,0,H);
    sky.addColorStop(0,    '#03070f');
    sky.addColorStop(0.55, '#061227');
    sky.addColorStop(0.85, '#0a1d3a');
    sky.addColorStop(1,    '#040a18');
    g.fillStyle = sky; g.fillRect(0,0,W,H);

    // stars / satellite dots
    for (let i=0;i<220;i++){
      const x = Math.random()*W, y = Math.random()*H*0.5;
      g.fillStyle = `rgba(180,210,255,${0.15+Math.random()*0.5})`;
      g.fillRect(x,y, Math.random()<0.05?2:1, 1);
    }

    // distant horizon glow
    const glow = g.createRadialGradient(W*0.5, H*0.58, 10, W*0.5, H*0.58, W*0.6);
    glow.addColorStop(0,'rgba(60,160,220,0.35)');
    glow.addColorStop(1,'rgba(60,160,220,0)');
    g.fillStyle = glow; g.fillRect(0,0,W,H);

    // far silhouette skyline (two parallax bands)
    const baseY = H*0.62;
    farBuildings.sort((a,b)=>a.h-b.h);
    for (const b of farBuildings){
      g.fillStyle = `rgba(10,22,42,0.95)`;
      g.fillRect(b.x - b.w/2, baseY - b.h, b.w, b.h);
      // a few lit windows
      for (let i=0;i<3;i++){
        const wx = b.x - b.w/2 + 2 + Math.random()*(b.w-4);
        const wy = baseY - b.h + 6 + Math.random()*(b.h-10);
        g.fillStyle = `rgba(120,200,255,${0.25+Math.random()*0.4})`;
        g.fillRect(wx, wy, 1.5, 1.5);
      }
    }
  }

  function bakeMid() {
    const g = midLayer.getContext('2d');
    g.clearRect(0,0,W,H);

    // grid ground plane darker base
    g.fillStyle = 'rgba(4,10,22,0.55)';
    g.fillRect(0, H*0.4, W, H*0.6);

    // roads — dark asphalt strokes (the glow is rendered live every frame)
    g.strokeStyle = 'rgba(8,14,26,0.95)';
    g.lineWidth = 10*dpr;
    for (const r of roads) {
      g.beginPath();
      g.moveTo(r.ax, r.ay); g.lineTo(r.bx, r.by);
      g.stroke();
    }
    g.strokeStyle = 'rgba(30,55,90,0.55)';
    g.lineWidth = 1*dpr;
    for (const r of roads) {
      g.beginPath();
      g.moveTo(r.ax, r.ay); g.lineTo(r.bx, r.by);
      g.stroke();
    }

    // buildings
    for (const b of buildings) {
      // body
      const grd = g.createLinearGradient(b.x, b.y-b.h, b.x, b.y);
      grd.addColorStop(0, `hsl(${b.hue}, 35%, 14%)`);
      grd.addColorStop(1, `hsl(${b.hue}, 45%, 6%)`);
      g.fillStyle = grd;
      g.fillRect(b.x - b.w/2, b.y - b.h, b.w, b.h);

      // edge highlight
      g.fillStyle = `hsla(${b.hue}, 80%, 60%, 0.18)`;
      g.fillRect(b.x - b.w/2, b.y - b.h, 1*dpr, b.h);

      // roof line
      g.fillStyle = `hsla(${b.hue}, 90%, 65%, 0.45)`;
      g.fillRect(b.x - b.w/2, b.y - b.h - 1, b.w, 1.5*dpr);
    }
  }

  // ---------- Live drawing ----------

  function drawRoadsGlow(c){
    const col = palette();
    // base wide soft glow
    c.lineCap = 'round';
    c.strokeStyle = rgba(col, 0.06 + intensity*0.05);
    c.lineWidth = 14*dpr;
    for (const r of roads){
      c.beginPath(); c.moveTo(r.ax, r.ay); c.lineTo(r.bx, r.by); c.stroke();
    }
    // bright inner line
    c.strokeStyle = rgba(col, 0.25 + intensity*0.25);
    c.lineWidth = 1.4*dpr;
    for (const r of roads){
      c.beginPath(); c.moveTo(r.ax, r.ay); c.lineTo(r.bx, r.by); c.stroke();
    }
  }

  function drawCars(c){
    const col = palette();
    for (const car of cars){
      car.u += car.speed * (1 + intensity*1.4);
      if (car.u > 1) car.u -= 1; else if (car.u < 0) car.u += 1;
      const r = car.road;
      // lane offset perpendicular
      const dx = r.bx - r.ax, dy = r.by - r.ay;
      const len = Math.hypot(dx,dy) || 1;
      const nx = -dy/len, ny = dx/len;
      const off = car.lane * 2.2*dpr;
      const x = r.ax + dx*car.u + nx*off;
      const y = r.ay + dy*car.u + ny*off;

      // motion direction (unit)
      const ux = dx/len, uy = dy/len;
      const sign = car.speed > 0 ? 1 : -1;

      // trail (light streak)
      const trailLen = 28*dpr;
      const tg = c.createLinearGradient(x, y, x - ux*sign*trailLen, y - uy*sign*trailLen);
      if (car.warm) {
        tg.addColorStop(0, 'rgba(255,235,180,0.95)');
        tg.addColorStop(1, 'rgba(255,200,80,0)');
      } else {
        tg.addColorStop(0, rgba(col, 0.95));
        tg.addColorStop(1, rgba(col, 0));
      }
      c.strokeStyle = tg;
      c.lineWidth = car.size*dpr;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x - ux*sign*trailLen, y - uy*sign*trailLen);
      c.stroke();

      // head dot
      c.fillStyle = car.warm ? 'rgba(255,245,210,1)' : rgba(col, 1);
      c.beginPath(); c.arc(x, y, car.size*0.9*dpr, 0, Math.PI*2); c.fill();
    }
  }

  function drawWindows(c){
    const col = palette();
    for (const b of buildings){
      // outage probability rises with intensity
      if (intensity > 0.4 && Math.random() < (intensity-0.4)*0.002) {
        b.outage = Math.min(1, b.outage + 0.4);
      }
      b.outage *= 0.997;

      const flick = Math.sin(t*0.05 + b.flicker) * 0.5 + 0.5;
      const rows = Math.floor(b.h / (6*dpr));
      for (let r=0;r<rows;r++){
        for (let cc=0; cc<b.windows; cc++){
          const wx = b.x - b.w/2 + 2*dpr + cc*(b.w/b.windows);
          const wy = b.y - b.h + 4*dpr + r*6*dpr;
          if (wy > b.y - 3*dpr) continue;
          // outage: most windows dark
          if (Math.random() < 0.05 + b.outage*0.7) continue;
          // crisis tints color
          const warm = Math.random() < 0.55;
          let r2,g2,b2,a2;
          if (warm) { r2=255; g2=220 - intensity*120|0; b2=140 - intensity*100|0; a2=0.55+flick*0.35; }
          else      { r2=col.r; g2=col.g; b2=col.b; a2=0.5+flick*0.4; }
          c.fillStyle = `rgba(${r2},${g2},${b2},${a2})`;
          c.fillRect(wx, wy, 1.6*dpr, 2.2*dpr);
        }
      }
    }
  }

  function drawDataPulses(c){
    // spawn pulses along the AI network (intersections)
    if (Math.random() < 0.15 + intensity*0.25) {
      const a = intersections[(Math.random()*intersections.length)|0];
      // pick a neighbor for a directional pulse
      const b = intersections[(Math.random()*intersections.length)|0];
      if (a && b && a !== b) {
        pulses.push({ ax:a.x, ay:a.y, bx:b.x, by:b.y, life: 0 });
      }
    }
    const col = palette();
    for (let i=pulses.length-1;i>=0;i--){
      const p = pulses[i];
      p.life += 0.02 + intensity*0.02;
      if (p.life >= 1) { pulses.splice(i,1); continue; }
      const x = p.ax + (p.bx-p.ax)*p.life;
      const y = p.ay + (p.by-p.ay)*p.life;
      const tail = 0.18;
      const x2 = p.ax + (p.bx-p.ax)*Math.max(0,p.life-tail);
      const y2 = p.ay + (p.by-p.ay)*Math.max(0,p.life-tail);
      const grd = c.createLinearGradient(x,y,x2,y2);
      grd.addColorStop(0, rgba(col, 0.9));
      grd.addColorStop(1, rgba(col, 0));
      c.strokeStyle = grd;
      c.lineWidth = 1.5*dpr;
      c.beginPath(); c.moveTo(x,y); c.lineTo(x2,y2); c.stroke();
      c.fillStyle = rgba(col, 0.9);
      c.beginPath(); c.arc(x,y,1.6*dpr,0,Math.PI*2); c.fill();
    }
  }

  function drawZones(c){
    // emergency / outage zones — radial flashing patches
    if (intensity > 0.25 && Math.random() < 0.01 + intensity*0.02 && zones.length < 8) {
      const b = buildings[(Math.random()*buildings.length)|0];
      if (b) zones.push({ x:b.x, y:b.y, r: (60+Math.random()*120)*dpr, life: 1 });
    }
    for (let i=zones.length-1;i>=0;i--){
      const z = zones[i];
      z.life -= 0.0035;
      if (z.life <= 0) { zones.splice(i,1); continue; }
      const pulse = 0.5 + Math.sin(t*0.18 + i)*0.5;
      const a = 0.18*z.life + pulse*0.12*z.life;
      const grd = c.createRadialGradient(z.x, z.y, 4, z.x, z.y, z.r);
      grd.addColorStop(0, `rgba(255,70,80,${a})`);
      grd.addColorStop(1, 'rgba(255,70,80,0)');
      c.fillStyle = grd;
      c.beginPath(); c.arc(z.x, z.y, z.r, 0, Math.PI*2); c.fill();
      // ring
      c.strokeStyle = `rgba(255,90,100,${0.5*z.life})`;
      c.lineWidth = 1.2*dpr;
      c.beginPath(); c.arc(z.x, z.y, z.r*(1-z.life), 0, Math.PI*2); c.stroke();
    }
  }

  function drawHaze(c){
    for (const h of haze){
      h.x += h.vx;
      if (h.x < -h.r) h.x = W + h.r; else if (h.x > W + h.r) h.x = -h.r;
      const grd = c.createRadialGradient(h.x, h.y, 0, h.x, h.y, h.r);
      grd.addColorStop(0, `rgba(120,170,210,${h.a*(0.7+intensity*0.6)})`);
      grd.addColorStop(1, 'rgba(120,170,210,0)');
      c.fillStyle = grd;
      c.beginPath(); c.arc(h.x, h.y, h.r, 0, Math.PI*2); c.fill();
    }
  }

  function drawAmbient(c){
    // large soft ambient lights from the city core
    const col = palette();
    const cx = W*0.5, cy = H*0.6;
    const g = c.createRadialGradient(cx, cy, 20, cx, cy, Math.max(W,H)*0.55);
    g.addColorStop(0, rgba(col, 0.18 + intensity*0.15));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(0,0,W,H);
  }

  function drawHUDOverlay(c){
    // Holographic frame edges (subtle vignette + corner brackets)
    const col = palette();
    // vignette
    const vg = c.createRadialGradient(W/2,H/2,Math.min(W,H)*0.25,W/2,H/2,Math.max(W,H)*0.75);
    vg.addColorStop(0,'rgba(0,0,0,0)');
    vg.addColorStop(1, intensity>0.5
      ? `rgba(120,0,20,${0.35+(intensity-0.5)*0.7})`
      : `rgba(0,10,20,0.55)`);
    c.fillStyle = vg; c.fillRect(0,0,W,H);

    // scanline shimmer
    c.fillStyle = 'rgba(120,200,255,0.025)';
    const sy = (t*1.6) % H;
    c.fillRect(0, sy, W, 2*dpr);

    // hologram grid edges
    c.strokeStyle = rgba(col, 0.35);
    c.lineWidth = 1*dpr;
    const m = 18*dpr, L = 60*dpr;
    // four corners brackets
    [[m,m,1,1],[W-m,m,-1,1],[m,H-m,1,-1],[W-m,H-m,-1,-1]].forEach(([x,y,sx,sy2])=>{
      c.beginPath();
      c.moveTo(x, y+L*sy2); c.lineTo(x, y); c.lineTo(x+L*sx, y);
      c.stroke();
    });

    // top + bottom data bars (thin holographic strips)
    c.fillStyle = rgba(col, 0.08);
    c.fillRect(0, 0, W, 2*dpr);
    c.fillRect(0, H-2*dpr, W, 2*dpr);
  }

  function frame() {
    if (!running && !idleMode) return;
    t++;
    // parallax follow mouse with easing
    parX += ((mouseX - innerWidth/2)*0.02 - parX) * 0.05;
    parY += ((mouseY - innerHeight/2)*0.02 - parY) * 0.05;

    ctx.setTransform(1,0,0,1,0,0);
    ctx.clearRect(0,0,W,H);

    // FAR layer (slow parallax)
    ctx.drawImage(farLayer, -parX*0.6*dpr, -parY*0.4*dpr);
    // ambient color wash
    drawAmbient(ctx);
    // MID layer (city baked)
    ctx.drawImage(midLayer, -parX*1.4*dpr, -parY*0.9*dpr);

    // Live FX in mid space (apply same parallax)
    ctx.save();
    ctx.translate(-parX*1.4*dpr, -parY*0.9*dpr);
    drawRoadsGlow(ctx);
    drawWindows(ctx);
    drawCars(ctx);
    drawDataPulses(ctx);
    drawZones(ctx);
    ctx.restore();

    // Atmospheric fog & haze (foreground)
    ctx.drawImage(fogLayer, 0, 0);
    drawHaze(ctx);

    // HUD overlay
    drawHUDOverlay(ctx);

    requestAnimationFrame(frame);
  }

  let idleMode = true;
  function startIdle(){ if (!running) requestAnimationFrame(frame); }

  // Public API ---------------------------------
  window.City = {
    start() {
      if (running) return;
      running = true;
      idleMode = false;
      requestAnimationFrame(frame);
    },
    stop() { running = false; idleMode = true; startIdle(); },
    setIntensity(v) { intensity = Math.max(0, Math.min(1, v||0)); },
    pulse() {
      // trigger a strong emergency zone where the user can see it
      zones.push({
        x: W*0.3 + Math.random()*W*0.4,
        y: H*0.45 + Math.random()*H*0.3,
        r: 160*dpr, life: 1
      });
    }
  };

  addEventListener('resize', resize);
  addEventListener('mousemove', e => { mouseX = e.clientX; mouseY = e.clientY; });
  resize();
  startIdle();
})();
