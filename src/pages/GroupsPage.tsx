import { useEffect, useState, type FormEvent } from 'react';
import {
  Plus,
  Link2,
  Copy,
  Check,
  UserPlus,
  ArrowRight,
  LogOut,
  X,
} from 'lucide-react';
import type { GroupDetailView, GroupSummaryView } from '../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import type { AppPage } from '../components/AppShell.tsx';

function formatStatus(g: { status: string; budget: number | null; finaleUnlocked: boolean }): string {
  if (g.finaleUnlocked || g.status === 'finale') return 'Finale open';
  if (g.status === 'drawn') return 'Draw complete';
  if (g.status === 'voting') return 'Voting on budget';
  return g.budget !== null ? 'Ready to draw' : 'Gathering friends';
}

interface GroupsPageProps {
  groups: GroupSummaryView[];
  selectedGroupId: string | null;
  onSelectGroupId: (id: string | null) => void;
  onGroupsChanged: () => Promise<void>;
  onNavigate: (page: AppPage, groupId?: string) => void;
  initialJoinCode: string | null;
  onClearInitialJoinCode: () => void;
}

const BUDGET_PRESETS = [20, 30, 40, 50, 75];

export function GroupsPage({
  groups,
  selectedGroupId,
  onSelectGroupId,
  onGroupsChanged,
  onNavigate,
  initialJoinCode,
  onClearInitialJoinCode,
}: GroupsPageProps) {
  const [detail, setDetail] = useState<GroupDetailView | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCurrency, setNewCurrency] = useState<'$' | '£' | '€'>('$');
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinCode, setJoinCode] = useState('');

  const [addPhone, setAddPhone] = useState('');
  const [voteAmount, setVoteAmount] = useState('35');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [copiedWhat, setCopiedWhat] = useState<'code' | 'link' | null>(null);

  const [confirmDrop, setConfirmDrop] = useState<
    { kind: 'leave' } | { kind: 'remove'; memberId: string; label: string } | null
  >(null);

  const activeId = selectedGroupId ?? groups[0]?.id ?? null;

  useEffect(() => {
    if (initialJoinCode) {
      setJoinCode(initialJoinCode);
      setJoinOpen(true);
      onClearInitialJoinCode();
    }
  }, [initialJoinCode, onClearInitialJoinCode]);

  const loadDetail = async (id: string) => {
    setLoadingDetail(true);
    setError(null);
    try {
      const data = await api.getGroup(id);
      setDetail(data);
      if (data.myVote !== null) setVoteAmount(String(data.myVote));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load this group.');
    } finally {
      setLoadingDetail(false);
    }
  };

  useEffect(() => {
    if (!activeId) {
      setDetail(null);
      return;
    }
    loadDetail(activeId);
  }, [activeId]);

  const runAction = async (key: string, fn: () => Promise<GroupDetailView>, successMsg?: string) => {
    setBusyAction(key);
    setError(null);
    setBanner(null);
    try {
      const updated = await fn();
      setDetail(updated);
      onSelectGroupId(updated.id);
      await onGroupsChanged();
      if (successMsg) setBanner(successMsg);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not complete that action.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setBusyAction('create');
    setError(null);
    try {
      const created = await api.createGroup(newName, newCurrency);
      setCreateOpen(false);
      setNewName('');
      setDetail(created);
      onSelectGroupId(created.id);
      await onGroupsChanged();
      setBanner('Your new group is ready. Share the invite code or add friends by phone.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create that group.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault();
    setBusyAction('join');
    setError(null);
    try {
      const joined = await api.joinGroup(joinCode);
      setJoinOpen(false);
      setJoinCode('');
      setDetail(joined);
      onSelectGroupId(joined.id);
      await onGroupsChanged();
      setBanner(`Welcome to ${joined.name}. Your winter alias is kept secret from you.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not join with that code.');
    } finally {
      setBusyAction(null);
    }
  };

  const copyText = async (text: string, kind: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWhat(kind);
      window.setTimeout(() => setCopiedWhat(null), 2000);
    } catch {
      setBanner(`Copy this ${kind}: ${text}`);
    }
  };

  const handleConfirmDrop = async () => {
    if (!detail || !confirmDrop) return;
    setBusyAction('drop');
    setError(null);
    setBanner(null);
    try {
      if (confirmDrop.kind === 'leave') {
        const res = await api.leaveGroup(detail.id);
        setConfirmDrop(null);
        setDetail(null);
        onSelectGroupId(null);
        await onGroupsChanged();
        setBanner(res.message);
      } else {
        const updated = await api.removeMember(detail.id, confirmDrop.memberId);
        setConfirmDrop(null);
        setDetail(updated);
        await onGroupsChanged();
        setBanner(
          updated.status === 'drawn'
            ? 'The group has been updated quietly. All sent gifts stayed untouched.'
            : 'Member removed from the group.',
        );
      }
    } catch (err) {
      setConfirmDrop(null);
      setError(err instanceof ApiError ? err.message : 'Could not update the group.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-medium text-[#f4efe6] sm:text-4xl">
            My Groups
          </h1>
          <p className="mt-2 text-sm text-[#b7c2cc]">
            Every friend receives a secret winter alias. Everyone sees yours except you.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setError(null);
              setJoinOpen(true);
            }}
            className="inline-flex h-11 items-center gap-2 rounded-xl border border-[#e8be6b]/30 px-4 text-sm font-medium text-[#f4d38c] transition-colors hover:border-[#e8be6b] hover:bg-[#e8be6b]/10 whitespace-nowrap"
          >
            <Link2 className="h-4 w-4" />
            <span>Join with code</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setCreateOpen(true);
            }}
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#e8be6b] px-5 text-sm font-semibold text-[#0a1520] transition-colors hover:bg-[#f4d38c] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Create a group</span>
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-[#c83e4d]/45 bg-[#c83e4d]/12 px-5 py-3.5 text-sm leading-relaxed text-[#f7b5bc]">
          {error}
        </div>
      )}
      {banner && (
        <div role="status" className="rounded-xl border border-[#7bb896]/40 bg-[#7bb896]/12 px-5 py-3.5 text-sm leading-relaxed text-[#b9e1ca]">
          {banner}
        </div>
      )}

      {groups.length === 0 ? (
        <div className="rounded-2xl border border-[#e8be6b]/15 bg-[#0c1a29] px-6 py-16 text-center">
          <h2 className="font-display text-2xl text-[#f4efe6]">No groups yet</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#b7c2cc]">
            Create a group for your circle of friends, or join one with a code or link.
          </p>
        </div>
      ) : (
        <div className="grid gap-8 lg:grid-cols-12">
          {/* Group list */}
          <aside className="space-y-2 lg:col-span-4">
            {groups.map((g) => {
              const active = g.id === activeId;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => {
                    setError(null);
                    setBanner(null);
                    onSelectGroupId(g.id);
                  }}
                  className={`w-full rounded-xl border px-4 py-4 text-left transition-colors ${
                    active
                      ? 'border-[#e8be6b]/55 bg-[#12263a]'
                      : 'border-[#e8be6b]/12 bg-[#0c1a29] hover:border-[#e8be6b]/30'
                  }`}
                >
                  <div className="font-display text-lg font-medium text-[#f4efe6] truncate">
                    {g.name}
                  </div>
                  <p className="mt-1 text-xs text-[#b7c2cc]">
                    <span>{formatStatus(g)}</span>
                    <span aria-hidden="true"> · </span>
                    <span className="tabular-nums">{g.memberCount} friends</span>
                    {g.budget !== null && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span className="tabular-nums">
                          {g.currency}
                          {g.budget}
                        </span>
                      </>
                    )}
                  </p>
                </button>
              );
            })}
          </aside>

          {/* Group detail */}
          <section className="lg:col-span-8">
            {loadingDetail || !detail ? (
              <div className="h-96 rounded-2xl border border-[#e8be6b]/12 bg-[#0c1a29] animate-pulse" />
            ) : (
              <div className="rounded-2xl border border-[#e8be6b]/18 bg-[#0c1a29] p-6 sm:p-8 space-y-8">
                {/* Header */}
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#e8be6b]/15 pb-6">
                  <div>
                    <h2 className="font-display text-2xl font-medium text-[#f4efe6] sm:text-3xl">
                      {detail.name}
                    </h2>
                    <p className="mt-1.5 text-xs text-[#b7c2cc]">
                      <span>{detail.year}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{formatStatus(detail)}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="tabular-nums">
                        {detail.memberCount} {detail.memberCount === 1 ? 'member' : 'members'}
                      </span>
                      {detail.isOrganiser && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span className="text-[#e8be6b]">You are the organiser</span>
                        </>
                      )}
                    </p>
                  </div>

                  {detail.status === 'drawn' && (
                    <button
                      type="button"
                      onClick={() => onNavigate('santa', detail.id)}
                      className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#e8be6b] px-5 text-sm font-semibold text-[#0a1520] hover:bg-[#f4d38c] whitespace-nowrap"
                    >
                      <span>{detail.hasRevealedRecipient ? 'Open workshop' : 'Pull your cracker'}</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  )}

                  {detail.finaleUnlocked && (
                    <button
                      type="button"
                      onClick={() => onNavigate('finale', detail.id)}
                      className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#e8be6b] px-5 text-sm font-semibold text-[#0a1520] hover:bg-[#f4d38c] whitespace-nowrap"
                    >
                      <span>Open finale reveal</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {/* Invite code & link */}
                {(detail.status === 'gathering' || detail.status === 'voting') && (
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#e8be6b]/15 pb-6">
                    <div>
                      <p className="text-xs text-[#9fb0c0]">Invite code</p>
                      <p className="mt-1 font-mono text-xl font-medium tracking-widest text-[#f4d38c]">
                        {detail.inviteCode}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => copyText(detail.inviteCode, 'code')}
                        className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#e8be6b]/25 px-3.5 text-xs font-medium text-[#f4efe6] hover:border-[#e8be6b]/55 whitespace-nowrap"
                      >
                        {copiedWhat === 'code' ? <Check className="h-3.5 w-3.5 text-[#7bb896]" /> : <Copy className="h-3.5 w-3.5" />}
                        <span>{copiedWhat === 'code' ? 'Code copied' : 'Copy code'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          copyText(`${window.location.origin}/join/${detail.inviteCode}`, 'link')
                        }
                        className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#e8be6b]/25 px-3.5 text-xs font-medium text-[#f4efe6] hover:border-[#e8be6b]/55 whitespace-nowrap"
                      >
                        {copiedWhat === 'link' ? <Check className="h-3.5 w-3.5 text-[#7bb896]" /> : <Link2 className="h-3.5 w-3.5" />}
                        <span>{copiedWhat === 'link' ? 'Link copied' : 'Copy invite link'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Fair Budget & Draw Section */}
                <div className="space-y-4 border-b border-[#e8be6b]/15 pb-6">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="font-display text-xl text-[#f4efe6]">Fair gift budget</h3>
                    <span className="text-xs tabular-nums text-[#9fb0c0]">
                      {detail.voteCount} of {detail.memberCount} secret picks in
                    </span>
                  </div>

                  {detail.budget !== null ? (
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <p className="font-display text-3xl tabular-nums text-[#f4d38c]">
                          {detail.currency}
                          {detail.budget}{' '}
                          <span className="font-sans text-sm font-normal text-[#b7c2cc]">
                            per gift
                          </span>
                        </p>
                        <p className="mt-1 text-xs text-[#9fb0c0]">
                          Set quietly by the middle amount from everyone&apos;s secret picks.
                        </p>
                      </div>

                      {detail.isOrganiser && detail.status === 'gathering' && (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() =>
                            runAction(
                              'draw',
                              () => api.runDraw(detail.id),
                              'Names are drawn! Tap “Pull your cracker” to meet your recipient.',
                            )
                          }
                          className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#c83e4d] px-6 text-sm font-semibold text-[#fff8f0] transition-colors hover:bg-[#d94c5b] disabled:opacity-60 whitespace-nowrap"
                        >
                          {busyAction === 'draw' ? 'Drawing names…' : 'Run the draw'}
                        </button>
                      )}
                    </div>
                  ) : detail.status === 'voting' ? (
                    <div className="space-y-4">
                      <p className="text-sm text-[#b7c2cc]">
                        Pick an amount that feels comfortable for you. Nobody sees your number — when voting closes, the middle amount becomes the group budget.
                      </p>

                      <div className="flex flex-wrap gap-2">
                        {BUDGET_PRESETS.map((amt) => (
                          <button
                            key={amt}
                            type="button"
                            onClick={() => setVoteAmount(String(amt))}
                            className={`h-9 rounded-lg border px-3.5 text-xs font-medium tabular-nums transition-colors ${
                              voteAmount === String(amt)
                                ? 'border-[#e8be6b] bg-[#e8be6b]/15 text-[#f4d38c]'
                                : 'border-[#e8be6b]/20 text-[#d8dfe6] hover:border-[#e8be6b]/45'
                            }`}
                          >
                            {detail.currency}
                            {amt}
                          </button>
                        ))}
                      </div>

                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          runAction(
                            'vote',
                            () => api.castVote(detail.id, Number(voteAmount)),
                            'Your secret budget pick is saved.',
                          );
                        }}
                        className="flex flex-wrap items-center gap-3"
                      >
                        <input
                          type="number"
                          min={5}
                          max={1000}
                          required
                          aria-label="Secret budget amount"
                          value={voteAmount}
                          onChange={(e) => setVoteAmount(e.target.value)}
                          className="h-11 w-32 rounded-xl border border-[#e8be6b]/25 bg-[#08131f] px-4 text-sm tabular-nums text-[#f4efe6] focus:border-[#e8be6b]"
                        />
                        <button
                          type="submit"
                          disabled={busyAction !== null}
                          className="h-11 rounded-xl bg-[#e8be6b] px-5 text-sm font-semibold text-[#0a1520] hover:bg-[#f4d38c] disabled:opacity-60 whitespace-nowrap"
                        >
                          {detail.myVote !== null ? 'Update secret pick' : 'Submit secret pick'}
                        </button>
                        {detail.myVote !== null && (
                          <span className="text-xs text-[#7bb896] tabular-nums">
                            Your current pick: {detail.currency}
                            {detail.myVote}
                          </span>
                        )}
                      </form>

                      {detail.isOrganiser && (
                        <div className="flex flex-wrap items-center gap-3 pt-2">
                          <button
                            type="button"
                            disabled={busyAction !== null || detail.voteCount === 0}
                            onClick={() =>
                              runAction(
                                'close-vote',
                                () => api.closeVoting(detail.id),
                                'Voting closed — the middle amount is now your group budget.',
                              )
                            }
                            className="h-10 rounded-xl border border-[#e8be6b]/35 px-4 text-xs font-semibold text-[#f4d38c] hover:border-[#e8be6b] hover:bg-[#e8be6b]/10 disabled:opacity-50 whitespace-nowrap"
                          >
                            Close voting & lock budget
                          </button>
                          <button
                            type="button"
                            disabled={busyAction !== null || detail.voteCount === 0 || detail.memberCount < 2}
                            onClick={() =>
                              runAction(
                                'draw',
                                () => api.runDraw(detail.id),
                                'Budget locked and names drawn! Pull your cracker to see who you got.',
                              )
                            }
                            className="h-10 rounded-xl bg-[#c83e4d] px-4 text-xs font-semibold text-[#fff8f0] hover:bg-[#d94c5b] disabled:opacity-50 whitespace-nowrap"
                          >
                            {busyAction === 'draw' ? 'Drawing names…' : 'Lock budget & run draw'}
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <p className="max-w-md text-sm text-[#b7c2cc]">
                        Add your friends first, then open secret budget voting so everyone can choose a fair amount together.
                      </p>
                      {detail.isOrganiser && (
                        <button
                          type="button"
                          disabled={busyAction !== null || detail.memberCount < 2}
                          onClick={() =>
                            runAction(
                              'open-vote',
                              () => api.openVoting(detail.id),
                              'Secret budget voting is now open.',
                            )
                          }
                          className="h-10 rounded-xl border border-[#e8be6b]/35 px-4 text-xs font-semibold text-[#f4d38c] hover:border-[#e8be6b] hover:bg-[#e8be6b]/10 disabled:opacity-50 whitespace-nowrap"
                        >
                          Open budget voting
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Members (strictly aliases — never own alias, never usernames/phones/addresses) */}
                <div className="space-y-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="font-display text-xl text-[#f4efe6]">Members</h3>
                    <span className="text-xs text-[#9fb0c0]">
                      Names stay hidden until the finale
                    </span>
                  </div>

                  {detail.isOrganiser && (detail.status === 'gathering' || detail.status === 'voting') && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        runAction(
                          'add-member',
                          async () => {
                            const res = await api.addMemberByPhone(detail.id, addPhone);
                            setAddPhone('');
                            return res;
                          },
                          'Friend added with a fresh winter alias.',
                        );
                      }}
                      className="flex flex-wrap gap-2.5"
                    >
                      <input
                        type="tel"
                        required
                        value={addPhone}
                        onChange={(e) => setAddPhone(e.target.value)}
                        placeholder="Add a friend by phone number"
                        aria-label="Friend's phone number"
                        className="h-10 min-w-[220px] flex-1 rounded-xl border border-[#e8be6b]/20 bg-[#08131f] px-3.5 text-sm text-[#f4efe6] placeholder:text-[#6f8294] focus:border-[#e8be6b]"
                      />
                      <button
                        type="submit"
                        disabled={busyAction !== null}
                        className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#e8be6b]/35 px-4 text-xs font-semibold text-[#f4d38c] hover:border-[#e8be6b] hover:bg-[#e8be6b]/10 disabled:opacity-50 whitespace-nowrap"
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        <span>Add friend</span>
                      </button>
                    </form>
                  )}

                  <ul className="divide-y divide-[#e8be6b]/12 border-y border-[#e8be6b]/12">
                    {detail.members.map((m) => {
                      const bits: string[] = [];
                      if (m.isOrganiser) bits.push('Organiser');
                      if (detail.status === 'voting') {
                        bits.push(m.hasVoted ? 'Budget picked' : 'Waiting on pick');
                      } else if (detail.status === 'drawn') {
                        if (m.hasLockedGuess) bits.push('Guess locked');
                        else if (m.hasReceivedGift) bits.push('Gift received');
                        else if (m.hasSentGift) bits.push('Gift sent');
                        else bits.push('In the workshop');
                      } else if (detail.status === 'finale') {
                        bits.push('Revealed in finale');
                      }

                      return (
                        <li
                          key={m.memberId}
                          className="flex items-center justify-between gap-4 py-3.5"
                        >
                          <div className="min-w-0">
                            <span
                              className={
                                m.isSelf
                                  ? 'text-sm font-semibold text-[#f4d38c]'
                                  : 'font-mono text-sm font-medium text-[#f4efe6]'
                              }
                            >
                              {m.displayLabel}
                            </span>
                            {bits.length > 0 && (
                              <span className="ml-3 text-xs text-[#9fb0c0]">
                                {bits.join(' · ')}
                              </span>
                            )}
                          </div>

                          {detail.isOrganiser && !m.isSelf && detail.status !== 'finale' && (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDrop({
                                  kind: 'remove',
                                  memberId: m.memberId,
                                  label: m.displayLabel,
                                })
                              }
                              className="text-xs text-[#9fb0c0] hover:text-[#f29aa3] whitespace-nowrap"
                            >
                              Remove
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>

                  {detail.status !== 'finale' && (
                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={() => setConfirmDrop({ kind: 'leave' })}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9fb0c0] hover:text-[#f29aa3]"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>Leave this group</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Create group modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Close dialog"
            onClick={() => setCreateOpen(false)}
            className="fixed inset-0 bg-[#03080e]/80 backdrop-blur-xs"
          />
          <div role="dialog" aria-modal="true" className="relative z-10 w-full max-w-md rounded-2xl border border-[#e8be6b]/25 bg-[#0c1a29] p-6 sm:p-8">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl text-[#f4efe6]">Create a group</h2>
              <button
                type="button"
                aria-label="Close dialog"
                onClick={() => setCreateOpen(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#b7c2cc] hover:bg-[#112436]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="mt-6 space-y-5">
              <div>
                <label htmlFor="grp-name" className="block text-xs font-medium text-[#d8dfe6]">
                  Group name
                </label>
                <input
                  id="grp-name"
                  type="text"
                  required
                  maxLength={60}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Lantern Street Friends"
                  className="mt-2 h-11 w-full rounded-xl border border-[#e8be6b]/20 bg-[#08131f] px-4 text-sm text-[#f4efe6] focus:border-[#e8be6b]"
                />
              </div>
              <div>
                <label htmlFor="grp-cur" className="block text-xs font-medium text-[#d8dfe6]">
                  Currency
                </label>
                <select
                  id="grp-cur"
                  value={newCurrency}
                  onChange={(e) => setNewCurrency(e.target.value as '$' | '£' | '€')}
                  className="mt-2 h-11 w-full rounded-xl border border-[#e8be6b]/20 bg-[#08131f] px-4 text-sm text-[#f4efe6] focus:border-[#e8be6b]"
                >
                  <option value="$">USD ($)</option>
                  <option value="£">GBP (£)</option>
                  <option value="€">EUR (€)</option>
                </select>
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="h-11 rounded-xl border border-[#e8be6b]/20 px-4 text-sm text-[#d8dfe6]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyAction === 'create'}
                  className="h-11 rounded-xl bg-[#e8be6b] px-6 text-sm font-semibold text-[#0a1520] hover:bg-[#f4d38c] disabled:opacity-60"
                >
                  {busyAction === 'create' ? 'Creating…' : 'Create group'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Join group modal */}
      {joinOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Close dialog"
            onClick={() => setJoinOpen(false)}
            className="fixed inset-0 bg-[#03080e]/80 backdrop-blur-xs"
          />
          <div role="dialog" aria-modal="true" className="relative z-10 w-full max-w-md rounded-2xl border border-[#e8be6b]/25 bg-[#0c1a29] p-6 sm:p-8">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl text-[#f4efe6]">Join a group</h2>
              <button
                type="button"
                aria-label="Close dialog"
                onClick={() => setJoinOpen(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#b7c2cc] hover:bg-[#112436]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleJoin} className="mt-6 space-y-5">
              <div>
                <label htmlFor="join-code" className="block text-xs font-medium text-[#d8dfe6]">
                  Invite code or link
                </label>
                <input
                  id="join-code"
                  type="text"
                  required
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value)}
                  placeholder="STAR26"
                  className="mt-2 h-11 w-full rounded-xl border border-[#e8be6b]/20 bg-[#08131f] px-4 font-mono text-sm uppercase tracking-wider text-[#f4efe6] placeholder:font-sans placeholder:normal-case placeholder:tracking-normal focus:border-[#e8be6b]"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setJoinOpen(false)}
                  className="h-11 rounded-xl border border-[#e8be6b]/20 px-4 text-sm text-[#d8dfe6]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyAction === 'join'}
                  className="h-11 rounded-xl bg-[#e8be6b] px-6 text-sm font-semibold text-[#0a1520] hover:bg-[#f4d38c] disabled:opacity-60"
                >
                  {busyAction === 'join' ? 'Joining…' : 'Join group'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Dropout / leave confirmation modal */}
      {confirmDrop && detail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Close dialog"
            onClick={() => setConfirmDrop(null)}
            className="fixed inset-0 bg-[#03080e]/80 backdrop-blur-xs"
          />
          <div role="dialog" aria-modal="true" className="relative z-10 w-full max-w-md rounded-2xl border border-[#e8be6b]/25 bg-[#0c1a29] p-6 sm:p-8">
            <h2 className="font-display text-2xl text-[#f4efe6]">
              {confirmDrop.kind === 'leave' ? `Leave ${detail.name}?` : `Remove ${confirmDrop.label}?`}
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-[#b7c2cc]">
              {detail.status === 'drawn'
                ? 'We will quietly rebalance the remaining matches with as few changes as possible, keeping every secret safe and never touching any gift already sent.'
                : 'They can always rejoin before the draw begins.'}
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmDrop(null)}
                className="h-10 rounded-xl border border-[#e8be6b]/20 px-4 text-sm text-[#d8dfe6]"
              >
                Keep in group
              </button>
              <button
                type="button"
                disabled={busyAction === 'drop'}
                onClick={handleConfirmDrop}
                className="h-10 rounded-xl bg-[#c83e4d] px-5 text-sm font-semibold text-[#fff8f0] hover:bg-[#d94c5b] disabled:opacity-60"
              >
                {busyAction === 'drop'
                  ? 'Updating…'
                  : confirmDrop.kind === 'leave'
                    ? 'Leave group'
                    : 'Remove'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
