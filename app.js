import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, signInAnonymously, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
  getDatabase, ref, set, get, update, onValue, onDisconnect, push,
  runTransaction
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const CONFIG = window.MIDNIGHT_FIREBASE_CONFIG;
const AVATARS = ['ghost','fox','panda','cat','alien','owl','robot','tiger','bear','wolf','dragon'];
const WORDS = {
  en: ['NIGHT','CASTLE','SHADOW','OCEAN','FIRE','DRAGON','STAR','MOON','KING','BLADE','MUSIC','WOLF','HERO','STORM','SPIDER','LASER','GHOST','TIGER','SPACE','CROWN','PIXEL','MAGIC','CHAOS','NINJA','ROBOT','RIVER','DESERT','PIRATE','ROCKET','FOREST','DIAMOND','ORBIT','CLOUD','MIRROR','THUNDER','GARDEN','SILVER','BRIDGE','COOKIE','ANCHOR','EAGLE','COMET','TOWER','BUTTON','JUNGLE','SWORD','CAMERA','TRAIN','ISLAND','PLANET','PAPER','CANDLE','CHESS','BOTTLE','PILOT','CAMP','CIRCLE','WAVE','GUITAR','FROST','MASK','MAP','GIANT','TUNNEL','WIZARD','SHELL','CLOCK','CAVE','BEE','ORANGE','PENCIL','PUMPKIN','SATELLITE','DIARY','SAND','VOLCANO','LANTERN','TICKET','PENGUIN','MOUNTAIN','KEY','PARK','SCHOOL','ENGINE','JACKET','CUP','BASKET','SNAKE','BRAIN','JELLY','ROPE','BAND','MOUSE','BANK','SPRING','COLD','LIGHT','CHARGE'],
  ar: ['قمر','نجم','ليل','ظل','قلعة','بحر','نار','تنين','ملك','سيف','موسيقى','ذئب','بطل','عاصفة','عنكبوت','ليزر','شبح','نمر','فضاء','تاج','سحر','روبوت','نهر','صحراء','قرصان','صاروخ','غابة','ألماس','مدار','سحابة','مرآة','رعد','حديقة','فضة','جسر','نسر','بركان','جزيرة','كوكب','ورقة','شمعة','زجاجة','طيار','مخيم','دائرة','موجة','غيتار','صقيع','قناع','خريطة','عملاق','نفق','ساحر','صدفة','ساعة','كهف','نحلة','برتقال','قلم','يقطين','مذكرة','رمل','فانوس','تذكرة','بطريق','جبل','مفتاح','مدرسة','محرك','سترة','كوب','سلة','ثعبان','عقل','حبل','فريق','فأر','بنك','ربيع','برد','ضوء','شاحن','كرة','باب','نافذة','مدينة','قهوة','مصباح','مطر','كتاب','قلب','طريق','خوذة','درع','مجرة','سفينة','جناح','نخلة']
};

let app, auth, db, uid = null;
let profile = loadProfile();
let selectedAvatar = profile.avatar || 'avatar:ghost';
let uploadedAvatar = null;
let currentRoomCode = null;
let roomMeta = null;
let roomPlayers = {};
let roomGame = null;
let roomChat = [];
let roomLogs = [];
let keyMap = {};
let currentUnsubscribers = [];
let stopKeyListener = null;
let loadedSecretCards = new Set();
let toastTimer = null;
let pendingRoomCode = new URLSearchParams(location.search).get('room');
let processingGuess = false;
let activeBoardId = null;

function loadProfile() {
  try {
    const value = JSON.parse(localStorage.getItem('midnightProfile') || 'null');
    return value && typeof value === 'object' ? { name: String(value.name || '').slice(0,20), avatar: value.avatar || 'avatar:ghost' } : { name: '', avatar: 'avatar:ghost' };
  } catch { return { name: '', avatar: 'avatar:ghost' }; }
}
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}
function avatarSource(value) {
  if (typeof value === 'string' && value.startsWith('data:image/')) return value;
  const id = String(value || 'ghost').replace(/^avatar:/,'');
  return AVATARS.includes(id) ? `./avatars/${id}.svg` : './avatars/ghost.svg';
}
function avatarHtml(value, extra = '') {
  return `<img class="avatar ${extra}" src="${escapeHtml(avatarSource(value))}" alt="" loading="lazy">`;
}
function updateHeaderProfile() {
  $('#headerAvatar').src = avatarSource(profile.avatar);
  $('#headerName').textContent = profile.name || 'لاعب';
}
function toast(message) {
  const node = $('#toast');
  node.textContent = message;
  node.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.add('hidden'), 3500);
}
function showProfile() {
  selectedAvatar = profile.avatar || 'avatar:ghost';
  uploadedAvatar = selectedAvatar.startsWith('data:image/') ? selectedAvatar : null;
  $('#playerName').value = profile.name || '';
  $('#avatarFile').value = '';
  renderAvatarPicker();
  $('#profileModal').classList.remove('hidden');
  setTimeout(() => $('#playerName').focus(), 60);
}
function closeProfile() { $('#profileModal').classList.add('hidden'); }
function cleanName(value, max = 20) { return String(value || '').replace(/[<>\u0000-\u001F]/g,'').trim().slice(0,max); }
function randomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i=0;i<6;i++) code += chars[Math.floor(Math.random()*chars.length)];
  return code;
}
function shuffle(list) {
  const out = [...list];
  for (let i=out.length-1;i>0;i--) { const j=Math.floor(Math.random()*(i+1)); [out[i],out[j]]=[out[j],out[i]]; }
  return out;
}
function makeBoard(language, customWords = []) {
  const base = WORDS[language === 'ar' ? 'ar' : 'en'];
  const cleaned = customWords.map(word => String(word).trim().slice(0,22)).filter(Boolean);
  const unique = new Map();
  [...cleaned, ...base].forEach(word => unique.set(word.toLocaleLowerCase(), word));
  const words = shuffle([...unique.values()]).slice(0,25);
  while(words.length < 25) words.push(`${language === 'ar' ? 'كلمة' : 'WORD'}${words.length+1}`);
  const startTeam = Math.random() < .5 ? 'red' : 'blue';
  const redCount = startTeam === 'red' ? 9 : 8;
  const blueCount = startTeam === 'blue' ? 9 : 8;
  const assignments = shuffle([...Array(redCount).fill('red'), ...Array(blueCount).fill('blue'), ...Array(7).fill('neutral'), 'assassin']);
  return {
    cards: words.map(text => ({text, revealed:false})),
    keys: Object.fromEntries(assignments.map((team,index) => [String(index),team])),
    game: {started:true,boardId:`${Date.now()}-${Math.random().toString(36).slice(2,8)}`,currentTeam:startTeam,startTeam,clue:null,guessesLeft:0,turnNumber:1,winner:null,turnStartedAt:Date.now(),turnDuration:120,remaining:{red:redCount,blue:blueCount},pendingGuessIndex:null,pendingGuessBy:null}
  };
}
function logMessage(text, team='system') {
  if (!currentRoomCode) return Promise.resolve();
  const item = {text,team,at:Date.now()};
  return set(push(ref(db, `rooms/${currentRoomCode}/logs`)), item).catch(err => console.warn('Log write failed',err));
}
function cardsArray(value) {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== 'object') return [];
  return Object.keys(value).sort((a,b)=>Number(a)-Number(b)).map(key=>value[key]);
}
function switchTurn(game) {
  game.currentTeam = game.currentTeam === 'red' ? 'blue' : 'red';
  game.clue = null;
  game.guessesLeft = 0;
  game.turnNumber = (game.turnNumber || 1) + 1;
  game.turnStartedAt = Date.now();
  game.pendingGuessIndex = null;
  game.pendingGuessBy = null;
}
function stopRoomListeners() {
  currentUnsubscribers.forEach(unsub => { try { unsub(); } catch {} });
  currentUnsubscribers = [];
  if (stopKeyListener) { stopKeyListener(); stopKeyListener = null; }
}
function homeView() {
  if (currentRoomCode && uid && db) set(ref(db,`${roomBase(currentRoomCode)}/players/${uid}/online`),false).catch(()=>{});
  stopRoomListeners();
  currentRoomCode = null; roomMeta=null; roomPlayers={}; roomGame=null; roomChat=[]; roomLogs=[]; keyMap={}; loadedSecretCards.clear(); activeBoardId=null;
  $('#roomView').classList.add('hidden');
  $('#homeView').classList.remove('hidden');
  document.title = 'MIDNIGHT — Codenames';
  const url = new URL(location.href); url.searchParams.delete('room'); history.replaceState({},'',url.toString());
}
function roomBase(code) { return `rooms/${code}`; }
function memberRef(code, memberUid = uid) { return ref(db, `${roomBase(code)}/players/${memberUid}`); }
function isMember() { return Boolean(uid && currentRoomCode && roomPlayers[uid]); }
function setRoomUrl(code) {
  const url = new URL(location.href); url.searchParams.set('room',code); history.replaceState({},'',url.toString());
}
function getInviteUrl(code) {
  const url = new URL(location.href); url.searchParams.set('room',code); return url.toString();
}
async function addMemberLog(code, text, team='system') {
  await set(push(ref(db,`${roomBase(code)}/logs`)),{text,team,at:Date.now()});
}
async function createRoom(event) {
  event.preventDefault();
  if (!uid || !db) return toast('جاري الاتصال بالخدمة. جرّب مرة ثانية بعد لحظة.');
  if (!profile.name) return showProfile();
  const name = cleanName($('#roomName').value,30) || `غرفة ${profile.name}`;
  const language = $('#wordLanguage').value === 'ar' ? 'ar' : 'en';
  const customWords = $('#customWords').value.split(/[\n,،]+/).map(w=>w.trim()).filter(Boolean).slice(0,50);
  const code = randomCode();
  const now = Date.now();
  try {
    await set(ref(db,`${roomBase(code)}/meta`),{name,hostUid:uid,language,customWords,createdAt:now});
    await set(memberRef(code),{uid,name:profile.name,avatar:profile.avatar,team:null,role:null,online:true,joinedAt:now});
    await set(ref(db,`${roomBase(code)}/game`),{started:false,boardId:null,cards:[],currentTeam:null,clue:null,guessesLeft:0,turnNumber:0,winner:null,turnStartedAt:null,turnDuration:120,remaining:{red:0,blue:0},pendingGuessIndex:null,pendingGuessBy:null});
    await addMemberLog(code,`${profile.name} أنشأ الغرفة`);
    await enterRoom(code);
    toast('تم إنشاء الغرفة. انسخ الرابط وأرسله لأصحابك.');
  } catch (error) { console.error(error); toast(friendlyError(error)); }
}
async function joinRoom(code) {
  if (!uid || !db) return toast('جاري الاتصال بالخدمة. جرّب مرة ثانية بعد لحظة.');
  if (!profile.name) { pendingRoomCode = code; showProfile(); return; }
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(cleanCode)) return toast('رمز الغرفة غير صحيح.');
  try {
    const metaSnap = await get(ref(db,`${roomBase(cleanCode)}/meta`));
    if (!metaSnap.exists()) return toast('لم نعثر على الغرفة. تأكد من الرابط أو الرمز.');
    const now = Date.now();
    const playerPath = memberRef(cleanCode);
    const oldPlayerSnap = await get(playerPath);
    const old = oldPlayerSnap.val() || {};
    await set(playerPath,{...old,uid,name:profile.name,avatar:profile.avatar,team:old.team || null,role:old.role || null,online:true,joinedAt:old.joinedAt || now});
    await onDisconnect(ref(db,`${roomBase(cleanCode)}/players/${uid}/online`)).set(false);
    currentRoomCode = cleanCode;
    setRoomUrl(cleanCode);
    attachRoomListeners(cleanCode);
    await addMemberLog(cleanCode,`${profile.name} دخل الغرفة`);
    toast('دخلت الغرفة بنجاح.');
  } catch (error) { console.error(error); toast(friendlyError(error)); }
}
async function enterRoom(code) {
  currentRoomCode = code;
  setRoomUrl(code);
  await onDisconnect(ref(db,`${roomBase(code)}/players/${uid}/online`)).set(false);
  attachRoomListeners(code);
}
function attachRoomListeners(code) {
  stopRoomListeners();
  currentRoomCode = code;
  const base = roomBase(code);
  currentUnsubscribers.push(onValue(ref(db,`${base}/meta`),snap=>{roomMeta=snap.val();renderRoom();}));
  currentUnsubscribers.push(onValue(ref(db,`${base}/players`),snap=>{
    roomPlayers = snap.val() || {};
    const me = roomPlayers[uid];
    if (me?.role === 'spymaster') {
      subscribeToPrivateKeys(base);
    } else {
      if (stopKeyListener) { stopKeyListener(); stopKeyListener=null; }
      keyMap = Object.fromEntries(Object.entries(keyMap).filter(([index])=>cardsArray(roomGame?.cards)[Number(index)]?.revealed));
    }
    renderRoom();
  }));
  currentUnsubscribers.push(onValue(ref(db,`${base}/game`),snap=>{
    const incoming = snap.val();
    const incomingBoardId = incoming?.boardId || null;
    if (incomingBoardId !== activeBoardId) {
      activeBoardId = incomingBoardId;
      keyMap = {};
      loadedSecretCards.clear();
      if (stopKeyListener) { stopKeyListener(); stopKeyListener=null; }
      if (roomPlayers[uid]?.role === 'spymaster') subscribeToPrivateKeys(base);
    }
    roomGame = incoming;
    renderRoom();
    recoverRevealedCards();
    if (roomGame?.pendingGuessIndex !== null && roomGame?.pendingGuessIndex !== undefined) recoverPendingGuess(roomGame.pendingGuessIndex);
  }));
  currentUnsubscribers.push(onValue(ref(db,`${base}/chat`),snap=>{
    roomChat = Object.values(snap.val() || {}).sort((a,b)=>(a.at||0)-(b.at||0)).slice(-60);
    renderRoom();
  }));
  currentUnsubscribers.push(onValue(ref(db,`${base}/logs`),snap=>{
    roomLogs = Object.values(snap.val() || {}).sort((a,b)=>(a.at||0)-(b.at||0)).slice(-60);
    renderRoom();
  }));
}
function subscribeToPrivateKeys(base) {
  if (stopKeyListener) return;
  stopKeyListener = onValue(ref(db,`${base}/keys`),secretSnap=>{
    keyMap = secretSnap.val() || {};
    renderRoom();
  },err=>{console.warn('Private key read denied',err);});
}
async function recoverRevealedCards() {
  if (!currentRoomCode || !roomGame?.cards) return;
  const cards = cardsArray(roomGame.cards);
  for (let index=0; index<cards.length; index++) {
    if (cards[index]?.revealed && keyMap[index] == null && !loadedSecretCards.has(index)) {
      loadedSecretCards.add(index);
      try {
        const snap = await get(ref(db,`${roomBase(currentRoomCode)}/keys/${index}`));
        if (snap.exists()) { keyMap[index] = snap.val(); renderRoom(); }
      } catch { /* Hidden unrevealed cards are intentionally unreadable. */ }
    }
  }
}
function normalizeRoom() {
  if (!roomMeta || !roomGame) return null;
  const players = Object.entries(roomPlayers).map(([key,p])=>({...p,key,online:p.online!==false,isHost:key===roomMeta.hostUid}));
  const viewer = players.find(p=>p.key===uid) || {};
  const cards = cardsArray(roomGame.cards);
  return {
    code:currentRoomCode,name:roomMeta.name || 'غرفة MIDNIGHT',hostUid:roomMeta.hostUid,options:roomMeta,
    players,game:{...roomGame,cards:cards.map((card,index)=>({...card,team:keyMap[index] || null}))},
    logs:roomLogs,chat:roomChat,viewer:{...viewer,isHost:uid===roomMeta.hostUid}
  };
}
function playerRoleLabel(role) { return role==='spymaster'?'قائد التجسس':role==='operative'?'لاعب التخمين':'مشاهد'; }
function renderPlayerList(players, team) {
  const list = players.filter(p=>p.team===team);
  if (!list.length) return '<div class="empty-team">لا يوجد لاعبون بعد</div>';
  return `<div class="player-list">${list.map(player=>`<div class="player-row">${avatarHtml(player.avatar)}<div class="player-info"><strong>${escapeHtml(player.name)} ${player.isHost?'<span class="host-mark">★</span>':''}</strong><small>${player.online?playerRoleLabel(player.role):'غير متصل'}</small></div>${player.role?`<span class="role-chip">${player.role==='spymaster'?'SPY':'FIELD'}</span>`:''}</div>`).join('')}</div>`;
}
function renderAllPlayers(players) {
  const list = players.filter(p=>p.team==='spectator');
  if (!list.length) return '';
  return `<section class="room-card"><div class="room-card-heading"><h3>المشاهدون</h3><span class="muted-count">${list.length}</span></div><div class="player-list">${list.map(p=>`<div class="player-row">${avatarHtml(p.avatar)}<div class="player-info"><strong>${escapeHtml(p.name)}</strong><small>${p.online?'يتابع المباراة':'غير متصل'}</small></div></div>`).join('')}</div></section>`;
}
function formatTime(time) { try{return new Date(time).toLocaleTimeString('ar',{hour:'2-digit',minute:'2-digit'});}catch{return '';} }
function renderLogs(logs) {
  if (!logs.length) return '<div class="empty-team">لا توجد أحداث حتى الآن</div>';
  return [...logs].reverse().map(item=>`<div class="log-entry ${item.team==='red'?'red-log':item.team==='blue'?'blue-log':'system-log'}">${escapeHtml(item.text)}<time>${formatTime(item.at)}</time></div>`).join('');
}
function renderChat(messages) {
  if (!messages.length) return '<div class="empty-team">ابدأوا الحديث…</div>';
  return messages.map(m=>`<div class="chat-message">${avatarHtml(m.avatar)}<div class="chat-body"><strong>${escapeHtml(m.name)}</strong><p>${escapeHtml(m.text)}</p></div></div>`).join('');
}
function renderBoard(room) {
  const game=room.game, viewer=room.viewer;
  const remaining=game.remaining||{red:0,blue:0};
  const teamName=game.currentTeam==='red'?'الأحمر':'الأزرق';
  const clue=game.clue?`<div class="clue-strip"><span class="clue-title">التلميح الحالي</span><strong>${escapeHtml(game.clue.word)}</strong><span class="clue-count">${game.clue.number}</span><span class="clue-title">بواسطة ${escapeHtml(game.clue.by)}</span></div>`:`<div class="clue-strip empty">بانتظار قائد فريق ${teamName} لإعطاء التلميح</div>`;
  const cards=game.cards.map((card,index)=>{
    const hasKey=Boolean(card.team);
    const klass=card.revealed&&hasKey?`${card.team} revealed`:viewer.role==='spymaster'&&hasKey?card.team:'key-hidden';
    const canGuess=game.started&&!game.winner&&game.clue&&!card.revealed&&viewer.role==='operative'&&viewer.team===game.currentTeam&&game.pendingGuessIndex==null;
    return `<button type="button" class="word-card ${klass}" data-card-index="${index}" ${canGuess?'':'disabled'}>${escapeHtml(card.text)}</button>`;
  }).join('');
  const isSpy=viewer.role==='spymaster'&&viewer.team===game.currentTeam;
  const isOperative=viewer.role==='operative'&&viewer.team===game.currentTeam;
  let clueForm='';
  if(isSpy&&!game.clue&&!game.winner){clueForm=`<form class="clue-form" id="clueForm"><div class="clue-input-wrap"><label for="clueWord">التلميح</label><input id="clueWord" maxlength="24" placeholder="مثلاً: فضاء" required></div><div class="clue-number"><label for="clueNumber">العدد</label><input id="clueNumber" type="number" min="0" max="9" value="2" required></div><button class="button button-primary" type="submit">إرسال التلميح</button></form>`;}
  else if(isSpy&&game.clue){clueForm='<p class="board-help">وصل التلميح لفريقك. انتظر التخمين.</p>';}
  else if(isOperative&&game.clue){clueForm='<div class="end-turn-row"><button type="button" class="button button-secondary" id="endTurnButton">إنهاء دور الفريق</button></div>';}
  const winner=game.winner?`<div class="winner-banner">🏆 فاز الفريق ${game.winner==='red'?'الأحمر':'الأزرق'}! ${viewer.isHost?'تقدر تبدأ لوحة جديدة.':'بانتظار المضيف للجولة القادمة.'}</div>`:'';
  const busy=game.pendingGuessIndex!=null?'<p class="board-help">يتم تسجيل التخمين…</p>':'';
  return `<section class="game-stage"><div class="game-stage-heading"><h2>لوحة Codenames</h2><span class="game-status">${game.winner?'انتهت المباراة':`الدور ${game.turnNumber} · الفريق ${teamName}`} · <b class="timer-chip" id="turnTimer">02:00</b></span></div><div class="team-scorebar"><div class="score-team red"><strong>🔴 الأحمر</strong><b>${remaining.red}</b></div><div class="game-center-label"><strong>CODENAMES</strong><small>فكّروا قبل الاختيار</small></div><div class="score-team blue"><strong>🔵 الأزرق</strong><b>${remaining.blue}</b></div></div>${winner}${clue}<div class="board">${cards}</div><p class="board-help">${viewer.role==='spymaster'?'أنت ترى ألوان الكلمات. لا تضغط على البطاقات.':'اختر بطاقة بعد ظهور تلميح قائد فريقك.'}</p>${busy}${clueForm}</section>`;
}
function renderPreGame(room) {
  const players=room.players;
  const isHost=room.viewer.isHost;
  const slots=[['الأحمر · قائد التجسس','red','spymaster'],['الأحمر · لاعب التخمين','red','operative'],['الأزرق · قائد التجسس','blue','spymaster'],['الأزرق · لاعب التخمين','blue','operative']];
  const ready=slots.filter(([,team,role])=>players.some(p=>p.team===team&&p.role===role)).length;
  return `<div class="pre-game"><div class="pre-game-mark">M</div><h3>الغرفة جاهزة للّعب</h3><p>كل فريق يحتاج قائداً يعطي التلميحات ولاعباً يحاول اكتشاف الكلمات. اختاروا أماكنكم من القائمة الجانبية.</p><div class="ready-seats">${ready} / 4 مقاعد أساسية مكتملة</div>${isHost?`<button class="button button-primary" id="startGameButton" type="button" ${ready<4?'disabled':''}>ابدأ المباراة</button>`:'<span class="start-note">مضيف الغرفة سيبدأ المباراة عند جاهزية الفريقين.</span>'}</div>`;
}
function renderRoom() {
  const room=normalizeRoom();
  if(!room||!currentRoomCode) return;
  $('#homeView').classList.add('hidden');
  $('#roomView').classList.remove('hidden');
  document.title=`${room.name} — MIDNIGHT`;
  const players=room.players,viewer=room.viewer,game=room.game;
  const redCount=players.filter(p=>p.team==='red').length,blueCount=players.filter(p=>p.team==='blue').length;
  const myTeam=viewer.team||'red',myRole=viewer.role||'operative';
  const canChoose=!game.started||Boolean(game.winner);
  const roleOptions=myTeam==='spectator'?'<option value="spectator" selected>مشاهد</option>':`<option value="operative" ${myRole==='operative'?'selected':''}>لاعب التخمين</option><option value="spymaster" ${myRole==='spymaster'?'selected':''}>قائد التجسس</option>`;
  const reset=viewer.isHost&&game.started?'<button class="small-action" id="resetGameButton" type="button">لوحة جديدة</button>':'';
  $('#roomContent').innerHTML=`
    <div class="room-topbar"><div class="room-title-wrap"><button type="button" class="room-back" id="backHome" aria-label="العودة">←</button><div><h1>${escapeHtml(room.name)}</h1><div class="room-title-meta">غرفة خاصة · ${players.length} لاعب · ${game.started&&!game.winner?'مباراة جارية':'ردهة انتظار'}</div></div></div><div class="room-top-actions"><div class="code-pill"><span>CODE</span><strong>${escapeHtml(room.code)}</strong></div><button class="small-action" id="copyInvite" type="button">نسخ رابط الدعوة ↗</button>${reset}</div></div>
    <div class="room-layout">
      <aside class="room-sidebar">
        <section class="room-card team-card red-team"><div class="room-card-heading"><div class="team-title"><i class="team-marker red"></i><h3>الفريق الأحمر</h3></div><span class="muted-count">${redCount}</span></div>${renderPlayerList(players,'red')}</section>
        <section class="room-card team-card blue-team"><div class="room-card-heading"><div class="team-title"><i class="team-marker blue"></i><h3>الفريق الأزرق</h3></div><span class="muted-count">${blueCount}</span></div>${renderPlayerList(players,'blue')}</section>
        <section class="room-card seat-card"><h3>اختيار الفريق والدور</h3><div class="seat-fields"><select id="seatTeam" aria-label="الفريق" ${canChoose?'':'disabled'}><option value="red" ${myTeam==='red'?'selected':''}>🔴 الأحمر</option><option value="blue" ${myTeam==='blue'?'selected':''}>🔵 الأزرق</option><option value="spectator" ${myTeam==='spectator'?'selected':''}>مشاهد</option></select><select id="seatRole" aria-label="الدور" ${canChoose?'':'disabled'}>${roleOptions}</select></div><button class="button button-secondary button-full" id="saveSeatButton" type="button" ${canChoose?'':'disabled'}>تأكيد الاختيار</button>${!canChoose?'<p class="field-hint">لا يمكن تغيير الفريق أثناء المباراة.</p>':''}</section>
        ${renderAllPlayers(players)}
      </aside>
      <section class="main-game">${game.started?renderBoard(room):renderPreGame(room)}</section>
      <aside class="room-right"><section class="room-card"><div class="room-card-heading"><h3>سجل الأحداث</h3><span class="muted-count">LIVE</span></div><div class="log-list" id="logList">${renderLogs(room.logs)}</div></section><section class="room-card chat-card"><div class="room-card-heading"><h3>دردشة الغرفة</h3><span class="muted-count">${room.chat.length} رسالة</span></div><div class="chat-list" id="chatList">${renderChat(room.chat)}</div><form class="chat-compose" id="chatForm"><input id="chatInput" maxlength="240" placeholder="اكتب رسالة..." autocomplete="off"><button type="submit" aria-label="إرسال">➤</button></form></section></aside>
    </div>
    <div class="room-bottom"><span>أنت: ${escapeHtml(profile.name)} · ${viewer.role?playerRoleLabel(viewer.role):'لم تختر دورك بعد'}</span><span>أرسلوا رابط الدعوة للأعضاء للانضمام.</span></div>`;
  bindRoomControls();
  const chat=$('#chatList'),logs=$('#logList'); if(chat)chat.scrollTop=chat.scrollHeight;if(logs)logs.scrollTop=0;
  updateTimerDisplay();
}
function friendlyError(error) {
  const message=String(error?.message||error||'حدث خطأ.');
  if(message.includes('PERMISSION_DENIED')) return 'Firebase رفض العملية. تأكد من نشر قواعد الأمان وتفعيل تسجيل الدخول المجهول.';
  if(message.includes('NETWORK')||message.includes('network')) return 'تعذر الاتصال. تحقق من الإنترنت وإعدادات Firebase.';
  return message;
}
function bindRoomControls() {
  $('#backHome')?.addEventListener('click',()=>{ if(currentRoomCode) set(ref(db,`${roomBase(currentRoomCode)}/players/${uid}/online`),false).catch(()=>{}); homeView(); });
  $('#copyInvite')?.addEventListener('click',async()=>{const invite=getInviteUrl(currentRoomCode);try{await navigator.clipboard.writeText(invite);toast('تم نسخ رابط الغرفة. أرسله لأصحابك.');}catch{toast(invite);}});
  $('#seatTeam')?.addEventListener('change',()=>{const role=$('#seatRole');role.innerHTML=$('#seatTeam').value==='spectator'?'<option value="spectator">مشاهد</option>':'<option value="operative">لاعب التخمين</option><option value="spymaster">قائد التجسس</option>';});
  $('#saveSeatButton')?.addEventListener('click',saveSeat);
  $('#startGameButton')?.addEventListener('click',startGame);
  $('#resetGameButton')?.addEventListener('click',resetGame);
  $('#clueForm')?.addEventListener('submit',giveClue);
  $$('.word-card[data-card-index]').forEach(button=>button.addEventListener('click',()=>guessWord(Number(button.dataset.cardIndex))));
  $('#endTurnButton')?.addEventListener('click',endTurn);
  $('#chatForm')?.addEventListener('submit',sendChat);
}
async function saveSeat() {
  const team=$('#seatTeam').value;
  const role=team==='spectator'?'spectator':$('#seatRole').value;
  if(!currentRoomCode||!roomPlayers[uid])return;
  if(roomGame?.started&&!roomGame?.winner)return toast('لا يمكن تغيير الفريق أثناء المباراة.');
  if(team!=='spectator'&&role==='spymaster'){
    const occupied=Object.entries(roomPlayers).some(([key,p])=>key!==uid&&p.team===team&&p.role==='spymaster');
    if(occupied)return toast('يوجد قائد تجسس بالفعل في هذا الفريق.');
  }
  try{await update(memberRef(currentRoomCode),{team,role});await logMessage(`${profile.name} اختار ${playerRoleLabel(role)}`,team);toast('تم حفظ اختيارك.');}
  catch(error){toast(friendlyError(error));}
}
async function startGame() {
  if(!roomMeta||uid!==roomMeta.hostUid)return toast('فقط منشئ الغرفة يستطيع بدء المباراة.');
  const has=(team,role)=>Object.values(roomPlayers).some(p=>p.team===team&&p.role===role);
  if(!has('red','spymaster')||!has('red','operative')||!has('blue','spymaster')||!has('blue','operative'))return toast('يلزم قائد تجسس ولاعب تخمين في كل فريق.');
  try{
    const board=makeBoard(roomMeta.language||'en',Array.isArray(roomMeta.customWords)?roomMeta.customWords:[]);
    await set(ref(db,`${roomBase(currentRoomCode)}/keys`),board.keys);
    await set(ref(db,`${roomBase(currentRoomCode)}/game`),board.game);
    activeBoardId = board.game.boardId;
    keyMap = {}; loadedSecretCards.clear();
    await logMessage(`بدأت المباراة. الفريق الأول: ${board.game.currentTeam==='red'?'الأحمر':'الأزرق'}`);
    toast('بدأت المباراة!');
  }catch(error){toast(friendlyError(error));}
}
async function resetGame() {
  if(!roomMeta||uid!==roomMeta.hostUid)return;
  if(!confirm('تجهيز لوحة جديدة؟ سيتم إنهاء الجولة الحالية.'))return;
  try{
    await set(ref(db,`${roomBase(currentRoomCode)}/keys`),{});
    await set(ref(db,`${roomBase(currentRoomCode)}/game`),{started:false,boardId:null,cards:[],currentTeam:null,clue:null,guessesLeft:0,turnNumber:0,winner:null,turnStartedAt:null,turnDuration:120,remaining:{red:0,blue:0},pendingGuessIndex:null,pendingGuessBy:null});
    keyMap={};loadedSecretCards.clear();await logMessage('تم تجهيز لوحة جديدة. اختاروا أماكنكم ثم ابدأوا.');toast('تم تجهيز اللوحة الجديدة.');
  }catch(error){toast(friendlyError(error));}
}
async function gameTransaction(mutator) {
  const gameRef=ref(db,`${roomBase(currentRoomCode)}/game`);
  let issue='تعذر تنفيذ الحركة.';
  const result=await runTransaction(gameRef,current=>{
    if(!current){issue='لم يتم العثور على المباراة.';return;}
    const draft=JSON.parse(JSON.stringify(current));
    draft.cards = cardsArray(draft.cards);
    const ok=mutator(draft,message=>{issue=message;});
    if(ok===false)return;
    return draft;
  });
  if(!result.committed)throw new Error(issue);
  return result.snapshot.val();
}
async function giveClue(event) {
  event.preventDefault();
  const word=cleanName($('#clueWord').value,24);
  const number=Number($('#clueNumber').value);
  if(!word||!Number.isInteger(number)||number<0||number>9)return toast('اكتب تلميحاً ورقماً من 0 إلى 9.');
  if(cardsArray(roomGame.cards).some(card=>card.text.toLocaleLowerCase()===word.toLocaleLowerCase()||card.text.toLocaleLowerCase().includes(word.toLocaleLowerCase())||word.toLocaleLowerCase().includes(card.text.toLocaleLowerCase())))return toast('لا يمكن استخدام كلمة موجودة على اللوحة كتلميح.');
  try{
    await gameTransaction((game,fail)=>{
      const player=roomPlayers[uid];
      if(!game.started||game.winner){fail('لا توجد مباراة نشطة.');return false;}
      if(player?.role!=='spymaster'||player.team!==game.currentTeam){fail('التلميح متاح لقائد الفريق الحالي فقط.');return false;}
      if(game.clue){fail('تم إرسال تلميح هذه الجولة بالفعل.');return false;}
      game.clue={word,number,by:profile.name};game.guessesLeft=number+1;return true;
    });
    await logMessage(`${profile.name} أعطى تلميحاً: ${word} ${number}`,roomPlayers[uid]?.team);toast('تم إرسال التلميح للفريق.');
  }catch(error){toast(friendlyError(error));}
}
async function guessWord(index) {
  if(!Number.isInteger(index)||!currentRoomCode||processingGuess)return;
  const player=roomPlayers[uid];
  if(player?.role!=='operative'||player.team!==roomGame?.currentTeam||!roomGame?.clue)return toast('هذا التخمين غير متاح لك الآن.');
  processingGuess=true;
  try{
    await gameTransaction((game,fail)=>{
      const currentPlayer=roomPlayers[uid];
      if(!game.started||game.winner||!game.clue||game.currentTeam!==currentPlayer?.team||currentPlayer?.role!=='operative'){fail('انتهى دورك أو تغيرت المباراة.');return false;}
      if(game.pendingGuessIndex!=null){fail('يتم تسجيل تخمين آخر الآن.');return false;}
      if(!game.cards?.[index]||game.cards[index].revealed){fail('تم كشف هذه البطاقة بالفعل.');return false;}
      game.cards[index].revealed=true;
      game.pendingGuessIndex=index;
      game.pendingGuessBy={uid,name:profile.name,team:currentPlayer.team};
      return true;
    });
    await processPendingGuess(index);
  }catch(error){toast(friendlyError(error));}
  finally{processingGuess=false;}
}
async function recoverPendingGuess(index) {
  if(processingGuess||!Number.isInteger(Number(index))||!currentRoomCode)return;
  processingGuess=true;
  try{await processPendingGuess(Number(index));}catch(error){console.warn('Pending guess recovery failed',error);}finally{processingGuess=false;}
}
async function processPendingGuess(index) {
  const keySnap=await get(ref(db,`${roomBase(currentRoomCode)}/keys/${index}`));
  if(!keySnap.exists())throw new Error('تعذر قراءة نتيجة البطاقة. تحقق من قواعد Firebase.');
  const cardTeam=keySnap.val();
  let processedBy=null;
  let result;
  try {
    result=await gameTransaction((game,fail)=>{
    if(game.pendingGuessIndex!==index||!game.pendingGuessBy){fail('تم تسجيل هذه البطاقة مسبقاً.');return false;}
    const guesser=game.pendingGuessBy;
    processedBy=guesser;
    if(cardTeam==='assassin'){
      game.winner=game.currentTeam==='red'?'blue':'red';
      game.pendingGuessIndex=null;game.pendingGuessBy=null;
      game.clue=null;game.guessesLeft=0;
    }else if(cardTeam===game.currentTeam){
      game.remaining = game.remaining || {red:0,blue:0};
      game.remaining[game.currentTeam] = Math.max(0,(game.remaining[game.currentTeam]||0)-1);
      game.pendingGuessIndex=null;game.pendingGuessBy=null;
      if(game.remaining[game.currentTeam]===0){
        game.winner=game.currentTeam;
        game.clue=null;game.guessesLeft=0;
      }else{
        game.guessesLeft=Math.max(0,(game.guessesLeft||1)-1);
        if(game.guessesLeft<=0)switchTurn(game);
      }
    }else{
      game.pendingGuessIndex=null;game.pendingGuessBy=null;
      switchTurn(game);
    }
    return true;
    });
  } catch (error) {
    if (String(error.message).includes('تم تسجيل هذه البطاقة مسبقاً')) return;
    throw error;
  }
  if(!result) return;
  const name=processedBy?.name||'لاعب';
  await logMessage(`${name} اختار ${cardsArray(roomGame?.cards)[index]?.text||'بطاقة'}`,cardTeam==='red'||cardTeam==='blue'?cardTeam:'system');
  if(cardTeam==='assassin')await logMessage(`تم اختيار البطاقة السوداء. فاز الفريق ${result.winner==='red'?'الأحمر':'الأزرق'}!`,result.winner);
  else if(cardTeam==='neutral')await logMessage('بطاقة محايدة. انتهى الدور.');
  else if(cardTeam!==processedBy?.team)await logMessage('تم كشف كلمة الفريق المنافس. انتهى الدور.');
  else await logMessage('تم كشف كلمة صحيحة.');
}
async function endTurn() {
  try{
    await gameTransaction((game,fail)=>{
      const player=roomPlayers[uid];
      if(!game.started||game.winner||!game.clue){fail('لا يمكن إنهاء الدور الآن.');return false;}
      if(player?.role!=='operative'||player.team!==game.currentTeam){fail('لا يمكن إنهاء دور هذا الفريق.');return false;}
      switchTurn(game);return true;
    });
    await logMessage(`${profile.name} أنهى دور الفريق`);
  }catch(error){toast(friendlyError(error));}
}
async function sendChat(event) {
  event.preventDefault();
  const input=$('#chatInput');const text=input.value.trim().slice(0,240);if(!text)return;
  try{await set(push(ref(db,`${roomBase(currentRoomCode)}/chat`)),{uid,name:profile.name,avatar:profile.avatar,text,at:Date.now(),team:roomPlayers[uid]?.team||null});input.value='';}
  catch(error){toast(friendlyError(error));}
}
async function handleTimer() {
  if(!currentRoomCode||!roomGame?.started||roomGame.winner||!roomGame.turnStartedAt)return;
  const duration=(roomGame.turnDuration||120)*1000;
  if(Date.now()-roomGame.turnStartedAt<duration)return;
  try{
    const oldTeam=roomGame.currentTeam;
    const result=await gameTransaction((game)=>{
      if(!game.started||game.winner||game.pendingGuessIndex!=null||!game.turnStartedAt||Date.now()-game.turnStartedAt<(game.turnDuration||120)*1000)return false;
      switchTurn(game);return true;
    });
    if(result)await logMessage(`انتهى وقت الفريق ${oldTeam==='red'?'الأحمر':'الأزرق'}`);
  }catch(error){console.warn('Timer update failed',error);}
}
function updateTimerDisplay() {
  const timer=$('#turnTimer');
  if(!timer||!roomGame?.started||roomGame.winner||!roomGame.turnStartedAt)return;
  const remaining=Math.max(0,Math.ceil(((roomGame.turnDuration||120)*1000-(Date.now()-roomGame.turnStartedAt))/1000));
  timer.textContent=`${String(Math.floor(remaining/60)).padStart(2,'0')}:${String(remaining%60).padStart(2,'0')}`;
  timer.classList.toggle('timer-warning',remaining<=20);
}
function renderAvatarPicker() {
  const presets=AVATARS.map(id=>`<button type="button" class="avatar-option ${selectedAvatar===`avatar:${id}`?'selected':''}" data-avatar="${id}"><img src="./avatars/${id}.svg" alt=""></button>`).join('');
  const custom=selectedAvatar.startsWith('data:image/')?`<button type="button" class="avatar-option selected" data-custom-avatar="true"><img src="${escapeHtml(selectedAvatar)}" alt=""></button>`:'';
  $('#avatarPicker').innerHTML=presets+custom;
}
async function saveProfile(event) {
  event.preventDefault();
  const name=cleanName($('#playerName').value,20);
  if(!name)return toast('اكتب اسم اللاعب أولاً.');
  profile={name,avatar:selectedAvatar||'avatar:ghost'};
  localStorage.setItem('midnightProfile',JSON.stringify(profile));
  updateHeaderProfile();closeProfile();
  if(currentRoomCode&&roomPlayers[uid]){
    try{await update(memberRef(currentRoomCode),{name,avatar:profile.avatar});}
    catch(error){toast(friendlyError(error));}
  }
  if(pendingRoomCode){const code=pendingRoomCode;pendingRoomCode=null;await joinRoom(code);}
  toast('تم حفظ ملفك الشخصي.');
}
function setupProfileControls() {
  $('#openProfile').addEventListener('click',showProfile);
  $('#closeProfile').addEventListener('click',closeProfile);
  $('#profileModal').addEventListener('click',e=>{if(e.target===$('#profileModal'))closeProfile();});
  $('#avatarPicker').addEventListener('click',event=>{
    const button=event.target.closest('[data-avatar],[data-custom-avatar]');if(!button)return;
    selectedAvatar=button.dataset.customAvatar?(uploadedAvatar||profile.avatar):`avatar:${button.dataset.avatar}`;
    renderAvatarPicker();
  });
  $('#avatarFile').addEventListener('change',async event=>{
    const file=event.target.files?.[0];if(!file)return;
    if(!['image/jpeg','image/png','image/webp'].includes(file.type))return toast('اختر صورة PNG أو JPG أو WEBP.');
    if(file.size>5*1024*1024)return toast('حجم الصورة يجب أن يكون أقل من 5 ميجابايت.');
    try{
      const image=await createImageBitmap(file);const side=Math.min(image.width,image.height);const sx=(image.width-side)/2,sy=(image.height-side)/2;
      const canvas=document.createElement('canvas');canvas.width=180;canvas.height=180;canvas.getContext('2d').drawImage(image,sx,sy,side,side,0,0,180,180);
      uploadedAvatar=canvas.toDataURL('image/jpeg',.68);selectedAvatar=uploadedAvatar;renderAvatarPicker();
    }catch{toast('لم نتمكن من قراءة الصورة. جرّب صورة أخرى.');}
  });
  $('#profileForm').addEventListener('submit',saveProfile);
}
function setupPageControls() {
  $('#createRoomForm').addEventListener('submit',createRoom);
  $('#joinRoomForm').addEventListener('submit',async event=>{event.preventDefault();await joinRoom($('#roomCode').value);});
  $('#homeNav').addEventListener('click',homeView);
  $('#brandHome').addEventListener('click',event=>{event.preventDefault();homeView();});
  $('#playNav').addEventListener('click',()=>$('#createPanel').scrollIntoView({behavior:'smooth',block:'center'}));
  $('#howToPlay').addEventListener('click',()=>toast('قسّموا أنفسكم إلى فريقين. قائد التجسس يعطي تلميحاً بكلمة ورقم، والفريق يحاول كشف كلماته.'));
  setupProfileControls();
}
function configIsReady() {
  return CONFIG && CONFIG.apiKey && !String(CONFIG.apiKey).includes('PASTE_') && CONFIG.projectId && !String(CONFIG.projectId).includes('PASTE_') && CONFIG.databaseURL && !String(CONFIG.databaseURL).includes('PASTE_');
}
function initializeFirebase() {
  if(!configIsReady()){
    $('#setupNotice').classList.remove('hidden');
    $('#createRoomForm button[type="submit"]').disabled=true;
    $('#joinRoomForm button[type="submit"]').disabled=true;
    return;
  }
  try{
    app=initializeApp(CONFIG);auth=getAuth(app);db=getDatabase(app);
    onAuthStateChanged(auth,async user=>{
      if(user){uid=user.uid;if(profile.name){updateHeaderProfile();if(pendingRoomCode){const code=pendingRoomCode;pendingRoomCode=null;await joinRoom(code);}}else showProfile();}
    });
    signInAnonymously(auth).catch(error=>{console.error(error);toast('تعذر تسجيل الدخول المجهول. فعّله من Firebase Authentication.');});
  }catch(error){console.error(error);$('#setupNotice').classList.remove('hidden');toast('راجع إعدادات firebase-config.js.');}
}

setupPageControls();
updateHeaderProfile();
setInterval(()=>{updateTimerDisplay();handleTimer();},1000);
initializeFirebase();
