// GA4 ecommerce helpers. Everything here is best-effort: any failure is
// swallowed so analytics can never break checkout or page rendering.

const toNumber = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

const round2 = (n) => Math.round(n * 100) / 100;

// gtag is loaded with strategy="afterInteractive" in app/layout.jsx, so on a
// fresh page load it may not exist yet. Retry briefly instead of dropping the event.
function whenGtagReady(cb, attempt = 0) {
  if (typeof window === "undefined") return;
  if (typeof window.gtag === "function") {
    cb(window.gtag);
    return;
  }
  if (attempt < 20) {
    setTimeout(() => whenGtagReady(cb, attempt + 1), 250);
  }
}

/**
 * Sends a GA4 `purchase` event for a completed order/subscription, once per
 * transaction id (guarded via localStorage so page refreshes don't double count).
 */
export function trackPurchase(order, { type = "order" } = {}) {
  try {
    if (typeof window === "undefined" || !order) return;

    const transactionId = String(order.id || order.orderId || order._id || "");
    if (!transactionId) return;

    const sentKey = `ga4_purchase_sent_${type}_${transactionId}`;
    try {
      if (window.localStorage.getItem(sentKey)) return;
    } catch {
      // localStorage unavailable (private mode etc.) — still send once per page view
    }

    const fin = order.financials || {};
    const rawItems = order.line_items || order.products || order.items || [];

    const items = rawItems.map((item, index) => {
      const quantity = toNumber(item.quantity) || 1;
      // WC line items carry a line total; Payload items carry a unit price.
      const unitPrice = item.total
        ? toNumber(item.total) / quantity
        : toNumber(item.product?.salePrice ?? item.price);
      const variant = item.product?.variants?.find?.(
        (v) => v.id === item.variantID,
      );
      return {
        item_id: String(
          item.product?.id || item.productId || item.id || `item_${index}`,
        ),
        item_name:
          item.product?.name ||
          item.product?.productTitle ||
          item.productName ||
          item.name ||
          "Product",
        ...(variant?.variantName ? { item_variant: String(variant.variantName) } : {}),
        price: round2(unitPrice),
        quantity,
        index,
      };
    });

    const couponRaw =
      order.couponCode || order.coupon?.code || fin.couponCode || order.coupon;
    const coupon = typeof couponRaw === "string" ? couponRaw : undefined;

    const params = {
      transaction_id: transactionId,
      value: round2(toNumber(fin.total || fin.totalAmount || order.total)),
      currency: "AED",
      tax: round2(toNumber(fin.taxAmount || order.tax || order.taxes)),
      shipping: round2(toNumber(fin.shippingCharge || order.shippingTotal)),
      ...(coupon ? { coupon } : {}),
      purchase_type: type, // "order" | "subscription"
      items,
    };

    whenGtagReady((gtag) => {
      try {
        gtag("event", "purchase", params);
        try {
          window.localStorage.setItem(sentKey, "1");
        } catch {}
      } catch (e) {
        console.warn("GA4 purchase tracking failed", e);
      }
    });
  } catch (e) {
    console.warn("GA4 purchase tracking failed", e);
  }
}
