// Tiny WebAudio engine — siren / alert / victory / collapse. No assets.
(() => {
  let ctx = null;
  function ac() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  function tone({freq=440, dur=0.4, type='sine', gain=0.15, slideTo=null}) {
    const a = ac();
    const o = a.createOscillator(); const g = a.createGain();
    o.type = type; o.frequency.value = freq;
    if (slideTo) o.frequency.linearRampToValueAtTime(slideTo, a.currentTime + dur);
    g.gain.value = 0;
    g.gain.linearRampToValueAtTime(gain, a.currentTime + 0.02);
    g.gain.linearRampToValueAtTime(0, a.currentTime + dur);
    o.connect(g).connect(a.destination);
    o.start(); o.stop(a.currentTime + dur);
  }
  function siren(times=3) {
    for (let i = 0; i < times; i++) {
      setTimeout(() => tone({freq:520,slideTo:880,dur:0.55,type:'sawtooth',gain:0.18}), i*600);
      setTimeout(() => tone({freq:880,slideTo:520,dur:0.55,type:'sawtooth',gain:0.18}), i*600+300);
    }
  }
  function alert(){ tone({freq:1100,dur:0.18,type:'square',gain:0.12});
    setTimeout(()=>tone({freq:880,dur:0.18,type:'square',gain:0.12}),180); }
  function victory(){
    [523,659,784,1047].forEach((f,i)=>setTimeout(()=>tone({freq:f,dur:0.35,type:'triangle',gain:0.18}),i*180));
  }
  function collapse(){
    tone({freq:200,slideTo:60,dur:1.6,type:'sawtooth',gain:0.22});
    setTimeout(()=>tone({freq:80,slideTo:40,dur:1.4,type:'square',gain:0.18}),300);
  }
  window.Audio2 = { siren, alert, victory, collapse, ctx: ac };
})();
