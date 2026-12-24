// Alpha amounts stay in source data. Every displayed valuation uses a dated on-chain TAO quote.
export function chainQuote(chain, now = Date.now()) {
  const at = Date.parse(chain?.pricedAt);
  if (!(Number.isFinite(chain?.price) && chain.price > 0) || !Number.isSafeInteger(chain?.priceBlock) ||
      chain.priceBlock <= 0 || !Number.isFinite(at) || at > now + 30_000) return null;
  return { price: chain.price, block: chain.priceBlock, at: chain.pricedAt, stale: now - at > 120_000 };
}

export function alphaToTao(alpha, quote) {
  return Number.isFinite(alpha) && quote && Number.isFinite(quote.price) && quote.price > 0 ? alpha * quote.price : null;
}

export function taoText(value, unit = 'TAO-eq') {
  if (!Number.isFinite(value)) return 'Unavailable';
  if (value !== 0 && Math.abs(value) < 1e-12) return value.toExponential(2) + ' ' + unit;
  const digits = value !== 0 && Math.abs(value) < .000001 ? 12 : 6;
  const amount = new Intl.NumberFormat('en', { minimumFractionDigits: 2, maximumFractionDigits: digits }).format(value);
  return amount + ' ' + unit;
}

// The same amount for scanning: about three significant digits. Show the full figure from taoText beside or behind it.
export function taoCompact(value) {
  if (!Number.isFinite(value)) return '—';
  const size = Math.abs(value);
  if (size === 0) return '0';
  if (size < .001) return size < 1e-6 ? value.toExponential(1) : String(Number(value.toPrecision(2)));
  const digits = size >= 100 ? 0 : size >= 1 ? 2 : 4;
  return new Intl.NumberFormat('en', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
}

export function dailyAllocation(chain) {
  const quote = chainQuote(chain);
  const split = chain?.emissionSplit;
  const alpha = Number.isFinite(chain?.alphaOutPerDay) ? chain.alphaOutPerDay :
    Number.isFinite(chain?.minerPoolPerDay) && split?.miner > 0 ? chain.minerPoolPerDay / split.miner : null;
  const gross = Number.isFinite(alpha) ? alphaToTao(alpha, quote) : null;
  const part = fraction => gross != null && Number.isFinite(fraction) ? gross * fraction : null;
  const minerGross = part(split?.miner);
  const withholding = chain?.minerBurnedFraction;
  const withheld = minerGross != null && Number.isFinite(withholding) && withholding >= 0 && withholding <= 1 ? minerGross * withholding : null;
  return { quote, minerGross, withheld, minerNet: minerGross != null && withheld != null ? minerGross - withheld : null,
    owner: part(split?.owner), validator: part(split?.validator), burn: part(split?.burn), recycle: part(split?.recycle),
    gamma: (split?.gamma || []).map(row => ({ netuid: row.target_netuid, share: row.share, value: part(row.share) })) };
}
