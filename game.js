// ====================================================
// Flappy Bird — game.js (solo localStorage, sin backend)
// ====================================================

// ------- Polyfills & guards -------
if (!window.crypto) window.crypto = {};
if (!crypto.randomUUID) {
  crypto.randomUUID = () => 'dev-' + Math.random().toString(36).slice(2) + Date.now();
}

// ======= Canvas HiDPI =======
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

function resizeCanvas(){
  const dpr = Math.max(1, Math.min(2, window.devicePixelRatio||1));
  const cssW = canvas.clientWidth, cssH = canvas.clientHeight;
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  ctx.setTransform(dpr,0,0,dpr,0,0);
}

// ======= Estado =======
const state = {
  running:false, paused:false, gameOver:false, inMenu:true,
  score:0, best:Number(localStorage.getItem('flappy_best')||0),
  W:360, H:640, groundH:70,

  gravity:1100,
  flap:-320,

  pipeGap:220,
  pipeW:56,
  pipeSpeed:95,
  pipeSpacing:440,
  _dist:0,

  bird:{x:80,y:320,r:12,vy:0},
  pipes:[],
  clouds:[], hills:[], grass:[],

  profile:{ name: localStorage.getItem('player_name') || 'Jugador', deviceId: getOrCreateDeviceId() },
  opts:{ spotifyOn: JSON.parse(localStorage.getItem('opts_spotifyOn') ?? 'true') }
};

// ======= UI refs =======
const elScoreVal   = document.getElementById('scoreVal');
const elBest       = document.getElementById('best');
const overlay      = document.getElementById('overlay');
const btnHudPause  = document.getElementById('pauseToggle');

elBest.textContent = `Mejor: ${state.best}`;
elScoreVal.textContent = '0';

// ======= Utils =======
function getOrCreateDeviceId(){
  let id = localStorage.getItem('device_id');
  if(!id){
    id = (crypto && crypto.randomUUID) ? crypto.randomUUID()
      : 'dev-' + Math.random().toString(36).slice(2) + Date.now();
    localStorage.setItem('device_id', id);
  }
  return id;
}
function hideOverlay(){
  overlay.classList.add('hidden');
  overlay.innerHTML = '';
}
function getCss(varName){ return getComputedStyle(document.documentElement).getPropertyValue(varName).trim(); }

// ====================================================
// “BD” LOCAL (sin servidor)
// ====================================================
function readLocalUsers(){
  try{ return JSON.parse(localStorage.getItem('users_db')||'{"users":[]}'); }
  catch{ return {users:[]}; }
}
function writeLocalUsers(db){ localStorage.setItem('users_db', JSON.stringify(db)); }

async function upsertUserLocal({ deviceId, name }) {
  const base = readLocalUsers();
  const usedByOther = base.users.some(
    u => u.name.toLowerCase() === name.toLowerCase() && u.deviceId !== deviceId
  );
  if (usedByOther) throw new Error('NAME_TAKEN');
  const row = { deviceId, name, updatedAt: Date.now() };
  const i = base.users.findIndex(u => u.deviceId === deviceId);
  if (i >= 0) base.users[i] = row; else base.users.push(row);
  writeLocalUsers(base);
  return { deviceId, name };
}

// ====================================================
// Música (Spotify) — helpers de Embed
// ====================================================
const SPOTIFY_ARTISTS = [
  { name: "Taylor Swift", id: "06HL4z0CvFAxyc27GXpf02" },
  { name: "Billie Eilish", id: "6qqNVTkY8uBg9cP3Jd7DAH" },
  { name: "Olivia Rodrigo", id: "1McMsnEElThX1knmY4oliG" },
  { name: "Sabrina Carpenter", id: "74KM79TiuVKeVCqs8QtB0B" }
];
let spotifyTimer = null;

const SPOTIFY_SUGGESTIONS = [
  "https://open.spotify.com/playlist/4qERVMNpDRF8QF4wyk2BHu?si=025d2f778da14112&pt=f0d9e595ed59ebf4a859f008537d747f",
  "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M",
  "https://open.spotify.com/artist/06HL4z0CvFAxyc27GXpf02",
  "https://open.spotify.com/playlist/37i9dQZF1DX4dyzvuaRJ0n"
];

function toSpotifyEmbedSrc(input){
  if(!input) return null;
  input = String(input).trim();
  if (/open\.spotify\.com\/embed\//.test(input)) return input;

  const uriMatch = input.match(/^spotify:(track|album|artist|playlist):([A-Za-z0-9]+)$/i);
  if (uriMatch) return `https://open.spotify.com/embed/${uriMatch[1]}/${uriMatch[2]}?utm_source=generator`;

  const m = input.match(/open\.spotify\.com\/(track|album|artist|playlist)\/([A-Za-z0-9]+)(\?|$)/i);
  if (m) return `https://open.spotify.com/embed/${m[1]}/${m[2]}?utm_source=generator`;

  return null;
}

function showPauseModal(bodyHtml){
  state.paused = true;
  setPauseIcon(true); // ▶
  overlay.innerHTML = `
    <div class="card">
      <h1>🎵 Música</h1>
      <p>${bodyHtml}</p>
      <div class="actions">
        <button id="extResume" class="primary">Reanudar</button>
        <button id="extSkip" class="btn btn-ghost">Continuar sin Spotify</button>
        <button id="extMenu" class="btn btn-outline">Menú</button>
      </div>
    </div>`;
  overlay.classList.remove('hidden');
  document.getElementById('extResume').addEventListener('click', resumeFromOverlay);
  document.getElementById('extSkip').addEventListener('click', resumeFromOverlay);
  document.getElementById('extMenu').addEventListener('click', goToMenu);
}
function resumeFromOverlay(){
  clearSpotifyTimer();
  hideOverlay();
  if (!state.running || state.gameOver) return;
  state.paused = false;
  setPauseIcon(false); // ❚❚
  last = performance.now();
  requestAnimationFrame(loop);
}
function maybeOpenSpotify(){
  if(!state.opts.spotifyOn) return;
  showPauseModal('Abriendo Spotify… Reproduce tu música y luego pulsa <strong>Reanudar</strong>.');

  const pick = SPOTIFY_ARTISTS[Math.floor(Math.random() * SPOTIFY_ARTISTS.length)];
  const appUri = `spotify:artist:${pick.id}`;
  const webUrl = `https://open.spotify.com/artist/${pick.id}/radio`;

  let opened = false;
  try{ opened = !!window.open(appUri, '_blank'); }catch{ opened=false; }
  clearSpotifyTimer();
  spotifyTimer = setTimeout(()=>{ if(!opened) window.open(webUrl,'_blank'); }, 120);
}
function clearSpotifyTimer(){ if(spotifyTimer){ clearTimeout(spotifyTimer); spotifyTimer=null; } }
function stopMusic(){ /* noop */ }

// ====================================================
// Mundo / Fondo
// ====================================================
function initBackground(){
  state.clouds = Array.from({length:5},(_,i)=>({
    x: 40 + i*120, y: 60 + (i%3)*30, r: 16+Math.random()*12, v: 8+Math.random()*6
  }));
  const baseY = state.H - state.groundH, W = state.W;
  state.hills = [
    { x: W*0.20, y: baseY, r: 140, color: getCss('--hill-far')  },
    { x: W*0.60, y: baseY, r: 120, color: getCss('--hill-far')  },
    { x: W*0.38, y: baseY, r: 90,  color: getCss('--hill-near') },
    { x: W*0.85, y: baseY, r: 70,  color: getCss('--hill-near') }
  ];
  state.grass = Array.from({length: Math.ceil(state.W/24)+2}, (_,i)=>({ x:i*24, w:24, h:14, v:60 }));
}

// ====================================================
// Menús
// ====================================================
function renderMenu(){
  overlay.innerHTML = `
    <div class="menu-title">
      <h1>Flappy Bird</h1>
      <p class="welcome">Bienvenido, <strong id="playerNamePreview">${state.profile.name}</strong></p>
    </div>

    <div class="card card--clear">
      <div class="menu">
        <button id="menuPlay"    class="btn-big">Jugar</button>
        <button id="menuProfile" class="btn-big">Perfil</button>
        <button id="menuOptions" class="btn-big">Opciones</button>
      </div>
    </div>
  `;
  overlay.classList.remove('hidden');
  document.getElementById('menuPlay').addEventListener('click', startGame);
  document.getElementById('menuProfile').addEventListener('click', openProfile);
  document.getElementById('menuOptions').addEventListener('click', openOptions);
  state.inMenu = true;
}

function openOptions(){
  // Si vienes desde partida, pausa suave
  if (state.running && !state.gameOver && !state.paused) {
    state.paused = true; setPauseIcon(true);
  }

  const defaultEmbed = toSpotifyEmbedSrc(SPOTIFY_SUGGESTIONS[0]) || "";

  overlay.innerHTML = `
    <div class="card">
      <h1>⚙️ Opciones</h1>
      <label class="help" style="display:flex;gap:8px;align-items:center;margin:6px 0 12px;">
        <input type="checkbox" id="optSpotify"> Música aleatoria en Spotify al iniciar
      </label>

      <div class="embed">
        <div class="tip">Pega un link de Spotify (track, álbum, playlist o artista) y se abrirá aquí mismo:</div>
        <input id="spotifyLink" type="text" placeholder="Ej: https://open.spotify.com/playlist/..." />
        <div class="embed-wrap">
          <iframe id="spotifyFrame"
            src="${defaultEmbed}"
            allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture">
          </iframe>
        </div>
        <div class="tip">Puedes iniciar sesión dentro del reproductor para usar tu cuenta.</div>
      </div>

      <div class="actions">
        <button class="primary" id="backToMenu">Volver</button>
        ${state.running ? '<button class="btn btn-ghost" id="resumeGame">Reanudar</button>' : ''}
      </div>
    </div>`;
  overlay.classList.remove('hidden');

  // Prefs
  const chk = document.getElementById('optSpotify');
  chk.checked = !!state.opts.spotifyOn;
  chk.addEventListener('change',()=>{
    state.opts.spotifyOn = chk.checked;
    localStorage.setItem('opts_spotifyOn', JSON.stringify(state.opts.spotifyOn));
  });

  // Embed logic
  const input = document.getElementById('spotifyLink');
  const frame = document.getElementById('spotifyFrame');

  input.addEventListener('focus', ()=>{
    if(!input.value){
      input.value = SPOTIFY_SUGGESTIONS[0];
      input.select?.();
    }
  });

  function tryUpdate(){
    const src = toSpotifyEmbedSrc(input.value);
    if(src) frame.src = src;
  }
  input.addEventListener('keydown', (e)=>{ if(e.key === 'Enter') tryUpdate(); });
  input.addEventListener('change', tryUpdate);
  input.addEventListener('paste', ()=>setTimeout(tryUpdate,0));

  // Botones
  document.getElementById('backToMenu').addEventListener('click', renderMenu);
  const resumeBtn = document.getElementById('resumeGame');
  if (resumeBtn){
    resumeBtn.addEventListener('click', ()=>{
      hideOverlay();
      state.paused = false;
      setPauseIcon(false);
      last = performance.now();
      requestAnimationFrame(loop);
    });
  }
}

function openProfile(){
  const current = {...state.profile};
  overlay.innerHTML = `
    <div class="card">
      <h1>👤 Perfil</h1>
      <div class="form">
        <label><strong>Nombre de jugador</strong></label>
        <input id="playerName" class="input" maxlength="20" value="${(current.name||'').replace(/"/g,'&quot;')}" />
        <div class="help">
          ID de dispositivo: <code>${state.profile.deviceId}</code>
        </div>
        <div id="profileMsg" class="help"></div>
        <div class="actions">
          <button id="saveProfile" class="primary">Guardar</button>
          <button id="cancelProfile" class="btn btn-outline">Menú</button>
        </div>
      </div>
    </div>`;
  overlay.classList.remove('hidden');

  const msg = document.getElementById('profileMsg');

  document.getElementById('cancelProfile').addEventListener('click', renderMenu);

  document.getElementById('saveProfile').addEventListener('click', async ()=>{
    const name = (document.getElementById('playerName').value || '').trim();
    if(name.length < 3){
      msg.textContent='El nombre debe tener al menos 3 caracteres.'; msg.className='help error'; return;
    }
    try{
      const saved = await upsertUserLocal({ deviceId: state.profile.deviceId, name });
      state.profile = saved;
      localStorage.setItem('player_name', saved.name);

      msg.textContent='Guardado localmente en este dispositivo.';
      msg.className='help success';

      setTimeout(renderMenu, 500);
    }catch(e){
      if(e.message==='NAME_TAKEN'){
        msg.textContent='Ese nombre ya está en uso por otro dispositivo en este navegador.'; msg.className='help error';
      }else{
        msg.textContent='No se pudo guardar.'; msg.className='help error';
      }
    }
  });
}

// ====================================================
// Juego
// ====================================================
function resetGame(){
  state.running=false; state.paused=false; state.gameOver=false;
  state.score=0; elScoreVal.textContent='0';
  state.bird.x=80; state.bird.y=state.H/2; state.bird.vy=0;
  state.pipes=[]; state._dist=0;
  setPauseIcon(false); // ❚❚
  clearSpotifyTimer();
}

function startGame(){
  resetGame();
  state.running=true; state.inMenu=false;
  hideOverlay();
  last = performance.now();
  requestAnimationFrame(loop);
  if(state.opts.spotifyOn) maybeOpenSpotify();
}

function gameOver(){
  state.gameOver=true; state.running=false;
  setPauseIcon(false);
  if(state.score>state.best){ state.best=state.score; localStorage.setItem('flappy_best', String(state.best)); }
  elBest.textContent=`Mejor: ${state.best}`;
  overlay.innerHTML = `
    <div class="card">
      <h1>💥 ¡Perdiste!</h1>
      <p>Puntaje: <strong>${state.score}</strong> &nbsp; | &nbsp; Mejor: <strong>${state.best}</strong></p>
      <div class="actions">
        <button id="again" class="primary">Reintentar</button>
        <button id="backMenu" class="btn btn-outline">Menú</button>
      </div>
    </div>`;
  overlay.classList.remove('hidden');
  document.getElementById('again').addEventListener('click', startGame);
  document.getElementById('backMenu').addEventListener('click', goToMenu);
}

function goToMenu(){
  stopMusic();
  clearSpotifyTimer();
  resetGame();
  hideOverlay();
  renderMenu();
}

/* ---- Pausa minimal con icono en HUD ---- */
function setPauseIcon(isPaused){
  btnHudPause.textContent = isPaused ? '▶' : '❚❚';
  btnHudPause.setAttribute('aria-label', isPaused ? 'Continuar' : 'Pausar');
  btnHudPause.title = isPaused ? 'Continuar (P)' : 'Pausar (P)';
}
function togglePause(ev){
  if (ev) ev.preventDefault();
  if(!state.running || state.gameOver) return;
  state.paused = !state.paused;
  setPauseIcon(state.paused);
  if(!state.paused){
    last = performance.now();
    requestAnimationFrame(loop);
  }
}

/* Botón pausa: NO dejar que el evento llegue al canvas */
btnHudPause.addEventListener('click', (e) => {
  e.preventDefault();
  e.stopPropagation();
  togglePause(e);
});

/* Saltar */
function flap(){
  if(!state.running||state.gameOver||state.paused) return;
  state.bird.vy=state.flap;
}

/* Tap/Click para saltar (móvil y desktop) */
function onTap(){ flap(); }
canvas.addEventListener('pointerdown', onTap, {passive:true});
canvas.addEventListener('touchstart', onTap, {passive:true});
canvas.addEventListener('mousedown', onTap);

/* Teclado */
function onKey(e){
  if(e.repeat) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || document.activeElement?.isContentEditable) return;

  if(e.code==='Space'){
    e.preventDefault();
    flap();
  }
  if(e.key==='p'||e.key==='P') togglePause(e);
}
window.addEventListener('keydown', onKey);

// ====================================================
// Lógica del mundo
// ====================================================
function spawnPipe(){
  const minY=110, maxY= state.H - state.groundH - 110;
  const gapCenter = Math.random()*(maxY-minY)+minY;
  state.pipes.push({
    x: state.W+20, w: state.pipeW,
    gapTop: gapCenter - state.pipeGap/2,
    gapBottom: gapCenter + state.pipeGap/2,
    passed:false
  });
}

function update(dt){
  if(!state.running||state.paused||state.gameOver) return;

  // Ave
  state.bird.vy += state.gravity*dt;
  state.bird.y  += state.bird.vy*dt;
  if (state.bird.y - state.bird.r < 0){ state.bird.y = state.bird.r; state.bird.vy = 0; }
  if (state.bird.y + state.bird.r > state.H - state.groundH){
    state.bird.y = state.H - state.groundH - state.bird.r; gameOver(); return;
  }

  // Spawn por distancia
  state._dist += state.pipeSpeed * dt;
  if (state._dist >= state.pipeSpacing) { state._dist = 0; spawnPipe(); }

  // Tubos + colisiones
  for(let i=state.pipes.length-1;i>=0;i--){
    const p = state.pipes[i];
    p.x -= state.pipeSpeed*dt;
    if(p.x+p.w<-40) state.pipes.splice(i,1);

    if(!p.passed && p.x+p.w < state.bird.x - state.bird.r){
      p.passed=true; state.score++; elScoreVal.textContent=String(state.score);
    }
    if (circRect(state.bird.x,state.bird.y,state.bird.r, p.x,0,p.w,p.gapTop) ||
        circRect(state.bird.x,state.bird.y,state.bird.r, p.x,p.gapBottom,p.w, state.H-state.groundH-p.gapBottom)){
      gameOver(); return;
    }
  }

  // Fondo
  for(const c of state.clouds){ c.x -= c.v*dt; if(c.x < -40) c.x = state.W+40; }
  for(const g of state.grass){ g.x -= g.v*dt; if(g.x < -g.w) g.x += (state.grass.length*g.w); }
}

function circRect(cx,cy,r, rx,ry,rw,rh){
  const nx = Math.max(rx, Math.min(cx, rx+rw));
  const ny = Math.max(ry, Math.min(cy, ry+rh));
  const dx=cx-nx, dy=cy-ny; return (dx*dx+dy*dy) <= r*r;
}

// ====================================================
// Dibujo
// ====================================================
function draw(){
  ctx.clearRect(0,0,canvas.clientWidth,canvas.clientHeight);

  // Cielo
  ctx.fillStyle = '#86dbe7';
  ctx.fillRect(0,0,state.W,state.H);
  drawSun(70,80,26); drawHills(); drawClouds();

  // Tubos
  for(const p of state.pipes){
    drawPipe(p.x,0,p.w,p.gapTop);
    drawPipe(p.x,p.gapBottom,p.w,state.H-state.groundH-p.gapBottom);
  }

  // Suelo
  ctx.fillStyle = 'hsl(48deg 55% 70%)';
  ctx.fillRect(0, state.H-state.groundH, state.W, state.groundH);
  ctx.fillStyle = 'hsl(48deg 55% 62%)';
  for(const g of state.grass){ ctx.fillRect(g.x, state.H-state.groundH+14, g.w*0.7, 6); }

  // Ave
  drawBird(state.bird.x,state.bird.y,state.bird.r,state.bird.vy);
}

function drawPipe(x,y,w,h){
  ctx.save();
  ctx.fillStyle = getCss('--pipe'); ctx.fillRect(x,y,w,h);
  ctx.fillStyle = getCss('--pipe-dk'); ctx.fillRect(x,y,6,h);
  ctx.fillRect(x-4, y+h-14, w+8, 14);
  ctx.restore();
}
function drawBird(x,y,r,vy){
  ctx.save(); ctx.translate(x,y);
  const angle=Math.max(-0.5, Math.min(0.6, vy/600)); ctx.rotate(angle);
  ctx.fillStyle = getCss('--bird'); roundRect(ctx,-r,-r*0.8,r*2,r*1.6,12); ctx.fill();
  ctx.fillStyle = '#ffd84a'; roundRect(ctx,-r*0.6,-r*0.3,r*0.9,r*0.7,10); ctx.fill();
  ctx.fillStyle = getCss('--bird-eye'); ctx.beginPath(); ctx.arc(r*0.4,-r*0.2,2.6,0,Math.PI*2); ctx.fill();
  ctx.fillStyle = '#ffb703'; ctx.beginPath(); ctx.moveTo(r*0.9,0); ctx.lineTo(r*1.4,-3); ctx.lineTo(r*1.4,3); ctx.closePath(); ctx.fill();
  ctx.restore();
}
function drawSun(x,y,r){
  ctx.save();
  const grd = ctx.createRadialGradient(x,y, r*0.4, x,y, r*1.6);
  grd.addColorStop(0,'#fff06a'); grd.addColorStop(1,'#fff06a20');
  ctx.fillStyle=grd; ctx.beginPath(); ctx.arc(x,y,r*1.6,0,Math.PI*2); ctx.fill();
  ctx.fillStyle='#ffd44d'; ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2); ctx.fill();
  ctx.restore();
}
function drawClouds(){
  ctx.save(); ctx.fillStyle = '#ffffffc0';
  for(const c of state.clouds){
    ctx.beginPath();
    ctx.arc(c.x, c.y, c.r, 0, Math.PI*2);
    ctx.arc(c.x + c.r*0.8, c.y - c.r*0.4, c.r*0.9, 0, Math.PI*2);
    ctx.arc(c.x + c.r*1.6, c.y, c.r*1.1, 0, Math.PI*2);
    ctx.fill();
  }
  ctx.restore();
}
function drawHills(){
  for(const h of state.hills){
    ctx.save();
    ctx.fillStyle = h.color;
    ctx.beginPath();
    ctx.arc(h.x, h.y, h.r, Math.PI, 0, false);
    ctx.lineTo(h.x + h.r, state.H);
    ctx.lineTo(h.x - h.r, state.H);
    ctx.closePath();
    ctx.fill();

    const grad = ctx.createLinearGradient(h.x - h.r, h.y - h.r, h.x + h.r, h.y - h.r);
    grad.addColorStop(0,   'transparent');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.15)');
    grad.addColorStop(1,   'transparent');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(h.x, h.y, h.r*0.9, Math.PI, 0, false);
    ctx.lineTo(h.x + h.r*0.9, h.y);
    ctx.lineTo(h.x - h.r*0.9, h.y);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

function roundRect(ctx,x,y,w,h,r){
  const rr=Math.min(r, Math.abs(w)/2, Math.abs(h)/2);
  ctx.beginPath(); ctx.moveTo(x+rr,y);
  ctx.arcTo(x+w,y,x+w,y+h,rr);
  ctx.arcTo(x+w,y+h,x,y+h,rr);
  ctx.arcTo(x,y+h,x,y,rr);
  ctx.arcTo(x,y,x+w,y,rr); ctx.closePath();
}

// ====================================================
// Bucle principal
// ====================================================
let last=performance.now();
function loop(t){
  if(!state.running||state.paused) return;
  const dt=Math.min(0.033,(t-last)/1000);
  last=t; update(dt); draw();
  requestAnimationFrame(loop);
}

// ====================================================
// Ajuste responsivo + arranque
// ====================================================
function fitWorld(){
  const rect = canvas.getBoundingClientRect();
  state.W = rect.width; state.H = rect.height;
  state.groundH = Math.max(60, Math.min(90, state.H*0.11));

  state.pipeGap     = Math.max(200, Math.min(240, state.H * 0.26));
  state.pipeW       = Math.max(46,  Math.min(66,  state.W * 0.16));
  state.pipeSpeed   = Math.max(90,  Math.min(105, state.W * 0.26));
  state.pipeSpacing = Math.max(380, Math.min(560, state.W * 0.85));

  state.bird.r = Math.max(10, Math.min(16, state.W * 0.035));
  initBackground();
}

// ====== Observers (con fallback) ======
function attachObservers(){
  if (window.ResizeObserver) {
    new ResizeObserver(resizeCanvas).observe(canvas);
    const wrap = document.getElementById('gameWrap');
    if (wrap) new ResizeObserver(()=>{ fitWorld(); draw(); }).observe(wrap);
  } else {
    window.addEventListener('resize', ()=>{ resizeCanvas(); fitWorld(); draw(); });
  }
}

// ====== Boot seguro ======
(function boot(){
  function safeBoot(){
    try{
      attachObservers();
      resizeCanvas();
      fitWorld();
      draw();
      renderMenu();
    }catch(err){
      console.error('[BOOT ERROR]', err);
      const ov = document.getElementById('overlay');
      ov.classList.remove('hidden');
      ov.innerHTML = `<div class="card"><h1>⚠️ Error</h1>
        <p>No se pudo iniciar el juego.</p>
        <pre style="text-align:left;white-space:pre-wrap">${String(err)}</pre>
      </div>`;
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', safeBoot);
  } else {
    safeBoot();
  }
})();

/* ===== Mini Spotify embed dentro del modal (CSS-in-JS para tu hoja) =====
   Si esto vive en styles.css ya lo tienes, lo dejo como referencia de altura:
   .embed-wrap iframe{ width:100%; height:352px; border:0; display:block; }
*/
