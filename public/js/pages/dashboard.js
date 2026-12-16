import { apiRequest, formatDate, money } from '../api.js';
import {
  badge,
  button,
  clear,
  emptyState,
  errorState,
  h,
  icon,
  skeleton,
  statusKey,
} from '../dom.js';

function translator(context) {
  return (key, params = {}, fallback = key) => (
    typeof context?.t === 'function' ? context.t(key, params, fallback) : fallback
  );
}

function firstDefined(...values) {
  return values.find(value => value !== undefined && value !== null);
}

function asList(value) {
  return Array.isArray(value) ? value : [];
}

function countValue(summary, camelKey, snakeKey) {
  const value = firstDefined(summary?.[camelKey], summary?.[snakeKey]);
  if (Array.isArray(value)) return value.length;
  if (value && typeof value === 'object') return firstDefined(value.count, value.total, value.value);
  return value;
}

function displayCount(value) {
  if (value === undefined || value === null || value === '') return '—';
  const number = Number(value);
  return Number.isFinite(number) ? new Intl.NumberFormat('en-IN').format(number) : String(value);
}

function displayQuantity(order) {
  const quantity = firstDefined(order?.quantity, order?.qty);
  if (quantity === undefined || quantity === null || quantity === '') return '';
  const unit = firstDefined(order?.unit, order?.listing?.unit, order?.lot?.unit, '');
  return `${quantity}${unit ? ` ${unit}` : ''}`;
}

function orderTitle(order) {
  return String(firstDefined(
    order?.item,
    order?.crop,
    order?.listing?.item,
    order?.lot?.crop,
    order?.produce,
    'Order',
  ));
}

function statusLabel(order, t) {
  const status = String(firstDefined(order?.status, ''));
  if (!status) return '';
  const key = statusKey(status);
  return key === 'status' ? status : t(key, {}, status);
}

function summaryCard({ label, value, iconName, route, navigate, tone }) {
  return h('button', {
    type: 'button',
    className: `panel group flex min-h-36 w-full items-center gap-5 border-l-4 ${tone} p-5 text-left transition hover:-translate-y-0.5 hover:shadow-lg focus:outline-none focus:ring-2 focus:ring-forest-600 focus:ring-offset-2`,
    on: { click: () => navigate(route) },
    attrs: { 'aria-label': `${label}: ${displayCount(value)}` },
  },
  h('span', { className: 'flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-forest-50 text-xl text-forest-700 transition group-hover:bg-forest-100' }, icon(iconName)),
  h('span', { className: 'min-w-0' },
    h('span', { className: 'block text-3xl font-bold tracking-tight text-forest-950', text: displayCount(value) }),
    h('span', { className: 'mt-1 block text-sm font-medium text-slate-600', text: label }),
    h('span', { className: 'mt-2 flex items-center gap-1 text-xs font-semibold text-forest-700' }, icon('fa-arrow-right'), 'View details'),
  ));
}

function recentOrdersPanel(orders, context, t, go) {
  const language = context?.t?.language || context?.config?.language || 'en';
  const children = orders.length
    ? h('div', { className: 'divide-y divide-slate-100' }, orders.map(order => {
      const quantity = displayQuantity(order);
      const total = firstDefined(order?.totalAmount, order?.totalPrice, order?.total, order?.price);
      const hasTotal = total !== undefined && total !== null && total !== '' && Number.isFinite(Number(total));
      const date = formatDate(firstDefined(order?.createdAt, order?.created_at, order?.updatedAt), language);
      const status = statusLabel(order, t);
      return h('article', { className: 'flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between' },
        h('div', { className: 'flex min-w-0 items-start gap-3' },
          h('span', { className: 'mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-forest-50 text-forest-700' }, icon('fa-basket-shopping')),
          h('div', { className: 'min-w-0' },
            h('h4', { className: 'truncate font-semibold text-slate-900', text: orderTitle(order) }),
            h('p', { className: 'mt-1 text-sm text-slate-500', text: [quantity, order?.orderType, date].filter(Boolean).join(' · ') || '—' }),
          ),
        ),
        h('div', { className: 'flex flex-wrap items-center gap-2 pl-13 sm:justify-end sm:pl-0' },
          hasTotal ? h('strong', { className: 'mr-2 text-forest-800', text: money(total) }) : null,
          status ? badge(status, ['cancelled', 'canceled'].includes(String(order?.status).toLowerCase()) ? 'red' : 'green') : null,
        ),
      );
    }))
    : emptyState({
      title: t('no_results', {}, 'No orders yet'),
      message: 'Orders you place or receive will appear here.',
      iconName: 'fa-receipt',
      action: button({ text: 'Explore local market', iconName: 'fa-store', className: 'btn btn-primary', onClick: () => go('localMarket') }),
    });

  return h('section', { className: 'panel p-5 sm:p-6', attrs: { 'aria-labelledby': 'recent-orders-title' } },
    h('div', { className: 'mb-5 flex flex-wrap items-center justify-between gap-3' },
      h('div', {},
        h('h3', { id: 'recent-orders-title', className: 'panel-title', text: t('recent_orders', {}, 'Recent orders') }),
        h('p', { className: 'panel-subtitle', text: 'Your latest marketplace order activity' }),
      ),
      button({ text: 'View all', iconName: 'fa-arrow-right', className: 'btn btn-secondary', onClick: () => go('orders') }),
    ),
    children,
  );
}

function activitiesPanel(activities, context, t) {
  const language = context?.t?.language || context?.config?.language || 'en';
  const content = activities.length
    ? h('ol', { className: 'space-y-5' }, activities.map((activity, index) => {
      const record = activity && typeof activity === 'object' ? activity : { message: String(activity ?? '') };
      const message = String(firstDefined(record.message, record.text, record.title, record.description, 'Activity'));
      const detail = record.description && record.description !== message ? String(record.description) : '';
      const date = formatDate(firstDefined(record.createdAt, record.created_at, record.timestamp, record.date), language);
      return h('li', { className: 'relative flex gap-3' },
        index < activities.length - 1 ? h('span', { className: 'absolute bottom-[-1.25rem] left-[1.05rem] top-10 w-px bg-forest-100', attrs: { 'aria-hidden': 'true' } }) : null,
        h('span', { className: 'z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-forest-100 bg-forest-50 text-sm text-forest-700' }, icon('fa-leaf')),
        h('div', { className: 'min-w-0 pt-1' },
          h('p', { className: 'text-sm font-medium leading-5 text-slate-800', text: message }),
          detail ? h('p', { className: 'mt-1 text-sm leading-5 text-slate-500', text: detail }) : null,
          date ? h('time', { className: 'mt-1 block text-xs text-slate-400', text: date, attrs: { datetime: String(firstDefined(record.createdAt, record.created_at, record.timestamp, record.date)) } }) : null,
        ),
      );
    }))
    : emptyState({ title: 'No recent activity', message: 'Marketplace updates will appear here.', iconName: 'fa-seedling' });

  return h('section', { className: 'panel p-5 sm:p-6', attrs: { 'aria-labelledby': 'recent-activity-title' } },
    h('h3', { id: 'recent-activity-title', className: 'panel-title', text: t('recent_activity', {}, 'Recent activity') }),
    h('p', { className: 'panel-subtitle mb-5', text: 'Updates from your agricultural network' }),
    content,
  );
}

export default async function render(container, context = {}) {
  const t = translator(context);
  const root = clear(container);
  const content = h('div', { className: 'space-y-6' });
  const routes = context.config?.routes || {};
  const routeMap = {
    localMarket: routes.localMarket || 'localmarket',
    wholesale: routes.wholesale || 'wholesale',
    logistics: routes.logistics || 'logistics',
    demands: routes.demands || 'demands',
    orders: routes.orders || 'orders',
  };
  const go = key => {
    if (typeof context.navigate === 'function') context.navigate(routeMap[key] || key);
  };

  const refreshButton = button({ text: t('refresh', {}, 'Refresh'), iconName: 'fa-rotate', className: 'btn btn-secondary' });
  root.append(
    h('header', { className: 'relative overflow-hidden rounded-3xl bg-gradient-to-br from-forest-950 via-forest-800 to-forest-700 p-6 text-white shadow-xl sm:p-8' },
      h('div', { className: 'pointer-events-none absolute -right-8 -top-12 text-[10rem] text-white/5', attrs: { 'aria-hidden': 'true' } }, icon('fa-wheat-awn')),
      h('div', { className: 'relative flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between' },
        h('div', {},
          h('p', { className: 'mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-forest-200', text: 'KrishiSarthi · Agricultural network' }),
          h('h1', { className: 'text-2xl font-bold tracking-tight sm:text-3xl', text: t('dashboard_welcome', { name: firstDefined(context.user?.name, context.user?.fullName, context.user?.displayName, 'there') }, 'Good to see you, {name}') }),
          h('p', { className: 'mt-2 max-w-2xl text-sm leading-6 text-forest-100', text: t('dashboard_intro', {}, 'Here is what is happening across your agricultural network.') }),
        ),
        h('div', { className: 'flex flex-wrap items-center gap-3' },
          context.user?.source === 'demo' ? badge(t('demo_mode', {}, 'Development demo mode'), 'amber') : null,
          refreshButton,
        ),
      ),
    ),
    content,
  );

  async function load() {
    refreshButton.disabled = true;
    refreshButton.setAttribute('aria-busy', 'true');
    clear(content).append(skeleton(4));
    try {
      const payload = await apiRequest('/api/dashboard');
      if (!payload || payload.success === false) throw new Error(payload?.error?.message || payload?.error || 'Dashboard data was not returned.');
      const summary = firstDefined(payload.summary, payload.data?.summary, payload);
      const orders = asList(firstDefined(payload.recentOrders, payload.recent_orders, payload.data?.recentOrders, []));
      const activities = asList(firstDefined(payload.activities, payload.recentActivity, payload.recent_activity, payload.data?.activities, []));
      const cards = [
        { key: 'localMarket', camel: 'localListings', snake: 'local_listings', label: t('local_listings', {}, 'Local produce listings'), iconName: 'fa-store', tone: 'border-forest-600' },
        { key: 'wholesale', camel: 'wholesaleLots', snake: 'wholesale_lots', label: t('wholesale_lots', {}, 'Active wholesale lots'), iconName: 'fa-warehouse', tone: 'border-emerald-600' },
        { key: 'logistics', camel: 'activeRoutes', snake: 'active_routes', label: t('active_routes', {}, 'Active logistics batches'), iconName: 'fa-truck-fast', tone: 'border-lime-600' },
        { key: 'demands', camel: 'openDemands', snake: 'open_demands', label: t('open_demands', {}, 'Open buyer demands'), iconName: 'fa-clipboard-list', tone: 'border-amber-500' },
      ];
      clear(content).append(
        h('section', { className: 'grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4', attrs: { 'aria-label': 'Marketplace summary' } },
          cards.map(item => summaryCard({
            label: item.label,
            value: countValue(summary, item.camel, item.snake),
            iconName: item.iconName,
            route: routeMap[item.key],
            navigate: route => context.navigate?.(route),
            tone: item.tone,
          })),
        ),
        h('section', { className: 'panel border border-forest-100 bg-forest-50/60 p-4 sm:p-5', attrs: { 'aria-labelledby': 'quick-actions-title' } },
          h('div', { className: 'flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between' },
            h('div', { className: 'flex items-center gap-3' },
              h('span', { className: 'flex h-10 w-10 items-center justify-center rounded-xl bg-forest-700 text-white' }, icon('fa-bolt')),
              h('div', {}, h('h2', { id: 'quick-actions-title', className: 'font-semibold text-forest-950', text: t('quick_actions', {}, 'Quick actions') }), h('p', { className: 'text-sm text-slate-500', text: 'Move directly to a marketplace workflow' })),
            ),
            h('div', { className: 'flex flex-wrap gap-2' },
              context.user?.role === 'Farmer' ? button({ text: t('post_produce', {}, 'Post produce'), iconName: 'fa-plus', className: 'btn btn-primary', onClick: () => go('localMarket') }) : null,
              ['Farmer', 'Trader'].includes(context.user?.role) ? button({ text: t('post_wholesale', {}, 'Post wholesale lot'), iconName: 'fa-warehouse', onClick: () => go('wholesale') }) : null,
              ['Consumer', 'Trader'].includes(context.user?.role) ? button({ text: t('post_demand', {}, 'Post buyer demand'), iconName: 'fa-clipboard-list', onClick: () => go('demands') }) : null,
              ['Farmer', 'Trader'].includes(context.user?.role) ? button({ text: t('create_route', {}, 'Create logistics batch'), iconName: 'fa-truck', onClick: () => go('logistics') }) : null,
            ),
          ),
        ),
        h('div', { className: 'grid grid-cols-1 items-start gap-6 xl:grid-cols-2' }, recentOrdersPanel(orders, context, t, go), activitiesPanel(activities, context, t)),
      );
    } catch (error) {
      if (error?.name === 'AbortError') return;
      clear(content).append(errorState({
        message: error?.message || t('generic_error', {}, 'Something went wrong. Please try again.'),
        onRetry: load,
      }));
    } finally {
      refreshButton.disabled = false;
      refreshButton.removeAttribute('aria-busy');
    }
  }

  refreshButton.addEventListener('click', load);
  await load();
}
