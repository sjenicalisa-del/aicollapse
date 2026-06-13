// AI Collapse — client game-loop bootstrap.
// FIXED: Begin Simulation now starts the entire simulation, not only the siren.
//
// Coordinated boot order (see bootSimulation):
//   1. siren            (audio)
//   2. fade intro       (UI transition)
//   3. POST /api/start  (server timer + crisis engine)
//   4. start polling    (drives meters, timer, ticker, events, alerts)
//   5. start city anim  (canvas)
//   6. wire decisions   (UI alerts system online)

const DECISION_KEYS = ['reroute_power','shutdown_ai','deploy_responders',
                       'public_broadcast','request_federal','do_nothing'];

const els = {
  intro:    document.getElementById('intro'),
  begin:    document.getElementById('begin-btn'),
  timer:    document.getElementById('timer'),
  event:    document.getElementById('event-card'),
  evTitle:  document.getElementById('ev-title'),
  evDesc:   document.getElementById('ev-desc'),
  evDecs:   document.getElementById('ev-decisions'),
  log:      document.getElementById('log'),
  ach:      document.getElementById('achievements'),
  ticker:   document.getElementById('ticker'),
  toasts:   document.getElementById('toasts'),
  end:      document.getElementById('end'),
  endTitle: document.getElementById('end-title'),
  endSub:   document.getElementById('end-sub'),
  endScore: document.getElementById('end-score'),
  score:    document.getElementById('m-score'),
};

const sim = {
  pollTimer: null,
  lastEventId: null,
  lastTickerLen: 0,
  lastAchCount: 0,
  decisions: {},
  running: false,
};

// -- helpers ---------------------------------------------------------------
function fmt(sec){const m=String(Math.floor(sec/60)).padStart(2,'0');
  const s=String(sec%60).padStart(2,'0');return `${m}:${s}`}
function toast(msg, kind='info'){
  const t=document.createElement('div');t.className=`toast ${kind}`;t.textContent=msg;
  els.toasts.appendChild(t);setTimeout(()=>t.remove(),4200);
}
function setMeter(id, v){
  document.getElementById('m-'+id).textContent = v;
  document.getElementById('f-'+id).style.width = v + '%';
}

// -- system: render server state ------------------------------------------
function applyState(s){
  // 1. countdown timer
  els.timer.textContent = fmt(s.remaining);
  els.timer.classList.toggle('warn', s.remaining < 180 && s.remaining >= 60);
  els.timer.classList.toggle('danger', s.remaining < 60);

  // 2. dashboard meters
  setMeter('trust', s.meters.trust);
  setMeter('panic', s.meters.panic);
  setMeter('economy', s.meters.economy);
  setMeter('safety', s.meters.safety);
  setMeter('infra', s.meters.infrastructure);
  els.score.textContent = s.score;

  // 3. city animation intensity follows panic
  if (window.City) window.City.setIntensity(s.meters.panic / 100);
  document.body.classList.toggle('emergency', s.meters.panic > 65);

  // 4. news ticker
  if (s.ticker.length !== sim.lastTickerLen) {
    els.ticker.textContent = s.ticker.slice().reverse().join('   •   ');
    sim.lastTickerLen = s.ticker.length;
  }

  // 5. command log
  els.log.innerHTML = s.ticker.slice(-12).reverse()
    .map(l => `<div>${l}</div>`).join('');

  // 6. achievements
  if (s.achievements.length !== sim.lastAchCount) {
    sim.lastAchCount = s.achievements.length;
    els.ach.innerHTML = s.achievements.length
      ? s.achievements.map(a=>`<div>🏆 ${a}</div>`).join('')
      : '<em style="color:var(--muted)">none yet</em>';
    if (s.achievements.length) Audio2.alert();
  }

  // 7. active crisis event (alerts + decision UI)
  if (s.active_event && s.active_event.id !== sim.lastEventId){
    sim.lastEventId = s.active_event.id;
    showEvent(s.active_event);
    Audio2.siren(1);
    if (window.City) window.City.pulse();
    toast('NEW CRISIS: ' + s.active_event.title, 'danger');
  } else if (!s.active_event && sim.lastEventId){
    sim.lastEventId = null;
    els.event.classList.add('hidden');
  }

  // 8. end of simulation
  if (s.ended && sim.running) endSimulation(s);
}

function showEvent(ev){
  els.evTitle.textContent = ev.title;
  els.evDesc.textContent = ev.desc;
  els.evDecs.innerHTML = '';
  for (const key of DECISION_KEYS){
    const meta = sim.decisions[key]; if (!meta) continue;
    const b = document.createElement('button');
    b.textContent = '▸ ' + meta.label;
    b.onclick = () => decide(key);
    els.evDecs.appendChild(b);
  }
  els.event.classList.remove('hidden');
}

async function decide(key){
  els.event.classList.add('hidden');
  Audio2.alert();
  try {
    const r = await fetch('/api/decide', {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify({decision: key})
    });
    if (r.ok) applyState(await r.json());
  } catch(e){ toast('Network error', 'danger'); }
}

async function poll(){
  try {
    const r = await fetch('/api/state');
    if (r.ok) applyState(await r.json());
  } catch(e){ /* swallow transient errors */ }
}

function endSimulation(s){
  sim.running = false;
  clearInterval(sim.pollTimer); sim.pollTimer = null;
  const victory = s.score >= 280;
  els.end.classList.add('show', victory ? 'victory' : 'collapse');
  els.endTitle.textContent = victory ? 'CITY STABILIZED' :
    (s.score >= 180 ? 'PARTIAL RECOVERY' : 'CITY COLLAPSE');
  els.endSub.textContent = s.outcome;
  els.endScore.textContent = s.score;
  victory ? Audio2.victory() : Audio2.collapse();
}

// -- THE FIX: coordinated boot -------------------------------------------
async function bootSimulation(){
  if (sim.running) return;
  els.begin.disabled = true;
  els.begin.textContent = 'BOOTING…';

  // 1. audio — siren + unlock audio context on user gesture
  try { Audio2.ctx(); Audio2.siren(2); } catch(e){}

  // 2. fade intro
  els.intro.classList.add('hide');
  setTimeout(() => els.intro.remove(), 900);

  // 3. start city animation engine
  if (window.City) window.City.start();

  // 4. load decisions metadata (for the alerts/decision UI)
  try {
    const r = await fetch('/api/decisions');
    if (r.ok) sim.decisions = await r.json();
  } catch(e){}

  // 5. start server-side: countdown + crisis event timeline + meters
  try {
    const r = await fetch('/api/start', {method:'POST'});
    if (!r.ok) throw new Error('start failed');
    applyState(await r.json());
  } catch(e){
    toast('Could not reach server. Retrying…', 'danger');
  }

  // 6. start client polling — drives timer/meters/ticker/events/alerts
  sim.running = true;
  sim.pollTimer = setInterval(poll, 1000);

  toast('Simulation online. Good luck, Mayor.', 'warn');
}

// -- wire up --------------------------------------------------------------
window.addEventListener('DOMContentLoaded', () => {
  els.begin.addEventListener('click', bootSimulation, { once: true });
  // keyboard shortcut: spacebar from intro
  window.addEventListener('keydown', e => {
    if (e.code === 'Space' && !sim.running && document.body.contains(els.intro)) {
      e.preventDefault(); bootSimulation();
    }
  });
});
