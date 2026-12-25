// Offline renders of the synthesised sounds through the game's own mix (sfx.js: the groups, the limiter, the soft
// clip), one OfflineAudioContext each (4.5 s, the sound at 0.2 s), and a pile-up of the loudest at once.
//
//   node tools/harness/run.mjs tools/harness/scenarios/audio.mjs <out>
//
// Per sound: peak and the loudest 50 ms RMS (dBFS), maxJump (the largest sample-to-sample step: an impact's crack is
// a big one by design; a jump where the sound starts or stops softly is a click), when the last audible sample is
// and the last sample's value (endAbs: 0 = it ends silent). Ends `AUDIO: peak <worst> dBFS ...`.
export default async function ({ page, log }) {
  const res = await page.evaluate(async () => {
    const { Sfx } = await import('/src/audio/sfx.js');
    const SR = 48000;
    const P = { x: 0.3, y: 1.0, z: -0.6 }, FAR = { x: 30, y: 1, z: -40 };
    const cases = {
      bat_sweet: (S) => S.batCrack(1, 38, false, P),
      bat_mistimed: (S) => S.batCrack(0.3, 25, false, P),
      edge: (S) => S.batCrack(0.6, 30, true, P),
      bounce_pitch: (S) => S.bounce(28, 'pitch', { x: 0, y: 0, z: -4 }),
      stumps: (S) => S.stumps({ x: 0, y: 0.5, z: 0 }, 30, true),
      gloves: (S) => S.gloves({ x: 0, y: 1, z: 1.5 }, 30),
      pad: (S) => S.pad(P, 30),
      boards: (S) => S.boards(FAR, 20),
      footstep: (S) => S.footstep({ x: 0, y: 0, z: -15 }, 'pitch', 1),
      dive: (S) => S.dive({ x: 5, y: 0, z: -10 }),
      grunt: (S) => S.grunt({ x: 0, y: 1.8, z: -18 }, 1),
      whoosh: (S) => S.whoosh(35, P),
      machine: (S) => S.machineThunk({ x: 0, y: 1.5, z: -18 }),
      beep: (S) => S.beep(1),
      ui_click: (S) => S.ui('click'),
      sting_win: (S) => S.sting('win'),
      sting_menu: (S) => S.sting('menu'),
      heartbeat: (S) => S.heartbeat(1),
      firework_up: (S) => S.firework({ x: 40, y: 28, z: -110 }, false),
      firework: (S) => S.firework({ x: 40, y: 70, z: -110 }, true, true),
      cheer: (S) => S.cheer(1),
      groan: (S) => S.groan(),
      pileup: (S) => { S.batCrack(1, 40, false, P); S.stumps({ x: 0, y: 0.5, z: 0 }, 30, true); S.cheer(1.2); S.sting('win'); S.gloves({ x: 0, y: 1, z: 1.5 }, 30); S.cheer(1.2); },
    };
    const out = {};
    for (const [name, fn] of Object.entries(cases)) {
      const ctx = new OfflineAudioContext(2, Math.round(SR * 4.5), SR);
      const S = new Sfx(); S.init(ctx);
      S.listen({ x: 0, y: 1.6, z: 0 }, { x: 0, y: 0, z: 0, w: 1 });
      ctx.suspend(0.2).then(() => { try { fn(S); } catch (e) { out[name] = { err: String(e) }; } ctx.resume(); });
      const buf = await ctx.startRendering();
      let peak = 0, sum = 0, n = 0, click = 0, clickAt = -1, last = 0, endAbs = 0;
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        // the sound's own motion: the 99.9th percentile of |dx| over the loud part
        const dx = [];
        for (let i = 1; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; sum += d[i] * d[i]; n++; if (a > 1e-4) last = i; dx.push(Math.abs(d[i] - d[i - 1])); }
        const sorted = dx.slice().sort((a, b) => a - b), p999 = sorted[Math.floor(sorted.length * 0.999)] || 0, mx = sorted[sorted.length - 1];
        if (mx > click) { click = mx; clickAt = dx.indexOf(mx) / SR; }
        out[name] = { ...(out[name] || {}), ['p999_' + ch]: +p999.toFixed(4) };
        endAbs = Math.max(endAbs, Math.abs(d[d.length - 1]));
      }
      // loudest 50 ms RMS
      const d0 = buf.getChannelData(0), d1 = buf.getChannelData(1), W = SR * 0.05; let best = 0;
      for (let i = 0; i + W < d0.length; i += W / 2) { let s = 0; for (let k = i; k < i + W; k++) s += (d0[k] * d0[k] + d1[k] * d1[k]) / 2; best = Math.max(best, Math.sqrt(s / W)); }
      const dB = (x) => x > 0 ? +(20 * Math.log10(x)).toFixed(1) : -999;
      out[name] = { ...out[name], peak: dB(peak), rms50: dB(best), maxJump: +click.toFixed(4), jumpAt: +clickAt.toFixed(3), lastSound: +(last / SR).toFixed(2), endAbs };
    }
    return out;
  });
  for (const [k, v] of Object.entries(res)) log(k.padEnd(14), JSON.stringify(v));
  const worst = Math.max(...Object.values(res).map((v) => v.peak ?? -999)), open = Object.entries(res).filter(([, v]) => v.endAbs > 1e-3).map(([k]) => k);
  log(`AUDIO: peak ${worst} dBFS (pile-up ${res.pileup.peak}), sounds ending unsilenced: ${open.length ? open.join(',') : 'none'}`);
}
