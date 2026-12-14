// Full app script.js (Firebase config set to your venta-band project)
// Uses modular Firebase v10.8.1
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-app.js";
import {
  getFirestore, collection, addDoc, onSnapshot, query, where, orderBy,
  serverTimestamp, doc, setDoc, getDoc, getDocs, updateDoc, deleteDoc,
  arrayUnion, limit, increment, writeBatch
} from "https://www.gstatic.com/firebasejs/10.8.1/firebase-firestore.js";
import {
  getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  onAuthStateChanged, signOut, signInAnonymously, sendPasswordResetEmail, deleteUser
} from "https://www.gstatic.com/firebasejs/10.8.1/firebase-auth.js";
import {
  getDatabase, ref, set, onChildAdded, onValue, push, remove, onDisconnect
} from "https://www.gstatic.com/firebasejs/10.8.1/firebase-database.js";

const firebaseConfig = {
  apiKey: "AIzaSyAcMsgBVcDaNVaT50QBLG0CHEI8UUebeW4",
  authDomain: "venta-band.firebaseapp.com",
  databaseURL: "https://venta-band-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "venta-band",
  storageBucket: "venta-band.firebasestorage.app",
  messagingSenderId: "176884444601",
  appId: "1:176884444601:web:b13ab191807b9151549a68",
  measurementId: "G-W7DNC8JPS3"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const rtdb = getDatabase(app);
const auth = getAuth(app);

const el = (id) => document.getElementById(id);
const emojiList = ["👤", "🐱", "🐶", "🦊", "🚀", "🔥", "💎", "🎮", "💻", "👻", "🤖", "👽", "🌈", "🍕", "🧿"];

// === STICKERS COLLECTION ===
// === THEMES ===
const themes = [
    { name: 'Default', class: '', colors: { primary: '#6366f1' } },
    { name: 'Sunset', class: 'theme-sunset', colors: { primary: '#f97316' } },
    { name: 'Ocean', class: 'theme-ocean', colors: { primary: '#0ea5e9' } },
    { name: 'Forest', class: 'theme-forest', colors: { primary: '#22c55e' } },
    { name: 'Neon', class: 'theme-neon', colors: { primary: '#ff00ff' } },
    { name: 'Light', class: 'light-mode', colors: { primary: '#5b5fff' } }
];

// === USER STATE ===
let user = null;
let activeChatId = null;
let activeChatMembers = [];
let unsubMsgs = null, unsubStatus = null, unsubTyping = null;
let replyData = null;
let typingTimeout = null;
let uploadProgress = null;
let selectedUserProfile = null;
let activeGroupId = null;
let voiceCallActive = false;
let voiceCallStartTime = null;
let voiceCallTimer = null;
let voiceStream = null;
let screenStream = null;
let screenSharing = false;
let localStream = null;
let peers = {};
let currentCallRoom = null;
let currentCallMembers = [];
let isDarkMode = localStorage.getItem('darkMode') !== 'false';
let newMessagesCount = 0;
let isScrolledToBottom = true;
let callListeners = [];
let peerListeners = {};
let pendingCallType = null;
let isRecording = false;
let mediaRecorder = null;
let recordedChunks = [];
let selectedTheme = localStorage.getItem('selectedTheme') || '';
let pinnedMessages = {};
let searchResults = [];
let activeChatData = null;
let messageSheetData = null;
let profileRequestId = 0;
let unsubAnnouncements = null;
let voiceNoteRecorder = null;
let voiceNoteChunks = [];
let voiceNoteStartedAt = 0;
let voiceNoteStream = null;
let voiceNoteTimer = null;
let blockedUsers = JSON.parse(localStorage.getItem('blockedUsers') || '[]');
let mutedChats = JSON.parse(localStorage.getItem('mutedChats') || '[]');
let autoLoadMedia = localStorage.getItem('autoLoadMedia') !== 'false';
let showOnlineStatus = true;
let deferredMedia = new Map();
let notificationChatData = [];
let notificationListeners = new Map();
let chatListUserUnsubs = [];
let activeCallId = null;
let incomingCallId = null;
let cachedTurnConfiguration = null;
let turnConfigurationPromise = null;

function normalizeChatType(chat) {
    if (!chat) return 'dm';
    if (chat.type === 'channel') return 'channel';
    if (chat.type === 'group') return 'group';
    if (['direct', 'private', 'personal', '1to1'].includes(chat.type)) return 'dm';
    return chat.type === 'dm' ? 'dm' : 'dm';
}

function createCallId() {
    return typeof crypto?.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function getConfiguredWorkerUrl() {
    return (
        localStorage.getItem('catboxProxyUrl') ||
        window.PAPA_SEND_CONFIG?.workerUrl ||
        ''
    ).trim().replace(/\/+$/, '');
}

async function getTurnConfiguration() {
    if (cachedTurnConfiguration && cachedTurnConfiguration.cacheUntil > Date.now()) {
        return cachedTurnConfiguration.value;
    }
    if (turnConfigurationPromise) return turnConfigurationPromise;

    const workerUrl = getConfiguredWorkerUrl();
    if (!workerUrl || !auth.currentUser) return null;

    turnConfigurationPromise = (async () => {
        const idToken = await auth.currentUser.getIdToken();
        const result = await fetch(`${workerUrl}/turn-credentials`, {
            headers: { Authorization: `Bearer ${idToken}` }
        });
        if (!result.ok) {
            throw new Error('Не удалось получить настройки звонка. Обновите Worker или обратитесь к владельцу приложения.');
        }
        const config = await result.json();
        if (!Array.isArray(config.urls)) {
            throw new Error('Worker вернул некорректные настройки звонка.');
        }
        const expiresAt = Number(config.expiresAt) * 1000;
        cachedTurnConfiguration = {
            value: config,
            cacheUntil: expiresAt > Date.now() ? expiresAt - 30000 : Date.now() + 60000
        };
        return config;
    })();

    try {
        return await turnConfigurationPromise;
    } finally {
        turnConfigurationPromise = null;
    }
}

async function getRtcConfiguration() {
    const iceServers = [
        { urls: ['stun:stun1.l.google.com:19302', 'stun:stun2.l.google.com:19302'] }
    ];
    const turnConfig = await getTurnConfiguration();
    if (turnConfig?.urls.length) {
        iceServers.push({
            urls: turnConfig.urls,
            username: turnConfig.username,
            credential: turnConfig.credential
        });
    }
    return { iceServers, iceCandidatePoolSize: 10 };
}

function setCallConnectionStatus(state, type = voiceCallActive ? 'voice' : 'video') {
    const status = el(type === 'voice' ? 'voice-call-status' : 'video-call-status');
    if (!status) return;
    const messages = {
        new: 'Ожидание соединения...',
        connecting: 'Соединение...',
        connected: 'Звонок соединён',
        disconnected: 'Связь прервана, пытаемся восстановить...',
        failed: 'Не удалось соединиться. Попросите владельца приложения проверить TURN-настройки.',
        closed: 'Звонок завершён'
    };
    status.textContent = messages[state] || 'Соединение...';
}

function monitorCallConnection(pc) {
    pc.addEventListener('connectionstatechange', () => {
        setCallConnectionStatus(pc.connectionState);
    });
}
const unreadChats = new Set(JSON.parse(localStorage.getItem('unreadChats') || '[]'));

// remote audio element (for voice calls autoplay handling)
const remoteAudio = el('remote-audio');

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

async function compressImage(file, maxWidth = 1600, quality = 0.82) {
    if (!file.type.startsWith('image/') || file.type === 'image/gif') return file;
    if (file.size < 350 * 1024) return file;

    const bitmap = await createImageBitmap(file).catch(() => null);
    if (!bitmap) return file;
    const scale = Math.min(1, maxWidth / Math.max(bitmap.width, bitmap.height));
    if (scale >= 1) {
        bitmap.close();
        return file;
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();

    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (!blob) return file;
    const name = file.name.replace(/\.[^.]+$/, '') + '.jpg';
    return new File([blob], name, { type: 'image/jpeg', lastModified: Date.now() });
}

const getBadge = (v) => v ? '<i class="fa-solid fa-circle-check verified-badge" aria-label="Верифицированный аккаунт"></i>' : '';

function renderName(element, name, verified = false, isAdmin = false) {
    if (!element) return;
    const label = document.createElement('span');
    label.className = 'display-name';
    label.textContent = name || 'Пользователь';
    element.replaceChildren(label);
    if (verified) {
        const badge = document.createElement('i');
        badge.className = 'fa-solid fa-circle-check verified-badge';
        badge.setAttribute('aria-label', 'Верифицированный аккаунт');
        element.appendChild(badge);
    }
    if (isAdmin) {
        const badge = document.createElement('i');
        badge.className = 'fa-solid fa-crown admin-badge';
        badge.setAttribute('aria-label', 'Администратор Papa Send');
        badge.title = 'Администратор Papa Send';
        element.appendChild(badge);
    }
}

function isAppAdmin() {
    return user?.role === 'admin';
}

function setAvatarContent(element, avatarUrl, emoji = '👤') {
    if (!element) return;
    element.replaceChildren();
    try {
        const url = new URL(avatarUrl);
        if (url.protocol === 'https:') {
            const image = document.createElement('img');
            image.src = url.href;
            image.alt = '';
            image.addEventListener('error', () => {
                element.textContent = emoji || '👤';
            }, { once: true });
            element.appendChild(image);
            return;
        }
    } catch (error) {
        if (avatarUrl) console.warn('Ignoring invalid avatar URL.');
    }
    element.textContent = emoji || '👤';
}

function normalizeNickname(nickname) {
    return String(nickname || '').trim().replace(/^@/, '').toLowerCase();
}

async function getUniqueUserByNickname(nickname) {
    const normalizedNickname = normalizeNickname(nickname);
    if (!normalizedNickname) return null;
    const usersQuery = query(collection(db, 'users'), where('nickname', '==', normalizedNickname));
    const usersSnapshot = await getDocs(usersQuery);
    if (usersSnapshot.empty) return null;
    if (usersSnapshot.size > 1) {
        throw new Error('Этот ник используется несколькими аккаунтами. Найди человека в контактах, чтобы открыть его профиль.');
    }
    const userDoc = usersSnapshot.docs[0];
    return { ...userDoc.data(), uid: userDoc.id };
}

async function ensureDirectChat(otherUser) {
    if (!user?.uid || !otherUser?.uid || otherUser.uid === user.uid) {
        throw new Error('Не удалось определить собеседника.');
    }
    const chatId = [user.uid, otherUser.uid].sort().join('_');
    const chatRef = doc(db, 'chats', chatId);
    const existing = await getDoc(chatRef);
    if (existing.exists()) {
        const members = existing.data().members;
        if (!Array.isArray(members) || !members.includes(user.uid) || !members.includes(otherUser.uid)) {
            throw new Error('Найден некорректный прямой чат.');
        }
        return chatId;
    }

    await setDoc(chatRef, {
        id: chatId,
        type: 'dm',
        members: [user.uid, otherUser.uid],
        nicks: { [user.uid]: user.nickname, [otherUser.uid]: otherUser.nickname },
        emojis: { [user.uid]: user.emoji, [otherUser.uid]: otherUser.emoji },
        avatarUrls: { [user.uid]: user.avatarUrl || null, [otherUser.uid]: otherUser.avatarUrl || null },
        verified: { [user.uid]: Boolean(user.isVerify), [otherUser.uid]: Boolean(otherUser.isVerify) },
        lastMessage: '💬 Чат открыт',
        typing: { [user.uid]: false, [otherUser.uid]: false },
        pinnedMessages: [],
        createdAt: serverTimestamp()
    });
    return chatId;
}

const reactions = ['👍', '❤️', '😂', '😢', '😡', '🔥'];

// === THEME SYSTEM ===
function applyTheme() {
    document.body.className = '';
    if (selectedTheme) {
        document.body.classList.add(selectedTheme);
    } else if (!isDarkMode) {
        document.body.classList.add('light-mode');
    }
}

window.changeTheme = (themeClass) => {
    selectedTheme = themeClass;
    localStorage.setItem('selectedTheme', themeClass);
    if (themeClass) {
        isDarkMode = themeClass !== 'light-mode';
        localStorage.setItem('darkMode', isDarkMode);
    }
    applyTheme();
    closeAllModals();
    refreshSettingsControls();
};

window.loadThemePicker = () => {
    const grid = el('themes-grid');
    if (!grid) return;
    grid.innerHTML = '';
    themes.forEach(theme => {
        const btn = document.createElement('button');
        btn.className = 'theme-btn';
        btn.style.background = theme.colors.primary;
        btn.innerText = theme.name;
        btn.onclick = () => window.changeTheme(theme.class);
        grid.appendChild(btn);
    });
};

// === NOTIFICATIONS ===
function playNotificationSound() {
    if (localStorage.getItem('notifications') === 'true') {
        const sounds = {
            message: 'https://assets.mixkit.co/active_storage/sfx/2872/2872-preview.mp3'
        };
        const audio = new Audio(sounds.message);
        audio.volume = 0.3;
        audio.play().catch(e => console.log('Audio play blocked'));
    }
}

async function requestBrowserNotifications() {
    if (!('Notification' in window)) return false;
    if (Notification.permission === 'default') await Notification.requestPermission();
    return Notification.permission === 'granted';
}

function notifyAboutMessage(message, chatName, chatId) {
    if (localStorage.getItem('notifications') !== 'true') return;
    if (mutedChats.includes(chatId)) return;
    if (!document.hidden) {
        playNotificationSound();
        return;
    }
    if (!('Notification' in window)) return;
    if (Notification.permission === 'granted') {
        new Notification(`Новое сообщение в ${chatName || 'Papa Send'}`, {
            body: message.type === 'voice' ? '🎙️ Голосовое сообщение' : (message.text || 'Медиа').substring(0, 120),
            icon: document.querySelector('link[rel="apple-touch-icon"]')?.href
        });
    }
}

function syncNotificationListeners() {
    const shouldListen = localStorage.getItem('notifications') === 'true';
    const chatIds = new Set(notificationChatData.map(chat => chat.id));

    for (const [chatId, unsubscribe] of notificationListeners) {
        if (!shouldListen || !chatIds.has(chatId)) {
            unsubscribe();
            notificationListeners.delete(chatId);
        }
    }
    if (!shouldListen) return;

    for (const chat of notificationChatData) {
        if (notificationListeners.has(chat.id)) continue;
        const messagesQuery = query(
            collection(db, `chats/${chat.id}/messages`),
            orderBy('createdAt', 'desc'),
            limit(1)
        );
        let isInitialSnapshot = true;
        let lastMessageId = null;
        let lastTimestamp = null;
        notificationListeners.set(chat.id, onSnapshot(messagesQuery, (snap) => {
            if (isInitialSnapshot) {
                isInitialSnapshot = false;
                if (!snap.empty) {
                    lastMessageId = snap.docs[0].id;
                    lastTimestamp = snap.docs[0].data().createdAt || null;
                }
                return;
            }
            if (snap.empty) return;
            const latestDoc = snap.docs[0];
            if (lastMessageId === latestDoc.id) return;
            lastMessageId = latestDoc.id;
            const message = latestDoc.data();
            const previousTimestamp = lastTimestamp;
            const timestamp = message.createdAt || null;
            const isNewer = timestamp && previousTimestamp && (
                timestamp.seconds > previousTimestamp.seconds ||
                (timestamp.seconds === previousTimestamp.seconds && timestamp.nanoseconds > previousTimestamp.nanoseconds)
            );
            lastTimestamp = timestamp;
            if (timestamp && previousTimestamp && !isNewer) return;
            if (message.senderId === user?.uid) return;
            const otherId = chat.members?.find(memberId => memberId !== user.uid);
            const name = normalizeChatType(chat) === 'dm' ? chat.nicks?.[otherId] : chat.name;
            notifyAboutMessage(message, name, chat.id);
        }, (error) => {
            console.error(`Notification listener failed for chat ${chat.id}:`, error);
        }));
    }
}

// === NEW MESSAGES ===
function scrollToBottom() {
    const msgBox = el('ui-msgs');
    if (!msgBox) return;
    msgBox.scrollTop = msgBox.scrollHeight;
    hideNewMessagesIndicator();
}

function showNewMessagesIndicator(count) {
    const btn = el('new-messages-btn');
    const countSpan = el('new-msg-count');
    if (!btn || !countSpan) return;
    if (count > 0) {
        countSpan.innerText = count;
        btn.style.display = 'flex';
        playNotificationSound();
    }
}

function hideNewMessagesIndicator() {
    const btn = el('new-messages-btn');
    if (btn) btn.style.display = 'none';
    newMessagesCount = 0;
}

if (el('ui-msgs')) {
    el('ui-msgs').addEventListener('scroll', function() {
        const msgBox = el('ui-msgs');
        isScrolledToBottom = msgBox.scrollHeight - msgBox.scrollTop - msgBox.clientHeight < 50;
        if (isScrolledToBottom) {
            hideNewMessagesIndicator();
        }
    });
}

// === ONLINE STATUS ===
async function setOnlineStatus(status) {
    if (user?.uid) {
        try {
            await updateDoc(doc(db, "users", user.uid), {
                isOnline: status && user.showOnlineStatus !== false,
                lastSeen: serverTimestamp()
            });
        } catch (e) {
            console.error("Error updating online status:", e);
        }
    }
}

async function setupPresence() {
    if (!user?.uid) return;
    await setOnlineStatus(true);
    const userPresenceRef = ref(rtdb, `presence/${user.uid}`);
    await onDisconnect(userPresenceRef).set(false);
    await set(userPresenceRef, true);
}

document.addEventListener('visibilitychange', async () => {
    if (document.hidden) {
        await setOnlineStatus(false);
    } else {
        await setOnlineStatus(true);
    }
});

window.addEventListener('beforeunload', () => setOnlineStatus(false));
window.addEventListener('unload', () => setOnlineStatus(false));

if (el('input-msg')) {
    el('input-msg').addEventListener('input', async () => {
        if (!activeChatId || !user) return;
        try {
            await updateDoc(doc(db, "chats", activeChatId), { [`typing.${user.uid}`]: true });
            clearTimeout(typingTimeout);
            typingTimeout = setTimeout(async () => {
                await updateDoc(doc(db, "chats", activeChatId), { [`typing.${user.uid}`]: false });
            }, 2000);
        } catch (e) {
            console.error("Error updating typing status:", e);
        }
    });
}

// === UI FUNCTIONS ===
window.openModal = (id) => {
    const node = el(id);
    if (node) node.style.display = 'flex';
};
window.closeAllModals = () => {
    profileRequestId++;
    document.querySelectorAll('.modal-overlay').forEach(m => {
        if (m.id !== 'auth-screen' && m.id !== 'modal-incoming-call') m.style.display = 'none';
    });
};

window.deleteMsg = async (mId) => {
    if (!confirm("Удалить это сообщение?")) return;
    try {
        const messageRef = doc(db, `chats/${activeChatId}/messages`, mId);
        const message = await getDoc(messageRef);
        if (!message.exists()) return;
        if (message.data().senderId !== user.uid && !isAppAdmin()) {
            return alert('Можно удалять только свои сообщения.');
        }
        await deleteDoc(messageRef);
    } catch (error) {
        console.error('Could not delete message:', error);
        alert('Не удалось удалить сообщение: ' + (error.message || error));
    }
};

// === EDIT MESSAGE (новая функция) ===
window.editMsg = async (mId) => {
    try {
        const msgRef = doc(db, `chats/${activeChatId}/messages`, mId);
        const snap = await getDoc(msgRef);
        if (!snap.exists()) return alert('Сообщение не найдено');
        const current = snap.data();
        if (current.senderId !== user.uid) return alert('Можно редактировать только свои сообщения');
        const newText = prompt('Редактировать сообщение:', current.text || '');
        if (newText === null) return;
        await updateDoc(msgRef, { text: newText, edited: true, editedAt: serverTimestamp() });
        const elMsg = document.getElementById(`m-${mId}`);
        if (elMsg) {
            elMsg.classList.add('edited');
            setTimeout(() => elMsg.classList.remove('edited'), 2000);
        }
    } catch (e) {
        console.error(e);
        alert('Ошибка редактирования');
    }
};

// === FORWARD MESSAGE (новая функция) ===
window.forwardMsg = async (mId) => {
    try {
        const msgRef = doc(db, `chats/${activeChatId}/messages`, mId);
        const snap = await getDoc(msgRef);
        if (!snap.exists()) return alert('Сообщение не найдено');
        const msg = snap.data();
        const nick = prompt("Введите ник получателя для пересылки сообщения:");
        if (!nick) return;
        const target = await getUniqueUserByNickname(nick);
        if (!target) return alert("Пользователь не найден");
        if (target.uid === user.uid) return alert("Нельзя переслать сообщение самому себе.");
        const cid = await ensureDirectChat(target);
        const fwd = {
            text: `🔁 Переслано от @${msg.senderNick || 'user'}: ${msg.text || (msg.type || 'Медиа')}`,
            senderId: user.uid,
            senderNick: user.nickname,
            senderVerified: Boolean(user.isVerify),
            senderRole: isAppAdmin() ? 'admin' : 'user',
            createdAt: serverTimestamp(),
            forwardedFrom: { chatId: activeChatId, messageId: mId },
            reactions: {},
            status: 'delivered'
        };
        await addDoc(collection(db, `chats/${cid}/messages`), fwd);
        alert('Переслано!');
    } catch (e) {
        console.error(e);
        alert(e.message || 'Ошибка пересылки');
    }
};

window.setReply = (mId, text, nick) => {
    replyData = { mId, text: (text || '').substring(0, 50), nick };
    const rn = el('reply-nick');
    const rt = el('reply-text');
    if (rn) rn.innerText = "@" + nick;
    if (rt) rt.innerText = text;
    const rb = el('reply-bar');
    if (rb) rb.style.display = 'flex';
    if (el('input-msg')) el('input-msg').focus();
};

window.cancelReply = () => {
    replyData = null;
    const rb = el('reply-bar');
    if (rb) rb.style.display = 'none';
};

// === PINNED MESSAGES ===
window.togglePinMessage = async (mId) => {
    if (!activeChatId) return;
    try {
        if (!pinnedMessages[activeChatId]) pinnedMessages[activeChatId] = [];
        
        if (pinnedMessages[activeChatId].includes(mId)) {
            pinnedMessages[activeChatId] = pinnedMessages[activeChatId].filter(id => id !== mId);
        } else {
            pinnedMessages[activeChatId].push(mId);
        }
        
        await updateDoc(doc(db, "chats", activeChatId), {
            pinnedMessages: pinnedMessages[activeChatId]
        });
        
        displayPinnedMessages();
    } catch (e) {
        console.error(e);
    }
};

function displayPinnedMessages() {
    const container = el('pinned-messages');
    if (!container) return;
    container.innerHTML = '';
    
    if (!pinnedMessages[activeChatId] || pinnedMessages[activeChatId].length === 0) return;
    
    pinnedMessages[activeChatId].forEach(mId => {
        const msgEl = el(`m-${mId}`);
        if (msgEl) {
            const div = document.createElement('div');
            div.className = 'pinned-message';
            const bubbleText = msgEl.querySelector('.bubble')?.innerText || 'Сообщение';
            div.innerHTML = `📌 ${bubbleText.substring(0, 50)}...`;
            div.onclick = () => {
                msgEl.scrollIntoView({ behavior: 'smooth' });
                msgEl.style.background = 'rgba(99, 102, 241, 0.2)';
                setTimeout(() => msgEl.style.background = '', 2000);
            };
            container.appendChild(div);
        }
    });
}

// === EMOJI REACTIONS ===
window.addReaction = async (mId, emoji) => {
    if (!activeChatId) return;
    try {
        const msgRef = doc(db, `chats/${activeChatId}/messages`, mId);
        const msgData = await getDoc(msgRef);
        let reactions = msgData.data()?.reactions || {};
        
        if (!reactions[emoji]) reactions[emoji] = {};
        if (!reactions[emoji][user.uid]) {
            reactions[emoji][user.uid] = true;
        } else {
            delete reactions[emoji][user.uid];
            if (Object.keys(reactions[emoji]).length === 0) delete reactions[emoji];
        }
        
        await updateDoc(msgRef, { reactions });
    } catch (e) {
        console.error(e);
    }
};

function displayReactions(reactionsData, messageId) {
    if (!reactionsData || Object.keys(reactionsData).length === 0) return '';
    
    let html = '<div class="message-reactions">';
    Object.entries(reactionsData).forEach(([emoji, users]) => {
        const count = Object.keys(users).length;
         html += `<button class="reaction-button" onclick="addReaction('${messageId}', '${emoji}')">
            ${emoji} <span class="reaction-count">${count}</span>
        </button>`;
    });
    html += '</div>';
    return html;
}

// === MESSAGE SEARCH ===
window.searchMessages = async () => {
    const text = el('search-input')?.value.trim().toLowerCase() || '';
    const date = el('search-date')?.value || '';
    
    if (!text && !date) return;
    
    try {
        const q = query(
            collection(db, `chats/${activeChatId}/messages`),
            orderBy('createdAt', 'desc'),
            limit(50)
        );
        
        const snap = await getDocs(q);
        searchResults = [];
        
        snap.forEach(docSnap => {
            const msg = docSnap.data();
            const msgText = (msg.text || '').toLowerCase();
            
            const matchesText = text === '' || msgText.includes(text);
            const matchesDate = date === '' || 
                (msg.createdAt && msg.createdAt.toDate().toLocaleDateString() === new Date(date).toLocaleDateString());
            
            if (matchesText && matchesDate) {
                searchResults.push({ id: docSnap.id, ...msg });
            }
        });
        
        displaySearchResults();
    } catch (e) {
        console.error(e);
    }
};

function displaySearchResults() {
    const container = el('search-results');
    if (!container) return;
    container.innerHTML = '';
    
    if (searchResults.length === 0) {
        container.innerHTML = '<div style="text-align:center; color:var(--text-muted); padding:10px;">Ничего не найдено</div>';
        return;
    }
    
    searchResults.forEach(msg => {
        const div = document.createElement('div');
        div.className = 'search-result-item';
        div.innerHTML = `
            <div style="font-weight:600; font-size:12px;">@${msg.senderNick}</div>
            <div style="font-size:12px; color:var(--text-muted); margin-top:3px;">${(msg.text || '').substring(0, 100)}</div>
        `;
        div.onclick = () => {
            const msgEl = el(`m-${msg.id}`);
            if (msgEl) msgEl.scrollIntoView({ behavior: 'smooth' });
        };
        container.appendChild(div);
    });
}

function renderMessageMedia(slot, media) {
    let url;
    try {
        url = new URL(media.url);
        if (url.protocol !== 'https:') throw new Error("Unsupported media URL");
    } catch (error) {
        slot.textContent = 'Ссылка на медиа недействительна.';
        return;
    }

    const element = media.type === 'image'
        ? document.createElement('img')
        : document.createElement('video');
    element.className = 'message-media';
    element.src = url.href;

    if (media.type === 'image') {
        element.alt = 'Фото или GIF';
        element.loading = 'lazy';
        element.decoding = 'async';
        element.addEventListener('click', () => window.open(url.href, '_blank', 'noopener,noreferrer'));
    } else {
        element.controls = true;
        element.playsInline = true;
        element.preload = 'none';
    }

    element.addEventListener('error', () => {
        slot.textContent = 'Не удалось загрузить медиа.';
    }, { once: true });
    slot.replaceChildren(element);
}

window.loadDeferredMedia = (button) => {
    const media = deferredMedia.get(button.dataset.messageId);
    const slot = button.closest('.message-media-slot');
    if (!media || !slot) return;
    deferredMedia.delete(button.dataset.messageId);
    renderMessageMedia(slot, media);
};

// === EXPORT & IMPORT ===
function serializeBackupValue(value) {
    if (value && typeof value.toDate === 'function') {
        return { __ventaBandTimestamp: value.toDate().toISOString() };
    }
    if (value instanceof Date) return { __ventaBandTimestamp: value.toISOString() };
    if (Array.isArray(value)) return value.map(serializeBackupValue);
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, serializeBackupValue(item)]));
    }
    return value;
}

function restoreBackupValue(value) {
    if (Array.isArray(value)) return value.map(restoreBackupValue);
    if (value && typeof value === 'object') {
        if (typeof value.__ventaBandTimestamp === 'string') {
            const date = new Date(value.__ventaBandTimestamp);
            if (!Number.isNaN(date.getTime())) return date;
        }
        if (value.type === 'firestore/timestamp/1.0' && value.seconds != null) {
            return new Date(Number(value.seconds) * 1000 + Number(value.nanoseconds || 0) / 1e6);
        }
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, restoreBackupValue(item)]));
    }
    return value;
}

window.exportChats = async () => {
    try {
        const q = query(collection(db, "chats"), where("members", "array-contains", user.uid));
        const snap = await getDocs(q);

        const data = {
            format: 'ventaband-backup',
            version: 2,
            userId: user.uid,
            user: user?.nickname || '',
            exportDate: new Date().toISOString(),
            chats: []
        };
        
        for (const chatDoc of snap.docs) {
            const chat = serializeBackupValue(chatDoc.data());
            const messagesSnap = await getDocs(collection(db, `chats/${chatDoc.id}/messages`));

            data.chats.push({
                id: chatDoc.id,
                data: chat,
                messages: messagesSnap.docs.map(msgDoc => ({
                    id: msgDoc.id,
                    data: serializeBackupValue(msgDoc.data())
                }))
            });
        }
        
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `safemessage-backup-${Date.now()}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        
        alert(`Резервная копия скачана. Чатов: ${data.chats.length}.`);
    } catch (e) {
        console.error(e);
        alert('Не удалось создать резервную копию: ' + (e.message || e));
    }
};

window.importChats = () => {
    const input = el('import-file');
    if (input) input.click();
};

const importFileInput = el('import-file');
if (importFileInput) {
    importFileInput.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        try {
            const backup = JSON.parse(await file.text());
            if (!Array.isArray(backup.chats)) throw new Error("В файле нет списка чатов.");
            if (backup.userId && backup.userId !== user?.uid) {
                throw new Error("Эта копия создана для другого аккаунта.");
            }
            if (!backup.userId && backup.user && backup.user !== user?.nickname) {
                throw new Error("Импортируй копию, созданную под своим аккаунтом.");
            }

            const isVersion2 = backup.format === 'ventaband-backup' && backup.version === 2;
            const writes = [];
            let importedMessages = 0;

            for (const item of backup.chats) {
                const sourceChat = isVersion2 ? item.data : item;
                if (!sourceChat || !Array.isArray(sourceChat.members) || !sourceChat.members.includes(user.uid)) {
                    throw new Error("В копии найден чат, в котором нет текущего пользователя.");
                }

                const chatId = isVersion2 ? item.id : (item.id || sourceChat.id || doc(collection(db, "chats")).id);
                if (typeof chatId !== 'string' || !chatId || chatId.includes('/')) {
                    throw new Error("В копии найден некорректный ID чата.");
                }

                const chatData = restoreBackupValue(sourceChat);
                delete chatData.messages;
                writes.push({
                    ref: doc(db, "chats", chatId),
                    data: chatData
                });

                const messages = Array.isArray(item.messages) ? item.messages : [];
                for (const entry of messages) {
                    const messageData = restoreBackupValue(isVersion2 ? entry.data : entry);
                    if (!messageData || typeof messageData !== 'object') continue;
                    const messageId = isVersion2 ? entry.id : null;
                    if (messageId && (typeof messageId !== 'string' || messageId.includes('/'))) {
                        throw new Error("В копии найден некорректный ID сообщения.");
                    }
                    writes.push({
                        ref: messageId
                            ? doc(db, `chats/${chatId}/messages`, messageId)
                            : doc(collection(db, `chats/${chatId}/messages`)),
                        data: messageData
                    });
                    importedMessages++;
                }
            }

            for (let offset = 0; offset < writes.length; offset += 400) {
                const batch = writeBatch(db);
                writes.slice(offset, offset + 400).forEach(write => batch.set(write.ref, write.data, { merge: true }));
                await batch.commit();
            }

            alert(`Импорт завершён. Чатов: ${backup.chats.length}, сообщений: ${importedMessages}. Существующие данные сохранены.`);
        } catch (error) {
            console.error("Backup import failed:", error);
            alert("Не удалось импортировать резервную копию: " + (error.message || error));
        } finally {
            e.target.value = '';
        }
    });
}

// === VIDEO EFFECTS ===
window.applyBackgroundBlur = () => {
    if (!localStream) return;
    alert('💡 Для полного размытия фона используйте TensorFlow.js (требует загрузки моделей)');
};

window.toggleRecording = () => {
    const icon = el('recording-icon');
    if (!icon) return;
    
    if (!isRecording) {
        recordedChunks = [];
        
        const stream = el('local-video')?.srcObject;
        if (!stream) return alert('❌ Нет активного видеопотока');
        
        try {
            mediaRecorder = new MediaRecorder(stream, {
                mimeType: 'video/webm;codecs=vp8,opus'
            });
            
            mediaRecorder.ondataavailable = (e) => {
                recordedChunks.push(e.data);
            };
            
            mediaRecorder.onstop = () => {
                const blob = new Blob(recordedChunks, { type: 'video/webm' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `call-recording-${Date.now()}.webm`;
                a.click();
                URL.revokeObjectURL(url);
                recordedChunks = [];
            };
            
            mediaRecorder.start();
            isRecording = true;
            icon.style.color = '#ef4444';
        } catch (e) {
            alert('❌ Ошибка при запуске записи: ' + e.message);
        }
    } else {
        if (mediaRecorder && mediaRecorder.state === 'recording') {
            mediaRecorder.stop();
        }
        isRecording = false;
        icon.style.color = 'white';
    }
};

// === AUTHENTICATION ===
if (el('auth-toggle')) {
    el('auth-toggle').onclick = () => {
        const isReg = el('reg-nick').style.display === "none";
        el('reg-nick').style.display = isReg ? "block" : "none";
        el('auth-title').innerText = isReg ? "Регистрация" : "Papa Send";
        el('auth-toggle').innerText = isReg ? "Есть аккаунт? Войти" : "Создать аккаунт";
    };
}

if (el('btn-auth')) {
    el('btn-auth').onclick = async () => {
        const email = el('auth-email').value.trim();
        const pass = el('auth-pass').value.trim();
        const nick = normalizeNickname(el('reg-nick').value);
        if (!email || !pass) return alert("Заполни поля!");

        try {
            if (el('reg-nick').style.display !== "none") {
                if (!nick) return alert("Введите ник");
                const res = await createUserWithEmailAndPassword(auth, email, pass);
                const q = query(collection(db, "users"), where("nickname", "==", nick));
                const existing = await getDocs(q);
                if (!existing.empty) {
                    try {
                        await deleteUser(res.user);
                    } catch (cleanupError) {
                        console.error("Could not remove duplicate-nickname account:", cleanupError);
                        return alert("Этот ник уже занят. Не удалось автоматически удалить созданный аккаунт — удали его в Firebase Authentication и выбери другой ник.");
                    }
                    return alert("Этот ник уже занят. Выбери другой.");
                }
                
                await setDoc(doc(db, "users", res.user.uid), {
                    uid: res.user.uid,
                    nickname: nick,
                    emoji: "👤",
                    avatarUrl: null,
                    isVerify: false,
                    isOnline: true,
                    lastSeen: serverTimestamp(),
                    advancedStatus: 'В сети'
                });
            } else {
                await signInWithEmailAndPassword(auth, email, pass);
            }
        } catch (e) {
            alert(e.message || 'Ошибка аутентификации');
        }
    };
}

if (el('btn-forgot-password')) {
    el('btn-forgot-password').onclick = async () => {
        const email = el('auth-email')?.value.trim();
        if (!email) return alert('Сначала укажите email');
        try {
            await sendPasswordResetEmail(auth, email);
            alert('Письмо для восстановления отправлено на указанный email.');
        } catch (e) {
            alert(e.code === 'auth/user-not-found' ? 'Пользователь с таким email не найден' : 'Не удалось отправить письмо восстановления');
        }
    };
}

// Guest login button (one-click)
if (el('btn-guest')) {
  el('btn-guest').onclick = async () => {
    try {
      const res = await signInAnonymously(auth);
      const uid = res.user.uid;
      const guestNick = 'guest' + Math.random().toString(36).substring(2,8);
      await setDoc(doc(db, "users", uid), {
        uid,
        nickname: guestNick,
        emoji: "👤",
        avatarUrl: null,
        isVerify: false,
        isOnline: true,
        lastSeen: serverTimestamp(),
        advancedStatus: 'В сети',
        isAnonymous: true
      });
    } catch (err) {
      console.error("Guest login error:", err);
      alert('Ошибка гостевого входа');
    }
  };
}

onAuthStateChanged(auth, async (u) => {
    console.log("onAuthStateChanged ->", u?.uid);
    if (unsubAnnouncements) {
        unsubAnnouncements();
        unsubAnnouncements = null;
    }
    if (u) {
        const d = await getDoc(doc(db, "users", u.uid));
        user = { ...(d.data() || {}), uid: u.uid };
        showOnlineStatus = user?.showOnlineStatus !== false;
        if (el('auth-screen')) el('auth-screen').style.display = 'none';
        refreshAdminPanelAccess();
        updateAvatarDisplay();
        refreshSettingsControls();
        setupPresence();
        loadChats();
        startAnnouncementListener();
        listenForIncomingCallsRTDB();
        loadThemePicker();
    } else {
        user = null;
        refreshAdminPanelAccess();
        if (el('auth-screen')) el('auth-screen').style.display = 'flex';
    }
});

function refreshAdminPanelAccess() {
    el('admin-panel-button')?.classList.toggle('is-hidden', !isAppAdmin());
    if (el('profile-nick') && user) {
        renderName(el('profile-nick'), '@' + (user.nickname || ''), Boolean(user.isVerify), isAppAdmin());
    }
}

function startAnnouncementListener() {
    const announcementsQuery = query(collection(db, 'announcements'), orderBy('createdAt', 'desc'), limit(10));
    unsubAnnouncements = onSnapshot(announcementsQuery, snapshot => {
        let seenIds = [];
        try {
            seenIds = JSON.parse(localStorage.getItem('seenAnnouncements') || '[]');
            if (!Array.isArray(seenIds)) seenIds = [];
        } catch (error) {
            console.error('Could not read seen announcements:', error);
        }
        const seen = new Set(seenIds);
        const unseen = snapshot.docs.filter(announcement => !seen.has(announcement.id));
        if (!unseen.length) return;

        const latest = unseen[0];
        showAnnouncementToast(latest.data());
        unseen.forEach(announcement => seen.add(announcement.id));
        try {
            localStorage.setItem('seenAnnouncements', JSON.stringify([...seen].slice(-100)));
        } catch (error) {
            console.error('Could not save seen announcements:', error);
        }
    }, error => {
        console.error('Could not load announcements:', error);
    });
}

function showAnnouncementToast(announcement) {
    document.querySelector('.announcement-toast')?.remove();
    const toast = document.createElement('div');
    toast.className = 'announcement-toast';
    toast.setAttribute('role', 'status');
    const title = document.createElement('strong');
    title.textContent = announcement.title || 'Объявление Papa Send';
    const body = document.createElement('span');
    body.textContent = announcement.body || '';
    const close = document.createElement('button');
    close.type = 'button';
    close.setAttribute('aria-label', 'Закрыть объявление');
    close.innerHTML = '<i class="fa-solid fa-xmark"></i>';
    close.addEventListener('click', () => toast.remove());
    toast.append(title, body, close);
    document.body.appendChild(toast);
    window.setTimeout(() => toast.remove(), 12000);
}

window.openAdminPanel = () => {
    if (!isAppAdmin()) return alert('Нет доступа к панели администратора.');
    openModal('modal-admin');
    loadAdminCommunities();
};

window.adminSearchUsers = async () => {
    if (!isAppAdmin()) return alert('Нет доступа.');
    const nickname = normalizeNickname(el('admin-user-search')?.value);
    const results = el('admin-user-results');
    if (!nickname) {
        results.replaceChildren();
        return alert('Введите точный никнейм.');
    }
    results.replaceChildren();
    try {
        const usersQuery = query(collection(db, 'users'), where('nickname', '==', nickname), limit(10));
        const snapshot = await getDocs(usersQuery);
        if (snapshot.empty) {
            const empty = document.createElement('div');
            empty.className = 'admin-empty';
            empty.textContent = 'Пользователь не найден.';
            results.appendChild(empty);
            return;
        }
        snapshot.docs.forEach(userDoc => {
            const profile = userDoc.data();
            const row = document.createElement('div');
            row.className = 'admin-result-row';
            const name = document.createElement('div');
            name.className = 'admin-result-name';
            renderName(name, '@' + (profile.nickname || 'Пользователь'), Boolean(profile.isVerify), profile.role === 'admin');
            const verified = Boolean(profile.isVerify);
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'primary-btn';
            button.textContent = verified ? 'Снять галочку' : 'Верифицировать';
            button.addEventListener('click', () => adminSetVerification(userDoc.id, !verified));
            row.append(name, button);
            results.appendChild(row);
        });
    } catch (error) {
        console.error('Could not search users:', error);
        alert('Не удалось найти пользователя: ' + (error.message || error));
    }
};

window.adminSetVerification = async (uid, verified) => {
    if (!isAppAdmin()) return alert('Нет доступа.');
    try {
        await updateDoc(doc(db, 'users', uid), { isVerify: verified });
        await window.adminSearchUsers();
    } catch (error) {
        console.error('Could not update verification:', error);
        alert('Не удалось изменить верификацию: ' + (error.message || error));
    }
};

window.loadAdminCommunities = async () => {
    if (!isAppAdmin()) return alert('Нет доступа.');
    const list = el('admin-community-list');
    list.replaceChildren();
    try {
        const snapshot = await getDocs(collection(db, 'chats'));
        const communities = snapshot.docs
            .map(chatDoc => ({ id: chatDoc.id, ...chatDoc.data() }))
            .filter(chat => ['group', 'channel'].includes(normalizeChatType(chat)));
        if (!communities.length) {
            const empty = document.createElement('div');
            empty.className = 'admin-empty';
            empty.textContent = 'Групп и каналов пока нет.';
            list.appendChild(empty);
            return;
        }
        communities.forEach(community => {
            const row = document.createElement('div');
            row.className = 'admin-result-row';
            const name = document.createElement('span');
            name.className = 'admin-result-name';
            name.textContent = `${community.type === 'channel' ? '📣 Канал' : '👥 Группа'}: ${community.name || 'Без названия'}`;
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'primary-btn';
            button.textContent = 'Управлять';
            button.addEventListener('click', () => {
                closeAllModals();
                window.openGroupSettings(community.id);
            });
            row.append(name, button);
            list.appendChild(row);
        });
    } catch (error) {
        console.error('Could not load communities:', error);
        const failure = document.createElement('div');
        failure.className = 'admin-empty';
        failure.textContent = 'Не удалось загрузить список: ' + (error.message || error);
        list.appendChild(failure);
    }
};

window.loadAdminConversations = async () => {
    if (!isAppAdmin()) return alert('Нет доступа.');
    const list = el('admin-conversation-list');
    list.replaceChildren();
    try {
        const snapshot = await getDocs(query(collection(db, 'chats'), orderBy('createdAt', 'desc'), limit(100)));
        if (snapshot.empty) {
            const empty = document.createElement('div');
            empty.className = 'admin-empty';
            empty.textContent = 'Чатов пока нет.';
            list.appendChild(empty);
            return;
        }
        snapshot.docs.forEach(chatDoc => {
            const chat = chatDoc.data();
            const type = normalizeChatType(chat);
            const members = Array.isArray(chat.members) ? chat.members : [];
            const otherId = type === 'dm'
                ? (members.find(memberId => memberId !== user.uid) || members[0])
                : null;
            const title = type === 'dm'
                ? (chat.nicks?.[otherId] || otherId || 'Личный чат')
                : (chat.name || (type === 'channel' ? 'Канал' : 'Группа'));
            const row = document.createElement('div');
            row.className = 'admin-result-row';
            const name = document.createElement('span');
            name.className = 'admin-result-name';
            name.textContent = `${type === 'channel' ? '📣' : type === 'group' ? '👥' : '💬'} ${title}`;
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'primary-btn';
            button.textContent = 'Открыть';
            button.addEventListener('click', () => {
                const avatar = document.createElement('div');
                avatar.className = 'avatar';
                setAvatarContent(
                    avatar,
                    type === 'dm' ? chat.avatarUrls?.[otherId] : chat.groupAvatarUrl,
                    type === 'dm' ? (chat.emojis?.[otherId] || '👤') : (type === 'channel' ? '📣' : '👥')
                );
                closeAllModals();
                window.openChat(
                    chatDoc.id,
                    title,
                    avatar,
                    Boolean(chat.verified?.[otherId]),
                    { ...chat, type },
                    false
                );
            });
            row.append(name, button);
            list.appendChild(row);
        });
    } catch (error) {
        console.error('Could not load conversations for moderation:', error);
        const failure = document.createElement('div');
        failure.className = 'admin-empty';
        failure.textContent = 'Не удалось загрузить список: ' + (error.message || error);
        list.appendChild(failure);
    }
};

window.publishAdminAnnouncement = async () => {
    if (!isAppAdmin()) return alert('Нет доступа.');
    const title = el('admin-announcement-title').value.trim();
    const body = el('admin-announcement-body').value.trim();
    if (!title || !body) return alert('Заполни заголовок и текст объявления.');
    try {
        await addDoc(collection(db, 'announcements'), {
            title: title.substring(0, 80),
            body: body.substring(0, 1000),
            senderId: user.uid,
            createdAt: serverTimestamp()
        });
        el('admin-announcement-title').value = '';
        el('admin-announcement-body').value = '';
        alert('Объявление опубликовано.');
    } catch (error) {
        console.error('Could not publish announcement:', error);
        alert('Не удалось опубликовать объявление: ' + (error.message || error));
    }
};

window.logoutUser = async () => {
    if (confirm("Вы уверены что хотите выйти?")) {
        try {
            await setOnlineStatus(false);
            await signOut(auth);
            window.location.reload();
        } catch (e) {
            console.error("Logout error:", e);
        }
    }
};

// === UPLOAD PROGRESS ===
function showUploadProgress() {
    const existingProgress = el('upload-progress');
    if (existingProgress) return;

    const progressDiv = document.createElement('div');
    progressDiv.id = 'upload-progress';
    progressDiv.style.cssText = `
        position: fixed;
        bottom: 20px;
        right: 20px;
        background: var(--bg-sidebar);
        border: 1px solid var(--border);
        border-radius: 12px;
        padding: 15px;
        min-width: 250px;
        z-index: 5001;
        box-shadow: 0 10px 30px rgba(0,0,0,0.5);
    `;
    progressDiv.innerHTML = `
        <div style="font-weight:600; margin-bottom:8px; font-size:13px;">📤 Загрузка файла...</div>
        <div style="width:100%; height:8px; background:var(--border); border-radius:4px; overflow:hidden;">
            <div id="progress-bar" style="width:0%; height:100%; background:#6366f1; transition:width 0.3s;"></div>
        </div>
        <div id="progress-text" style="font-size:11px; color:var(--text-muted); margin-top:8px; text-align:center;">0%</div>
    `;
    document.body.appendChild(progressDiv);
    uploadProgress = progressDiv;
}

function updateUploadProgress(percent) {
    if (!uploadProgress) showUploadProgress();
    const bar = el('progress-bar');
    const text = el('progress-text');
    if (bar) bar.style.width = percent + '%';
    if (text) text.innerText = percent + '%';
}

function hideUploadProgress() {
    if (uploadProgress) {
        uploadProgress.remove();
        uploadProgress = null;
    }
}

// === FILE UPLOAD ===
if (el('file-input')) {
    el('file-input').addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file || !activeChatId) return;

        const fileType = file.type;
        const fileName = file.name;
        const fileSize = file.size;

        if (fileSize > 95 * 1024 * 1024) {
            alert('❌ Файл слишком большой (макс 95 MB)');
            return;
        }

        const inputField = el('input-msg');
        const originalPlaceholder = inputField ? inputField.placeholder : '';
        if (inputField) {
            inputField.placeholder = `⏳ Загрузка ${fileName}...`;
            inputField.disabled = true;
        }

        try {
            let url;
            if (fileType.startsWith('video/') || fileType.startsWith('image/')) {
                const uploadFile = fileType.startsWith('image/') ? await compressImage(file) : file;
                url = await uploadFileToCatbox(uploadFile);
            } else {
                alert('⚠️ Поддерживаются только видео и изображения');
                return;
            }
            await sendMediaMsg(url, fileType.includes('image') ? 'image' : 'video', fileName);
        } catch (err) {
            alert("❌ Ошибка загрузки: " + (err.message || err));
            console.error(err);
        } finally {
            if (inputField) {
                inputField.placeholder = originalPlaceholder;
                inputField.disabled = false;
            }
            e.target.value = "";
            hideUploadProgress();
        }
    });
}

async function uploadFileToCatbox(file, { allowAudio = false } = {}) {
    const proxyUrl = getConfiguredWorkerUrl();
    if (!proxyUrl) {
        throw new Error("Владелец приложения ещё не подключил сервис загрузки медиа.");
    }
    const isImage = file.type.startsWith('image/');
    const isVideo = file.type.startsWith('video/');
    const isAudio = allowAudio && file.type.startsWith('audio/');
    if (!isImage && !isVideo && !isAudio) {
        throw new Error("Поддерживаются только фото, GIF, видео и голосовые сообщения.");
    }
    if (file.size > 95 * 1024 * 1024) {
        throw new Error("Максимальный размер файла — 95 MB.");
    }
    let endpoint;
    try {
        endpoint = new URL(proxyUrl);
    } catch (error) {
        throw new Error("Проверь URL Cloudflare Worker в настройках.");
    }
    if (endpoint.protocol !== 'https:' || !endpoint.hostname.startsWith('ventaband-catbox-proxy.') ||
        !endpoint.hostname.endsWith('.workers.dev') || endpoint.port ||
        endpoint.pathname !== '/' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
        throw new Error("Укажи корневой HTTPS URL своего Papa Send Catbox Worker.");
    }
    const firebaseUser = auth.currentUser;
    if (!firebaseUser) throw new Error("Войди в аккаунт, чтобы загружать файлы.");
    const idToken = await firebaseUser.getIdToken();

    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();

        xhr.upload.addEventListener('progress', (e) => {
            if (e.lengthComputable) {
                const percentComplete = (e.loaded / e.total) * 100;
                updateUploadProgress(Math.round(percentComplete));
            }
        });

        xhr.addEventListener('load', () => {
            const responseUrl = xhr.responseText.trim();
            if (xhr.status < 200 || xhr.status >= 300) {
                reject(new Error(responseUrl.slice(0, 200) || "Не удалось загрузить файл через прокси."));
                return;
            }
            try {
                const url = new URL(responseUrl);
                if (url.protocol === 'https:' && url.hostname === 'files.catbox.moe') {
                    resolve(url.href);
                    return;
                }
            } catch (error) {
                reject(new Error("Прокси вернул некорректный адрес файла."));
                return;
            }
            reject(new Error("Прокси не вернул ссылку Catbox."));
        });

        xhr.addEventListener('error', () => {
            reject(new Error("Не удалось связаться с прокси. Проверь URL и подключение."));
        });

        xhr.open("POST", endpoint.href);
        xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);
        xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
        xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name || 'upload.bin'));
        xhr.setRequestHeader('X-File-Size', String(file.size));
        xhr.send(file);
    });
}

async function sendMediaMsg(url, type, fileName = '') {
    const msgObj = {
        text: url,
        type: type,
        fileName: fileName,
        senderId: user.uid,
        senderNick: user.nickname,
        senderVerified: Boolean(user.isVerify),
        senderRole: isAppAdmin() ? 'admin' : 'user',
        createdAt: serverTimestamp(),
        reactions: {},
        status: 'delivered'
    };
    if (replyData) {
        msgObj.replyTo = replyData;
        cancelReply();
    }
    await addDoc(collection(db, `chats/${activeChatId}/messages`), msgObj);

    let lastMsg = url;
    if (type === 'video') lastMsg = '🎥 Видео';
    if (type === 'image') lastMsg = '📷 Фото';
    if (type === 'voice') lastMsg = '🎙️ Голосовое сообщение';

    await updateDoc(doc(db, "chats", activeChatId), { lastMessage: lastMsg });

    if (!isScrolledToBottom) {
        newMessagesCount++;
        showNewMessagesIndicator(newMessagesCount);
    }
}

// === AVATAR SYSTEM ===
function attachAvatarHtml(container, url, sizeStyle = '') {
    // container: DOM element where to put <img> or emoji text
    const fallback = '/assets/default-avatar.png';
    if (!container) return;
    if (url) {
        // Insert img with onerror fallback to avoid broken images
        container.innerHTML = `<img src="${url}" alt="avatar" style="width:100%; height:100%; border-radius:50%; object-fit:cover; ${sizeStyle}" onerror="this.onerror=null;this.src='${fallback}';">`;
    } else {
        // leave emoji or placeholder (assume container.dataset.emoji)
        if (container.dataset && container.dataset.emoji) {
            container.innerText = container.dataset.emoji;
        } else {
            container.innerText = "👤";
        }
    }
}

function updateAvatarDisplay() {
    if (!el('my-avatar')) return;
    if (user?.avatarUrl) {
        el('my-avatar').innerHTML = `<img src="${user.avatarUrl}" style="width:100%; height:100%; border-radius:50%; object-fit:cover;" onerror="this.onerror=null;this.src='/assets/default-avatar.png'">`;
    } else {
        el('my-avatar').innerText = user?.emoji || "👤";
    }
}

function getAvatarHtml(userObj) {
    if (userObj?.avatarUrl) {
        return `<img src="${userObj.avatarUrl}" style="width:100%; height:100%; border-radius:50%; object-fit:cover;" onerror="this.onerror=null;this.src='/assets/default-avatar.png'">`;
    }
    return userObj?.emoji || "👤";
}

window.uploadAvatarPhoto = async () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const uploadBtn = el('upload-avatar-btn');
        if (uploadBtn) uploadBtn.disabled = true;

        try {
            if (!file.type.startsWith('image/')) throw new Error("Выберите изображение");
            if (file.size > 10 * 1024 * 1024) throw new Error("Аватар должен быть меньше 10 MB.");
            showUploadProgress();
            const avatarUrl = await uploadFileToCatbox(file);
            await updateDoc(doc(db, "users", user.uid), { avatarUrl });
            user.avatarUrl = avatarUrl;
            updateAvatarDisplay();
            alert("✅ Аватар обновлен!");
        } catch (err) {
            alert("❌ Ошибка загрузки аватара: " + (err.message || err));
            console.error(err);
        } finally {
            if (uploadBtn) uploadBtn.disabled = false;
            hideUploadProgress();
        }
    };
    input.click();
};

window.removeAvatarPhoto = async () => {
    if (!confirm("Удалить аватар?")) return;
    try {
        await updateDoc(doc(db, "users", user.uid), { avatarUrl: null });
        user.avatarUrl = null;
        updateAvatarDisplay();
    } catch (err) {
        console.error(err);
    }
};

// === CHAT LOGIC ===
window.startDM = async () => {
    const nick = normalizeNickname(el('search-user')?.value);
    if (!nick || nick === normalizeNickname(user?.nickname)) return;
    try {
        const target = await getUniqueUserByNickname(nick);
        if (!target) return alert("👤 Пользователь не найден");
        await ensureDirectChat(target);
        el('search-user').value = '';
    } catch (error) {
        console.error("Could not start direct chat:", error);
        alert(error.message || "Не удалось открыть чат.");
    }
};

window.startDMWithId = async (userId) => {
    if (!userId || userId === user?.uid) return;
    try {
        const targetDoc = await getDoc(doc(db, "users", userId));
        if (!targetDoc.exists()) throw new Error("Пользователь не найден.");
        const target = { ...targetDoc.data(), uid: targetDoc.id };
        await ensureDirectChat(target);
        closeAllModals();
    } catch (error) {
        console.error("Could not start direct chat:", error);
        alert(error.message || "Не удалось открыть чат.");
    }
};

function renderChatList(chatDocs) {
    chatListUserUnsubs.forEach(unsubscribe => unsubscribe());
    chatListUserUnsubs = [];
    notificationChatData = chatDocs.map(chatDoc => ({ id: chatDoc.id, ...chatDoc.data() }));
    syncNotificationListeners();

    const list = el('ui-chats');
    if (!list) return;
    list.replaceChildren();

    chatDocs.forEach(chatDoc => {
        const chat = chatDoc.data();
        const normalizedType = normalizeChatType(chat);
        chat.type = normalizedType;
        const isGroup = normalizedType === 'group' || normalizedType === 'channel';
        const otherId = !isGroup && Array.isArray(chat.members)
            ? chat.members.find(memberId => memberId !== user.uid)
            : null;
        let title = isGroup ? (chat.name || 'Группа') : (chat.nicks?.[otherId] || 'Пользователь');
        let isVerified = Boolean(chat.verified?.[otherId]);
        let isAdmin = false;

        const row = document.createElement('div');
        row.className = 'chat-item';
        row.dataset.chatId = chatDoc.id;
        if (unreadChats.has(chatDoc.id)) row.classList.add('has-unread');

        const avatarWrap = document.createElement('div');
        avatarWrap.className = 'avatar-wrap';
        const avatar = document.createElement('div');
        avatar.className = 'avatar';
        setAvatarContent(
            avatar,
            isGroup ? chat.groupAvatarUrl : chat.avatarUrls?.[otherId],
            isGroup ? (chat.type === 'channel' ? '📣' : '👥') : (chat.emojis?.[otherId] || '👤')
        );
        const statusDot = document.createElement('div');
        statusDot.className = 'status-dot dot-offline';
        avatarWrap.append(avatar, statusDot);

        const info = document.createElement('div');
        info.className = 'chat-item-info';
        const titleElement = document.createElement('div');
        titleElement.className = 'chat-item-title';
        titleElement.style.cssText = 'font-weight:600; display:flex; align-items:center; gap:5px;';
        renderName(titleElement, title, isVerified, isAdmin);
        const preview = document.createElement('div');
        preview.className = 'chat-item-preview';
        preview.textContent = chat.lastMessage || '💬 Нет сообщений';
        info.append(titleElement, preview);
        row.append(avatarWrap, info);
        list.appendChild(row);

        if (otherId) {
            avatar.style.cursor = 'pointer';
            avatar.addEventListener('click', event => {
                event.stopPropagation();
                openUserProfile(otherId);
            });
            chatListUserUnsubs.push(onSnapshot(doc(db, 'users', otherId), userDoc => {
                if (!userDoc.exists()) return;
                const profile = userDoc.data();
                if (profile.nickname) {
                    title = profile.nickname;
                    chat.nicks = { ...(chat.nicks || {}), [otherId]: title };
                }
                isVerified = Boolean(profile.isVerify);
                isAdmin = profile.role === 'admin';
                chat.verified = { ...(chat.verified || {}), [otherId]: isVerified };
                chat.avatarUrls = { ...(chat.avatarUrls || {}), [otherId]: profile.avatarUrl || null };
                chat.emojis = { ...(chat.emojis || {}), [otherId]: profile.emoji || '👤' };
                renderName(titleElement, title, isVerified, isAdmin);
                setAvatarContent(avatar, profile.avatarUrl, profile.emoji);
                statusDot.className = `status-dot ${profile.isOnline && profile.showOnlineStatus !== false ? 'dot-online' : 'dot-offline'}`;
            }, error => console.error(`Could not load chat profile ${otherId}:`, error)));
        }

        row.addEventListener('click', () => openChat(chatDoc.id, title, avatar, isVerified, chat, isAdmin));
    });
}

function loadChats() {
    const chatsQuery = query(
        collection(db, 'chats'),
        where('members', 'array-contains', user.uid),
        orderBy('createdAt', 'desc')
    );
    onSnapshot(chatsQuery, snapshot => {
        renderChatList(snapshot.docs);
    }, error => {
        console.error('loadChats snapshot error:', error);
        const fallbackQuery = query(collection(db, 'chats'), where('members', 'array-contains', user.uid));
        onSnapshot(fallbackQuery, snapshot => renderChatList(snapshot.docs), fallbackError => {
            console.error('loadChats fallback error:', fallbackError);
        });
    });
}

window.openChat = function(id, name, avatarSource, isV, chatData, isAdmin = false) {
    chatData = chatData || {};
    chatData.type = normalizeChatType(chatData);
    activeChatId = id;
    unreadChats.delete(id);
    localStorage.setItem('unreadChats', JSON.stringify([...unreadChats]));
    const unreadRow = document.querySelector(`#ui-chats .chat-item[data-chat-id="${CSS.escape(id)}"]`);
    if (unreadRow) {
        unreadRow.classList.remove('has-unread');
        unreadRow.dataset.isUnread = 'false';
    }
    activeChatMembers = chatData.members;
    activeChatData = chatData;
    pinnedMessages[id] = chatData.pinnedMessages || [];
    let otherId = chatData.type === 'dm' ? chatData.members.find(u => u !== user.uid) : null;

    renderName(el('active-name'), name, isV, isAdmin);
    el('chat-compact-menu').open = false;
    el('active-emoji').onclick = null;
    el('active-emoji').style.cursor = 'default';
    el('active-status-dot').className = 'status-dot dot-offline';
    el('active-status-dot').style.display = otherId ? 'block' : 'none';
    el('advanced-status').textContent = chatData.type === 'group' || chatData.type === 'channel'
        ? (chatData.type === 'channel' ? 'Канал' : 'Группа')
        : 'Не в сети';
    if (avatarSource instanceof Element) {
        const image = avatarSource.querySelector('img');
        setAvatarContent(el('active-emoji'), image?.src, avatarSource.textContent?.trim() || '👤');
    } else {
        setAvatarContent(el('active-emoji'), null, avatarSource || '👤');
    }
    el('add-member-btn').classList.toggle('is-hidden', chatData.type !== 'group' && chatData.type !== 'channel');
    el('btn-call').classList.toggle('is-hidden', !isChatMember);
    el('btn-voice-call').classList.toggle('is-hidden', !isChatMember);
    el('btn-mute-chat').classList.remove('is-hidden');
    el('chat-compact-menu').style.display = 'block';
    updateMuteChatButton();
    el('btn-group-settings').classList.toggle('is-hidden', chatData.type !== 'group' && chatData.type !== 'channel');
    el('btn-pin').classList.toggle('is-hidden', chatData.type !== 'group' && chatData.type !== 'channel');
    const isChatMember = Array.isArray(chatData.members) && chatData.members.includes(user.uid);
    const canPost = isChatMember && (chatData.type !== 'channel' || isAppAdmin() || (chatData.admins || Object.keys(chatData.roles || {}).filter(uid => chatData.roles[uid] === 'admin')).includes(user.uid));
    el('input-msg').disabled = !canPost;
    el('voice-note-btn').disabled = !canPost;
    el('input-msg').closest('.input-bar').style.display = canPost ? 'flex' : 'none';
    el('admin-only-notice').style.display = canPost ? 'none' : 'block';
    el('input-msg').placeholder = canPost ? 'Сообщение...' : 'Только администраторы могут отправлять сообщения';
    el('input-msg').value = localStorage.getItem(`draft_${id}`) || '';
    el('app').classList.add('show-chat');
    syncMobileNavigation();
    cancelReply();

    newMessagesCount = 0;
    hideNewMessagesIndicator();
    isScrolledToBottom = true;
    displayPinnedMessages();

    if (unsubMsgs) unsubMsgs();
    if (unsubStatus) unsubStatus();
    if (unsubTyping) unsubTyping();

    if (otherId) {
        unsubStatus = onSnapshot(doc(db, "users", otherId), (uDoc) => {
            if (activeChatId !== id) return;
            if (!uDoc.exists()) return;
            const userData = uDoc.data();
            const isOnline = Boolean(userData.isOnline && userData.showOnlineStatus !== false);
            el('active-status-dot').className = `status-dot ${isOnline ? 'dot-online' : 'dot-offline'}`;
            el('advanced-status').innerText = isOnline ? (userData.advancedStatus || 'В сети') : 'Не в сети';
            renderName(el('active-name'), userData.nickname || name, userData.isVerify, userData.role === 'admin');
            activeChatData.nicks = { ...(activeChatData.nicks || {}), [otherId]: userData.nickname || name };
            activeChatData.verified = { ...(activeChatData.verified || {}), [otherId]: Boolean(userData.isVerify) };
            activeChatData.avatarUrls = { ...(activeChatData.avatarUrls || {}), [otherId]: userData.avatarUrl || null };
            activeChatData.emojis = { ...(activeChatData.emojis || {}), [otherId]: userData.emoji || '👤' };
            setAvatarContent(el('active-emoji'), userData.avatarUrl, userData.emoji);
            const headerAvatar = el('active-emoji');
            if (headerAvatar) {
                headerAvatar.style.cursor = 'pointer';
                headerAvatar.onclick = () => openUserProfile(otherId);
            }
        });
    }

    unsubTyping = onSnapshot(doc(db, "chats", id), (cDoc) => {
        if (activeChatId !== id) return;
        const data = cDoc.data();
        const typingUsers = Object.keys(data?.typing || {}).filter(k => k !== user.uid && data.typing[k]);
        el('typing-indicator').style.display = typingUsers.length > 0 ? 'block' : 'none';
    });

    const q = query(collection(db, `chats/${id}/messages`), orderBy("createdAt", "desc"), limit(50));
    unsubMsgs = onSnapshot(q, (snap) => {
        if (activeChatId !== id) return;
        const box = el('ui-msgs');
        if (!box) return;
        const wasAtBottom = isScrolledToBottom;

        box.innerHTML = '';
        deferredMedia.clear();
        let hasNewMessages = false;

         [...snap.docs].reverse().forEach(mDoc => {
            const m = mDoc.data();
            const mId = mDoc.id;
             if (blockedUsers.includes(m.senderId)) return;
            const isMine = m.senderId === user.uid;
            let replyHtml = '';
            if (m.replyTo) {
                const r = m.replyTo;
                try {
                    replyHtml = `<div class="reply-quote" onclick="document.getElementById('m-${escapeHtml(r.mId)}')?.scrollIntoView({behavior:'smooth'})"><b>@${escapeHtml(r.nick)}</b><br>${escapeHtml((r.text || '').substring(0, 80))}...</div>`;
                } catch (e) { replyHtml = ''; }
            }

            let content = escapeHtml(m.text || '');
            if (m.type === "image" || m.type === "video") content = '<div class="message-media-slot"></div>';
             if (m.type === "voice") content = `<div class="voice-message"><button class="voice-play" onclick="toggleVoicePlayback(this, '${escapeHtml(m.text)}')"><i class="fa-solid fa-play"></i></button><div class="voice-wave"><span></span><span></span><span></span><span></span><span></span><span></span></div><span class="voice-duration">--:--</span><audio preload="metadata" src="${escapeHtml(m.text)}"></audio></div>`;

            const safeText = (m.type ? 'Медиа' : (m.text || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, ' ').replace(/`/g, '\\`'));
            const safeNick = String(m.senderNick || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
            const isChatMember = activeChatMembers.includes(user.uid);
            const actions = `<i class="fa-solid fa-reply msg-action" onclick="setReply('${mId}', '${safeText}', '${safeNick}')"></i>
                ${(isMine || isAppAdmin()) ? `<i class="fa-solid fa-trash msg-action" onclick="deleteMsg('${mId}')"></i>` : ''}
                ${isMine && isChatMember ? `<i class="fa-solid fa-pen msg-action" onclick="editMsg('${mId}')"></i>` : !isMine ? `<i class="fa-solid fa-share msg-action" onclick="forwardMsg('${mId}')"></i>` : ''}
                ${isChatMember ? `<i class="fa-solid fa-heart msg-action" onclick="addReaction('${mId}', '❤️')"></i>` : ''}`;

             const reactionsHtml = displayReactions(m.reactions, mId);
            const statusBadge = '';
            const editedBadge = m.edited ? ' <span style="font-size:11px; color:var(--text-muted);">(ред.)</span>' : '';

            const msgDiv = document.createElement('div');
            msgDiv.className = `message ${isMine ? 'sent' : 'received'}`;
            msgDiv.id = `m-${mId}`;
             const viewsBadge = chatData.type === 'channel' ? `<span class="message-views"><i class="fa-solid fa-eye"></i> ${m.views || 0}</span>` : '';
             msgDiv.innerHTML = `<div class="msg-info">@${escapeHtml(m.senderNick || 'user')} ${getBadge(m.senderVerified)} ${m.senderRole === 'admin' ? '<i class="fa-solid fa-crown admin-badge" aria-label="Администратор Papa Send" title="Администратор Papa Send"></i>' : ''} ${editedBadge} ${isMine ? statusBadge : ''} ${viewsBadge}</div><div class="bubble">${replyHtml}${content}${reactionsHtml}<div style="margin-top:6px; display:flex; gap:8px; align-items:center;">${actions}</div></div>`;
            if (m.type === "image" || m.type === "video") {
                const slot = msgDiv.querySelector('.message-media-slot');
                const media = { url: m.text, type: m.type };
                if (autoLoadMedia) {
                    renderMessageMedia(slot, media);
                } else {
                    deferredMedia.set(mId, media);
                    const loadButton = document.createElement('button');
                    loadButton.type = 'button';
                    loadButton.className = 'media-load-button';
                    loadButton.dataset.messageId = mId;
                    loadButton.textContent = m.type === 'image' ? 'Загрузить фото или GIF' : 'Загрузить видео';
                    loadButton.addEventListener('click', () => window.loadDeferredMedia(loadButton));
                    slot.appendChild(loadButton);
                }
            }
            
            let startX = 0;
             let longPressTimer;
             msgDiv.ontouchstart = (e) => {
                 startX = e.touches[0].clientX;
                 longPressTimer = setTimeout(() => openMessageSheet(mId, m), 550);
             };

            msgDiv.ontouchmove = (e) => {
                 clearTimeout(longPressTimer);
                let diff = e.touches[0].clientX - startX;
                if (diff > 0 && diff < 80) msgDiv.style.transform = `translateX(${diff}px)`;
            };
            msgDiv.ontouchend = (e) => {
                 clearTimeout(longPressTimer);
                let diff = e.changedTouches[0].clientX - startX;
                if (diff > 50) setReply(mId, m.type ? 'Медиа' : m.text, m.senderNick);
                msgDiv.style.transform = `translateX(0)`;
            };
             msgDiv.oncontextmenu = (e) => { e.preventDefault(); openMessageSheet(mId, m); };
            box.appendChild(msgDiv);
             if (chatData.type === 'channel' && !isMine && !m.viewedBy?.[user.uid]) {
                 updateDoc(doc(db, `chats/${id}/messages`, mId), { [`viewedBy.${user.uid}`]: true, views: increment(1) }).catch(() => {});
             }

            if (!isMine && !wasAtBottom) {
                hasNewMessages = true;
                unreadChats.add(id);
                localStorage.setItem('unreadChats', JSON.stringify([...unreadChats]));
            }
        });

        if (wasAtBottom) {
            box.scrollTop = box.scrollHeight;
            hideNewMessagesIndicator();
        } else if (hasNewMessages) {
            newMessagesCount++;
            showNewMessagesIndicator(newMessagesCount);
        }
    }, (err) => {
        console.error("unsubMsgs error:", err);
    });
};

function updateMuteChatButton() {
    const button = el('btn-mute-chat');
    if (!button || !activeChatId) return;
    const isMuted = mutedChats.includes(activeChatId);
    const label = isMuted ? 'Включить уведомления для чата' : 'Выключить уведомления для чата';
    const icon = document.createElement('i');
    icon.className = isMuted ? 'fa-solid fa-bell-slash' : 'fa-solid fa-bell';
    button.replaceChildren(icon, document.createTextNode(label));
    button.title = label;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', String(isMuted));
}

window.closeChat = () => {
    el('app').classList.remove('show-chat');
    syncMobileNavigation();
    el('chat-compact-menu').open = false;
    el('chat-compact-menu').style.display = 'none';
    if (unsubMsgs) unsubMsgs();
    if (unsubStatus) unsubStatus();
    if (unsubTyping) unsubTyping();
    el('input-msg')?.blur();
    unsubMsgs = null;
    unsubStatus = null;
    unsubTyping = null;
    activeChatId = null;
    activeChatMembers = [];
    activeChatData = null;
};

window.sendMsg = async () => {
    const inp = el('input-msg');
    const txt = inp?.value.trim();
    if (!txt || !activeChatId || !activeChatMembers.includes(user.uid) || (activeChatData?.type === 'channel' && !isAppAdmin() && !(activeChatData.admins || Object.keys(activeChatData.roles || {}).filter(uid => activeChatData.roles[uid] === 'admin')).includes(user.uid))) return;
    const chatId = activeChatId;
    if (inp) inp.value = '';
    inp.style.height = '44px';
    localStorage.removeItem(`draft_${chatId}`);

    const tempId = `temp-${Date.now()}`;
    const box = el('ui-msgs');
    const tempMessage = document.createElement('div');
    tempMessage.id = tempId;
    tempMessage.className = 'message sent optimistic-message';
    tempMessage.innerHTML = `<div class="msg-info">Отправляется...</div><div class="bubble">${escapeHtml(txt)}</div>`;
    box?.appendChild(tempMessage);
    box?.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });

    await updateDoc(doc(db, "chats", chatId), { [`typing.${user.uid}`]: false });

    try {
        const msgObj = { 
            text: txt, 
            senderId: user.uid, 
            senderNick: user.nickname, 
            senderVerified: Boolean(user.isVerify),
            senderRole: isAppAdmin() ? 'admin' : 'user',
            createdAt: serverTimestamp(),
            reactions: {},
            status: 'delivered'
        };
        if (replyData) {
            msgObj.replyTo = replyData;
            cancelReply();
        }
        await addDoc(collection(db, `chats/${chatId}/messages`), msgObj);
        await updateDoc(doc(db, "chats", chatId), { lastMessage: txt });

        if (!isScrolledToBottom) {
            newMessagesCount++;
            showNewMessagesIndicator(newMessagesCount);
        }
    } catch (e) {
        console.error(e);
        tempMessage.classList.add('send-failed');
        tempMessage.querySelector('.msg-info').textContent = 'Не отправлено';
        inp.value = txt;
        inp.dispatchEvent(new Event('input'));
    }
};

if (el('input-msg')) el('input-msg').onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMsg();
    }
};

if (el('input-msg')) {
    el('input-msg').addEventListener('input', () => {
        el('input-msg').style.height = '44px';
        el('input-msg').style.height = Math.min(el('input-msg').scrollHeight, 120) + 'px';
        if (activeChatId) localStorage.setItem(`draft_${activeChatId}`, el('input-msg').value);
        requestAnimationFrame(() => {
            const box = el('ui-msgs');
            if (box && document.activeElement === el('input-msg')) box.scrollTop = box.scrollHeight;
        });
    });
}

function formatVoiceTime(seconds) {
    return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function setVoiceNoteUI(recording) {
    const button = el('voice-note-btn');
    if (!button) return;
    const existingCancel = el('voice-note-cancel');
    if (existingCancel) existingCancel.remove();
    button.classList.toggle('recording', recording);
    button.innerHTML = recording
        ? '<span class="voice-recording-time">00:00</span><i class="fa-solid fa-stop"></i>'
        : '<i class="fa-solid fa-microphone"></i>';
    el('input-msg').placeholder = recording ? 'Идёт запись… нажмите для отправки' : 'Сообщение...';
}

async function stopVoiceNote(cancel = false) {
    if (!voiceNoteRecorder) return;
    if (voiceNoteTimer) clearInterval(voiceNoteTimer);
    const recorder = voiceNoteRecorder;
    voiceNoteRecorder = null;
    setVoiceNoteUI(false);
    if (cancel) {
        voiceNoteChunks = [];
        return;
    }
    recorder.onstop = async () => {
        voiceNoteStream?.getTracks().forEach(track => track.stop());
        voiceNoteStream = null;
        if (!voiceNoteChunks.length || !activeChatId) return;
        const blob = new Blob(voiceNoteChunks, { type: recorder.mimeType || 'audio/webm' });
        voiceNoteChunks = [];
        try {
            const url = await uploadVoiceToCatbox(blob);
            await sendMediaMsg(url, 'voice');
        } catch (e) {
            alert(`Не удалось загрузить голосовое сообщение: ${e.message || e}`);
            console.error(e);
        }
    };
    if (recorder.state !== 'inactive') recorder.stop();
}

async function startVoiceNote() {
    if (!activeChatId || el('voice-note-btn')?.disabled) return;
    try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/ogg;codecs=opus';
        voiceNoteChunks = [];
        voiceNoteRecorder = new MediaRecorder(stream, { mimeType });
        voiceNoteRecorder.ondataavailable = event => { if (event.data.size) voiceNoteChunks.push(event.data); };
        voiceNoteStream = stream;
        voiceNoteStartedAt = Date.now();
        voiceNoteRecorder.start();
        setVoiceNoteUI(true);
        voiceNoteTimer = setInterval(() => {
            const time = el('voice-note-btn')?.querySelector('.voice-recording-time');
            if (time) time.textContent = formatVoiceTime(Math.floor((Date.now() - voiceNoteStartedAt) / 1000));
        }, 1000);
        const cancel = document.createElement('button');
        cancel.id = 'voice-note-cancel';
        cancel.className = 'primary-btn icon-btn voice-note-cancel';
        cancel.type = 'button';
        cancel.title = 'Отменить запись';
        cancel.innerHTML = '<i class="fa-solid fa-xmark"></i>';
        cancel.onclick = () => stopVoiceNote(true);
        el('voice-note-btn').before(cancel);
    } catch (e) {
        alert('Разрешите доступ к микрофону для записи голосовых сообщений');
    }
}

if (el('voice-note-btn')) {
    el('voice-note-btn').addEventListener('click', () => {
        if (voiceNoteRecorder) stopVoiceNote();
        else startVoiceNote();
    });
}

async function uploadVoiceToCatbox(blob) {
    const file = new File([blob], `voice-${Date.now()}.webm`, { type: blob.type });
    return uploadFileToCatbox(file, { allowAudio: true });
}

window.toggleVoicePlayback = (button, url) => {
    const audio = button.parentElement.querySelector('audio');
    if (!audio) return;
    if (audio.paused) {
        audio.play();
        button.innerHTML = '<i class="fa-solid fa-pause"></i>';
        audio.onended = () => { button.innerHTML = '<i class="fa-solid fa-play"></i>'; };
    } else {
        audio.pause();
        button.innerHTML = '<i class="fa-solid fa-play"></i>';
    }
    audio.onloadedmetadata = () => {
        const duration = button.parentElement.querySelector('.voice-duration');
        if (duration && Number.isFinite(audio.duration)) duration.textContent = formatVoiceTime(Math.floor(audio.duration));
    };
};

function openMessageSheet(mId, message) {
    messageSheetData = { mId, message };
    const sheet = el('message-action-sheet');
    if (!sheet) return;
    el('sheet-message-preview').textContent = message.type === 'voice' ? '🎙️ Голосовое сообщение' : (message.text || 'Медиа').substring(0, 80);
    const isMine = message.senderId === user?.uid;
    const isChatMember = activeChatMembers.includes(user?.uid);
    sheet.querySelector('[data-action="edit"]').classList.toggle('is-hidden', !isMine);
    sheet.querySelector('[data-action="delete"]').classList.toggle('is-hidden', !isMine && !isAppAdmin());
    sheet.querySelector('[data-action="pin"]').classList.toggle('is-hidden', !isChatMember);
    sheet.classList.add('open');
    sheet.setAttribute('aria-hidden', 'false');
}

function closeMessageSheet() {
    const sheet = el('message-action-sheet');
    if (sheet) { sheet.classList.remove('open'); sheet.setAttribute('aria-hidden', 'true'); }
    messageSheetData = null;
}

document.querySelectorAll('#message-action-sheet [data-action]').forEach(button => {
    button.addEventListener('click', async () => {
        if (!messageSheetData) return;
        const { mId, message } = messageSheetData;
        const action = button.dataset.action;
        closeMessageSheet();
        if (action === 'reply') setReply(mId, message.type ? 'Медиа' : message.text, message.senderNick);
        if (action === 'copy') await navigator.clipboard?.writeText(message.text || '');
        if (action === 'forward') forwardMsg(mId);
        if (action === 'pin') togglePinMessage(mId);
        if (action === 'edit') editMsg(mId);
        if (action === 'delete') deleteMsg(mId);
    });
});

// === WEBRTC VIDEO CALL ===
window.toggleMic = () => {
    if (localStream) {
        const track = localStream.getAudioTracks()[0];
        if (track) {
            track.enabled = !track.enabled;
            el('btn-mic').innerHTML = track.enabled ? '<i class="fa-solid fa-microphone"></i>' : '<i class="fa-solid fa-microphone-slash"></i>';
            el('btn-mic').style.background = track.enabled ? '#334155' : '#ef4444';
        }
    }
};

window.toggleCam = () => {
    if (localStream) {
        const track = localStream.getVideoTracks()[0];
        if (track) {
            track.enabled = !track.enabled;
            el('btn-cam').innerHTML = track.enabled ? '<i class="fa-solid fa-video"></i>' : '<i class="fa-solid fa-video-slash"></i>';
            el('btn-cam').style.background = track.enabled ? '#334155' : '#ef4444';
        }
    }
};

async function setupLocalMedia() {
    if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Для звонков открой Papa Send через HTTPS или localhost в поддерживаемом браузере.');
    }
    localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    el('local-video').srcObject = localStream;
}

window.startCall = async () => {
    if (!activeChatId || currentCallRoom) return;
    const roomId = activeChatId;
    if (!activeChatMembers.includes(user.uid)) {
        return alert('Для звонка нужно состоять в чате.');
    }
    const members = [...new Set([...activeChatMembers, user.uid])];
    if (members.length < 2) {
        alert('В этом чате пока нет другого участника для звонка.');
        return;
    }
    currentCallRoom = roomId;
    currentCallMembers = members;
    activeCallId = createCallId();
    setCallConnectionStatus('connecting', 'video');

    try {
        await joinCallRoom(activeCallId);
        await Promise.all(members.filter(memberId => memberId !== user.uid).map(memberId =>
            set(ref(rtdb, `ringing/${memberId}`), {
                roomId,
                callerNick: user.nickname,
                callerUid: user.uid,
                callId: activeCallId,
                timestamp: Date.now(),
                type: 'video'
            })
        ));
    } catch (err) {
        console.error("Video call error:", err);
        await window.endCall();
        alert("Не удалось начать видеозвонок: " + (err.message || err));
    }
};

function listenForIncomingCallsRTDB() {
    onValue(ref(rtdb, `voice_ringing/${user.uid}`), (snap) => {
        const data = snap.val();
        if (!currentCallRoom && !pendingCallType && data && data.callerUid !== user.uid && (Date.now() - data.timestamp < 45000)) {
            currentCallRoom = data.roomId;
            pendingCallType = 'voice';
            incomingCallId = data.callId || null;
            el('caller-name').innerText = `☎️ @${data.callerNick} звонит...`;
            el('modal-incoming-call').style.display = 'flex';
        }
    });

    onValue(ref(rtdb, `ringing/${user.uid}`), (snap) => {
        const data = snap.val();
        if (!currentCallRoom && !pendingCallType && data && data.callerUid !== user.uid && (Date.now() - data.timestamp < 45000)) {
            currentCallRoom = data.roomId;
            pendingCallType = 'video';
            incomingCallId = data.callId || null;
            el('caller-name').innerText = `📹 @${data.callerNick} приглашает в видео-звонок...`;
            el('modal-incoming-call').style.display = 'flex';
        }
    });
}

window.answerCall = async () => {
    el('modal-incoming-call').style.display = 'none';
    const callType = pendingCallType;
    const roomId = currentCallRoom;
    activeCallId = incomingCallId;
    pendingCallType = null;
    incomingCallId = null;
    if (!roomId || !activeCallId || !['voice', 'video'].includes(callType)) {
        currentCallRoom = null;
        currentCallMembers = [];
        return;
    }

    try {
        await remove(ref(rtdb, `ringing/${user.uid}`));
        await remove(ref(rtdb, `voice_ringing/${user.uid}`));
        const chatDoc = await getDoc(doc(db, "chats", roomId));
        if (!chatDoc.exists()) throw new Error("Чат звонка не найден");

        const chat = chatDoc.data();
        if (!Array.isArray(chat.members) || !chat.members.includes(user.uid)) {
            throw new Error("Вы не состоите в чате этого звонка");
        }

        currentCallMembers = [...chat.members];
        if (callType === 'voice') {
            voiceCallActive = true;
            voiceCallStartTime = Date.now();
            voiceStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
            el('voice-call-screen').style.display = 'flex';
            const otherId = chat.members.find(id => id !== user.uid);
            el('voice-caller-name').innerText = '@' + (chat.type === 'dm' ? (chat.nicks?.[otherId] || 'Пользователь') : (chat.name || 'Группа'));
            remoteAudio.muted = false;
            setCallConnectionStatus('connecting', 'voice');
            window.startVoiceCallTimer();
            await joinVoiceCallRoom(activeCallId);
            await setupVoiceCall(activeCallId, currentCallMembers);
        } else {
            await joinCallRoom(activeCallId);
        }
    } catch (err) {
        console.error("Error answering call:", err);
        if (callType === 'voice') {
            await window.endVoiceCall();
        } else {
            await window.endCall();
        }
        alert("Не удалось подключиться к звонку: " + (err.message || err));
    }
};

window.rejectCall = async () => {
    el('modal-incoming-call').style.display = 'none';
    pendingCallType = null;
    try {
        await remove(ref(rtdb, `ringing/${user.uid}`));
        await remove(ref(rtdb, `voice_ringing/${user.uid}`));
    } catch (e) {
        console.error(e);
    }
    currentCallRoom = null;
    currentCallMembers = [];
    activeCallId = null;
    incomingCallId = null;
};

async function joinCallRoom(roomId) {
    el('call-screen').style.display = 'flex';
    await setupLocalMedia();

    const myPresenceRef = ref(rtdb, `calls/${roomId}/participants/${user.uid}`);
    await set(myPresenceRef, true);
    await onDisconnect(myPresenceRef).remove();

    callListeners.forEach(unsubscribe => unsubscribe());
    callListeners = [];
    callListeners.push(onChildAdded(ref(rtdb, `calls/${roomId}/participants`), (snap) => {
        const peerUid = snap.key;
        if (peerUid !== user.uid) {
            const isInitiator = user.uid > peerUid;
            setupPeerConnection(peerUid, roomId, isInitiator);
        }
    }));

    callListeners.push(onValue(ref(rtdb, `calls/${roomId}/participants`), (snap) => {
        const activeUsers = snap.val() || {};
        Object.keys(peers).forEach(peerUid => {
            if (!activeUsers[peerUid]) removePeer(peerUid);
        });
    }));
}

async function setupPeerConnection(peerUid, roomId, isInitiator) {
    if (peers[peerUid]) return;

    try {
        const pc = new RTCPeerConnection(await getRtcConfiguration());
        peers[peerUid] = pc;
        peerListeners[peerUid] = [];
        monitorCallConnection(pc);

        if (localStream && localStream.getTracks().length > 0) {
            localStream.getTracks().forEach(t => pc.addTrack(t, localStream));
        }

        const pendingCandidates = [];
        let remoteDescriptionReady = false;
        const addRemoteCandidate = async (candidate) => {
            if (!remoteDescriptionReady) {
                pendingCandidates.push(candidate);
                return;
            }
            try {
                await pc.addIceCandidate(new RTCIceCandidate(candidate));
            } catch (err) {
                console.error("Error adding ICE candidate:", err);
            }
        };
        const applyRemoteDescription = async (description) => {
            await pc.setRemoteDescription(new RTCSessionDescription(description));
            remoteDescriptionReady = true;
            while (pendingCandidates.length) {
                await addRemoteCandidate(pendingCandidates.shift());
            }
        };

        pc.ontrack = (e) => {
            let vid = el(`vid-${peerUid}`);
            if (!vid) {
                vid = document.createElement('video');
                vid.id = `vid-${peerUid}`;
                vid.autoplay = true;
                vid.playsInline = true;
                vid.style.maxHeight = '60vh';
                const vc = document.querySelector('.video-container');
                if (vc) vc.insertBefore(vid, el('local-video'));
            }
            if (e.streams && e.streams[0]) {
                // If stream has only audio -> attach to remote-audio element to avoid video blocking
                const s = e.streams[0];
                if (s.getVideoTracks().length === 0 && s.getAudioTracks().length > 0) {
                    if (remoteAudio) {
                        remoteAudio.srcObject = s;
                        remoteAudio.play().catch(() => console.debug('Autoplay blocked for remote audio'));
                    } else {
                        vid.srcObject = s;
                    }
                } else {
                    vid.srcObject = s;
                }
            }
        };

        pc.onicecandidate = (e) => {
            if (e.candidate) {
                push(ref(rtdb, `calls/${roomId}/signals/${user.uid}_${peerUid}/candidates`), e.candidate.toJSON());
            }
        };

        pc.onerror = (err) => {
            console.error(`PeerConnection error for ${peerUid}:`, err);
        };

        peerListeners[peerUid].push(onChildAdded(ref(rtdb, `calls/${roomId}/signals/${peerUid}_${user.uid}/candidates`), (snap) => {
            if (snap.val() && pc.signalingState !== "closed") {
                addRemoteCandidate(snap.val());
            }
        }));

        if (isInitiator) {
            try {
                const offer = await pc.createOffer();
                await pc.setLocalDescription(offer);
                await set(ref(rtdb, `calls/${roomId}/signals/${user.uid}_${peerUid}/offer`), offer);

                peerListeners[peerUid].push(onValue(ref(rtdb, `calls/${roomId}/signals/${peerUid}_${user.uid}/answer`), async (snap) => {
                    const answer = snap.val();
                    if (answer && pc.signalingState === "have-local-offer") {
                        try {
                            await applyRemoteDescription(answer);
                        } catch (err) {
                            console.error("Error setting remote description:", err);
                        }
                    }
                }));
            } catch (err) {
                console.error("Error creating video offer:", err);
                removePeer(peerUid);
            }
        } else {
            peerListeners[peerUid].push(onValue(ref(rtdb, `calls/${roomId}/signals/${peerUid}_${user.uid}/offer`), async (snap) => {
                const offer = snap.val();
                if (offer && pc.signalingState === "stable") {
                    try {
                        await applyRemoteDescription(offer);
                        const answer = await pc.createAnswer();
                        await pc.setLocalDescription(answer);
                        await set(ref(rtdb, `calls/${roomId}/signals/${user.uid}_${peerUid}/answer`), answer);
                    } catch (err) {
                        console.error("Error creating video answer:", err);
                    }
                }
            }));
        }
    } catch (err) {
        console.error("Error setting up peer connection:", err);
        removePeer(peerUid);
    }
}

function removePeer(peerUid) {
    (peerListeners[peerUid] || []).forEach(unsubscribe => unsubscribe());
    delete peerListeners[peerUid];
    try {
        if (peers[peerUid]) {
            const pc = peers[peerUid];
            pc.close();
            delete peers[peerUid];
        }
    } catch (err) {
        console.error("Error closing peer connection:", err);
    }

    try {
        const vid = el(`vid-${peerUid}`);
        if (vid) {
            vid.srcObject = null;
            vid.remove();
        }
    } catch (err) {
        console.error("Error removing video element:", err);
    }
}

window.endCall = async () => {
    el('call-screen').style.display = 'none';
    const roomId = activeCallId;
    callListeners.forEach(unsubscribe => unsubscribe());
    callListeners = [];
    const peerIds = Array.from(new Set([
        ...Object.keys(peers),
        ...currentCallMembers.filter(memberId => memberId !== user.uid)
    ]));

    if (roomId) {
        for (const peerUid of peerIds) {
            try {
                await Promise.all([
                    remove(ref(rtdb, `calls/${roomId}/signals/${user.uid}_${peerUid}`)),
                    remove(ref(rtdb, `calls/${roomId}/signals/${peerUid}_${user.uid}`))
                ]);
            } catch (err) {
                console.error("Error removing signals:", err);
            }
        }

        try {
            await remove(ref(rtdb, `calls/${roomId}/participants/${user.uid}`));
        } catch (err) {
            console.error("Error removing participant:", err);
        }
    }

    peerIds.forEach(peerUid => {
        try {
            removePeer(peerUid);
        } catch (err) {
            console.error("Error removing peer:", err);
        }
    });

    if (localStream) {
        localStream.getTracks().forEach(t => {
            try {
                t.stop();
            } catch (err) {
                console.error("Error stopping track:", err);
            }
        });
        localStream = null;
    }
    if (el('local-video')) el('local-video').srcObject = null;

    isRecording = false;
    if (remoteAudio) remoteAudio.srcObject = null;
    await Promise.all(currentCallMembers.filter(memberId => memberId !== user.uid).map(memberId =>
        remove(ref(rtdb, `ringing/${memberId}`)).catch(err => {
            console.error("Error removing outgoing ringing:", err);
        })
    ));
    currentCallRoom = null;
    currentCallMembers = [];
    activeCallId = null;
    incomingCallId = null;
    try {
        await remove(ref(rtdb, `ringing/${user.uid}`));
    } catch (err) {
        console.error("Error removing ringing:", err);
    }
};

// === VOICE CALL ===
window.startVoiceCall = async () => {
    if (!activeChatId || currentCallRoom) return;
    const roomId = activeChatId;
    if (!activeChatMembers.includes(user.uid)) {
        return alert('Для звонка нужно состоять в чате.');
    }
    const members = [...new Set([...activeChatMembers, user.uid])];
    if (members.length < 2) {
        alert('В этом чате пока нет другого участника для звонка.');
        return;
    }
    const chatData = activeChatData;
    currentCallRoom = roomId;
    currentCallMembers = members;
    activeCallId = createCallId();
    try {
        if (!navigator.mediaDevices?.getUserMedia) {
            throw new Error('Для звонков открой Papa Send через HTTPS или localhost в поддерживаемом браузере.');
        }
        voiceStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        voiceCallActive = true;
        voiceCallStartTime = Date.now();
        el('voice-call-screen').style.display = 'flex';
        remoteAudio.muted = false;
        setCallConnectionStatus('connecting', 'voice');

        const chat = chatData || (await getDoc(doc(db, "chats", roomId))).data();
        if (!chat) throw new Error("Чат не найден");
        if (!Array.isArray(chat.members) || !chat.members.includes(user.uid)) {
            throw new Error("Вы не состоите в чате этого звонка");
        }
        const otherId = members.find(id => id !== user.uid);
        if (!chat) throw new Error("Чат не найден");
        const chatName = chat.type === 'dm' ? (chat.nicks?.[otherId] || 'Пользователь') : (chat.name || 'Группа');

        el('voice-caller-name').innerText = '@' + chatName;

        await joinVoiceCallRoom(activeCallId);
        await Promise.all(members.filter(memberId => memberId !== user.uid).map(memberId =>
            set(ref(rtdb, `voice_ringing/${memberId}`), {
                    roomId,
                    callerNick: user.nickname,
                    callerUid: user.uid,
                    callId: activeCallId,
                    timestamp: Date.now(),
                    type: 'voice'
                })
        ));

        window.startVoiceCallTimer();
        await setupVoiceCall(activeCallId, members);
    } catch (e) {
        console.error("Voice call error:", e);
        await window.endVoiceCall();
        alert("Не удалось начать голосовой звонок: " + (e.message || e));
    }
};

window.startVoiceCallTimer = () => {
    if (voiceCallTimer) clearInterval(voiceCallTimer);
    voiceCallTimer = setInterval(() => {
        const elapsed = Math.floor((Date.now() - voiceCallStartTime) / 1000);
        const mins = Math.floor(elapsed / 60);
        const secs = elapsed % 60;
        el('call-timer').innerText = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }, 1000);
};

async function setupVoiceCall(roomId = currentCallRoom, members = currentCallMembers) {
    if (!roomId) return;

    members.forEach(memberId => {
        if (memberId !== user.uid) {
            const isInitiator = user.uid > memberId;
            setupVoicePeerConnection(memberId, roomId, isInitiator);
        }
    });
}

async function joinVoiceCallRoom(callId) {
    const participantRef = ref(rtdb, `voice_calls/${callId}/participants/${user.uid}`);
    await set(participantRef, true);
    await onDisconnect(participantRef).remove();
}

async function setupVoicePeerConnection(peerId, roomId, isInitiator) {
    if (peers[peerId]) return;

    try {
        const pc = new RTCPeerConnection(await getRtcConfiguration());
        peers[peerId] = pc;
        peerListeners[peerId] = [];
        monitorCallConnection(pc);

        if (voiceStream && voiceStream.getTracks().length > 0) {
            voiceStream.getTracks().forEach(t => pc.addTrack(t, voiceStream));
        }

        const pendingCandidates = [];
        let remoteDescriptionReady = false;
        const addRemoteCandidate = async (candidate) => {
            if (!remoteDescriptionReady) {
                pendingCandidates.push(candidate);
                return;
            }
            try {
                await pc.addIceCandidate(new RTCIceCandidate(candidate));
            } catch (err) {
                console.error("Error adding voice ICE candidate:", err);
            }
        };
        const applyRemoteDescription = async (description) => {
            await pc.setRemoteDescription(new RTCSessionDescription(description));
            remoteDescriptionReady = true;
            while (pendingCandidates.length) {
                await addRemoteCandidate(pendingCandidates.shift());
            }
        };

        pc.onicecandidate = (e) => {
            if (e.candidate) {
                push(ref(rtdb, `voice_signals/${roomId}/${user.uid}_${peerId}/candidates`), e.candidate.toJSON());
            }
        };

        pc.onerror = (err) => {
            console.error(`Voice PeerConnection error for ${peerId}:`, err);
        };

        peerListeners[peerId].push(onChildAdded(ref(rtdb, `voice_signals/${roomId}/${peerId}_${user.uid}/candidates`), (snap) => {
            if (snap.val() && pc.signalingState !== "closed") {
                addRemoteCandidate(snap.val());
            }
        }));

        pc.ontrack = (e) => {
            // for voice calls, attach audio to remoteAudio element
            if (e.streams && e.streams[0]) {
                const s = e.streams[0];
                if (remoteAudio) {
                    remoteAudio.srcObject = s;
                    remoteAudio.play().catch(()=>console.debug('Autoplay blocked for remote audio'));
                }
            }
        };

        if (isInitiator) {
            try {
                const offer = await pc.createOffer();
                await pc.setLocalDescription(offer);
                await set(ref(rtdb, `voice_signals/${roomId}/${user.uid}_${peerId}/offer`), offer);

                peerListeners[peerId].push(onValue(ref(rtdb, `voice_signals/${roomId}/${peerId}_${user.uid}/answer`), async (snap) => {
                    const answer = snap.val();
                    if (answer && pc.signalingState === "have-local-offer") {
                        try {
                            await applyRemoteDescription(answer);
                        } catch (err) {
                            console.error("Error setting voice remote description:", err);
                        }
                    }
                }));
            } catch (err) {
                console.error("Error creating voice offer:", err);
                removePeer(peerId);
            }
        } else {
            peerListeners[peerId].push(onValue(ref(rtdb, `voice_signals/${roomId}/${peerId}_${user.uid}/offer`), async (snap) => {
                const offer = snap.val();
                if (offer && pc.signalingState === "stable") {
                    try {
                        await applyRemoteDescription(offer);
                        const answer = await pc.createAnswer();
                        await pc.setLocalDescription(answer);
                        await set(ref(rtdb, `voice_signals/${roomId}/${user.uid}_${peerId}/answer`), answer);
                    } catch (err) {
                        console.error("Error creating voice answer:", err);
                    }
                }
            }));
        }
    } catch (err) {
        console.error("Error setting up voice peer connection:", err);
        removePeer(peerId);
    }
}

window.toggleVoiceMic = () => {
    if (voiceStream) {
        const track = voiceStream.getAudioTracks()[0];
        if (track) {
            track.enabled = !track.enabled;
            el('voice-btn-mic').innerHTML = track.enabled
                ? '<i class="fa-solid fa-microphone"></i>'
                : '<i class="fa-solid fa-microphone-slash"></i>';
            el('voice-btn-mic').style.background = track.enabled ? '#334155' : '#ef4444';
        }
    }
};

window.toggleSpeaker = () => {
    const btn = el('voice-btn-speaker');
    const isMuted = remoteAudio?.muted || false;
    if (remoteAudio) remoteAudio.muted = !isMuted;
    btn.style.background = isMuted ? '#334155' : '#ef4444';
    btn.innerHTML = isMuted
        ? '<i class="fa-solid fa-volume-high"></i>'
        : '<i class="fa-solid fa-volume-xmark"></i>';
};

window.endVoiceCall = async () => {
    voiceCallActive = false;
    if (voiceCallTimer) {
        clearInterval(voiceCallTimer);
        voiceCallTimer = null;
    }

    el('voice-call-screen').style.display = 'none';
    if (remoteAudio) remoteAudio.srcObject = null;

    const roomId = activeCallId;
    const peerIds = Array.from(new Set([
        ...Object.keys(peers),
        ...currentCallMembers.filter(memberId => memberId !== user.uid)
    ]));
    peerIds.forEach(peerId => {
        try {
            removePeer(peerId);
        } catch (err) {
            console.error("Error removing voice peer:", err);
        }
    });

    if (voiceStream) {
        voiceStream.getTracks().forEach(t => {
            try {
                t.stop();
            } catch (err) {
                console.error("Error stopping voice track:", err);
            }
        });
        voiceStream = null;
    }

    if (roomId) {
        for (const peerId of peerIds) {
            try {
                await Promise.all([
                    remove(ref(rtdb, `voice_signals/${roomId}/${user.uid}_${peerId}`)),
                    remove(ref(rtdb, `voice_signals/${roomId}/${peerId}_${user.uid}`))
                ]);
            } catch (err) {
                console.error("Error removing voice signals:", err);
            }
        }
        try {
            await remove(ref(rtdb, `voice_calls/${roomId}/participants/${user.uid}`));
        } catch (err) {
            console.error("Error removing voice participant:", err);
        }
    }

    await Promise.all(currentCallMembers.filter(memberId => memberId !== user.uid).map(memberId =>
        remove(ref(rtdb, `voice_ringing/${memberId}`)).catch(err => {
            console.error("Error removing voice ringing:", err);
        })
    ));
    try {
        await remove(ref(rtdb, `voice_ringing/${user.uid}`));
    } catch (err) {
        console.error("Error removing own voice ringing:", err);
    }
    currentCallRoom = null;
    currentCallMembers = [];
    activeCallId = null;
    incomingCallId = null;
};

// === SCREEN SHARE ===
window.toggleScreenShare = async () => {
    if (screenSharing) {
        window.stopScreenShare();
    } else {
        await window.startScreenShare();
    }
};

window.startScreenShare = async () => {
    try {
        screenStream = await navigator.mediaDevices.getDisplayMedia({
            video: {
                cursor: "always",
                displaySurface: "monitor"
            },
            audio: false
        });

        const videoElement = el('screen-video');
        videoElement.srcObject = screenStream;
        el('screen-share-preview').style.display = 'block';

        const btn = el('btn-screen-share');
        btn.style.background = '#22c55e';
        btn.innerHTML = '<i class="fa-solid fa-display"></i>';

        screenSharing = true;

        if (localStream && currentCallRoom) {
            const screenTrack = screenStream.getVideoTracks()[0];
            Object.keys(peers).forEach(peerUid => {
                try {
                    const sender = peers[peerUid].getSenders().find(s => s.track?.kind === 'video');
                    if (sender) {
                        sender.replaceTrack(screenTrack);
                    }
                } catch (err) {
                    console.error("Error replacing track:", err);
                }
            });
        }

        screenStream.getVideoTracks()[0].onended = () => {
            window.stopScreenShare();
        };
    } catch (err) {
        console.error("Error sharing screen:", err);
        if (err.name !== "NotAllowedError") {
            alert("❌ Ошибка при запросе экрана");
        }
    }
};

window.stopScreenShare = async () => {
    if (screenStream) {
        screenStream.getTracks().forEach(track => {
            try {
                track.stop();
            } catch (err) {
                console.error("Error stopping screen track:", err);
            }
        });
        screenStream = null;
    }

    el('screen-share-preview').style.display = 'none';

    const btn = el('btn-screen-share');
    btn.style.background = '#334155';
    btn.innerHTML = '<i class="fa-solid fa-display"></i>';

    screenSharing = false;

    if (localStream && currentCallRoom) {
        const videoTrack = localStream.getVideoTracks()[0];
        if (videoTrack) {
            Object.keys(peers).forEach(peerUid => {
                try {
                    const sender = peers[peerUid].getSenders().find(s => s.track?.kind === 'video');
                    if (sender) {
                        sender.replaceTrack(videoTrack);
                    }
                } catch (err) {
                    console.error("Error replacing video track:", err);
                }
            });
        }
    }
};

// === PROFILE ===
window.openProfile = () => {
    openModal('modal-profile');
    if (el('profile-nick')) renderName(el('profile-nick'), '@' + (user?.nickname || ''), Boolean(user?.isVerify), isAppAdmin());
    if (el('profile-bio')) el('profile-bio').value = user?.bio || '';
    const avatarContainer = el('profile-avatar-view');
    if (avatarContainer) {
        if (user?.avatarUrl) avatarContainer.innerHTML = `<img src="${user.avatarUrl}" style="width:100%; height:100%; border-radius:50%; object-fit:cover;" onerror="this.onerror=null;this.src='/assets/default-avatar.png'">`;
        else avatarContainer.innerText = user?.emoji || "👤";
    }

    const grid = el('profile-emojis');
    if (grid) {
        grid.innerHTML = '';
        emojiList.forEach(e => {
            const s = document.createElement('span');
            s.className = 'emoji-item';
            s.innerText = e;
            s.onclick = async () => {
                await updateDoc(doc(db, "users", user.uid), { emoji: e });
                user.emoji = e;
                el('profile-avatar-view').innerText = e;
                updateAvatarDisplay();
            };
            grid.appendChild(s);
        });
    }
};

window.saveProfile = async () => {
    const bio = el('profile-bio')?.value.trim().substring(0, 160) || '';
    try {
        await updateDoc(doc(db, "users", user.uid), { bio });
        user.bio = bio;
        alert('Профиль сохранён');
    } catch (e) {
        console.error(e);
        alert('Не удалось сохранить профиль');
    }
};

// === USER PROFILE ===
window.openUserProfile = async (userId) => {
    const requestId = ++profileRequestId;
    selectedUserProfile = null;
    el('profile-user-nick').textContent = 'Загрузка профиля...';
    el('profile-status-text').textContent = '';
    el('profile-user-bio').textContent = '';
    el('profile-user-bio').style.display = 'none';
    setAvatarContent(el('user-avatar-large'), null, '👤');
    ['profile-start-chat', 'profile-start-call', 'profile-block-user'].forEach(id => {
        el(id).disabled = true;
    });
    openModal('modal-user-profile');
    try {
        const userDoc = await getDoc(doc(db, "users", userId));
        if (requestId !== profileRequestId) return;
        if (!userDoc.exists()) throw new Error("Пользователь не найден.");
        const userData = { ...userDoc.data(), uid: userDoc.id };

        selectedUserProfile = userData;

        renderName(el('profile-user-nick'), '@' + (userData.nickname || 'Пользователь'), Boolean(userData.isVerify), userData.role === 'admin');
        const isOnline = Boolean(userData.isOnline && userData.showOnlineStatus !== false);
        el('profile-status-text').textContent = isOnline ? "В сети" : "Не в сети";
        el('profile-user-bio').innerText = userData.bio || '';
        el('profile-user-bio').style.display = userData.bio ? 'block' : 'none';
        const blockButton = el('profile-block-user');
        if (blockButton) {
            blockButton.disabled = false;
            blockButton.innerHTML = blockedUsers.includes(userId)
                ? '<i class="fa-solid fa-unlock"></i> Разблокировать'
                : '<i class="fa-solid fa-ban"></i> Заблокировать';
        }
        el('profile-start-chat').disabled = false;
        el('profile-start-call').disabled = false;
        el('profile-user-status').querySelector('.status-dot').className =
            `status-dot ${isOnline ? 'dot-online' : 'dot-offline'}`;

        const avatarDiv = el('user-profile-content').querySelector('.user-avatar-large');
        setAvatarContent(avatarDiv, userData.avatarUrl, userData.emoji);

    } catch (e) {
        console.error("Error loading profile:", e);
        if (requestId === profileRequestId) {
            closeAllModals();
            alert(e.message || "Не удалось загрузить профиль.");
        }
    }
};

window.toggleBlockSelectedUser = () => {
    if (!selectedUserProfile) return;
    const id = selectedUserProfile.uid;
    blockedUsers = blockedUsers.includes(id) ? blockedUsers.filter(uid => uid !== id) : [...blockedUsers, id];
    localStorage.setItem('blockedUsers', JSON.stringify(blockedUsers));
    closeAllModals();
    if (activeChatId) openChat(activeChatId, el('active-name').innerText, el('active-emoji'), false, activeChatData);
};

window.startDMWithNick = async () => {
    if (!selectedUserProfile) return;
    await ensureDirectChat(selectedUserProfile);
    closeAllModals();
};

window.startCallWithNick = async () => {
    if (!selectedUserProfile) return;
    const cid = await ensureDirectChat(selectedUserProfile);
    activeChatId = cid;
    activeChatMembers = [user.uid, selectedUserProfile.uid];
    closeAllModals();
    await startCall();
};

window.startCallWithId = async (userId) => {
    try {
        const targetDoc = await getDoc(doc(db, 'users', userId));
        if (!targetDoc.exists()) throw new Error('Пользователь не найден.');
        const target = { ...targetDoc.data(), uid: targetDoc.id };
        const cid = await ensureDirectChat(target);
        activeChatId = cid;
        activeChatMembers = [user.uid, userId];
        closeAllModals();
        await startCall();
    } catch (error) {
        console.error('Could not start call:', error);
        alert(error.message || 'Не удалось начать звонок.');
    }
};

// === GROUPS ===
window.confirmCreateGroup = async () => {
    const name = el('new-group-name').value.trim();
    if (!name) return alert('Введите название группы.');
    if (name.length > 80) return alert('Название группы не должно превышать 80 символов.');
    try {
        await addDoc(collection(db, "chats"), {
            name,
            type: 'group',
            members: [user.uid],
            lastMessage: "👥 Группа создана",
            typing: {},
            emoji: "👥",
            pinnedMessages: [],
            roles: { [user.uid]: 'admin' },
            createdAt: serverTimestamp()
        });
        el('new-group-name').value = '';
        closeAllModals();
    } catch (error) {
        console.error('Could not create group:', error);
        alert('Не удалось создать группу: ' + (error.message || error));
    }
};

window.confirmCreateChannel = async () => {
    const name = el('new-channel-name')?.value.trim();
    const description = el('new-channel-description')?.value.trim() || '';
    if (!name) return alert('Введите название канала');
    try {
        await addDoc(collection(db, "chats"), {
            name, description, type: 'channel', members: [user.uid],
            admins: [user.uid], roles: { [user.uid]: 'admin' },
            lastMessage: '📣 Канал создан', pinnedMessages: [], typing: {},
            createdAt: serverTimestamp()
        });
        el('new-channel-name').value = '';
        el('new-channel-description').value = '';
        closeAllModals();
    } catch (e) {
        console.error(e);
        alert('Не удалось создать канал');
    }
};

window.toggleMuteChat = () => {
    if (!activeChatId) return;
    mutedChats = mutedChats.includes(activeChatId)
        ? mutedChats.filter(id => id !== activeChatId)
        : [...mutedChats, activeChatId];
    localStorage.setItem('mutedChats', JSON.stringify(mutedChats));
    updateMuteChatButton();
};

window.confirmAddMember = async () => {
    const nick = normalizeNickname(el('member-nick')?.value);
    const role = el('member-role')?.value || 'member';
    if (!activeGroupId || !nick) return;
    try {
        const member = await getUniqueUserByNickname(nick);
        if (!member) return alert("Пользователь не найден.");
        const memberId = member.uid;
        await updateDoc(doc(db, "chats", activeGroupId), {
            members: arrayUnion(memberId),
            [`roles.${memberId}`]: role
        });

        if (!activeChatMembers.includes(memberId)) activeChatMembers.push(memberId);
        el('member-nick').value = '';
        closeAllModals();
    } catch (error) {
        console.error("Could not add group member:", error);
        alert(error.message || "Не удалось добавить участника.");
    }
};

window.openGroupSettingsBtn = () => {
    openGroupSettings(activeChatId);
};

window.openGroupSettings = async (groupId) => {
    activeGroupId = groupId;
    try {
        const groupDoc = await getDoc(doc(db, "chats", groupId));
        const group = groupDoc.data();

        el('group-name-input').value = group.name || '';
        el('group-avatar').innerText = group.emoji || '👥';

        const membersList = el('members-list');
        membersList.innerHTML = '';

        for (let memberId of group.members) {
            const userDoc = await getDoc(doc(db, "users", memberId));
            const userData = userDoc.data();

            const div = document.createElement('div');
            div.className = 'member-item';

            const avatar = userData.avatarUrl
                ? `<img src="${userData.avatarUrl}" style="width:100%; height:100%; border-radius:50%; object-fit:cover;" onerror="this.onerror=null;this.src='/assets/default-avatar.png'">`
                : userData.emoji;

            const role = group.roles?.[memberId] || 'member';
            const roleEmoji = role === 'admin' ? '👑' : role === 'moderator' ? '🛡️' : '👤';

            div.innerHTML = `
                <div class="member-info">
                    <div class="member-avatar">${avatar}</div>
                    <div>
                        <div style="font-weight:500;">@${userData.nickname}</div>
                        <div class="member-role">${roleEmoji} ${role === 'admin' ? 'Администратор' : role === 'moderator' ? 'Модератор' : 'Участник'}</div>
                    </div>
                </div>
                <div class="member-actions">
                    ${memberId !== user.uid ? `<button onclick="removeMember('${memberId}')"><i class="fa-solid fa-trash"></i></button>` : ''}
                </div>
            `;
            membersList.appendChild(div);
        }

        openModal('modal-group-settings');
    } catch (e) {
        console.error("Error loading group settings:", e);
        alert('Не удалось открыть настройки группы/канала: ' + (e.message || e));
    }
};

window.updateGroupName = async () => {
    const name = el('group-name-input').value.trim();
    if (!name || !activeGroupId) return alert('❌ Введите название');
    if (name.length > 80) return alert('Название не должно превышать 80 символов.');

    try {
        await updateDoc(doc(db, "chats", activeGroupId), { name });
        alert('✅ Название обновлено!');
    } catch (e) {
        console.error('Could not update community name:', e);
        alert('Не удалось изменить название: ' + (e.message || e));
    }
};

window.uploadGroupAvatar = async () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = async (e) => {
        const file = e.target.files[0];
        if (!file || !activeGroupId) return;

        try {
            if (!file.type.startsWith('image/')) throw new Error("Выберите изображение");
            if (file.size > 10 * 1024 * 1024) throw new Error("Аватар группы должен быть меньше 10 MB.");
            showUploadProgress();
            const avatarUrl = await uploadFileToCatbox(file);
            await updateDoc(doc(db, "chats", activeGroupId), { groupAvatarUrl: avatarUrl });
            el('group-avatar').innerHTML = `<img src="${avatarUrl}" style="width:100%; height:100%; border-radius:12px; object-fit:cover;" onerror="this.onerror=null;this.src='/assets/default-avatar.png'">`;
            alert('✅ Аватар обновлен!');
        } catch (err) {
            console.error(err);
            alert('❌ Ошибка загрузки аватара: ' + (err.message || err));
        } finally {
            hideUploadProgress();
        }
    };
    input.click();
};

window.removeMember = async (memberId) => {
    if (!confirm('🗑️ Удалить участника?') || !activeGroupId) return;
    try {
        const groupDoc = await getDoc(doc(db, "chats", activeGroupId));
        const members = groupDoc.data().members.filter(id => id !== memberId);
        await updateDoc(doc(db, "chats", activeGroupId), { members });
        openGroupSettings(activeGroupId);
    } catch (e) {
        console.error(e);
    }
};

window.deleteGroup = async () => {
    if (!confirm('⚠️ Удалить группу? Это необратимо!') || !activeGroupId) return;
    try {
        const messagesRef = collection(db, `chats/${activeGroupId}/messages`);
        while (true) {
            const messages = await getDocs(query(messagesRef, limit(450)));
            if (messages.empty) break;
            const batch = writeBatch(db);
            messages.docs.forEach(message => batch.delete(message.ref));
            await batch.commit();
        }
        await deleteDoc(doc(db, "chats", activeGroupId));
        closeAllModals();
        alert('✅ Группа/канал и его сообщения удалены!');
    } catch (e) {
        console.error('Could not delete community:', e);
        alert('Не удалось удалить группу/канал: ' + (e.message || e));
    }
};

// === SETTINGS ===
function refreshSettingsControls() {
    const controls = {
        darkMode: el('dark-mode-setting'),
        notifications: el('notifications-setting'),
        autoLoadMedia: el('auto-load-media-setting'),
        onlineVisibility: el('online-visibility-setting'),
        messageSize: el('message-size-setting'),
        catboxProxyUrl: el('catbox-proxy-url'),
        settingsAvatar: el('settings-avatar'),
        settingsNick: el('settings-nick')
    };

    if (controls.darkMode) controls.darkMode.checked = selectedTheme ? selectedTheme !== 'light-mode' : isDarkMode;
    if (controls.notifications) controls.notifications.checked = localStorage.getItem('notifications') === 'true';
    if (controls.autoLoadMedia) controls.autoLoadMedia.checked = autoLoadMedia;
    if (controls.onlineVisibility) controls.onlineVisibility.checked = showOnlineStatus;
    if (controls.messageSize) {
        controls.messageSize.value = localStorage.getItem('messageTextSize') || '14px';
        document.documentElement.style.setProperty('--message-font-size', controls.messageSize.value);
    }
    if (controls.catboxProxyUrl) controls.catboxProxyUrl.value = getConfiguredWorkerUrl();
    if (controls.settingsAvatar && user) controls.settingsAvatar.innerHTML = getAvatarHtml(user);
    if (controls.settingsNick && user) controls.settingsNick.innerText = '@' + (user.nickname || 'user');
}

window.openSettings = () => {
    refreshSettingsControls();
    openModal('modal-settings');
};

window.toggleDarkMode = () => {
    const currentlyDark = selectedTheme ? selectedTheme !== 'light-mode' : isDarkMode;
    isDarkMode = !currentlyDark;
    selectedTheme = '';
    localStorage.setItem('darkMode', isDarkMode);
    localStorage.removeItem('selectedTheme');
    applyTheme();
    refreshSettingsControls();
};

window.saveMessageTextSize = (value) => {
    if (!['13px', '14px', '17px'].includes(value)) return;
    localStorage.setItem('messageTextSize', value);
    document.documentElement.style.setProperty('--message-font-size', value);
};

window.toggleNotifications = async (enabled) => {
    if (enabled && !await requestBrowserNotifications()) {
        const checkbox = el('notifications-setting');
        if (checkbox) checkbox.checked = false;
        alert("Разреши уведомления в настройках браузера, чтобы включить их здесь.");
        return;
    }

    localStorage.setItem('notifications', String(enabled));
    const checkbox = el('notifications-setting');
    if (checkbox) checkbox.checked = enabled;
    syncNotificationListeners();
};

window.toggleAutoLoadMedia = (enabled) => {
    autoLoadMedia = Boolean(enabled);
    localStorage.setItem('autoLoadMedia', String(autoLoadMedia));
    if (autoLoadMedia) {
        document.querySelectorAll('.media-load-button').forEach(button => loadDeferredMedia(button));
    }
};

window.toggleOnlineVisibility = async (enabled) => {
    const previousValue = showOnlineStatus;
    showOnlineStatus = Boolean(enabled);
    if (user?.uid) {
        try {
            await updateDoc(doc(db, "users", user.uid), { showOnlineStatus });
            user.showOnlineStatus = showOnlineStatus;
            await setOnlineStatus(!document.hidden);
        } catch (error) {
            showOnlineStatus = previousValue;
            console.error("Could not update online visibility:", error);
            alert("Не удалось сохранить настройку приватности.");
        }
    }
    refreshSettingsControls();
};

window.saveCatboxProxySettings = () => {
    const proxyUrl = el('catbox-proxy-url')?.value.trim() || '';
    if (!proxyUrl) {
        localStorage.removeItem('catboxProxyUrl');
        refreshSettingsControls();
        alert('Локальный адрес очищен. Будет использоваться настройка приложения.');
        return;
    }
    let endpoint;
    try {
        endpoint = new URL(proxyUrl);
    } catch (error) {
        alert("Вставь полный HTTPS URL развёрнутого Cloudflare Worker.");
        return;
    }
    if (endpoint.protocol !== 'https:' || !endpoint.hostname.startsWith('ventaband-catbox-proxy.') ||
        !endpoint.hostname.endsWith('.workers.dev') || endpoint.port ||
        endpoint.pathname !== '/' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
        alert("Укажи корневой HTTPS URL своего Papa Send Catbox Worker.");
        return;
    }
    localStorage.setItem('catboxProxyUrl', endpoint.href.replace(/\/+$/, ''));
    refreshSettingsControls();
    alert("URL Catbox-прокси сохранён на этом устройстве.");
};

window.openBlockedUsers = async () => {
    const list = el('blocked-users-list');
    if (!list) return;
    list.innerHTML = '';
    openModal('modal-blocked-users');

    if (!blockedUsers.length) {
        list.textContent = 'Заблокированных пользователей пока нет.';
        return;
    }

    for (const uid of blockedUsers) {
        const row = document.createElement('div');
        row.className = 'blocked-user-row';
        const name = document.createElement('span');
        name.textContent = 'Загрузка профиля...';
        const unblockButton = document.createElement('button');
        unblockButton.className = 'text-btn';
        unblockButton.type = 'button';
        unblockButton.textContent = 'Разблокировать';
        unblockButton.addEventListener('click', () => {
            blockedUsers = blockedUsers.filter(blockedId => blockedId !== uid);
            localStorage.setItem('blockedUsers', JSON.stringify(blockedUsers));
            row.remove();
            if (!blockedUsers.length) list.textContent = 'Заблокированных пользователей пока нет.';
        });
        row.append(name, unblockButton);
        list.appendChild(row);

        try {
            const userDoc = await getDoc(doc(db, "users", uid));
            name.textContent = userDoc.exists() ? '@' + (userDoc.data().nickname || 'user') : 'Пользователь не найден';
        } catch (error) {
            name.textContent = 'Не удалось загрузить профиль';
            console.error("Could not load blocked user:", error);
        }
    }
};

window.clearDrafts = () => {
    if (!confirm('Удалить все сохранённые черновики сообщений? Остальные настройки останутся.')) return;
    const draftKeys = Object.keys(localStorage).filter(key => key.startsWith('draft_'));
    draftKeys.forEach(key => localStorage.removeItem(key));
    const input = el('input-msg');
    if (input) input.value = '';
    alert(`Удалено черновиков: ${draftKeys.length}.`);
};

// === INITIALIZE ===
document.addEventListener('DOMContentLoaded', () => {
    applyTheme();
    loadThemePicker();
    refreshSettingsControls();

    document.querySelectorAll('.compact-menu-panel').forEach(panel => {
        panel.addEventListener('click', event => {
            if (event.target.closest('button')) panel.closest('details').open = false;
        });
    });
    document.addEventListener('click', event => {
        document.querySelectorAll('.compact-menu[open]').forEach(menu => {
            if (!menu.contains(event.target)) menu.open = false;
        });
    });
    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        document.querySelectorAll('.compact-menu[open]').forEach(menu => {
            menu.open = false;
            menu.querySelector('summary')?.focus();
        });
    });

    const contactsModal = el('modal-contacts');
    if (contactsModal) {
        const observer = new MutationObserver(() => {
            if (contactsModal.style.display === 'flex') {
                loadContacts();
            }
        });
        observer.observe(contactsModal, { attributes: true, attributeFilter: ['style'] });
    }

    const searchInput = el('search-input');
    if (searchInput) {
        searchInput.addEventListener('input', () => searchMessages());
    }

    // ensure mobile UI state on load
    ensureMobileUI();
});

// === CONTACTS ===
window.loadContacts = async () => {
    const contactsContainer = el('contacts-list');
    if (!contactsContainer) return;
    if (!user?.uid) return;
    contactsContainer.textContent = 'Загрузка контактов...';
    try {
        const q = query(collection(db, "chats"), where("members", "array-contains", user.uid));
        const snap = await getDocs(q);
        const contacts = new Map();
        snap.forEach(chatDoc => {
            const chat = chatDoc.data();
            if (normalizeChatType(chat) !== 'dm' || !Array.isArray(chat.members)) return;
            const otherId = chat.members.find(id => id !== user.uid);
            if (!otherId || contacts.has(otherId)) return;
            contacts.set(otherId, {
                id: otherId,
                nick: chat.nicks?.[otherId],
                emoji: chat.emojis?.[otherId],
                avatar: chat.avatarUrls?.[otherId]
            });
        });

        const profiles = await Promise.all([...contacts.values()].map(async contact => {
            try {
                const profileDoc = await getDoc(doc(db, "users", contact.id));
                if (profileDoc.exists()) {
                    const profile = profileDoc.data();
                    return {
                        ...contact,
                        ...profile,
                        id: profileDoc.id,
                        avatar: profile.avatarUrl || null,
                        emoji: profile.emoji || contact.emoji
                    };
                }
            } catch (error) {
                console.error(`Could not load contact ${contact.id}:`, error);
            }
            return contact;
        }));

        contactsContainer.replaceChildren();
        if (!profiles.length) {
            contactsContainer.textContent = '📭 Нет контактов';
            return;
        }

        const nicknameCounts = new Map();
        profiles.forEach(profile => {
            const key = normalizeNickname(profile.nickname || profile.nick) || 'пользователь';
            nicknameCounts.set(key, (nicknameCounts.get(key) || 0) + 1);
        });

        profiles.forEach(contact => {
            const div = document.createElement('div');
            div.className = 'contact-item';
            const nickname = contact.nickname || contact.nick || 'Пользователь';
            div.dataset.search = `${normalizeNickname(nickname)} ${contact.id.toLowerCase()}`;

            const left = document.createElement('button');
            left.className = 'contact-profile-button';
            left.type = 'button';
            const avatar = document.createElement('div');
            avatar.className = 'contact-avatar avatar small';
            setAvatarContent(avatar, contact.avatarUrl || contact.avatar, contact.emoji);

            const name = document.createElement('span');
            name.className = 'contact-name';
            name.textContent = '@' + nickname;
            if ((nicknameCounts.get(normalizeNickname(nickname)) || 0) > 1) {
                const idHint = document.createElement('small');
                idHint.textContent = `ID ${contact.id.slice(0, 6)}`;
                name.appendChild(idHint);
            }
            left.append(avatar, name);
            left.addEventListener('click', () => openUserProfile(contact.id));

            const actions = document.createElement('div');
            actions.className = 'contact-actions';
            const messageButton = document.createElement('button');
            messageButton.className = 'primary-btn';
            messageButton.type = 'button';
            messageButton.title = 'Написать';
            messageButton.setAttribute('aria-label', `Написать: ${nickname}`);
            messageButton.innerHTML = '<i class="fa-solid fa-comment"></i>';
            messageButton.addEventListener('click', () => startDMWithId(contact.id));
            const callButton = document.createElement('button');
            callButton.className = 'primary-btn';
            callButton.type = 'button';
            callButton.title = 'Позвонить';
            callButton.setAttribute('aria-label', `Позвонить: ${nickname}`);
            callButton.innerHTML = '<i class="fa-solid fa-phone"></i>';
            callButton.addEventListener('click', () => startCallWithId(contact.id));
            actions.append(messageButton, callButton);
            div.append(left, actions);
            contactsContainer.appendChild(div);
        });

        const searchInput = el('contacts-search');
        if (searchInput) {
            const filterContacts = () => {
                const searchTerm = normalizeNickname(searchInput.value);
                contactsContainer.querySelectorAll('.contact-item').forEach(row => {
                    row.hidden = !row.dataset.search.includes(searchTerm);
                });
            };
            searchInput.oninput = filterContacts;
            filterContacts();
        }
    } catch (error) {
        console.error("Could not load contacts:", error);
        contactsContainer.textContent = 'Не удалось загрузить контакты.';
    }
};

// === DEBUG HELPERS & MOBILE UI FIXES ===

// Debug: inspect chats visible to current user
window.debugChats = async () => {
  console.log("CURRENT USER:", user);
  if (!user?.uid) {
    console.warn("No authenticated user (user.uid is missing)");
  }
  try {
    if (!user?.uid) return;
    const chatsQuery = isAppAdmin()
      ? collection(db, "chats")
      : query(collection(db, "chats"), where("members", "array-contains", user.uid));
    const snapshot = await getDocs(chatsQuery);
    console.log("[debug] visible chats count:", snapshot.size);
    snapshot.forEach(chat => console.log("chat:", chat.id, chat.data()));
  } catch (err) {
    console.error("[debugChats] error:", err);
  }
};

// Mobile UI helpers
function syncMobileNavigation() {
  const appContainer = el('app');
  if (!appContainer) return;
  const isMobile = window.innerWidth <= 900;
  const chatIsOpen = isMobile && appContainer.classList.contains('show-chat');
  const panel = el('mobile-panel');
  const backBtn = el('btn-back');
  if (panel) panel.style.display = isMobile && !chatIsOpen ? 'flex' : 'none';
  if (backBtn) backBtn.style.display = chatIsOpen ? 'inline-flex' : 'none';
}

window.ensureMobileUI = () => {
  const appContainer = document.querySelector('.app-container');
  if (!appContainer) return;
  if (window.innerWidth <= 900) {
    appContainer.classList.remove('show-chat'); // show list by default on mobile
  }
  syncMobileNavigation();
};

// Back button handler
const backBtn = el('btn-back');
if (backBtn) {
  backBtn.onclick = () => closeChat();
}
window.addEventListener('resize', syncMobileNavigation);

let mobileGestureStartX = 0;
if (el('chat-area')) {
    el('chat-area').addEventListener('touchstart', event => {
        mobileGestureStartX = event.touches[0].clientX;
    }, { passive: true });
    el('chat-area').addEventListener('touchend', event => {
        const delta = event.changedTouches[0].clientX - mobileGestureStartX;
        if (window.innerWidth <= 900 && mobileGestureStartX < 42 && delta > 80) closeChat();
    }, { passive: true });
}

function updateMobileViewportHeight() {
    const height = window.visualViewport?.height || window.innerHeight;
    document.documentElement.style.setProperty('--mobile-viewport-height', `${Math.round(height)}px`);
}

if (window.visualViewport) {
    updateMobileViewportHeight();
    window.visualViewport.addEventListener('resize', () => {
        updateMobileViewportHeight();
        if (document.activeElement === el('input-msg')) {
            requestAnimationFrame(() => scrollToBottom());
        }
    });
    window.visualViewport.addEventListener('scroll', updateMobileViewportHeight);
}
window.addEventListener('resize', updateMobileViewportHeight);

// Wrap loadChats to show hint if no chats in UI
(function() {
  const original = window.loadChats;
  window.loadChats = function(...args) {
    if (typeof original === 'function') original.apply(this, args);
    setTimeout(() => {
      const list = el('ui-chats');
      if (!list) return;
      if (list.children.length === 0) {
        const hintId = 'no-chats-hint';
        if (!el(hintId)) {
          const d = document.createElement('div');
          d.id = hintId;
          d.style.cssText = 'text-align:center; color:var(--text-muted); padding:16px;';
          d.innerText = 'No chats yet — start a chat with a friend';
          list.appendChild(d);
        }
      } else {
        const h = el('no-chats-hint');
        if (h) h.remove();
      }
    }, 600);
  };
})();
