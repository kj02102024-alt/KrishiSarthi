import {
  badge,
  button,
  card,
  clear,
  emptyState,
  field,
  h,
  icon,
  serializeForm,
  skeleton,
} from '../dom.js';
import { apiRequest, formatDate, money, queryString } from '../api.js';

function makeTranslator(context) {
  return (key, params = {}, fallback = key) => {
    if (typeof context.t === 'function') return String(context.t(key, params, fallback));
    return String(fallback).replace(/\{(\w+)\}/g, (_, name) => params[name] ?? `{${name}}`);
  };
}

function loadingState(t) {
  return h('div', { attrs: { role: 'status', 'aria-busy': 'true' } },
    h('p', { className: 'sr-only', text: t('loading', {}, 'Loading…') }),
    skeleton(6),
  );
}

function errorText(error, t) {
  return error?.isNetworkError
    ? t('network_error', {}, 'Server unavailable. Your action was not completed.')
    : error?.message || t('generic_error', {}, 'Something went wrong. Please try again.');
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

function numeric(value) {
  if (value === null || value === undefined || value === '') return null;
  const result = Number(value);
  return Number.isFinite(result) ? result : null;
}

function sourceName(source) {
  if (typeof source === 'string') return source.trim();
  if (!source || typeof source !== 'object') return '';
  return String(source.name || source.label || source.provider || source.title || '').trim();
}

function officialHttpsUrl(value) {
  try {
    const url = new URL(String(value || '').trim());
    return url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

function isSample(value) {
  if (value?.sample === true || value?.isSample === true || value?.isDemo === true) return true;
  const source = sourceName(value?.source || value).toLowerCase();
  return /\b(sample|demo|mock|fixture|seed|synthetic|illustrative|example)\b/.test(source);
}

function responseData(payload) {
  const data = payload?.data;
  const container = data && !Array.isArray(data) && !Array.isArray(data?.rates) && !Array.isArray(data?.items) && (data.rates || data.items || data.mandi || data.records)
    ? data
    : payload;
  const rates = Array.isArray(payload)
    ? payload
    : payload?.rates || payload?.mandiRates || payload?.items || payload?.records
      || data?.rates || data?.mandiRates || data?.items || data?.records
      || (Array.isArray(data) ? data : []);
  const root = container || {};
  const nestedSource = root.source && typeof root.source === 'object' ? root.source : {};
  const source = sourceName(root.source || payload?.source || data?.source);
  const officialUrl = officialHttpsUrl(root.officialUrl || root.sourceUrl || nestedSource.officialUrl || nestedSource.url || payload?.officialUrl || data?.officialUrl);
  const sample = isSample(root) || isSample(payload) || root.dataType === 'sample' || root.mode === 'sample';
  const rawLive = root.isLive ?? payload?.isLive ?? data?.isLive;
  const isLive = rawLive === true && !sample && Boolean(source) && Boolean(officialUrl);
  const lastUpdated = root.lastUpdated || root.updatedAt || root.asOf || nestedSource.lastUpdated || payload?.lastUpdated || data?.lastUpdated || '';
  return { rates: Array.isArray(rates) ? rates : [], source, officialUrl, sample, isLive, rawLive, lastUpdated };
}

function officialLink(url, t) {
  if (!url) return null;
  return h('a', {
    className: 'btn btn-secondary official-source-link',
    href: url,
    target: '_blank',
    rel: 'noopener noreferrer',
    attrs: { 'aria-label': t('official_source_new_tab', {}, 'Open the official mandi source in a new tab') },
  }, icon('fa-arrow-up-right-from-square'), h('span', { text: t('official_source', {}, 'Official source') }));
}

function sourceBanner(meta, context, t) {
  const language = context.user?.language || context.user?.lang || context.t?.language || 'en';
  const updated = formatDate(meta.lastUpdated, language);
  const tone = meta.isLive ? 'green' : meta.sample ? 'amber' : 'slate';
  const noticeTone = meta.isLive ? 'success' : meta.sample ? 'warning' : 'info';
  const title = meta.isLive
    ? t('configured_live_source', {}, 'Configured live provider')
    : meta.sample
      ? t('sample_data', {}, 'Sample data — not live market information')
      : t('source_not_verified_live', {}, 'Live source not verified');
  const description = meta.isLive
    ? t('verified_rates_description', { source: meta.source }, 'Rates are supplied by {source}. Check the official source before making a transaction.')
    : meta.sample
      ? t('sample_rates_description', {}, 'These illustrative rates must not be treated as current mandi prices.')
      : t('unverified_rates_description', {}, 'The server has not confirmed a live, verified source for these rates.');
  return h('section', { className: `notice notice-${noticeTone} mandi-source-notice`, attrs: { 'aria-label': title } },
    icon(meta.isLive ? 'fa-circle-check' : 'fa-triangle-exclamation'),
    h('div', { className: 'stack-sm space-y-3' },
      h('div', { className: 'flex flex-wrap gap-2 items-center' },
        h('strong', { text: title }),
        badge(meta.isLive ? t('live', {}, 'Live') : meta.sample ? t('sample', {}, 'Sample') : t('not_live', {}, 'Not verified live'), tone),
      ),
      h('p', { text: description }),
      h('dl', { className: 'source-meta grid grid-cols-1 gap-2 text-xs sm:grid-cols-2' },
        h('div', {}, h('dt', { text: t('source', {}, 'Source') }), h('dd', { text: meta.source || t('unavailable', {}, 'Unavailable') })),
        h('div', {}, h('dt', { text: t('last_updated', {}, 'Last updated') }), h('dd', { text: updated || t('unavailable', {}, 'Unavailable') })),
      ),
      meta.officialUrl
        ? officialLink(meta.officialUrl, t)
        : h('p', { className: 'text-sm', text: t('official_https_unavailable', {}, 'A verified official HTTPS link is unavailable.') }),
    ),
  );
}

function cropName(rate, t) {
  return rate?.crop || rate?.commodity || rate?.item || rate?.produce || rate?.name || t('unknown_crop', {}, 'Unknown crop');
}

function marketName(rate, t) {
  const market = rate?.mandi || rate?.market || rate?.marketName || rate?.mandiName;
  const location = rate?.location || [rate?.district, rate?.state].filter(Boolean).join(', ');
  return [market, location].filter(Boolean).join(' · ') || location || t('market_unavailable', {}, 'Market not supplied');
}

function priceValue(rate) {
  return rate?.modalPrice ?? rate?.modal_rate ?? rate?.modal ?? rate?.currentPrice ?? rate?.price ?? rate?.rate;
}

function previousPrice(rate) {
  return rate?.previousPrice ?? rate?.previousModalPrice ?? rate?.previousRate ?? rate?.comparisonPrice;
}

function changeValue(rate) {
  return rate?.change ?? rate?.priceChange ?? rate?.changeAmount;
}

function rateChange(rate, t) {
  const raw = changeValue(rate);
  const value = numeric(raw);
  if (value === null) {
    return raw !== null && raw !== undefined && raw !== ''
      ? badge(String(raw), 'slate')
      : badge(t('change_unavailable', {}, 'Change unavailable'), 'slate');
  }
  const trend = String(rate?.trend || '').toLowerCase();
  const rising = value > 0 || (value === 0 && trend === 'up');
  const falling = value < 0 || (value === 0 && trend === 'down');
  const text = `${rising ? '▲ ' : falling ? '▼ ' : ''}${value > 0 ? '+' : ''}${money(value)}`;
  return badge(text, rising ? 'green' : falling ? 'red' : 'slate');
}

function comparisonRows(rate, t) {
  const rows = [];
  const previous = numeric(previousPrice(rate));
  const min = numeric(rate?.minPrice ?? rate?.min_price ?? rate?.minimumPrice);
  const max = numeric(rate?.maxPrice ?? rate?.max_price ?? rate?.maximumPrice);
  const percent = numeric(rate?.changePercent ?? rate?.percentageChange);
  const unit = rate?.unit || rate?.priceUnit || '';
  if (previous !== null) rows.push(h('p', { text: t('previous_rate', { value: money(previous), unit }, 'Previous: {value} {unit}') }));
  if (min !== null || max !== null) {
    const range = `${min !== null ? money(min) : '—'} – ${max !== null ? money(max) : '—'}`;
    rows.push(h('p', { text: t('price_range', { range, unit }, 'Min–max: {range} {unit}') }));
  }
  if (percent !== null) rows.push(h('p', { text: t('percentage_change', { value: `${percent > 0 ? '+' : ''}${percent}%` }, 'Change: {value}') }));
  return rows;
}

function mandiCard(rate, meta, context, t) {
  const language = context.user?.language || context.user?.lang || context.t?.language || 'en';
  const price = numeric(priceValue(rate));
  const unit = rate?.unit || rate?.priceUnit || '';
  const timestamp = rate?.lastUpdated || rate?.updatedAt || rate?.timestamp || rate?.priceDate || rate?.arrivalDate || meta.lastUpdated;
  const updated = formatDate(timestamp, language);
  const ownSource = sourceName(rate?.source) || meta.source;
  const ownSample = meta.sample || isSample(rate);
  const ownLive = meta.isLive && rate?.isLive !== false && !ownSample;
  const ownOfficial = officialHttpsUrl(rate?.officialUrl || rate?.sourceUrl) || meta.officialUrl;
  const previous = numeric(previousPrice(rate));
  const current = numeric(priceValue(rate));
  let comparison = null;
  if (previous !== null && current !== null) {
    comparison = current > previous
      ? t('higher_than_previous', {}, 'Higher than the previous reported rate')
      : current < previous
        ? t('lower_than_previous', {}, 'Lower than the previous reported rate')
        : t('same_as_previous', {}, 'Unchanged from the previous reported rate');
  }

  return card({
    className: 'mandi-card space-y-4',
    title: cropName(rate, t),
    subtitle: marketName(rate, t),
    actions: [rateChange(rate, t)],
    children: [
      h('div', { className: 'flex flex-wrap gap-2' },
        badge(ownLive ? t('provider_supplied', {}, 'Provider supplied') : ownSample ? t('sample_not_live', {}, 'Sample · not live') : t('not_verified_live', {}, 'Not verified live'), ownLive ? 'green' : ownSample ? 'amber' : 'slate'),
      ),
      h('div', { className: 'mandi-price flex flex-wrap items-baseline gap-2' },
        h('strong', { className: 'text-3xl font-extrabold text-forest-800', text: price !== null ? money(price) : t('unavailable', {}, 'Unavailable') }),
        unit ? h('span', { className: 'text-xs text-slate-500', text: t('per_unit', { unit }, '/ {unit}') }) : h('span', { className: 'text-xs text-slate-500', text: t('unit_not_supplied', {}, 'Unit not supplied') }),
      ),
      comparisonRows(rate, t).length ? h('div', { className: 'rate-comparison text-sm text-slate-600' }, comparisonRows(rate, t)) : null,
      comparison ? h('p', { className: 'text-sm text-slate-600', text: comparison }) : null,
      h('dl', { className: 'rate-meta text-sm' },
        h('div', {}, h('dt', { text: t('source', {}, 'Source') }), h('dd', { text: ownSource || t('unavailable', {}, 'Unavailable') })),
        h('div', {}, h('dt', { text: t('last_updated', {}, 'Last updated') }), h('dd', { text: updated || t('unavailable', {}, 'Unavailable') })),
      ),
      ownOfficial ? officialLink(ownOfficial, t) : null,
    ],
  });
}

export default async function render(container, context = {}) {
  const t = makeTranslator(context);
  const state = { crop: '', search: '', location: '' };
  let requestVersion = 0;

  const results = h('div', { attrs: { 'aria-live': 'polite' } });
  const sourceHost = h('div');
  const summary = h('p', { className: 'text-sm text-slate-500', attrs: { role: 'status' } });

  async function loadRates() {
    const version = ++requestVersion;
    clear(results).append(loadingState(t));
    clear(sourceHost);
    summary.textContent = '';
    try {
      const payload = await apiRequest(`/api/mandi${queryString(state)}`);
      if (version !== requestVersion || !container.isConnected) return;
      const data = responseData(payload);
      clear(sourceHost).append(sourceBanner(data, context, t));
      clear(results);
      summary.textContent = t('items_count', { count: data.rates.length }, '{count} items');
      if (!data.rates.length) {
        const hasFilters = Boolean(state.crop || state.search || state.location);
        results.append(emptyState({
          title: t('no_mandi_rates', {}, 'No mandi rates found'),
          message: hasFilters
            ? t('no_mandi_rates_filters', {}, 'No returned rates match these filters. Try a different crop, search or location.')
            : t('no_mandi_rates_message', {}, 'The source returned no rates. No prices have been filled in locally.'),
          iconName: 'fa-building-wheat',
          action: hasFilters ? button({ text: t('clear_filters', {}, 'Clear filters'), iconName: 'fa-filter-circle-xmark', onClick: async () => {
            filterForm.reset();
            await loadRates();
          } }) : null,
        }));
      } else {
        results.append(h('div', { className: 'card-grid mandi-grid' }, data.rates.map(rate => mandiCard(rate, data, context, t))));
      }
    } catch (error) {
      if (version !== requestVersion || error?.name === 'AbortError' || !container.isConnected) return;
      clear(results).append(loadError(t, errorText(error, t), loadRates));
      clear(sourceHost);
    }
  }

  const filterForm = h('form', {
    className: 'panel filter-panel form-grid',
    on: {
      submit: async event => {
        event.preventDefault();
        const values = serializeForm(filterForm);
        state.crop = values.crop || '';
        state.search = values.search || '';
        state.location = values.location || '';
        await loadRates();
      },
      reset: () => {
        state.crop = '';
        state.search = '';
        state.location = '';
      },
    },
  },
  field({ label: t('crop', {}, 'Crop / produce'), name: 'crop', placeholder: t('crop_filter_placeholder', {}, 'e.g. Wheat') }),
  field({ label: t('search', {}, 'Search'), name: 'search', placeholder: t('mandi_search_placeholder', {}, 'Search crop or market') }),
  field({ label: t('location', {}, 'Location'), name: 'location', placeholder: t('mandi_location_placeholder', {}, 'District, market or state') }),
  h('div', { className: 'form-actions' },
    button({ text: t('apply_filters', {}, 'Apply filters'), iconName: 'fa-filter', className: 'btn btn-primary', type: 'submit' }),
    button({ text: t('clear_filters', {}, 'Clear filters'), iconName: 'fa-filter-circle-xmark', onClick: async () => {
      filterForm.reset();
      await loadRates();
    } }),
  ));

  clear(container).append(h('div', { className: 'page mandi-page stack space-y-6' },
    h('header', { className: 'page-heading flex flex-wrap gap-3 items-center justify-between' },
      h('div', {},
        h('h1', { className: 'page-title', text: t('mandi_rates_title', {}, 'Mandi rates') }),
        h('p', { className: 'page-subtitle', text: t('mandi_rates_subtitle', {}, 'Compare returned crop rates, changes, timestamps and their source.') }),
      ),
      button({ text: t('refresh', {}, 'Refresh'), iconName: 'fa-rotate', onClick: loadRates }),
    ),
    sourceHost,
    filterForm,
    summary,
    results,
  ));

  await loadRates();
}
