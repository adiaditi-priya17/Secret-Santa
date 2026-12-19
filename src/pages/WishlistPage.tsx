import { useEffect, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  ExternalLink,
  Pencil,
  Plus,
  Search,
  Shuffle,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { ExternalWishSuggestion, WishlistItem } from '../../shared/types.ts';
import { GIFT_IMAGES } from '../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { atmosphereAudio } from '../lib/atmosphere.ts';
import { GIFT_IMAGE_OPTIONS, GiftArtwork } from '../components/GiftArtwork.tsx';

const SUGGESTION_CATEGORIES = [
  { id: 'trending', label: 'Trending', emoji: '🔥' },
  { id: 'home', label: 'Cozy Home', emoji: '🕯️' },
  { id: 'books', label: 'Books', emoji: '📚' },
  { id: 'kitchen', label: 'Kitchen', emoji: '☕' },
  { id: 'fragrance', label: 'Fragrance', emoji: '🌸' },
  { id: 'tech', label: 'Tech & Audio', emoji: '🎧' },
  { id: 'watches', label: 'Watches', emoji: '⌚' },
  { id: 'bags', label: 'Bags', emoji: '👜' },
];

interface WishlistPageProps {
  onCountChanged?: (count: number) => void;
}

export function WishlistPage({ onCountChanged }: WishlistPageProps) {
  const [items, setItems] = useState<WishlistItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Add / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<'discover' | 'custom'>('discover');
  const [editing, setEditing] = useState<WishlistItem | null>(null);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('25');
  const [note, setNote] = useState('');
  const [image, setImage] = useState<string>(GIFT_IMAGES.photo_mug);
  const [customUrl, setCustomUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // External gift discovery state (inside the Add wish modal)
  const [activeCategory, setActiveCategory] = useState('trending');
  const [searchQuery, setSearchQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [suggestions, setSuggestions] = useState<ExternalWishSuggestion[]>([]);
  const [sugLoadedOnce, setSugLoadedOnce] = useState(false);
  const [sugLoading, setSugLoading] = useState(false);
  const [addingSugId, setAddingSugId] = useState<string | null>(null);
  const [addedTitles, setAddedTitles] = useState<Set<string>>(new Set());
  const [spotlightSug, setSpotlightSug] = useState<ExternalWishSuggestion | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2800);
  };

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getWishlist();
      setItems(data);
      setAddedTitles(new Set(data.map((i) => i.name.toLowerCase())));
      onCountChanged?.(data.length);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load your wishlist.');
    } finally {
      setLoading(false);
    }
  };

  const loadSuggestions = async (opts: { q?: string; category?: string }) => {
    setSugLoading(true);
    try {
      const data = await api.getWishlistSuggestions({
        q: opts.q,
        category: opts.category ?? 'trending',
        limit: 8,
      });
      setSuggestions(data.suggestions);
      setSugLoadedOnce(true);
    } catch {
      setSuggestions([]);
    } finally {
      setSugLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCategoryPick = (catId: string) => {
    setActiveCategory(catId);
    setAppliedQuery('');
    setSearchQuery('');
    setSpotlightSug(null);
    loadSuggestions({ category: catId });
  };

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    setAppliedQuery(trimmed);
    setSpotlightSug(null);
    loadSuggestions({ q: trimmed, category: activeCategory });
  };

  const handleSurpriseMe = () => {
    if (suggestions.length === 0) return;
    const pick = suggestions[Math.floor(Math.random() * suggestions.length)];
    setSpotlightSug(pick);
    atmosphereAudio.playWrapChime();
  };

  const handleQuickAddSuggestion = async (sug: ExternalWishSuggestion) => {
    setAddingSugId(sug.id);
    setFormError(null);
    try {
      const created = await api.addWish({
        name: sug.title,
        price: sug.price,
        note: sug.note,
        image: sug.imageUrl,
      });
      setItems((prev) => {
        const next = [created, ...prev];
        onCountChanged?.(next.length);
        return next;
      });
      setAddedTitles((prev) => {
        const next = new Set(prev);
        next.add(created.name.toLowerCase());
        return next;
      });
      atmosphereAudio.playWrapChime();
      showToast(`Added "${sug.title}" to your wishlist!`);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Could not add that suggestion.');
    } finally {
      setAddingSugId(null);
    }
  };

  const handleCustomizeSuggestion = (sug: ExternalWishSuggestion) => {
    setName(sug.title);
    setPrice(String(sug.price));
    setNote(sug.note);
    const isPreset = GIFT_IMAGE_OPTIONS.some((o) => o.value === sug.imageUrl);
    setImage(isPreset ? sug.imageUrl : 'preset:art_book');
    setCustomUrl(isPreset ? '' : sug.imageUrl);
    setFormError(null);
    setModalTab('custom');
  };

  const openAdd = () => {
    setEditing(null);
    setName('');
    setPrice('28');
    setNote('');
    setImage(GIFT_IMAGES.photo_mug);
    setCustomUrl('');
    setFormError(null);
    setSpotlightSug(null);
    setModalTab('discover');
    setModalOpen(true);
    if (!sugLoadedOnce) {
      loadSuggestions({ category: activeCategory });
    }
  };

  const openEdit = (item: WishlistItem) => {
    setEditing(item);
    setName(item.name);
    setPrice(String(item.price));
    setNote(item.note);
    const isPreset = GIFT_IMAGE_OPTIONS.some((o) => o.value === item.image);
    setImage(isPreset ? item.image : 'preset:art_book');
    setCustomUrl(isPreset ? '' : item.image);
    setFormError(null);
    setModalTab('custom');
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    const chosenImage = customUrl.trim() ? customUrl.trim() : image;
    try {
      if (editing) {
        const updated = await api.updateWish(editing.id, {
          name,
          price: Number(price),
          note,
          image: chosenImage,
        });
        setItems((prev) => prev.map((w) => (w.id === updated.id ? updated : w)));
        showToast(`Updated "${updated.name}"!`);
      } else {
        const created = await api.addWish({
          name,
          price: Number(price),
          note,
          image: chosenImage,
        });
        setItems((prev) => {
          const next = [created, ...prev];
          onCountChanged?.(next.length);
          return next;
        });
        setAddedTitles((prev) => {
          const next = new Set(prev);
          next.add(created.name.toLowerCase());
          return next;
        });
        atmosphereAudio.playWrapChime();
        showToast(`Added "${created.name}" to your wishlist!`);
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Could not save that wish.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async (id: string) => {
    try {
      await api.deleteWish(id);
      setItems((prev) => {
        const next = prev.filter((w) => w.id !== id);
        setAddedTitles(new Set(next.map((i) => i.name.toLowerCase())));
        onCountChanged?.(next.length);
        return next;
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not remove that wish.');
    }
  };

  return (
    <div className="space-y-8">
      {/* Floating celebratory toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.95 }}
            className="fixed bottom-6 right-6 z-[60] flex items-center gap-2 rounded-2xl border border-[#7ae0a4]/45 bg-[#0e2620]/95 px-5 py-3 text-sm font-semibold text-[#9ff0be] shadow-2xl backdrop-blur-md"
          >
            <Check className="h-4 w-4 shrink-0" />
            <span>{toast}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e8be6b]/25 bg-[#e8be6b]/10 px-3 py-1 text-[11px] font-semibold tracking-wider text-[#f4d38c] uppercase">
            <Sparkles className="h-3 w-3" />
            <span>Your Secret Gift Board</span>
          </span>
          <h1 className="mt-2.5 font-display text-3xl font-medium text-[#f4efe6] sm:text-4xl">
            My Wishlist
          </h1>
          <p className="mt-1.5 text-sm text-[#b7c2cc]">
            Shared only with whoever draws your alias.{' '}
            <span className="tabular-nums font-medium text-[#f4efe6]">
              {items.length} {items.length === 1 ? 'wish' : 'wishes'} saved.
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={openAdd}
          className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#e8be6b] px-5 text-sm font-semibold text-[#0a1520] shadow-[0_6px_22px_rgba(232,190,107,0.2)] transition-all hover:scale-[1.02] hover:bg-[#f4d38c] whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          <span>Add custom wish</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#c83e4d]/40 bg-[#c83e4d]/10 px-4 py-3 text-sm text-[#f7b5bc]"
        >
          {error}
        </div>
      )}

      {/* Saved Wishlist Grid */}
      {loading ? (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-80 rounded-2xl border border-[#e8be6b]/12 bg-[#0c1a29] animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-3xl border border-[#e8be6b]/18 bg-gradient-to-b from-[#0e1f31] to-[#091521] px-6 py-16 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#e8be6b]/25 bg-[#112438] text-[#f4d38c]">
            <Sparkles className="h-6 w-6" />
          </div>
          <h2 className="mt-4 font-display text-2xl text-[#f4efe6]">Your wishlist is empty</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#b7c2cc]">
            Open Add custom wish to browse real gift ideas &amp; books or write your own wishes.
          </p>
          <button
            type="button"
            onClick={openAdd}
            className="mt-6 inline-flex h-11 items-center gap-2 rounded-xl bg-[#e8be6b] px-6 text-sm font-semibold text-[#0a1520] hover:bg-[#f4d38c]"
          >
            <Plus className="h-4 w-4" />
            <span>Add your first wish</span>
          </button>
        </div>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => {
            const shoppingUrl = `https://www.google.com/search?tbm=shop&q=${encodeURIComponent(item.name)}`;
            return (
              <motion.article
                key={item.id}
                layout
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                className="group flex flex-col overflow-hidden rounded-2xl border border-[#e8be6b]/18 bg-gradient-to-b from-[#102235] to-[#0b1826] transition-all duration-200 hover:-translate-y-1 hover:border-[#e8be6b]/45 hover:shadow-[0_16px_40px_rgba(2,7,14,0.45)]"
              >
                <GiftArtwork image={item.image} alt={item.name} className="aspect-[4/3] w-full" />
                <div className="flex flex-1 flex-col justify-between p-5">
                  <div>
                    <div className="flex items-baseline justify-between gap-3">
                      <h2 className="text-base font-semibold text-[#f4efe6] truncate">{item.name}</h2>
                      <span className="rounded-full border border-[#e8be6b]/30 bg-[#e8be6b]/10 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[#f4d38c] shrink-0">
                        ${item.price}
                      </span>
                    </div>
                    <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-[#b7c2cc]">
                      {item.note || 'No extra note added.'}
                    </p>
                  </div>

                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#e8be6b]/12 pt-4 text-xs font-medium">
                    <div className="flex items-center gap-4">
                      <button
                        type="button"
                        onClick={() => openEdit(item)}
                        className="inline-flex items-center gap-1.5 text-[#d8dfe6] hover:text-[#f4d38c]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemove(item.id)}
                        className="inline-flex items-center gap-1.5 text-[#9fb0c0] hover:text-[#f29aa3]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Remove</span>
                      </button>
                    </div>
                    <a
                      href={shoppingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#e8be6b] hover:text-[#f4d38c] hover:underline"
                    >
                      <span>Find online</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              </motion.article>
            );
          })}
        </div>
      )}

      {/* Add / Edit Wish Modal — with Discover Real Gifts & Books built right inside! */}
      <AnimatePresence>
        {modalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.button
              type="button"
              aria-label="Close dialog"
              onClick={() => setModalOpen(false)}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-[#03080e]/82 backdrop-blur-sm"
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="wish-modal-title"
              initial={{ opacity: 0, scale: 0.94, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              transition={{ type: 'spring', stiffness: 320, damping: 28 }}
              className={`relative z-10 max-h-[90vh] w-full overflow-y-auto rounded-3xl border border-[#e8be6b]/30 bg-gradient-to-b from-[#102235] via-[#0b1826] to-[#08121d] shadow-[0_32px_90px_rgba(2,7,14,0.85)] ${
                !editing && modalTab === 'discover' ? 'max-w-4xl' : 'max-w-lg'
              }`}
            >
              {/* Top accent bar */}
              <div className="h-1.5 w-full bg-gradient-to-r from-[#e8be6b]/20 via-[#f4d38c] to-[#e8be6b]/20" />

              <div className="p-6 sm:p-8">
                {/* Modal header */}
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h2 id="wish-modal-title" className="font-display text-2xl font-medium text-[#f4efe6] sm:text-3xl">
                      {editing ? 'Edit wish' : 'Add a wish'}
                    </h2>
                    {!editing && (
                      <p className="mt-1 text-xs text-[#b7c2cc]">
                        Browse real gifts &amp; books or create your own custom wish.
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    aria-label="Close dialog"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#e8be6b]/15 bg-[#08131f]/70 text-[#b7c2cc] hover:border-[#e8be6b]/45 hover:text-[#f4efe6]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* Mode switcher (Add mode only) */}
                {!editing && (
                  <div
                    role="tablist"
                    className="mt-5 inline-flex items-center gap-1 rounded-xl border border-[#e8be6b]/20 bg-[#08131f] p-1"
                  >
                    <button
                      role="tab"
                      type="button"
                      aria-selected={modalTab === 'discover'}
                      onClick={() => {
                        setModalTab('discover');
                        setFormError(null);
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                        modalTab === 'discover'
                          ? 'bg-[#173047] text-[#f4d38c]'
                          : 'text-[#b7c2cc] hover:text-[#f4efe6]'
                      }`}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>Discover gifts &amp; books</span>
                    </button>
                    <button
                      role="tab"
                      type="button"
                      aria-selected={modalTab === 'custom'}
                      onClick={() => {
                        setModalTab('custom');
                        setFormError(null);
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                        modalTab === 'custom'
                          ? 'bg-[#173047] text-[#f4d38c]'
                          : 'text-[#b7c2cc] hover:text-[#f4efe6]'
                      }`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span>Custom wish form</span>
                    </button>
                  </div>
                )}

                {formError && (
                  <p role="alert" className="mt-4 rounded-xl border border-[#f29aa3]/35 bg-[#f29aa3]/10 px-3.5 py-2 text-xs text-[#ffb8c0]">
                    {formError}
                  </p>
                )}

                {/* TAB 1: Discover Real Gifts & Books */}
                {!editing && modalTab === 'discover' ? (
                  <div className="mt-6 space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <form onSubmit={handleSearch} className="flex flex-1 flex-wrap gap-2">
                        <div className="relative min-w-[200px] flex-1">
                          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7f91a2]" />
                          <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search real gifts, watches, perfumes, books…"
                            className="h-10 w-full rounded-xl border border-[#e8be6b]/22 bg-[#08131f] pl-10 pr-4 text-sm text-[#f4efe6] placeholder:text-[#6f8294] focus:border-[#e8be6b] focus:outline-none"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={sugLoading}
                          className="h-10 rounded-xl bg-[#e8be6b] px-5 text-xs font-semibold text-[#0a1520] hover:bg-[#f4d38c] disabled:opacity-60 whitespace-nowrap"
                        >
                          {sugLoading ? 'Searching…' : 'Search'}
                        </button>
                      </form>

                      <button
                        type="button"
                        onClick={handleSurpriseMe}
                        disabled={suggestions.length === 0 || sugLoading}
                        className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#e8be6b]/35 bg-[#12263b] px-4 text-xs font-semibold text-[#f4d38c] transition-all hover:border-[#e8be6b] hover:bg-[#e8be6b]/15 disabled:opacity-50 whitespace-nowrap"
                      >
                        <Shuffle className="h-3.5 w-3.5" />
                        <span>Surprise me!</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {SUGGESTION_CATEGORIES.map((cat) => {
                        const active = !appliedQuery && activeCategory === cat.id;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => handleCategoryPick(cat.id)}
                            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-all ${
                              active
                                ? 'border-[#e8be6b] bg-[#e8be6b]/18 text-[#f4d38c]'
                                : 'border-[#e8be6b]/15 bg-[#08131f]/75 text-[#c7d2dc] hover:border-[#e8be6b]/45 hover:text-[#f4efe6]'
                            }`}
                          >
                            <span>{cat.emoji}</span>
                            <span>{cat.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Surprise Spotlight */}
                    <AnimatePresence>
                      {spotlightSug && (
                        <motion.div
                          initial={{ opacity: 0, y: -8, scale: 0.98 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: -6 }}
                          className="flex flex-col gap-4 overflow-hidden rounded-2xl border-2 border-[#e8be6b]/55 bg-gradient-to-r from-[#1a334d] via-[#12263b] to-[#0c1a29] p-4 shadow-[0_0_28px_rgba(232,190,107,0.18)] sm:flex-row sm:items-center"
                        >
                          <GiftArtwork
                            image={spotlightSug.imageUrl}
                            alt={spotlightSug.title}
                            className="h-24 w-24 shrink-0 rounded-xl border border-[#e8be6b]/30"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#f4d38c]">
                              ✨ Surprise Pick · {spotlightSug.sourceLabel}
                            </p>
                            <h3 className="mt-0.5 font-display text-xl text-[#f4efe6]">
                              {spotlightSug.title}
                            </h3>
                            <p className="mt-1 line-clamp-2 text-xs text-[#c7d2dc]">
                              {spotlightSug.note}
                            </p>
                            <div className="mt-3 flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleQuickAddSuggestion(spotlightSug)}
                                disabled={
                                  addingSugId === spotlightSug.id ||
                                  addedTitles.has(spotlightSug.title.toLowerCase())
                                }
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#e8be6b] px-3.5 text-xs font-semibold text-[#0a1520] hover:bg-[#f4d38c] disabled:opacity-60"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                <span>
                                  {addedTitles.has(spotlightSug.title.toLowerCase())
                                    ? 'In wishlist'
                                    : `Add ($${spotlightSug.price})`}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCustomizeSuggestion(spotlightSug)}
                                className="h-8 rounded-lg border border-[#e8be6b]/30 px-3 text-xs font-medium text-[#d8dfe6] hover:border-[#e8be6b]"
                              >
                                Edit before saving
                              </button>
                              <a
                                href={spotlightSug.buyUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#e8be6b]/25 px-3 text-xs font-medium text-[#f4d38c] hover:border-[#e8be6b]"
                              >
                                <span>View online</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {/* Discovery Cards Grid */}
                    {sugLoading ? (
                      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        {[1, 2, 3, 4].map((n) => (
                          <div
                            key={n}
                            className="h-60 rounded-2xl border border-[#e8be6b]/12 bg-[#0c1a29] animate-pulse"
                          />
                        ))}
                      </div>
                    ) : (
                      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        {suggestions.map((sug) => {
                          const alreadyAdded = addedTitles.has(sug.title.toLowerCase());
                          return (
                            <article
                              key={sug.id}
                              className="group flex flex-col overflow-hidden rounded-2xl border border-[#e8be6b]/18 bg-[#0b1826] transition-colors hover:border-[#e8be6b]/50"
                            >
                              <div className="relative">
                                <GiftArtwork
                                  image={sug.imageUrl}
                                  alt={sug.title}
                                  className="aspect-[4/3] w-full"
                                />
                                <span className="absolute left-2 top-2 rounded-full border border-[#e8be6b]/25 bg-[#08131f]/88 px-2 py-0.5 text-[10px] font-semibold text-[#f4d38c] backdrop-blur-sm">
                                  {sug.sourceLabel}
                                </span>
                                {typeof sug.rating === 'number' && (
                                  <span className="absolute right-2 top-2 inline-flex items-center gap-0.5 rounded-full bg-[#08131f]/88 px-2 py-0.5 text-[10px] font-semibold text-[#ffd28f] backdrop-blur-sm">
                                    <Star className="h-2.5 w-2.5 fill-current" />
                                    {sug.rating}
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-1 flex-col justify-between p-3.5">
                                <div>
                                  <div className="flex items-baseline justify-between gap-2">
                                    <h3 className="text-xs font-semibold text-[#f4efe6] line-clamp-1">
                                      {sug.title}
                                    </h3>
                                    <span className="text-xs font-semibold tabular-nums text-[#e8be6b] shrink-0">
                                      ${sug.price}
                                    </span>
                                  </div>
                                  <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[#9fb0c0]">
                                    {sug.note}
                                  </p>
                                </div>
                                <div className="mt-3 flex flex-col gap-1.5">
                                  <button
                                    type="button"
                                    disabled={addingSugId === sug.id || alreadyAdded}
                                    onClick={() => handleQuickAddSuggestion(sug)}
                                    className={`inline-flex h-8 w-full items-center justify-center gap-1 rounded-lg text-[11px] font-semibold transition-colors ${
                                      alreadyAdded
                                        ? 'border border-[#7ae0a4]/35 bg-[#7ae0a4]/12 text-[#9ff0be]'
                                        : 'bg-[#e8be6b] text-[#0a1520] hover:bg-[#f4d38c] disabled:opacity-60'
                                    }`}
                                  >
                                    {alreadyAdded ? (
                                      <>
                                        <Check className="h-3 w-3" />
                                        <span>In wishlist</span>
                                      </>
                                    ) : (
                                      <>
                                        <Plus className="h-3 w-3" />
                                        <span>
                                          {addingSugId === sug.id ? 'Adding…' : 'Add to wishlist'}
                                        </span>
                                      </>
                                    )}
                                  </button>
                                  <div className="flex gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleCustomizeSuggestion(sug)}
                                      className="h-7 flex-1 rounded-lg border border-[#e8be6b]/18 text-[10px] font-medium text-[#c7d2dc] hover:border-[#e8be6b]/45 hover:text-[#f4efe6]"
                                    >
                                      Customize
                                    </button>
                                    <a
                                      href={sug.buyUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex h-7 flex-1 items-center justify-center gap-1 rounded-lg border border-[#e8be6b]/20 text-[10px] font-medium text-[#e8be6b] hover:border-[#e8be6b]/55 hover:text-[#f4d38c]"
                                    >
                                      <span>View</span>
                                      <ExternalLink className="h-2.5 w-2.5" />
                                    </a>
                                  </div>
                                </div>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex items-center justify-end border-t border-[#e8be6b]/12 pt-4">
                      <button
                        type="button"
                        onClick={() => setModalOpen(false)}
                        className="h-10 rounded-xl border border-[#e8be6b]/25 px-5 text-xs font-semibold text-[#d8dfe6] hover:border-[#e8be6b]/55"
                      >
                        Done
                      </button>
                    </div>
                  </div>
                ) : (
                  /* TAB 2: Custom Wish Form (also used for Editing) */
                  <form onSubmit={handleSave} className="mt-6 space-y-5">
                    <div className="grid gap-4 sm:grid-cols-3">
                      <div className="sm:col-span-2">
                        <label htmlFor="wish-name" className="block text-xs font-medium text-[#d8dfe6]">
                          Gift name
                        </label>
                        <input
                          id="wish-name"
                          type="text"
                          required
                          maxLength={80}
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="Ceramic pour-over dripper"
                          className="mt-2 h-11 w-full rounded-xl border border-[#e8be6b]/20 bg-[#08131f] px-4 text-sm text-[#f4efe6] placeholder:text-[#6f8294] focus:border-[#e8be6b]"
                        />
                      </div>
                      <div>
                        <label htmlFor="wish-price" className="block text-xs font-medium text-[#d8dfe6]">
                          Approx. price ($)
                        </label>
                        <input
                          id="wish-price"
                          type="number"
                          min={1}
                          max={2000}
                          required
                          value={price}
                          onChange={(e) => setPrice(e.target.value)}
                          className="mt-2 h-11 w-full rounded-xl border border-[#e8be6b]/20 bg-[#08131f] px-4 text-sm tabular-nums text-[#f4efe6] focus:border-[#e8be6b]"
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="wish-note" className="block text-xs font-medium text-[#d8dfe6]">
                        Short note (colour, size, or vibe)
                      </label>
                      <textarea
                        id="wish-note"
                        rows={2}
                        maxLength={240}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="Earthy stoneware or matte dark green if you spot one."
                        className="mt-2 w-full rounded-xl border border-[#e8be6b]/20 bg-[#08131f] px-4 py-3 text-sm text-[#f4efe6] placeholder:text-[#6f8294] focus:border-[#e8be6b]"
                      />
                    </div>

                    <div>
                      <p className="text-xs font-medium text-[#d8dfe6]">Choose a picture</p>
                      <div className="mt-2 grid grid-cols-4 gap-2">
                        {GIFT_IMAGE_OPTIONS.map((opt) => {
                          const active = !customUrl.trim() && image === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => {
                                setImage(opt.value);
                                setCustomUrl('');
                              }}
                              className={`overflow-hidden rounded-lg border transition-colors ${
                                active
                                  ? 'border-[#e8be6b] ring-1 ring-[#e8be6b]'
                                  : 'border-[#e8be6b]/15 opacity-80 hover:opacity-100'
                              }`}
                              title={opt.label}
                            >
                              <GiftArtwork
                                image={opt.value}
                                alt={opt.label}
                                className="aspect-[4/3] w-full"
                              />
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label htmlFor="wish-url" className="block text-xs font-medium text-[#d8dfe6]">
                        Or paste a picture link (optional)
                      </label>
                      <input
                        id="wish-url"
                        type="url"
                        value={customUrl}
                        onChange={(e) => setCustomUrl(e.target.value)}
                        placeholder="https://…"
                        className="mt-2 h-10 w-full rounded-xl border border-[#e8be6b]/20 bg-[#08131f] px-3 text-xs text-[#f4efe6] placeholder:text-[#6f8294] focus:border-[#e8be6b]"
                      />
                    </div>

                    <div className="flex items-center justify-end gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => setModalOpen(false)}
                        className="h-11 rounded-xl border border-[#e8be6b]/20 px-5 text-sm font-medium text-[#d8dfe6] hover:bg-[#112436]"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={saving}
                        className="h-11 rounded-xl bg-[#e8be6b] px-6 text-sm font-semibold text-[#0a1520] hover:bg-[#f4d38c] disabled:opacity-60"
                      >
                        {saving ? 'Saving…' : editing ? 'Save wish' : 'Add to wishlist'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
