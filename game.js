/* 拯救小羊｜零依賴的 LINE 直式網頁遊戲
   調整難度請修改 GAME_CONFIG；活動文字請修改 index.html 及 SHARE_MESSAGE。
*/
(() => {
  'use strict';

  const GAME_CONFIG = Object.freeze({
    startingProgress: 25,
    pullPerTap: 2.7,
    slidePerSecond: 5.2,
    sheepTapCooldownMs: 140,
    maxHearts: 3,
    wolfFirstSpawnSeconds: 1.4,
    wolfSpawnEverySeconds: 1.85,
    wolfMinimumInterval: 1.25,
    wolfSpeedMin: 65,
    wolfSpeedMax: 87,
    wolfDangerDistance: 38,
    wolfTouchRadius: 44,
    sheepTouchRadius: 62,
    damagePenalty: 9,
    damageImmunitySeconds: 1.4
  });
  const SHARE_MESSAGE = '12/24 青職福音聚會，一起來吧！\n有一場溫暖的聚會，想邀請你來聽見福音與盼望。\n我剛完成「拯救小羊」小遊戲，也邀請你來挑戰！';
  const $ = (id) => document.getElementById(id);
  const canvas = $('scene');
  const ctx = canvas.getContext('2d', { alpha: false });
  const sheepImage = new Image();
  const wolfImage = new Image();
  sheepImage.src = 'assets/sheep.svg';
  wolfImage.src = 'assets/wolf.svg';
  const overlayMap = {
    cover: $('coverScreen'),
    intro: $('introScreen'),
    success: $('successScreen'),
    fail: $('failScreen'),
    help: $('helpScreen')
  };

  let w = 390;
  let h = 844;
  let dpr = 1;
  let goalY = 205;
  let floorY = 718;
  let state = 'cover';
  let pausedForHelp = false;
  let progress = GAME_CONFIG.startingProgress;
  let health = GAME_CONFIG.maxHearts;
  let elapsed = 0;
  let timeToWolf = GAME_CONFIG.wolfFirstSpawnSeconds;
  let wolfSequence = 0;
  let wolvesHit = 0;
  let gameDuration = 0;
  let wolves = [];
  let particles = [];
  let floatingText = [];
  let damageImmunity = 0;
  let wobble = 0;
  let shake = 0;
  let lastSheepTapAt = -Infinity;
  let lastFrameAt = performance.now();
  let hideToastTimer = null;
  const stars = Array.from({ length: 24 }, (_, i) => ({
    x: ((i * 97.177 + 29) % 100) / 100,
    y: ((i * 43.781 + 6) % 100) / 100,
    size: i % 5 === 0 ? 2.2 : 1.2,
    phase: i * 1.67
  }));

  function resize() {
    const bounds = canvas.getBoundingClientRect();
    w = Math.max(230, bounds.width);
    h = Math.max(400, bounds.height);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(bounds.width * dpr);
    canvas.height = Math.round(bounds.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // 不依賴固定手機尺寸；安全區和底部操作提示都保留空間。
    goalY = Math.max(200, Math.min(246, h * 0.255));
    floorY = Math.max(goalY + 175, h - 116);
  }

  function showOnly(name) {
    for (const [key, overlay] of Object.entries(overlayMap)) {
      const isVisible = key === name;
      overlay.classList.toggle('visible', isVisible);
      overlay.setAttribute('aria-hidden', String(!isVisible));
    }
  }

  function updateHud() {
    const percent = Math.round(Math.max(0, Math.min(100, progress)));
    $('progressText').textContent = `${percent}%`;
    $('progressFill').style.width = `${percent}%`;
    $('hearts').innerHTML = Array.from({ length: GAME_CONFIG.maxHearts }, (_, i) =>
      i < health ? '<span aria-label="有生命">♥</span>' : '<span class="lost" aria-label="失去生命">♥</span>'
    ).join(' ');
  }

  function resetGame() {
    state = 'playing';
    pausedForHelp = false;
    progress = GAME_CONFIG.startingProgress;
    health = GAME_CONFIG.maxHearts;
    elapsed = 0;
    gameDuration = 0;
    timeToWolf = GAME_CONFIG.wolfFirstSpawnSeconds;
    wolfSequence = 0;
    wolvesHit = 0;
    wolves = [];
    particles = [];
    floatingText = [];
    damageImmunity = 0;
    wobble = 0;
    shake = 0;
    lastSheepTapAt = -Infinity;
    hideToast();
    updateHud();
    showOnly(null);
    $('tapCue').classList.add('show');
    lastFrameAt = performance.now();
  }

  function showToast(text, duration = 950) {
    const elem = $('toast');
    elem.textContent = text;
    elem.classList.add('show');
    if (hideToastTimer !== null) clearTimeout(hideToastTimer);
    hideToastTimer = setTimeout(hideToast, duration);
  }

  function hideToast() {
    if (hideToastTimer !== null) clearTimeout(hideToastTimer);
    hideToastTimer = null;
    $('toast').classList.remove('show');
  }

  function sheepPosition() {
    return { x: w / 2, y: floorY - (progress / 100) * (floorY - goalY) };
  }

  function spriteSize() {
    return Math.max(86, Math.min(117, w * 0.29, h * 0.16));
  }

  function rand(a, b) { return a + Math.random() * (b - a); }
  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }

  function burst(x, y, color, count = 12, strength = 125) {
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + rand(-.2, .2);
      const speed = rand(.35, 1) * strength;
      particles.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 20,
        life: rand(.38, .75), maxLife: .75, size: rand(2, 5.7), color,
        shape: i % 3 === 0 ? 'star' : 'dot' });
    }
    if (particles.length > 110) particles.splice(0, particles.length - 110);
  }

  function floatText(x, y, text, color) {
    floatingText.push({ x, y, text, color, life: .75 });
  }

  function spawnWolf() {
    // 輪流從左右上下四個方向出現，避免只有兩側來襲。
    const side = [0, 2, 1, 3][wolfSequence % 4];
    wolfSequence++;
    const sheep = sheepPosition();
    let x, y;
    const margin = 65;
    if (side === 0) { x = -margin; y = clamp(sheep.y + rand(-100, 100), goalY + 54, floorY - 22); }
    if (side === 1) { x = w + margin; y = clamp(sheep.y + rand(-100, 100), goalY + 54, floorY - 22); }
    if (side === 2) { x = rand(w * .23, w * .77); y = goalY - 75; }
    if (side === 3) { x = rand(w * .23, w * .77); y = floorY + 82; }
    const speed = rand(GAME_CONFIG.wolfSpeedMin, GAME_CONFIG.wolfSpeedMax) * (1 + Math.min(elapsed / 90, .24));
    wolves.push({ x, y, speed, side, motion: 'approach', repelTime: 0, vx: 0, vy: 0, phase: rand(0, Math.PI * 2), alpha: 1 });
  }

  function gameWon() {
    if (state !== 'playing') return;
    state = 'won';
    gameDuration = Math.round(elapsed);
    progress = 100;
    $('tapCue').classList.remove('show');
    $('wolfCount').textContent = String(wolvesHit);
    burst(w / 2, goalY, '#ffe495', 32, 195);
    updateHud();
    setTimeout(() => { if (state === 'won') showOnly('success'); }, 750);
  }

  function gameLost(reason) {
    if (state !== 'playing') return;
    state = 'lost';
    $('tapCue').classList.remove('show');
    $('failReason').textContent = reason === 'wolf'
      ? '野狼突破了防線，小羊還需要你的幫助。'
      : '繩子滑落到底了，小羊還在等你救牠。';
    showOnly('fail');
  }

  function pullSheep(x, y, now) {
    if (now - lastSheepTapAt < GAME_CONFIG.sheepTapCooldownMs) return;
    lastSheepTapAt = now;
    progress = Math.min(100, progress + GAME_CONFIG.pullPerTap);
    wobble = 1;
    const sheep = sheepPosition();
    burst(sheep.x, sheep.y + 20, '#fbe8a6', 6, 75);
    floatText(sheep.x + rand(-25, 20), sheep.y - 55, '↑ 拉住了！', '#fff3b2');
    updateHud();
    if (progress >= 100) gameWon();
  }

  function knockWolf(wolf) {
    if (wolf.motion !== 'approach') return;
    wolf.motion = 'repelled';
    wolf.repelTime = 0;
    const sheep = sheepPosition();
    const dx = wolf.x - sheep.x;
    const dy = wolf.y - sheep.y;
    const d = Math.hypot(dx, dy) || 1;
    wolf.vx = (dx / d) * 270;
    wolf.vy = (dy / d) * 270 - 45;
    wolvesHit++;
    burst(wolf.x, wolf.y, '#f9db8f', 15, 160);
    floatText(wolf.x, wolf.y - 34, '擊退！', '#ffe59b');
  }

  function handleTap(ev) {
    if (state !== 'playing' || pausedForHelp) return;
    ev.preventDefault();
    const r = canvas.getBoundingClientRect();
    const x = (ev.clientX - r.left) * (w / r.width);
    const y = (ev.clientY - r.top) * (h / r.height);
    const wolfIndex = wolves.findLastIndex((wolf) => wolf.motion === 'approach'
      && Math.hypot(wolf.x - x, wolf.y - y) <= GAME_CONFIG.wolfTouchRadius + 4);
    if (wolfIndex !== -1) {
      knockWolf(wolves[wolfIndex]);
      return;
    }
    const sheep = sheepPosition();
    if (Math.hypot(sheep.x - x, sheep.y - y) <= GAME_CONFIG.sheepTouchRadius) {
      pullSheep(x, y, performance.now());
    }
  }

  function simulate(dt) {
    elapsed += dt;
    const currentSheep = sheepPosition();
    progress -= GAME_CONFIG.slidePerSecond * dt * (1 + Math.min(elapsed / 160, .06));
    damageImmunity = Math.max(0, damageImmunity - dt);
    wobble *= Math.exp(-7 * dt);
    shake *= Math.exp(-12 * dt);
    if (progress <= 0) {
      progress = 0;
      updateHud();
      gameLost('fall');
      return;
    }

    timeToWolf -= dt;
    if (timeToWolf <= 0) {
      spawnWolf();
      timeToWolf = Math.max(GAME_CONFIG.wolfMinimumInterval,
        GAME_CONFIG.wolfSpawnEverySeconds - elapsed * .017);
    }
    for (const wolf of wolves) {
      if (wolf.motion === 'approach') {
        const sheep = sheepPosition();
        const dx = sheep.x - wolf.x;
        const dy = sheep.y - wolf.y;
        const dist = Math.hypot(dx, dy);
        if (dist > .01) {
          const advance = Math.min(wolf.speed * dt, dist);
          wolf.x += dx / dist * advance;
          wolf.y += dy / dist * advance;
        }
        if (dist < GAME_CONFIG.wolfDangerDistance && damageImmunity <= 0) {
          damageImmunity = GAME_CONFIG.damageImmunitySeconds;
          wolf.motion = 'repelled';
          wolf.repelTime = 0;
          wolf.vx = (wolf.x - sheep.x || rand(-1, 1)) * 3;
          wolf.vy = -150;
          burst(sheep.x, sheep.y, '#ff9eb4', 20, 120);
          floatText(sheep.x, sheep.y - 55, '小心野狼！', '#ffd1de');
          shake = 1;
          health--;
          progress = Math.max(0, progress - GAME_CONFIG.damagePenalty);
          if (health <= 0) {
            updateHud();
            gameLost('wolf');
            break;
          }
        }
      } else {
        wolf.repelTime += dt;
        wolf.x += wolf.vx * dt;
        wolf.y += wolf.vy * dt;
        wolf.vy += 100 * dt;
        wolf.alpha = Math.max(0, 1 - wolf.repelTime / .55);
      }
    }
    wolves = wolves.filter((wolf) => wolf.motion === 'approach' || wolf.alpha > 0);
    updateHud();
    if (elapsed > 3.7) $('tapCue').classList.remove('show');
    $('tapCue').style.top = `${Math.min(h - 105, sheepPosition().y + spriteSize() * .7)}px`;
  }

  function updateParticles(dt) {
    particles = particles.filter(p => p.life > 0);
    for (const p of particles) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 92 * dt; p.life -= dt;
    }
    floatingText = floatingText.filter(p => p.life > 0);
    for (const p of floatingText) { p.y -= 32 * dt; p.life -= dt; }
  }

  function drawCloud(x, y, s, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#d4e9e9';
    ctx.beginPath();
    ctx.ellipse(x, y, s * .56, s * .22, 0, 0, Math.PI * 2);
    ctx.ellipse(x - s * .27, y - s * .12, s * .26, s * .22, 0, 0, Math.PI * 2);
    ctx.ellipse(x + s * .12, y - s * .15, s * .35, s * .25, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawRockWall(side, time) {
    const left = side === 'left';
    ctx.save();
    if (!left) { ctx.translate(w, 0); ctx.scale(-1, 1); }
    const width = Math.max(24, w * .09);
    const sideGrad = ctx.createLinearGradient(0, 0, width * 2, 0);
    sideGrad.addColorStop(0, '#263b52'); sideGrad.addColorStop(1, '#536678');
    ctx.fillStyle = sideGrad;
    ctx.beginPath(); ctx.moveTo(0, 0);
    for (let y = 0; y <= h + 20; y += 24) {
      const dx = width + Math.sin(y * .015 + (left ? 0 : 1.4)) * 11 + Math.sin(y * .041) * 7;
      ctx.lineTo(dx, y);
    }
    ctx.lineTo(0, h); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#9fadb489'; ctx.lineWidth = 2;
    for (let i = 0; i < 16; i++) {
      const cy = 38 + i * 62;
      const cx = 8 + (i % 3) * 8;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + 14, cy - 11); ctx.lineTo(cx + 23, cy - 7); ctx.stroke();
    }
    // 藤蔓與小葉片，純裝飾、沒有影響碰撞。
    ctx.strokeStyle = '#7aa99c'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(width + 5, h * .32); ctx.bezierCurveTo(width + 33, h * .36, width - 10, h * .44, width + 5, h * .50); ctx.stroke();
    ctx.fillStyle = '#77b59d';
    for (let i = 0; i < 5; i++) {
      const yy = h * (.35 + i * .033);
      ctx.beginPath(); ctx.ellipse(width + (i % 2 ? 8 : 18), yy, 10, 5, i % 2 ? -.6 : .6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function drawLandscape(time) {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#28435d'); bg.addColorStop(.36, '#577f88'); bg.addColorStop(.77, '#496779'); bg.addColorStop(1, '#192743');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    const haze = ctx.createRadialGradient(w * .5, h * .37, 25, w * .5, h * .4, w * .8);
    haze.addColorStop(0, '#e4e2b755'); haze.addColorStop(.68, '#d7ead316'); haze.addColorStop(1, '#152e4800');
    ctx.fillStyle = haze; ctx.fillRect(0, 0, w, h);
    for (const s of stars) {
      const alpha = .15 + .24 * (1 + Math.sin(time * .8 + s.phase)) / 2;
      ctx.fillStyle = `rgba(245,238,206,${alpha})`;
      ctx.beginPath(); ctx.arc(s.x * w, s.y * h * .74, s.size, 0, Math.PI * 2); ctx.fill();
    }
    drawCloud(w * .17 + Math.sin(time * .11) * 18, h * .27, w * .32, .18);
    drawCloud(w * .81 - Math.sin(time * .075) * 12, h * .46, w * .39, .13);
    drawCloud(w * .33 - Math.sin(time * .08) * 13, h * .69, w * .2, .09);

    // 遠山、谷底的陰影。山的層次隨畫面尺寸伸縮。
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = ['#45677944', '#324e6855', '#29465f69'][i];
      ctx.beginPath(); ctx.moveTo(-10, h);
      ctx.lineTo(-10, h * (.62 + i * .09));
      ctx.lineTo(w * .18, h * (.53 + i * .11));
      ctx.lineTo(w * .47, h * (.67 + i * .07));
      ctx.lineTo(w * .72, h * (.58 + i * .08));
      ctx.lineTo(w + 10, h * (.64 + i * .1));
      ctx.lineTo(w + 10, h); ctx.closePath(); ctx.fill();
    }
    drawRockWall('left', time);
    drawRockWall('right', time);

    // 正上方的安全平台：玩家將小羊拉到這裡即完成。
    ctx.save();
    const landY = goalY - 70;
    const edge = w * .36;
    ctx.fillStyle = '#35554f';
    ctx.beginPath(); ctx.moveTo(-5, landY - 10); ctx.lineTo(w + 5, landY - 10);
    ctx.lineTo(w + 5, landY + 16); ctx.lineTo(w - edge, landY + 16);
    ctx.lineTo(w - edge - 10, landY + 1); ctx.lineTo(edge + 10, landY + 1);
    ctx.lineTo(edge, landY + 16); ctx.lineTo(-5, landY + 16); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#98c5a0'; ctx.fillRect(0, landY - 15, w, 9);
    ctx.fillStyle = '#f5dfa2'; ctx.font = '800 12px system-ui,sans-serif';ctx.textAlign='center';
    ctx.shadowColor = '#152b36';ctx.shadowBlur=9;
    ctx.fillText('✦ 安全的家 ✦', w / 2, landY - 24);
    ctx.restore();

    // 底部危險邊界，讓玩家明確知道滑落方向。
    const endGrad = ctx.createLinearGradient(0, floorY - 15, 0, h);
    endGrad.addColorStop(0, '#c1855800'); endGrad.addColorStop(.56, '#4e3a50a8'); endGrad.addColorStop(1, '#24233f');
    ctx.fillStyle = endGrad; ctx.fillRect(0, floorY - 15, w, h - floorY + 15);
    ctx.strokeStyle = '#e9a47955'; ctx.lineWidth = 2;
    ctx.setLineDash([5, 8]); ctx.beginPath(); ctx.moveTo(36, floorY + 28); ctx.lineTo(w - 36, floorY + 28); ctx.stroke();ctx.setLineDash([]);
  }

  function drawRope(time, pos) {
    const pulleyY = goalY - 41;
    const anchorX = w / 2;
    const sw = spriteSize();
    const ringY = pos.y - sw * .37;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#332b42'; ctx.lineWidth = 11;
    ctx.beginPath(); ctx.moveTo(anchorX - 35, pulleyY - 12); ctx.lineTo(anchorX + 35, pulleyY - 12); ctx.stroke();
    ctx.strokeStyle = '#bfa77b';ctx.lineWidth = 7;
    ctx.beginPath();ctx.moveTo(anchorX - 35,pulleyY - 12);ctx.lineTo(anchorX + 35,pulleyY - 12);ctx.stroke();
    ctx.strokeStyle = '#755d43';ctx.lineWidth=8;
    ctx.beginPath();ctx.arc(anchorX,pulleyY,16,0,Math.PI*2);ctx.stroke();
    ctx.fillStyle='#e6c67c';ctx.beginPath();ctx.arc(anchorX,pulleyY,12,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#5c5349';ctx.beginPath();ctx.arc(anchorX,pulleyY,4,0,Math.PI*2);ctx.fill();
    ctx.strokeStyle = '#6d5242';ctx.lineWidth=8;
    const bend = wobble * Math.sin(time*24) * 12;
    ctx.beginPath();ctx.moveTo(anchorX,pulleyY+17);ctx.bezierCurveTo(anchorX+bend,pulleyY+50,anchorX-bend,ringY-35,anchorX-5,ringY);ctx.stroke();
    ctx.strokeStyle='#efd6a1';ctx.lineWidth=3;
    ctx.beginPath();ctx.moveTo(anchorX-1,pulleyY+17);ctx.bezierCurveTo(anchorX+bend-1,pulleyY+50,anchorX-bend-1,ringY-35,anchorX-6,ringY);ctx.stroke();
    ctx.restore();
  }

  function drawSheep(time, pos) {
    const s = spriteSize();
    const bob = Math.sin(time * 3.9) * 2.2;
    const angle = Math.sin(time * 1.8) * .025 + wobble * Math.sin(time * 20) * .1;
    ctx.save();ctx.translate(pos.x, pos.y + bob);ctx.rotate(angle);
    if (damageImmunity > 0 && Math.floor(time * 12) % 2 === 0) ctx.globalAlpha=.58;
    ctx.shadowColor='#13263b90';ctx.shadowBlur=18;ctx.shadowOffsetY=8;
    if (sheepImage.complete && sheepImage.naturalWidth) {
      ctx.drawImage(sheepImage, -s*.52, -s*.5, s*1.05, s*1.04);
    } else {
      ctx.fillStyle='#fff8e7';ctx.beginPath();ctx.arc(0,0,s*.41,0,Math.PI*2);ctx.fill();
      ctx.fillStyle='#ffc7b0';ctx.beginPath();ctx.arc(0,-4,s*.23,0,Math.PI*2);ctx.fill();
      ctx.fillStyle='#353b54';ctx.beginPath();ctx.arc(-10,-5,3,0,Math.PI*2);ctx.arc(10,-5,3,0,Math.PI*2);ctx.fill();
    }
    ctx.restore();
    // 只在救援開始時輕微提示可點擊區。
    if (state === 'playing' && elapsed < 5) {
      ctx.save();ctx.globalAlpha=.1+.12*(1+Math.sin(time*4))/2;ctx.strokeStyle='#fff5ba';ctx.lineWidth=3;
      ctx.beginPath();ctx.arc(pos.x,pos.y,s*.58,0,Math.PI*2);ctx.stroke();ctx.restore();
    }
  }

  function drawWolf(wolf, time) {
    const s = Math.max(65, Math.min(81, w * .21));
    const bounce = Math.sin(time * 9 + wolf.phase) * 3;
    ctx.save();ctx.translate(wolf.x,wolf.y+bounce);
    // 由右側來的野狼朝左，其餘方向動態面向小羊。
    const facingLeft = wolf.motion === 'approach' ? wolf.x > w/2 : wolf.vx > 0;
    if (facingLeft) ctx.scale(-1,1);
    if (wolf.motion === 'repelled') ctx.rotate((wolf.repelTime * 5) * (facingLeft ? -1 : 1));
    ctx.globalAlpha = wolf.alpha;
    ctx.shadowColor='#1423418a';ctx.shadowBlur=9;ctx.shadowOffsetY=6;
    if (wolfImage.complete && wolfImage.naturalWidth) {
      ctx.drawImage(wolfImage,-s*.55,-s*.5,s*1.1,s);
    } else {
      ctx.fillStyle='#424869';ctx.beginPath();ctx.ellipse(0,0,s*.42,s*.35,0,0,Math.PI*2);ctx.fill();
      ctx.beginPath();ctx.moveTo(-25,-15);ctx.lineTo(-20,-40);ctx.lineTo(-5,-25);ctx.moveTo(5,-25);ctx.lineTo(22,-40);ctx.lineTo(23,-15);ctx.fill();
      ctx.fillStyle='#ffdd8d';ctx.beginPath();ctx.arc(-12,-2,3,0,Math.PI*2);ctx.arc(13,-2,3,0,Math.PI*2);ctx.fill();
    }
    ctx.restore();
  }

  function drawParticles() {
    ctx.save();
    for (const p of particles) {
      ctx.globalAlpha = clamp(p.life / p.maxLife,0,1);
      ctx.fillStyle=p.color;
      if (p.shape === 'star') {
        ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.life*3);
        ctx.beginPath();
        for (let i=0;i<8;i++){const r=i%2===0?p.size*1.65:p.size*.5;const a=i*Math.PI/4;ctx.lineTo(Math.cos(a)*r,Math.sin(a)*r);}
        ctx.closePath();ctx.fill();ctx.restore();
      } else {ctx.beginPath();ctx.arc(p.x,p.y,p.size,0,Math.PI*2);ctx.fill();}
    }
    ctx.textAlign='center';ctx.font='900 16px ui-rounded, system-ui, sans-serif';
    for (const f of floatingText) {
      ctx.globalAlpha=clamp(f.life/.75,0,1);ctx.fillStyle='#263854';ctx.lineWidth=4;
      ctx.strokeText(f.text,f.x,f.y);ctx.fillStyle=f.color;ctx.fillText(f.text,f.x,f.y);
    }
    ctx.restore();
  }

  function draw(time) {
    ctx.save();
    if (shake>0) ctx.translate(Math.sin(time*50)*shake*4,Math.cos(time*53)*shake*4);
    drawLandscape(time);
    const pos = sheepPosition();
    drawRope(time,pos);
    for (const wolf of wolves) drawWolf(wolf,time);
    drawSheep(time,pos);
    drawParticles();
    ctx.restore();
  }

  function frame(now) {
    const dt = Math.min((now - lastFrameAt) / 1000, .05);
    lastFrameAt = now;
    if (!document.hidden) {
      if (state === 'playing' && !pausedForHelp) simulate(dt);
      updateParticles(dt);
      draw(now / 1000);
    }
    requestAnimationFrame(frame);
  }

  function shareToLine() {
    const currentLink = window.location.protocol === 'https:'
      ? `\n\n快來玩：${window.location.href.split('#')[0]}` : '';
    const shareUrl = `https://line.me/R/share?text=${encodeURIComponent(SHARE_MESSAGE + currentLink)}`;
    const opened = window.open(shareUrl, '_blank', 'noopener,noreferrer');
    if (!opened) window.location.assign(shareUrl);
  }

  function roundedRect(c, x, y, rw, rh, radius) {
    const r = Math.min(radius, rw / 2, rh / 2);
    c.beginPath();c.moveTo(x+r,y);c.arcTo(x+rw,y,x+rw,y+rh,r);
    c.arcTo(x+rw,y+rh,x,y+rh,r);c.arcTo(x,y+rh,x,y,r);
    c.arcTo(x,y,x+rw,y,r);c.closePath();
  }

  function makePoster() {
    // 繪製真正的 PNG 圖卡；不使用截圖函式或外部繪圖套件。
    const poster=document.createElement('canvas');poster.width=1080;poster.height=1350;
    const c=poster.getContext('2d');
    const grad=c.createLinearGradient(0,0,1080,1350);
    grad.addColorStop(0,'#42827c');grad.addColorStop(.46,'#2b6071');grad.addColorStop(1,'#243451');
    c.fillStyle=grad;c.fillRect(0,0,1080,1350);
    c.save();c.strokeStyle='#f7d58e';c.lineWidth=7;roundedRect(c,42,42,996,1266,42);c.stroke();c.restore();
    c.fillStyle='#f9dc9a';c.textAlign='center';c.font='900 27px "Microsoft JhengHei",sans-serif';
    c.fillText('拯救小羊  ·  福音邀請',540,106);
    c.fillStyle='#ffe4a8';
    c.beginPath();c.arc(540,298,180,0,Math.PI*2);c.fill();
    if(sheepImage.complete && sheepImage.naturalWidth)c.drawImage(sheepImage,368,138,344,342);
    c.fillStyle='#e8f4eb';c.font='700 33px "Microsoft JhengHei",sans-serif';
    c.fillText('你願意和我一起，分享這份盼望嗎？',540,545);
    c.fillStyle='#ffebaa';c.font='900 167px system-ui,sans-serif';
    c.fillText('12/24',540,755);
    c.fillStyle='#e1e9df';c.font='700 32px "Microsoft JhengHei",sans-serif';
    c.fillText('THURSDAY  ·  星期四',540,809);
    c.strokeStyle='#f4d7a0';c.lineWidth=2;c.beginPath();c.moveTo(180,851);c.lineTo(900,851);c.stroke();
    c.fillStyle='#fff7e5';c.font='900 76px "Microsoft JhengHei",sans-serif';
    c.fillText('青職福音聚會',540,944);
    c.font='700 38px "Microsoft JhengHei",sans-serif';
    c.fillText('邀請一位朋友來，',540,1045);
    c.fillText('一起分享福音與盼望。',540,1108);
    c.fillStyle='#f3d591';c.font='800 25px "Microsoft JhengHei",sans-serif';
    c.fillText('① 我會參加嗎？  ② 我會邀請幾個人？',540,1210);
    c.fillText('玩完遊戲，填寫你的回覆。',540,1250);
    return poster;
  }

  async function savePoster() {
    try {
      const poster=makePoster();
      const blob=await new Promise(resolve=>poster.toBlob(resolve,'image/png'));
      if(!blob)throw new Error('無法產生圖卡');
      const blobUrl=URL.createObjectURL(blob);
      const a=document.createElement('a');a.href=blobUrl;a.download='拯救小羊_1224青職福音聚會.png';
      document.body.appendChild(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(blobUrl),10000);
      showToast('已產生 PNG 圖卡');
    }catch(err){
      console.error(err);
      showToast('無法儲存，請直接截圖宣傳圖卡',2200);
    }
  }

  // 成功圖卡內的回覆，正式 GAS 網頁採 google.script.run 寫入試算表。
  // 直接開啟本機 HTML 時，僅供試玩，不會假裝已經寫入 Google 試算表。
  const responseForm = $('responseForm');
  const attendDetails = $('attendDetails');
  const responseStatus = $('responseStatus');
  const isGas = Boolean(window.google && google.script && google.script.run);
  if (isGas) $('previewNotice').hidden = true;

  function setResponseStatus(message, error = false) {
    responseStatus.textContent = message;
    responseStatus.classList.toggle('error', error);
  }

  function updateAttendDetails() {
    const answer = responseForm.querySelector('input[name="attend"]:checked');
    const needDetails = Boolean(answer && answer.value === '會');
    attendDetails.hidden = !needDetails;
    for (const id of ['careZone','district','fullName']) $(id).required = needDetails;
  }

  responseForm.querySelectorAll('input[name="attend"]').forEach(input =>
    input.addEventListener('change', () => { updateAttendDetails(); setResponseStatus(''); }));

  function countStep(delta) {
    const input = $('inviteCount');
    const current = Number(input.value) || 0;
    input.value = String(Math.max(0, Math.min(99, current + delta)));
  }
  $('minusCount').addEventListener('click', () => countStep(-1));
  $('plusCount').addEventListener('click', () => countStep(1));

  function getSubmissionId() {
    // 本機持續使用同一組回覆編號，重新送出可更新而非累積重複資料。
    const key = 'rescueSheepSubmissionId_v1';
    try {
      let id = localStorage.getItem(key);
      if (!id) {
        id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() :
          `RS-${Date.now()}-${Math.random().toString(36).slice(2, 13)}`;
        localStorage.setItem(key, id);
      }
      return id;
    } catch (_) {
      return `RS-${Date.now()}-${Math.random().toString(36).slice(2, 13)}`;
    }
  }

  responseForm.addEventListener('submit', ev => {
    ev.preventDefault();
    const answer = responseForm.querySelector('input[name="attend"]:checked');
    const inviteValue = String($('inviteCount').value).trim();
    const inviteCount = Number(inviteValue);
    if (!answer) { setResponseStatus('請先回答是否會參加。', true); return; }
    if (!inviteValue || !Number.isInteger(inviteCount) || inviteCount < 0 || inviteCount > 99) {
      setResponseStatus('邀請人數請輸入 0 至 99 的整數。', true); return;
    }
    const attend = answer.value === '會';
    const careZone = $('careZone').value.trim();
    const district = $('district').value.trim();
    const fullName = $('fullName').value.trim();
    if (attend && (!careZone || !district || !fullName)) {
      setResponseStatus('選擇會參加者，請填寫照顧區、大區、姓名。', true);
      return;
    }
    const payload = {submissionId:getSubmissionId(),attend: answer.value,inviteCount,
      careZone: attend ? careZone : '',district: attend ? district : '',
      fullName: attend ? fullName : '',wolvesHit,gameDuration};
    const button = $('submitResponseBtn');
    button.disabled = true;
    setResponseStatus('正在儲存回覆…');
    if (isGas) {
      google.script.run.withSuccessHandler(result => {
        button.disabled = false;
        if (result && result.ok) setResponseStatus('✓ 已成功送出！回覆已寫入 Google 試算表。');
        else setResponseStatus('儲存未完成，請再試一次。', true);
      }).withFailureHandler(err => {
        button.disabled = false;
        console.error(err);
        setResponseStatus('儲存失敗，請檢查網路並重新送出。', true);
      }).saveResponse(payload);
    } else {
      try {
        localStorage.setItem('rescueSheepPreviewResponse_v1',JSON.stringify(payload));
        setResponseStatus('✓ 預覽資料已暫存此裝置；正式部署後才能寫入試算表。');
      } catch (_) {setResponseStatus('此瀏覽器禁止本機儲存；正式部署後才能送出。', true);}
      button.disabled = false;
    }
  });

  function openHelp() { if(state==='playing')pausedForHelp=true;showOnly('help'); }
  function closeHelp() { pausedForHelp=false;showOnly(state==='cover'?'cover':state==='intro'?'intro':state==='won'?'success':state==='lost'?'fail':null);lastFrameAt=performance.now(); }
  $('enterBtn').addEventListener('click', () => { state='intro'; showOnly('intro'); });
  $('startBtn').addEventListener('click',resetGame);
  $('retryBtn').addEventListener('click',resetGame);
  $('againBtn').addEventListener('click',resetGame);
  $('lineShareBtn').addEventListener('click',shareToLine);
  $('saveCardBtn').addEventListener('click',savePoster);
  $('infoBtn').addEventListener('click',openHelp);
  $('closeHelpBtn').addEventListener('click',closeHelp);
  canvas.addEventListener('pointerdown',handleTap,{passive:false});
  canvas.addEventListener('contextmenu',ev=>ev.preventDefault());
  window.addEventListener('resize',resize,{passive:true});
  window.addEventListener('orientationchange',resize,{passive:true});
  document.addEventListener('visibilitychange',()=>{lastFrameAt=performance.now();});
  document.addEventListener('keydown',ev=>{
    if(ev.key==='Escape' && overlayMap.help.classList.contains('visible')) closeHelp();
  });

  resize();updateHud();showOnly('cover');requestAnimationFrame(frame);
})();
