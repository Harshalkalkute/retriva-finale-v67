import type {
  ItemReport,
  MatchRecord,
  ClaimRecord,
  ClaimStatus,
  Message,
  NotificationItem,
  User,
  AIAnalysisResult,
  FilterState,
  Category,
} from '../types/index.ts';
import {
  supabase,
  isSupabaseReady,
  isMissingTableError,
  isMissingColumnError,
  isUuid,
  mapRowToItemReport,
  mapItemReportToRow,
  mapRowToMatchRecord,
  mapRowToClaimRecord,
  mapRowToNotification,
} from '../lib/supabase.ts';

const API_BASE = '/api';

const SAFE_CLAIM_COLUMNS =
  'id, item_id, item_title, item_type, claimant_id, claimant_name, proof_description, proof_images, security_answers, match_id, lost_item_id, finder_id, status, status_note, created_at, updated_at';

async function getAuthHeaders(actorId?: string): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (supabase) {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (session?.access_token) {
        headers['Authorization'] = `Bearer ${session.access_token}`;
      }
    } catch {
      // ignore
    }
  }
  if (actorId && actorId !== 'guest') {
    headers['x-user-id'] = actorId;
  }
  return headers;
}

async function getCurrentSupabaseUserId(): Promise<string | null> {
  if (!supabase || !isSupabaseReady) return null;
  try {
    const { data } = await supabase.auth.getUser();
    return data?.user?.id || null;
  } catch {
    return null;
  }
}

export async function fetchHealth() {
  const res = await fetch(`${API_BASE}/health`);
  return res.json();
}

export async function fetchUsers(): Promise<User[]> {
  const res = await fetch(`${API_BASE}/users`);
  return res.json();
}

export async function fetchCurrentUser(userId?: string): Promise<User> {
  const url = userId ? `${API_BASE}/users/current?userId=${encodeURIComponent(userId)}` : `${API_BASE}/users/current`;
  const res = await fetch(url);
  return res.json();
}

export async function updateUserProfile(id: string, updates: Partial<User>): Promise<User> {
  const headers = await getAuthHeaders(id);
  const res = await fetch(`${API_BASE}/users/${id}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify(updates),
  });
  return res.json();
}

export async function fetchItems(filters?: Partial<FilterState>, viewerUserId?: string): Promise<ItemReport[]> {
  if (supabase && isSupabaseReady) {
    try {
      const authUserId = viewerUserId || (await getCurrentSupabaseUserId());
      let query = supabase
        .from('reports_safe')
        .select('*')
        .order('created_at', { ascending: false });

      if (filters?.type && filters.type !== 'all' && filters.type !== 'my_reports') {
        query = query.eq('type', filters.type);
      }
      if (filters?.category && filters.category !== 'All') {
        query = query.ilike('category', filters.category);
      }
      if (filters?.city && filters.city !== 'All') {
        query = query.ilike('location_city', filters.city);
      }
      if (filters?.status && filters.status !== 'all') {
        query = query.eq('status', filters.status);
      }

      const { data, error } = await query;
      if (error) {
        console.warn('Supabase fetch reports warning:', error.message);
        if (isMissingTableError(error)) {
          throw new Error(
            "Database error: Table 'public.reports' does not exist in your Supabase project. Please execute supabase-schema.sql in your Supabase SQL Editor."
          );
        }
        throw error;
      }

      if (data) {
        let mapped = data.map(row => mapRowToItemReport(row, authUserId));
        if (filters?.searchQuery?.trim()) {
          const q = filters.searchQuery.toLowerCase();
          mapped = mapped.filter(
            item =>
              item.title.toLowerCase().includes(q) ||
              item.description.toLowerCase().includes(q) ||
              item.category.toLowerCase().includes(q) ||
              item.color.toLowerCase().includes(q) ||
              item.location.area.toLowerCase().includes(q) ||
              item.location.city.toLowerCase().includes(q)
          );
        }
        return mapped;
      }
    } catch (err: any) {
      console.error('Failed to fetch from Supabase reports:', err);
      throw err;
    }
  }

  const params = new URLSearchParams();
  if (filters?.type && filters.type !== 'all' && filters.type !== 'my_reports') {
    params.set('type', filters.type);
  }
  if (filters?.category && filters.category !== 'All') {
    params.set('category', filters.category);
  }
  if (filters?.city && filters.city !== 'All') {
    params.set('city', filters.city);
  }
  if (filters?.searchQuery) {
    params.set('search', filters.searchQuery);
  }
  if (filters?.status && filters.status !== 'all') {
    params.set('status', filters.status);
  }

  const headers = await getAuthHeaders(viewerUserId);
  const res = await fetch(`${API_BASE}/items?${params.toString()}`, { headers });
  return res.json();
}

export async function fetchMatches(userId?: string): Promise<MatchRecord[]> {
  if (supabase && isSupabaseReady) {
    const { data, error } = await supabase
      .from('matches')
      .select('*')
      .order('confidence_score', { ascending: false })
      .order('created_at', { ascending: false });

    if (error) {
      if (isMissingTableError(error)) {
        throw new Error(
          "Database error: Table 'public.matches' is missing or outdated. Please execute the updated supabase-schema.sql in your Supabase SQL Editor."
        );
      }
      throw new Error(`Database error loading matches: ${error.message}`);
    }

    return (data || []).map(mapRowToMatchRecord);
  }

  const headers = await getAuthHeaders(userId);
  const query = userId && userId !== 'guest' ? `?userId=${encodeURIComponent(userId)}` : '';
  const res = await fetch(`${API_BASE}/matches${query}`, { headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to load matches.');
  }
  return res.json();
}

export async function fetchItemById(id: string, viewerUserId?: string): Promise<{ item: ItemReport; matches: MatchRecord[] }> {
  if (supabase && isSupabaseReady) {
    const authUserId = viewerUserId || (await getCurrentSupabaseUserId());
    const { data, error } = await supabase.from('reports_safe').select('*').eq('id', id).single();

    if (!error && data) {
      const item = mapRowToItemReport(data, authUserId);
      let matches: MatchRecord[] = [];
      try {
        const { data: matchRows, error: matchErr } = await supabase
          .from('matches')
          .select('*')
          .or(`lost_item_id.eq.${id},found_item_id.eq.${id}`)
          .order('confidence_score', { ascending: false });

        if (matchErr) {
          console.warn('Could not load item matches:', matchErr.message);
        } else if (matchRows && matchRows.length > 0) {
          const otherIds = Array.from(
            new Set(matchRows.map(m => (m.lost_item_id === id ? m.found_item_id : m.lost_item_id)))
          );
          const { data: relatedReports } = await supabase
            .from('reports_safe')
            .select('*')
            .in('id', otherIds);

          const relatedMap = new Map(
            (relatedReports || []).map(r => [r.id, mapRowToItemReport(r, authUserId)])
          );

          matches = matchRows.map(m => {
            const mapped = mapRowToMatchRecord(m);
            const otherId = mapped.lostItemId === id ? mapped.foundItemId : mapped.lostItemId;
            return {
              ...mapped,
              matchedItem: relatedMap.get(otherId),
            };
          });
        }
      } catch (err: any) {
        console.warn('Item match lookup notice:', err?.message || err);
      }
      return { item, matches };
    }
  }

  const headers = await getAuthHeaders(viewerUserId);
  const res = await fetch(`${API_BASE}/items/${id}`, { headers });
  if (!res.ok) throw new Error('Item not found');
  return res.json();
}

async function persistDetectedMatchToSupabase(
  match: MatchRecord,
  lostItem?: ItemReport,
  foundItem?: ItemReport
): Promise<MatchRecord> {
  if (!supabase || !isSupabaseReady) return { ...match, persisted: true };

  // Avoid failing Postgres UUID cast when comparing local/non-UUID fallback IDs
  if (!isUuid(match.lostItemId) || !isUuid(match.foundItemId)) {
    return { ...match, persisted: false };
  }

  // Check if a match row already exists so rescans preserve confirmed/rejected/reviewing statuses
  let preservedStatus: MatchRecord['status'] = match.status || 'suggested';
  let existingMatchId: string | null = null;
  try {
    const { data: existingMatch, error: lookupErr } = await supabase
      .from('matches')
      .select('id, status')
      .eq('lost_item_id', match.lostItemId)
      .eq('found_item_id', match.foundItemId)
      .maybeSingle();

    if (lookupErr) {
      if (isMissingTableError(lookupErr) || isMissingColumnError(lookupErr)) {
        throw new Error(
          "Database error: Table 'public.matches' is missing or outdated. Please execute the updated supabase-schema.sql in your Supabase SQL Editor."
        );
      }
    } else if (existingMatch) {
      existingMatchId = existingMatch.id;
      if (existingMatch.status && existingMatch.status !== 'suggested') {
        preservedStatus = existingMatch.status;
      }
    }
  } catch (lookupThrow: any) {
    if (lookupThrow?.message?.includes("public.matches")) throw lookupThrow;
  }

  const upsertPayload = {
    lost_item_id: match.lostItemId,
    found_item_id: match.foundItemId,
    confidence_score: Math.min(100, Math.max(0, Math.round(match.confidenceScore))),
    status: preservedStatus,
    reasoning: match.reasoning,
    item_type_score: match.breakdown?.itemTypeScore ?? 0,
    color_visual_score: match.breakdown?.colorVisualScore ?? 0,
    brand_model_score: match.breakdown?.brandModelScore ?? 0,
    distinctive_features_score: match.breakdown?.distinctiveFeaturesScore ?? 0,
    location_proximity_score: match.breakdown?.locationProximityScore ?? 0,
    date_time_score: match.breakdown?.dateTimeScore ?? 0,
    key_matches: match.keyMatches || [],
    differences_to_verify: match.differencesToVerify || [],
    recommended_verification_question: match.recommendedVerificationQuestion || '',
    updated_at: new Date().toISOString(),
  };

  const { data: persistedRow, error } = await supabase
    .from('matches')
    .upsert(upsertPayload, { onConflict: 'lost_item_id,found_item_id' })
    .select('*')
    .single();

  if (error) {
    if (isMissingTableError(error) || isMissingColumnError(error)) {
      throw new Error(
        "Database error: Table 'public.matches' is missing or outdated. Please execute the updated supabase-schema.sql in your Supabase SQL Editor."
      );
    }
    throw new Error(`Failed to store match record: ${error.message}`);
  }

  const persistedMatch = mapRowToMatchRecord(persistedRow);

  // If the match is newly created, the DB trigger creates the deduplicated notification automatically.
  // Attempt a safe fallback insert for older DB setups lacking the trigger; ignore duplicate (23505) & RLS (42501).
  if (!existingMatchId && lostItem && foundItem && lostItem.userId && lostItem.userId !== foundItem.userId) {
    const { error: notifErr } = await supabase.from('notifications').insert({
      user_id: lostItem.userId,
      title: `Potential Match Found (${persistedMatch.confidenceScore}% similarity)`,
      message: `A found report "${foundItem.title}" matches your lost "${lostItem.title}". Review match details to request recovery.`,
      type: 'match',
      related_item_id: foundItem.id,
      related_match_id: persistedMatch.id,
      read: false,
    });

    if (notifErr) {
      if (isMissingTableError(notifErr) || isMissingColumnError(notifErr)) {
        throw new Error(
          "Database error: Table 'public.notifications' is missing. Please execute supabase-schema.sql in Supabase SQL Editor."
        );
      }
      if (notifErr.code !== '23505' && notifErr.code !== '42501') {
        console.warn('Match notification creation note:', notifErr.message);
      }
    }
  }

  return { ...persistedMatch, persisted: true };
}

export async function detectAndPersistMatches(
  targetItem: ItemReport,
  allItems?: ItemReport[]
): Promise<MatchRecord[]> {
  const itemsPool = allItems && allItems.length > 0 ? allItems : await fetchItems(undefined, targetItem.userId);
  const oppositeType = targetItem.type === 'lost' ? 'found' : 'lost';
  const candidates = itemsPool.filter(
    c => c.type === oppositeType && c.status === 'active' && c.id !== targetItem.id && c.userId !== targetItem.userId
  );

  if (candidates.length === 0) return [];

  const headers = await getAuthHeaders(targetItem.userId);
  const res = await fetch(`${API_BASE}/ai/detect-matches`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ targetItem, candidateItems: candidates }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Match detection failed');
  }

  const { matches } = (await res.json()) as { matches: MatchRecord[] };
  if (!Array.isArray(matches) || matches.length === 0) return [];

  if (supabase && isSupabaseReady) {
    const itemById = new Map(itemsPool.map(i => [i.id, i]));
    itemById.set(targetItem.id, targetItem);
    const saved: MatchRecord[] = [];
    for (const m of matches) {
      const lost = itemById.get(m.lostItemId);
      const found = itemById.get(m.foundItemId);
      const persisted = await persistDetectedMatchToSupabase(m, lost, found);
      saved.push(persisted);
    }
    return saved;
  }

  return matches;
}

export async function createItemReport(data: Partial<ItemReport>): Promise<ItemReport> {
  if (supabase && isSupabaseReady) {
    const { data: authData } = await supabase.auth.getUser();
    const authUserId = authData?.user?.id || data.userId;
    if (!authUserId || authUserId === 'guest') {
      throw new Error('Authentication required: You must be logged in to submit a report.');
    }

    if (authData?.user) {
      try {
        await supabase.from('profiles').upsert({
          id: authData.user.id,
          name: authData.user.user_metadata?.full_name || authData.user.email?.split('@')[0] || 'User',
          email: authData.user.email || '',
          avatar:
            authData.user.user_metadata?.avatar_url ||
            'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=250&q=80',
          phone: data.userContact?.phone || '',
          trust_score: 95,
          verified: true,
          updated_at: new Date().toISOString(),
        });
      } catch (profileErr) {
        console.warn('Profile sync pre-check note:', profileErr);
      }
    }

    data = { ...data, images: await uploadImages(data.images || [], authUserId) };
    const row = mapItemReportToRow(data, authUserId);
    const { data: insertedRow, error } = await supabase
      .from('reports')
      .insert([row])
      .select('id')
      .single();

    if (error) {
      console.error('Supabase report insertion failed:', error);
      if (isMissingTableError(error)) {
        throw new Error(
          "Database error: Table 'public.reports' does not exist in your Supabase project. Please execute the SQL schema in Supabase SQL Editor."
        );
      }
      throw new Error(`Database error saving report: ${error.message}${error.code ? ` (${error.code})` : ''}`);
    }

    const createdItem = mapRowToItemReport(await readOwnReport(insertedRow.id), authUserId);

    // Run AI match detection right after creation (caller can also refresh state after createItemReport resolves)
    await detectAndPersistMatches(createdItem).catch(e =>
      console.warn('Match detection after report creation notice:', e?.message || e)
    );

    return createdItem;
  }

  const headers = await getAuthHeaders(data.userId);
  const res = await fetch(`${API_BASE}/items`, {
    method: 'POST',
    headers,
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to create item');
  }
  return res.json();
}

export async function updateItem(id: string, updates: Partial<ItemReport>): Promise<ItemReport> {
  if (supabase && isSupabaseReady) {
    const authUserId = await getCurrentSupabaseUserId();
    const rowUpdates: any = {};
    if (updates.type !== undefined) rowUpdates.type = updates.type;
    if (updates.title !== undefined) rowUpdates.title = updates.title;
    if (updates.category !== undefined) rowUpdates.category = updates.category;
    if (updates.description !== undefined) rowUpdates.description = updates.description;
    if (updates.brand !== undefined) rowUpdates.brand = updates.brand;
    if (updates.color !== undefined) rowUpdates.color = updates.color;
    if (updates.date !== undefined) rowUpdates.date = updates.date;
    if (updates.time !== undefined) rowUpdates.time = updates.time;
    if (updates.secretIdentifiers !== undefined) rowUpdates.secret_identifiers = updates.secretIdentifiers;
    if (updates.status !== undefined) rowUpdates.status = updates.status;
    if (updates.holdingStatus !== undefined) rowUpdates.holding_status = updates.holdingStatus;
    if (updates.reward !== undefined) rowUpdates.reward = updates.reward;
    if (updates.distinctiveFeatures !== undefined) rowUpdates.distinctive_features = updates.distinctiveFeatures;
    if (updates.images !== undefined) rowUpdates.images = updates.images;
    if (updates.userContact) {
      if (updates.userContact.phone !== undefined) rowUpdates.contact_phone = updates.userContact.phone;
      if (updates.userContact.showPhone !== undefined) rowUpdates.contact_show_phone = updates.userContact.showPhone;
    }
    if (updates.location) {
      if (updates.location.address !== undefined) rowUpdates.location_address = updates.location.address;
      if (updates.location.city !== undefined) rowUpdates.location_city = updates.location.city;
      if (updates.location.area !== undefined) rowUpdates.location_area = updates.location.area;
      if (updates.location.landmark !== undefined) rowUpdates.location_landmark = updates.location.landmark;
    }
    rowUpdates.updated_at = new Date().toISOString();

    const { data, error } = await supabase
      .from('reports')
      .update(rowUpdates)
      .eq('id', id)
      .select('id')
      .single();

    if (error) {
      throw new Error(`Database error updating report: ${error.message}`);
    }
    return mapRowToItemReport(await readOwnReport(data.id), authUserId);
  }

  const headers = await getAuthHeaders();
  const res = await fetch(`${API_BASE}/items/${id}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify(updates),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to update item');
  }
  return res.json();
}

export async function deleteItem(id: string): Promise<{ success: boolean }> {
  if (supabase && isSupabaseReady) {
    const { error } = await supabase.from('reports').delete().eq('id', id);
    if (error) {
      throw new Error(`Database error deleting report: ${error.message}`);
    }
    return { success: true };
  }

  const headers = await getAuthHeaders();
  const res = await fetch(`${API_BASE}/items/${id}`, {
    method: 'DELETE',
    headers,
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to delete item');
  }
  return res.json();
}

export async function fetchItemMatches(id: string): Promise<MatchRecord[]> {
  if (supabase && isSupabaseReady) {
    const { matches } = await fetchItemById(id);
    return matches;
  }
  const res = await fetch(`${API_BASE}/items/${id}/matches`);
  return res.json();
}

export async function compareItemPair(
  lostItemId: string,
  foundItemId: string,
  lostItemObj?: ItemReport,
  foundItemObj?: ItemReport
): Promise<MatchRecord> {
  const headers = await getAuthHeaders(lostItemObj?.userId || foundItemObj?.userId);
  const res = await fetch(`${API_BASE}/ai/compare-pair`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      lostItemId,
      foundItemId,
      lostItem: lostItemObj,
      foundItem: foundItemObj,
    }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Failed to compare items');
  }

  const matchResult = (await res.json()) as MatchRecord;

  if (supabase && isSupabaseReady && matchResult.confidenceScore >= 60 && matchResult.lostItemId && matchResult.foundItemId) {
    const authUserId = await getCurrentSupabaseUserId();
    const ownsEitherReport = Boolean(
      authUserId &&
        ((lostItemObj && lostItemObj.userId === authUserId) ||
          (foundItemObj && foundItemObj.userId === authUserId))
    );

    if (!ownsEitherReport) {
      return {
        ...matchResult,
        persisted: false,
        matchedItem: matchResult.matchedItem || foundItemObj,
      };
    }

    const persisted = await persistDetectedMatchToSupabase(matchResult, lostItemObj, foundItemObj);
    return {
      ...persisted,
      persisted: persisted.persisted !== false,
      matchedItem: matchResult.matchedItem || foundItemObj,
    };
  }

  return { ...matchResult, persisted: matchResult.confidenceScore >= 60 };
}

export async function extractImageFeatures(image: string, description?: string): Promise<AIAnalysisResult> {
  const headers = await getAuthHeaders();
  const res = await fetch(`${API_BASE}/ai/extract-features`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ image, description }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Image analysis failed');
  }
  return res.json();
}

export interface ChatMatchingItem {
  id: string;
  title: string;
  type: 'lost' | 'found';
  category?: string;
  color?: string;
  location?: string;
  date?: string;
  image?: string;
  matchReason?: string;
  confidence?: number;
}

export interface ChatDraftReport {
  type: 'lost' | 'found';
  title?: string;
  category?: Category;
  color?: string;
  brand?: string;
  locationCity?: string;
  locationArea?: string;
  locationAddress?: string;
  date?: string;
  distinctiveFeatures?: string[];
  secretIdentifiers?: string;
  reward?: string;
  isComplete?: boolean;
}

export interface ChatResponse {
  reply: string;
  intent?: 'chat' | 'search' | 'report_in_progress' | 'report_ready' | 'user_reports' | 'general_faq';
  matchingItems?: ChatMatchingItem[];
  draftReport?: ChatDraftReport;
  suggestedActions?: string[];
}

export async function sendChatMessage(
  message: string,
  conversationHistory: { role: string; content: string }[] = [],
  userId?: string,
  draftReport?: ChatDraftReport
): Promise<ChatResponse> {
  const headers = await getAuthHeaders(userId);
  const res = await fetch(`${API_BASE}/ai/chat`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ message, conversationHistory, userId, draftReport }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || 'Chat service failed');
  }
  return res.json();
}

export async function submitClaim(data: {
  itemId: string;
  claimantId: string;
  claimantName: string;
  claimantEmail?: string;
  proofDescription: string;
  securityAnswers?: string;
  matchId?: string;
  lostItemId?: string;
}): Promise<ClaimRecord> {
  if (supabase && isSupabaseReady) {
    const { data: authData } = await supabase.auth.getUser();
    const authUser = authData?.user;
    if (!authUser) {
      throw new Error('Authentication required: Please sign in to request recovery.');
    }

    // 1. Verify found report exists and belongs to someone else
    const { data: foundReport, error: reportErr } = await supabase
      .from('reports_safe')
      .select('id, user_id, title, type')
      .eq('id', data.itemId)
      .single();

    if (reportErr || !foundReport) {
      throw new Error('Target item report not found in database.');
    }
    if (foundReport.user_id === authUser.id) {
      throw new Error('You cannot submit a recovery request for your own report.');
    }

    // 2. If linked to a lost report, verify ownership
    if (data.lostItemId) {
      const { data: lostReport, error: lostErr } = await supabase
        .from('reports_safe')
        .select('id, user_id, type')
        .eq('id', data.lostItemId)
        .single();

      if (lostErr || !lostReport || lostReport.user_id !== authUser.id || lostReport.type !== 'lost') {
        throw new Error('Only the owner of the linked lost report can submit this recovery request.');
      }
    }

    // 3. Prevent duplicate active recovery requests
    const { data: existingActive, error: dupErr } = await supabase
      .from('claims')
      .select('id, status')
      .eq('item_id', data.itemId)
      .eq('claimant_id', authUser.id)
      .in('status', ['pending', 'accepted'])
      .limit(1);

    if (dupErr) {
      if (isMissingTableError(dupErr)) {
        throw new Error(
          "Database error: Table 'public.claims' is missing or outdated. Please execute the updated supabase-schema.sql in Supabase SQL Editor."
        );
      }
      throw new Error(`Database check failed: ${dupErr.message}`);
    }

    if (existingActive && existingActive.length > 0) {
      throw new Error('You already have an active recovery request for this item.');
    }

    // 4. Insert recovery request into public.claims
    const insertPayload = {
      item_id: data.itemId,
      item_title: foundReport.title,
      item_type: foundReport.type,
      claimant_id: authUser.id,
      claimant_name:
        data.claimantName?.trim() || authUser.user_metadata?.full_name || authUser.email?.split('@')[0] || 'Verified Member',
      claimant_email: '', // Keep private email out of claims rows
      proof_description: data.proofDescription.trim(),
      security_answers: (data.securityAnswers || '').trim(),
      match_id: data.matchId || null,
      lost_item_id: data.lostItemId || null,
      finder_id: foundReport.user_id,
      status: 'pending',
    };

    const { data: insertedClaim, error: insertErr } = await supabase
      .from('claims')
      .insert([insertPayload])
      .select(SAFE_CLAIM_COLUMNS)
      .single();

    if (insertErr) {
      if (insertErr.code === '23505') {
        throw new Error('You already have an active recovery request for this item.');
      }
      if (isMissingTableError(insertErr)) {
        throw new Error(
          "Database error: Table 'public.claims' needs the updated schema columns. Please run supabase-schema.sql in Supabase SQL Editor."
        );
      }
      throw new Error(`Failed to submit recovery request: ${insertErr.message}`);
    }

    // 5. Notify the finder
    const { error: notifErr } = await supabase.from('notifications').insert({
      user_id: foundReport.user_id,
      title: `New Recovery Request for "${foundReport.title}"`,
      message: `${insertPayload.claimant_name} submitted a recovery request with proof of ownership. Review and accept or decline in Recovery Requests.`,
      type: 'claim',
      related_item_id: foundReport.id,
      related_match_id: data.matchId || null,
      read: false,
    });

    if (notifErr) {
      console.warn('Finder notification note:', notifErr.message);
    }

    return mapRowToClaimRecord(insertedClaim);
  }

  const headers = await getAuthHeaders(data.claimantId);
  const res = await fetch(`${API_BASE}/claims`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ ...data, actorId: data.claimantId }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to submit recovery request');
  }
  return res.json();
}

export async function fetchClaims(
  itemId?: string,
  claimantId?: string,
  actorUserId?: string
): Promise<ClaimRecord[]> {
  if (supabase && isSupabaseReady) {
    const authUserId = actorUserId || (await getCurrentSupabaseUserId());
    if (!authUserId) return [];

    let query = supabase
      .from('claims')
      .select(SAFE_CLAIM_COLUMNS)
      .order('created_at', { ascending: false });

    if (itemId) query = query.eq('item_id', itemId);
    if (claimantId) query = query.eq('claimant_id', claimantId);

    const { data, error } = await query;
    if (error) {
      if (isMissingTableError(error)) {
        throw new Error(
          "Database error: Table 'public.claims' is missing or outdated. Please execute the updated supabase-schema.sql in Supabase SQL Editor."
        );
      }
      throw new Error(`Failed to load recovery requests: ${error.message}`);
    }
    return (data || []).map(mapRowToClaimRecord);
  }

  const effectiveUserId = actorUserId || claimantId;
  if (!effectiveUserId || effectiveUserId === 'guest') return [];

  const params = new URLSearchParams();
  if (itemId) params.set('itemId', itemId);
  if (claimantId) params.set('claimantId', claimantId);
  const headers = await getAuthHeaders(effectiveUserId);
  const res = await fetch(`${API_BASE}/claims?${params.toString()}`, { headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to fetch recovery requests');
  }
  return res.json();
}

export async function updateClaimStatus(
  claimId: string,
  status: ClaimStatus,
  statusNote?: string,
  actorUserId?: string
): Promise<ClaimRecord> {
  if (supabase && isSupabaseReady) {
    const { data: authData } = await supabase.auth.getUser();
    const authUser = authData?.user;
    if (!authUser) {
      throw new Error('Authentication required to update recovery request status.');
    }

    const { data: existingClaim, error: fetchErr } = await supabase
      .from('claims')
      .select(SAFE_CLAIM_COLUMNS)
      .eq('id', claimId)
      .single();

    if (fetchErr || !existingClaim) {
      throw new Error('Recovery request not found or inaccessible.');
    }

    const { data: targetReport, error: reportErr } = await supabase
      .from('reports_safe')
      .select('id, user_id, title')
      .eq('id', existingClaim.item_id)
      .single();

    if (reportErr || !targetReport) {
      throw new Error('Associated found report not found.');
    }

    const isFinder = targetReport.user_id === authUser.id && existingClaim.claimant_id !== authUser.id;
    const isClaimant = existingClaim.claimant_id === authUser.id;

    if (status === 'accepted' || status === 'declined') {
      if (existingClaim.status !== 'pending') {
        throw new Error(`Only pending requests can be ${status}.`);
      }
      if (!isFinder) {
        throw new Error('Only the owner of the found report can accept or decline this recovery request.');
      }
    } else if (status === 'completed') {
      if (existingClaim.status !== 'accepted') {
        throw new Error('Only accepted requests can be marked completed.');
      }
      if (!isFinder) {
        throw new Error('Only the owner of the found report can mark this recovery completed.');
      }
    } else if (status === 'cancelled') {
      if (existingClaim.status !== 'pending') {
        throw new Error('Only pending requests can be cancelled.');
      }
      if (!isClaimant) {
        throw new Error('Only the requester can cancel their own recovery request.');
      }
    } else {
      throw new Error(`Unsupported status transition to "${status}".`);
    }

    const { data: updatedRow, error: updateErr } = await supabase
      .from('claims')
      .update({
        status,
        status_note: statusNote !== undefined ? statusNote.trim() : existingClaim.status_note || '',
        updated_at: new Date().toISOString(),
      })
      .eq('id', claimId)
      .select(SAFE_CLAIM_COLUMNS)
      .single();

    if (updateErr) {
      throw new Error(`Failed to update recovery request: ${updateErr.message}`);
    }

    // Update associated found report and match record status where permitted
    if (status === 'accepted') {
      await supabase
        .from('reports')
        .update({ status: 'claimed', updated_at: new Date().toISOString() })
        .eq('id', existingClaim.item_id)
        .eq('user_id', authUser.id);

      if (existingClaim.match_id) {
        await supabase
          .from('matches')
          .update({ status: 'confirmed', updated_at: new Date().toISOString() })
          .eq('id', existingClaim.match_id);
      }
    } else if (status === 'declined' && existingClaim.match_id) {
      await supabase
        .from('matches')
        .update({ status: 'rejected', updated_at: new Date().toISOString() })
        .eq('id', existingClaim.match_id);
    } else if (status === 'completed') {
      await supabase
        .from('reports')
        .update({ status: 'returned', updated_at: new Date().toISOString() })
        .eq('id', existingClaim.item_id)
        .eq('user_id', authUser.id);
    }

    // Notify parties according to Phase 1 workflow
    if (status === 'accepted' || status === 'declined') {
      const decisionLabel = status === 'accepted' ? 'Accepted' : 'Declined';
      const noteSuffix = statusNote?.trim() ? ` Note: ${statusNote.trim()}` : '';
      const notifPayloads = [
        {
          user_id: existingClaim.claimant_id,
          title: `Recovery Request ${decisionLabel}`,
          message:
            status === 'accepted'
              ? `Your recovery request for "${existingClaim.item_title}" was accepted by the finder. Use in-app messaging to arrange a safe handoff.`
              : `Your recovery request for "${existingClaim.item_title}" was declined by the finder.${noteSuffix}`,
          type: 'claim',
          related_item_id: existingClaim.item_id,
          related_match_id: existingClaim.match_id || null,
          read: false,
        },
        {
          user_id: targetReport.user_id,
          title: `Recovery Request ${decisionLabel}`,
          message:
            status === 'accepted'
              ? `You accepted ${existingClaim.claimant_name}'s recovery request for "${existingClaim.item_title}".`
              : `You declined ${existingClaim.claimant_name}'s recovery request for "${existingClaim.item_title}".`,
          type: 'claim',
          related_item_id: existingClaim.item_id,
          related_match_id: existingClaim.match_id || null,
          read: false,
        },
      ];
      await supabase.from('notifications').insert(notifPayloads);
    } else if (status === 'cancelled') {
      await supabase.from('notifications').insert({
        user_id: targetReport.user_id,
        title: 'Recovery Request Cancelled',
        message: `${existingClaim.claimant_name} cancelled their pending recovery request for "${existingClaim.item_title}".`,
        type: 'claim',
        related_item_id: existingClaim.item_id,
        related_match_id: existingClaim.match_id || null,
        read: false,
      });
    } else if (status === 'completed') {
      await supabase.from('notifications').insert({
        user_id: existingClaim.claimant_id,
        title: 'Item Recovery Completed',
        message: `The finder marked "${existingClaim.item_title}" as safely returned.`,
        type: 'claim',
        related_item_id: existingClaim.item_id,
        related_match_id: existingClaim.match_id || null,
        read: false,
      });
    }

    return mapRowToClaimRecord(updatedRow);
  }

  const headers = await getAuthHeaders(actorUserId);
  const res = await fetch(`${API_BASE}/claims/${claimId}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ status, statusNote, actorId: actorUserId }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to update recovery request status');
  }
  return res.json();
}

export async function fetchMessages(itemId: string): Promise<Message[]> {
  const res = await fetch(`${API_BASE}/messages/${itemId}`);
  return res.json();
}

export async function sendMessage(data: {
  itemId: string;
  senderId: string;
  senderName: string;
  senderAvatar?: string;
  receiverId?: string;
  content: string;
}): Promise<Message> {
  const headers = await getAuthHeaders(data.senderId);
  const res = await fetch(`${API_BASE}/messages`, {
    method: 'POST',
    headers,
    body: JSON.stringify(data),
  });
  return res.json();
}

export async function fetchNotifications(userId: string): Promise<NotificationItem[]> {
  if (!userId || userId === 'guest') return [];

  if (supabase && isSupabaseReady) {
    const { data, error } = await supabase
      .from('notifications')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      if (isMissingTableError(error)) {
        throw new Error(
          "Database error: Table 'public.notifications' is missing. Please execute supabase-schema.sql in Supabase SQL Editor."
        );
      }
      throw new Error(`Failed to fetch notifications: ${error.message}`);
    }
    return (data || []).map(mapRowToNotification);
  }

  const headers = await getAuthHeaders(userId);
  const res = await fetch(`${API_BASE}/notifications?userId=${encodeURIComponent(userId)}`, { headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to load notifications.');
  }
  return res.json();
}

export async function markNotificationRead(id: string, userId?: string): Promise<void> {
  if (supabase && isSupabaseReady) {
    let query = supabase.from('notifications').update({ read: true }).eq('id', id);
    if (userId) query = query.eq('user_id', userId);
    const { error } = await query;
    if (error) throw new Error(error.message);
    return;
  }

  const headers = await getAuthHeaders(userId);
  const res = await fetch(`${API_BASE}/notifications/${id}/read`, { method: 'PUT', headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to mark notification as read');
  }
}

export async function markAllNotificationsRead(userId: string): Promise<void> {
  if (!userId || userId === 'guest') return;

  if (supabase && isSupabaseReady) {
    const { error } = await supabase
      .from('notifications')
      .update({ read: true })
      .eq('user_id', userId)
      .eq('read', false);
    if (error) throw new Error(error.message);
    return;
  }

  const headers = await getAuthHeaders(userId);
  await fetch(`${API_BASE}/notifications/read-all`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ userId }),
  });
}

export function subscribeToUserRealtime(
  userId: string,
  callbacks: {
    onNotificationChange?: () => void;
    onClaimChange?: () => void;
    onMatchChange?: () => void;
  }
): () => void {
  if (!supabase || !isSupabaseReady || !userId || userId === 'guest') {
    return () => {};
  }

  const channel = supabase
    .channel(`retriva-user-sync-${userId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${userId}`,
      },
      () => {
        callbacks.onNotificationChange?.();
      }
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'claims',
      },
      () => {
        callbacks.onClaimChange?.();
      }
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'matches',
      },
      () => {
        callbacks.onMatchChange?.();
      }
    )
    .subscribe();

  return () => {
    supabase?.removeChannel(channel);
  };
}

export async function fetchPlatformStats(): Promise<{
  totalLost: number;
  totalFound: number;
  totalReturned: number;
  highConfidenceMatches: number;
  activeRecoveryRate: string;
  avgMatchTimeHours: string;
}> {
  const res = await fetch(`${API_BASE}/stats`);
  return res.json();
}

// Store photos in the item-images bucket so every visitor gets a light URL
async function uploadImages(images: string[], userId: string): Promise<string[]> {
  return Promise.all(images.map(async src => {
    if (!src.startsWith('data:')) return src;
    const blob = await (await fetch(src)).blob();
    const path = `${userId}/${crypto.randomUUID()}.${blob.type.split('/')[1] || 'jpg'}`;
    const { error } = await supabase!.storage.from('item-images').upload(path, blob, { contentType: blob.type });
    if (error) throw new Error(`Photo upload failed: ${error.message}`);
    return supabase!.storage.from('item-images').getPublicUrl(path).data.publicUrl;
  }));
}

async function readOwnReport(id: string) {
  const { data, error } = await supabase!.from('reports_safe').select('*').eq('id', id).single();
  if (error) throw new Error(`Database error reading report: ${error.message}`);
  return data;
}
