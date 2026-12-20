export const DEFAULT_PROFIT_MARKUP = 40;
// Keep alias export for backwards compatibility across imports
export const DEFAULT_PROFIT_MARGIN = DEFAULT_PROFIT_MARKUP;

export const round2 = (value) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
};

/**
 * Normalize target profit markup percent (0% to 500%).
 */
export const normalizeMargin = (percent) => {
  const num = Number(percent);
  if (!Number.isFinite(num)) return DEFAULT_PROFIT_MARKUP;
  if (num < 0) return 0;
  if (num > 500) return 500;
  return round2(num);
};

/**
 * Automatic Profit Markup Formula:
 *   Profit per unit = Cost Price × (markupPercent / 100)
 *   Suggested Selling Price = Cost Price + Profit per unit
 * Example: Cost Price ₹100 with 40% markup => Profit ₹40.00, Selling Price ₹140.00
 */
export const calculateMarginPricing = (costPrice, markupPercent = DEFAULT_PROFIT_MARKUP, quantity = 1) => {
  const cost = Math.max(0, Number(costPrice) || 0);
  const markup = normalizeMargin(markupPercent);
  const qty = Math.max(0, Number(quantity) || 0);

  const expectedProfitPerUnit = round2(cost * (markup / 100));
  const suggestedSellingPrice = round2(cost + expectedProfitPerUnit);
  const totalExpectedProfit = round2(expectedProfitPerUnit * qty);

  return {
    cost_price: round2(cost),
    profit_margin: markup,
    suggested_selling_price: suggestedSellingPrice,
    expected_profit_per_unit: expectedProfitPerUnit,
    total_expected_profit: totalExpectedProfit
  };
};

/**
 * Compute achieved profit markup % from cost and selling price:
 *   Markup % = ((Selling Price - Cost Price) / Cost Price) × 100
 */
export const calculateAchievedMargin = (costPrice, sellingPrice) => {
  const cost = Number(costPrice) || 0;
  const sell = Number(sellingPrice) || 0;
  if (cost <= 0) return 0;
  return round2(((sell - cost) / cost) * 100);
};
