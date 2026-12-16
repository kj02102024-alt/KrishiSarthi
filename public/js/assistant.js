import { apiRequest } from './api.js';
import { button, clear, h, icon } from './dom.js';
import { createTranslator } from './i18n.js';
import { createSpeechController } from './voiceInput.js';

export function initAssistant({ getLanguage, getUser, getConfig }) {
  const root = document.getElementById('assistant-root');
  const toggle = document.getElementById('assistant-toggle');
  const panel = document.getElementById('assistant-panel');
  const close = document.getElementById('assistant-close');
  const messages = document.getElementById('assistant-messages');
  const suggestions = document.getElementById('assistant-suggestions');
  const form = document.getElementById('assistant-form');
  const input = document.getElementById('assistant-input');
  const send = document.getElementById('assistant-send');
  const mic = document.getElementById('assistant-mic');
  const voiceStatus = document.getElementById('assistant-voice-status');
  const sourceLabel = document.getElementById('assistant-source-label');
  let history = [];
  let pending = false;
  let voiceController = null;

  const t = () => createTranslator(getLanguage());
  const storageKey = () => `ks_assistant_${getUser()?.id || getUser()?._id || 'guest'}`;

  function addMessage(text, sender = 'bot', source = '', isError = false, persist = true) {
    const bubble = h('div', { className: `assistant-message ${sender} ${isError ? 'error' : ''}` },
      h('span', { text }),
      source ? h('small', { text: source }) : null,
      sender === 'bot' && !isError && window.KrishiVoice
        ? button({ iconName: 'fa-volume-high', className: 'btn btn-icon btn-ghost -mb-2 -ml-2 h-7 w-7 min-h-7', ariaLabel: 'Read response aloud', onClick: () => window.KrishiVoice.speak(text, getLanguage()) })
        : null,
    );
    messages.append(bubble);
    messages.scrollTop = messages.scrollHeight;
    if (persist && !isError) {
      history.push({ sender, text, source });
      history = history.slice(-20);
      try { sessionStorage.setItem(storageKey(), JSON.stringify(history)); } catch { /* history is optional */ }
    }
    return bubble;
  }

  function renderSuggestions() {
    clear(suggestions);
    const translate = t();
    const questions = [
      translate('assistant_q_listings', {}, 'Show available produce listings'),
      translate('assistant_q_routes', {}, 'Which freight routes have capacity?'),
      translate('assistant_q_demand', {}, 'How do I respond to buyer demand?'),
    ];
    for (const question of questions) {
      suggestions.append(button({ text: question, onClick: () => { input.value = question; form.requestSubmit(); } }));
    }
    sourceLabel.textContent = getConfig()?.integrations?.gemini
      ? translate('assistant_ai_source')
      : translate('assistant_data_source');
  }

  function openPanel() {
    panel.classList.remove('hidden');
    toggle.setAttribute('aria-expanded', 'true');
    input.focus();
  }

  function closePanel() {
    panel.classList.add('hidden');
    toggle.setAttribute('aria-expanded', 'false');
    voiceController?.stop();
    toggle.focus();
  }

  async function ask(question) {
    if (pending || !question.trim()) return;
    const text = question.trim().slice(0, 1500);
    addMessage(text, 'user');
    input.value = '';
    pending = true;
    send.disabled = true;
    const loading = h('div', { className: 'assistant-message bot', attrs: { role: 'status' } }, h('span', { className: 'spinner mr-2' }), t()('loading'));
    messages.append(loading);
    messages.scrollTop = messages.scrollHeight;
    try {
      const body = { message: text, language: getLanguage(), history: history.slice(-8).map(({ sender, text: value }) => ({ role: sender === 'user' ? 'user' : 'assistant', content: value })) };
      let payload;
      try {
        payload = await apiRequest('/api/ai/chat', { method: 'POST', body });
      } catch (error) {
        if (error.status !== 404) throw error;
        payload = await apiRequest('/api/chat', { method: 'POST', body });
      }
      if (!payload?.reply) throw new Error(t()('generic_error'));
      const source = payload.source === 'gemini' ? t()('assistant_ai_source') : t()('assistant_data_source');
      addMessage(payload.reply, 'bot', source);
    } catch (error) {
      addMessage(error.message || t()('generic_error'), 'bot', t()('unavailable'), true);
    } finally {
      loading.remove();
      pending = false;
      send.disabled = false;
      input.focus();
    }
  }

  toggle.addEventListener('click', () => panel.classList.contains('hidden') ? openPanel() : closePanel());
  close.addEventListener('click', closePanel);
  form.addEventListener('submit', event => { event.preventDefault(); ask(input.value); });
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); form.requestSubmit(); }
  });
  mic.addEventListener('click', () => {
    if (voiceController?.isListening()) { voiceController.stop(); return; }
    voiceController = createSpeechController({
      language: getLanguage(),
      onState: state => {
        mic.classList.toggle('listening', state.listening);
        mic.classList.toggle('btn-voice', state.listening);
        mic.setAttribute('aria-label', state.listening ? t()('stop_listening') : 'Start voice input');
        voiceStatus.textContent = state.listening ? t()('listening') : '';
        if (state.transcript) input.value = state.transcript;
      },
      onError: error => { voiceStatus.textContent = error.message; },
    });
    voiceController.start();
  });
  window.addEventListener('ks:languageChanged', renderSuggestions);

  return {
    show() {
      root.classList.remove('hidden');
      clear(messages);
      history = [];
      try { history = JSON.parse(sessionStorage.getItem(storageKey()) || '[]').slice(-20); } catch { history = []; }
      if (history.length) history.forEach(item => addMessage(item.text, item.sender, item.source, false, false));
      else addMessage(t()('assistant_help'), 'bot', t()('assistant_data_source'), false, false);
      renderSuggestions();
    },
    hide() { root.classList.add('hidden'); closePanel(); },
  };
}
