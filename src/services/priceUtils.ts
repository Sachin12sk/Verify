import { Product } from '../types/store';
import { roundMoney } from './pricingEngine';

/**
 * Pure helper (no xlsx/spreadsheet dependency) that updates price fields on a Product
 * while preserving IDs, images, categories, stock, and cost.
 */
export function applyPriceChangeToProduct(
  product: Product,
  newPrice: number,
  newMrp: number | undefined,
  updatedAtIso: string
): Product {
  const prevPrice = roundMoney(product.buyingConfig.pricePerUnit);
  const safePrice = roundMoney(newPrice);
  const safeMrp = roundMoney(
    Math.max(
      safePrice,
      typeof newMrp === 'number' && Number.isFinite(newMrp)
        ? newMrp
        : product.buyingConfig.mrpPerUnit
    )
  );
  const ratio = prevPrice > 0 ? safePrice / prevPrice : 1;

  const updatedVariants = Array.isArray(product.variants)
    ? product.variants.map((v) => {
        const nextVarPrice =
          Math.abs(ratio - 1) > 0.0001
            ? Math.max(1, roundMoney(v.price * ratio))
            : v.price;
        const nextVarMrp = Math.max(nextVarPrice, roundMoney(v.mrp * ratio));
        return {
          ...v,
          price: nextVarPrice,
          mrp: nextVarMrp,
        };
      })
    : product.variants;

  return {
    ...product,
    previousPricePerUnit: prevPrice,
    priceUpdatedAt: updatedAtIso,
    variants: updatedVariants,
    buyingConfig: {
      ...product.buyingConfig,
      pricePerUnit: safePrice,
      mrpPerUnit: safeMrp,
    },
  };
}
