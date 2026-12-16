import { apiRequest, formatDate, money, queryString } from '../api.js';
import { badge, button, clear, confirmDialog, emptyState, errorState, field, h, icon, isOwnedBy, numericFields, openModal, closeModal, pagination, progressBar, recordId, serializeForm, skeleton, statusKey, toast } from '../dom.js';

const NEXT = { Scheduled: 'Loading Cargo', 'Loading Cargo': 'Ready for Dispatch', 'Ready for Dispatch': 'In Transit', 'In Transit': 'Delivered' };
function normalize(batch) { return { ...batch, id: recordId(batch), capacity: Number(batch.capacity || 0), pooledQuantity: Number(batch.pooledQuantity ?? batch.filled ?? 0), remainingCapacity: Number(batch.remainingCapacity ?? Math.max(0, batch.capacity - (batch.pooledQuantity ?? batch.filled ?? 0))), cost: Number(batch.cost ?? batch.costPerQuintal ?? 0) }; }

export default async function render(container, context) {
  const { t, user } = context;
  const state = { page: 1, pages: 1, batches: [], participants: [], filters: {} };
  const results = h('div');
  const pager = h('div');
  const mine = h('div');
  const canCreateRoute = ['Farmer', 'Trader'].includes(user.role);

  async function load() {
    clear(results).append(skeleton(3));
    clear(mine).append(skeleton(1));
    const batchesRequest = apiRequest(`/api/logistics/batches${queryString({ ...state.filters, page: state.page, limit: 9 })}`);
    const mineRequest = apiRequest('/api/logistics/participations/mine');
    const [batchResult, mineResult] = await Promise.allSettled([batchesRequest, mineRequest]);
    if (batchResult.status === 'fulfilled') {
      const payload = batchResult.value;
      state.batches = (payload.batches || []).map(normalize);
      state.page = payload.pagination?.page || state.page;
      state.pages = payload.pagination?.totalPages || payload.pagination?.pages || 1;
      clear(results);
      if (!state.batches.length) results.append(emptyState({ title: 'No logistics batches found', message: 'Create a route with real carrier details or adjust the filters.', iconName: 'fa-truck-fast', action: canCreateRoute ? button({ text: t('create_route'), className: 'btn btn-primary', onClick: openCreate }) : null }));
      else results.append(h('div', { className: 'card-grid' }, state.batches.map(batchCard)));
      clear(pager).append(pagination({ page: state.page, pages: state.pages, onPage: page => { state.page = page; load(); } }));
    } else clear(results).append(errorState({ message: batchResult.reason.message, onRetry: load }));
    clear(mine);
    if (mineResult.status === 'fulfilled') {
      state.participants = mineResult.value.participants || [];
      mine.append(participationPanel());
    } else mine.append(errorState({ message: mineResult.reason.message, onRetry: load }));
  }

  function batchCard(batch) {
    const open = user.role === 'Farmer' && ['Scheduled', 'Loading Cargo', 'Ready for Dispatch'].includes(batch.status) && batch.remainingCapacity > 0;
    const owner = isOwnedBy(batch, user);
    return h('article', { className: 'panel flex flex-col' },
      h('div', { className: 'flex items-start justify-between gap-2' },
        h('div', {}, h('p', { className: 'text-[10px] font-bold text-forest-500', text: batch.batchId || batch.id }), h('h3', { className: 'mt-1 panel-title', text: `${batch.origin} → ${batch.destination}` })),
        h('div', { className: 'flex gap-1' }, batch.isDemo ? badge('Demo', 'amber') : null, badge(t(statusKey(batch.status), {}, batch.status), batch.status === 'Cancelled' ? 'red' : batch.status === 'Delivered' ? 'green' : 'blue')),
      ),
      h('div', { className: 'my-4' }, progressBar(batch.pooledQuantity, batch.capacity, `${batch.pooledQuantity} / ${batch.capacity} Quintal pooled`)),
      h('div', { className: 'grid grid-cols-2 gap-3 text-xs text-slate-500' },
        h('p', {}, icon('fa-truck'), ` ${batch.vehicleType || '—'}`),
        h('p', {}, icon('fa-user'), ` ${batch.carrier || 'Carrier not supplied'}`),
        h('p', {}, icon('fa-boxes-stacked'), ` ${batch.remainingCapacity} Quintal remaining`),
        h('p', {}, icon('fa-indian-rupee-sign'), ` ${money(batch.cost)} / Quintal`),
        h('p', {}, icon('fa-calendar'), ` ${formatDate(batch.schedule, t.language) || '—'}`),
        batch.estimatedArrival ? h('p', {}, icon('fa-flag-checkered'), ` ${formatDate(batch.estimatedArrival, t.language)}`) : null,
      ),
      batch.comparisonCost !== null && batch.comparisonCost !== undefined ? h('p', { className: 'mt-3 text-[11px] text-slate-400', text: `Estimated difference vs supplied comparison: ${money(Number(batch.comparisonCost) - batch.cost)} / Quintal. Not a guarantee.` }) : null,
      h('div', { className: 'mt-auto flex flex-wrap gap-2 pt-5' },
        button({ text: t('details'), iconName: 'fa-eye', onClick: () => openDetails(batch) }),
        open ? button({ text: t('join_route'), iconName: 'fa-plus', className: 'btn btn-primary', onClick: () => openJoin(batch) }) : null,
        owner && NEXT[batch.status] ? button({ text: NEXT[batch.status], iconName: 'fa-arrow-right', onClick: () => updateStatus(batch, NEXT[batch.status]) }) : null,
        owner && ['Scheduled', 'Loading Cargo'].includes(batch.status) ? button({ text: t('cancel'), className: 'btn btn-danger', onClick: () => cancelRoute(batch) }) : null,
      ),
    );
  }

  function openCreate() {
    const voice = (input, buttonElement) => context.voice(input, buttonElement);
    const form = h('form', { className: 'form-grid' },
      h('div', { className: 'notice notice-info md:col-span-2' }, icon('fa-circle-info'), h('p', { text: 'Enter only carrier and schedule details you have confirmed. KrishiSarthi does not verify carrier availability or provide live GPS.' })),
      field({ label: t('route_origin'), name: 'origin', value: user.location || '', required: true, onVoice: voice }),
      field({ label: t('route_destination'), name: 'destination', required: true, onVoice: voice }),
      field({ label: t('vehicle_type'), name: 'vehicleType', value: 'Truck', required: true }),
      field({ label: t('carrier_info'), name: 'carrier', required: true, onVoice: voice, help: 'Carrier name and vehicle registration where available.' }),
      field({ label: t('carrier_contact'), name: 'contact', help: 'Optional driver/contact. Visible only on route details to authorized viewers.' }),
      field({ label: `${t('capacity')} (Quintal)`, name: 'capacity', type: 'number', min: 0.01, step: '0.01', required: true }),
      field({ label: `${t('cost_per_quintal')} (₹)`, name: 'cost', type: 'number', min: 0, step: '0.01', required: true }),
      field({ label: 'Comparison cost per Quintal (optional ₹)', name: 'comparisonCost', type: 'number', min: 0, step: '0.01' }),
      field({ label: t('departure_schedule'), name: 'schedule', type: 'datetime-local', required: true }),
      field({ label: t('estimated_arrival'), name: 'estimatedArrival', type: 'datetime-local' }),
      h('div', { className: 'form-actions' }, button({ text: t('cancel'), onClick: () => closeModal() }), button({ text: t('create_route'), className: 'btn btn-primary', type: 'submit' })),
    );
    openModal({ title: t('create_route'), content: form, wide: true });
    form.addEventListener('submit', async event => {
      event.preventDefault(); const submit = form.querySelector('[type=submit]'); submit.disabled = true;
      try {
        const body = numericFields(serializeForm(form), ['capacity', 'cost', 'comparisonCost']);
        if (!(body.capacity > 0) || !(body.cost >= 0)) throw new Error('Enter valid capacity and cost.');
        if (body.schedule) body.schedule = new Date(body.schedule).toISOString();
        if (body.estimatedArrival) body.estimatedArrival = new Date(body.estimatedArrival).toISOString();
        body.costPerQuintal = body.cost;
        await apiRequest('/api/logistics/batches', { method: 'POST', body });
        closeModal(); toast('Logistics batch saved.'); await load();
      } catch (error) { toast(error.message, 'error'); submit.disabled = false; }
    });
  }

  function openJoin(batch) {
    const remaining = h('p', { className: 'text-sm text-forest-700' });
    const form = h('form', { className: 'form-grid' },
      h('div', { className: 'rounded-2xl bg-forest-50 p-4 md:col-span-2' }, h('strong', { text: `${batch.origin} → ${batch.destination}` }), remaining),
      field({ label: t('crop'), name: 'crop', required: true, onVoice: (input, buttonElement) => context.voice(input, buttonElement) }),
      field({ label: 'Quantity (Quintal)', name: 'quantity', type: 'number', min: 0.01, max: batch.remainingCapacity, step: '0.01', required: true }),
      h('div', { className: 'form-actions' }, button({ text: t('cancel'), onClick: () => closeModal() }), button({ text: 'Confirm participation', className: 'btn btn-primary', type: 'submit' })),
    );
    remaining.textContent = `${batch.remainingCapacity} Quintal available · ${money(batch.cost)} / Quintal`;
    openModal({ title: t('join_route'), content: form });
    form.addEventListener('submit', async event => {
      event.preventDefault(); const submit = form.querySelector('[type=submit]'); submit.disabled = true;
      try {
        const body = numericFields(serializeForm(form), ['quantity']);
        if (!(body.quantity > 0) || body.quantity > batch.remainingCapacity) throw new Error(`Enter up to ${batch.remainingCapacity} Quintal.`);
        await apiRequest(`/api/logistics/batches/${batch.id}/join`, { method: 'POST', body });
        closeModal(); toast('Freight participation confirmed by the server.'); await load();
      } catch (error) { toast(error.message, 'error'); submit.disabled = false; }
    });
  }

  async function openDetails(batch) {
    const body = h('div', {}, skeleton(1));
    openModal({ title: `${batch.origin} → ${batch.destination}`, content: body, wide: true });
    try {
      const payload = await apiRequest(`/api/logistics/batches/${batch.id}`);
      const fresh = normalize(payload.batch || batch);
      const participants = payload.participants || [];
      clear(body).append(h('div', { className: 'space-y-5' },
        progressBar(fresh.pooledQuantity, fresh.capacity, `${fresh.pooledQuantity} of ${fresh.capacity} Quintal pooled`),
        h('dl', { className: 'grid grid-cols-2 gap-4 text-sm' },
          h('div', {}, h('dt', { className: 'text-slate-400', text: 'Route ID' }), h('dd', { className: 'font-bold', text: fresh.batchId || fresh.id })),
          h('div', {}, h('dt', { className: 'text-slate-400', text: t('status') }), h('dd', { className: 'font-bold', text: fresh.status })),
          h('div', {}, h('dt', { className: 'text-slate-400', text: t('vehicle_type') }), h('dd', { className: 'font-bold', text: fresh.vehicleType })),
          h('div', {}, h('dt', { className: 'text-slate-400', text: t('carrier_info') }), h('dd', { className: 'font-bold', text: fresh.carrier })),
          h('div', {}, h('dt', { className: 'text-slate-400', text: t('carrier_contact') }), h('dd', { className: 'font-bold', text: fresh.contact || 'Not supplied' })),
          h('div', {}, h('dt', { className: 'text-slate-400', text: t('remaining_capacity') }), h('dd', { className: 'font-bold', text: `${fresh.remainingCapacity} Quintal` })),
          h('div', {}, h('dt', { className: 'text-slate-400', text: t('departure_schedule') }), h('dd', { className: 'font-bold', text: formatDate(fresh.schedule, t.language) || '—' })),
          h('div', {}, h('dt', { className: 'text-slate-400', text: t('estimated_arrival') }), h('dd', { className: 'font-bold', text: formatDate(fresh.estimatedArrival, t.language) || 'Not supplied' })),
        ),
        h('section', {}, h('h3', { className: 'mb-3 font-bold text-forest-900', text: t('participants') }), participants.length ? h('div', { className: 'data-list' }, participants.map(participant => h('div', { className: 'data-list-item' }, h('div', {}, h('strong', { text: participant.userName || 'Farmer' }), h('p', { text: `${participant.crop} · ${participant.quantity} ${participant.unit}` })), badge(participant.status, participant.status === 'Joined' ? 'green' : 'slate')))) : h('p', { className: 'text-sm text-slate-400', text: 'No participating farmers yet.' })),
        h('section', {}, h('h3', { className: 'mb-3 font-bold text-forest-900', text: 'Route status history' }), h('ol', { className: 'timeline' }, (fresh.statusHistory || []).map(entry => h('li', { className: 'timeline-item' }, h('strong', { className: 'timeline-title', text: entry.status }), h('p', { className: 'timeline-meta', text: `${formatDate(entry.timestamp, t.language)}${entry.note ? ` · ${entry.note}` : ''}` }))))),
      ));
    } catch (error) { clear(body).append(errorState({ message: error.message, onRetry: () => openDetails(batch) })); }
  }

  async function updateStatus(batch, status) {
    try { await apiRequest(`/api/logistics/batches/${batch.id}/status`, { method: 'PATCH', body: { status } }); toast(`Route updated to ${status}.`); await load(); }
    catch (error) { toast(error.message, 'error'); }
  }

  async function cancelRoute(batch) {
    if (!await confirmDialog({ title: 'Cancel logistics batch', message: 'Active participants will be marked cancelled. Capacity and records remain available for audit.', confirmText: 'Cancel route', destructive: true })) return;
    try { await apiRequest(`/api/logistics/batches/${batch.id}`, { method: 'DELETE', body: { note: 'Cancelled by route owner' } }); toast('Route cancelled.'); await load(); }
    catch (error) { toast(error.message, 'error'); }
  }

  function participationPanel() {
    return h('section', { className: 'panel' },
      h('h2', { className: 'panel-title', text: t('my_logistics') }),
      h('p', { className: 'panel-subtitle mb-4', text: 'Your confirmed pooling quantities and booking status.' }),
      !state.participants.length ? h('p', { className: 'text-sm text-slate-400', text: 'You have not joined a freight route yet.' }) : h('div', { className: 'data-list' }, state.participants.map(participant => h('div', { className: 'data-list-item' },
        h('div', {}, h('strong', { text: `${participant.crop} · ${participant.quantity} ${participant.unit}` }), h('p', { text: `Booking ${participant.bookingId || participant.id} · Route ${participant.batchId || participant.batch}` })),
        h('div', { className: 'flex items-center gap-2' }, badge(participant.status, participant.status === 'Joined' ? 'green' : 'slate'), participant.status === 'Joined' ? button({ text: 'Cancel booking', className: 'btn btn-danger', onClick: () => cancelParticipation(participant) }) : null),
      ))),
    );
  }

  async function cancelParticipation(participant) {
    if (!await confirmDialog({ title: 'Cancel freight participation', message: 'The server will restore your pooled quantity to available route capacity.', confirmText: 'Cancel booking', destructive: true })) return;
    try { await apiRequest(`/api/logistics/participants/${participant.id || participant._id}`, { method: 'DELETE' }); toast('Participation cancelled and capacity restored.'); await load(); }
    catch (error) { toast(error.message, 'error'); }
  }

  const filters = h('form', { className: 'filter-bar', on: { submit: event => { event.preventDefault(); state.filters = serializeForm(filters); state.page = 1; load(); } } },
    field({ label: t('route_origin'), name: 'origin', placeholder: 'Origin' }),
    field({ label: t('route_destination'), name: 'destination', placeholder: 'Destination' }),
    field({ label: t('status'), name: 'status', value: '', options: [{ value: '', label: 'All active' }, 'Scheduled', 'Loading Cargo', 'Ready for Dispatch', 'In Transit', 'Delivered', 'Cancelled'] }),
    h('div', { className: 'filter-actions' }, button({ text: t('apply_filters'), className: 'btn btn-primary', type: 'submit' }), button({ text: t('clear_filters'), onClick: () => { filters.reset(); state.filters = {}; state.page = 1; load(); } })),
  );
  clear(container).append(h('div', { className: 'space-y-6' },
    h('header', { className: 'page-heading' }, h('div', {}, h('h1', { className: 'page-title', text: t('logistics_title') }), h('p', { className: 'page-subtitle', text: 'Persistent shared freight with server-enforced capacity and participation records.' })), canCreateRoute ? button({ text: t('create_route'), iconName: 'fa-plus', className: 'btn btn-primary', onClick: openCreate }) : null),
    filters, results, pager, mine,
  ));
  await load();
}
