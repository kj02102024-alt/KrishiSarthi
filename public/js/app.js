import { apiRequest } from './api.js';
import { initAssistant } from './assistant.js';
import { authFormPayload, clearRecaptcha, demoLogin, getPublicConfig, initializeFirebase, logout as authLogout, restoreSession, sendFirebaseOtp, verifyFirebaseOtp } from './authService.js';
import { normalizeConfig, normalizeRoute, userInitials } from './appUtils.js';
import { applyTranslations, createTranslator, persistLanguage, savedLanguage, SUPPORTED_LANGUAGES } from './i18n.js';
import { button, clear, closeModal, emptyState, errorState, h, handleModalKeys, icon, openModal, confirmDialog, skeleton, toast } from './dom.js';
import { createSpeechController } from './voiceInput.js';

const routes = {
  dashboard: { title: 'nav_dashboard', loader: () => import('./pages/dashboard.js').then(module => module.default) },
  localmarket: { title: 'nav_localmarket', loader: () => import('./pages/market.js').then(module => module.renderLocalMarket) },
  wholesale: { title: 'nav_marketplace', loader: () => import('./pages/market.js').then(module => module.renderWholesale) },
  demands: { title: 'nav_demands', loader: () => import('./pages/demands.js').then(module => module.default) },
  logistics: { title: 'nav_grouping', loader: () => import('./pages/logistics.js').then(module => module.default) },
  orders: { title: 'nav_orders', loader: () => import('./pages/orders.js').then(module => module.default) },
  mandi: { title: 'nav_mandi', loader: () => import('./pages/mandi.js').then(module => module.default) },
  profile: { title: 'nav_profile', loader: () => import('./pages/profile.js').then(module => module.default) },
};

const state = {
  user: null,
  config: {},
  language: savedLanguage(),
  t: null,
  route: normalizeRoute(location.hash),
  renderVersion: 0,
  cleanup: null,
};
state.t = createTranslator(state.language);

let assistant;
let activeVoice = null;

function authElements() {
  return {
    form: document.getElementById('auth-form'), otpForm: document.getElementById('otp-form'), loading: document.getElementById('auth-loading'),
    error: document.getElementById('auth-error'), demoArea: document.getElementById('demo-auth-area'), firebaseArea: document.getElementById('firebase-auth-area'),
  };
}

function showAuthError(message = '') {
  const element = document.getElementById('auth-error');
  element.textContent = message;
  element.classList.toggle('hidden', !message);
}

function setBusy(buttonElement, busy) {
  if (buttonElement) buttonElement.disabled = busy;
}

function profileFromAuthForm() {
  const form = document.getElementById('auth-form');
  return authFormPayload({
    name: form.elements.name.value,
    phone: form.elements.phone.value,
    role: form.elements.role.value,
    language: form.elements.language.value,
    location: form.elements.location.value,
  });
}

async function configureAuth() {
  const { form, loading, demoArea, firebaseArea } = authElements();
  loading.classList.add('hidden');
  form.classList.remove('hidden');
  demoArea.classList.toggle('hidden', !state.config.demoAuthAllowed);
  const firebaseConfig = state.config.firebaseConfig;
  firebaseArea.classList.toggle('hidden', !firebaseConfig);
  if (!state.config.demoAuthAllowed && !firebaseConfig) {
    showAuthError(state.t('not_configured') + ': no authentication method is currently available.');
  } else if (state.config.demoAuthAllowed) {
    showAuthError('');
  }
  if (firebaseConfig) {
    try { await initializeFirebase(firebaseConfig); }
    catch (error) {
      firebaseArea.classList.add('hidden');
      showAuthError(`Firebase: ${error.message}`);
    }
  }
}

function updateHeader() {
  const user = state.user;
  if (!user) return;
  document.getElementById('header-user-name').textContent = user.name || 'KrishiSarthi user';
  document.getElementById('header-user-role').textContent = state.t(user.role === 'Farmer' ? 'farmer' : user.role === 'Trader' ? 'trader' : 'consumer');
  const avatar = document.getElementById('header-avatar');
  clear(avatar);
  if (user.avatarUrl && /^https:\/\//.test(user.avatarUrl)) avatar.append(h('img', { src: user.avatarUrl, alt: '' }));
  else avatar.textContent = userInitials(user.name);
  document.getElementById('demo-environment-badge').classList.toggle('hidden', !(user.authMode === 'demo' || user.demo === true || state.config.demoAuthAllowed));
}

function setUser(user, { persistLocale = false } = {}) {
  state.user = user;
  const language = user?.language || user?.lang;
  if (language && SUPPORTED_LANGUAGES[language] && language !== state.language) setLanguage(language, { persistProfile: persistLocale, rerender: false });
  updateHeader();
}

async function enterApplication(user) {
  setUser(user);
  document.getElementById('auth-screen').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
  assistant.show();
  applyTranslations(document, state.t);
  await Promise.allSettled([renderRoute(), checkHealth(), loadNotificationCount()]);
}

function showLogin() {
  state.user = null;
  assistant.hide();
  document.getElementById('app-shell').classList.add('hidden');
  document.getElementById('auth-screen').classList.remove('hidden');
  configureAuth();
}

async function checkHealth() {
  const dot = document.getElementById('server-status-dot');
  try {
    const health = await apiRequest('/health');
    const database = health.mongo || health.database || health.db;
    const connected = database === 'connected' || database?.status === 'connected' || health.mongodb === 'connected';
    dot.className = `status-dot ${connected ? 'online' : ''}`;
    document.getElementById('server-status').textContent = health.status === 'ok' ? 'Server online' : 'Server degraded';
    document.getElementById('database-status').textContent = connected ? 'MongoDB connected' : 'MongoDB unavailable — writes may fail';
  } catch {
    dot.className = 'status-dot offline';
    document.getElementById('server-status').textContent = 'Server unavailable';
    document.getElementById('database-status').textContent = 'Connectivity check failed';
  }
}

function setLanguage(language, { persistProfile = true, rerender = true } = {}) {
  if (!SUPPORTED_LANGUAGES[language]) return;
  activeVoice?.controller.stop();
  state.language = persistLanguage(language);
  state.t = createTranslator(state.language);
  document.querySelectorAll('[data-language-select]').forEach(select => { select.value = state.language; });
  applyTranslations(document, state.t);
  updateHeader();
  updateNavigation();
  if (rerender && state.user) renderRoute();
  if (persistProfile && state.user) {
    apiRequest('/api/users/me', { method: 'PATCH', body: { language: state.language } })
      .then(payload => { if (payload.user || payload.data?.user) setUser(payload.user || payload.data.user); })
      .catch(error => toast(`${state.t('language')}: ${error.message}`, 'error'));
  }
}

function updateNavigation() {
  document.querySelectorAll('[data-route]').forEach(buttonElement => {
    const active = buttonElement.dataset.route === state.route;
    buttonElement.classList.toggle('active', active);
    if (active) buttonElement.setAttribute('aria-current', 'page');
    else buttonElement.removeAttribute('aria-current');
  });
  const titleKey = routes[state.route]?.title || 'nav_dashboard';
  document.getElementById('page-title').textContent = state.t(titleKey);
  document.title = `${state.t(titleKey)} · KrishiSarthi`;
}

function closeMobileNav() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('mobile-nav-backdrop').classList.add('hidden');
}

function navigate(route) {
  const next = normalizeRoute(route);
  closeMobileNav();
  closeModal();
  if (normalizeRoute(location.hash) === next && location.hash) {
    state.route = next;
    renderRoute();
  } else location.hash = `#/${next}`;
}

function voice(input, buttonElement) {
  if (activeVoice?.controller.isListening()) {
    const same = activeVoice.input === input;
    activeVoice.controller.stop();
    if (same) return;
  }
  const base = input.value.trim();
  const controller = createSpeechController({
    language: state.language,
    onState: voiceState => {
      buttonElement.classList.toggle('listening', voiceState.listening);
      buttonElement.setAttribute('aria-label', voiceState.listening ? state.t('stop_listening') : 'Voice input');
      if (voiceState.transcript) {
        input.value = `${base} ${voiceState.transcript}`.trim();
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    },
    onError: error => toast(error.message, 'error'),
  });
  activeVoice = { controller, input, buttonElement };
  controller.start();
}

async function renderRoute() {
  if (!state.user) return;
  const version = ++state.renderVersion;
  if (typeof state.cleanup === 'function') state.cleanup();
  state.cleanup = null;
  updateNavigation();
  const container = document.getElementById('page-content');
  clear(container).append(skeleton(3));
  try {
    const renderer = await routes[state.route].loader();
    if (version !== state.renderVersion) return;
    clear(container);
    const context = {
      user: state.user,
      config: state.config,
      t: state.t,
      navigate,
      voice,
      refresh: renderRoute,
      setUser,
    };
    state.cleanup = await renderer(container, context);
  } catch (error) {
    if (version !== state.renderVersion) return;
    if (error.status === 401) { showLogin(); return; }
    clear(container).append(errorState({ message: error.message || state.t('generic_error'), onRetry: renderRoute }));
  }
}

async function loadNotificationCount() {
  if (!state.user) return;
  try {
    const payload = await apiRequest('/api/notifications?limit=20');
    const notifications = payload.notifications || [];
    const count = payload.unreadCount ?? notifications.filter(item => !item.read).length;
    const badge = document.getElementById('notification-count');
    badge.textContent = String(count);
    badge.classList.toggle('hidden', count < 1);
  } catch (error) {
    if (error.status !== 404) document.getElementById('notification-count').classList.add('hidden');
  }
}

async function showNotifications() {
  try {
    const payload = await apiRequest('/api/notifications?limit=30');
    const notifications = payload.notifications || [];
    const content = notifications.length
      ? h('div', { className: 'data-list' }, notifications.map(item => h('div', { className: 'data-list-item' },
          h('div', {}, h('strong', { text: item.title || item.message || 'KrishiSarthi' }), h('p', { text: item.message || item.body || '' }), h('p', { text: item.createdAt ? new Date(item.createdAt).toLocaleString() : '' })),
          !item.read ? button({ text: 'Mark read', onClick: async event => {
            event.currentTarget.disabled = true;
            try { await apiRequest(`/api/notifications/${item._id || item.id}/read`, { method: 'PATCH' }); closeModal(); await Promise.all([loadNotificationCount(), showNotifications()]); }
            catch (error) { toast(error.message, 'error'); event.currentTarget.disabled = false; }
          } }) : null,
        )))
      : emptyState({ title: 'No notifications', message: 'Order, demand and logistics updates will appear here.', iconName: 'fa-bell-slash' });
    openModal({ title: 'Notifications', content });
  } catch (error) { toast(error.message, 'error'); }
}

async function performLogout() {
  const confirmed = await confirmDialog({ title: state.t('logout'), message: 'End this KrishiSarthi session on this browser?', confirmText: state.t('logout') });
  if (!confirmed) return;
  try { await authLogout(); }
  catch (error) { toast(error.message, 'error'); return; }
  clearRecaptcha();
  history.replaceState(null, '', '#/dashboard');
  showLogin();
}

function bindShell() {
  document.querySelectorAll('[data-route]').forEach(buttonElement => buttonElement.addEventListener('click', () => navigate(buttonElement.dataset.route)));
  document.querySelectorAll('[data-route-link]').forEach(link => link.addEventListener('click', event => { event.preventDefault(); navigate(link.dataset.routeLink); }));
  document.getElementById('open-mobile-nav').addEventListener('click', () => {
    document.getElementById('sidebar').classList.add('open');
    document.getElementById('mobile-nav-backdrop').classList.remove('hidden');
  });
  document.getElementById('close-mobile-nav').addEventListener('click', closeMobileNav);
  document.getElementById('mobile-nav-backdrop').addEventListener('click', closeMobileNav);
  document.getElementById('header-profile').addEventListener('click', () => navigate('profile'));
  document.getElementById('notifications-button').addEventListener('click', showNotifications);
  document.getElementById('sidebar-logout').addEventListener('click', performLogout);
  document.querySelectorAll('[data-language-select]').forEach(select => select.addEventListener('change', event => setLanguage(event.target.value)));
  document.addEventListener('keydown', handleModalKeys);
  window.addEventListener('hashchange', () => { state.route = normalizeRoute(location.hash); if (state.user) renderRoute(); });
}

function bindAuth() {
  const form = document.getElementById('auth-form');
  const otpForm = document.getElementById('otp-form');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = document.getElementById('demo-login-button');
    showAuthError('');
    setBusy(submit, true);
    try {
      const user = await demoLogin(profileFromAuthForm());
      if (!user) throw new Error('The server did not return an authenticated user.');
      await enterApplication(user);
    } catch (error) { showAuthError(error.message); }
    finally { setBusy(submit, false); }
  });
  document.getElementById('firebase-login-button').addEventListener('click', async event => {
    const firebaseButton = event.currentTarget;
    showAuthError('');
    setBusy(firebaseButton, true);
    try {
      const profile = profileFromAuthForm();
      const destination = await sendFirebaseOtp(profile.phone);
      document.getElementById('otp-destination').textContent = `OTP sent by Firebase to ${destination}`;
      form.classList.add('hidden');
      otpForm.classList.remove('hidden');
      document.getElementById('otp-code').focus();
    } catch (error) { showAuthError(error.message); }
    finally { setBusy(firebaseButton, false); }
  });
  otpForm.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = otpForm.querySelector('[type=submit]');
    setBusy(submit, true);
    showAuthError('');
    try {
      const user = await verifyFirebaseOtp(document.getElementById('otp-code').value, profileFromAuthForm());
      if (!user) throw new Error('The server did not return an authenticated user.');
      await enterApplication(user);
    } catch (error) { showAuthError(error.message); }
    finally { setBusy(submit, false); }
  });
  document.getElementById('otp-back').addEventListener('click', () => {
    clearRecaptcha();
    otpForm.classList.add('hidden');
    form.classList.remove('hidden');
    document.getElementById('otp-code').value = '';
  });
  document.getElementById('detect-location').addEventListener('click', event => {
    if (!navigator.geolocation) { showAuthError('Geolocation is not supported. Enter your location manually.'); return; }
    const buttonElement = event.currentTarget;
    setBusy(buttonElement, true);
    navigator.geolocation.getCurrentPosition(position => {
      const value = `${position.coords.latitude.toFixed(6)}, ${position.coords.longitude.toFixed(6)}`;
      document.getElementById('login-location').value = value;
      showAuthError('');
      setBusy(buttonElement, false);
    }, error => {
      showAuthError(`Location unavailable: ${error.message}. Enter it manually.`);
      setBusy(buttonElement, false);
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
  });
}

async function initialize() {
  bindShell();
  bindAuth();
  assistant = initAssistant({ getLanguage: () => state.language, getUser: () => state.user, getConfig: () => state.config });
  document.querySelectorAll('[data-language-select]').forEach(select => { select.value = state.language; });
  applyTranslations(document, state.t);
  const [configResult, sessionResult] = await Promise.allSettled([getPublicConfig(), restoreSession()]);
  state.config = configResult.status === 'fulfilled' ? normalizeConfig(configResult.value) : normalizeConfig();
  if (sessionResult.status === 'fulfilled' && sessionResult.value) {
    await enterApplication(sessionResult.value);
  } else {
    if (configResult.status === 'rejected' && sessionResult.status === 'rejected' && sessionResult.reason?.status !== 401) {
      showAuthError(sessionResult.reason?.message || configResult.reason?.message || state.t('network_error'));
    }
    await configureAuth();
  }
}

initialize().catch(error => {
  document.getElementById('auth-loading')?.classList.add('hidden');
  showAuthError(error.message || state.t('generic_error'));
});
