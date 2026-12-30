import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type { ItemReport, MatchRecord, ClaimRecord, NotificationItem } from '../types/index.ts';

// 1. Resolve Supabase credentials from Vite environment or localStorage override
export function getStoredSupabaseConfig(): { url: string; anonKey: string; isConfigured: boolean; source: 'env' | 'storage' | 'none' } {
  const envUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
  const envKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

  if (envUrl && envKey && !envUrl.includes('your-project')) {
    return { url: envUrl, anonKey: envKey, isConfigured: true, source: 'env' };
  }

  try {
    const localUrl = (localStorage.getItem('retriva_supabase_url') || '').trim();
    const localKey = (localStorage.getItem('retriva_supabase_anon_key') || '').trim();
    if (localUrl && localKey) {
      return { url: localUrl, anonKey: localKey, isConfigured: true, source: 'storage' };
    }
  } catch {
    // LocalStorage unavailable
  }

  return { url: '', anonKey: '', isConfigured: false, source: 'none' };
}

export function saveCustomSupabaseConfig(url: string, anonKey: string) {
  try {
    localStorage.setItem('retriva_supabase_url', url.trim());
    localStorage.setItem('retriva_supabase_anon_key', anonKey.trim());
    // Also notify backend server so backend sync matches
    syncSupabaseConfigToBackend(url.trim(), anonKey.trim()).catch(() => {});
    window.location.reload();
  } catch (err) {
    console.error('Failed to save Supabase config to storage:', err);
  }
}

export function clearCustomSupabaseConfig() {
  try {
    localStorage.removeItem('retriva_supabase_url');
    localStorage.removeItem('retriva_supabase_anon_key');
    window.location.reload();
  } catch (err) {
    console.error('Failed to clear Supabase config from storage:', err);
  }
}

export async function syncSupabaseConfigToBackend(url: string, anonKey: string): Promise<boolean> {
  try {
    const res = await fetch('/api/config/supabase', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, anonKey }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

const config = getStoredSupabaseConfig();

// 2. Initialize Supabase Client
export const supabase: SupabaseClient | null = config.isConfigured
  ? createClient(config.url, config.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export const isSupabaseReady = Boolean(supabase);

// Automatically notify backend server on startup if credentials exist
if (config.isConfigured) {
  syncSupabaseConfigToBackend(config.url, config.anonKey).catch(() => {});
}

// 3. Schema & Database Health Inspector
export type TableHealthState = 'ok' | 'missing' | 'outdated';

export interface TableHealthStatus {
  table: string;
  state: TableHealthState;
  exists: boolean;
  outdated: boolean;
  missingColumns?: string[];
  error?: string;
}

export interface SchemaHealthReport {
  connected: boolean;
  allTablesReady: boolean;
  missingTables: string[];
  outdatedTables: string[];
  tableStatuses: Record<string, TableHealthStatus>;
  profilesTableExists: boolean;
  reportsTableExists: boolean;
  matchesTableExists: boolean;
  claimsTableExists: boolean;
  messagesTableExists: boolean;
  notificationsTableExists: boolean;
  storageBucketExists: boolean;
  profilesError?: string;
  reportsError?: string;
  matchesError?: string;
  claimsError?: string;
  messagesError?: string;
  notificationsError?: string;
  storageError?: string;
  checkedAt: string;
}

export function isUuid(value?: string | null): boolean {
  if (!value) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function isMissingColumnError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = error.code || '';
  const msg = (error.message || '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    (msg.includes('column') && (msg.includes('does not exist') || msg.includes('schema cache')))
  );
}

export function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = error.code || '';
  const msg = (error.message || '').toLowerCase();
  return (
    code === 'PGRST205' ||
    code === 'PGRST204' ||
    code === '42P01' ||
    code === '42703' ||
    msg.includes('schema cache') ||
    msg.includes('does not exist')
  );
}

const REQUIRED_PUBLIC_TABLES = [
  'profiles',
  'reports',
  'matches',
  'claims',
  'messages',
  'notifications',
] as const;

type RequiredTableName = (typeof REQUIRED_PUBLIC_TABLES)[number];

const REQUIRED_TABLE_COLUMNS: Record<RequiredTableName, string> = {
  profiles: 'id, name, email, avatar, phone, trust_score, verified, created_at, updated_at',
  reports: 'id, user_id, type, title, category, description, brand, color, location_city, location_area, date, images, distinctive_features, secret_identifiers, status, holding_status, match_count, created_at, updated_at',
  matches: 'id, lost_item_id, found_item_id, confidence_score, status, reasoning, item_type_score, color_visual_score, brand_model_score, distinctive_features_score, location_proximity_score, date_time_score, key_matches, differences_to_verify, recommended_verification_question, created_at, updated_at',
  claims: 'id, item_id, item_title, item_type, claimant_id, claimant_name, proof_description, proof_images, security_answers, match_id, lost_item_id, finder_id, status, status_note, created_at, updated_at',
  messages: 'id, conversation_id, item_id, item_title, sender_id, sender_name, sender_avatar, receiver_id, content, is_system, timestamp',
  notifications: 'id, user_id, title, message, type, related_item_id, related_match_id, read, created_at',
};

export async function inspectSupabaseDatabase(): Promise<SchemaHealthReport> {
  const result: SchemaHealthReport = {
    connected: false,
    allTablesReady: false,
    missingTables: REQUIRED_PUBLIC_TABLES.map(t => `public.${t}`),
    outdatedTables: [],
    tableStatuses: {},
    profilesTableExists: false,
    reportsTableExists: false,
    matchesTableExists: false,
    claimsTableExists: false,
    messagesTableExists: false,
    notificationsTableExists: false,
    storageBucketExists: false,
    checkedAt: new Date().toISOString(),
  };

  if (!supabase) return result;

  const client = supabase;

  const probeTable = async (
    table: RequiredTableName
  ): Promise<{ table: RequiredTableName; state: TableHealthState; exists: boolean; outdated: boolean; responded: boolean; error?: string }> => {
    try {
      // First check whether the table exists at all
      const { error: baseErr } = await client.from(table).select('id').limit(1);
      if (baseErr) {
        if (baseErr.code === '42501') {
          // Table exists but RLS denied anonymous read
          return { table, state: 'ok', exists: true, outdated: false, responded: true };
        }
        if (baseErr.code === '42P01' || baseErr.code === 'PGRST205') {
          return { table, state: 'missing', exists: false, outdated: false, responded: true, error: baseErr.message };
        }
        if (isMissingColumnError(baseErr)) {
          return { table, state: 'outdated', exists: true, outdated: true, responded: true, error: baseErr.message };
        }
        if (isMissingTableError(baseErr)) {
          return { table, state: 'missing', exists: false, outdated: false, responded: true, error: baseErr.message };
        }
        return {
          table,
          state: 'missing',
          exists: false,
          outdated: false,
          responded: Boolean(baseErr.code),
          error: baseErr.message,
        };
      }

      // Table exists — verify all expected columns exist in schema cache
      const { error: colErr } = await client.from(table).select(REQUIRED_TABLE_COLUMNS[table]).limit(1);
      if (!colErr || colErr.code === '42501') {
        return { table, state: 'ok', exists: true, outdated: false, responded: true };
      }

      if (isMissingColumnError(colErr)) {
        return { table, state: 'outdated', exists: true, outdated: true, responded: true, error: colErr.message };
      }

      return { table, state: 'outdated', exists: true, outdated: true, responded: true, error: colErr.message };
    } catch (err: any) {
      return {
        table,
        state: 'missing',
        exists: false,
        outdated: false,
        responded: false,
        error: err?.message || 'Connection failed',
      };
    }
  };

  try {
    const tableChecks = await Promise.all(REQUIRED_PUBLIC_TABLES.map(probeTable));
    const missing: string[] = [];
    const outdated: string[] = [];

    for (const check of tableChecks) {
      if (check.responded) result.connected = true;
      if (check.state === 'missing') missing.push(`public.${check.table}`);
      if (check.state === 'outdated') outdated.push(`public.${check.table}`);

      result.tableStatuses[check.table] = {
        table: `public.${check.table}`,
        state: check.state,
        exists: check.exists,
        outdated: check.outdated,
        error: check.error,
      };

      const isHealthy = check.state === 'ok';
      switch (check.table) {
        case 'profiles':
          result.profilesTableExists = isHealthy;
          result.profilesError = check.error;
          break;
        case 'reports':
          result.reportsTableExists = isHealthy;
          result.reportsError = check.error;
          break;
        case 'matches':
          result.matchesTableExists = isHealthy;
          result.matchesError = check.error;
          break;
        case 'claims':
          result.claimsTableExists = isHealthy;
          result.claimsError = check.error;
          break;
        case 'messages':
          result.messagesTableExists = isHealthy;
          result.messagesError = check.error;
          break;
        case 'notifications':
          result.notificationsTableExists = isHealthy;
          result.notificationsError = check.error;
          break;
      }
    }

    result.missingTables = missing;
    result.outdatedTables = outdated;
    result.allTablesReady = missing.length === 0 && outdated.length === 0;

    // Check Storage Bucket: try listing objects first (uses public SELECT policy on storage.objects),
    // then fallback to getBucket metadata check.
    const { error: listErr } = await client.storage.from('item-images').list('', { limit: 1 });
    if (!listErr) {
      result.storageBucketExists = true;
    } else {
      const { data: bucketData, error: bucketErr } = await client.storage.getBucket('item-images');
      if (!bucketErr && bucketData) {
        result.storageBucketExists = true;
      } else {
        result.storageError =
          listErr.message ||
          bucketErr?.message ||
          'Storage bucket "item-images" is missing or lacks public read policies.';
      }
    }

    return result;
  } catch (err: any) {
    result.profilesError = err?.message || 'Connection failed';
    return result;
  }
}

// 4. Storage Helper: Upload Item Photos to 'item-images' Bucket
export async function uploadItemImageToStorage(file: File | Blob, fileNamePrefix = 'item'): Promise<string> {
  if (!supabase) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.readAsDataURL(file);
    });
  }

  try {
    const fileExt = file instanceof File ? file.name.split('.').pop() || 'jpg' : 'jpg';
    const filePath = `${fileNamePrefix}_${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${fileExt}`;

    const { data, error } = await supabase.storage
      .from('item-images')
      .upload(filePath, file, {
        cacheControl: '3600',
        upsert: false,
      });

    if (error) {
      console.warn('Supabase storage upload error, falling back to data URL:', error.message);
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result as string);
        reader.readAsDataURL(file);
      });
    }

    const { data: publicUrlData } = supabase.storage
      .from('item-images')
      .getPublicUrl(data.path);

    return publicUrlData.publicUrl;
  } catch (err) {
    console.error('Failed to upload image to Supabase Storage:', err);
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.readAsDataURL(file);
    });
  }
}

// 5. Map DB Row <-> App Models (Strips private details unless viewer owns the report)
export function mapRowToItemReport(row: any, viewerUserId?: string | null): ItemReport {
  const isOwner = Boolean(viewerUserId && row.user_id === viewerUserId);
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    category: row.category,
    description: row.description,
    brand: row.brand || '',
    color: row.color,
    location: {
      address: row.location_address || '',
      city: row.location_city || '',
      area: row.location_area || '',
      landmark: row.location_landmark || '',
      lat: row.location_lat ? Number(row.location_lat) : undefined,
      lng: row.location_lng ? Number(row.location_lng) : undefined,
    },
    date: row.date,
    time: row.time || '',
    images: Array.isArray(row.images) ? row.images : [],
    distinctiveFeatures: Array.isArray(row.distinctive_features) ? row.distinctive_features : [],
    secretIdentifiers: isOwner ? (row.secret_identifiers || '') : '',
    reward: row.reward || '',
    status: row.status,
    holdingStatus: row.holding_status || undefined,
    userId: row.user_id,
    userContact: {
      name: row.contact_name || 'Verified Member',
      email: isOwner ? (row.contact_email || '') : '',
      phone: isOwner ? (row.contact_phone || '') : '',
      showPhone: false,
    },
    matchCount: row.match_count || 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapRowToMatchRecord(row: any): MatchRecord {
  return {
    id: row.id,
    lostItemId: row.lost_item_id,
    foundItemId: row.found_item_id,
    confidenceScore: Number(row.confidence_score ?? 0),
    status: row.status || 'suggested',
    reasoning: row.reasoning || '',
    breakdown: {
      itemTypeScore: Number(row.item_type_score ?? 0),
      colorVisualScore: Number(row.color_visual_score ?? 0),
      brandModelScore: Number(row.brand_model_score ?? 0),
      distinctiveFeaturesScore: Number(row.distinctive_features_score ?? 0),
      locationProximityScore: Number(row.location_proximity_score ?? 0),
      dateTimeScore: Number(row.date_time_score ?? 0),
    },
    keyMatches: Array.isArray(row.key_matches) ? row.key_matches : [],
    differencesToVerify: Array.isArray(row.differences_to_verify) ? row.differences_to_verify : [],
    recommendedVerificationQuestion: row.recommended_verification_question || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapRowToClaimRecord(row: any): ClaimRecord {
  return {
    id: row.id,
    itemId: row.item_id,
    itemTitle: row.item_title || '',
    itemType: row.item_type || 'found',
    claimantId: row.claimant_id,
    claimantName: row.claimant_name || 'Verified Member',
    proofDescription: row.proof_description || '',
    proofImages: Array.isArray(row.proof_images) ? row.proof_images : [],
    securityAnswers: row.security_answers || '',
    matchId: row.match_id || undefined,
    lostItemId: row.lost_item_id || undefined,
    finderId: row.finder_id || undefined,
    status: row.status || 'pending',
    statusNote: row.status_note || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapRowToNotification(row: any): NotificationItem {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title || '',
    message: row.message || '',
    type: row.type || 'system',
    relatedItemId: row.related_item_id || undefined,
    relatedMatchId: row.related_match_id || undefined,
    read: Boolean(row.read),
    createdAt: row.created_at,
  };
}

export function mapItemReportToRow(item: Partial<ItemReport>, authUserId: string) {
  const row: any = {
    user_id: authUserId,
    type: item.type,
    title: item.title,
    category: item.category,
    description: item.description,
    brand: item.brand || '',
    color: item.color || 'Unspecified',
    location_address: item.location?.address || '',
    location_city: item.location?.city || 'New York',
    location_area: item.location?.area || 'Local Area',
    location_landmark: item.location?.landmark || '',
    location_lat: item.location?.lat,
    location_lng: item.location?.lng,
    date: item.date || new Date().toISOString().split('T')[0],
    time: item.time || '',
    images: Array.isArray(item.images) ? item.images : [],
    distinctive_features: Array.isArray(item.distinctiveFeatures) ? item.distinctiveFeatures : [],
    secret_identifiers: item.secretIdentifiers || '',
    reward: item.reward || '',
    status: item.status || 'active',
    holding_status: item.holdingStatus ?? (item.type === 'found' ? 'with_finder' : null),
    contact_name: item.userContact?.name || '',
    contact_email: item.userContact?.email || '',
    contact_phone: item.userContact?.phone || '',
    contact_show_phone: Boolean(item.userContact?.showPhone),
    match_count: item.matchCount || 0,
  };

  // If item already has a valid UUID format, preserve it
  if (item.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(item.id)) {
    row.id = item.id;
  }

  return row;
}
