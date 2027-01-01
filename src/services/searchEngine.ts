import { Product } from '../types/store';

export interface SearchMatch {
  product: Product;
  score: number;
  matchedAlias?: string;
}

export interface PopularSearchItem {
  query: string;
  hindi: string;
  english: string;
}

export const POPULAR_SEARCHES: PopularSearchItem[] = [
  { query: 'Potato', hindi: 'आलू', english: 'Potato' },
  { query: 'Onion', hindi: 'प्याज', english: 'Onion' },
  { query: 'Tomato', hindi: 'टमाटर', english: 'Tomato' },
  { query: 'Coriander', hindi: 'धनिया', english: 'Coriander' },
  { query: 'Green Chilli', hindi: 'मिर्च', english: 'Chilli' },
  { query: 'Cauliflower', hindi: 'गोभी', english: 'Cauliflower' },
  { query: 'Spinach', hindi: 'पालक', english: 'Spinach' },
  { query: 'Lemon', hindi: 'नींबू', english: 'Lemon' },
];

/**
 * Normalizes both Latin and Devanagari text:
 * - Lowercases Latin text
 * - Strips Devanagari nuqta (U+093C) so प्याज़ matches प्याज
 * - Normalizes whitespace and punctuation
 */
export function normalizeSearchText(input: string): string {
  return input
    .normalize('NFC')
    .replace(/\u093C/g, '')
    .toLowerCase()
    .replace(/[(),./\-_'"!?]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Lightweight Levenshtein edit distance for common spelling typos.
 */
function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  if (Math.abs(m - n) > 2) return 3;

  const dp: number[] = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

function scoreField(
  query: string,
  queryTokens: string[],
  rawField: string
): { score: number; matched: boolean } {
  const field = normalizeSearchText(rawField);
  if (!field) return { score: 0, matched: false };

  if (field === query) return { score: 100, matched: true };
  if (field.startsWith(query)) return { score: 85, matched: true };

  const fieldTokens = field.split(' ');
  if (fieldTokens.some((tok) => tok === query)) {
    return { score: 80, matched: true };
  }
  if (fieldTokens.some((tok) => tok.startsWith(query))) {
    return { score: 68, matched: true };
  }
  if (field.includes(query)) {
    return { score: 52, matched: true };
  }

  // Multi-word query: check if every token matches prefix/substring
  if (queryTokens.length > 1) {
    const allHit = queryTokens.every((qt) =>
      fieldTokens.some((ft) => ft.includes(qt))
    );
    if (allHit) return { score: 60, matched: true };
  }

  // Typo-tolerant fuzzy match for queries >= 3 characters
  if (query.length >= 3) {
    const maxDist = query.length >= 6 ? 2 : 1;
    for (const ft of fieldTokens) {
      if (ft.length < 3) continue;
      const dist = editDistance(query, ft);
      if (dist <= maxDist) {
        return { score: 34 - dist * 6, matched: true };
      }
    }
  }

  return { score: 0, matched: false };
}

/**
 * Bilingual search engine indexing English names, Hindi names, alternative keywords,
 * Hinglish spellings, regional names, origins, and descriptions.
 */
export function searchCatalog(
  products: Product[],
  rawQuery: string
): SearchMatch[] {
  const query = normalizeSearchText(rawQuery);
  if (!query) return [];
  const queryTokens = query.split(' ');

  const results: SearchMatch[] = [];

  for (const product of products) {
    let bestScore = 0;
    let matchedAlias: string | undefined;

    // 1. English name
    const nameRes = scoreField(query, queryTokens, product.name);
    if (nameRes.score > bestScore) {
      bestScore = nameRes.score;
      matchedAlias = undefined;
    }

    // 2. Hindi name (exact weight equal to English!)
    if (product.hindiName) {
      const hiRes = scoreField(query, queryTokens, product.hindiName);
      if (hiRes.score > bestScore) {
        bestScore = hiRes.score;
        matchedAlias = product.hindiName;
      }
    }

    // 3. Alternative keywords (Hinglish, common spellings, regional aliases)
    if (product.keywords && product.keywords.length > 0) {
      for (const kw of product.keywords) {
        const kwRes = scoreField(query, queryTokens, kw);
        if (kwRes.score > bestScore) {
          bestScore = kwRes.score;
          // Only display alias hint when the query isn't literally the English name
          if (normalizeSearchText(product.name) !== normalizeSearchText(kw)) {
            matchedAlias = kw;
          }
        }
      }
    }

    // 4. Category, origin & description (lower priority fallback)
    if (bestScore < 30) {
      const originRes = scoreField(query, queryTokens, product.origin);
      const catRes = scoreField(
        query,
        queryTokens,
        product.categoryId.replace(/-/g, ' ')
      );
      const descRes = scoreField(query, queryTokens, product.description);
      const fallback = Math.max(
        originRes.score * 0.45,
        catRes.score * 0.4,
        descRes.score * 0.25
      );
      if (fallback >= 12) {
        bestScore = fallback;
      }
    }

    if (bestScore > 0) {
      results.push({ product, score: bestScore, matchedAlias });
    }
  }

  return results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.product.sortOrder - b.product.sortOrder;
  });
}

/**
 * Generates closest fallback suggestions for the no-results screen.
 */
export function getDidYouMeanSuggestions(
  products: Product[],
  rawQuery: string,
  limit = 4
): Product[] {
  const query = normalizeSearchText(rawQuery);
  if (!query) return products.slice(0, limit);

  const scored = products
    .map((product) => {
      const terms = [
        product.name,
        product.hindiName ?? '',
        ...(product.keywords ?? []),
      ].filter(Boolean);

      let minDist = 99;
      for (const term of terms) {
        const normalized = normalizeSearchText(term);
        if (normalized.length === 0) continue;
        const firstToken = normalized.split(' ')[0];
        const d1 = editDistance(query.slice(0, 8), firstToken.slice(0, 8));
        const d2 =
          query.length >= 2 && normalized.includes(query.slice(0, 2)) ? 1 : 99;
        minDist = Math.min(minDist, d1, d2);
      }
      return { product, minDist };
    })
    .filter((entry) => entry.minDist <= 3)
    .sort((a, b) => a.minDist - b.minDist || a.product.sortOrder - b.product.sortOrder)
    .slice(0, limit)
    .map((entry) => entry.product);

  if (scored.length > 0) return scored;
  // Graceful fallback to popular daily staples
  return products
    .filter((p) => p.collections.includes('popular'))
    .slice(0, limit);
}
