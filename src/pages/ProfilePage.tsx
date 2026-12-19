import { useEffect, useState, type FormEvent } from 'react';
import { Trash2, ArrowRight } from 'lucide-react';
import type {
  GenderOption,
  PrivateBlockView,
  UserProfileView,
  WishlistItem,
} from '../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import type { AppPage } from '../components/AppShell.tsx';

interface ProfilePageProps {
  user: UserProfileView;
  onUserUpdated: (user: UserProfileView) => void;
  onNavigate: (page: AppPage) => void;
}

const GENDER_OPTIONS: Array<{ value: GenderOption; label: string }> = [
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'non_binary', label: 'Non-binary' },
  { value: 'prefer_not_to_say', label: 'Prefer not to say' },
];

export function ProfilePage({ user, onUserUpdated, onNavigate }: ProfilePageProps) {
  const [username, setUsername] = useState(user.username);
  const [address, setAddress] = useState(user.address);
  const [gender, setGender] = useState<GenderOption>(user.gender);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [wishlist, setWishlist] = useState<WishlistItem[]>([]);
  const [blocks, setBlocks] = useState<PrivateBlockView[]>([]);
  const [blockPhone, setBlockPhone] = useState('');
  const [blockBusy, setBlockBusy] = useState(false);
  const [blockError, setBlockError] = useState<string | null>(null);

  useEffect(() => {
    setUsername(user.username);
    setAddress(user.address);
    setGender(user.gender);
  }, [user]);

  useEffect(() => {
    let active = true;
    Promise.all([api.getWishlist(), api.getBlocks()])
      .then(([wl, bl]) => {
        if (!active) return;
        setWishlist(wl);
        setBlocks(bl);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveError(null);
    setSaveMessage(null);
    try {
      const updated = await api.updateMe({ username, address, gender });
      onUserUpdated(updated);
      setSaveMessage('Your profile has been saved.');
    } catch (err) {
      setSaveError(err instanceof ApiError ? err.message : 'Could not save your changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddBlock = async (e: FormEvent) => {
    e.preventDefault();
    if (!blockPhone.trim()) return;
    setBlockBusy(true);
    setBlockError(null);
    try {
      const created = await api.addBlock(blockPhone);
      setBlocks((prev) => (prev.some((b) => b.id === created.id) ? prev : [...prev, created]));
      setBlockPhone('');
    } catch (err) {
      setBlockError(err instanceof ApiError ? err.message : 'Please enter a valid phone number.');
    } finally {
      setBlockBusy(false);
    }
  };

  const handleRemoveBlock = async (id: string) => {
    try {
      await api.removeBlock(id);
      setBlocks((prev) => prev.filter((b) => b.id !== id));
    } catch {
      setBlockError('Could not remove that number right now.');
    }
  };

  const prices = wishlist.map((w) => w.price);
  const priceRange =
    prices.length > 0 ? `$${Math.min(...prices)} – $${Math.max(...prices)}` : 'No wishes yet';

  return (
    <div className="space-y-10">
      <div>
        <h1 className="font-display text-3xl font-medium text-[#f4efe6] sm:text-4xl">
          My Profile
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-[#b7c2cc]">
          Other members never see your name, phone number, or home address. Your address is only shown as a secret parcel code.
        </p>
      </div>

      <div className="grid gap-10 lg:grid-cols-12">
        {/* Left: Personal details */}
        <section className="rounded-2xl border border-[#e8be6b]/15 bg-[#0c1a29] p-6 sm:p-8 lg:col-span-7">
          <h2 className="font-display text-xl font-medium text-[#f4efe6]">Your details</h2>

          <form onSubmit={handleSave} className="mt-6 space-y-5">
            <div>
              <label htmlFor="prof-name" className="block text-xs font-medium text-[#d8dfe6]">
                Display name
              </label>
              <input
                id="prof-name"
                type="text"
                required
                maxLength={40}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="mt-2 h-11 w-full rounded-xl border border-[#e8be6b]/20 bg-[#08131f] px-4 text-sm text-[#f4efe6] focus:border-[#e8be6b]"
              />
              <p className="mt-1.5 text-xs text-[#8fa1b2]">
                Only revealed to your group during the finale.
              </p>
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <p className="text-xs font-medium text-[#d8dfe6]">Phone number</p>
                <p className="mt-2 flex h-11 items-center rounded-xl border border-[#e8be6b]/12 bg-[#08131f]/70 px-4 text-sm text-[#b7c2cc] tabular-nums">
                  {user.phoneMasked}
                </p>
              </div>
              <div>
                <p className="text-xs font-medium text-[#d8dfe6]">Your parcel code</p>
                <p className="mt-2 flex h-11 items-center rounded-xl border border-[#e8be6b]/12 bg-[#08131f]/70 px-4 font-mono text-sm text-[#f4d38c]">
                  {user.parcelCode}
                </p>
              </div>
            </div>

            <div>
              <label htmlFor="prof-address" className="block text-xs font-medium text-[#d8dfe6]">
                Delivery address
              </label>
              <textarea
                id="prof-address"
                rows={3}
                required
                maxLength={220}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="mt-2 w-full rounded-xl border border-[#e8be6b]/20 bg-[#08131f] px-4 py-3 text-sm text-[#f4efe6] focus:border-[#e8be6b]"
              />
              <p className="mt-1.5 text-xs text-[#8fa1b2]">
                Kept private. Your Santa only sees your parcel code.
              </p>
            </div>

            <div>
              <label htmlFor="prof-gender" className="block text-xs font-medium text-[#d8dfe6]">
                Gender
              </label>
              <select
                id="prof-gender"
                value={gender}
                onChange={(e) => setGender(e.target.value as GenderOption)}
                className="mt-2 h-11 w-full rounded-xl border border-[#e8be6b]/20 bg-[#08131f] px-4 text-sm text-[#f4efe6] focus:border-[#e8be6b]"
              >
                {GENDER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs text-[#8fa1b2]">
                Optional hint your Santa can check while shopping.
              </p>
            </div>

            {saveError && (
              <p role="alert" className="text-xs text-[#f29aa3]">
                {saveError}
              </p>
            )}
            {saveMessage && (
              <p role="status" className="text-xs text-[#7bb896]">
                {saveMessage}
              </p>
            )}

            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-11 items-center justify-center rounded-xl bg-[#e8be6b] px-6 text-sm font-semibold text-[#0a1520] transition-colors hover:bg-[#f4d38c] disabled:opacity-60"
            >
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </form>
        </section>

        {/* Right: Wishlist summary + Private pairing exclusions */}
        <div className="space-y-8 lg:col-span-5">
          <section className="rounded-2xl border border-[#e8be6b]/15 bg-[#0c1a29] p-6 sm:p-7">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-display text-xl font-medium text-[#f4efe6]">Wishlist summary</h2>
              <span className="text-xs tabular-nums text-[#9fb0c0]">
                {wishlist.length} {wishlist.length === 1 ? 'item' : 'items'}
              </span>
            </div>
            <p className="mt-1 text-xs text-[#b7c2cc] tabular-nums">{priceRange}</p>

            {wishlist.length > 0 ? (
              <ul className="mt-4 divide-y divide-[#e8be6b]/12 border-y border-[#e8be6b]/12">
                {wishlist.slice(0, 3).map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                    <span className="truncate text-[#f4efe6]">{item.name}</span>
                    <span className="tabular-nums text-[#e8be6b] shrink-0">${item.price}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 text-xs text-[#9fb0c0]">
                Add a few ideas so your Santa knows what will make you smile.
              </p>
            )}

            <button
              type="button"
              onClick={() => onNavigate('wishlist')}
              className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-[#e8be6b] underline-offset-4 hover:underline"
            >
              <span>Manage my wishlist</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </section>

          <section className="rounded-2xl border border-[#e8be6b]/15 bg-[#0c1a29] p-6 sm:p-7">
            <h2 className="font-display text-xl font-medium text-[#f4efe6]">
              Private pairing list
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#b7c2cc]">
              Prefer not to be paired with someone? Add their phone number quietly here. Nobody else — not even a group organiser — can ever see this list.
            </p>

            <form onSubmit={handleAddBlock} className="mt-4 flex gap-2">
              <input
                type="tel"
                value={blockPhone}
                onChange={(e) => setBlockPhone(e.target.value)}
                placeholder="Phone number"
                aria-label="Phone number to avoid pairing with"
                className="h-10 min-w-0 flex-1 rounded-xl border border-[#e8be6b]/20 bg-[#08131f] px-3 text-sm text-[#f4efe6] placeholder:text-[#6f8294] focus:border-[#e8be6b]"
              />
              <button
                type="submit"
                disabled={blockBusy || !blockPhone.trim()}
                className="h-10 rounded-xl border border-[#e8be6b]/35 px-4 text-xs font-semibold text-[#f4d38c] transition-colors hover:border-[#e8be6b] hover:bg-[#e8be6b]/10 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {blockBusy ? 'Adding…' : 'Block privately'}
              </button>
            </form>

            {blockError && (
              <p role="alert" className="mt-2 text-xs text-[#f29aa3]">
                {blockError}
              </p>
            )}

            {blocks.length > 0 && (
              <ul className="mt-4 divide-y divide-[#e8be6b]/12 border-t border-[#e8be6b]/12">
                {blocks.map((b) => (
                  <li key={b.id} className="flex items-center justify-between py-3 text-xs">
                    <span className="tabular-nums text-[#d8dfe6]">{b.maskedPhone}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveBlock(b.id)}
                      className="inline-flex items-center gap-1 text-[#9fb0c0] hover:text-[#f29aa3]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Remove</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
