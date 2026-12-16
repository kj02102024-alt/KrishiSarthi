import { apiRequest, formatDate, money, queryString } from '../api.js';
import { badge, button, clear, confirmDialog, emptyState, errorState, field, h, icon, isOwnedBy, numericFields, openModal, closeModal, pagination, recordId, serializeForm, skeleton, toast } from '../dom.js';

function normalize(demand) {
  return { ...demand, id: recordId(demand), location: demand.location || demand.deliveryLocation || '', notes: demand.notes || demand.requirements || '', targetRate: demand.targetRate ?? demand.maxBudget ?? null, quantity: Number(demand.quantity || 0) };
}

export default async function render(container, context) {
  const { t, user } = context;
  const state = { page: 1, pages: 1, demands: [], filters: {} };
  const results = h('div');
  const pager = h('div');
  const canCreate = ['Consumer', 'Trader'].includes(user.role);

  async function load() {
    clear(results).append(skeleton(3));
    try {
      const payload = await apiRequest(`/api/demands${queryString({ ...state.filters, page: state.page, limit: 9 })}`);
      state.demands = (payload.demands || []).map(normalize);
      state.page = payload.pagination?.page || state.page;
      state.pages = payload.pagination?.totalPages || payload.pagination?.pages || 1;
      clear(results);
      if (!state.demands.length) results.append(emptyState({ title: 'No open buyer demands', message: 'Buyers and traders can publish real crop requirements for farmers to answer.', iconName: 'fa-bullhorn', action: canCreate ? button({ text: t('post_demand'), className: 'btn btn-primary', onClick: () => openEditor() }) : null }));
      else results.append(h('div', { className: 'card-grid' }, state.demands.map(demandCard)));
      clear(pager).append(pagination({ page: state.page, pages: state.pages, onPage: page => { state.page = page; load(); } }));
    } catch (error) { clear(results).append(errorState({ message: error.message, onRetry: load })); }
  }

  function demandCard(demand) {
    const owner = isOwnedBy(demand, user);
    return h('article', { className: 'panel flex flex-col' },
      h('div', { className: 'flex items-start justify-between gap-3' },
        h('div', {}, h('h3', { className: 'panel-title', text: demand.crop }), h('p', { className: 'mt-1 text-xs text-slate-400', text: demand.location })),
        h('div', { className: 'flex gap-1' }, badge(demand.status, demand.status === 'Open' ? 'green' : 'slate'), owner ? badge('Yours', 'blue') : null),
      ),
      h('div', { className: 'my-5 grid grid-cols-2 gap-3 text-sm' },
        h('div', {}, h('p', { className: 'text-xs text-slate-400', text: 'Required quantity' }), h('strong', { text: `${demand.quantity} ${demand.unit}` })),
        h('div', {}, h('p', { className: 'text-xs text-slate-400', text: 'Target rate' }), h('strong', { text: demand.targetRate !== null ? `${money(demand.targetRate)} / ${demand.unit}` : 'Open to offers' })),
      ),
      demand.notes ? h('p', { className: 'mb-4 line-clamp-2 text-xs leading-5 text-slate-500', text: demand.notes }) : null,
      h('p', { className: 'text-xs text-slate-400', text: demand.deliveryDate ? `Expected ${formatDate(demand.deliveryDate, t.language).split(',')[0]}` : 'Delivery date flexible' }),
      h('div', { className: 'mt-auto flex flex-wrap gap-2 pt-5' },
        button({ text: t('details'), iconName: 'fa-eye', onClick: () => openDetails(demand) }),
        button({ text: t('demand_matches'), iconName: 'fa-link', onClick: () => openMatches(demand) }),
        user.role === 'Farmer' && !owner && demand.status === 'Open' ? button({ text: 'Respond', iconName: 'fa-reply', className: 'btn btn-primary', onClick: () => openResponse(demand) }) : null,
        owner ? button({ text: t('edit'), iconName: 'fa-pen', onClick: () => openEditor(demand) }) : null,
        owner ? button({ iconName: 'fa-trash', className: 'btn btn-icon btn-danger', ariaLabel: `${t('delete')} ${demand.crop}`, onClick: () => remove(demand) }) : null,
      ),
    );
  }

  async function openDetails(demand) {
    const body = h('div', {}, skeleton(1));
    const modal = openModal({ title: `${demand.crop} demand`, content: body, wide: true });
    let responses = [];
    try {
      const payload = await apiRequest(`/api/demands/${demand.id}/responses`);
      responses = payload.responses || [];
    } catch (error) {
      if (![401, 403].includes(error.status)) { clear(body).append(errorState({ message: error.message, onRetry: () => { closeModal(); openDetails(demand); } })); return; }
    }
    const responseContent = responses.length ? h('div', { className: 'data-list' }, responses.map(response => responseCard(demand, response, modal))) : h('p', { className: 'text-sm text-slate-400', text: 'No visible responses yet. Responses are private to the buyer and responding farmer.' });
    clear(body).append(h('div', { className: 'space-y-5' },
      h('dl', { className: 'grid grid-cols-2 gap-4 text-sm' },
        h('div', {}, h('dt', { className: 'text-slate-400', text: t('quantity') }), h('dd', { className: 'font-bold', text: `${demand.quantity} ${demand.unit}` })),
        h('div', {}, h('dt', { className: 'text-slate-400', text: 'Target rate' }), h('dd', { className: 'font-bold', text: demand.targetRate !== null ? money(demand.targetRate) : 'Open to offers' })),
        h('div', {}, h('dt', { className: 'text-slate-400', text: t('delivery_address') }), h('dd', { className: 'font-bold', text: demand.location })),
        h('div', {}, h('dt', { className: 'text-slate-400', text: t('delivery_date') }), h('dd', { className: 'font-bold', text: demand.deliveryDate ? formatDate(demand.deliveryDate, t.language) : 'Flexible' })),
      ),
      demand.notes ? h('p', { className: 'rounded-2xl bg-slate-50 p-4 text-sm leading-6', text: demand.notes }) : null,
      h('section', {}, h('h3', { className: 'mb-3 font-bold text-forest-900', text: 'Supply responses' }), responseContent),
    ));
  }

  function responseCard(demand, response, modal) {
    const owner = isOwnedBy(demand, user);
    const mine = String(response.farmerId || response.farmer) === String(user.id || user._id);
    async function setStatus(status) {
      try {
        await apiRequest(`/api/demands/${demand.id}/responses/${response.id || response._id}`, { method: 'PATCH', body: { status } });
        closeModal(); toast(`Response ${status.toLowerCase()}.`); await load();
      } catch (error) { toast(error.message, 'error'); }
    }
    return h('div', { className: 'data-list-item' },
      h('div', {}, h('strong', { text: response.farmerName || 'Farmer' }), h('p', { text: `${response.quantity} ${demand.unit} at ${money(response.proposedRate)} / ${demand.unit}` }), response.notes ? h('p', { text: response.notes }) : null),
      h('div', { className: 'flex flex-wrap gap-2' }, badge(response.status, response.status === 'Accepted' ? 'green' : 'slate'),
        owner && response.status === 'Pending' ? button({ text: 'Accept', className: 'btn btn-primary', onClick: () => setStatus('Accepted') }) : null,
        owner && response.status === 'Pending' ? button({ text: 'Reject', className: 'btn btn-danger', onClick: () => setStatus('Rejected') }) : null,
        mine && response.status === 'Pending' ? button({ text: 'Withdraw', onClick: () => setStatus('Withdrawn') }) : null,
      ),
    );
  }

  function openEditor(demand = null) {
    const editing = Boolean(demand);
    const voice = (input, buttonElement) => context.voice(input, buttonElement);
    const form = h('form', { className: 'form-grid' },
      field({ label: 'Required crop', name: 'crop', value: demand?.crop || '', required: true, onVoice: voice }),
      field({ label: t('quantity'), name: 'quantity', type: 'number', value: demand?.quantity || '', min: 0.01, step: '0.01', required: true }),
      field({ label: 'Unit', name: 'unit', value: demand?.unit || 'Quintal', options: ['Quintal', 'Kg', 'Tonne'], required: true }),
      field({ label: 'Target rate / maximum budget per unit (₹)', name: 'targetRate', type: 'number', value: demand?.targetRate ?? '', min: 0, step: '0.01' }),
      field({ label: t('delivery_address'), name: 'deliveryLocation', value: demand?.location || user.location || '', required: true, onVoice: voice }),
      field({ label: t('delivery_date'), name: 'deliveryDate', type: 'date', value: demand?.deliveryDate ? String(demand.deliveryDate).slice(0, 10) : '' }),
      field({ label: t('requirements'), name: 'requirements', type: 'textarea', value: demand?.notes || '', className: 'md:col-span-2', onVoice: voice, attrs: { maxlength: 2000 } }),
      h('div', { className: 'form-actions' }, button({ text: t('cancel'), onClick: () => closeModal() }), button({ text: editing ? t('save') : t('create'), className: 'btn btn-primary', type: 'submit' })),
    );
    openModal({ title: editing ? `Edit ${demand.crop} demand` : t('post_demand'), content: form, wide: true });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const submit = form.querySelector('[type=submit]'); submit.disabled = true;
      try {
        const values = numericFields(serializeForm(form), ['quantity', 'targetRate']);
        if (!(values.quantity > 0)) throw new Error('Enter a positive required quantity.');
        const body = { crop: values.crop, quantity: values.quantity, unit: values.unit, targetRate: values.targetRate, location: values.deliveryLocation, deliveryDate: values.deliveryDate, notes: values.requirements || '' };
        await apiRequest(editing ? `/api/demands/${demand.id}` : '/api/demands', { method: editing ? 'PATCH' : 'POST', body });
        closeModal(); toast(editing ? 'Demand updated.' : 'Buyer demand published.'); await load();
      } catch (error) { toast(error.message, 'error'); submit.disabled = false; }
    });
  }

  function openResponse(demand) {
    const form = h('form', { className: 'form-grid' },
      h('p', { className: 'text-sm text-slate-600 md:col-span-2', text: `Respond to ${demand.crop}: ${demand.quantity} ${demand.unit} for ${demand.location}.` }),
      field({ label: `Available quantity (${demand.unit})`, name: 'quantity', type: 'number', min: 0.01, step: '0.01', required: true }),
      field({ label: `${t('proposed_rate')} (₹)`, name: 'proposedRate', type: 'number', min: 0.01, step: '0.01', required: true }),
      field({ label: 'Notes for the buyer', name: 'notes', type: 'textarea', className: 'md:col-span-2', onVoice: (input, buttonElement) => context.voice(input, buttonElement) }),
      h('div', { className: 'form-actions' }, button({ text: t('cancel'), onClick: () => closeModal() }), button({ text: 'Send response', className: 'btn btn-primary', type: 'submit' })),
    );
    openModal({ title: t('respond_demand'), content: form });
    form.addEventListener('submit', async event => {
      event.preventDefault(); const submit = form.querySelector('[type=submit]'); submit.disabled = true;
      try {
        const body = numericFields(serializeForm(form), ['quantity', 'proposedRate']);
        if (!(body.quantity > 0) || !(body.proposedRate > 0)) throw new Error('Quantity and rate must be greater than zero.');
        await apiRequest(`/api/demands/${demand.id}/responses`, { method: 'POST', body });
        closeModal(); toast('Your supply response was saved for the buyer.'); await load();
      } catch (error) { toast(error.message, 'error'); submit.disabled = false; }
    });
  }

  async function openMatches(demand) {
    const body = h('div', {}, skeleton(2));
    openModal({ title: t('demand_matches'), content: body, wide: true });
    try {
      const payload = await apiRequest(`/api/demands/${demand.id}/matches`);
      const matches = payload.matches || [];
      clear(body);
      if (!matches.length) { body.append(emptyState({ title: 'No compatible supply found', message: 'Matching uses crop, quantity, target rate and exact location compatibility. No AI-generated matches are invented.' })); return; }
      body.append(h('div', { className: 'space-y-3' }, matches.map(match => {
        const listing = match.listing || match.lot || {};
        return h('article', { className: 'rounded-2xl border border-slate-200 p-4' },
          h('div', { className: 'flex justify-between gap-3' }, h('strong', { text: listing.item || listing.crop }), badge(`${match.score}%`, match.score >= 80 ? 'green' : 'amber')),
          h('p', { className: 'mt-2 text-sm text-slate-600', text: `${listing.quantity} ${listing.unit} · ${money(listing.unitPrice)} / ${listing.unit} · ${listing.location}` }),
          h('p', { className: 'mt-2 text-xs text-forest-700', text: `Matched on: ${(match.matchedOn || []).join(', ') || 'crop'}` }),
        );
      })));
    } catch (error) { clear(body).append(errorState({ message: error.message, onRetry: () => openMatches(demand) })); }
  }

  async function remove(demand) {
    if (!await confirmDialog({ title: `Delete ${demand.crop} demand`, message: 'This also removes responses associated with the demand.', confirmText: t('delete'), destructive: true })) return;
    try { await apiRequest(`/api/demands/${demand.id}`, { method: 'DELETE' }); toast('Demand deleted.'); await load(); }
    catch (error) { toast(error.message, 'error'); }
  }

  const filters = h('form', { className: 'filter-bar', on: { submit: event => { event.preventDefault(); state.filters = serializeForm(filters); state.page = 1; load(); } } },
    field({ label: 'Crop', name: 'crop', placeholder: 'Required crop' }),
    field({ label: t('location'), name: 'location', placeholder: 'Delivery location' }),
    field({ label: t('status'), name: 'status', value: 'Open', options: ['Open', 'Fulfilled', 'Closed', 'Cancelled'] }),
    h('div', { className: 'filter-actions' }, button({ text: t('apply_filters'), className: 'btn btn-primary', type: 'submit' }), button({ text: t('clear_filters'), onClick: () => { filters.reset(); state.filters = {}; state.page = 1; load(); } })),
  );
  clear(container).append(h('div', {},
    h('header', { className: 'page-heading' }, h('div', {}, h('h1', { className: 'page-title', text: t('buyer_demands_title') }), h('p', { className: 'page-subtitle', text: 'A reverse marketplace where real crop requirements meet transparent supply offers.' })), canCreate ? button({ text: t('post_demand'), iconName: 'fa-plus', className: 'btn btn-primary', onClick: () => openEditor() }) : null),
    filters, results, pager,
  ));
  await load();
}
