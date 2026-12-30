import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  X,
  ShieldCheck,
  Loader2,
  Info,
  AlertCircle,
  Sparkles,
  MapPin,
} from 'lucide-react';
import type { ItemReport, MatchRecord, User } from '../types/index.ts';
import { submitClaim } from '../services/api.ts';
import { AnimatedCheckmark } from './AnimatedCheckmark.tsx';

interface ClaimVerificationModalProps {
  item: ItemReport;
  currentUser: User;
  matchRecord?: MatchRecord | null;
  lostItem?: ItemReport | null;
  userLostReports?: ItemReport[];
  onClose: () => void;
  onSuccess: () => void;
}

export const ClaimVerificationModal: React.FC<ClaimVerificationModalProps> = ({
  item,
  currentUser,
  matchRecord,
  lostItem,
  userLostReports = [],
  onClose,
  onSuccess,
}) => {
  const [proofDescription, setProofDescription] = useState('');
  const [securityAnswers, setSecurityAnswers] = useState('');
  const [selectedLostId, setSelectedLostId] = useState<string>(lostItem?.id || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const isOwnReport = currentUser.id === item.userId;
  const isMatchRecovery = Boolean(matchRecord || lostItem);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isOwnReport) {
      setError('You cannot submit a recovery request for your own report.');
      return;
    }
    if (!proofDescription.trim()) {
      setError('Please provide specific details proving ownership.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      await submitClaim({
        itemId: item.id,
        claimantId: currentUser.id,
        claimantName: currentUser.name,
        proofDescription: proofDescription.trim(),
        securityAnswers: securityAnswers.trim(),
        matchId: matchRecord?.id,
        lostItemId: selectedLostId || lostItem?.id || undefined,
      });
      setSubmitted(true);
      setTimeout(() => {
        onSuccess();
        onClose();
      }, 1500);
    } catch (err: any) {
      setError(err.message || 'Failed to submit recovery request');
    } finally {
      setLoading(false);
    }
  };

  const activeLostItem = lostItem || userLostReports.find(r => r.id === selectedLostId);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/80 backdrop-blur-sm overflow-y-auto">
      <div className="relative w-full max-w-lg my-auto rounded-2xl bg-[#0f1624] border border-white/[0.08] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.06] bg-[#0c121e]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-sky-400" />
            <h3 className="font-semibold text-sm text-white">
              {isMatchRecovery ? 'Request Item Recovery' : 'Submit Ownership Claim'}
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {submitted ? (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: 'easeOut' }}
            className="p-8 text-center space-y-3"
          >
            <div className="flex justify-center">
              <AnimatedCheckmark size="lg" tone="emerald" />
            </div>
            <motion.h4
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2, duration: 0.25 }}
              className="text-base font-semibold text-white"
            >
              Recovery Request Sent
            </motion.h4>
            <motion.p
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.32, duration: 0.25 }}
              className="text-xs text-slate-400 max-w-sm mx-auto leading-relaxed"
            >
              Your verification details were sent to the finder. You will be notified as soon as they accept or decline your request.
            </motion.p>
          </motion.div>
        ) : (
          <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs">
            {error && (
              <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {/* Target Found Item Summary (Approximate location only; private details withheld) */}
            <div className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.06] flex items-center gap-3">
              {item.images?.[0] && (
                <img
                  src={item.images[0]}
                  alt={item.title}
                  className="w-12 h-12 rounded-lg object-cover shrink-0 border border-white/[0.08]"
                />
              )}
              <div className="overflow-hidden flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] text-sky-400 uppercase font-medium">
                    Target {item.type === 'found' ? 'Found' : 'Lost'} Item
                  </span>
                  {matchRecord && (
                    <span className="px-1.5 py-0.5 rounded bg-sky-500/10 border border-sky-500/20 text-[10px] text-sky-300 font-medium flex items-center gap-1">
                      <Sparkles className="w-2.5 h-2.5" />
                      {matchRecord.confidenceScore}% Similarity
                    </span>
                  )}
                </div>
                <p className="font-medium text-white text-xs truncate mt-0.5">{item.title}</p>
                <p className="text-slate-400 text-[11px] truncate flex items-center gap-1 mt-0.5">
                  <MapPin className="w-3 h-3 text-slate-500 shrink-0" />
                  <span>
                    Approx. {item.location.area || item.location.city}, {item.location.city} • {item.date}
                  </span>
                </p>
              </div>
            </div>

            {/* Linked Lost Report (if applicable) */}
            {activeLostItem ? (
              <div className="p-3 rounded-xl bg-rose-500/[0.04] border border-rose-500/20 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[10px] text-rose-300 uppercase font-medium block">
                    Linked to Your Lost Report
                  </span>
                  <p className="text-xs font-medium text-white truncate">{activeLostItem.title}</p>
                </div>
                <span className="text-[10px] text-slate-400 shrink-0">{activeLostItem.date}</span>
              </div>
            ) : (
              userLostReports.length > 0 &&
              item.type === 'found' && (
                <div className="space-y-1">
                  <label className="block font-medium text-slate-300">
                    Link to Your Lost Report (Optional)
                  </label>
                  <select
                    value={selectedLostId}
                    onChange={e => setSelectedLostId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#0f0f11] border border-white/[0.08] text-white text-xs focus:border-sky-500/50 focus:outline-none"
                  >
                    <option value="">None selected</option>
                    {userLostReports.map(r => (
                      <option key={r.id} value={r.id}>
                        {r.title} ({r.date})
                      </option>
                    ))}
                  </select>
                </div>
              )
            )}

            {/* Recommended verification prompt if coming from AI Match */}
            {matchRecord?.recommendedVerificationQuestion && (
              <div className="p-3 rounded-lg bg-amber-500/[0.06] border border-amber-500/20 text-[11px] text-amber-200/90 space-y-1">
                <span className="font-semibold text-amber-300 block">
                  Suggested Verification Detail:
                </span>
                <p className="leading-relaxed">{matchRecord.recommendedVerificationQuestion}</p>
              </div>
            )}

            {/* Proof Description Field */}
            <div className="space-y-1">
              <label className="block font-medium text-slate-300">
                Proof of Ownership *
              </label>
              <textarea
                value={proofDescription}
                onChange={e => setProofDescription(e.target.value)}
                rows={3}
                placeholder="Describe hidden or unique details only the true owner would know (e.g., lockscreen photo, cardholder name, serial suffix, internal scratch, contents)..."
                className="w-full px-3 py-2 rounded-lg bg-[#0f0f11] border border-white/[0.08] text-white placeholder-slate-500 focus:border-sky-500/50 focus:outline-none"
                required
              />
              <p className="text-[10px] text-slate-500">
                An AI similarity score alone does not prove ownership. The finder will verify your description before accepting.
              </p>
            </div>

            {/* Security Answers / Handoff */}
            <div className="space-y-1">
              <label className="block font-medium text-slate-300">
                Additional Verification &amp; Preferred Public Meetup Notes
              </label>
              <textarea
                value={securityAnswers}
                onChange={e => setSecurityAnswers(e.target.value)}
                rows={2}
                placeholder="Answers to any verification checks or proposed public transit/police station handoff window..."
                className="w-full px-3 py-2 rounded-lg bg-[#0f0f11] border border-white/[0.08] text-white placeholder-slate-500 focus:border-sky-500/50 focus:outline-none"
              />
            </div>

            <div className="p-3 rounded-lg bg-white/[0.02] border border-white/[0.06] text-[11px] text-slate-400 flex items-start gap-2">
              <Info className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
              <span>
                Private contact details remain hidden until recovery is verified. Only one active request per item is allowed.
              </span>
            </div>

            <div className="pt-2 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg text-slate-400 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading || isOwnReport}
                className="px-4 py-2 rounded-lg font-medium bg-sky-400 hover:bg-sky-300 text-slate-950 transition-colors shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Sending Request...
                  </>
                ) : isMatchRecovery ? (
                  'Send Recovery Request'
                ) : (
                  'Submit Ownership Claim'
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
