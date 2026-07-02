/**
 * chat.js — AI Assistant Chat Interface
 * Handles: new chat, load chat, send message (SSE streaming),
 *          delete, rename, search, sidebar toggle, auto-resize, voice input
 */

'use strict';

/* ================================================================
   STATE
   ================================================================ */
let currentChatId = null;
let isStreaming = false;
let renamingChatId = null;
let micRecognition = null;
let micActive = false;

/* ================================================================
   DOM HELPERS
   ================================================================ */
const $ = id => document.getElementById(id);

/* ================================================================
   INITIALIZATION
   ================================================================ */
document.addEventListener('DOMContentLoaded', () => {
    renderChatHistory(window.APP_DATA.chats);
    setupInputListeners();

    // Auto-load the most recent chat if one exists
    if (window.APP_DATA.chats && window.APP_DATA.chats.length > 0) {
        loadChat(window.APP_DATA.chats[0]._id);
    } else {
        // No chats — enable input so user can start typing
        enableInput();
        showWelcomeScreen();
    }

    // Wire up the New Chat button via addEventListener (belt + suspenders)
    const newChatBtn = $('newChatBtn');
    if (newChatBtn) {
        newChatBtn.addEventListener('click', createNewChat);
    }

    // Wire up Send button via addEventListener
    const sendBtn = $('sendBtn');
    if (sendBtn) {
        sendBtn.addEventListener('click', sendMessage);
    }
});

/* ================================================================
   SIDEBAR TOGGLE (MOBILE)
   ================================================================ */
function openSidebar() {
    document.getElementById('sidebar').classList.add('open');
    document.getElementById('sidebarOverlay').classList.add('open');
}

function closeSidebar() {
    document.getElementById('sidebar').classList.remove('open');
    document.getElementById('sidebarOverlay').classList.remove('open');
}

/* ================================================================
   RENDER CHAT HISTORY SIDEBAR
   ================================================================ */
function renderChatHistory(chats) {
    const container = $('chatHistory');
    if (!container) return;

    if (!chats || chats.length === 0) {
        container.innerHTML = `
            <div class="empty-history" id="emptyHistory">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="color:#4b5563;margin-bottom:10px;">
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
                </svg>
                <p>No conversations yet.</p>
                <p>Start a new chat!</p>
            </div>`;
        return;
    }

    container.innerHTML = chats.map(chat => buildChatItem(chat)).join('');
}

function buildChatItem(chat) {
    return `
    <div class="chat-item" id="chat-${chat._id}" data-id="${chat._id}">
        <div class="chat-item-icon">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
            </svg>
        </div>
        <span class="chat-item-title" id="title-${chat._id}">${escapeHtml(chat.title || 'New Chat')}</span>
        <div class="chat-item-actions">
            <button class="action-btn rename-btn" title="Rename" aria-label="Rename chat">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                </svg>
            </button>
            <button class="action-btn delete-btn" title="Delete" aria-label="Delete chat">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                    <path d="M10 11v6"/><path d="M14 11v6"/>
                </svg>
            </button>
        </div>
    </div>`;
}

/* ================================================================
   EVENT DELEGATION — chat history clicks
   This avoids onclick attr issues and works even after re-render
   ================================================================ */
document.addEventListener('DOMContentLoaded', () => {
    const chatHistory = $('chatHistory');
    if (!chatHistory) return;

    // Use event delegation on the parent container
    document.addEventListener('click', (e) => {
        // Rename button
        const renameBtn = e.target.closest('.rename-btn');
        if (renameBtn) {
            e.stopPropagation();
            const chatItem = renameBtn.closest('.chat-item');
            if (chatItem) startRename(e, chatItem.dataset.id);
            return;
        }

        // Delete button
        const deleteBtn = e.target.closest('.delete-btn');
        if (deleteBtn) {
            e.stopPropagation();
            const chatItem = deleteBtn.closest('.chat-item');
            if (chatItem) deleteChat(e, chatItem.dataset.id);
            return;
        }

        // Chat item row (but not action buttons)
        const chatItem = e.target.closest('.chat-item');
        if (chatItem && !e.target.closest('.chat-item-actions')) {
            loadChat(chatItem.dataset.id);
        }
    });
});

/* ================================================================
   CREATE NEW CHAT
   ================================================================ */
async function createNewChat() {
    if (isStreaming) return;

    try {
        const res = await fetch('/chat/new', { method: 'POST' });
        const data = await res.json();
        if (data.error) { showToast(data.error); return; }

        const newChat = { _id: data.chat_id, title: data.title || 'New Chat' };
        window.APP_DATA.chats.unshift(newChat);
        renderChatHistory(window.APP_DATA.chats);

        currentChatId = data.chat_id;
        setActiveChat(data.chat_id);
        showWelcomeScreen();
        enableInput();
        updateTitleBar('New Chat');
        closeSidebar();

        // Focus the input
        const inp = $('messageInput');
        if (inp) inp.focus();
    } catch (err) {
        showToast('Could not create chat.');
    }
}

/* ================================================================
   LOAD CHAT
   ================================================================ */
async function loadChat(chatId) {
    if (isStreaming) return;

    currentChatId = chatId;
    setActiveChat(chatId);
    closeSidebar();

    try {
        const res = await fetch(`/chat/${chatId}`);
        const data = await res.json();
        if (data.error) { showToast(data.error); return; }

        updateTitleBar(data.title || 'AI Assistant');
        const messages = data.messages || [];

        if (messages.length === 0) {
            showWelcomeScreen();
        } else {
            showMessagesList();
            const list = $('messagesList');
            list.innerHTML = '';
            messages.forEach(m => appendMessage(m.role, m.content));
            scrollToBottom();
        }

        enableInput();
    } catch (err) {
        showToast('Could not load chat.');
    }
}

/* ================================================================
   SEND MESSAGE
   ================================================================ */
async function sendMessage() {
    const input = $('messageInput');
    const text = input ? input.value.trim() : '';
    if (!text) return;

    // If no active chat, create one first
    if (!currentChatId) {
        try {
            const res = await fetch('/chat/new', { method: 'POST' });
            const data = await res.json();
            if (data.error) { showToast(data.error); return; }
            const newChat = { _id: data.chat_id, title: data.title || 'New Chat' };
            window.APP_DATA.chats.unshift(newChat);
            renderChatHistory(window.APP_DATA.chats);
            currentChatId = data.chat_id;
            setActiveChat(data.chat_id);
        } catch {
            showToast('Could not start chat.');
            return;
        }
    }

    if (isStreaming) return;

    // Display user message instantly
    showMessagesList();
    appendMessage('user', text);
    input.value = '';
    resetTextarea(input);
    updateSendBtn(false);
    scrollToBottom();

    isStreaming = true;

    // Show typing indicator
    const typingId = addTypingIndicator();

    try {
        const res = await fetch(`/chat/${currentChatId}/send`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: text }),
        });

        if (!res.ok) {
            removeTypingIndicator(typingId);
            const errData = await res.json();
            showToast(errData.error || 'Server error.');
            isStreaming = false;
            updateSendBtn(true);
            return;
        }

        // ---- SSE streaming ----
        removeTypingIndicator(typingId);
        const aiRow = appendMessage('assistant', '');
        const aiBubble = aiRow.querySelector('.message-bubble');
        const cursor = document.createElement('span');
        cursor.className = 'typing-cursor';
        aiBubble.appendChild(cursor);

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let fullText = '';

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop();

            for (const line of lines) {
                if (!line.startsWith('data: ')) continue;
                try {
                    const payload = JSON.parse(line.slice(6));

                    if (payload.token) {
                        fullText += payload.token;
                        if (cursor.parentNode) cursor.parentNode.removeChild(cursor);
                        aiBubble.innerHTML = renderMarkdown(fullText);
                        aiBubble.appendChild(cursor);
                        scrollToBottom();
                    }

                    if (payload.done) {
                        if (cursor.parentNode) cursor.parentNode.removeChild(cursor);
                        aiBubble.innerHTML = renderMarkdown(fullText);
                        scrollToBottom();

                        // Auto-update sidebar title on first message
                        if (window.APP_DATA.chats) {
                            const chat = window.APP_DATA.chats.find(c => c._id === currentChatId);
                            if (chat && (chat.title === 'New Chat' || chat.title === '')) {
                                const autoTitle = text.substring(0, 40) + (text.length > 40 ? '…' : '');
                                chat.title = autoTitle;
                                const titleEl = $(`title-${currentChatId}`);
                                if (titleEl) titleEl.textContent = autoTitle;
                                updateTitleBar(autoTitle);
                            }
                        }
                    }

                    if (payload.error) {
                        if (cursor.parentNode) cursor.parentNode.removeChild(cursor);
                        aiBubble.innerHTML = `<span style="color:#f87171">${escapeHtml(payload.error)}</span>`;
                    }
                } catch (_) { }
            }
        }

    } catch (err) {
        removeTypingIndicator(typingId);
        showToast('Connection error.');
    }

    isStreaming = false;
    updateSendBtn(input.value.trim().length > 0);
}

/* ================================================================
   DELETE CHAT
   ================================================================ */
async function deleteChat(e, chatId) {
    if (e) e.stopPropagation();
    if (!confirm('Delete this conversation?')) return;

    try {
        await fetch(`/chat/${chatId}/delete`, { method: 'DELETE' });

        window.APP_DATA.chats = window.APP_DATA.chats.filter(c => c._id !== chatId);
        renderChatHistory(window.APP_DATA.chats);

        if (currentChatId === chatId) {
            currentChatId = null;
            showWelcomeScreen();
            updateTitleBar('AI Assistant');

            if (window.APP_DATA.chats.length > 0) {
                loadChat(window.APP_DATA.chats[0]._id);
            } else {
                enableInput();
            }
        }
    } catch (err) {
        showToast('Could not delete chat.');
    }
}

/* ================================================================
   DELETE ALL CHATS
   ================================================================ */
async function deleteAllChats() {
    if (!confirm('Delete ALL conversations? This cannot be undone.')) return;

    try {
        await fetch('/chat/all/delete', { method: 'DELETE' });
        window.APP_DATA.chats = [];
        renderChatHistory([]);
        currentChatId = null;
        showWelcomeScreen();
        enableInput();
        updateTitleBar('AI Assistant');
    } catch (err) {
        showToast('Could not clear chats.');
    }
}

/* ================================================================
   RENAME CHAT
   ================================================================ */
function startRename(e, chatId) {
    if (e) e.stopPropagation();
    renamingChatId = chatId;
    const current = $(`title-${chatId}`)?.textContent || '';
    const input = $('renameInput');
    if (input) { input.value = current; }
    $('renameModal').style.display = 'flex';
    setTimeout(() => input && input.focus(), 50);
}

function closeRenameModal(e) {
    if (e && e.target !== $('renameModal')) return;
    $('renameModal').style.display = 'none';
    renamingChatId = null;
}

function closeRenameModalDirect() {
    $('renameModal').style.display = 'none';
    renamingChatId = null;
}

async function confirmRename() {
    const input = $('renameInput');
    const title = input?.value.trim();
    if (!title || !renamingChatId) return;

    try {
        const res = await fetch(`/chat/${renamingChatId}/rename`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title }),
        });
        const data = await res.json();

        if (data.success) {
            const titleEl = $(`title-${renamingChatId}`);
            if (titleEl) titleEl.textContent = title;

            const chat = window.APP_DATA.chats.find(c => c._id === renamingChatId);
            if (chat) chat.title = title;

            if (currentChatId === renamingChatId) updateTitleBar(title);
        }
    } catch (_) {
        showToast('Could not rename chat.');
    }

    closeRenameModalDirect();
}

// Handle Enter/Escape in rename modal
document.addEventListener('keydown', e => {
    if ($('renameModal') && $('renameModal').style.display === 'flex') {
        if (e.key === 'Enter') confirmRename();
        if (e.key === 'Escape') closeRenameModalDirect();
    }
});

/* ================================================================
   SEARCH CHATS
   ================================================================ */
async function searchChats(query) {
    try {
        const url = query.trim()
            ? `/chat/search?q=${encodeURIComponent(query)}`
            : '/chat/search';
        const res = await fetch(url);
        const chats = await res.json();
        renderChatHistory(chats);
    } catch (_) { }
}

/* ================================================================
   MESSAGE RENDERING HELPERS
   ================================================================ */
function appendMessage(role, content) {
    const list = $('messagesList');

    const row = document.createElement('div');
    row.className = `message-row ${role}`;

    if (role === 'assistant') {
        row.innerHTML = `
            <div class="ai-avatar">
                <svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="3" y="11" width="18" height="10" rx="3"/>
                    <circle cx="9" cy="16" r="1.5" fill="#fff" stroke="none"/>
                    <circle cx="15" cy="16" r="1.5" fill="#fff" stroke="none"/>
                    <path d="M8 11V8a4 4 0 0 1 8 0v3"/>
                </svg>
            </div>
            <div class="message-bubble">${content ? renderMarkdown(content) : ''}</div>`;
    } else {
        row.innerHTML = `<div class="message-bubble">${escapeHtml(content)}</div>`;
    }

    list.appendChild(row);
    return row;
}

function addTypingIndicator() {
    const list = $('messagesList');
    const id = 'typing-' + Date.now();
    const row = document.createElement('div');
    row.className = 'message-row assistant';
    row.id = id;
    row.innerHTML = `
        <div class="ai-avatar">
            <svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="11" width="18" height="10" rx="3"/>
                <circle cx="9" cy="16" r="1.5" fill="#fff" stroke="none"/>
                <circle cx="15" cy="16" r="1.5" fill="#fff" stroke="none"/>
                <path d="M8 11V8a4 4 0 0 1 8 0v3"/>
            </svg>
        </div>
        <div class="message-bubble">
            <div class="typing-indicator">
                <div class="typing-dot"></div>
                <div class="typing-dot"></div>
                <div class="typing-dot"></div>
            </div>
        </div>`;
    list.appendChild(row);
    scrollToBottom();
    return id;
}

function removeTypingIndicator(id) {
    const el = $(id);
    if (el) el.remove();
}

/* ================================================================
   BASIC MARKDOWN RENDERER
   ================================================================ */
function renderMarkdown(text) {
    if (!text) return '';
    let html = escapeHtml(text);

    // Code blocks (``` ```)
    html = html.replace(/```(\w*)\n?([\s\S]*?)```/g, (_, lang, code) =>
        `<pre><code>${code.trim()}</code></pre>`);

    // Inline code
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');

    // Bold
    html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

    // Italic
    html = html.replace(/\*(.+?)\*/g, '<em>$1</em>');

    // Headers
    html = html.replace(/^### (.+)$/gm, '<h3>$1</h3>');
    html = html.replace(/^## (.+)$/gm, '<h2>$1</h2>');
    html = html.replace(/^# (.+)$/gm, '<h1>$1</h1>');

    // Unordered list
    html = html.replace(/^\s*[-*] (.+)$/gm, '<li>$1</li>');
    html = html.replace(/(<li>.*<\/li>)/s, '<ul>$1</ul>');

    // Ordered list
    html = html.replace(/^\d+\. (.+)$/gm, '<li>$1</li>');

    // Blockquote
    html = html.replace(/^&gt; (.+)$/gm, '<blockquote>$1</blockquote>');

    // Paragraphs
    html = html.replace(/\n\n/g, '</p><p>');
    html = html.replace(/\n/g, '<br>');
    html = `<p>${html}</p>`;

    // Clean up paragraph wrapping around block elements
    html = html.replace(/<p>(<(?:pre|ul|ol|h[123]|blockquote))/g, '$1');
    html = html.replace(/(<\/(?:pre|ul|ol|h[123]|blockquote)>)<\/p>/g, '$1');

    return html;
}

/* ================================================================
   UI STATE HELPERS
   ================================================================ */
function showWelcomeScreen() {
    const ws = $('welcomeScreen');
    const ml = $('messagesList');
    if (ws) ws.style.display = 'flex';
    if (ml) { ml.style.display = 'none'; ml.innerHTML = ''; }
}

function showMessagesList() {
    const ws = $('welcomeScreen');
    const ml = $('messagesList');
    if (ws) ws.style.display = 'none';
    if (ml) ml.style.display = 'block';
}

function setActiveChat(chatId) {
    document.querySelectorAll('.chat-item').forEach(el => el.classList.remove('active'));
    const el = $(`chat-${chatId}`);
    if (el) el.classList.add('active');
}

function updateTitleBar(title) {
    const tb = $('chatTitleBar');
    if (tb) tb.textContent = title || 'AI Assistant';
}

function enableInput() {
    const inp = $('messageInput');
    const btn = $('sendBtn');
    if (inp) inp.disabled = false;
    if (btn) btn.disabled = false;
}

function disableInput() {
    const inp = $('messageInput');
    const btn = $('sendBtn');
    if (inp) { inp.disabled = true; inp.value = ''; }
    if (btn) { btn.disabled = true; btn.classList.remove('ready'); }
}

function updateSendBtn(ready) {
    const btn = $('sendBtn');
    if (!btn) return;
    btn.classList.toggle('ready', ready);
    // Never fully disable if no chat id — allow auto-create
    btn.disabled = false;
}

function scrollToBottom() {
    const mc = $('messagesContainer');
    if (mc) mc.scrollTop = mc.scrollHeight;
}

/* ================================================================
   INPUT LISTENERS / AUTO-RESIZE
   ================================================================ */
function setupInputListeners() {
    const input = $('messageInput');
    if (!input) return;

    input.addEventListener('input', () => {
        autoResizeTextarea(input);
        const hasText = input.value.trim().length > 0;
        updateSendBtn(hasText && !isStreaming);
    });

    input.addEventListener('keydown', handleInputKey);
}

function handleInputKey(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const input = $('messageInput');
        if (!isStreaming && input && input.value.trim()) {
            sendMessage();
        }
    }
}

function autoResizeTextarea(el) {
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 200) + 'px';
}

function resetTextarea(el) {
    el.style.height = 'auto';
}

/* ================================================================
   TOAST NOTIFICATION
   ================================================================ */
function showToast(msg) {
    let toast = document.getElementById('appToast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'appToast';
        toast.style.cssText = `
            position:fixed;bottom:100px;left:50%;transform:translateX(-50%) translateY(20px);
            background:#1e1e1e;border:1px solid rgba(255,255,255,0.12);color:#e5e5e5;
            padding:10px 20px;border-radius:10px;font-size:0.85rem;font-family:inherit;
            z-index:9999;opacity:0;transition:all 0.3s ease;
            box-shadow:0 8px 24px rgba(0,0,0,0.5);white-space:nowrap;`;
        document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.style.opacity = '1';
    toast.style.transform = 'translateX(-50%) translateY(0)';
    clearTimeout(toast._timeout);
    toast._timeout = setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateX(-50%) translateY(20px)';
    }, 3000);
}

/* ================================================================
   UTILITY
   ================================================================ */
function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

/* ================================================================
   VOICE INPUT — Web Speech API
   ================================================================ */
function toggleMic() {
    // Check browser support
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
        showToast('Voice input is not supported in this browser. Try Chrome or Edge.');
        return;
    }

    if (micActive) {
        // Stop recording
        if (micRecognition) micRecognition.stop();
        return;
    }

    micRecognition = new SR();
    micRecognition.lang = 'en-US';
    micRecognition.interimResults = true;
    micRecognition.maxAlternatives = 1;

    const btn = $('micBtn');
    const input = $('messageInput');

    // Visual: activate glow state
    micActive = true;
    if (btn) btn.classList.add('mic-active');

    let finalTranscript = input ? input.value : '';
    const baseText = finalTranscript;

    micRecognition.onresult = (event) => {
        let interim = '';
        let final = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
            if (event.results[i].isFinal) {
                final += event.results[i][0].transcript;
            } else {
                interim += event.results[i][0].transcript;
            }
        }
        // Show interim results in the input as preview
        if (input) {
            const combined = (baseText + ' ' + final + interim).trim();
            input.value = combined;
            autoResizeTextarea(input);
            updateSendBtn(combined.length > 0 && !isStreaming);
        }
        if (final && input) {
            // Update base so next segment appends correctly
            finalTranscript = (baseText + ' ' + final).trim();
        }
    };

    micRecognition.onerror = (event) => {
        setMicInactive();
        if (event.error === 'not-allowed' || event.error === 'permission-denied') {
            showToast('Microphone permission denied. Please allow mic access and try again.');
        } else if (event.error === 'no-speech') {
            showToast('No speech detected. Please try again.');
        } else if (event.error === 'audio-capture') {
            showToast('No microphone found. Please connect a mic and try again.');
        } else {
            showToast('Voice input error: ' + event.error);
        }
    };

    micRecognition.onend = () => {
        setMicInactive();
        // Final cleanup: ensure input has the full recognised text
        if (input) {
            const val = input.value.trim();
            input.value = val;
            autoResizeTextarea(input);
            updateSendBtn(val.length > 0 && !isStreaming);
            if (val) input.focus();
        }
    };

    try {
        micRecognition.start();
    } catch (err) {
        setMicInactive();
        showToast('Could not start voice input.');
    }
}

function setMicInactive() {
    micActive = false;
    micRecognition = null;
    const btn = $('micBtn');
    if (btn) btn.classList.remove('mic-active');
}
