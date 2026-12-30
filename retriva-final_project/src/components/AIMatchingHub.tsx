import React, { useState, useMemo, useEffect } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  ChevronRight,
  MapPin,
  Calendar,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Clock,
  Inbox,
  Info,
} from 'lucide-react';
import type { ClaimRecord, ItemReport, MatchRecord, User } from '../types/index.ts';
import { compareItemPair } from '../services/api.ts';
import { AnimatedCheckmark } from './AnimatedCheckmark.tsx';

interface AIMatchingHubProps {
  matches: MatchRecord[];
  matchesError?: string | null;
  notificationsError?: string | null;
  allItems: ItemReport[];
  claims: ClaimRecord[];
  currentUser: User;
  loading?: boolean;
  onOpenItemDetail: (id: string) => void;
  onOpenClaimModal: (item: ItemReport, match?: MatchRecord, lostItem?: ItemReport) => void;
  onOpenMessagesModal: (item: ItemReport) => void;
  onAddMatchRecord?: (match: MatchRecord) => void;
  onScanMatches?: () => Promise<number>;
  onRetryNotifications?: () => void;
  onOpenRequestsTab?: () => void;
  onOpenAuthModal?: () => void;
  onOpenSetupModal?: () => void;
}

export const AIMatchingHub: React.FC<AIMatchingHubProps> = ({
  matches,
  matchesError = null,
  notificationsError = null,
  allItems,
  claims,
  currentUser,
  loading = false,
  onOpenItemDetail,
  onOpenClaimModal,
  onOpenMessagesModal,
  onAddMatchRecord,
  onScanMatches,
  onRetryNotifications,
  onOpenRequestsTab,
  onOpenAuthModal,
  onOpenSetupModal,
}) => {
  const isAuthenticated = currentUser.id !== 'guest';
  const [viewMode, setViewMode] = useState<'my_matches' | 'all'>(isAuthenticated ? 'my_matches' : 'all');
  const [selectedMatchId, setSelectedMatchId] = useState<string>(matches[0]?.id || '');

  // Scan state
  const [scanning, setScanning] = useState(false);
  const [scanMessage, setScanMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Custom pairwise tester state
  const [testLostId, setTestLostId] = useState<string>('');
  const [testFoundId, setTestFoundId] = useState<string>('');
  const [testingPair, setTestingPair] = useState(false);
  const [pairTestResult, setPairTestResult] = useState<MatchRecord | null>(null);
  const [pairError, setPairError] = useState<string | null>(null);

  const itemById = useMemo(() => new Map(allItems.map(i => [i.id, i])), [allItems]);

  const myItemIds = useMemo(
    () => new Set(allItems.filter(i => i.userId === currentUser.id).map(i => i.id)),
    [allItems, currentUser.id]
  );

  const myMatches = useMemo(
    () => matches.filter(m => myItemIds.has(m.lostItemId) || myItemIds.has(m.foundItemId)),
    [matches, myItemIds]
  );

  const visibleMatches = useMemo(() => {
    if (viewMode === 'my_matches' && isAuthenticated) {
      return myMatches;
    }
    return matches;
  }, [viewMode, isAuthenticated, myMatches, matches]);

  useEffect(() => {
    if (visibleMatches.length > 0 && !visibleMatches.some(m => m.id === selectedMatchId)) {
      setSelectedMatchId(visibleMatches[0].id);
    }
  }, [visibleMatches, selectedMatchId]);

  const lostItems = allItems.filter(i => i.type === 'lost');
  const foundItems = allItems.filter(i => i.type === 'found');

  const activeMatch = visibleMatches.find(m => m.id === selectedMatchId) || visibleMatches[0];
  const lostItem = activeMatch ? itemById.get(activeMatch.lostItemId) || null : null;
  const foundItem = activeMatch ? itemById.get(activeMatch.foundItemId) || null : null;

  const isLostOwner = Boolean(isAuthenticated && lostItem && lostItem.userId === currentUser.id);
  const isFinderOwner = Boolean(isAuthenticated && foundItem && foundItem.userId === currentUser.id);

  // Active or existing recovery claim for this found item by the current user
  const existingUserClaim = useMemo(() => {
    if (!foundItem || !isAuthenticated) return undefined;
    return claims.find(
      c =>
        c.itemId === foundItem.id &&
        c.claimantId === currentUser.id &&
        (c.status === 'pending' || c.status === 'accepted' || c.status === 'completed')
    );
  }, [claims, foundItem, currentUser.id, isAuthenticated]);

  const incomingFinderClaimsCount = useMemo(() => {
    if (!foundItem || !isFinderOwner) return 0;
    return claims.filter(c => c.itemId === foundItem.id && c.status === 'pending').length;
  }, [claims, foundItem, isFinderOwner]);

  const handleScan = async () => {
    if (!onScanMatches) return;
    setScanning(true);
    setScanMessage(null);
    try {
      const count = await onScanMatches();
      setScanMessage({
        type: 'success',
        text:
          count > 0
            ? `Match scan complete: ${count} potential match${count === 1 ? '' : 'es'} detected and saved.`
            : 'Match scan complete: no new matches above similarity threshold found right now.',
      });
    } catch (err: any) {
      setScanMessage({ type: 'error', text: err.message || 'Failed to scan reports for matches.' });
    } finally {
      setScanning(false);
    }
  };

  const handleRunPairwiseTest = async () => {
    if (!testLostId || !testFoundId) {
      setPairError('Please select both a lost item and a found item to compare.');
      return;
    }
    const lostObj = itemById.get(testLostId);
    const foundObj = itemById.get(testFoundId);

    setPairError(null);
    setTestingPair(true);
    setPairTestResult(null);

    try {
      const result = await compareItemPair(testLostId, testFoundId, lostObj, foundObj);
      setPairTestResult(result);
      if (onAddMatchRecord && result.confidenceScore >= 60 && result.persisted !== false) {
        onAddMatchRecord(result);
      }
    } catch (err: any) {
      setPairError(err.message || 'Comparison failed');
    } finally {
      setTestingPair(false);
    }
  };

  const formatApproxLocation = (item: ItemReport) => {
    const parts = [item.location.area, item.location.city].filter(Boolean);
    return parts.length > 0 ? `Approx. ${parts.join(', ')}` : 'Approximate city area';
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-white/[0.08]">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
            Potential Item Matches
          </h2>
          <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-2xl">
            Review AI-detected matches between lost and found reports. Similarity scores highlight likely candidates and always require ownership verification before recovery.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAuthenticated && (
            <div className="flex items-center gap-1 p-1 rounded-xl bg-white/[0.03] border border-white/[0.08]">
              <button
                onClick={() => setViewMode('my_matches')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  viewMode === 'my_matches'
                    ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                My Matches ({myMatches.length})
              </button>
              <button
                onClick={() => setViewMode('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  viewMode === 'all'
                    ? 'bg-white/[0.1] text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                All Matches ({matches.length})
              </button>
            </div>
          )}

          {isAuthenticated && onScanMatches && (
            <button
              onClick={handleScan}
              disabled={scanning}
              className="px-3.5 py-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-xs transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
              <span>{scanning ? 'Scanning...' : 'Scan My Reports'}</span>
            </button>
          )}
        </div>
      </div>

      {matchesError && (
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{matchesError}</span>
          </div>
          {onOpenSetupModal && (
            <button
              onClick={onOpenSetupModal}
              className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold text-[11px] transition-colors cursor-pointer shrink-0 w-fit"
            >
              Inspect Schema &amp; SQL
            </button>
          )}
        </div>
      )}

      {notificationsError && (
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{notificationsError}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onRetryNotifications && (
              <button
                onClick={onRetryNotifications}
                className="px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-white font-medium text-[11px] transition-colors cursor-pointer"
              >
                Retry
              </button>
            )}
            {onOpenSetupModal && (
              <button
                onClick={onOpenSetupModal}
                className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold text-[11px] transition-colors cursor-pointer"
              >
                Inspect Schema &amp; SQL
              </button>
            )}
          </div>
        </div>
      )}

      {scanMessage && (
        <div
          className={`p-3.5 rounded-xl text-xs flex items-center gap-2 border ${
            scanMessage.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/25 text-rose-300'
          }`}
        >
          {scanMessage.type === 'success' ? (
            <AnimatedCheckmark size="sm" tone="emerald" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{scanMessage.text}</span>
        </div>
      )}

      {/* Main Inspection Grid */}
      {loading ? (
        <div className="py-16 text-center space-y-3 rounded-2xl bg-[#121214] border border-white/[0.08]">
          <div className="w-8 h-8 border-2 border-sky-400 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs text-slate-400">Loading potential matches...</p>
        </div>
      ) : visibleMatches.length === 0 ? (
        <div className="p-12 rounded-2xl bg-[#121214] border border-dashed border-white/[0.1] text-center space-y-3">
          <Sparkles className="w-9 h-9 text-slate-500 mx-auto" />
          <h3 className="text-sm font-semibold text-white">
            {viewMode === 'my_matches' && isAuthenticated
              ? 'No potential matches for your reports yet'
              : 'No potential matches available yet'}
          </h3>
          <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
            {viewMode === 'my_matches' && isAuthenticated
              ? 'When RETRIVA detects a potential match for one of your lost or found reports, it will appear here and trigger a notification.'
              : 'Submit a lost or found report or run a pairwise comparison below to generate match candidates.'}
          </p>
          {isAuthenticated && onScanMatches && (
            <div className="pt-2">
              <button
                onClick={handleScan}
                disabled={scanning}
                className="px-4 py-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50"
              >
                {scanning ? 'Scanning Reports...' : 'Scan My Reports Now'}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Match List */}
          <div className="lg:col-span-4 space-y-2.5">
            <div className="flex items-center justify-between px-1 mb-1">
              <span className="text-xs font-semibold text-slate-400">
                {viewMode === 'my_matches' && isAuthenticated ? 'Your Match Candidates' : 'Candidate Pairs'}
              </span>
              <span className="text-[11px] text-slate-500">Ranked by similarity</span>
            </div>

            <div className="space-y-2 max-h-[640px] overflow-y-auto pr-1">
              {visibleMatches.map(m => {
                const l = itemById.get(m.lostItemId);
                const f = itemById.get(m.foundItemId);
                const isSelected = m.id === (activeMatch?.id || '');
                const userClaimForPair =
                  isAuthenticated && f
                    ? claims.find(c => c.itemId === f.id && c.claimantId === currentUser.id)
                    : undefined;

                return (
                  <div
                    key={m.id}
                    onClick={() => setSelectedMatchId(m.id)}
                    className={`p-3.5 rounded-xl border transition-all cursor-pointer text-left ${
                      isSelected
                        ? 'bg-white/[0.08] border-sky-500/40 shadow-sm'
                        : 'bg-[#121214] border-white/[0.06] hover:border-white/[0.14]'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5 gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-sky-500/10 text-sky-400 border border-sky-500/20">
                          {m.confidenceScore}% Similarity
                        </span>
                        {userClaimForPair && (
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-medium capitalize ${
                              userClaimForPair.status === 'accepted'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : userClaimForPair.status === 'declined' || userClaimForPair.status === 'cancelled'
                                  ? 'bg-slate-500/20 text-slate-400'
                                  : 'bg-amber-500/15 text-amber-300'
                            }`}
                          >
                            {userClaimForPair.status}
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-slate-500">
                        {new Date(m.createdAt).toLocaleDateString()}
                      </span>
                    </div>

                    <div className="space-y-1 text-xs">
                      <div className="text-slate-200 font-medium truncate flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shrink-0" />
                        <span className="truncate">{l?.title || 'Lost Item'}</span>
                      </div>
                      <div className="text-slate-400 truncate flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-sky-400 shrink-0" />
                        <span className="truncate">{f?.title || 'Found Item'}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Column: Comparative Inspection */}
          <div className="lg:col-span-8">
            {activeMatch && lostItem && foundItem ? (
              <div className="p-6 rounded-2xl bg-[#121214] border border-white/[0.08] space-y-6">
                {/* Non-ownership disclaimer banner */}
                <div className="px-3.5 py-2.5 rounded-xl bg-amber-500/[0.06] border border-amber-500/20 text-[11px] text-amber-200/90 flex items-start gap-2">
                  <Info className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    <strong>AI Similarity Match — Not Proof of Ownership:</strong> A high similarity score indicates a potential match only. Submit verifiable hidden details so the finder can confirm ownership.
                  </span>
                </div>

                {/* Match Header & Recovery Actions */}
                <div className="p-4 rounded-xl bg-white/[0.02] border border-white/[0.06] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="w-14 h-14 rounded-xl bg-sky-500/10 border border-sky-500/20 flex flex-col items-center justify-center shrink-0">
                      <span className="text-lg font-bold text-sky-400">
                        {activeMatch.confidenceScore}%
                      </span>
                      <span className="text-[9px] uppercase tracking-wider text-slate-500 -mt-0.5">Match</span>
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-semibold text-sm text-white">Potential Match Identified</h3>
                        <span className="px-2 py-0.5 rounded text-[10px] font-medium capitalize bg-white/[0.05] text-slate-300 border border-white/[0.08]">
                          {activeMatch.status}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                        {activeMatch.reasoning}
                      </p>
                    </div>
                  </div>

                  {/* Role-aware Recovery Action */}
                  <div className="flex sm:flex-col gap-2 shrink-0 w-full sm:w-auto">
                    {isLostOwner && !isFinderOwner ? (
                      existingUserClaim ? (
                        <button
                          onClick={onOpenRequestsTab}
                          className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-xs font-medium border flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                            existingUserClaim.status === 'accepted'
                              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                              : existingUserClaim.status === 'completed'
                                ? 'bg-sky-500/15 border-sky-500/30 text-sky-300'
                                : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                          }`}
                        >
                          <Clock className="w-3.5 h-3.5" />
                          <span>
                            {existingUserClaim.status === 'pending'
                              ? 'Recovery Requested (Pending)'
                              : existingUserClaim.status === 'accepted'
                                ? 'Recovery Accepted'
                                : 'Recovery Completed'}
                          </span>
                        </button>
                      ) : (
                        <button
                          onClick={() => onOpenClaimModal(foundItem, activeMatch, lostItem)}
                          className="flex-1 sm:flex-none px-4 py-2 rounded-lg text-xs font-semibold bg-sky-400 hover:bg-sky-300 text-slate-950 transition-colors shadow-sm cursor-pointer flex items-center justify-center gap-1.5"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>Request Recovery</span>
                        </button>
                      )
                    ) : isFinderOwner ? (
                      <button
                        onClick={onOpenRequestsTab}
                        className="flex-1 sm:flex-none px-4 py-2 rounded-lg text-xs font-medium bg-sky-500/15 border border-sky-500/30 text-sky-300 hover:bg-sky-500/25 transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                      >
                        <Inbox className="w-3.5 h-3.5" />
                        <span>
                          {incomingFinderClaimsCount > 0
                            ? `Review ${incomingFinderClaimsCount} Request${incomingFinderClaimsCount > 1 ? 's' : ''}`
                            : 'Finder: View Requests'}
                        </span>
                      </button>
                    ) : !isAuthenticated ? (
                      <button
                        onClick={onOpenAuthModal}
                        className="flex-1 sm:flex-none px-4 py-2 rounded-lg text-xs font-semibold bg-sky-400 hover:bg-sky-300 text-slate-950 transition-colors cursor-pointer"
                      >
                        Sign In to Request Recovery
                      </button>
                    ) : (
                      <div className="px-3 py-1.5 rounded-lg bg-white/[0.03] border border-white/[0.06] text-[11px] text-slate-400 text-center">
                        Only the lost item&apos;s owner can request recovery
                      </div>
                    )}

                    {isAuthenticated && (isLostOwner || isFinderOwner) && (
                      <button
                        onClick={() => onOpenMessagesModal(foundItem)}
                        className="flex-1 sm:flex-none px-4 py-2 rounded-lg text-xs font-medium bg-white/[0.06] border border-white/[0.1] text-slate-200 hover:text-white hover:bg-white/[0.1] transition-colors cursor-pointer"
                      >
                        {isFinderOwner ? 'Message Owner' : 'Message Finder'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Side-by-Side Cards (Approximate Location, No Private Contact Details) */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Lost Item */}
                  <div className="p-4 rounded-xl bg-white/[0.02] border border-white/[0.06] space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="px-2 py-0.5 rounded text-[10px] font-medium uppercase bg-rose-500/15 text-rose-300 border border-rose-500/25">
                        Lost Report {lostItem.userId === currentUser.id ? '• Yours' : ''}
                      </span>
                      <button
                        onClick={() => onOpenItemDetail(lostItem.id)}
                        className="text-xs text-slate-400 hover:text-white flex items-center gap-0.5 cursor-pointer"
                      >
                        View details <ChevronRight className="w-3 h-3" />
                      </button>
                    </div>

                    <div className="aspect-16/10 rounded-lg bg-slate-950 overflow-hidden border border-white/[0.06]">
                      {lostItem.images?.[0] ? (
                        <img
                          src={lostItem.images[0]}
                          alt={lostItem.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-xs text-slate-600">
                          No image provided
                        </div>
                      )}
                    </div>

                    <div>
                      <h4 className="font-semibold text-sm text-white truncate">{lostItem.title}</h4>
                      <p className="text-xs text-slate-400 mt-1 line-clamp-2 leading-relaxed">{lostItem.description}</p>
                    </div>

                    <div className="text-xs text-slate-400 space-y-1 pt-2 border-t border-white/[0.06]">
                      <div className="flex items-center gap-1.5 text-[11px]">
                        <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        <span className="truncate">{formatApproxLocation(lostItem)}</span>
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                        <Calendar className="w-3.5 h-3.5 shrink-0" />
                        <span>{lostItem.date}</span>
                      </div>
                    </div>
                  </div>

                  {/* Found Item */}
                  <div className="p-4 rounded-xl bg-white/[0.02] border border-white/[0.06] space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="px-2 py-0.5 rounded text-[10px] font-medium uppercase bg-sky-500/15 text-sky-300 border border-sky-500/25">
                        Found Report {foundItem.userId === currentUser.id ? '• Yours' : ''}
                      </span>
                      <button
                        onClick={() => onOpenItemDetail(foundItem.id)}
                        className="text-xs text-slate-400 hover:text-white flex items-center gap-0.5 cursor-pointer"
                      >
                        View details <ChevronRight className="w-3 h-3" />
                      </button>
                    </div>

                    <div className="aspect-16/10 rounded-lg bg-slate-950 overflow-hidden border border-white/[0.06]">
                      {foundItem.images?.[0] ? (
                        <img
                          src={foundItem.images[0]}
                          alt={foundItem.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-xs text-slate-600">
                          No image provided
                        </div>
                      )}
                    </div>

                    <div>
                      <h4 className="font-semibold text-sm text-white truncate">{foundItem.title}</h4>
                      <p className="text-xs text-slate-400 mt-1 line-clamp-2 leading-relaxed">{foundItem.description}</p>
                    </div>

                    <div className="text-xs text-slate-400 space-y-1 pt-2 border-t border-white/[0.06]">
                      <div className="flex items-center gap-1.5 text-[11px]">
                        <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        <span className="truncate">{formatApproxLocation(foundItem)}</span>
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                        <Calendar className="w-3.5 h-3.5 shrink-0" />
                        <span>{foundItem.date}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Similarity Dimensions Breakdown */}
                <div className="p-4 rounded-xl bg-white/[0.02] border border-white/[0.06] space-y-3">
                  <span className="text-xs font-semibold text-slate-300 block">
                    Similarity Dimensions
                  </span>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <div className="flex justify-between text-[11px] mb-1">
                        <span className="text-slate-400">Item Type &amp; Category</span>
                        <span className="text-slate-200 font-medium">
                          {activeMatch.breakdown?.itemTypeScore || 90}%
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                        <div
                          className="h-full bg-sky-400 rounded-full"
                          style={{ width: `${activeMatch.breakdown?.itemTypeScore || 90}%` }}
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] mb-1">
                        <span className="text-slate-400">Color &amp; Visuals</span>
                        <span className="text-slate-200 font-medium">
                          {activeMatch.breakdown?.colorVisualScore || 85}%
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                        <div
                          className="h-full bg-sky-400 rounded-full"
                          style={{ width: `${activeMatch.breakdown?.colorVisualScore || 85}%` }}
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] mb-1">
                        <span className="text-slate-400">Brand &amp; Hardware</span>
                        <span className="text-slate-200 font-medium">
                          {activeMatch.breakdown?.brandModelScore || 88}%
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                        <div
                          className="h-full bg-sky-400 rounded-full"
                          style={{ width: `${activeMatch.breakdown?.brandModelScore || 88}%` }}
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] mb-1">
                        <span className="text-slate-400">Location Proximity</span>
                        <span className="text-slate-200 font-medium">
                          {activeMatch.breakdown?.locationProximityScore || 92}%
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                        <div
                          className="h-full bg-sky-400 rounded-full"
                          style={{ width: `${activeMatch.breakdown?.locationProximityScore || 92}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Key points */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="p-3.5 rounded-lg bg-emerald-500/[0.04] border border-emerald-500/20 text-xs space-y-2">
                    <div className="flex items-center gap-1.5 text-emerald-300 font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Matching Details</span>
                    </div>
                    <ul className="space-y-1 text-slate-300 list-disc list-inside">
                      {activeMatch.keyMatches.map((km, idx) => (
                        <li key={idx} className="text-[11px]">{km}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="p-3.5 rounded-lg bg-amber-500/[0.04] border border-amber-500/20 text-xs space-y-2">
                    <div className="flex items-center gap-1.5 text-amber-300 font-medium">
                      <AlertCircle className="w-3.5 h-3.5" />
                      <span>Points to Verify</span>
                    </div>
                    <ul className="space-y-1 text-slate-300 list-disc list-inside">
                      {activeMatch.differencesToVerify.map((diff, idx) => (
                        <li key={idx} className="text-[11px]">{diff}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* Recommended Verification Question */}
                <div className="p-4 rounded-xl bg-white/[0.02] border border-white/[0.06] text-xs space-y-1">
                  <span className="font-semibold text-slate-300">
                    Recommended Ownership Question:
                  </span>
                  <p className="text-slate-400 leading-relaxed italic">
                    &ldquo;{activeMatch.recommendedVerificationQuestion}&rdquo;
                  </p>
                </div>
              </div>
            ) : activeMatch ? (
              <div className="p-12 rounded-2xl bg-[#121214] border border-white/[0.08] text-center space-y-2 text-slate-400">
                <AlertCircle className="w-6 h-6 text-amber-400 mx-auto" />
                <p className="text-xs font-medium text-white">Associated report no longer available</p>
                <p className="text-[11px] text-slate-400">
                  One of the reports linked to this match record ({activeMatch.confidenceScore}% similarity) was removed or could not be loaded.
                </p>
              </div>
            ) : (
              <div className="p-12 rounded-2xl bg-[#121214] border border-white/[0.08] text-center text-slate-500">
                <p>No active match selected.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* On-Demand Pairwise Match Comparison Tester */}
      <div className="p-5 rounded-2xl bg-[#121214] border border-white/[0.08] space-y-3.5">
        <div>
          <h3 className="font-semibold text-sm text-white">
            Custom Pair Comparison
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Compare any registered lost item and found item to detect and record potential matches.
          </p>
        </div>

        {pairError && (
          <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs">
            {pairError}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
          <div className="sm:col-span-5">
            <label className="block text-xs text-slate-400 mb-1">Lost Item</label>
            <select
              value={testLostId}
              onChange={e => setTestLostId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0f0f11] border border-white/[0.08] text-white text-xs focus:border-sky-500/50 focus:outline-none"
            >
              <option value="">Select lost report...</option>
              {lostItems.map(item => (
                <option key={item.id} value={item.id}>
                  {item.title} ({item.location.city})
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-5">
            <label className="block text-xs text-slate-400 mb-1">Found Item</label>
            <select
              value={testFoundId}
              onChange={e => setTestFoundId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0f0f11] border border-white/[0.08] text-white text-xs focus:border-sky-500/50 focus:outline-none"
            >
              <option value="">Select found report...</option>
              {foundItems.map(item => (
                <option key={item.id} value={item.id}>
                  {item.title} ({item.location.city})
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <button
              onClick={handleRunPairwiseTest}
              disabled={testingPair || !testLostId || !testFoundId}
              className="w-full py-2 rounded-lg text-xs font-medium bg-white/[0.08] hover:bg-white/[0.12] text-white border border-white/[0.1] transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              {testingPair ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  Testing...
                </>
              ) : (
                'Compare Items'
              )}
            </button>
          </div>
        </div>

        {pairTestResult && (
          <div className="mt-3 p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.08] space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-white">
                Match Result: {pairTestResult.confidenceScore}%
              </span>
              <span className="px-2 py-0.5 rounded text-[10px] uppercase font-medium bg-sky-500/10 text-sky-400">
                {pairTestResult.confidenceScore < 60
                  ? 'Low Correlation'
                  : pairTestResult.persisted === false
                    ? 'Preview Only (Not Your Report)'
                    : 'Potential Match Recorded'}
              </span>
            </div>
            <p className="text-slate-300 leading-relaxed">{pairTestResult.reasoning}</p>
          </div>
        )}
      </div>
    </div>
  );
};
