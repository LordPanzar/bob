// Snakker med Bob over Bluetooth (Pybricks-protokollen). Samme program og kommandoer som på PC-en.
(function () {
  const U = n => 'c5f5000' + n + '-8280-46da-89f4-6d8051e4aeef';
  const KJORER = 1 << 6;
  const pause = ms => new Promise(r => setTimeout(r, ms));

  class Bob {
    constructor(paaMistet) {
      this.paaMistet = paaMistet; this.enhet = null; this.klar = false; this.ko = Promise.resolve();
      this.nr = 0; this.venter = new Map(); this.tekst = ''; this.dekoder = new TextDecoder();
      this.kjorer = false; this.plass = 0; this.klarSvar = null;
    }
    // Telefonen tåler bare én Bluetooth-skriving om gangen
    skriv(byte) {
      const jobb = this.ko.then(() => this.kanal.writeValueWithResponse(Uint8Array.from(byte)));
      this.ko = jobb.catch(() => {});
      return jobb;
    }
    async velg() {
      this.enhet = await navigator.bluetooth.requestDevice({ filters: [{ services: [U(1)] }] });
      this.enhet.addEventListener('gattserverdisconnected', () => this.mistet());
    }
    async koble(fremdrift) {
      if (!this.enhet) await this.velg();
      fremdrift(0.02);
      const tjeneste = await (await this.enhet.gatt.connect()).getPrimaryService(U(1));
      this.kanal = await tjeneste.getCharacteristic(U(2));
      const evne = await (await tjeneste.getCharacteristic(U(3))).readValue();
      const maks = evne.getUint16(0, true), plassTil = evne.getUint32(6, true), plasser = evne.byteLength > 10 ? evne.getUint8(10) : 0;
      if (this.lytter) this.kanal.removeEventListener('characteristicvaluechanged', this.lytter);
      this.lytter = e => this.motta(e.target.value);
      this.kanal.addEventListener('characteristicvaluechanged', this.lytter);
      await this.kanal.startNotifications();
      await this.skriv([0]);                       // stopp det som eventuelt kjører
      for (let i = 0; i < 20 && this.kjorer; i++) await pause(50);
      const p = Uint8Array.from(atob(window.PROGRAM), c => c.charCodeAt(0));
      if (p.length > plassTil) throw new Error('Programmet er for stort for huben.');
      const tall = n => [n & 255, n >> 8 & 255, n >> 16 & 255, n >>> 24];
      // Huben avbryter hvis overføringen stopper opp i ett sekund, så prøv flere ganger
      for (let forsok = 1; ; forsok++) {
        try {
          await this.skriv([3, ...tall(0)]);
          for (let i = 0; i < p.length; i += maks - 5) {
            await this.skriv([4, ...tall(i), ...p.subarray(i, i + maks - 5)]);
            fremdrift(0.05 + 0.9 * i / p.length);
          }
          await this.skriv([3, ...tall(p.length)]);
          break;
        } catch (e) {
          if (forsok === 4 || !this.enhet.gatt.connected) throw e;
          await pause(1500);
        }
      }
      this.tekst = '';
      const klar = new Promise((ja, nei) => { this.klarSvar = ja; setTimeout(() => nei(new Error('Bob startet ikke. Slå ham av og på, og prøv igjen.')), 15000); });
      await this.skriv(plasser ? [1, this.plass] : [1]);
      this.deler = await klar;
      this.klar = true; fremdrift(1);
      clearInterval(this.puls); this.puls = setInterval(() => { if (this.klar && !this.venter.size) this.send('ping').catch(() => {}); }, 12000);
      return this.deler;
    }
    motta(v) {
      if (v.getUint8(0) === 0) {
        const naa = !!(v.getUint32(1, true) & KJORER);
        if (v.byteLength > 6) this.plass = v.getUint8(6);
        const stoppet = this.kjorer && !naa; this.kjorer = naa;
        if (stoppet && this.klar) this.mistet();
        return;
      }
      if (v.getUint8(0) !== 1) return;
      this.tekst += this.dekoder.decode(new Uint8Array(v.buffer, v.byteOffset + 1, v.byteLength - 1), { stream: true });
      let i;
      while ((i = this.tekst.indexOf('\n')) >= 0) { const l = this.tekst.slice(0, i).trim(); this.tekst = this.tekst.slice(i + 1); if (l) this.linje(l); }
    }
    linje(l) {
      if (l.startsWith('KLAR')) { if (this.klarSvar) this.klarSvar(l.slice(5)); return; }
      const [nr, status, ...rest] = l.split(' '), v = this.venter.get(nr);
      if (!v) return;
      this.venter.delete(nr); clearTimeout(v.tid);
      if (status === 'OK') v.ja(Object.fromEntries(rest.filter(x => x.includes('=')).map(x => x.split('=')))); else v.nei(new Error('Bob skjønte ikke det.'));
    }
    async send(kommando) {
      if (!this.klar) throw new Error('Bob er ikke koblet til.');
      const nr = String(++this.nr), linje = new TextEncoder().encode(nr + ' ' + kommando + '\n');
      const svar = new Promise((ja, nei) => this.venter.set(nr, { ja, nei, tid: setTimeout(() => { this.venter.delete(nr); nei(new Error('Bob svarte ikke.')); }, 20000) }));
      svar.catch(() => {});
      await this.skriv([6, ...linje]);
      return svar;
    }
    stopp() { return this.klar ? this.skriv([6, 33, 10]) : Promise.resolve(); }  // "!" går forbi køen i Bob
    mistet() {
      if (!this.klar) return;
      this.klar = false; clearInterval(this.puls);
      this.venter.forEach(v => { clearTimeout(v.tid); v.nei(new Error('Mistet kontakten med Bob.')); }); this.venter.clear();
      this.paaMistet();
    }
    async slipp() {
      this.klar = false; clearInterval(this.puls);
      try { await this.skriv([0]); } catch (e) { /* alt borte */ }
      if (this.enhet && this.enhet.gatt.connected) this.enhet.gatt.disconnect();
    }
  }
  window.Bob = Bob;
})();
