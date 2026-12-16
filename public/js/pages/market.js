import { apiRequest, formatDate, money, queryString } from '../api.js';
import { badge, button, clear, confirmDialog, emptyState, errorState, field, h, icon, isOwnedBy, numericFields, openModal, closeModal, pagination, recordId, safeImageUrl, serializeForm, skeleton, toast } from '../dom.js';

const IMAGES = {
  local: 'https://images.unsplash.com/photo-1542838132-92c53300491e?q=80&w=900&auto=format&fit=crop',
  wholesale: 'https://images.unsplash.com/photo-1574323347407-f5e1ad6d020b?q=80&w=900&auto=format&fit=crop',
};

function normalize(record, kind) {
  return { ...record, id: recordId(record), name: kind === 'local' ? record.item || record.crop : record.crop || record.item, sellerName: record.farmerName || record.seller?.name || 'Seller', unit: record.unit || (kind === 'wholesale' ? 'Quintal' : 'Kg'), unitPrice: Number(record.unitPrice ?? record.price ?? 0), quantity: Number(record.quantity ?? 0) };
}

async function renderMarket(container, context, kind) {
  const { t, user } = context;
  const wholesale = kind === 'wholesale';
  const endpoint = wholesale ? '/api/wholesale' : '/api/local-market';
  const resultKey = wholesale ? 'lots' : 'listings';
  const singular = wholesale ? 'lot' : 'listing';
  const state = { page: 1, pages: 1, items: [], filters: {} };
  const results = h('div');
  const pageHost = h('div');
  const createAllowed = user.role === 'Farmer' || (wholesale && user.role === 'Trader');

  async function load() {
    clear(results).append(skeleton(3));
    clear(pageHost);
    try {
      const payload = await apiRequest(`${endpoint}${queryString({ ...state.filters, page: state.page, limit: 9 })}`);
      state.items = (payload[resultKey] || []).map(item => normalize(item, kind));
      const meta = payload.pagination || {};
      state.page = meta.page || state.page;
      state.pages = meta.totalPages || meta.pages || 1;
      clear(results);
      if (!state.items.length) {
        results.append(emptyState({ title: wholesale ? 'No wholesale lots found' : 'No produce listings found', message: 'Try different filters or create the first available record.', iconName: wholesale ? 'fa-warehouse' : 'fa-basket-shopping', action: createAllowed ? button({ text: wholesale ? t('post_wholesale') : t('post_produce'), iconName: 'fa-plus', className: 'btn btn-primary', onClick: () => openEditor() }) : null }));
      } else {
        results.append(h('div', { className: 'card-grid' }, state.items.map(item => marketCard(item))));
      }
      clear(pageHost).append(pagination({ page: state.page, pages: state.pages, onPage: page => { state.page = page; load(); } }));
    } catch (error) {
      clear(results).append(errorState({ message: error.message, onRetry: load }));
    }
  }

  function details(item) {
    const content = h('div', { className: 'space-y-5' },
      h('img', { src: safeImageUrl(item.imageUrl) || IMAGES[kind], alt: item.name, className: 'h-52 w-full rounded-2xl object-cover' }),
      h('div', { className: 'flex flex-wrap gap-2' }, badge(item.availability || 'Available', item.availability === 'Available' ? 'green' : 'slate'), item.isDemo || item.source === 'demo-seed' ? badge('Demo', 'amber') : null),
      item.description ? h('p', { className: 'text-sm leading-6 text-slate-600', text: item.description }) : null,
      h('dl', { className: 'grid grid-cols-2 gap-4 text-sm' },
        h('div', {}, h('dt', { className: 'text-slate-400', text: t('available_quantity') }), h('dd', { className: 'mt-1 font-bold', text: `${item.quantity} ${item.unit}` })),
        h('div', {}, h('dt', { className: 'text-slate-400', text: t('unit_price') }), h('dd', { className: 'mt-1 font-bold', text: `${money(item.unitPrice)} / ${item.unit}` })),
        h('div', {}, h('dt', { className: 'text-slate-400', text: t('location') }), h('dd', { className: 'mt-1 font-bold', text: item.location || '—' })),
        h('div', {}, h('dt', { className: 'text-slate-400', text: 'Seller' }), h('dd', { className: 'mt-1 font-bold', text: item.sellerName })),
        wholesale ? h('div', {}, h('dt', { className: 'text-slate-400', text: 'Collection hub' }), h('dd', { className: 'mt-1 font-bold', text: item.hub || '—' })) : null,
        wholesale ? h('div', {}, h('dt', { className: 'text-slate-400', text: 'Harvest / availability' }), h('dd', { className: 'mt-1 font-bold', text: item.harvestDate ? formatDate(item.harvestDate, context.t.language).split(',')[0] : '—' })) : null,
      ),
      h('p', { className: 'text-xs text-slate-400', text: `Listed ${formatDate(item.createdAt, context.t.language) || '—'}` }),
    );
    const actions = [];
    if (!isOwnedBy(item, user) && item.availability === 'Available') actions.push(button({ text: t('place_order'), iconName: 'fa-bag-shopping', className: 'btn btn-primary', onClick: () => openPurchase(item) }));
    if (isOwnedBy(item, user)) actions.push(button({ text: t('edit'), iconName: 'fa-pen', onClick: () => openEditor(item) }));
    openModal({ title: item.name, content, actions, wide: true });
  }

  function marketCard(item) {
    const owner = isOwnedBy(item, user);
    return h('article', { className: 'market-card' },
      h('img', { src: safeImageUrl(item.imageUrl) || IMAGES[kind], alt: item.name, className: 'market-image', attrs: { loading: 'lazy' } }),
      h('div', { className: 'market-body' },
        h('div', { className: 'flex items-start justify-between gap-3' },
          h('div', {}, h('h3', { className: 'market-title', text: item.name }), h('p', { className: 'mt-1 text-xs text-slate-400', text: item.sellerName })),
          h('div', { className: 'flex flex-col items-end gap-1' }, item.isDemo || item.source === 'demo-seed' ? badge('Demo', 'amber') : null, owner ? badge('Yours', 'green') : null),
        ),
        h('p', { className: 'market-price', text: money(item.unitPrice) }, h('span', { className: 'text-xs font-medium text-slate-400', text: ` / ${item.unit}` })),
        h('div', { className: 'market-meta' },
          h('p', {}, icon('fa-box'), `${item.quantity} ${item.unit} available`),
          h('p', {}, icon('fa-location-dot'), item.location || '—'),
          wholesale ? h('p', {}, icon('fa-warehouse'), item.hub || 'Collection hub not supplied') : null,
          h('p', {}, icon('fa-calendar'), formatDate(item.createdAt, context.t.language) || '—'),
        ),
        h('div', { className: 'market-actions' },
          button({ text: t('details'), iconName: 'fa-eye', onClick: () => details(item) }),
          !owner && item.availability === 'Available' ? button({ text: 'Buy', iconName: 'fa-bag-shopping', className: 'btn btn-primary', onClick: () => openPurchase(item) }) : null,
          owner ? button({ text: t('edit'), iconName: 'fa-pen', onClick: () => openEditor(item) }) : null,
          owner ? button({ iconName: 'fa-trash', className: 'btn btn-icon btn-danger', ariaLabel: `${t('delete')} ${item.name}`, onClick: () => remove(item) }) : null,
        ),
      ),
    );
  }

  function openEditor(item = null) {
    const editing = Boolean(item);
    const voice = (input, buttonElement) => context.voice(input, buttonElement);
    const form = h('form', { className: 'form-grid' },
      field({ label: wholesale ? 'Crop name' : 'Produce name', name: wholesale ? 'crop' : 'item', value: item?.name || '', required: true, onVoice: voice }),
      field({ label: t('location'), name: 'location', value: item?.location || user.location || '', required: true, onVoice: voice }),
      field({ label: t('quantity'), name: 'quantity', type: 'number', value: item?.quantity ?? '', min: 0.01, step: '0.01', required: true }),
      field({ label: 'Unit', name: 'unit', value: item?.unit || (wholesale ? 'Quintal' : 'Kg'), options: wholesale ? ['Quintal'] : ['Kg', 'Quintal', 'Tonne', 'Piece', 'Litre'], required: true }),
      field({ label: `${t('unit_price')} (₹)`, name: 'unitPrice', type: 'number', value: item?.unitPrice ?? '', min: 0, step: '0.01', required: true }),
      wholesale ? field({ label: 'Mandi / collection hub', name: 'hub', value: item?.hub || '', required: true, onVoice: voice }) : field({ label: t('status'), name: 'availability', value: item?.availability || 'Available', options: ['Available', 'Sold Out', 'Inactive'] }),
      wholesale ? field({ label: 'Harvest / availability date', name: 'harvestDate', type: 'date', value: item?.harvestDate ? String(item.harvestDate).slice(0, 10) : '' }) : null,
      wholesale ? field({ label: t('status'), name: 'availability', value: item?.availability || 'Available', options: ['Available', 'Sold Out', 'Inactive'] }) : null,
      field({ label: 'Produce image URL (HTTPS, optional)', name: 'imageUrl', type: 'url', value: item?.imageUrl || '', placeholder: 'https://images.unsplash.com/…', className: 'md:col-span-2' }),
      field({ label: 'Description', name: 'description', type: 'textarea', value: item?.description || '', className: 'md:col-span-2', onVoice: voice, attrs: { maxlength: 2000 } }),
      h('div', { className: 'form-actions' }, button({ text: t('cancel'), onClick: () => closeModal() }), button({ text: editing ? t('save') : t('create'), iconName: 'fa-floppy-disk', className: 'btn btn-primary', type: 'submit' })),
    );
    openModal({ title: editing ? `Edit ${item.name}` : wholesale ? t('post_wholesale') : t('post_produce'), content: form, wide: true });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const submit = form.querySelector('[type=submit]');
      submit.disabled = true;
      try {
        const values = numericFields(serializeForm(form), ['quantity', 'unitPrice']);
        if (!(values.quantity > 0) || !(values.unitPrice >= 0)) throw new Error('Enter a positive quantity and a valid price.');
        if (values.imageUrl && !safeImageUrl(values.imageUrl)) throw new Error('Image URL must use HTTPS.');
        const body = { ...values, price: values.unitPrice };
        const payload = await apiRequest(editing ? `${endpoint}/${item.id}` : endpoint, { method: editing ? 'PATCH' : 'POST', body });
        if (!payload[singular]) throw new Error('The server did not return the saved record.');
        closeModal();
        toast(editing ? 'Listing updated.' : 'Listing published.');
        await load();
      } catch (error) { toast(error.message, 'error'); submit.disabled = false; }
    });
  }

  function openPurchase(item) {
    const quantityField = field({ label: `${t('quantity')} (${item.unit})`, name: 'quantity', type: 'number', value: 1, min: 0.01, max: item.quantity, step: '0.01', required: true });
    const addressField = field({ label: t('delivery_address'), name: 'deliveryAddress', type: 'textarea', value: user.location || '', required: true, className: 'md:col-span-2', onVoice: (input, buttonElement) => context.voice(input, buttonElement) });
    const total = h('strong', { className: 'text-xl text-forest-800' });
    const updateTotal = form => { const quantity = Number(new FormData(form).get('quantity')) || 0; total.textContent = money(quantity * item.unitPrice); };
    const form = h('form', { className: 'form-grid', on: { input: event => updateTotal(event.currentTarget) } },
      h('div', { className: 'notice notice-warning md:col-span-2' }, icon('fa-flask'), h('p', { text: t('demo_notice') })),
      h('div', { className: 'rounded-2xl bg-forest-50 p-4 md:col-span-2' }, h('strong', { text: `${item.name} · ${item.sellerName}` }), h('p', { className: 'mt-1 text-sm text-slate-500', text: `${money(item.unitPrice)} / ${item.unit}` })),
      quantityField, addressField,
      h('div', { className: 'flex items-center justify-between rounded-2xl bg-slate-50 p-4 md:col-span-2' }, h('span', { text: t('total_amount') }), total),
      h('div', { className: 'form-actions' }, button({ text: t('cancel'), onClick: () => closeModal() }), button({ text: t('place_order'), iconName: 'fa-check', className: 'btn btn-primary', type: 'submit' })),
    );
    updateTotal(form);
    openModal({ title: t('order_confirmation'), content: form, wide: true });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const submit = form.querySelector('[type=submit]'); submit.disabled = true;
      try {
        const values = numericFields(serializeForm(form), ['quantity']);
        if (!(values.quantity > 0) || values.quantity > item.quantity) throw new Error(`Enter a quantity between 0 and ${item.quantity}.`);
        const payload = await apiRequest('/api/orders', { method: 'POST', body: { listingId: item.id, orderType: wholesale ? 'Wholesale' : 'Local', quantity: values.quantity, deliveryAddress: values.deliveryAddress } });
        closeModal();
        toast(`Demo order ${payload.order?.orderId || ''} confirmed. No payment was collected.`);
        context.navigate('orders');
      } catch (error) { toast(error.message, 'error'); submit.disabled = false; }
    });
  }

  async function remove(item) {
    if (!await confirmDialog({ title: `${t('delete')} ${item.name}`, message: 'This removes the listing from the marketplace. Existing orders retain their snapshots.', confirmText: t('delete'), destructive: true })) return;
    try { await apiRequest(`${endpoint}/${item.id}`, { method: 'DELETE' }); toast('Listing deleted.'); await load(); }
    catch (error) { toast(error.message, 'error'); }
  }

  const filterForm = h('form', { className: 'filter-bar', on: { submit: event => { event.preventDefault(); state.filters = serializeForm(filterForm); state.page = 1; load(); } } },
    field({ label: t('search'), name: 'search', placeholder: 'Crop or produce' }),
    field({ label: t('location'), name: 'location', placeholder: 'Location' }),
    field({ label: 'Min ₹', name: 'minPrice', type: 'number', min: 0, placeholder: 'Min price' }),
    field({ label: 'Max ₹', name: 'maxPrice', type: 'number', min: 0, placeholder: 'Max price' }),
    field({ label: 'Sort', name: 'sort', value: 'newest', options: [{ value: 'newest', label: 'Newest' }, { value: 'price_asc', label: 'Price: low to high' }, { value: 'price_desc', label: 'Price: high to low' }, { value: 'quantity_desc', label: 'Quantity' }] }),
    h('div', { className: 'filter-actions' }, button({ text: t('apply_filters'), className: 'btn btn-primary', type: 'submit' }), button({ iconName: 'fa-filter-circle-xmark', className: 'btn btn-icon', ariaLabel: t('clear_filters'), onClick: () => { filterForm.reset(); state.filters = {}; state.page = 1; load(); } })),
  );
  clear(container).append(h('div', {},
    h('header', { className: 'page-heading' }, h('div', {}, h('h1', { className: 'page-title', text: wholesale ? t('wholesale_title') : t('local_market_title') }), h('p', { className: 'page-subtitle', text: wholesale ? 'Bulk crop lots with clear quantities, rates and collection hubs.' : 'Fresh local produce directly from farmers.' })), createAllowed ? button({ text: wholesale ? t('post_wholesale') : t('post_produce'), iconName: 'fa-plus', className: 'btn btn-primary', onClick: () => openEditor() }) : null),
    filterForm, results, pageHost,
  ));
  await load();
}

export async function renderLocalMarket(container, context) { return renderMarket(container, context, 'local'); }
export async function renderWholesale(container, context) { return renderMarket(container, context, 'wholesale'); }
export default renderLocalMarket;
