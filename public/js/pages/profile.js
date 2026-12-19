import {
  badge,
  button,
  card,
  clear,
  field,
  h,
  icon,
  recordId,
  safeImageUrl,
  serializeForm,
  skeleton,
  statusKey,
  toast,
} from '../dom.js';
import { apiRequest, formatDate, maskedPhone, money } from '../api.js';
import { SUPPORTED_LANGUAGES, persistLanguage } from '../i18n.js';

const SECTION_DEFINITIONS = [
  { key: 'listings', aliases: ['listings', 'localListings', 'myListings'], titleKey: 'my_listings', title: 'My listings', route: 'localmarket', icon: 'fa-basket-shopping' },
  { key: 'lots', aliases: ['lots', 'wholesaleLots', 'myLots'], titleKey: 'my_lots', title: 'My wholesale lots', route: 'wholesale', icon: 'fa-boxes-stacked' },
  { key: 'demands', aliases: ['demands', 'buyerDemands', 'myDemands'], titleKey: 'my_demands', title: 'My demands', route: 'demands', icon: 'fa-clipboard-list' },
  { key: 'orders', aliases: ['orders', 'purchases', 'myOrders'], titleKey: 'my_orders', title: 'My orders', route: 'orders', icon: 'fa-receipt' },
  { key: 'participants', aliases: ['participants', 'participations', 'logistics', 'bookings', 'myLogistics'], titleKey: 'my_logistics', title: 'My logistics participation', route: 'logistics', icon: 'fa-truck-fast' },
];

function makeTranslator(context) {
  return (key, params = {}, fallback = key) => {
    if (typeof context.t === 'function') return String(context.t(key, params, fallback));
    return String(fallback).replace(/\{(\w+)\}/g, (_, name) => params[name] ?? `{${name}}`);
  };
}

function loadingState(t, count = 2) {
  return h('div', { attrs: { role: 'status', 'aria-busy': 'true' } },
    h('p', { className: 'sr-only', text: t('loading', {}, 'Loading…') }),
    skeleton(count),
  );
}

function errorText(error, t) {
  return error?.isNetworkError
    ? t('network_error', {}, 'Server unavailable. Your action was not completed.')
    : error?.message || t('generic_error', {}, 'Something went wrong. Please try again.');
}

function loadError(t, title, message, onRetry) {
  return h('div', { className: 'error-state', attrs: { role: 'alert' } },
    icon('fa-circle-exclamation'),
    h('div', {},
      h('strong', { text: title }),
      h('p', { text: message || t('generic_error', {}, 'Something went wrong. Please try again.') }),
    ),
    button({ text: t('retry', {}, 'Retry'), iconName: 'fa-rotate', onClick: onRetry }),
  );
}

function profileFromPayload(payload, fallback = {}) {
  if (!payload || typeof payload !== 'object') return fallback;
  const wrapped = payload.user || payload.profile || payload.data?.user || payload.data?.profile;
  if (wrapped && typeof wrapped === 'object' && !Array.isArray(wrapped)) return wrapped;
  const candidate = payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data) ? payload.data : payload;
  const profileKeys = ['id', '_id', 'uid', 'phone', 'mobileNumber', 'name', 'role', 'language', 'lang', 'location', 'avatarUrl', 'avatar'];
  return profileKeys.some(key => Object.prototype.hasOwnProperty.call(candidate, key)) ? candidate : fallback;
}

function roleLabel(role, t) {
  const normalized = String(role || '').toLowerCase();
  return t(normalized || 'role', {}, role || t('unavailable', {}, 'Unavailable'));
}

function languageLabel(value) {
  return SUPPORTED_LANGUAGES[value] || value || SUPPORTED_LANGUAGES.en;
}

function ownPhone(profile, context, t) {
  const returned = profile?.phone || profile?.mobileNumber || profile?.mobile;
  if (returned) return String(returned);
  const suppliedMask = profile?.maskedPhone || profile?.phoneMasked;
  if (suppliedMask) return String(suppliedMask);
  const contextual = context.user?.phone || context.user?.mobileNumber || context.user?.mobile;
  return maskedPhone(contextual) || t('unavailable', {}, 'Unavailable');
}

function avatar(profile, t) {
  const url = safeImageUrl(profile?.avatarUrl || profile?.avatar || profile?.photoURL);
  const fallback = h('span', { className: 'profile-avatar profile-avatar-fallback flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-forest-100 text-2xl text-forest-700', attrs: { 'aria-hidden': 'true' } }, icon('fa-user'));
  if (!url) return fallback;
  fallback.hidden = true;
  const image = h('img', {
    className: 'profile-avatar h-20 w-20 shrink-0 rounded-2xl border border-forest-100 object-cover',
    src: url,
    alt: t('profile_avatar_alt', { name: profile?.name || '' }, 'Profile avatar for {name}'),
    attrs: { loading: 'lazy', referrerpolicy: 'no-referrer' },
    on: { error: () => { image.remove(); fallback.hidden = false; } },
  });
  return h('span', { className: 'profile-avatar-wrap flex shrink-0' }, image, fallback);
}

function profileSummary(profile, context, t) {
  return card({
    className: 'profile-summary',
    children: [h('div', { className: 'profile-identity flex flex-wrap gap-3 items-center' },
      avatar(profile, t),
      h('div', { className: 'stack-sm space-y-3' },
        h('div', { className: 'flex flex-wrap gap-2 items-center' },
          h('h2', { text: profile.name || t('unnamed_user', {}, 'Unnamed user') }),
          badge(roleLabel(profile.role, t), 'green'),
        ),
        h('p', { className: 'text-sm text-slate-600' }, icon('fa-phone'), ` ${ownPhone(profile, context, t)}`),
        h('p', { className: 'text-sm text-slate-600' }, icon('fa-location-dot'), ` ${profile.location || t('location_not_set', {}, 'Location not set')}`),
        h('p', { className: 'text-sm text-slate-600' }, icon('fa-language'), ` ${languageLabel(profile.language || profile.lang)}`),
      ),
    )],
  });
}

function profileForm(profile, context, t, onSaved) {
  const errorHost = h('div');
  const statusHost = h('p', { className: 'text-sm text-slate-500', attrs: { role: 'status', 'aria-live': 'polite' } });
  const submit = button({ text: t('save', {}, 'Save'), iconName: 'fa-floppy-disk', className: 'btn btn-primary', type: 'submit' });
  const form = h('form', {
    className: 'panel form-grid profile-form',
    on: {
      submit: async event => {
        event.preventDefault();
        clear(errorHost);
        const values = serializeForm(form);
        const name = String(values.name || '').trim();
        const language = String(values.language || 'en');
        const location = String(values.location || '').trim();
        const avatarValue = String(values.avatarUrl || '').trim();
        if (!name) {
          errorHost.append(h('p', { className: 'form-error rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 md:col-span-2', attrs: { role: 'alert' }, text: t('name_required', {}, 'Enter your name.') }));
          return;
        }
        if (avatarValue && !safeImageUrl(avatarValue)) {
          errorHost.append(h('p', { className: 'form-error rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 md:col-span-2', attrs: { role: 'alert' }, text: t('avatar_url_invalid', {}, 'Avatar URL must use HTTPS or a local /assets/ path.') }));
          return;
        }
        const body = { name, language, location, avatarUrl: avatarValue };
        submit.disabled = true;
        statusHost.textContent = t('saving', {}, 'Saving…');
        try {
          const payload = await apiRequest('/api/users/me', { method: 'PATCH', body });
          const updated = { ...profile, ...body, ...profileFromPayload(payload, {}) };
          if (typeof context.setUser === 'function') await context.setUser(updated);
          if (SUPPORTED_LANGUAGES[language]) persistLanguage(language);
          statusHost.textContent = '';
          toast(t('profile_updated', {}, 'Profile settings updated.'));
          onSaved(updated);
        } catch (error) {
          statusHost.textContent = '';
          errorHost.append(h('p', { className: 'form-error rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 md:col-span-2', attrs: { role: 'alert' }, text: errorText(error, t) }));
          submit.disabled = false;
        }
      },
    },
  },
  h('div', { className: 'panel-heading' },
    h('div', {},
      h('h2', { className: 'panel-title', text: t('profile_settings', {}, 'Profile settings') }),
      h('p', { className: 'panel-subtitle', text: t('profile_settings_help', {}, 'Update your own account details and marketplace preferences.') }),
    ),
  ),
  field({ label: t('full_name', {}, 'Full name'), name: 'name', value: profile.name || '', required: true, attrs: { maxlength: 80, autocomplete: 'name' } }),
  field({
    label: t('preferred_language', {}, 'Preferred language'), name: 'language', value: profile.language || profile.lang || 'en', required: true,
    options: Object.entries(SUPPORTED_LANGUAGES).map(([value, label]) => ({ value, label })),
  }),
  field({
    label: t('location', {}, 'Location'), name: 'location', value: profile.location || '', placeholder: t('profile_location_placeholder', {}, 'Village, district, state'),
    attrs: { maxlength: 160, autocomplete: 'address-level2' },
    onVoice: typeof context.voice === 'function' ? (input, voiceButton) => context.voice(input, voiceButton) : null,
  }),
  field({
    label: t('avatar_url', {}, 'Avatar URL'), name: 'avatarUrl', type: 'url', value: profile.avatarUrl || profile.avatar || '',
    placeholder: 'https://…', help: t('avatar_url_help', {}, 'Use an HTTPS image URL or a local /assets/ path. Leave blank to remove the avatar.'),
    attrs: { maxlength: 1000, autocomplete: 'url' },
  }),
  h('dl', { className: 'detail-grid profile-read-only grid grid-cols-1 gap-4 rounded-2xl bg-slate-50 p-4 text-sm sm:grid-cols-2 md:col-span-2' },
    h('div', {}, h('dt', { text: t('role', {}, 'Role') }), h('dd', { text: roleLabel(profile.role, t) })),
    h('div', {}, h('dt', { text: t('mobile_number', {}, 'Indian mobile number') }), h('dd', { text: ownPhone(profile, context, t) })),
  ),
  errorHost,
  h('div', { className: 'form-actions' }, submit),
  statusHost,
  );
  return form;
}

function classifiedActivity(payload) {
  const data = payload?.data;
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.activity)) return payload.activity;
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.activity)) return data.activity;
  return null;
}

function activityRoot(payload) {
  const data = payload?.data;
  return payload?.activity || data?.activity || data || payload || {};
}

function findAlias(object, aliases) {
  if (!object || typeof object !== 'object') return { found: false, value: undefined, alias: '' };
  for (const alias of aliases) {
    if (Object.prototype.hasOwnProperty.call(object, alias)) return { found: true, value: object[alias], alias };
  }
  return { found: false, value: undefined, alias: '' };
}

function summaryCount(summary, aliases) {
  const match = findAlias(summary, aliases);
  if (!match.found) return null;
  const value = typeof match.value === 'object' ? match.value?.total ?? match.value?.count : match.value;
  const count = Number(value);
  return Number.isFinite(count) && count >= 0 ? count : null;
}

function collectionFor(root, definition, flatActivity) {
  if (flatActivity) {
    const records = flatActivity.filter(record => {
      const type = String(record?.type || record?.kind || record?.activityType || '').toLowerCase();
      return definition.aliases.some(alias => type === alias.toLowerCase())
        || (definition.key === 'participants' && ['participant', 'booking', 'logistics'].includes(type))
        || (definition.key === 'lots' && ['lot', 'wholesale'].includes(type))
        || (definition.key === 'listings' && type === 'listing')
        || (definition.key === 'demands' && type === 'demand')
        || (definition.key === 'orders' && type === 'order');
    });
    return { available: true, records, count: records.length };
  }

  const recordsRoot = root?.records && typeof root.records === 'object' ? root.records : null;
  let match = findAlias(root, definition.aliases);
  if (!match.found && recordsRoot) match = findAlias(recordsRoot, definition.aliases);
  const summaries = root?.summaries || root?.summary || root?.counts || {};
  const declaredCount = summaryCount(summaries, definition.aliases.concat(definition.key));
  if (!match.found) {
    return declaredCount === null
      ? { available: false, records: [], count: null }
      : { available: true, records: [], count: declaredCount, recordsUnavailable: declaredCount > 0 };
  }

  const value = match.value;
  const records = Array.isArray(value)
    ? value
    : value?.items || value?.records || value?.results || value?.data || [];
  const countValue = Number((!Array.isArray(value) && typeof value === 'object' ? value?.total ?? value?.count : null) ?? declaredCount ?? (Array.isArray(records) ? records.length : 0));
  return {
    available: true,
    records: Array.isArray(records) ? records : [],
    count: Number.isFinite(countValue) && countValue >= 0 ? countValue : null,
  };
}

function recordTitle(record, type, t) {
  if (type === 'orders') return record?.item || record?.crop || recordId(record) || t('order', {}, 'Order');
  if (type === 'participants') {
    const route = record?.route;
    if (typeof route === 'string') return route;
    if (route && typeof route === 'object') return route.name || [route.origin, route.destination].filter(Boolean).join(' → ') || recordId(record);
    return [record?.origin, record?.destination].filter(Boolean).join(' → ') || record?.batchId || recordId(record) || t('logistics_participation', {}, 'Logistics participation');
  }
  return record?.item || record?.crop || record?.produce || record?.title || record?.name || recordId(record) || t('activity_record', {}, 'Activity record');
}

function quantityAndUnit(record) {
  const quantity = record?.quantity ?? record?.qty ?? record?.requiredQuantity ?? record?.bookedQuantity;
  return quantity === undefined || quantity === null || quantity === '' ? '' : `${quantity}${record?.unit ? ` ${record.unit}` : ''}`;
}

function recordFacts(record, type, context, t) {
  const facts = [];
  const language = context.user?.language || context.user?.lang || context.t?.language || 'en';
  const add = (key, fallback, value) => {
    if (value !== undefined && value !== null && value !== '') facts.push(h('p', { text: `${t(key, {}, fallback)}: ${value}` }));
  };
  const quantity = quantityAndUnit(record);
  add('quantity', 'Quantity', quantity);
  const location = record?.location || record?.hub || record?.market;
  add('location', 'Location', location);

  if (type === 'orders') {
    const total = record?.totalAmount ?? record?.totalPrice ?? record?.total ?? record?.price;
    if (total !== undefined && total !== null && total !== '' && Number.isFinite(Number(total))) add('total_amount', 'Total amount', money(total));
    add('order_id', 'Order ID', record?.orderId || recordId(record));
  } else if (type === 'participants') {
    add('crop', 'Crop / produce', record?.crop || record?.cropType || record?.item);
    add('booking_id', 'Booking ID', record?.bookingId || record?.participantId || recordId(record));
    const schedule = record?.departureSchedule || record?.departureAt || record?.schedule || record?.route?.departureSchedule;
    add('departure_schedule', 'Departure schedule', schedule ? formatDate(schedule, language) || schedule : '');
  } else {
    const price = record?.unitPrice ?? record?.price ?? record?.proposedRate ?? record?.budget;
    if (price !== undefined && price !== null && price !== '' && Number.isFinite(Number(price))) add(type === 'demands' ? 'budget' : 'unit_price', type === 'demands' ? 'Budget' : 'Unit price', money(price));
  }

  const timestamp = record?.createdAt || record?.updatedAt;
  if (timestamp) add(type === 'orders' ? 'order_date' : 'created', type === 'orders' ? 'Order date' : 'Created', formatDate(timestamp, language) || timestamp);
  return facts;
}

function activityRecord(record, definition, context, t) {
  const title = recordTitle(record, definition.key, t);
  const status = String(record?.status || record?.bookingStatus || '').trim();
  return h('article', { className: 'activity-record space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4' },
    h('div', { className: 'flex flex-wrap gap-2 items-start justify-between' },
      h('div', {},
        h('h3', { className: 'text-sm font-bold', text: title }),
        recordId(record) && definition.key !== 'orders' ? h('p', { className: 'text-xs text-slate-500', text: recordId(record) }) : null,
      ),
      status ? badge(t(statusKey(status), {}, status), status.toLowerCase().includes('cancel') ? 'red' : 'slate') : null,
    ),
    h('div', { className: 'activity-record-facts text-sm text-slate-600' }, recordFacts(record, definition.key, context, t)),
    typeof context.navigate === 'function' ? button({
      text: t('open_section', { section: t(definition.titleKey, {}, definition.title) }, 'Open {section}'),
      iconName: 'fa-arrow-right', className: 'btn btn-ghost',
      ariaLabel: t('open_activity_record', { title, section: t(definition.titleKey, {}, definition.title) }, 'Open {title} in {section}'),
      onClick: () => context.navigate(definition.route),
    }) : null,
  );
}

function activitySection(root, definition, flatActivity, context, t) {
  const collection = collectionFor(root, definition, flatActivity);
  const title = t(definition.titleKey, {}, definition.title);
  const actions = typeof context.navigate === 'function'
    ? [button({ text: t('view_all', {}, 'View all'), iconName: 'fa-arrow-right', className: 'btn btn-secondary', onClick: () => context.navigate(definition.route) })]
    : [];
  let content;
  if (!collection.available) {
    content = h('p', { className: 'text-sm text-slate-500', text: t('activity_section_unavailable', {}, 'This activity section was not returned by the server.') });
  } else if (collection.recordsUnavailable) {
    content = h('p', { className: 'text-sm text-slate-500', text: t('activity_records_unavailable', {}, 'A summary is available, but individual records were not returned.') });
  } else if (!collection.records.length) {
    content = h('p', { className: 'text-sm text-slate-500', text: t('no_activity_records', {}, 'No records in this section yet.') });
  } else {
    const shown = collection.records.slice(0, 5);
    content = h('div', { className: 'stack-sm space-y-3' },
      h('div', { className: 'activity-records space-y-3' }, shown.map(record => activityRecord(record, definition, context, t))),
      collection.records.length > shown.length || (collection.count !== null && collection.count > shown.length)
        ? h('p', { className: 'text-xs text-slate-500', text: t('showing_activity_records', { shown: shown.length, total: collection.count ?? collection.records.length }, 'Showing {shown} of {total} records. Use View all to open the full section.') })
        : null,
    );
  }
  const subtitle = collection.available && collection.count !== null
    ? t('records_count', { count: collection.count }, '{count} records')
    : t('activity_summary_unavailable', {}, 'Summary unavailable');
  return card({
    className: 'activity-section',
    title,
    subtitle,
    actions,
    children: [content],
  });
}

function unavailableActivity(error, t, onRetry) {
  const unavailable = [404, 405, 501].includes(error?.status);
  return h('section', { className: 'panel activity-unavailable', attrs: { role: unavailable ? 'status' : 'alert' } },
    icon(unavailable ? 'fa-circle-info' : 'fa-circle-exclamation'),
    h('div', {},
      h('h2', { text: t('recent_activity', {}, 'Recent activity') }),
      h('p', { text: unavailable
        ? t('activity_endpoint_unavailable', {}, 'Your activity endpoint is not available yet. Profile settings still work; no activity records have been invented.')
        : errorText(error, t) }),
    ),
    button({ text: t('retry', {}, 'Retry'), iconName: 'fa-rotate', onClick: onRetry }),
  );
}

export default async function render(container, context = {}) {
  const t = makeTranslator(context);
  let profile = null;
  let activityPayload = null;
  let activityError = null;
  let profileVersion = 0;
  let activityVersion = 0;

  const page = h('div', { className: 'page profile-page stack space-y-6' },
    h('header', { className: 'page-heading' },
      h('h1', { className: 'page-title', text: t('profile_title', {}, 'Profile') }),
      h('p', { className: 'page-subtitle', text: t('profile_subtitle', {}, 'Manage your settings and review your own marketplace activity.') }),
    ),
  );
  const profileHost = h('div', { className: 'stack space-y-4' });
  const whatsappHost = h('div', { className: 'stack space-y-4' });
  const activityHost = h('div', { className: 'stack space-y-4' });
  page.append(profileHost, whatsappHost, activityHost);
  clear(container).append(page);

  function drawWhatsAppCard() {
    const codeBox = h('div', { className: 'mt-3' });
    const linkBtn = button({
      text: profile?.whatsappLinked ? 'Generate new WhatsApp link code' : 'Link WhatsApp account',
      iconName: 'fa-link',
      className: 'btn btn-primary',
      onClick: async () => {
        linkBtn.disabled = true;
        try {
          const payload = await apiRequest('/api/users/me/whatsapp-link', { method: 'POST' });
          clear(codeBox).append(
            h('div', { className: 'notice notice-info' },
              icon('fa-comment-dots'),
              h('div', {},
                h('strong', { text: `Send: LINK ${payload.code}` }),
                h('p', { className: 'text-sm', text: `${payload.instruction}${payload.whatsappConfigured ? '' : ' (WhatsApp Cloud API webhook secret must be configured to receive live messages.)'}` }),
              ),
            ),
          );
        } catch (error) {
          toast(error.message, 'error');
        } finally {
          linkBtn.disabled = false;
        }
      },
    });
    clear(whatsappHost).append(
      card({
        title: 'WhatsApp Marketplace Link',
        subtitle: 'Connect your WhatsApp number to manage listings, orders, demands and freight routes directly from chat.',
        actions: [badge(profile?.whatsappLinked ? 'Linked' : 'Not linked', profile?.whatsappLinked ? 'green' : 'amber')],
        children: [linkBtn, codeBox],
      }),
    );
  }

  function drawProfile() {
    clear(profileHost).append(
      profileSummary(profile, context, t),
      profileForm(profile, context, t, updated => {
        profile = updated;
        context.user = updated;
        drawProfile();
      }),
    );
    drawWhatsAppCard();
  }

  function drawActivity() {
    if (activityError) {
      clear(activityHost).append(unavailableActivity(activityError, t, loadActivity));
      return;
    }
    if (!activityPayload) {
      clear(activityHost).append(unavailableActivity({ status: 404 }, t, loadActivity));
      return;
    }
    const root = activityRoot(activityPayload);
    const flat = classifiedActivity(activityPayload);
    clear(activityHost).append(
      h('div', { className: 'section-heading' },
        h('h2', { text: t('recent_activity', {}, 'Recent activity') }),
        h('p', { className: 'text-sm text-slate-500', text: t('own_activity_help', {}, 'Only summaries and records returned for your account are shown.') }),
      ),
      h('div', { className: 'activity-sections stack' }, SECTION_DEFINITIONS.map(definition => activitySection(root, definition, flat, context, t))),
    );
  }

  async function loadProfile() {
    const version = ++profileVersion;
    clear(profileHost).append(loadingState(t, 2));
    try {
      const payload = await apiRequest('/api/users/me');
      if (version !== profileVersion || !container.isConnected) return;
      profile = profileFromPayload(payload, context.user || {});
      if (!profile || typeof profile !== 'object' || Array.isArray(profile)) throw new Error(t('invalid_profile_response', {}, 'The server returned an invalid profile response.'));
      drawProfile();
    } catch (error) {
      if (version !== profileVersion || !container.isConnected) return;
      clear(profileHost).append(loadError(t, t('profile_load_failed', {}, 'Unable to load your profile'), errorText(error, t), loadProfile));
    }
  }

  async function loadActivity() {
    const version = ++activityVersion;
    clear(activityHost).append(loadingState(t, 3));
    try {
      const payload = await apiRequest('/api/users/me/activity');
      if (version !== activityVersion || !container.isConnected) return;
      activityPayload = payload;
      activityError = null;
      drawActivity();
    } catch (error) {
      if (version !== activityVersion || !container.isConnected) return;
      activityPayload = null;
      activityError = error;
      drawActivity();
    }
  }

  await Promise.all([loadProfile(), loadActivity()]);
}
