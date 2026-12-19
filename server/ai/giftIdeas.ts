import { GoogleGenAI } from '@google/genai';
import type { ExternalWishSuggestion, GiftIdea } from '../../shared/types.ts';
import { GIFT_IMAGES } from '../../shared/types.ts';

export interface GiftIdeaInput {
  budget: number;
  currency: string;
  /** Only safe, non-identifying wishlist items (name, note, price). Never phone/address/username. */
  wishlistHints: Array<{ name: string; note: string; price: number }>;
  /** Optional non-identifying gender label, only included if user revealed it. */
  genderHint: string | null;
  /** Optional short interest note written by the Santa. */
  extraVibe: string;
}

const FETCH_TIMEOUT_MS = 5500;

export function buildShoppingLink(title: string): string {
  return `https://www.google.com/search?tbm=shop&q=${encodeURIComponent(title)}`;
}

// High-relevance, genuinely affordable catalog grouped by category so every search
// returns items matching the exact requested type (never books for "Perfume" or "Watch"!).
const CURATED_BY_TOPIC: Record<string, ExternalWishSuggestion[]> = {
  watch: [
    {
      id: 'cur_watch_leather',
      title: 'Minimalist Leather Strap Watch',
      price: 34,
      note: 'Slim brushed-brass dial with a soft tan leather band.',
      imageUrl: 'https://images.unsplash.com/photo-1524592094714-0f0654e20314?auto=format&fit=crop&w=640&q=80',
      buyUrl: buildShoppingLink('Minimalist leather strap wristwatch'),
      sourceLabel: 'Gift Pick',
      category: 'watch',
      rating: 4.8,
    },
    {
      id: 'cur_watch_digital',
      title: 'Classic Retro Digital Watch',
      price: 26,
      note: 'Timeless stainless-steel digital watch with warm backlight.',
      imageUrl: 'https://images.unsplash.com/photo-1522312346375-d1a52e2b99b3?auto=format&fit=crop&w=640&q=80',
      buyUrl: buildShoppingLink('Classic retro stainless digital watch'),
      sourceLabel: 'Gift Pick',
      category: 'watch',
      rating: 4.9,
    },
    {
      id: 'cur_watch_canvas',
      title: 'Matte Canvas Field Watch',
      price: 38,
      note: 'Everyday water-resistant field watch with olive woven strap.',
      imageUrl: 'https://images.unsplash.com/photo-1508685096489-7aacd43bd3b1?auto=format&fit=crop&w=640&q=80',
      buyUrl: buildShoppingLink('Canvas strap field watch everyday'),
      sourceLabel: 'Gift Pick',
      category: 'watch',
      rating: 4.7,
    },
    {
      id: 'cur_watch_mesh',
      title: 'Gold-Tone Mesh Bracelet Watch',
      price: 39,
      note: 'Sleek dress watch with an adjustable magnetic mesh strap.',
      imageUrl: 'https://images.unsplash.com/photo-1547996160-81dfa63595aa?auto=format&fit=crop&w=640&q=80',
      buyUrl: buildShoppingLink('Gold mesh bracelet minimalist watch'),
      sourceLabel: 'Gift Pick',
      category: 'watch',
      rating: 4.8,
    },
  ],
  perfume: [
    {
      id: 'cur_perf_discovery',
      title: 'Eau de Parfum Mini Discovery Set',
      price: 32,
      note: 'Curated sampler of warm amber, floral, and woody scents.',
      imageUrl: 'https://images.unsplash.com/photo-1541643600914-78b084683601?auto=format&fit=crop&w=640&q=80',
      buyUrl: buildShoppingLink('Eau de parfum discovery gift set'),
      sourceLabel: 'Gift Pick',
      category: 'perfume',
      rating: 4.9,
    },
    {
      id: 'cur_perf_santal',
      title: 'Santal & Vanilla Roll-On Perfume Oil',
      price: 22,
      note: 'Travel-friendly oil blend with soft sandalwood and musk notes.',
      imageUrl: 'https://images.unsplash.com/photo-1594035910387-fea47794261f?auto=format&fit=crop&w=640&q=80',
      buyUrl: buildShoppingLink('Sandalwood vanilla roll on perfume oil'),
      sourceLabel: 'Gift Pick',
      category: 'perfume',
      rating: 4.8,
    },
    {
      id: 'cur_perf_citrus',
      title: 'Bergamot & Cedarwood Travel Mist',
      price: 28,
      note: 'Crisp everyday cologne spray bottled in frosted glass.',
      imageUrl: 'https://images.unsplash.com/photo-1588405748880-12d1d2a59f75?auto=format&fit=crop&w=640&q=80',
      buyUrl: buildShoppingLink('Bergamot cedarwood travel perfume spray'),
      sourceLabel: 'Gift Pick',
      category: 'perfume',
      rating: 4.7,
    },
    {
      id: 'cur_perf_solid',
      title: 'Rosewood & Amber Solid Perfume Balm',
      price: 18,
      note: 'Pocket brass tin of alcohol-free botanical solid fragrance.',
      imageUrl: 'https://images.unsplash.com/photo-1592945403244-b3fbafd7f539?auto=format&fit=crop&w=640&q=80',
      buyUrl: buildShoppingLink('Rosewood amber solid perfume balm'),
      sourceLabel: 'Gift Pick',
      category: 'perfume',
      rating: 4.8,
    },
  ],
  mug: [
    {
      id: 'cur_mug_ceramic',
      title: 'Handmade Speckled Ceramic Mug',
      price: 24,
      note: 'Weighty stoneware glaze made for slow winter coffee mornings.',
      imageUrl: GIFT_IMAGES.photo_mug,
      buyUrl: buildShoppingLink('Handmade speckled ceramic coffee mug'),
      sourceLabel: 'Workshop Pick',
      category: 'mug',
      rating: 4.9,
    },
    {
      id: 'cur_mug_latte',
      title: 'Double-Wall Glass Latte Mug Set',
      price: 22,
      note: 'Insulated clear borosilicate mugs that keep drinks hot longer.',
      imageUrl: 'https://images.unsplash.com/photo-1514228742587-6b1558fcca3d?auto=format&fit=crop&w=640&q=80',
      buyUrl: buildShoppingLink('Double wall glass coffee mug set'),
      sourceLabel: 'Gift Pick',
      category: 'mug',
      rating: 4.8,
    },
    {
      id: 'cur_mug_tumbler',
      title: 'Insulated Stainless Travel Mug',
      price: 28,
      note: 'Spill-proof thermal commuter mug in matte forest green.',
      imageUrl: 'https://images.unsplash.com/photo-1517256064527-09c73fc73e38?auto=format&fit=crop&w=640&q=80',
      buyUrl: buildShoppingLink('Insulated matte stainless travel coffee mug'),
      sourceLabel: 'Gift Pick',
      category: 'mug',
      rating: 4.7,
    },
    {
      id: 'cur_mug_enamel',
      title: 'Enamel Fireside Camp Mug',
      price: 18,
      note: 'Vintage rimmed enamel mug perfect for hot cocoa and hikes.',
      imageUrl: 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=640&q=80',
      buyUrl: buildShoppingLink('Vintage enamel camp coffee mug'),
      sourceLabel: 'Gift Pick',
      category: 'mug',
      rating: 4.8,
    },
  ],
  lamp: [
    {
      id: 'cur_lamp_amber',
      title: 'Warm Amber Mushroom Table Lamp',
      price: 34,
      note: 'Soft glowing glass shade that instantly warms any nightstand.',
      imageUrl: 'https://images.unsplash.com/photo-1507473885765-e6ed057f782c?auto=format&fit=crop&w=640&q=80',
      buyUrl: buildShoppingLink('Warm amber mushroom glass table lamp'),
      sourceLabel: 'Gift Pick',
      category: 'lamp',
      rating: 4.9,
    },
    {
      id: 'cur_lamp_brass',
      title: 'Cordless Brass Touch Desk Lamp',
      price: 29,
      note: 'Rechargeable bedside lamp with 3 warm dimming levels.',
      imageUrl: 'https://images.unsplash.com/photo-1513506003901-1e6a229e2d15?auto=format&fit=crop&w=640&q=80',
      buyUrl: buildShoppingLink('Cordless brass touch dimmer desk lamp'),
      sourceLabel: 'Gift Pick',
      category: 'lamp',
      rating: 4.8,
    },
    {
      id: 'cur_lamp_salt',
      title: 'Himalayan Salt Glow Lamp',
      price: 24,
      note: 'Hand-carved crystal night lamp with dimmable wooden base.',
      imageUrl: 'https://images.unsplash.com/photo-1540932239986-30128078f3c5?auto=format&fit=crop&w=640&q=80',
      buyUrl: buildShoppingLink('Himalayan salt lamp dimmable wood base'),
      sourceLabel: 'Gift Pick',
      category: 'lamp',
      rating: 4.7,
    },
    {
      id: 'cur_lamp_sunset',
      title: 'Sunset Ambient Projection Lamp',
      price: 19,
      note: 'Cozy golden-hour wall glow for reading corners and rooms.',
      imageUrl: 'https://images.unsplash.com/photo-1524484485831-a92ffc0de03f?auto=format&fit=crop&w=640&q=80',
      buyUrl: buildShoppingLink('Sunset projection ambient LED lamp'),
      sourceLabel: 'Gift Pick',
      category: 'lamp',
      rating: 4.6,
    },
  ],
  candle: [
    {
      id: 'cur_candle_pine',
      title: 'Amber Glass Pine Soy Candle',
      price: 28,
      note: 'Warm cedarwood, vanilla, and fresh winter pine aroma.',
      imageUrl: GIFT_IMAGES.photo_candle,
      buyUrl: buildShoppingLink('Amber glass pine soy candle'),
      sourceLabel: 'Workshop Pick',
      category: 'candle',
      rating: 4.9,
    },
    {
      id: 'cur_candle_wood',
      title: 'Crackling Wood-Wick Cedar Candle',
      price: 24,
      note: 'Gentle fireplace crackle with roasted amber and sandalwood.',
      imageUrl: 'https://images.unsplash.com/photo-1603006905003-be475563bc59?auto=format&fit=crop&w=640&q=80',
      buyUrl: buildShoppingLink('Wood wick cedarwood scented candle'),
      sourceLabel: 'Gift Pick',
      category: 'candle',
      rating: 4.8,
    },
    {
      id: 'cur_candle_taper',
      title: 'Beeswax Dinner Taper Candle Set',
      price: 20,
      note: 'Hand-dipped honey-scented tapers for cozy winter tables.',
      imageUrl: 'https://images.unsplash.com/photo-1602874801007-bd458bb1b8b6?auto=format&fit=crop&w=640&q=80',
      buyUrl: buildShoppingLink('Beeswax taper candles gift set'),
      sourceLabel: 'Gift Pick',
      category: 'candle',
      rating: 4.8,
    },
  ],
  scarf: [
    {
      id: 'cur_scarf_merino',
      title: 'Oatmeal Merino Wool Scarf',
      price: 38,
      note: 'Ultra-soft brushed knit made for chilly evening walks.',
      imageUrl: GIFT_IMAGES.photo_scarf,
      buyUrl: buildShoppingLink('Oatmeal merino wool winter scarf'),
      sourceLabel: 'Workshop Pick',
      category: 'scarf',
      rating: 4.8,
    },
    {
      id: 'cur_scarf_plaid',
      title: 'Brushed Plaid Cashmere-Feel Scarf',
      price: 26,
      note: 'Oversized tartan wrap in warm camel and burgundy.',
      imageUrl: 'https://images.unsplash.com/photo-1520903920243-00d872a2d1c9?auto=format&fit=crop&w=640&q=80',
      buyUrl: buildShoppingLink('Oversized brushed plaid winter scarf'),
      sourceLabel: 'Gift Pick',
      category: 'scarf',
      rating: 4.7,
    },
  ],
  kitchen: [
    {
      id: 'cur_kit_teapot',
      title: 'Cast Iron Loose-Leaf Teapot',
      price: 38,
      note: 'Keeps herbal tea and spiced chai steaming hot for hours.',
      imageUrl: GIFT_IMAGES.photo_teapot,
      buyUrl: buildShoppingLink('Cast iron loose leaf teapot'),
      sourceLabel: 'Workshop Pick',
      category: 'kitchen',
      rating: 4.9,
    },
    {
      id: 'cur_kit_cocoa',
      title: 'Artisan Spiced Hot Cocoa Tin',
      price: 19,
      note: 'Single-origin dark chocolate blended with cardamom & orange.',
      imageUrl: 'preset:art_cocoa',
      buyUrl: buildShoppingLink('Artisan spiced dark hot cocoa tin'),
      sourceLabel: 'Workshop Pick',
      category: 'kitchen',
      rating: 4.8,
    },
  ],
  books: [
    {
      id: 'cur_book_winter',
      title: 'Illustrated Winter Essays Hardcover',
      price: 24,
      note: 'A soothing fireside anthology wrapped in cloth binding.',
      imageUrl: 'preset:art_book',
      buyUrl: buildShoppingLink('Illustrated winter essays hardcover book'),
      sourceLabel: 'Workshop Pick',
      category: 'books',
      rating: 4.8,
    },
    {
      id: 'cur_book_journal',
      title: 'Leather Dot-Grid Field Journal',
      price: 22,
      note: 'Stitched lay-flat notebook for travel notes and sketches.',
      imageUrl: 'preset:art_journal',
      buyUrl: buildShoppingLink('Leather stitched dot grid journal'),
      sourceLabel: 'Workshop Pick',
      category: 'books',
      rating: 4.8,
    },
  ],
  general: [
    {
      id: 'cur_gen_vinyl',
      title: 'Classic Winter Jazz Vinyl LP',
      price: 32,
      note: 'Warm crackling grooves for snowed-in evenings.',
      imageUrl: 'preset:art_vinyl',
      buyUrl: buildShoppingLink('Classic winter jazz vinyl LP'),
      sourceLabel: 'Workshop Pick',
      category: 'music',
      rating: 4.9,
    },
  ],
};

const CURATED_FALLBACK: ExternalWishSuggestion[] = [
  ...CURATED_BY_TOPIC.mug.slice(0, 1),
  ...CURATED_BY_TOPIC.candle.slice(0, 1),
  ...CURATED_BY_TOPIC.scarf.slice(0, 1),
  ...CURATED_BY_TOPIC.kitchen.slice(0, 2),
  ...CURATED_BY_TOPIC.books.slice(0, 2),
  ...CURATED_BY_TOPIC.general,
];

const TOPIC_ALIASES: Array<{ topic: keyof typeof CURATED_BY_TOPIC; keywords: string[]; dummySlugs: string[] }> = [
  {
    topic: 'watch',
    keywords: ['watch', 'watches', 'timepiece', 'wristwatch', 'clock'],
    dummySlugs: ['mens-watches', 'womens-watches'],
  },
  {
    topic: 'perfume',
    keywords: ['perfume', 'perfumes', 'fragrance', 'fragrances', 'cologne', 'scent', 'scented', 'eau de parfum', 'mist'],
    dummySlugs: ['fragrances'],
  },
  {
    topic: 'mug',
    keywords: ['mug', 'mugs', 'cup', 'cups', 'coffee', 'tumbler', 'latte', 'espresso', 'tea cup'],
    dummySlugs: ['kitchen-accessories'],
  },
  {
    topic: 'lamp',
    keywords: ['lamp', 'lamps', 'light', 'lighting', 'nightlight', 'desk lamp', 'bedside'],
    dummySlugs: ['home-decoration'],
  },
  {
    topic: 'candle',
    keywords: ['candle', 'candles', 'wax', 'incense', 'diffuser'],
    dummySlugs: ['home-decoration'],
  },
  {
    topic: 'scarf',
    keywords: ['scarf', 'scarves', 'wool', 'knit', 'shawl', 'beanie', 'gloves', 'cozy'],
    dummySlugs: ['womens-bags', 'sunglasses'],
  },
  {
    topic: 'kitchen',
    keywords: ['kitchen', 'cook', 'cooking', 'bake', 'baking', 'teapot', 'tea', 'utensil', 'kettle', 'pan', 'knife', 'blender', 'whisk'],
    dummySlugs: ['kitchen-accessories'],
  },
  {
    topic: 'books',
    keywords: ['book', 'books', 'novel', 'novels', 'read', 'reading', 'story', 'essay', 'essays', 'poetry', 'journal', 'diary', 'notebook', 'author', 'paperback', 'hardcover', 'comic', 'manga'],
    dummySlugs: [],
  },
];

function detectTopic(query: string, category?: string): {
  topic: string | null;
  isBookQuery: boolean;
  dummySlugs: string[];
} {
  const q = query.trim().toLowerCase();
  const cat = (category ?? '').trim().toLowerCase();

  if (cat === 'books' && !q) {
    return { topic: 'books', isBookQuery: true, dummySlugs: [] };
  }

  for (const rule of TOPIC_ALIASES) {
    if (q && rule.keywords.some((kw) => q.includes(kw))) {
      return {
        topic: rule.topic,
        isBookQuery: rule.topic === 'books',
        dummySlugs: rule.dummySlugs,
      };
    }
  }

  if (cat === 'watches') return { topic: 'watch', isBookQuery: false, dummySlugs: ['mens-watches', 'womens-watches'] };
  if (cat === 'fragrance') return { topic: 'perfume', isBookQuery: false, dummySlugs: ['fragrances'] };
  if (cat === 'kitchen') return { topic: 'kitchen', isBookQuery: false, dummySlugs: ['kitchen-accessories'] };
  if (cat === 'home') return { topic: 'lamp', isBookQuery: false, dummySlugs: ['home-decoration'] };

  return { topic: null, isBookQuery: false, dummySlugs: [] };
}

async function fetchJsonWithTimeout<T>(url: string): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'SecretSantaSorted/1.0' },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface DummyJsonProduct {
  id: number;
  title: string;
  description?: string;
  price: number;
  category?: string;
  rating?: number;
  thumbnail?: string;
  brand?: string;
  tags?: string[];
}

interface OpenLibraryDoc {
  key?: string;
  title?: string;
  author_name?: string[];
  cover_i?: number;
  first_publish_year?: number;
  language?: string[];
}

const CATEGORY_TO_DUMMYJSON: Record<string, string[]> = {
  trending: ['home-decoration', 'kitchen-accessories', 'fragrances', 'sunglasses'],
  home: ['home-decoration', 'furniture'],
  kitchen: ['kitchen-accessories'],
  tech: ['mobile-accessories', 'tablets'],
  fragrance: ['fragrances', 'skin-care', 'beauty'],
  fashion: ['mens-watches', 'womens-watches', 'womens-bags', 'sunglasses'],
  bags: ['womens-bags'],
  watches: ['mens-watches', 'womens-watches'],
  books: [],
};

function mapDummyProduct(p: DummyJsonProduct): ExternalWishSuggestion | null {
  const title = p.title?.trim();
  if (!title) return null;
  const price = Math.max(5, Math.round(Number(p.price) || 25));
  const rawDesc = (p.description ?? '').trim();
  const note = rawDesc
    ? rawDesc.length > 140
      ? `${rawDesc.slice(0, 137).trim()}…`
      : rawDesc
    : `Popular ${p.category?.replace(/-/g, ' ') || 'gift'} pick${p.brand ? ` by ${p.brand}` : ''}.`;
  const thumb = p.thumbnail && p.thumbnail.startsWith('https://') ? p.thumbnail : GIFT_IMAGES.photo_mug;

  return {
    id: `dj_${p.id}`,
    title: title.slice(0, 78),
    price,
    note,
    imageUrl: thumb,
    buyUrl: buildShoppingLink(`${title}${p.brand ? ` ${p.brand}` : ''}`),
    sourceLabel: 'Live Store',
    category: p.category || 'gift',
    rating: typeof p.rating === 'number' ? Number(p.rating.toFixed(1)) : undefined,
  };
}

function mapOpenLibraryDoc(doc: OpenLibraryDoc, idx: number): ExternalWishSuggestion | null {
  const title = doc.title?.trim();
  if (!title) return null;
  // Filter out non-English entries when language metadata is present
  if (Array.isArray(doc.language) && doc.language.length > 0 && !doc.language.includes('eng')) {
    return null;
  }
  const author = doc.author_name?.[0] ?? 'Featured Author';
  const year = doc.first_publish_year ? ` (${doc.first_publish_year})` : '';
  const coverUrl = doc.cover_i
    ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg`
    : 'preset:art_book';
  const buyUrl = doc.key
    ? `https://openlibrary.org${doc.key}`
    : `https://openlibrary.org/search?q=${encodeURIComponent(title)}`;
  const price = 16 + ((doc.cover_i ?? idx * 7) % 13);

  return {
    id: `ol_${(doc.key ?? `book_${idx}`).replace(/[^a-zA-Z0-9_]/g, '_')}`,
    title: title.length > 74 ? `${title.slice(0, 71).trim()}…` : title,
    price,
    note: `Book by ${author}${year}. Thoughtful cozy read with cover preview.`,
    imageUrl: coverUrl,
    buyUrl,
    sourceLabel: 'Open Library',
    category: 'books',
    rating: 4.5 + ((idx % 4) * 0.1),
  };
}

export async function fetchExternalWishlistSuggestions(options: {
  query?: string;
  category?: string;
  limit?: number;
  maxPrice?: number;
}): Promise<{ suggestions: ExternalWishSuggestion[]; sourcesUsed: string[] }> {
  const query = (options.query ?? '').trim();
  const category = (options.category ?? 'trending').trim().toLowerCase();
  const limit = Math.min(Math.max(options.limit ?? 12, 4), 20);
  const maxPrice = typeof options.maxPrice === 'number' && options.maxPrice > 0 ? options.maxPrice : Infinity;
  const sourcesUsed = new Set<string>();
  const results: ExternalWishSuggestion[] = [];

  const detected = detectTopic(query, category);

  if (detected.isBookQuery) {
    // Only hit Open Library for book/reading queries!
    const bookQuery = query || 'bestseller fiction winter novel';
    const olData = await fetchJsonWithTimeout<{ docs?: OpenLibraryDoc[] }>(
      `https://openlibrary.org/search.json?q=${encodeURIComponent(bookQuery)}&limit=16&language=eng&fields=title,author_name,cover_i,key,first_publish_year,language`,
    );
    if (olData?.docs?.length) {
      sourcesUsed.add('Open Library');
      // Prefer books that actually have covers
      const sorted = [...olData.docs].sort((a, b) => Number(Boolean(b.cover_i)) - Number(Boolean(a.cover_i)));
      sorted.forEach((doc, idx) => {
        const mapped = mapOpenLibraryDoc(doc, idx);
        if (mapped) results.push(mapped);
      });
    }
    if (results.length < 4 && CURATED_BY_TOPIC.books) {
      sourcesUsed.add('Workshop Pick');
      results.push(...CURATED_BY_TOPIC.books);
    }
  } else if (query) {
    // Product query: search DummyJSON AND any matched category slug (NEVER mix in random books!)
    const keyword = query.toLowerCase().split(/\s+/).filter((w) => w.length >= 3).pop() || query;
    const djSearchFetch = fetchJsonWithTimeout<{ products?: DummyJsonProduct[] }>(
      `https://dummyjson.com/products/search?q=${encodeURIComponent(query)}&limit=12`,
    );
    const djFallbackSearchFetch = query.includes(' ')
      ? fetchJsonWithTimeout<{ products?: DummyJsonProduct[] }>(
          `https://dummyjson.com/products/search?q=${encodeURIComponent(keyword)}&limit=12`,
        )
      : Promise.resolve(null);
    const slugFetches = detected.dummySlugs.slice(0, 2).map((slug) =>
      fetchJsonWithTimeout<{ products?: DummyJsonProduct[] }>(
        `https://dummyjson.com/products/category/${encodeURIComponent(slug)}?limit=10`,
      ),
    );

    const [primary, secondary, ...slugChunks] = await Promise.all([
      djSearchFetch,
      djFallbackSearchFetch,
      ...slugFetches,
    ]);

    const rawProducts: DummyJsonProduct[] = [
      ...(primary?.products ?? []),
      ...(secondary?.products ?? []),
      ...slugChunks.flatMap((c) => c?.products ?? []),
    ];

    if (rawProducts.length > 0) {
      sourcesUsed.add('Live Store');
      // Filter relevance if we didn't match an explicit category slug
      const topicRules = detected.topic ? TOPIC_ALIASES.find((r) => r.topic === detected.topic) : null;
      for (const p of rawProducts) {
        const mapped = mapDummyProduct(p);
        if (!mapped) continue;
        // For "mug" or "lamp", require title/description relevance so unrelated kitchen items don't crowd in
        if (detected.topic === 'mug' || detected.topic === 'lamp' || detected.topic === 'candle') {
          const haystack = `${p.title} ${p.description ?? ''}`.toLowerCase();
          if (topicRules && !topicRules.keywords.some((kw) => haystack.includes(kw))) {
            continue;
          }
        }
        results.push(mapped);
      }
    }

    // Add exact-topic curated gift picks so e.g. "Watch" or "Perfume" always has spot-on affordable items!
    if (detected.topic && CURATED_BY_TOPIC[detected.topic]) {
      sourcesUsed.add('Curated Picks');
      // Prioritize within-budget live products, then exact-topic curated picks!
      const liveWithinBudget = results.filter((r) => r.price <= maxPrice);
      const liveOverBudget = results.filter((r) => r.price > maxPrice);
      const curated = CURATED_BY_TOPIC[detected.topic];
      results.length = 0;
      if (Number.isFinite(maxPrice)) {
        results.push(...liveWithinBudget, ...curated.filter((c) => c.price <= maxPrice));
      } else {
        // On Wishlist browser (no strict budget), show real live items + curated affordable items together!
        results.push(...liveWithinBudget, ...curated, ...liveOverBudget);
      }
    }
  } else {
    // Category browsing on Wishlist modal
    const slugList = CATEGORY_TO_DUMMYJSON[category] ?? CATEGORY_TO_DUMMYJSON.trending;
    const perSlug = Math.max(4, Math.ceil(limit / Math.max(1, slugList.length)));
    const fetches = slugList.slice(0, 3).map((slug) =>
      fetchJsonWithTimeout<{ products?: DummyJsonProduct[] }>(
        `https://dummyjson.com/products/category/${encodeURIComponent(slug)}?limit=${perSlug}`,
      ),
    );
    const olFetch =
      category === 'trending'
        ? fetchJsonWithTimeout<{ docs?: OpenLibraryDoc[] }>(
            'https://openlibrary.org/search.json?q=classic+novel+hardcover&limit=2&language=eng&fields=title,author_name,cover_i,key,first_publish_year,language',
          )
        : Promise.resolve(null);

    const [djResults, olData] = await Promise.all([Promise.all(fetches), olFetch]);
    for (const chunk of djResults) {
      if (chunk?.products?.length) {
        sourcesUsed.add('Live Store');
        for (const p of chunk.products) {
          const mapped = mapDummyProduct(p);
          if (mapped) results.push(mapped);
        }
      }
    }
    if (olData?.docs?.length) {
      sourcesUsed.add('Open Library');
      olData.docs.forEach((doc, idx) => {
        const mapped = mapOpenLibraryDoc(doc, idx);
        if (mapped) results.push(mapped);
      });
    }
  }

  // Deduplicate by lowercase title
  const seen = new Set<string>();
  const unique: ExternalWishSuggestion[] = [];
  for (const item of results) {
    const key = item.title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(item);
  }

  // Only fall back to general curated picks when truly nothing relevant came back
  if (unique.length === 0) {
    sourcesUsed.add('Workshop Pick');
    const qLower = query.toLowerCase();
    for (const item of CURATED_FALLBACK) {
      if (!qLower || item.title.toLowerCase().includes(qLower) || item.note.toLowerCase().includes(qLower)) {
        if (!seen.has(item.title.toLowerCase())) {
          seen.add(item.title.toLowerCase());
          unique.push(item);
        }
      }
    }
    if (unique.length === 0) {
      unique.push(...CURATED_FALLBACK.slice(0, 4));
    }
  }

  return {
    suggestions: unique.slice(0, limit),
    sourcesUsed: Array.from(sourcesUsed),
  };
}

function buildPrompt(input: GiftIdeaInput): string {
  const wishlistSummary =
    input.wishlistHints.length > 0
      ? input.wishlistHints
          .slice(0, 8)
          .map((item) => `- ${item.name} (~${input.currency}${item.price})${item.note ? `: ${item.note}` : ''}`)
          .join('\n')
      : 'No wishlist items added yet.';

  const genderLine = input.genderHint ? `Optional preference note: ${input.genderHint}.` : '';
  const vibeLine = input.extraVibe.trim() ? `Extra mood/interest clue: ${input.extraVibe.trim().slice(0, 200)}.` : '';

  return [
    `Suggest 4 thoughtful, original Christmas gift ideas that can be posted easily to a friend in another city.`,
    `Strict maximum budget: ${input.currency}${input.budget} per gift. Every estimatedPrice MUST be a whole number <= ${input.budget}.`,
    `Do not repeat the exact same item names from the wishlist; use them only as taste inspiration.`,
    genderLine,
    vibeLine,
    `Wishlist taste inspiration:\n${wishlistSummary}`,
    `Keep each title crisp (2-6 words) and each reason warm and short (1 sentence).`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

function normalizeIdeas(raw: unknown, budget: number, sourceLabel = 'Gemini AI'): GiftIdea[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: GiftIdea[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, 80) : '';
    const reason = typeof obj.reason === 'string' ? obj.reason.trim().slice(0, 180) : '';
    const priceNum = Number(obj.estimatedPrice);
    if (!title || !reason || !Number.isFinite(priceNum) || priceNum <= 0) continue;
    cleaned.push({
      title,
      estimatedPrice: Math.min(Math.round(priceNum), Math.max(1, Math.round(budget))),
      reason,
      buyUrl: buildShoppingLink(title),
      sourceLabel,
    });
    if (cleaned.length >= 4) break;
  }
  return cleaned;
}

async function generateViaBedrock(input: GiftIdeaInput): Promise<GiftIdea[]> {
  const modelId = process.env.BEDROCK_MODEL_ID || 'anthropic.claude-3-5-haiku-20241022-v1:0';
  const region = process.env.AWS_REGION || 'us-east-1';

  const sdkName = '@aws-sdk/client-bedrock-runtime';
  const mod = (await import(/* @vite-ignore */ sdkName)) as {
    BedrockRuntimeClient: new (cfg: { region: string }) => {
      send: (cmd: unknown) => Promise<{ body: Uint8Array }>;
    };
    InvokeModelCommand: new (params: {
      modelId: string;
      contentType: string;
      accept: string;
      body: string;
    }) => unknown;
  };

  const client = new mod.BedrockRuntimeClient({ region });
  const prompt = `${buildPrompt(input)}\n\nReturn ONLY a JSON array of objects with keys: title, estimatedPrice, reason.`;

  const body = JSON.stringify({
    anthropic_version: 'bedrock-2023-05-31',
    max_tokens: 512,
    messages: [{ role: 'user', content: prompt }],
  });

  const response = await client.send(
    new mod.InvokeModelCommand({
      modelId,
      contentType: 'application/json',
      accept: 'application/json',
      body,
    }),
  );

  const decoded = JSON.parse(new TextDecoder().decode(response.body)) as {
    content?: Array<{ text?: string }>;
  };
  const text = decoded.content?.[0]?.text ?? '[]';
  const jsonMatch = text.match(/\[[\s\S]*\]/);
  return normalizeIdeas(JSON.parse(jsonMatch ? jsonMatch[0] : '[]'), input.budget, 'AWS Bedrock');
}

let cachedGeminiClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  if (!cachedGeminiClient) {
    cachedGeminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedGeminiClient;
}

async function generateViaGemini(input: GiftIdeaInput): Promise<GiftIdea[]> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('Gemini API key not configured.');
  }

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    system_instruction:
      'You are a warm, tasteful gift curator helping friends pick thoughtful holiday presents within a strict budget. Never ask for personal details.',
    input: buildPrompt(input),
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'Short gift title, 2 to 6 words.' },
            estimatedPrice: { type: 'integer', description: 'Whole number price within budget.' },
            reason: { type: 'string', description: 'Warm one-sentence reason it suits them.' },
          },
          required: ['title', 'estimatedPrice', 'reason'],
        },
      },
    },
  });

  const rawText = interaction.output_text?.trim() || '[]';
  const parsed = JSON.parse(rawText);
  return normalizeIdeas(parsed, input.budget, 'Gemini AI');
}

function deriveSearchTermFromHints(input: GiftIdeaInput): string {
  const raw = input.extraVibe.trim();
  if (raw) return raw;
  const combined = input.wishlistHints.map((w) => `${w.name} ${w.note}`).join(' ').toLowerCase();
  if (combined.includes('watch')) return 'watch';
  if (combined.includes('perfume') || combined.includes('fragrance')) return 'perfume';
  if (combined.includes('mug') || combined.includes('coffee') || combined.includes('tea')) return 'mug';
  if (combined.includes('candle') || combined.includes('scent') || combined.includes('pine')) return 'candle';
  if (combined.includes('book') || combined.includes('essay') || combined.includes('journal') || combined.includes('notebook')) {
    return 'winter book';
  }
  if (combined.includes('lamp') || combined.includes('light')) return 'lamp';
  if (combined.includes('scarf') || combined.includes('wool') || combined.includes('cozy')) return 'scarf';
  return 'kitchen';
}

async function generateViaLiveCatalog(input: GiftIdeaInput): Promise<GiftIdea[]> {
  const searchTerm = deriveSearchTermFromHints(input);
  const wishlistNames = new Set(input.wishlistHints.map((w) => w.name.toLowerCase()));
  const { suggestions } = await fetchExternalWishlistSuggestions({
    query: searchTerm,
    category: 'trending',
    limit: 12,
    maxPrice: input.budget,
  });

  // Strictly keep relevant items within budget
  const withinBudget = suggestions.filter(
    (s) => s.price <= input.budget && !wishlistNames.has(s.title.toLowerCase()),
  );
  const pool = withinBudget.length > 0 ? withinBudget : suggestions.filter((s) => !wishlistNames.has(s.title.toLowerCase()));

  // Light shuffle when > 4 so repeated clicks feel fresh
  const ordered = pool.length > 4 ? [...pool].sort(() => Math.random() - 0.5) : pool;

  return ordered.slice(0, 4).map((item) => ({
    title: item.title,
    estimatedPrice: Math.max(1, Math.round(item.price)),
    reason: item.note,
    imageUrl: item.imageUrl,
    buyUrl: item.buyUrl,
    sourceLabel: item.sourceLabel,
    category: item.category,
    rating: item.rating,
  }));
}

export async function suggestGiftIdeas(input: GiftIdeaInput): Promise<GiftIdea[]> {
  if (process.env.AI_BACKEND === 'bedrock') {
    try {
      const ideas = await generateViaBedrock(input);
      if (ideas.length > 0) return ideas;
    } catch {
      // Fall through cleanly to live external catalog
    }
  } else if (getGeminiClient()) {
    try {
      const ideas = await generateViaGemini(input);
      if (ideas.length > 0) return ideas;
    } catch {
      // Fall through cleanly to live external catalog
    }
  }

  return generateViaLiveCatalog(input);
}
