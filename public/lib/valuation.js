import { alphaToTao, chainQuote, taoCompact, taoText } from './money.js';
import { chainIsLive, chainOf } from './store.js';
import { date, escape, spotFormat, timestamp } from './ui.js';

export function quoteOf(netuid) { return chainQuote(chainOf(netuid)); }

export function alphaTao(value, netuid) {
  const quote = quoteOf(netuid);
  const amount = alphaToTao(value, quote);
  const detail = Number.isFinite(value) ? 'Source: ' + value + ' alpha. ' : '';
  return '<span class="money" data-unit="TAO-eq"' + (quote ? ' data-quote-block="' + quote.block + '"' : '') +
    ' title="' + escape((amount == null ? '' : taoText(amount) + '. ') + detail + (quote ? 'Valued at quote block #' + quote.block + ', ' + timestamp(quote.at) : 'A verified on-chain quote is unavailable.')) + '">' +
    (amount == null ? 'Unavailable' : escape(taoCompact(amount)) + ' <small>TAO-eq</small>') + '</span>';
}

export function valuationNote(netuid, historical = false) {
  const quote = quoteOf(netuid);
  const start = '<div class="table-note valuation-note" data-valuation-netuid="' + netuid + '" data-historical="' + historical + '">';
  if (!quote) return start + 'TAO valuations are unavailable while the main-chain quote is missing.</div>';
  return start + 'TAO-eq uses ' + spotFormat.format(quote.price) + ' TAO per alpha, the ' +
    (chainIsLive(netuid) && !quote.stale ? 'finalized Finney quote' : 'last available on-chain quote') +
    ' at <span title="' + escape(timestamp(quote.at)) + '">block #' + quote.block.toLocaleString('en') + ' (' + escape(date(quote.at)) + ')</span>, before swap fees and price impact.' +
    (historical ? ' Past amounts are revalued at this quote; they are not historical TAO receipts.' : '') + '</div>';
}
