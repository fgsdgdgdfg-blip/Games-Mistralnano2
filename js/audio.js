/* ============================================================
   Хроніки Згаслого Ліхтаря — js/audio.js
   Процедурний синтезатор звуків на Web Audio API.
   Жодних зовнішніх аудіофайлів.
   ============================================================ */

const GameAudio = (() => {
  let ctx = null;
  let masterGain = null;
  let enabled = true;

  function ensureContext() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { enabled = false; return null; }
    ctx = new AC();
    masterGain = ctx.createGain();
    masterGain.gain.value = 0.22;
    masterGain.connect(ctx.destination);
    return ctx;
  }

  function resume() {
    const c = ensureContext();
    if (c && c.state === "suspended") c.resume();
  }

  function tone(freq, duration, type = "sine", volume = 0.5, slideTo = null, delay = 0) {
    if (!enabled) return;
    const c = ensureContext();
    if (!c) return;
    const t0 = c.currentTime + delay;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + duration);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(volume, t0 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(t0);
    osc.stop(t0 + duration + 0.05);
  }

  function noise(duration, volume = 0.3, filterFreq = 800, delay = 0) {
    if (!enabled) return;
    const c = ensureContext();
    if (!c) return;
    const t0 = c.currentTime + delay;
    const bufferSize = Math.floor(c.sampleRate * duration);
    const buffer = c.createBuffer(1, bufferSize, c.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }
    const src = c.createBufferSource();
    src.buffer = buffer;
    const filter = c.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = filterFreq;
    const gain = c.createGain();
    gain.gain.setValueAtTime(volume, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(masterGain);
    src.start(t0);
  }

  return {
    resume,

    /* Дзвін піднятого кристала — висхідний арпеджіо */
    crystalChime() {
      resume();
      tone(523.25, 0.35, "sine", 0.5);
      tone(659.25, 0.35, "sine", 0.45, null, 0.09);
      tone(783.99, 0.5, "sine", 0.5, null, 0.18);
      tone(1046.5, 0.7, "triangle", 0.35, null, 0.28);
    },

    /* Спалах світла — різкий висхідний свіст + дзвін */
    lightFlash() {
      resume();
      tone(220, 0.4, "sawtooth", 0.25, 880);
      tone(1318.5, 0.6, "sine", 0.3, null, 0.05);
      noise(0.25, 0.15, 3000);
    },

    /* Гул Тіней — низький тремтливий бас */
    shadowHum() {
      resume();
      tone(55, 1.2, "sawtooth", 0.18, 41);
      tone(58, 1.2, "sawtooth", 0.14, 43, 0.05);
    },

    /* Удар по серцю — глухий удар */
    hurt() {
      resume();
      tone(140, 0.25, "square", 0.4, 55);
      noise(0.18, 0.3, 400);
    },

    /* Світлячок — м'який блип */
    firefly() {
      resume();
      tone(880, 0.15, "sine", 0.25, 1320);
    },

    /* Перехід між секторами — повітряний свіст */
    whoosh() {
      resume();
      noise(0.5, 0.2, 1200);
      tone(330, 0.4, "sine", 0.15, 165);
    },

    /* Фінальний салют — фанфари */
    fanfare() {
      resume();
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      notes.forEach((f, i) => tone(f, 0.6, "triangle", 0.4, null, i * 0.14));
      tone(1567.98, 1.2, "sine", 0.35, null, 0.75);
      noise(0.8, 0.12, 5000, 0.75);
    },

    /* Натискання кнопки / діалог */
    blip() {
      resume();
      tone(660, 0.08, "square", 0.12);
    },
  };
})();
