import React, { useState, useEffect, useMemo } from 'react';
import {
  User as UserIcon,
  MapPin,
  Calendar,
  Sparkles,
  Edit3,
  Trash2,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Layers,
  ExternalLink,
  Mail,
  RefreshCw,
  Inbox,
  Send,
  XCircle,
  Clock,
  MessageSquare,
  Info,
} from 'lucide-react';
import type { ClaimRecord, ClaimStatus, ItemReport, MatchRecord, NotificationItem } from '../types/index.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { AnimatedCheckmark } from './AnimatedCheckmark.tsx';

export type DashboardSubTab = 'all' | 'lost' | 'found' | 'matches' | 'requests' | 'profile';

interface DashboardViewProps {
  userReports: ItemReport[];
  allItems: ItemReport[];
  matches: MatchRecord[];
  matchesError?: string | null;
  claims: ClaimRecord[];
  claimsLoading?: boolean;
  claimsError?: string | null;
  notifications?: NotificationItem[];
  notificationsError?: string | null;
  initialSubTab?: DashboardSubTab;
  onOpenReportModal: (type: 'lost' | 'found') => void;
  onOpenItemDetail: (id: string) => void;
  onUpdateItemStatus: (id: string, status: string) => Promise<void>;
  onDeleteItem: (id: string) => Promise<void>;
  onEditItem: (item: ItemReport) => void;
  onOpenClaimModal: (item: ItemReport, match?: MatchRecord, lostItem?: ItemReport) => void;
  onOpenMessagesModal: (item: ItemReport) => void;
  onRespondToClaim: (claimId: string, status: ClaimStatus, statusNote?: string) => Promise<void>;
  onScanMatches: () => Promise<number>;
  onRefreshClaims: () => Promise<void>;
  onRefreshNotifications?: () => void;
  onOpenAuthModal: () => void;
  onOpenSetupModal?: () => void;
}

const CLAIM_STATUS_STYLES: Record<ClaimStatus, string> = {
  pending: 'bg-amber-500/15 text-amber-300 border border-amber-500/30',
  accepted: 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30',
  declined: 'bg-rose-500/15 text-rose-300 border border-rose-500/30',
  cancelled: 'bg-slate-500/20 text-slate-400 border border-slate-500/30',
  completed: 'bg-sky-500/15 text-sky-300 border border-sky-500/30',
};

export const DashboardView: React.FC<DashboardViewProps> = ({
  userReports,
  allItems,
  matches,
  matchesError = null,
  claims,
  claimsLoading = false,
  claimsError = null,
  notifications = [],
  notificationsError = null,
  initialSubTab = 'all',
  onOpenReportModal,
  onOpenItemDetail,
  onUpdateItemStatus,
  onDeleteItem,
  onEditItem,
  onOpenClaimModal,
  onOpenMessagesModal,
  onRespondToClaim,
  onScanMatches,
  onRefreshClaims,
  onRefreshNotifications,
  onOpenAuthModal,
  onOpenSetupModal,
}) => {
  const { user, profile, updateProfile } = useAuth();

  const [activeTab, setActiveTab] = useState<DashboardSubTab>(initialSubTab);
  const [profileName, setProfileName] = useState(profile?.name || '');
  const [profilePhone, setProfilePhone] = useState(profile?.phone || '');
  const [isUpdatingProfile, setIsUpdatingProfile] = useState(false);
  const [profileMessage, setProfileMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Matches & Requests interactive states
  const [scanningMatches, setScanningMatches] = useState(false);
  const [matchFeedback, setMatchFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [requestFeedback, setRequestFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [processingClaimId, setProcessingClaimId] = useState<string | null>(null);
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});

  useEffect(() => {
    setActiveTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (profile?.name) setProfileName(profile.name);
    if (profile?.phone !== undefined) setProfilePhone(profile.phone || '');
  }, [profile?.name, profile?.phone]);

  const itemById = useMemo(() => new Map(allItems.map(i => [i.id, i])), [allItems]);

  if (!user && !profile) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-20 text-center">
        <div className="p-8 rounded-3xl bg-[#111113]/80 border border-white/[0.08] shadow-2xl space-y-4 max-w-md mx-auto">
          <div className="w-12 h-12 rounded-2xl bg-sky-500/10 border border-sky-500/20 text-sky-400 flex items-center justify-center mx-auto">
            <UserIcon className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-white">Sign In Required</h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Please sign in to access your personal dashboard, review potential item matches, and manage recovery requests.
          </p>
          <button
            onClick={onOpenAuthModal}
            className="w-full py-2.5 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-xs transition-colors cursor-pointer"
          >
            Sign In / Register
          </button>
        </div>
      </div>
    );
  }

  const currentUserId = user?.id || profile?.id || '';

  const lostReports = userReports.filter(r => r.type === 'lost');
  const foundReports = userReports.filter(r => r.type === 'found');
  const userItemIds = new Set(userReports.map(r => r.id));

  const userMatches = matches.filter(
    m => userItemIds.has(m.lostItemId) || userItemIds.has(m.foundItemId)
  );

  // Separate Recovery Requests into Incoming (Finder) and Outgoing (Lost Owner)
  const incomingRequests = claims.filter(c => {
    const foundReport = itemById.get(c.itemId);
    const ownerId = c.finderId || foundReport?.userId;
    return ownerId === currentUserId && c.claimantId !== currentUserId;
  });

  const outgoingRequests = claims.filter(c => c.claimantId === currentUserId);
  const pendingIncomingCount = incomingRequests.filter(c => c.status === 'pending').length;

  const displayedReports =
    activeTab === 'lost'
      ? lostReports
      : activeTab === 'found'
        ? foundReports
        : userReports;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsUpdatingProfile(true);
    setProfileMessage(null);

    const res = await updateProfile({
      name: profileName,
      phone: profilePhone,
    });

    setIsUpdatingProfile(false);
    if (res.error) {
      setProfileMessage({ type: 'error', text: res.error.message });
    } else {
      setProfileMessage({ type: 'success', text: 'Profile updated successfully!' });
      setTimeout(() => setProfileMessage(null), 3000);
    }
  };

  const confirmDelete = async (id: string) => {
    if (window.confirm('Are you sure you want to delete this report? This action cannot be undone.')) {
      setDeletingId(id);
      try {
        await onDeleteItem(id);
      } finally {
        setDeletingId(null);
      }
    }
  };

  const handleScanMyMatches = async () => {
    setScanningMatches(true);
    setMatchFeedback(null);
    try {
      const count = await onScanMatches();
      setMatchFeedback({
        type: 'success',
        text:
          count > 0
            ? `Detected ${count} potential match${count === 1 ? '' : 'es'} across active reports.`
            : 'No new matches above threshold found right now.',
      });
    } catch (err: any) {
      setMatchFeedback({ type: 'error', text: err.message || 'Failed to run match scan.' });
    } finally {
      setScanningMatches(false);
    }
  };

  const handleClaimAction = async (claimId: string, nextStatus: ClaimStatus) => {
    setProcessingClaimId(claimId);
    setRequestFeedback(null);
    try {
      await onRespondToClaim(claimId, nextStatus, decisionNotes[claimId]);
      const actionText =
        nextStatus === 'accepted'
          ? 'Recovery request accepted. Both parties have been notified.'
          : nextStatus === 'declined'
            ? 'Recovery request declined. Both parties have been notified.'
            : nextStatus === 'cancelled'
              ? 'Recovery request cancelled.'
              : 'Recovery marked as safely returned.';
      setRequestFeedback({ type: 'success', text: actionText });
    } catch (err: any) {
      setRequestFeedback({
        type: 'error',
        text: err.message || 'Failed to update recovery request status.',
      });
    } finally {
      setProcessingClaimId(null);
    }
  };

  const formatApproxLocation = (item?: ItemReport) => {
    if (!item) return 'Approximate area hidden';
    const parts = [item.location.area, item.location.city].filter(Boolean);
    return parts.length > 0 ? `Approx. ${parts.join(', ')}` : 'Approximate area';
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Top Header Card */}
      <div className="p-6 rounded-2xl bg-[#111113]/80 border border-white/[0.08] backdrop-blur-md shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <img
            src={
              profile?.avatar ||
              'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=250&q=80'
            }
            alt={profile?.name}
            className="w-16 h-16 rounded-2xl object-cover border border-white/[0.12] shadow-md"
          />
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-white tracking-tight">
                {profile?.name || user?.email?.split('@')[0]}
              </h1>
              {profile?.verified && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-medium">
                  <ShieldCheck className="w-3 h-3" />
                  Verified
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 font-mono flex items-center gap-2">
              <Mail className="w-3 h-3 text-slate-500" />
              {profile?.email || user?.email}
            </p>
            <p className="text-[11px] text-slate-500 font-mono">
              User ID: <span className="text-slate-400">{currentUserId}</span>
            </p>
          </div>
        </div>

        {/* Quick Report CTAs */}
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => onOpenReportModal('lost')}
            className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-white border border-white/[0.1] text-xs font-medium transition-colors cursor-pointer"
          >
            + File Lost Report
          </button>
          <button
            onClick={() => onOpenReportModal('found')}
            className="px-4 py-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 text-xs font-semibold transition-colors cursor-pointer"
          >
            + File Found Report
          </button>
        </div>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
        <div className="p-4 rounded-xl bg-[#111113]/60 border border-white/[0.06]">
          <p className="text-xs text-slate-400 font-medium">Total Reports</p>
          <p className="text-2xl font-bold text-white mt-1">{userReports.length}</p>
        </div>
        <div className="p-4 rounded-xl bg-[#111113]/60 border border-white/[0.06]">
          <p className="text-xs text-slate-400 font-medium">Lost Items</p>
          <p className="text-2xl font-bold text-rose-400 mt-1">{lostReports.length}</p>
        </div>
        <div className="p-4 rounded-xl bg-[#111113]/60 border border-white/[0.06]">
          <p className="text-xs text-slate-400 font-medium">Found Items</p>
          <p className="text-2xl font-bold text-cyan-400 mt-1">{foundReports.length}</p>
        </div>
        <div className="p-4 rounded-xl bg-[#111113]/60 border border-white/[0.06]">
          <p className="text-xs text-slate-400 font-medium">My Matches</p>
          <p className="text-2xl font-bold text-sky-400 mt-1">{userMatches.length}</p>
        </div>
        <div className="p-4 rounded-xl bg-[#111113]/60 border border-white/[0.06]">
          <p className="text-xs text-slate-400 font-medium">Pending Reviews</p>
          <p className="text-2xl font-bold text-amber-400 mt-1">{pendingIncomingCount}</p>
        </div>
      </div>

      {/* Dashboard Sub-tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-white/[0.03] border border-white/[0.08] w-fit">
        <button
          onClick={() => setActiveTab('all')}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
            activeTab === 'all' ? 'bg-white/[0.1] text-white shadow-xs' : 'text-slate-400 hover:text-white'
          }`}
        >
          All My Reports ({userReports.length})
        </button>
        <button
          onClick={() => setActiveTab('lost')}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'lost'
              ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
          Lost ({lostReports.length})
        </button>
        <button
          onClick={() => setActiveTab('found')}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'found'
              ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
          Found ({foundReports.length})
        </button>
        <button
          onClick={() => setActiveTab('matches')}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'matches'
              ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5 text-sky-400" />
          My Matches ({userMatches.length})
        </button>
        <button
          onClick={() => setActiveTab('requests')}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'requests'
              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <Inbox className="w-3.5 h-3.5 text-emerald-400" />
          <span>Recovery Requests ({incomingRequests.length + outgoingRequests.length})</span>
          {pendingIncomingCount > 0 && (
            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-amber-400 text-slate-950">
              {pendingIncomingCount}
            </span>
          )}
        </button>
        <button
          onClick={() => setActiveTab('profile')}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
            activeTab === 'profile' ? 'bg-white/[0.1] text-white shadow-xs' : 'text-slate-400 hover:text-white'
          }`}
        >
          Profile Settings
        </button>
      </div>

      {/* Tab Content: Reports */}
      {(activeTab === 'all' || activeTab === 'lost' || activeTab === 'found') && (
        <div className="space-y-4">
          {displayedReports.length === 0 ? (
            <div className="py-16 rounded-2xl bg-white/[0.02] border border-dashed border-white/[0.08] text-center space-y-3">
              <Layers className="w-10 h-10 text-slate-500 mx-auto" />
              <h3 className="font-semibold text-sm text-white">No reports found in this tab</h3>
              <p className="text-xs text-slate-400 max-w-sm mx-auto">
                You have not filed any {activeTab !== 'all' ? activeTab : ''} reports yet.
              </p>
              <div className="pt-2">
                <button
                  onClick={() => onOpenReportModal(activeTab === 'found' ? 'found' : 'lost')}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-sky-400 hover:bg-sky-300 text-slate-950 transition-colors cursor-pointer"
                >
                  File a Report Now
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {displayedReports.map(item => (
                <div
                  key={item.id}
                  className="rounded-2xl bg-[#111113] border border-white/[0.08] overflow-hidden flex flex-col hover:border-white/[0.16] transition-all shadow-md group"
                >
                  {/* Image banner */}
                  <div className="relative aspect-video bg-[#090d16] overflow-hidden">
                    {item.images && item.images.length > 0 ? (
                      <img
                        src={item.images[0]}
                        alt={item.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-slate-600 text-xs font-mono">
                        No photo provided
                      </div>
                    )}
                    {/* Status pill */}
                    <div className="absolute top-3 left-3 flex items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase tracking-wider ${
                          item.type === 'lost'
                            ? 'bg-rose-500/80 text-white'
                            : 'bg-cyan-500/80 text-slate-950 font-bold'
                        }`}
                      >
                        {item.type}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-medium capitalize ${
                          item.status === 'returned'
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                            : item.status === 'claimed'
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                              : 'bg-slate-800 text-slate-300 border border-slate-700'
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>
                  </div>

                  {/* Body Content */}
                  <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                    <div>
                      <h3 className="font-semibold text-sm text-white line-clamp-1 group-hover:text-sky-300 transition-colors">
                        {item.title}
                      </h3>
                      <p className="text-xs text-slate-400 line-clamp-2 mt-1">{item.description}</p>

                      <div className="mt-3 space-y-1 text-[11px] text-slate-400">
                        <div className="flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-slate-500" />
                          <span>
                            {item.location.city} • {item.location.area}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-slate-500" />
                          <span>{item.date}</span>
                        </div>
                      </div>
                    </div>

                    {/* Actions Row */}
                    <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        <select
                          value={item.status}
                          onChange={e => onUpdateItemStatus(item.id, e.target.value)}
                          className="px-2 py-1 rounded-lg bg-[#090d16] border border-white/[0.1] text-[11px] text-slate-300 focus:border-sky-500/50 focus:outline-none"
                        >
                          <option value="active">Active</option>
                          <option value="in_review">In Review</option>
                          <option value="claimed">Claimed</option>
                          <option value="returned">Returned</option>
                        </select>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => onOpenItemDetail(item.id)}
                          className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-slate-300 hover:text-white transition-colors cursor-pointer"
                          title="View Details"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => onEditItem(item)}
                          className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-slate-300 hover:text-white transition-colors cursor-pointer"
                          title="Edit Report"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => confirmDelete(item.id)}
                          disabled={deletingId === item.id}
                          className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 hover:text-rose-300 transition-colors cursor-pointer disabled:opacity-50"
                          title="Delete Report"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab Content: My Matches */}
      {activeTab === 'matches' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-white">My Potential Matches</h2>
              <p className="text-xs text-slate-400">
                Matches detected for your reports. AI similarity scores require owner proof verification before handoff.
              </p>
            </div>
            <button
              onClick={handleScanMyMatches}
              disabled={scanningMatches}
              className="px-3.5 py-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-xs transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50 w-fit"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanningMatches ? 'animate-spin' : ''}`} />
              <span>{scanningMatches ? 'Scanning...' : 'Scan for New Matches'}</span>
            </button>
          </div>

          {matchesError && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                <span>{matchesError}</span>
              </div>
              {onOpenSetupModal && (
                <button
                  onClick={onOpenSetupModal}
                  className="px-3 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold text-[11px] cursor-pointer w-fit"
                >
                  Inspect Schema &amp; SQL
                </button>
              )}
            </div>
          )}

          {notificationsError && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                <span>{notificationsError}</span>
              </div>
              <div className="flex items-center gap-2">
                {onRefreshNotifications && (
                  <button
                    onClick={onRefreshNotifications}
                    className="px-2.5 py-1 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-white text-[11px] font-medium cursor-pointer"
                  >
                    Retry
                  </button>
                )}
                {onOpenSetupModal && (
                  <button
                    onClick={onOpenSetupModal}
                    className="px-2.5 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold text-[11px] cursor-pointer"
                  >
                    Inspect Schema &amp; SQL
                  </button>
                )}
              </div>
            </div>
          )}

          {!notificationsError && notifications.filter(n => n.type === 'match' || n.type === 'claim').length > 0 && (
            <div className="p-3.5 rounded-xl bg-[#111113]/70 border border-white/[0.08] space-y-2">
              <span className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider">
                Recent Match &amp; Recovery Alerts
              </span>
              <div className="space-y-1.5">
                {notifications
                  .filter(n => n.type === 'match' || n.type === 'claim')
                  .slice(0, 3)
                  .map(alert => (
                    <div
                      key={alert.id}
                      className="flex items-start justify-between gap-3 text-xs p-2 rounded-lg bg-white/[0.02] border border-white/[0.04]"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-slate-200 truncate">{alert.title}</p>
                        <p className="text-[11px] text-slate-400 line-clamp-1">{alert.message}</p>
                      </div>
                      <span className="text-[10px] text-slate-500 shrink-0">
                        {new Date(alert.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {matchFeedback && (
            <div
              className={`p-3 rounded-xl text-xs flex items-center gap-2 border ${
                matchFeedback.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/25 text-rose-300'
              }`}
            >
              {matchFeedback.type === 'success' ? (
                <AnimatedCheckmark size="sm" tone="emerald" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{matchFeedback.text}</span>
            </div>
          )}

          {userMatches.length === 0 ? (
            <div className="py-16 rounded-2xl bg-white/[0.02] border border-dashed border-white/[0.08] text-center space-y-3">
              <Sparkles className="w-10 h-10 text-slate-500 mx-auto" />
              <h3 className="font-semibold text-sm text-white">No AI matches detected for your reports yet</h3>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Click &ldquo;Scan for New Matches&rdquo; or check back as new lost and found reports are submitted.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {userMatches.map(match => {
                const lostItem = itemById.get(match.lostItemId);
                const foundItem = itemById.get(match.foundItemId);
                const isLostOwner = Boolean(lostItem && lostItem.userId === currentUserId);
                const isFinder = Boolean(foundItem && foundItem.userId === currentUserId);
                const counterItem = isLostOwner ? foundItem : lostItem;

                const activeOrExistingClaim =
                  isLostOwner && foundItem
                    ? claims.find(
                        c =>
                          c.itemId === foundItem.id &&
                          c.claimantId === currentUserId &&
                          (c.status === 'pending' || c.status === 'accepted' || c.status === 'completed')
                      )
                    : undefined;

                const pendingForFinder =
                  isFinder && foundItem
                    ? claims.filter(c => c.itemId === foundItem.id && c.status === 'pending').length
                    : 0;

                return (
                  <div
                    key={match.id}
                    className="p-5 rounded-2xl bg-[#111113] border border-white/[0.08] space-y-4"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      <div className="flex items-start gap-3.5 min-w-0">
                        {counterItem?.images?.[0] ? (
                          <img
                            src={counterItem.images[0]}
                            alt={counterItem.title}
                            className="w-16 h-16 rounded-xl object-cover shrink-0 border border-white/[0.08]"
                          />
                        ) : (
                          <div className="w-16 h-16 rounded-xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-[10px] text-slate-500 shrink-0">
                            No photo
                          </div>
                        )}

                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-sky-500/15 text-sky-300 border border-sky-500/30">
                              {match.confidenceScore}% Similarity
                            </span>
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-medium capitalize bg-white/[0.05] text-slate-300 border border-white/[0.08]">
                              {match.status}
                            </span>
                            <span className="text-[10px] text-amber-300/90">
                              Potential Match Only (Verification Required)
                            </span>
                          </div>

                          <h3 className="text-sm font-semibold text-white truncate">
                            {isLostOwner
                              ? `Potential Found Match: ${foundItem?.title || 'Found Item'}`
                              : `Potential Owner Lost Report: ${lostItem?.title || 'Lost Item'}`}
                          </h3>

                          <p className="text-xs text-slate-300 leading-relaxed">{match.reasoning}</p>

                          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400 pt-1">
                            <span className="flex items-center gap-1">
                              <MapPin className="w-3 h-3 text-slate-500" />
                              {formatApproxLocation(counterItem)}
                            </span>
                            {counterItem?.date && (
                              <span className="flex items-center gap-1">
                                <Calendar className="w-3 h-3 text-slate-500" />
                                {counterItem.date}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {counterItem && (
                          <button
                            onClick={() => onOpenItemDetail(counterItem.id)}
                            className="px-3 py-2 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs text-slate-200 transition-colors cursor-pointer"
                          >
                            View Match Details
                          </button>
                        )}

                        {isLostOwner && foundItem && !isFinder && (
                          activeOrExistingClaim ? (
                            <button
                              onClick={() => setActiveTab('requests')}
                              className={`px-3.5 py-2 rounded-lg text-xs font-medium cursor-pointer flex items-center gap-1.5 ${
                                CLAIM_STATUS_STYLES[activeOrExistingClaim.status]
                              }`}
                            >
                              <Clock className="w-3.5 h-3.5" />
                              <span>
                                Request {activeOrExistingClaim.status}
                              </span>
                            </button>
                          ) : (
                            <button
                              onClick={() => onOpenClaimModal(foundItem, match, lostItem)}
                              className="px-4 py-2 rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-xs transition-colors cursor-pointer flex items-center gap-1.5"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>Request Recovery</span>
                            </button>
                          )
                        )}

                        {isFinder && (
                          <button
                            onClick={() => setActiveTab('requests')}
                            className="px-3.5 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-medium transition-colors cursor-pointer"
                          >
                            {pendingForFinder > 0
                              ? `Review ${pendingForFinder} Request${pendingForFinder > 1 ? 's' : ''}`
                              : 'Manage Requests'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab Content: Recovery Requests (Finder Incoming + Lost Owner Outgoing) */}
      {activeTab === 'requests' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-white">Recovery Requests</h2>
              <p className="text-xs text-slate-400">
                Review incoming ownership verification requests for items you found, or track recovery requests you submitted.
              </p>
            </div>
            <button
              onClick={() => onRefreshClaims()}
              disabled={claimsLoading}
              className="px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50 w-fit"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${claimsLoading ? 'animate-spin' : ''}`} />
              <span>Refresh Requests</span>
            </button>
          </div>

          {claimsError && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{claimsError}</span>
            </div>
          )}

          {requestFeedback && (
            <div
              className={`p-3.5 rounded-xl text-xs flex items-center gap-2 border ${
                requestFeedback.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/25 text-rose-300'
              }`}
            >
              {requestFeedback.type === 'success' ? (
                <AnimatedCheckmark size="sm" tone="emerald" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{requestFeedback.text}</span>
            </div>
          )}

          {claimsLoading && claims.length === 0 ? (
            <div className="py-16 text-center space-y-3 rounded-2xl bg-[#111113] border border-white/[0.08]">
              <div className="w-7 h-7 border-2 border-sky-400 border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="text-xs text-slate-400">Loading recovery requests...</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Incoming Requests (Finder Review) */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-2">
                    <Inbox className="w-4 h-4 text-emerald-400" />
                    <span>Incoming Requests (Items You Found)</span>
                  </h3>
                  <span className="text-[11px] text-slate-500">{incomingRequests.length} total</span>
                </div>

                {incomingRequests.length === 0 ? (
                  <div className="p-8 rounded-2xl bg-white/[0.02] border border-dashed border-white/[0.08] text-center space-y-2">
                    <Inbox className="w-8 h-8 text-slate-500 mx-auto" />
                    <p className="text-xs font-medium text-white">No incoming recovery requests</p>
                    <p className="text-[11px] text-slate-400">
                      When an owner requests recovery of an item you reported as found, it will appear here for your verification.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {incomingRequests.map(claim => {
                      const foundItem = itemById.get(claim.itemId);
                      const isProcessing = processingClaimId === claim.id;
                      const canRespond = Boolean(
                        foundItem && foundItem.userId === currentUserId && claim.claimantId !== currentUserId
                      );

                      return (
                        <div
                          key={claim.id}
                          className="p-4 rounded-2xl bg-[#111113] border border-white/[0.08] space-y-3 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <span className="text-[10px] text-slate-400 uppercase font-medium">
                                Found Item
                              </span>
                              <h4 className="font-semibold text-white truncate">{claim.itemTitle}</h4>
                              <p className="text-[11px] text-slate-400 mt-0.5">
                                Requested by <strong className="text-slate-200">{claim.claimantName}</strong> •{' '}
                                {new Date(claim.createdAt).toLocaleDateString()}
                              </p>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-semibold capitalize shrink-0 ${
                                CLAIM_STATUS_STYLES[claim.status]
                              }`}
                            >
                              {claim.status}
                            </span>
                          </div>

                          <div className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.06] space-y-1.5">
                            <span className="text-[10px] uppercase text-slate-400 font-medium block">
                              Submitted Proof of Ownership
                            </span>
                            <p className="text-slate-200 leading-relaxed">{claim.proofDescription}</p>
                            {claim.securityAnswers && (
                              <p className="text-slate-400 text-[11px] pt-1 border-t border-white/[0.05]">
                                <strong className="text-slate-300">Notes:</strong> {claim.securityAnswers}
                              </p>
                            )}
                          </div>

                          {claim.status === 'pending' && canRespond && (
                            <div className="space-y-2.5 pt-1">
                              <input
                                type="text"
                                value={decisionNotes[claim.id] || ''}
                                onChange={e =>
                                  setDecisionNotes(prev => ({ ...prev, [claim.id]: e.target.value }))
                                }
                                placeholder="Optional note to requester (e.g. verification result or meetup spot)..."
                                className="w-full px-3 py-1.5 rounded-lg bg-[#090d16] border border-white/[0.08] text-xs text-white placeholder-slate-500 focus:border-sky-500/50 focus:outline-none"
                              />
                              <div className="flex items-center gap-2">
                                <button
                                  onClick={() => handleClaimAction(claim.id, 'accepted')}
                                  disabled={isProcessing}
                                  className="flex-1 py-2 px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 text-emerald-300 font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>{isProcessing ? 'Saving...' : 'Accept Request'}</span>
                                </button>
                                <button
                                  onClick={() => handleClaimAction(claim.id, 'declined')}
                                  disabled={isProcessing}
                                  className="flex-1 py-2 px-3 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  <span>Decline</span>
                                </button>
                              </div>
                            </div>
                          )}

                          {claim.status === 'accepted' && canRespond && (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              {foundItem && (
                                <button
                                  onClick={() => onOpenMessagesModal(foundItem)}
                                  className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.1] text-slate-200 text-xs font-medium cursor-pointer flex items-center gap-1.5"
                                >
                                  <MessageSquare className="w-3.5 h-3.5 text-sky-400" />
                                  <span>Message Owner</span>
                                </button>
                              )}
                              <button
                                onClick={() => handleClaimAction(claim.id, 'completed')}
                                disabled={isProcessing}
                                className="px-3 py-1.5 rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-xs cursor-pointer disabled:opacity-50"
                              >
                                {isProcessing ? 'Updating...' : 'Mark Safely Returned'}
                              </button>
                            </div>
                          )}

                          {claim.statusNote && claim.status !== 'pending' && (
                            <p className="text-[11px] text-slate-400 italic">
                              Finder note: &ldquo;{claim.statusNote}&rdquo;
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Outgoing Requests (Lost Owner) */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-2">
                    <Send className="w-4 h-4 text-sky-400" />
                    <span>My Recovery Requests (Items You Claimed)</span>
                  </h3>
                  <span className="text-[11px] text-slate-500">{outgoingRequests.length} total</span>
                </div>

                {outgoingRequests.length === 0 ? (
                  <div className="p-8 rounded-2xl bg-white/[0.02] border border-dashed border-white/[0.08] text-center space-y-2">
                    <Send className="w-8 h-8 text-slate-500 mx-auto" />
                    <p className="text-xs font-medium text-white">No recovery requests submitted yet</p>
                    <p className="text-[11px] text-slate-400">
                      Open a potential match in &ldquo;My Matches&rdquo; and click &ldquo;Request Recovery&rdquo; to verify ownership with the finder.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {outgoingRequests.map(claim => {
                      const foundItem = itemById.get(claim.itemId);
                      const isProcessing = processingClaimId === claim.id;

                      return (
                        <div
                          key={claim.id}
                          className="p-4 rounded-2xl bg-[#111113] border border-white/[0.08] space-y-3 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <span className="text-[10px] text-sky-400 uppercase font-medium">
                                Requested Found Item
                              </span>
                              <h4 className="font-semibold text-white truncate">{claim.itemTitle}</h4>
                              <p className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1.5">
                                <MapPin className="w-3 h-3 text-slate-500 shrink-0" />
                                <span>{formatApproxLocation(foundItem)}</span>
                                <span>•</span>
                                <span>{new Date(claim.createdAt).toLocaleDateString()}</span>
                              </p>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-semibold capitalize shrink-0 ${
                                CLAIM_STATUS_STYLES[claim.status]
                              }`}
                            >
                              {claim.status}
                            </span>
                          </div>

                          <div className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.06] space-y-1">
                            <span className="text-[10px] uppercase text-slate-400 font-medium block">
                              Your Submitted Proof
                            </span>
                            <p className="text-slate-300 leading-relaxed">{claim.proofDescription}</p>
                          </div>

                          {claim.statusNote && (
                            <div className="p-2.5 rounded-lg bg-white/[0.03] border border-white/[0.06] text-[11px] text-slate-300 flex items-start gap-2">
                              <Info className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
                              <span>
                                <strong>Finder response:</strong> {claim.statusNote}
                              </span>
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            {foundItem && (
                              <button
                                onClick={() => onOpenItemDetail(foundItem.id)}
                                className="px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-slate-200 text-xs cursor-pointer"
                              >
                                View Item
                              </button>
                            )}

                            {claim.status === 'pending' && (
                              <button
                                onClick={() => handleClaimAction(claim.id, 'cancelled')}
                                disabled={isProcessing}
                                className="px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-300 text-xs font-medium cursor-pointer disabled:opacity-50"
                              >
                                {isProcessing ? 'Cancelling...' : 'Cancel Request'}
                              </button>
                            )}

                            {claim.status === 'accepted' && foundItem && (
                              <button
                                onClick={() => onOpenMessagesModal(foundItem)}
                                className="px-3 py-1.5 rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-xs cursor-pointer flex items-center gap-1.5"
                              >
                                <MessageSquare className="w-3.5 h-3.5" />
                                <span>Message Finder for Handoff</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab Content: Profile Settings */}
      {activeTab === 'profile' && (
        <div className="max-w-xl p-6 rounded-2xl bg-[#111113] border border-white/[0.08] space-y-5">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-white">Profile Settings</h3>
            <p className="text-xs text-slate-400">
              Manage your personal contact details and verified recovery information
            </p>
          </div>

          {profileMessage && (
            <div
              className={`p-3 rounded-xl text-xs flex items-center gap-2 ${
                profileMessage.type === 'success'
                  ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
                  : 'bg-rose-500/15 border border-rose-500/30 text-rose-300'
              }`}
            >
              {profileMessage.type === 'success' ? (
                <AnimatedCheckmark size="sm" tone="emerald" />
              ) : (
                <AlertCircle className="w-4 h-4" />
              )}
              <span>{profileMessage.text}</span>
            </div>
          )}

          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">Display Name</label>
              <input
                type="text"
                required
                value={profileName}
                onChange={e => setProfileName(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#090d16] border border-white/[0.1] text-xs text-white focus:border-sky-500/60 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">Email Address</label>
              <input
                type="email"
                disabled
                value={profile?.email || user?.email || ''}
                className="w-full px-3.5 py-2 rounded-xl bg-[#090d16]/50 border border-white/[0.05] text-xs text-slate-500 font-mono cursor-not-allowed"
              />
              <span className="text-[10px] text-slate-500">Email managed by Supabase Authentication</span>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">Phone Number (Private — Never Shown Publicly)</label>
              <input
                type="tel"
                value={profilePhone}
                onChange={e => setProfilePhone(e.target.value)}
                placeholder="+1 (555) 000-0000"
                className="w-full px-3.5 py-2 rounded-xl bg-[#090d16] border border-white/[0.1] text-xs text-white focus:border-sky-500/60 focus:outline-none"
              />
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={isUpdatingProfile}
                className="px-4 py-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50"
              >
                {isUpdatingProfile ? 'Saving...' : 'Save Profile Changes'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
