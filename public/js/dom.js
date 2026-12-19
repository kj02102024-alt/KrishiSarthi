let idCounter = 0;
let activeModal = null;

export function recordId(record) {
  return String(record?.id || record?._id || record?.orderId || record?.bookingId || '');
}

export function isOwnedBy(record, user) {
  if (!record || !user) return false;
  if (record.isOwner === true) return true;
  const userIds = [user.id, user._id, user.uid].filter(Boolean).map(String);
  const ownerIds = [record.ownerId, record.sellerId, record.buyerId, record.farmerId, record.userId, record.createdBy, record.seller?.id, record.seller?._id, record.farmer?.id, record.owner?.id].filter(Boolean).map(String);
  return userIds.length > 0 && ownerIds.some(id => userIds.includes(id));
}

export function statusKey(status) {
  const value = String(status || '').toLowerCase().trim();
  const map = {
    'order requested': 'status_order_requested', 'order placed': 'status_order_requested', accepted: 'status_accepted', processing: 'status_processing',
    'ready for dispatch': 'status_ready_dispatch', dispatched: 'status_ready_dispatch', 'in transit': 'status_in_transit', delivered: 'status_delivered', cancelled: 'status_cancelled', canceled: 'status_cancelled',
    scheduled: 'status_scheduled', 'loading cargo': 'status_loading', open: 'status_open', closed: 'status_closed', formed: 'status_open', active: 'status_open',
  };
  return map[value] || 'status';
}

export function safeImageUrl(value) {
  const url = String(value || '').trim();
  if (/^\/assets\/[a-zA-Z0-9._/-]+$/.test(url) && !url.includes('..')) return url;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed.href : '';
  } catch { return ''; }
}

export function h(tag, options = {}, ...children) {
  const element = document.createElement(tag);
  const { className, text, attrs = {}, dataset = {}, on = {}, ...properties } = options || {};
  if (className) element.className = className;
  if (text !== undefined && text !== null) element.textContent = String(text);
  for (const [key, value] of Object.entries(attrs)) {
    if (value !== undefined && value !== null && value !== false) element.setAttribute(key, value === true ? '' : String(value));
  }
  for (const [key, value] of Object.entries(dataset)) {
    if (value !== undefined && value !== null) element.dataset[key] = String(value);
  }
  for (const [event, handler] of Object.entries(on)) {
    if (typeof handler === 'function') element.addEventListener(event, handler);
  }
  for (const [key, value] of Object.entries(properties)) {
    if (value === undefined || value === null) continue;
    if (key === 'checked' || key === 'disabled' || key === 'required' || key === 'selected' || key === 'multiple' || key === 'hidden') element[key] = Boolean(value);
    else if (key in element) element[key] = value;
    else element.setAttribute(key, String(value));
  }
  append(element, ...children);
  return element;
}

export function append(parent, ...children) {
  for (const child of children.flat(Infinity)) {
    if (child === undefined || child === null || child === false) continue;
    parent.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return parent;
}

export function clear(element) {
  if (element) element.replaceChildren();
  return element;
}

export function icon(name, className = '') {
  return h('i', { className: `fa-solid ${name} ${className}`.trim(), attrs: { 'aria-hidden': 'true' } });
}

export function button({ text = '', iconName = '', className = 'btn btn-secondary', type = 'button', onClick, disabled = false, ariaLabel = '', dataset = {} } = {}) {
  return h('button', { type, className, disabled, dataset, attrs: { 'aria-label': ariaLabel || undefined }, on: { click: onClick } }, iconName ? icon(iconName) : null, text ? h('span', { text }) : null);
}

export function badge(text, tone = 'slate') {
  return h('span', { className: `badge badge-${tone}`, text: String(text ?? '') });
}

export function card({ title = '', subtitle = '', className = '', actions = [], children = [] } = {}) {
  return h('article', { className: `panel ${className}`.trim() },
    title || actions.length ? h('div', { className: 'panel-heading' },
      h('div', {}, title ? h('h3', { className: 'panel-title', text: title }) : null, subtitle ? h('p', { className: 'panel-subtitle', text: subtitle }) : null),
      actions.length ? h('div', { className: 'flex flex-wrap gap-2' }, actions) : null,
    ) : null,
    children,
  );
}

export function field({ label, name, type = 'text', value = '', placeholder = '', required = false, min, max, step, options = null, help = '', className = '', onVoice = null, attrs = {} } = {}) {
  const id = `field-${name}-${++idCounter}`;
  let input;
  if (options) {
    input = h('select', { id, name, className: 'form-control', required, ...attrs },
      options.map(option => {
        const data = typeof option === 'object' ? option : { value: option, label: option };
        return h('option', { value: data.value, text: data.label, selected: String(data.value) === String(value) });
      }),
    );
  } else if (type === 'textarea') {
    input = h('textarea', { id, name, className: 'form-control min-h-24', value, placeholder, required, ...attrs });
  } else {
    input = h('input', { id, name, type, value, placeholder, required, min, max, step, ...attrs });
    input.className = 'form-control';
  }
  const control = onVoice
    ? h('div', { className: 'relative flex gap-2' }, input, button({ iconName: 'fa-microphone', className: 'btn btn-icon btn-voice', ariaLabel: `Voice input for ${label}`, onClick: event => onVoice(input, event.currentTarget) }))
    : input;
  return h('div', { className: `form-field ${className}`.trim() },
    h('label', { className: 'form-label', attrs: { for: id }, text: label + (required ? ' *' : '') }),
    control,
    help ? h('p', { className: 'form-help', text: help }) : null,
  );
}

export function formGrid(fields, { onSubmit, submitText = 'Save', submitIcon = 'fa-floppy-disk', className = '' } = {}) {
  const submit = button({ text: submitText, iconName: submitIcon, className: 'btn btn-primary', type: 'submit' });
  const form = h('form', { className: `form-grid ${className}`.trim(), on: { submit: event => { event.preventDefault(); onSubmit?.(event, submit); } } }, fields, h('div', { className: 'form-actions' }, submit));
  return form;
}

export function emptyState({ title = 'No records found', message = '', iconName = 'fa-box-open', action = null } = {}) {
  return h('div', { className: 'empty-state' }, icon(iconName, 'text-3xl text-forest-300'), h('h3', { text: title }), message ? h('p', { text: message }) : null, action);
}

export function errorState({ message = 'Something went wrong.', onRetry = null } = {}) {
  return h('div', { className: 'error-state', attrs: { role: 'alert' } }, icon('fa-circle-exclamation'), h('div', {}, h('strong', { text: 'Unable to load this section' }), h('p', { text: message })), onRetry ? button({ text: 'Retry', iconName: 'fa-rotate', onClick: onRetry }) : null);
}

export function skeleton(count = 3) {
  return h('div', { className: 'card-grid', attrs: { 'aria-label': 'Loading', 'aria-busy': 'true' } },
    Array.from({ length: count }, () => h('div', { className: 'skeleton-card' }, h('div', { className: 'skeleton skeleton-title' }), h('div', { className: 'skeleton skeleton-price' }), h('div', { className: 'skeleton skeleton-line' }), h('div', { className: 'skeleton skeleton-line short' }))),
  );
}

export function progressBar(value, max, label = '') {
  const percent = max > 0 ? Math.max(0, Math.min(100, (Number(value) / Number(max)) * 100)) : 0;
  return h('div', {},
    label ? h('div', { className: 'progress-label' }, h('span', { text: label }), h('span', { text: `${Math.round(percent)}%` })) : null,
    h('div', { className: 'progress-track', attrs: { role: 'progressbar', 'aria-valuenow': Math.round(percent), 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': label || 'Capacity' } }, h('div', { className: 'progress-value', style: `width:${percent}%` })),
  );
}

export function pagination({ page = 1, pages = 1, onPage }) {
  if (pages <= 1) return h('div');
  return h('nav', { className: 'pagination', attrs: { 'aria-label': 'Pagination' } },
    button({ text: 'Previous', iconName: 'fa-chevron-left', disabled: page <= 1, onClick: () => onPage(page - 1) }),
    h('span', { className: 'text-sm text-slate-600', text: `Page ${page} of ${pages}` }),
    button({ text: 'Next', iconName: 'fa-chevron-right', disabled: page >= pages, onClick: () => onPage(page + 1) }),
  );
}

export function openModal({ title, content, actions = [], wide = false, onClose = null } = {}) {
  closeModal();
  const titleId = `modal-title-${++idCounter}`;
  const body = h('div', { className: 'modal-body' }, content);
  const dialog = h('section', { className: `modal-dialog ${wide ? 'modal-wide' : ''}`, attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, tabindex: '-1' } },
    h('header', { className: 'modal-header' }, h('h2', { id: titleId, className: 'modal-title', text: title }), button({ iconName: 'fa-xmark', className: 'btn btn-icon btn-ghost', ariaLabel: 'Close dialog', onClick: () => closeModal() })),
    body,
    actions.length ? h('footer', { className: 'modal-footer' }, actions) : null,
  );
  const overlay = h('div', { className: 'modal-overlay', on: { mousedown: event => { if (event.target === overlay) closeModal(); } } }, dialog);
  const previouslyFocused = document.activeElement;
  activeModal = { overlay, dialog, previouslyFocused, onClose };
  document.getElementById('modal-root').append(overlay);
  document.body.classList.add('modal-open');
  requestAnimationFrame(() => (dialog.querySelector('input,select,textarea,button') || dialog).focus());
  return { close: closeModal, dialog, body };
}

export function closeModal() {
  if (!activeModal) return;
  const current = activeModal;
  activeModal = null;
  current.overlay.remove();
  document.body.classList.remove('modal-open');
  if (current.previouslyFocused?.isConnected) current.previouslyFocused.focus();
  current.onClose?.();
}

export function confirmDialog({ title = 'Confirm action', message, confirmText = 'Confirm', destructive = false } = {}) {
  return new Promise(resolve => {
    let settled = false;
    const settle = value => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const done = value => {
      settle(value);
      closeModal();
    };
    openModal({
      title,
      content: h('p', { className: 'text-sm leading-6 text-slate-600', text: message }),
      actions: [button({ text: 'Cancel', onClick: () => done(false) }), button({ text: confirmText, className: destructive ? 'btn btn-danger' : 'btn btn-primary', onClick: () => done(true) })],
      onClose: () => settle(false),
    });
  });
}

export function toast(message, type = 'success', duration = 4200) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const iconName = type === 'error' ? 'fa-circle-exclamation' : type === 'info' ? 'fa-circle-info' : 'fa-circle-check';
  const item = h('div', { className: `toast toast-${type}`, attrs: { role: type === 'error' ? 'alert' : 'status' } }, icon(iconName), h('p', { text: message }), button({ iconName: 'fa-xmark', className: 'btn btn-icon btn-ghost', ariaLabel: 'Dismiss notification', onClick: () => item.remove() }));
  root.append(item);
  if (duration > 0) setTimeout(() => item.remove(), duration);
}

export function serializeForm(form) {
  const data = Object.fromEntries(new FormData(form).entries());
  for (const [key, value] of Object.entries(data)) {
    if (typeof value === 'string') data[key] = value.trim();
    if (value === '') delete data[key];
  }
  return data;
}

export function numericFields(payload, fields) {
  const result = { ...payload };
  for (const key of fields) {
    if (result[key] !== undefined) result[key] = Number(result[key]);
  }
  return result;
}

export function handleModalKeys(event) {
  if (!activeModal) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    closeModal();
    return;
  }
  if (event.key !== 'Tab') return;
  const focusable = Array.from(activeModal.dialog.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex="0"]')).filter(element => element.offsetParent !== null);
  if (!focusable.length) { event.preventDefault(); activeModal.dialog.focus(); return; }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
}
