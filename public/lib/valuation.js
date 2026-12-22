import { alphaToTao, chainQuote, taoText } from './money.js';
import { chainIsLive, chainOf } from './store.js';
import { date, escape, spotFormat } from './ui.js';

export function quoteOf(netuid) { return chainQuote(chainOf(netuid)); }

export function alphaTao(value, netuid) {
  const quote = quoteOf(netuid);
  const amount = alphaToTao(value, quote);
  const detail = Number.isFinite(value) ? 'Source: ' + value + ' alpha. ' : '';
  return '<span class="money" data-unit="TAO-eq"' + (quote ? ' data-quote-block="' + quote.block + '"' : '') +
    ' title="' + escape(detail + (quote ? 'Valued at quote block #' + quote.block + ', ' + date(quote.at) : 'A verified on-chain quote is unavailable.')) + '">' + escape(taoText(amount)) + '</span>';
}

export function valuationNote(netuid, historical = false) {
  const quote = quoteOf(netuid);
  const start = '<div class="table-note valuation-note" data-valuation-netuid="' + netuid + '" data-historical="' + historical + '">';
  if (!quote) return start + 'TAO valuations are unavailable while the main-chain quote is missing.</div>';
  return start + (chainIsLive(netuid) && !quote.stale ? 'Finalized Finney quote' : 'Last available on-chain quote') +
    ' · block #' + quote.block.toLocaleString('en') + ' · ' + escape(date(quote.at)) + ' · ' + spotFormat.format(quote.price) +
    ' TAO per alpha. TAO-eq values are estimates before swap fees and price impact.' +
    (historical ? ' Historical alpha amounts are revalued at this quote; these are not historical TAO receipts.' : '') + '</div>';
}
