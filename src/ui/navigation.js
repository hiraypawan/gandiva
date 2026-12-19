// DOM-only navigation. The networking module and CDN are loaded on demand.
// The in-game controls live behind ONE small "Menu" button with a dropdown so
// nothing covers the astra hotbar on phones.
export function installNavigation({ arena: a, screens, input, audio, exit }) {
  const style = document.createElement('style');
  style.textContent = `
    .game-nav{position:fixed;z-index:70;top:calc(8px + env(safe-area-inset-top));right:calc(8px + env(safe-area-inset-right));display:flex;flex-direction:column;align-items:flex-end;gap:6px}
    .game-nav button,.online-panel button{min-width:44px;min-height:44px;touch-action:manipulation}
    .game-nav-toggle{display:flex;align-items:center;gap:7px;padding:0 13px;font:700 12px system-ui;letter-spacing:.1em;background:#21180eee;color:#fff1cc;border:1px solid #b99a59;border-radius:10px;cursor:pointer}
    .game-nav-toggle[hidden]{display:none}
    .game-nav-toggle[aria-expanded="true"]{background:#3b2a14ee}
    .game-nav-toggle .bars{font-size:15px;line-height:1}
    .game-nav-menu{display:flex;flex-direction:column;gap:4px;min-width:186px;max-width:calc(100vw - 24px);padding:6px;background:#171006f4;border:1px solid #b99a5988;border-radius:12px;box-shadow:0 12px 30px #000c}
    .game-nav-menu[hidden]{display:none}
    .game-nav-menu button{padding:10px 12px;font:600 13px system-ui;text-align:left;background:transparent;color:#fff1cc;border:1px solid transparent;border-radius:8px;cursor:pointer}
    .game-nav-menu button:hover,.game-nav-menu button:active{background:#2a1f10;border-color:#b99a5955}
    .game-nav-menu button[hidden]{display:none}
    .game-nav-menu hr{margin:2px 4px;border:0;border-top:1px solid #b99a5944}
    .net-status{position:fixed;z-index:64;top:calc(60px + env(safe-area-inset-top));right:calc(12px + env(safe-area-inset-right));max-width:70%;color:#fff1cc;background:#171006df;padding:6px 10px;font:12px/1.4 system-ui;pointer-events:none}
    /* keep the enemy roster clear of the MENU button */
    .hud-roster{top:calc(64px + env(safe-area-inset-top))}
    .online-panel{max-width:580px;width:100%;font:16px/1.5 system-ui;color:#fff1cc}
    .online-panel input{box-sizing:border-box;display:block;width:100%;min-height:46px;font:16px system-ui;margin:12px 0;padding:10px;background:#171006;color:#fff1cc;border:1px solid #b99a59}
    .screen{box-sizing:border-box;overflow:auto;overscroll-behavior:contain;padding:calc(76px + env(safe-area-inset-top)) calc(20px + env(safe-area-inset-right)) calc(30px + env(safe-area-inset-bottom)) calc(20px + env(safe-area-inset-left))}
    .screen.title{padding-top:calc(38px + env(safe-area-inset-top));padding-bottom:calc(24px + env(safe-area-inset-bottom))}
    .screen button{min-height:44px;touch-action:manipulation}

  `;
  document.head.appendChild(style);
  const nav = document.createElement('nav'); nav.className = 'game-nav'; nav.setAttribute('aria-label', 'Game menu');
  const status = document.createElement('div'); status.className = 'net-status'; status.setAttribute('role', 'status'); status.hidden = true;
  const toggle = document.createElement('button');
  toggle.type = 'button'; toggle.className = 'game-nav-toggle';
  toggle.setAttribute('aria-haspopup', 'true'); toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-label', 'Game menu');
  toggle.innerHTML = '<span class="bars" aria-hidden="true">&#9776;</span><span>MENU</span>';
  const menu = document.createElement('div'); menu.className = 'game-nav-menu'; menu.hidden = true; menu.setAttribute('role', 'menu');
  nav.append(toggle, menu);
  document.body.append(nav, status);

  const closeMenu = () => { if (!menu.hidden) { menu.hidden = true; toggle.setAttribute('aria-expanded', 'false'); } };
  const item = (label, action) => {
    const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'menuitem'); b.textContent = label;
    b.onclick = () => { closeMenu(); action(); };
    menu.append(b);
    return b;
  };
  const pause = item('Pause', () => a.state === 'pause' ? a.resume() : a.pause());
  const practice = item('Practice mode', () => { if (a.state === 'fight' && !a.online) a.setPeaceful(!a.peaceful); });
  const mute = item('Mute sound', () => { audio.setMuted(!audio.muted); });
  const divider = document.createElement('hr'); menu.append(divider);
  const back = item('Main Menu', () => screens.onMenu());
  item('Exit Game', exit);
  toggle.onclick = (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; toggle.setAttribute('aria-expanded', String(!menu.hidden)); };
  const onDown = (e) => { if (!menu.hidden && !nav.contains(e.target)) closeMenu(); };
  document.addEventListener('pointerdown', onDown, true);

  let generation = 0;
  const setStatus = text => { status.textContent = text; status.hidden = !text; const p = screens.container.querySelector('[data-status]'); if (p) p.textContent = text; };
  const previousMenu = screens.onMenu;
  screens.onMenu = () => { generation++; setStatus(''); closeMenu(); previousMenu?.(); };
  async function lobby(initial = '', message = '', autostart = false) {
    a.toTitle(); const token = ++generation; status.hidden = true;
    screens.state = 'online';
    const screen = screens._screen(`<section class="online-panel"><h1 style="font-size:32px">ONLINE ASTRA DUEL</h1><p>Two players, direct WebRTC. All twelve astras, the gada and the field are live. Pick an astra with 1–= and cast with left mouse; first warrior to fall loses.</p><button data-host>HOST A ROOM</button><label>Room code<input data-code maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="8-letter room code"></label><button data-join>JOIN ROOM</button><p data-status role="status">Host a room or enter an invitation code.</p><label data-share hidden>Share this join link<input data-link readonly aria-label="Join link"><button data-copy>COPY LINK</button></label><p>Strict NAT/mobile networks may need TURN and can fail to connect. Try Wi-Fi or another network. Keep both tabs visible.</p><button data-back>BACK TO MAIN MENU</button></section>`);
    if (message) setStatus(message);
    const codeInput = screen.querySelector('[data-code]'); codeInput.value = initial;
    const hostButton = screen.querySelector('[data-host]'), joinButton = screen.querySelector('[data-join]');
    screen.querySelector('[data-back]').onclick = () => screens.onMenu();
    const connect = async host => {
      let code = codeInput.value.trim().toUpperCase();
      if (host) { const bytes = crypto.getRandomValues(new Uint8Array(8)); code = Array.from(bytes, x => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[x % 32]).join(''); }
      if (!/^[A-HJ-NP-Z2-9]{8}$/.test(code)) { setStatus('Enter the complete 8-character room code.'); return; }
      hostButton.disabled = joinButton.disabled = true; codeInput.value = code;
      const url = new URL(location.href); url.searchParams.set('room', code); url.hash = '';
      screen.querySelector('[data-share]').hidden = false;
      const link = screen.querySelector('[data-link]'); link.value = url.href;
      screen.querySelector('[data-copy]').onclick = async () => {
        try { await navigator.clipboard.writeText(link.value); setStatus('Join link copied. Waiting for opponent…'); }
        catch { link.focus(); link.select(); setStatus('Select and copy the join link above.'); }
      };
      try {
        audio.init(); audio.resume();
        const { OnlineDuel } = await import('../net/duel.js');
        if (token !== generation) return;
        const duel = new OnlineDuel(a, setStatus); a.online = duel;
        // A dropped peer closes the session; let the lobby be used again.
        duel.onClosed = () => { hostButton.disabled = joinButton.disabled = false; };
        await duel.connect(code, host);
      } catch (err) {
        if (token !== generation) return;
        const unreachable = err?.message === 'signaling-unreachable';
        a.online?.leave(); a.online = null;
        setStatus(unreachable
          ? 'No signaling relay could be reached (Nostr / MQTT / BitTorrent all blocked). Try another network or Wi-Fi, then host again.'
          : 'Could not connect to signaling. Check the network and try again.');
        hostButton.disabled = joinButton.disabled = false;
        console.warn('[online] connection failed', err?.name || 'error');
      }
    };
    hostButton.onclick = () => connect(true); joinButton.onclick = () => connect(false);
    codeInput.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); connect(false); } };
    codeInput.oninput = () => { const up = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (up !== codeInput.value) codeInput.value = up; };
    // opened from an invitation link (?room=CODE): join on its own after a beat
    if (autostart && /^[A-HJ-NP-Z2-9]{8}$/.test(initial)) {
      setStatus(`Joining room ${initial}…`);
      setTimeout(() => { if (token === generation) connect(false); }, 600);
    }
  }
  const previousStart = screens.onStart;
  screens.onStart = mode => { generation++; setStatus(''); closeMenu(); previousStart?.(mode); };
  screens.onOnline = (message) => lobby('', typeof message === 'string' ? message : '');
  screens.onExit = () => { generation++; exit(); };

  let shown = '';
  const update = () => {
    const playing = ['fight', 'pause', 'victory', 'defeat'].includes(a.state);
    const key = [a.state, !!a.online, !!a.peaceful, !!audio.muted, screens.state].join('|');
    if (key === shown) return;
    shown = key;
    toggle.hidden = !playing;
    if (!playing) closeMenu();
    pause.hidden = !(a.state === 'fight' || a.state === 'pause');
    pause.textContent = a.state === 'pause' ? 'Resume' : 'Pause';
    practice.hidden = !playing || !!a.online || a.state === 'victory' || a.state === 'defeat';
    practice.textContent = a.peaceful ? 'Turn the fight on' : 'Practice mode';
    mute.textContent = audio.muted ? 'Unmute sound' : 'Mute sound';
    if (!a.online && screens.state !== 'online') status.hidden = true;
  };
  const requested = new URLSearchParams(location.search).get('room');
  if (requested) lobby(requested.toUpperCase(), '', true);
  return {
    update,
    dispose() { generation++; document.removeEventListener('pointerdown', onDown, true); nav.remove(); status.remove(); style.remove(); },
  };
}
