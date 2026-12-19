import {
  badge,
  button,
  card,
  clear,
  emptyState,
  field,
  h,
  icon,
  openModal,
  closeModal,
  recordId,
  serializeForm,
  skeleton,
  statusKey,
  toast,
} from '../dom.js';
import { apiRequest, formatDate, maskedPhone, money, queryString } from '../api.js';

const PAGE_SIZE = 10;
const TERMINAL_STATUSES = new Set(['delivered', 'cancelled', 'canceled']);

function makeTranslator(context) {
  return (key, params = {}, fallback = key) => {
    if (typeof context.t === 'function') return String(context.t(key, params, fallback));
    return String(fallback).replace(/\{(\w+)\}/g, (_, name) => params[name] ?? `{${name}}`);
  };
}

function errorText(error, t) {
  return error?.isNetworkError
    ? t('network_error', {}, 'Server unavailable. Your action was not completed.')
    : error?.message || t('generic_error', {}, 'Something went wrong. Please try again.');
}

function loadingState(t, count = 3) {
  return h('div', { attrs: { role: 'status', 'aria-busy': 'true' } },
    h('p', { className: 'sr-only', text: t('loading', {}, 'Loading…') }),
    skeleton(count),
  );
}

function loadError(t, message, onRetry) {
  return h('div', { className: 'error-state', attrs: { role: 'alert' } },
    icon('fa-circle-exclamation'),
    h('div', {},
      h('strong', { text: t('load_error_title', {}, 'Unable to load this section') }),
      h('p', { text: message || t('generic_error', {}, 'Something went wrong. Please try again.') }),
    ),
    button({ text: t('retry', {}, 'Retry'), iconName: 'fa-rotate', onClick: onRetry }),
  );
}

function normalizedStatus(value) {
  return String(value || '').trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
}

function statusLabel(status, t) {
  const value = String(status || '').trim();
  if (!value) return t('unavailable', {}, 'Unavailable');
  if (normalizedStatus(value) === 'confirmed') return t('status_confirmed', {}, 'Confirmed');
  if (normalizedStatus(value) === 'order placed') return t('status_order_placed', {}, 'Order Placed');
  if (normalizedStatus(value) === 'dispatched') return t('status_dispatched', {}, 'Dispatched');
  const key = statusKey(value);
  return key === 'status' ? value : t(key, {}, value);
}

function statusTone(status) {
  const value = normalizedStatus(status);
  if (value === 'delivered') return 'green';
  if (value === 'cancelled' || value === 'canceled') return 'red';
  if (value === 'in transit' || value === 'dispatched' || value === 'confirmed') return 'blue';
  if (value === 'ready for dispatch' || value === 'processing') return 'amber';
  return 'slate';
}

function numeric(value) {
  if (value === null || value === undefined || value === '') return null;
  const result = Number(value);
  return Number.isFinite(result) ? result : null;
}

function amount(value) {
  const result = numeric(value);
  return result === null ? '' : money(result);
}

function orderTotal(order) {
  return order?.totalAmount ?? order?.totalPrice ?? order?.total ?? order?.price;
}

function quantityText(order, t) {
  const quantity = order?.quantity ?? order?.qty ?? order?.orderedQuantity;
  if (quantity === null || quantity === undefined || quantity === '') return t('unavailable', {}, 'Unavailable');
  return `${quantity}${order?.unit ? ` ${order.unit}` : ''}`;
}

function normalizedPhone(value) {
  return String(value || '').replace(/\D/g, '').slice(-10);
}

function userMatchesParty(order, user, party) {
  if (!order || !user) return false;
  if (party === 'buyer' && (order.isBuyer === true || order.viewerRole === 'buyer')) return true;
  if (party === 'seller' && (order.isSeller === true || order.viewerRole === 'seller')) return true;

  const userIds = [user.id, user._id, user.uid, user.userId].filter(Boolean).map(String);
  const nested = order[party];
  const partyIds = [
    order[`${party}Id`],
    order[`${party}UserId`],
    nested?.id,
    nested?._id,
    nested?.userId,
  ].filter(Boolean).map(String);
  if (userIds.length && partyIds.some(id => userIds.includes(id))) return true;

  const phone = normalizedPhone(user.phone || user.mobileNumber || user.mobile);
  const partyPhone = normalizedPhone(order[`${party}Phone`] || nested?.phone || nested?.mobileNumber);
  return phone.length === 10 && partyPhone.length === 10 && phone === partyPhone;
}

function serverPermits(order, status) {
  const allowed = order?.allowedTransitions || order?.allowedStatuses;
  if (!Array.isArray(allowed)) return true;
  return allowed.some(entry => normalizedStatus(typeof entry === 'object' ? entry.status : entry) === normalizedStatus(status));
}

function sellerNextStatuses(order) {
  const transitions = {
    'order placed': ['Confirmed', 'Dispatched'],
    confirmed: ['Dispatched'],
    dispatched: ['In Transit'],
    'in transit': ['Delivered'],
  };
  return transitions[normalizedStatus(order?.status)] || [];
}

function actionLabel(status, t) {
  const labels = {
    Confirmed: ['confirm_order', 'Confirm order'],
    Dispatched: ['mark_dispatched', 'Mark dispatched'],
    'In Transit': ['mark_in_transit', 'Mark in transit'],
    Delivered: ['mark_delivered', 'Mark delivered'],
    Cancelled: ['cancel_order', 'Cancel order'],
  };
  const [key, fallback] = labels[status] || ['update_status', 'Update status'];
  return t(key, {}, fallback);
}

function orderActions(order, user, t, onStatus) {
  if (TERMINAL_STATUSES.has(normalizedStatus(order.status))) return [];
  const buyer = userMatchesParty(order, user, 'buyer');
  const seller = userMatchesParty(order, user, 'seller');
  const actions = [];
  const current = normalizedStatus(order.status);

  // Only the seller can advance fulfilment. Each button represents a legal
  // backend transition; this is deliberately not an arbitrary status selector.
  if (seller) {
    for (const next of sellerNextStatuses(order)) {
      if (!serverPermits(order, next)) continue;
      actions.push(button({
        text: actionLabel(next, t),
        iconName: next === 'Confirmed' || next === 'Delivered' ? 'fa-check' : 'fa-arrow-right',
        className: 'btn btn-primary',
        onClick: () => onStatus(order, next, false),
      }));
    }
  }

  // Buyers and sellers may cancel only while the backend still allows stock
  // to be restored safely. Buyers cannot advance shipment or delivery states.
  const canCancel = (buyer || seller) && ['order placed', 'confirmed'].includes(current);
  if (canCancel && serverPermits(order, 'Cancelled')) {
    actions.push(button({
      text: t('cancel_order', {}, 'Cancel order'),
      iconName: 'fa-ban',
      className: 'btn btn-danger',
      onClick: () => onStatus(order, 'Cancelled', true),
    }));
  }
  return actions;
}

function orderHistory(order) {
  const history = order?.statusHistory || order?.timeline || order?.history;
  return Array.isArray(history) ? history : [];
}

function historyTimeline(order, context, t) {
  const history = orderHistory(order);
  const language = context.user?.language || context.user?.lang || context.t?.language || 'en';
  if (!history.length) {
    return h('p', { className: 'text-sm text-slate-500', text: t('no_status_history', {}, 'No status history has been returned for this order.') });
  }
  return h('ol', { className: 'timeline order-timeline' }, history.map(entry => {
    const timestamp = entry?.timestamp || entry?.createdAt || entry?.date || entry?.updatedAt;
    const formatted = formatDate(timestamp, language);
    const actor = entry?.updatedBy?.name || entry?.actor?.name || entry?.actorName;
    return h('li', { className: 'timeline-item' },
      h('div', { className: 'timeline-content space-y-1' },
        h('div', { className: 'flex flex-wrap gap-2 items-center justify-between' },
          h('strong', { text: statusLabel(entry?.status, t) }),
          formatted ? h('time', { className: 'text-xs text-slate-500', text: formatted, attrs: { datetime: timestamp } }) : null,
        ),
        entry?.note ? h('p', { className: 'text-sm text-slate-600', text: entry.note }) : null,
        actor ? h('p', { className: 'text-xs text-slate-500', text: t('updated_by', { name: actor }, 'Updated by {name}') }) : null,
      ),
    );
  }));
}

function detailItem(label, value) {
  return h('div', { className: 'detail-item min-w-0' },
    h('dt', { className: 'detail-label text-xs font-semibold text-slate-500', text: label }),
    h('dd', { className: 'detail-value mt-1 break-words text-sm font-semibold text-slate-800', text: value || '—' }),
  );
}

function partyName(order, party, t) {
  const nested = order?.[party];
  return order?.[`${party}Name`] || nested?.name || t(party === 'buyer' ? 'buyer' : 'seller', {}, party === 'buyer' ? 'Buyer' : 'Seller');
}

function partyPhone(order, party, t) {
  const nested = order?.[party];
  const phone = order?.[`${party}Phone`] || nested?.phone || nested?.mobileNumber;
  return maskedPhone(phone) || t('phone_not_shared', {}, 'Phone not shared');
}

function orderDetails(order, context, t) {
  const language = context.user?.language || context.user?.lang || context.t?.language || 'en';
  const created = formatDate(order?.createdAt || order?.orderDate, language);
  const unitPrice = amount(order?.unitPrice ?? order?.rate);
  return h('div', { className: 'stack space-y-4' },
    h('div', { className: 'notice notice-warning', attrs: { role: 'note' } },
      icon('fa-flask'),
      h('div', {},
        h('strong', { text: t('demo_mode', {}, 'Development demo mode') }),
        h('p', { text: t('demo_notice', {}, 'Demo order confirmation — no online payment is collected.') }),
      ),
    ),
    h('dl', { className: 'detail-grid grid grid-cols-1 gap-4 sm:grid-cols-2' },
      detailItem(t('order_id', {}, 'Order ID'), order?.orderId || recordId(order)),
      detailItem(t('status', {}, 'Status'), statusLabel(order?.status, t)),
      detailItem(t('crop', {}, 'Crop / produce'), order?.item || order?.crop || order?.produce),
      detailItem(t('quantity', {}, 'Quantity'), quantityText(order, t)),
      detailItem(t('unit_price', {}, 'Unit price'), unitPrice ? `${unitPrice}${order?.unit ? ` / ${order.unit}` : ''}` : t('unavailable', {}, 'Unavailable')),
      detailItem(t('total_amount', {}, 'Total amount'), amount(orderTotal(order)) || t('unavailable', {}, 'Unavailable')),
      detailItem(t('order_type', {}, 'Order type'), order?.orderType || order?.type),
      detailItem(t('order_date', {}, 'Order date'), created || t('unavailable', {}, 'Unavailable')),
      detailItem(t('seller', {}, 'Seller'), `${partyName(order, 'seller', t)} · ${partyPhone(order, 'seller', t)}`),
      detailItem(t('buyer', {}, 'Buyer'), `${partyName(order, 'buyer', t)} · ${partyPhone(order, 'buyer', t)}`),
    ),
    order?.deliveryAddress ? h('div', { className: 'detail-address' },
      h('h4', { text: t('delivery_address', {}, 'Delivery address') }),
      h('p', { text: order.deliveryAddress }),
    ) : null,
    h('section', { className: 'stack-sm' },
      h('h3', { text: t('order_history', {}, 'Order status history') }),
      historyTimeline(order, context, t),
    ),
  );
}

function orderCard(order, context, t, onDetails, onStatus) {
  const id = order.orderId || recordId(order);
  const buyer = userMatchesParty(order, context.user, 'buyer');
  const seller = userMatchesParty(order, context.user, 'seller');
  const language = context.user?.language || context.user?.lang || context.t?.language || 'en';
  const created = formatDate(order.createdAt || order.orderDate, language);
  const actions = [
    button({ text: t('details', {}, 'Details'), iconName: 'fa-eye', onClick: () => onDetails(order) }),
    ...orderActions(order, context.user, t, onStatus),
  ];
  const party = seller
    ? t('selling', {}, 'Selling')
    : buyer ? t('buying', {}, 'Buying') : t('participant', {}, 'Participant');

  return card({
    className: 'order-card space-y-4',
    title: order.item || order.crop || order.produce || t('order', {}, 'Order'),
    subtitle: `${id || t('order', {}, 'Order')}${created ? ` · ${created}` : ''}`,
    actions: [badge(statusLabel(order.status, t), statusTone(order.status))],
    children: [
      h('div', { className: 'flex flex-wrap gap-2' },
        badge(party, seller ? 'blue' : 'green'),
        order.orderType || order.type ? badge(order.orderType || order.type, 'slate') : null,
        badge(t('demo_no_payment', {}, 'Demo · no online payment'), 'amber'),
      ),
      h('dl', { className: 'detail-grid grid grid-cols-1 gap-4 sm:grid-cols-2 order-summary' },
        detailItem(t('quantity', {}, 'Quantity'), quantityText(order, t)),
        detailItem(t('total_amount', {}, 'Total amount'), amount(orderTotal(order)) || t('unavailable', {}, 'Unavailable')),
        detailItem(buyer ? t('seller', {}, 'Seller') : t('buyer', {}, 'Buyer'), buyer ? partyName(order, 'seller', t) : partyName(order, 'buyer', t)),
      ),
      order.deliveryAddress ? h('p', { className: 'text-sm text-slate-600' }, icon('fa-location-dot'), ` ${order.deliveryAddress}`) : null,
      actions.length ? h('div', { className: 'card-actions flex flex-wrap gap-2' }, actions) : null,
    ],
  });
}

function responseData(payload) {
  const data = payload?.data;
  const orders = Array.isArray(payload)
    ? payload
    : payload?.orders || data?.orders || (Array.isArray(data) ? data : null) || payload?.items || data?.items || [];
  const meta = payload?.pagination || data?.pagination || payload?.meta || data?.meta || {};
  const page = Math.max(1, Number(meta.page ?? meta.currentPage ?? payload?.page) || 1);
  const limit = Math.max(1, Number(meta.limit ?? meta.pageSize ?? payload?.limit) || PAGE_SIZE);
  const totalValue = Number(meta.total ?? meta.totalItems ?? payload?.total);
  const total = Number.isFinite(totalValue) && totalValue >= 0 ? totalValue : null;
  const explicitPages = Number(meta.totalPages ?? meta.pages ?? payload?.totalPages);
  const hasPagination = explicitPages > 0 || total !== null || meta.hasNext !== undefined || payload?.hasNext !== undefined;
  const pages = explicitPages > 0
    ? explicitPages
    : total !== null
      ? Math.max(1, Math.ceil(total / limit))
      : (meta.hasNext === true || payload?.hasNext === true) ? page + 1 : 1;
  return { orders: Array.isArray(orders) ? orders : [], page, pages: hasPagination ? pages : 1, total };
}

function pager(state, t, onPage) {
  if (state.pages <= 1) return null;
  return h('nav', { className: 'pagination', attrs: { 'aria-label': t('orders_pagination', {}, 'Orders pagination') } },
    button({
      text: t('previous', {}, 'Previous'), iconName: 'fa-chevron-left', disabled: state.page <= 1,
      onClick: () => onPage(state.page - 1),
    }),
    h('span', { className: 'text-sm text-slate-600', text: t('page_of_pages', { page: state.page, pages: state.pages }, 'Page {page} of {pages}') }),
    button({
      text: t('next', {}, 'Next'), iconName: 'fa-chevron-right', disabled: state.page >= state.pages,
      onClick: () => onPage(state.page + 1),
    }),
  );
}

export default async function render(container, context = {}) {
  const t = makeTranslator(context);
  const state = { page: 1, pages: 1, total: null, filters: { status: '', orderType: '' } };
  let requestVersion = 0;
  let currentOrders = [];

  const results = h('div', { className: 'stack space-y-4', attrs: { 'aria-live': 'polite' } });
  const pageNav = h('div');
  const summary = h('p', { className: 'text-sm text-slate-500', attrs: { role: 'status' } });

  async function loadOrders() {
    const version = ++requestVersion;
    clear(results).append(loadingState(t));
    clear(pageNav);
    summary.textContent = '';
    try {
      const payload = await apiRequest(`/api/orders${queryString({
        page: state.page,
        limit: PAGE_SIZE,
        status: state.filters.status,
        orderType: state.filters.orderType,
      })}`);
      if (version !== requestVersion || !container.isConnected) return;
      const data = responseData(payload);
      currentOrders = data.orders;
      state.page = data.page;
      state.pages = data.pages;
      state.total = data.total;
      clear(results);
      summary.textContent = t('items_count', { count: data.total ?? data.orders.length }, '{count} items');
      if (!currentOrders.length) {
        const hasFilters = Boolean(state.filters.status || state.filters.orderType);
        results.append(emptyState({
          title: t('no_orders', {}, 'No orders found'),
          message: hasFilters
            ? t('no_orders_filters', {}, 'No orders match these filters. Clear the filters and try again.')
            : t('no_orders_message', {}, 'Orders you place or receive will appear here.'),
          iconName: 'fa-box-open',
          action: hasFilters ? button({
            text: t('clear_filters', {}, 'Clear filters'), iconName: 'fa-filter-circle-xmark',
            onClick: async () => {
              state.filters = { status: '', orderType: '' };
              state.page = 1;
              const form = container.querySelector('[data-order-filters]');
              form?.reset();
              await loadOrders();
            },
          }) : null,
        }));
      } else {
        results.append(h('div', { className: 'card-grid orders-grid' }, currentOrders.map(order => orderCard(
          order,
          context,
          t,
          openDetails,
          openStatusUpdate,
        ))));
      }
      const navigation = pager(state, t, async page => {
        if (page < 1 || page > state.pages || page === state.page) return;
        state.page = page;
        await loadOrders();
      });
      clear(pageNav);
      if (navigation) pageNav.append(navigation);
    } catch (error) {
      if (version !== requestVersion || error?.name === 'AbortError' || !container.isConnected) return;
      clear(results).append(loadError(t, errorText(error, t), loadOrders));
      clear(pageNav);
    }
  }

  async function openDetails(order) {
    const id = recordId(order);
    if (!id) {
      toast(t('order_id_missing', {}, 'This order has no usable identifier.'), 'error');
      return;
    }
    const modal = openModal({
      title: t('order_details_title', { id: order.orderId || id }, 'Order {id}'),
      content: loadingState(t, 1),
      wide: true,
    });
    async function loadDetail() {
      clear(modal.body).append(loadingState(t, 1));
      try {
        const payload = await apiRequest(`/api/orders/${encodeURIComponent(id)}`);
        const fresh = payload?.order || payload?.data?.order || payload?.data || order;
        clear(modal.body).append(orderDetails(fresh, context, t));
      } catch (error) {
        clear(modal.body).append(loadError(t, errorText(error, t), loadDetail));
      }
    }
    await loadDetail();
  }

  function openStatusUpdate(order, status, destructive) {
    const id = recordId(order);
    if (!id || !status) return;
    const errorHost = h('div');
    const noteField = field({
      label: t('status_note', {}, 'Note'),
      name: 'note',
      type: 'textarea',
      placeholder: t('status_note_placeholder', {}, 'Add a short note for the other party (optional)'),
      attrs: { maxlength: 500, rows: 3 },
    });
    const submit = button({
      text: destructive ? t('confirm_cancellation', {}, 'Confirm cancellation') : actionLabel(status, t),
      iconName: destructive ? 'fa-ban' : 'fa-check',
      className: destructive ? 'btn btn-danger' : 'btn btn-primary',
      type: 'submit',
    });
    const form = h('form', {
      className: 'stack space-y-4',
      on: {
        submit: async event => {
          event.preventDefault();
          submit.disabled = true;
          clear(errorHost);
          const note = String(new FormData(form).get('note') || '').trim();
          try {
            await apiRequest(`/api/orders/${encodeURIComponent(id)}/status`, {
              method: 'PATCH',
              body: { status, note },
            });
            closeModal();
            toast(t('status_updated', { status: statusLabel(status, t) }, 'Order status updated to {status}.'));
            await loadOrders();
          } catch (error) {
            errorHost.append(h('p', { className: 'form-error rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700', attrs: { role: 'alert' }, text: errorText(error, t) }));
            submit.disabled = false;
          }
        },
      },
    },
    h('p', { className: 'text-sm text-slate-600', text: t('status_update_fixed', { status: statusLabel(status, t) }, 'This will move the order to {status}.') }),
    noteField,
    errorHost,
    h('div', { className: 'form-actions' },
      button({ text: t('cancel', {}, 'Cancel'), onClick: () => closeModal() }),
      submit,
    ));

    openModal({
      title: destructive ? t('cancel_order', {}, 'Cancel order') : actionLabel(status, t),
      content: form,
    });
  }

  const filterForm = h('form', {
    className: 'panel filter-panel form-grid',
    dataset: { orderFilters: '' },
    on: {
      submit: async event => {
        event.preventDefault();
        const values = serializeForm(filterForm);
        state.filters = { status: values.status || '', orderType: values.orderType || '' };
        state.page = 1;
        await loadOrders();
      },
      reset: () => {
        state.filters = { status: '', orderType: '' };
        state.page = 1;
      },
    },
  },
  field({
    label: t('status', {}, 'Status'), name: 'status', value: '', options: [
      { value: '', label: t('all_statuses', {}, 'All statuses') },
      ...['Order Placed', 'Confirmed', 'Dispatched', 'In Transit', 'Delivered', 'Cancelled'].map(value => ({ value, label: statusLabel(value, t) })),
    ],
  }),
  field({
    label: t('order_type', {}, 'Order type'), name: 'orderType', value: '', options: [
      { value: '', label: t('all_order_types', {}, 'All order types') },
      { value: 'Local', label: t('local_order', {}, 'Local') },
      { value: 'Wholesale', label: t('wholesale_order', {}, 'Wholesale') },
    ],
  }),
  h('div', { className: 'form-actions' },
    button({ text: t('apply_filters', {}, 'Apply filters'), iconName: 'fa-filter', className: 'btn btn-primary', type: 'submit' }),
    button({ text: t('clear_filters', {}, 'Clear filters'), iconName: 'fa-filter-circle-xmark', onClick: async () => {
      filterForm.reset();
      await loadOrders();
    } }),
  ));

  clear(container).append(h('div', { className: 'page orders-page stack space-y-6' },
    h('header', { className: 'page-heading flex flex-wrap gap-3 items-center justify-between' },
      h('div', {},
        h('h1', { className: 'page-title', text: t('orders_title', {}, 'Orders') }),
        h('p', { className: 'page-subtitle', text: 'Track purchases, sales, delivery details and confirmed order status history.' }),
      ),
      button({ text: t('refresh', {}, 'Refresh'), iconName: 'fa-rotate', onClick: loadOrders }),
    ),
    h('div', { className: 'notice notice-warning', attrs: { role: 'note' } },
      icon('fa-flask'),
      h('div', {},
        h('strong', { text: t('demo_mode', {}, 'Development demo mode') }),
        h('p', { text: t('demo_notice', {}, 'Demo order confirmation — no online payment is collected.') }),
      ),
    ),
    filterForm,
    summary,
    results,
    pageNav,
  ));

  await loadOrders();
}
