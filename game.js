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
new ResizeObserver(resizeCanvas).observe(canvas);
resizeCanvas();

// ======= Estado =======
const state = {
  running:false, paused:false, gameOver:false, inMenu:true,
  score:0, best:Number(localStorage.getItem('flappy_best')||0),
  W:360, H:640, groundH:70,

  gravity:1100,
  flap:-320,

  // Tubos (spawn por distancia para coherencia)
  pipeGap:220,
  pipeW:56,
  pipeSpeed:95,
  pipeSpacing:240,
  _dist:0,

  bird:{x:80,y:320,r:12,vy:0},
  pipes:[],
  clouds:[], hills:[], grass:[]
};

// UI
const elScore = document.getElementById('score');
const elBest  = document.getElementById('best');
const overlay = document.getElementById('overlay');
const btnPlay = document.getElementById('btnPlay');
const btnPause = document.getElementById('btnPause');
const btnRestart = document.getElementById('btnRestart');
const btnJump = document.getElementById('btnJump');
elBest.textContent = `Mejor: ${state.best}`;


// ======= Música (Spotify App/Web) =======
// IDs oficiales de artistas en Spotify
const SPOTIFY_ARTISTS = [
  { name: "Taylor Swift",       id: "06HL4z0CvFAxyc27GXpf02" },
  { name: "Billie Eilish",      id: "6qqNVTkY8uBg9cP3Jd7DAH" },
  { name: "Olivia Rodrigo",     id: "1McMsnEElThX1knmY4oliG" },
  { name: "Sabrina Carpenter",  id: "74KM79TiuVKeVCqs8QtB0B" }
];

// Pausa con overlay mientras se abre la música externa
function pauseForExternal(messageHtml){
  if (!state.running || state.gameOver) return;
  state.paused = true;
  btnPause.textContent = 'Reanudar';

  overlay.innerHTML = `
    <div class="card">
      <h1>🎵 Música</h1>
      <p>${messageHtml}</p>
      <div class="actions">
        <button id="extResume" class="primary">Reanudar</button>
        <button id="extMenu" class="btn btn-outline">Menú</button>
      </div>
    </div>`;
  overlay.classList.remove('hidden');

  document.getElementById('extResume').addEventListener('click', resumeGameFromOverlay);
  document.getElementById('extMenu').addEventListener('click', goToMenu);
}

function resumeGameFromOverlay(){
  overlay.classList.add('hidden');
  if (!state.running || state.gameOver) return;
  state.paused = false;
  btnPause.textContent = 'Pausa';
  loop(performance.now());
}

// Intento de abrir en la app nativa; si no, abre en web (artist radio)
function playRandomSpotify(){
  // Pausamos y mostramos overlay para que el jugador no muera
  pauseForExternal("Abriendo Spotify… Reproduce tu música y luego pulsa <strong>Reanudar</strong>.");

  const pick = SPOTIFY_ARTISTS[Math.floor(Math.random() * SPOTIFY_ARTISTS.length)];
  const appUri = `spotify:artist:${pick.id}`; // App nativa
  const webUrl = `https://open.spotify.com/artist/${pick.id}/radio`; // Radio del artista en web

  // Abrimos en una pestaña nueva por la interacción del usuario (clic en "Jugar")
  const appWin = window.open(appUri, '_blank');

  // Fallback a web si la app no se pudo abrir o el navegador bloquea el esquema spotify:
  setTimeout(() => {
    try {
      if (!appWin || appWin.closed) window.open(webUrl, '_blank');
    } catch {
      window.open(webUrl, '_blank');
    }
  }, 150);
}

// No es posible “pausar” Spotify desde la web sin OAuth/App Remote; lo dejamos vacío.
function stopMusic(){ /* noop */ }


// ======= Mundo / Fondo =======
function initBackground(){
  // Nubes
  state.clouds = Array.from({length:5},(_,i)=>({
    x: 40 + i*120, y: 60 + (i%3)*30, r: 16+Math.random()*12, v: 8+Math.random()*6
  }));

  // Lomas redondeadas fijas (tipo Mario)
  const baseY = state.H - state.groundH; // línea del suelo
  const W = state.W;

  state.hills = [
    { x: W*0.20, y: baseY, r: 140, color: getCss('--hill-far')  },
    { x: W*0.60, y: baseY, r: 120, color: getCss('--hill-far')  },
    { x: W*0.38, y: baseY, r: 90,  color: getCss('--hill-near') },
    { x: W*0.85, y: baseY, r: 70,  color: getCss('--hill-near') }
  ];

  // Pasto del primer plano
  state.grass = Array.from({length: Math.ceil(state.W/24)+2}, (_,i)=>({ x:i*24, w:24, h:14, v:60 }));
}


// ======= Menú =======
function renderMenu(){
  overlay.innerHTML = `
    <div class="card">
      <h1>🐤 Flappy Bird</h1>
      <p><strong>Cómo jugar</strong>: toca / haz clic o presiona <span class="kbd">Espacio</span> para saltar.</p>
      <p>Evita los tubos. Atajos: <span class="kbd">P</span> pausa, <span class="kbd">R</span> reinicia.</p>
      <div class="actions">
        <button id="menuPlay" class="primary">Jugar</button>
      </div>
    </div>`;
  overlay.classList.remove('hidden');
  document.getElementById('menuPlay').addEventListener('click', () => startGame());
  state.inMenu = true;
}

function renderGameOver(){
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
  document.getElementById('again').addEventListener('click', () => startGame());
  document.getElementById('backMenu').addEventListener('click', () => goToMenu());
}


// ======= Juego =======
function resetGame(){
  state.running=false; state.paused=false; state.gameOver=false;
  state.score=0; elScore.textContent='0';
  state.bird.x=80; state.bird.y=state.H/2; state.bird.vy=0;
  state.pipes=[]; state._dist=0;
}

function startGame(){
  resetGame();
  state.running=true; state.inMenu=false;
  overlay.classList.add('hidden');
  playRandomSpotify();         // pausa automática + abre Spotify
  loop(performance.now());     // el loop queda detenido por la pausa hasta que pulses Reanudar
}

function gameOver(){
  state.gameOver=true; state.running=false;
  if(state.score>state.best){ state.best=state.score; localStorage.setItem('flappy_best', String(state.best)); }
  elBest.textContent=`Mejor: ${state.best}`;
  renderGameOver();
}

function goToMenu(){
  stopMusic();
  resetGame();
  renderMenu();
}

function togglePause(){
  if(!state.running||state.gameOver) return;
  state.paused=!state.paused;
  btnPause.textContent= state.paused?'Reanudar':'Pausa';
  if(state.paused){
    // mostrar overlay de pausa simple
    overlay.innerHTML = `
      <div class="card">
        <h1>⏸️ Pausa</h1>
        <div class="actions">
          <button id="extResume" class="primary">Reanudar</button>
          <button id="extMenu" class="btn btn-outline">Menú</button>
        </div>
      </div>`;
    overlay.classList.remove('hidden');
    document.getElementById('extResume').addEventListener('click', resumeGameFromOverlay);
    document.getElementById('extMenu').addEventListener('click', goToMenu);
  }else{
    overlay.classList.add('hidden');
    loop(performance.now());
  }
}

function flap(){ if(!state.running||state.gameOver) return; state.bird.vy=state.flap; }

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

  // Mover tubos y colisiones
  for(let i=state.pipes.length-1;i>=0;i--){
    const p = state.pipes[i];
    p.x -= state.pipeSpeed*dt;
    if(p.x+p.w<-40) state.pipes.splice(i,1);

    if(!p.passed && p.x+p.w < state.bird.x - state.bird.r){
      p.passed=true; state.score++; elScore.textContent=String(state.score);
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

// ======= Dibujo =======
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

  // Suelo + pasto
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

    // Cuerpo de la loma
    ctx.beginPath();
    ctx.arc(h.x, h.y, h.r, Math.PI, 0, false);
    ctx.lineTo(h.x + h.r, state.H);
    ctx.lineTo(h.x - h.r, state.H);
    ctx.closePath();
    ctx.fill();

    // Highlight suave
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
function getCss(varName){ return getComputedStyle(document.documentElement).getPropertyValue(varName).trim(); }

// ======= Bucle =======
let last=performance.now();
function loop(t){
  if(!state.running||state.paused) return;
  const dt=Math.min(0.033,(t-last)/1000);
  last=t; update(dt); draw();
  requestAnimationFrame(loop);
}

// ======= Controles =======
function onKey(e){
  if(e.repeat) return;
  if(e.code==='Space'){ e.preventDefault(); if(!state.running||state.gameOver) return; flap(); }
  if(e.key==='p'||e.key==='P') togglePause();
  if(e.key==='r'||e.key==='R'){
    resetGame(); overlay.classList.remove('hidden'); renderMenu();
  }
}
window.addEventListener('keydown', onKey);
canvas.addEventListener('pointerdown', ()=>{ if(state.running && !state.gameOver) flap(); });
btnJump.addEventListener('click', flap);
btnPause.addEventListener('click', togglePause);
btnRestart.addEventListener('click', ()=>{ resetGame(); overlay.classList.remove('hidden'); renderMenu(); });

// ======= Ajuste responsivo =======
function fitWorld(){
  const rect = canvas.getBoundingClientRect();
  state.W = rect.width; state.H = rect.height;
  state.groundH = Math.max(60, Math.min(90, state.H*0.11));

  state.pipeGap     = Math.max(200, Math.min(240, state.H * 0.26));
  state.pipeW       = Math.max(46,  Math.min(66,  state.W * 0.16));
  state.pipeSpeed   = Math.max(90,  Math.min(105, state.W * 0.26));
  state.pipeSpacing = Math.max(280, Math.min(360, state.W * 0.65));

  state.bird.r = Math.max(10, Math.min(16, state.W * 0.035));
  initBackground();
}
new ResizeObserver(()=>{ fitWorld(); draw(); }).observe(document.getElementById('gameWrap'));
fitWorld();

// Arranca en MENÚ
renderMenu();
