import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Network from 'expo-network';
import { ArrowDownRight, ArrowUpRight, Bell, CalendarClock, Check, CirclePlus, CreditCard, Pause, Play, Search, Share2, Trash2, Pencil, XCircle, Smartphone } from 'lucide-react-native';
import { DAYS_BEFORE, requestReminderPermission, syncSubscriptionReminders } from './reminders';
import { presentDialog } from './dialogs';

const STORAGE_KEY = 'sift.mobile.subscriptions.v1';
const CURRENCIES = ['UAH', 'USD', 'EUR', 'GBP', 'PLN', 'CZK', 'CHF', 'CAD', 'AUD', 'NZD', 'JPY', 'CNY', 'HKD', 'SGD', 'INR', 'KRW', 'THB', 'AED', 'SAR', 'ILS', 'TRY', 'BRL', 'MXN', 'ZAR', 'SEK', 'NOK', 'DKK', 'HUF', 'RON', 'BGN', 'ISK'];
type Cycle = 'weekly' | 'monthly' | 'quarterly' | 'yearly';
type Status = 'active' | 'paused' | 'cancelled';
type Filter = 'all' | 'overdue' | 'upcoming' | 'paused' | 'cancelled';
type LocalSubscription = { id: string; clientId: string; name: string; amount: number; currency: string; nextDate: string; cycle: Cycle; status: Status; createdAt: string; reminderEnabled: boolean; serverVersion?: number; syncState: 'pending' | 'synced' };
type StoredSubscriptions = { items: LocalSubscription[]; deletedClientIds: string[]; clearPending: boolean };
type ServerSubscription = { id: string; client_id: string; name: string; amount: number; currency: string; cycle: Cycle; next_date: string; status: Status; reminder_enabled: number; created_at: string; updated_at: string; version: number };
type SuggestedSubscription={id:string;name:string;amount:number;currency:string;cycle:Cycle;nextDate:string;enableReminder:boolean};
type SubscriptionHubProps = { locale: string; onScan: () => void; onLogin: () => void; visible: boolean; userId: string | null; apiFetch: (path: string, init?: RequestInit) => Promise<Response>; suggestion?:SuggestedSubscription|null; onSuggestionHandled?:()=>void };

const cycleLabels: Record<Cycle, string> = { weekly: 'Щотижня', monthly: 'Щомісяця', quarterly: 'Щокварталу', yearly: 'Щороку' };
const cycleMonthlyFactor: Record<Cycle, number> = { weekly: 52 / 12, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12 };
function id() { return `local-sub-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`; }
function datePlus(days: number) { const date = new Date(); date.setHours(12, 0, 0, 0); date.setDate(date.getDate() + days); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; }
function datePlusCalendarMonth() { const date = new Date(); date.setHours(12, 0, 0, 0); const day = date.getDate(); date.setDate(1); date.setMonth(date.getMonth() + 1); const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate(); date.setDate(Math.min(day, lastDay)); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; }
function money(value: number, currency: string, locale: string) { try { return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(value); } catch { return `${value.toFixed(2)} ${currency}`; } }
function formatDate(value: string, locale: string) { const date = new Date(`${value}T12:00:00`); return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' }); }
function shiftDate(value: string, days: number) { const date = new Date(`${value}T12:00:00`); if (Number.isNaN(date.getTime())) return datePlus(days); date.setDate(date.getDate() + days); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; }
function parseStoredSubscriptions(raw: string | null): StoredSubscriptions {
  if (!raw) return { items: [], deletedClientIds: [], clearPending: false };
  const parsed: unknown = JSON.parse(raw);
  const stored = Array.isArray(parsed) ? { items: parsed } : parsed && typeof parsed === 'object' ? parsed as { items?: unknown; deletedClientIds?: unknown; clearPending?: unknown } : {};
  const values = Array.isArray(stored.items) ? stored.items : [];
  const items = values.filter((value: unknown) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)).map((value: unknown) => {
    const item = value as Partial<LocalSubscription> & { active?: boolean };
    const status = item.status === 'active' || item.status === 'paused' || item.status === 'cancelled' ? item.status : item.active === false ? 'paused' : 'active';
    return { ...item, id: typeof item.id === 'string' ? item.id : id(), clientId: typeof item.clientId === 'string' ? item.clientId : typeof item.id === 'string' ? item.id : id(), reminderEnabled: item.reminderEnabled === true, status, syncState: item.syncState === 'synced' ? 'synced' : 'pending' } as LocalSubscription;
  });
  return { items, deletedClientIds: Array.isArray(stored.deletedClientIds) ? stored.deletedClientIds.filter((value): value is string => typeof value === 'string') : [], clearPending: stored.clearPending === true };
}
function fromServer(item: ServerSubscription): LocalSubscription {
  return { id: item.id, clientId: item.client_id, name: item.name, amount: item.amount, currency: item.currency, cycle: item.cycle, nextDate: item.next_date, status: item.status, reminderEnabled: item.reminder_enabled === 1, createdAt: item.created_at, serverVersion: item.version, syncState: 'synced' };
}
function sameSubscription(a: LocalSubscription, b: LocalSubscription) {
  return a.name === b.name && a.amount === b.amount && a.currency === b.currency && a.cycle === b.cycle && a.nextDate === b.nextDate && a.status === b.status && a.reminderEnabled === b.reminderEnabled;
}

export default function SubscriptionHub({ locale, onScan, onLogin, visible, userId, apiFetch, suggestion, onSuggestionHandled }: SubscriptionHubProps) {
  const storageKey = userId ? `${STORAGE_KEY}.account.${userId}` : STORAGE_KEY;
  const [items, setItems] = useState<LocalSubscription[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadedStorageKey, setLoadedStorageKey] = useState<string | null>(null);
  const [deletedClientIds, setDeletedClientIds] = useState<string[]>([]);
  const [clearPending, setClearPending] = useState(false);
  const [syncStatus, setSyncStatus] = useState<'local' | 'syncing' | 'synced' | 'offline' | 'error'>('local');
  const [online, setOnline] = useState(true);
  const syncInFlight = useRef(false);
  const localMutationRevision = useRef(0);
  const firstSyncForUser = useRef<string | null>(null);
  const syncRef = useRef(syncNow);
  useEffect(() => { syncRef.current = syncNow; }, [syncNow]);
  const apiFetchRef = useRef(apiFetch);
  const syncContextRef = useRef({ userId, storageKey });
  useEffect(() => { apiFetchRef.current = apiFetch; }, [apiFetch]);
  useEffect(() => { syncContextRef.current = { userId, storageKey }; }, [userId, storageKey]);
  const [formOpen, setFormOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('UAH');
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const [currencySearch, setCurrencySearch] = useState('');
  const [nextDate, setNextDate] = useState(datePlusCalendarMonth());
  const [cycle, setCycle] = useState<Cycle>('monthly');
  const [error, setError] = useState('');
  const [suggestReminder,setSuggestReminder]=useState(false);
  const lastSuggestionId=useRef('');

  useEffect(()=>{if(!visible||!suggestion||lastSuggestionId.current===suggestion.id)return;lastSuggestionId.current=suggestion.id;setName(suggestion.name);setAmount(String(suggestion.amount));setCurrency(CURRENCIES.includes(suggestion.currency)?suggestion.currency:'EUR');setCycle(suggestion.cycle);setNextDate(suggestion.nextDate);setEditingId(null);setSuggestReminder(suggestion.enableReminder);setFormOpen(true);setError('')},[visible,suggestion]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const stored = parseStoredSubscriptions(await AsyncStorage.getItem(storageKey));
        let nextStored = stored;
        if (userId) {
          const guestRaw = await AsyncStorage.getItem(STORAGE_KEY);
          if (guestRaw) {
            const guest = parseStoredSubscriptions(guestRaw);
            const existingIds = new Set(stored.items.map(item => item.clientId));
            nextStored = { ...stored, items: [...stored.items, ...guest.items.filter(item => !existingIds.has(item.clientId))] };
            await AsyncStorage.setItem(storageKey, JSON.stringify(nextStored));
          }
        }
        if (active) { setItems(nextStored.items); setDeletedClientIds(nextStored.deletedClientIds); setClearPending(nextStored.clearPending); setLoadedStorageKey(storageKey); }
      } catch { if (active) { setItems([]); setDeletedClientIds([]); setClearPending(false); setLoadedStorageKey(storageKey); setError('Не вдалося прочитати список підписок.'); } }
      finally { if (active) setLoaded(true); }
    })();
    return () => { active = false; };
  }, [storageKey, userId]);
  const storageReady = loaded && loadedStorageKey === storageKey;
  useEffect(() => {
    if (!storageReady) return;
    void syncSubscriptionReminders(items.map(item=>({...item,locale}))).catch(() => setError('Не вдалося оновити розклад нагадувань.'));
  }, [items, storageReady, locale]);
  useEffect(() => {
    const appSubscription = AppState.addEventListener('change', state => {
      if (state === 'active' && storageReady) {
        void syncSubscriptionReminders(items.map(item=>({...item,locale}))).catch(() => setError('Не вдалося оновити розклад нагадувань.'));
        if (userId) void syncRef.current(true);
      }
    });
    const networkSubscription = Network.addNetworkStateListener(state => {
      const connected = Boolean(state.isConnected && state.isInternetReachable !== false);
      setOnline(connected);
      if (connected && userId) void syncRef.current(true);
    });
    void Network.getNetworkStateAsync().then(state => setOnline(Boolean(state.isConnected && state.isInternetReachable !== false))).catch(() => setOnline(false));
    return () => { appSubscription.remove(); networkSubscription.remove(); };
  }, [items, storageReady, userId, locale]);
  async function persist(next: LocalSubscription[], nextDeleted = deletedClientIds, nextClear = clearPending) {
    localMutationRevision.current += 1;
    const previous = new Map(items.map(item => [item.clientId, item]));
    const normalized = next.map(item => {
      const clientId = item.clientId || item.id;
      const old = previous.get(clientId);
      return { ...item, clientId, syncState: old && sameSubscription(old, item) ? old.syncState : 'pending' as const };
    });
    setItems(normalized); setDeletedClientIds(nextDeleted); setClearPending(nextClear);
    try { await AsyncStorage.setItem(storageKey, JSON.stringify({ items: normalized, deletedClientIds: nextDeleted, clearPending: nextClear } satisfies StoredSubscriptions)); }
    catch { setError('Не вдалося зберегти зміни на пристрої.'); }
  }

  async function syncNow(force = false) {
    if (!userId || !loaded || loadedStorageKey !== storageKey || syncInFlight.current || !force && firstSyncForUser.current === userId && !clearPending && !deletedClientIds.length && !items.some(item => item.syncState === 'pending')) return;
    if (!online) { setSyncStatus('offline'); return; }
    syncInFlight.current = true;
    const startingRevision = localMutationRevision.current;
    setSyncStatus('syncing');
    const request = apiFetchRef.current;
    const migratedItems = new Map<string, LocalSubscription>();
    const send = async (clientId: string, item: LocalSubscription) => {
      const response = await request('/api/manual-subscriptions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ item: { clientId, name: item.name, amount: item.amount, currency: item.currency, cycle: item.cycle, nextDate: item.nextDate, status: item.status, reminderEnabled: item.reminderEnabled } }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Не вдалося синхронізувати підписку.');
    };
    try {
      // Move the pre-login device list with its stable client IDs. The server upsert is idempotent,
      // so retrying after a lost response cannot create duplicate rows.
      if (storageKey !== STORAGE_KEY) {
        const guestRaw = await AsyncStorage.getItem(STORAGE_KEY);
        if (guestRaw) {
          const guest = parseStoredSubscriptions(guestRaw);
          for (const item of guest.items) { await send(item.clientId, item); migratedItems.set(item.clientId, item); }
          await AsyncStorage.removeItem(STORAGE_KEY);
        }
      }
      if (clearPending) {
        const response = await request('/api/manual-subscriptions', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ all: true }) });
        if (!response.ok) throw new Error('Не вдалося очистити підписки в акаунті.');
      }
      if (deletedClientIds.length) {
        for (let index = 0; index < deletedClientIds.length; index += 200) {
          const response = await request('/api/manual-subscriptions', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clientIds: deletedClientIds.slice(index, index + 200) }) });
          if (!response.ok) throw new Error('Не вдалося синхронізувати видалення.');
        }
      }
      for (const item of items) if (item.syncState === 'pending' && (!migratedItems.has(item.clientId) || !sameSubscription(item, migratedItems.get(item.clientId)!))) await send(item.clientId, item);
      const response = await request('/api/manual-subscriptions');
      const data = await response.json() as { items?: ServerSubscription[]; error?: string };
      if (!response.ok || !Array.isArray(data.items)) throw new Error(data.error || 'Не вдалося оновити список з акаунта.');
      if (syncContextRef.current.userId !== userId || syncContextRef.current.storageKey !== storageKey) return;
      const remoteItems = data.items.map(fromServer);
      if (localMutationRevision.current === startingRevision) {
        setItems(remoteItems); setDeletedClientIds([]); setClearPending(false);
        await AsyncStorage.setItem(storageKey, JSON.stringify({ items: remoteItems, deletedClientIds: [], clearPending: false } satisfies StoredSubscriptions));
      } else {
        // Keep edits made while the request was in flight and retry them after this snapshot.
        setItems(current => {
          const latest = new Map(current.map(item => [item.clientId, item]));
          for (const remote of remoteItems) if (latest.get(remote.clientId)?.syncState !== 'pending') latest.set(remote.clientId, remote);
          return [...latest.values()];
        });
      }
      const changedWhileSyncing = localMutationRevision.current !== startingRevision;
      setSyncStatus(changedWhileSyncing ? 'syncing' : 'synced'); setError('');
      firstSyncForUser.current = userId;
    } catch (e) {
      setSyncStatus(online ? 'error' : 'offline');
      setError(e instanceof Error ? e.message : 'Зміни ще не синхронізовано. Перевірте з’єднання та повторіть спробу.');
    } finally {
      syncInFlight.current = false;
      if (localMutationRevision.current !== startingRevision || syncContextRef.current.userId !== userId || syncContextRef.current.storageKey !== storageKey) setTimeout(() => void syncRef.current(true), 0);
    }
  }
  useEffect(() => {
    if (!userId) { firstSyncForUser.current = null; const timer = setTimeout(() => setSyncStatus('local'), 0); return () => clearTimeout(timer); }
    if (storageReady) { const timer = setTimeout(() => void syncNow(), 0); return () => clearTimeout(timer); }
  }, [userId, storageReady, storageKey, online, items, deletedClientIds, clearPending]);

  const active = items.filter(item => item.status === 'active');
  const today = datePlus(0);
  const inSevenDays = datePlus(7);
  const overdue = active.filter(item => item.nextDate < today).sort((a, b) => a.nextDate.localeCompare(b.nextDate));
  const dueSoon = active.filter(item => item.nextDate >= today && item.nextDate <= inSevenDays).sort((a, b) => a.nextDate.localeCompare(b.nextDate));
  const nextThirtyDays = active.filter(item => item.nextDate >= today && item.nextDate <= datePlus(30)).sort((a, b) => a.nextDate.localeCompare(b.nextDate));
  const nextCharge = active.filter(item => item.nextDate >= today).sort((a, b) => a.nextDate.localeCompare(b.nextDate))[0];
  const remindersCount = active.filter(item => item.reminderEnabled).length;
  const nextThirtyDaysByCurrency = nextThirtyDays.reduce<Record<string, number>>((totals, item) => { totals[item.currency] = (totals[item.currency] || 0) + item.amount; return totals; }, {});
  const monthlyByCurrency = active.reduce<Record<string, number>>((totals, item) => { totals[item.currency] = (totals[item.currency] || 0) + item.amount * cycleMonthlyFactor[item.cycle]; return totals; }, {});
  const pendingCount = items.filter(item => item.syncState === 'pending').length + deletedClientIds.length + (clearPending ? 1 : 0);
  const shown = useMemo(() => items.filter(item => {
    if (filter === 'overdue' && (item.status !== 'active' || item.nextDate >= datePlus(0))) return false;
    if (filter === 'upcoming' && (item.status !== 'active' || item.nextDate < datePlus(0) || item.nextDate > datePlus(30))) return false;
    if (filter === 'paused' && item.status !== 'paused') return false;
    if (filter === 'cancelled' && item.status !== 'cancelled') return false;
    return item.name.toLowerCase().includes(search.trim().toLowerCase());
  }).sort((a, b) => a.nextDate.localeCompare(b.nextDate)), [items, filter, search]);

  async function add() {
    const amountInput = amount.trim();
    const parsedAmount = Number(amountInput.replace(',', '.'));
    const [year, month, day] = nextDate.split('-').map(Number);
    const validatedDate = new Date(Date.UTC(year, month - 1, day));
    if (!name.trim()) { setError('Вкажіть назву сервісу.'); return; }
    if (!/^(?:\d+(?:[.,]\d{1,3})?|[.,]\d{1,3})$/.test(amountInput) || !Number.isFinite(parsedAmount) || parsedAmount <= 0 || parsedAmount > 10000000) { setError('Вкажіть суму більше нуля (до 3 знаків після коми).'); return; }
    if (!CURRENCIES.includes(currency)) { setError('Оберіть валюту зі списку.'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate) || Number.isNaN(validatedDate.getTime()) || validatedDate.getUTCFullYear() !== year || validatedDate.getUTCMonth() + 1 !== month || validatedDate.getUTCDate() !== day) { setError('Дата має бути у форматі РРРР-ММ-ДД.'); return; }
    let reminderEnabled=false;
    if(!editingId&&suggestReminder){reminderEnabled=await requestReminderPermission();if(!reminderEnabled)presentDialog('Нагадування не ввімкнено','Підписку буде збережено без нагадування. Дозвіл можна надати пізніше в налаштуваннях пристрою.')}
    const newId = id();
    const next = editingId ? items.map(item => item.id === editingId ? { ...item, name: name.trim(), amount: parsedAmount, currency, nextDate, cycle } : item) : [{ id: newId, clientId: newId, name: name.trim(), amount: parsedAmount, currency, nextDate, cycle, status: 'active' as Status, createdAt: new Date().toISOString(), reminderEnabled, syncState: 'pending' as const }, ...items];
    void persist(next); resetForm();
    setSuggestReminder(false); setCurrencyOpen(false); setCurrencySearch(''); onSuggestionHandled?.();
  }
  function resetForm() { setName(''); setAmount(''); setCurrency('UAH'); setCurrencyOpen(false); setCurrencySearch(''); setNextDate(datePlusCalendarMonth()); setCycle('monthly'); setEditingId(null); setSuggestReminder(false);lastSuggestionId.current='';onSuggestionHandled?.();setError(''); setFormOpen(false); }
  function toggle(item: LocalSubscription) { const status: Status = item.status === 'active' ? 'paused' : 'active'; void persist(items.map(row => row.id === item.id ? { ...row, status } : row)); }
  async function toggleReminder(item: LocalSubscription) {
    if (item.reminderEnabled) {
      await persist(items.map(row => row.id === item.id ? { ...row, reminderEnabled: false } : row));
      return;
    }
    if (item.status !== 'active') {
      presentDialog('Нагадування недоступне', 'Спочатку відновіть підписку, щоб отримувати нагадування про її списання.');
      return;
    }
    const granted = await requestReminderPermission();
    if (!granted) {
      presentDialog('Дозвіл не надано', 'Увімкніть сповіщення в налаштуваннях пристрою, щоб отримувати нагадування.');
      return;
    }
    await persist(items.map(row => row.id === item.id ? { ...row, reminderEnabled: true } : row));
  }
  function confirmAction(kind: 'cancel' | 'delete', item: LocalSubscription) {
    const deleting = kind === 'delete';
    presentDialog(deleting ? 'Видалити запис?' : 'Позначити підписку скасованою?', deleting ? `${item.name}\n\nЗапис буде видалено з локального списку.` : `${item.name}\n\nЗапис залишиться у списку зі статусом «Скасована». Це змінює позначку в B4Bill, але не скасовує оплату у самого сервісу.`, [
      { text: 'Назад', style: 'cancel' },
      { text: deleting ? 'Видалити' : 'Позначити скасованою', style: 'destructive', onPress: () => {
        const deleted = deleting && userId ? [...new Set([...deletedClientIds, item.clientId])] : deletedClientIds;
        void persist(deleting ? items.filter(row => row.id !== item.id) : items.map(row => row.id === item.id ? { ...row, status: 'cancelled' as Status } : row), deleted);
      } },
    ]);
  }
  function cancel(item: LocalSubscription) { confirmAction('cancel', item); }
  function remove(item: LocalSubscription) { confirmAction('delete', item); }
  async function share() { const text = items.map(item => `${item.name} · ${money(item.amount, item.currency, locale)} / ${cycleLabels[item.cycle]} · ${item.status === 'active' ? `активна, наступне списання ${formatDate(item.nextDate, locale)}` : item.status === 'paused' ? 'на паузі' : 'скасована'}`).join('\n'); try { await Share.share({ title: 'Мої підписки у B4Bill', message: text || 'Мій список підписок у B4Bill поки порожній.' }); } catch { /* Sharing is optional. */ } }
  async function exportList(format: 'json' | 'csv') {
    try {
      let exportItems = items;
      if (userId && online) {
        const response = await apiFetchRef.current('/api/manual-subscriptions');
        const data = await response.json() as { items?: ServerSubscription[]; error?: string };
        if (!response.ok || !Array.isArray(data.items)) throw new Error(data.error || 'Не вдалося підготувати експорт із акаунта.');
        const merged = new Map((clearPending ? [] : data.items).map(item => [item.client_id, fromServer(item)]));
        for (const clientId of deletedClientIds) merged.delete(clientId);
        for (const item of items) if (item.syncState === 'pending') merged.set(item.clientId, item);
        exportItems = [...merged.values()];
      }
      let content: string;
      if (format === 'json') content = JSON.stringify({ exportedAt: new Date().toISOString(), items: exportItems }, null, 2);
      else {
        const cell = (value: unknown) => { const raw = String(value ?? ''); const safe = /^[\s]*[=+@\-]/.test(raw) ? `'${raw}` : raw; return `"${safe.replace(/"/g, '""')}"`; };
        content = [['name', 'amount', 'currency', 'cycle', 'next_date', 'status'], ...exportItems.map(item => [item.name, item.amount, item.currency, item.cycle, item.nextDate, item.status])].map(row => row.map(cell).join(',')).join('\r\n');
      }
      await Share.share({ title: `Експорт підписок · ${format.toUpperCase()}`, message: content });
    } catch (e) { presentDialog('Експорт не вдався', e instanceof Error ? e.message : 'Спробуйте ще раз.'); }
  }
  function clearAll() {
    presentDialog('Видалити весь список?', userId ? 'Підписки буде видалено з акаунта та цього пристрою після синхронізації.' : 'Усі локальні підписки буде видалено з цього пристрою.', [
      { text: 'Скасувати', style: 'cancel' },
      { text: 'Видалити список', style: 'destructive', onPress: () => void persist([], [], Boolean(userId)) },
    ]);
  }

  return <View style={visible ? undefined : { display: 'none' }}>
    <View style={styles.eyebrow}><View style={styles.eyebrowDot}/><Text style={styles.eyebrowText}>SUBSCRIPTION CENTER</Text></View>
    <View style={styles.headingRow}><View style={{ flex: 1 }}><Text style={styles.title}>Ваші підписки</Text><Text style={styles.intro}>Один огляд регулярних витрат, дат і нагадувань.</Text></View><View style={styles.headingIcon}><CreditCard size={19} color="#5e8b1c"/></View></View>
    <View style={styles.syncCard}><View style={styles.syncIcon}><Smartphone size={15} color="#5e8b1c"/></View><View style={{ flex: 1 }}><View style={styles.syncTitleRow}><Text style={styles.syncTitle}>{userId ? syncStatus === 'syncing' ? 'Синхронізуємо…' : syncStatus === 'synced' ? 'Список синхронізовано' : syncStatus === 'offline' ? `Офлайн · ${pendingCount} змін` : syncStatus === 'error' ? 'Очікує синхронізації' : 'Підключаємо список…' : 'Збережено на пристрої'}</Text><View style={[styles.syncDot, syncStatus === 'error' && styles.syncDotError, syncStatus === 'offline' && styles.syncDotOffline]}/></View><Text style={styles.syncBody}>{userId ? 'Ваш список доступний на пристроях із цим акаунтом.' : 'Увійдіть, щоб перенести список і синхронізувати між пристроями.'}</Text>{userId ? syncStatus !== 'synced' && <Pressable onPress={() => void syncNow(true)} accessibilityRole="button"><Text style={styles.syncLink}>Синхронізувати зараз →</Text></Pressable> : <Pressable onPress={onLogin} accessibilityRole="button"><Text style={styles.syncLink}>Увійти та синхронізувати →</Text></Pressable>}</View></View>
    <View style={styles.hero}><View style={styles.heroTop}><View style={{ flex: 1 }}><Text style={styles.heroLabel}>ЩОМІСЯЧНИЙ ЕКВІВАЛЕНТ</Text><Text style={styles.heroCount} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.72}>{Object.keys(monthlyByCurrency).length ? Object.entries(monthlyByCurrency).map(([code, value]) => money(value, code, locale)).join(' · ') : '—'}</Text></View><View style={styles.heroIcon}><CalendarClock size={20} color="#b9f353"/></View></View><Text style={styles.due}>Оцінка активних підписок · без конвертації валют</Text><View style={styles.heroStats}><View style={styles.heroStat}><Text style={styles.heroStatValue}>{active.length}</Text><Text style={styles.heroStatLabel}>АКТИВНІ</Text></View><View style={styles.heroStatDivider}/><View style={styles.heroStat}><Text style={styles.heroStatValue}>{nextThirtyDays.length}</Text><Text style={styles.heroStatLabel}>СПИСАНЬ · 30 ДНІВ</Text></View><View style={styles.heroStatDivider}/><View style={styles.heroStat}><Text style={styles.heroStatValue}>{remindersCount}</Text><Text style={styles.heroStatLabel}>НАГАДУВАННЯ</Text></View></View><View style={styles.heroBottom}><Text style={styles.heroBottomText}>{overdue.length ? `${overdue.length} платежі потребують уваги` : `${dueSoon.length} списань у наступні 7 днів`}</Text><Text style={styles.heroBottomText}>{Object.entries(nextThirtyDaysByCurrency).map(([code, value]) => money(value, code, locale)).join(' · ') || 'Немає запланованих списань'}</Text></View></View>
    {nextCharge && <View style={styles.nextCharge}><View style={styles.nextChargeIcon}><CalendarClock size={16} color="#5e8b1c"/></View><View style={{ flex: 1 }}><Text style={styles.nextChargeLabel}>НАСТУПНЕ СПИСАННЯ · {formatDate(nextCharge.nextDate, locale)}</Text><Text style={styles.nextChargeName}>{nextCharge.name}</Text></View><Text style={styles.nextChargeAmount}>{money(nextCharge.amount, nextCharge.currency, locale)}</Text></View>}
    <Pressable style={styles.toolsToggle} onPress={() => setToolsOpen(value => !value)}><View style={styles.toolsToggleIcon}><Share2 size={14} color="#5e8b1c"/></View><Text style={styles.toolsToggleText}>Експорт і керування даними</Text><Text style={styles.toolsToggleArrow}>{toolsOpen ? '−' : '+'}</Text></Pressable>
    {toolsOpen && <View style={styles.syncActions}><Pressable onPress={() => void exportList('json')} style={styles.syncAction}><Text style={styles.syncActionText}>Експорт JSON</Text></Pressable><Pressable onPress={() => void exportList('csv')} style={styles.syncAction}><Text style={styles.syncActionText}>Експорт CSV</Text></Pressable><Pressable onPress={clearAll} style={[styles.syncAction, styles.syncDanger]}><Text style={styles.syncDangerText}>Видалити список</Text></Pressable></View>}
    <View style={styles.paymentSections}><View style={[styles.paymentSection, styles.overdueSection]}><View style={styles.paymentHeader}><View style={styles.sectionTitleRow}><View style={styles.overdueDot}/><Text style={styles.paymentTitle}>Потребують уваги</Text></View><Text style={[styles.paymentCount, styles.overdueText]}>{overdue.length}</Text></View>{overdue.length ? overdue.map(item => <View key={item.id} style={styles.paymentRow}><View style={styles.paymentMain}><Text style={styles.paymentName}>{item.name}</Text><Text style={[styles.paymentDate, styles.overdueText]}>Мало бути {formatDate(item.nextDate, locale)}</Text></View><Text style={styles.paymentAmount}>{money(item.amount, item.currency, locale)}</Text></View>) : <Text style={styles.paymentEmpty}>Прострочених платежів немає</Text>}</View><View style={[styles.paymentSection, styles.upcomingSection]}><View style={styles.paymentHeader}><View style={styles.sectionTitleRow}><View style={styles.upcomingDot}/><Text style={styles.paymentTitle}>Найближчі · 7 днів</Text></View><Text style={[styles.paymentCount, styles.upcomingText]}>{dueSoon.length}</Text></View>{dueSoon.length ? dueSoon.map(item => <View key={item.id} style={styles.paymentRow}><View style={styles.paymentMain}><Text style={styles.paymentName}>{item.name}</Text><Text style={[styles.paymentDate, styles.upcomingText]}>{formatDate(item.nextDate, locale)}</Text></View><Text style={styles.paymentAmount}>{money(item.amount, item.currency, locale)}</Text></View>) : <Text style={styles.paymentEmpty}>Найближчих платежів немає</Text>}</View></View>
    <View style={styles.actions}><Pressable style={styles.addButton} onPress={() => { if (formOpen) resetForm(); else { setFormOpen(true); setError(''); } }}><CirclePlus size={18} color="#172014"/><Text style={styles.addText}>{formOpen ? 'Закрити форму' : 'Додати підписку'}</Text></Pressable><Pressable style={styles.shareButton} onPress={() => void share()} accessibilityLabel="Поділитися списком"><Share2 size={17} color="#3d4935"/></Pressable></View>
    {formOpen && <View style={styles.form}>
      <View style={styles.formHeader}><View style={styles.formHeaderIcon}><CirclePlus size={18} color="#5e8b1c"/></View><View style={styles.formHeaderCopy}><View style={styles.formStep}><Text style={styles.formStepText}>{editingId ? 'РЕДАГУВАННЯ' : 'НОВИЙ ЗАПИС'}</Text></View><Text style={styles.formTitle}>{editingId ? 'Оновити підписку' : 'Додати підписку'}</Text><Text style={styles.formHint}>Вкажіть суму та дату наступного списання.</Text></View><Pressable onPress={resetForm} style={styles.formClose} accessibilityLabel="Закрити форму"><XCircle size={18} color="#78816f"/></Pressable></View>
      <View style={styles.formSection}><Text style={styles.formSectionLabel}>СЕРВІС</Text><View style={styles.formField}><Smartphone size={16} color="#78816f"/><TextInput value={name} onChangeText={setName} placeholder="Наприклад, Netflix або Spotify" placeholderTextColor="#90998a" style={styles.formTextInput} accessibilityLabel="Назва сервісу" returnKeyType="next"/></View></View>
      <View style={styles.formSection}><Text style={styles.formSectionLabel}>СУМА ТА ВАЛЮТА</Text><View style={styles.amountCurrencyCard}><View style={styles.amountInputGroup}><TextInput value={amount} onChangeText={setAmount} placeholder="0,00" placeholderTextColor="#b0b7aa" keyboardType="decimal-pad" style={styles.amountInput} accessibilityLabel="Сума підписки"/><Text style={styles.amountPer}>{cycleLabels[cycle].toLowerCase()}</Text></View><View style={styles.amountDivider}/><View style={styles.currencySelectGroup}><Text style={styles.currencyCaption}>ВАЛЮТА</Text><Pressable onPress={() => { setCurrencyOpen(value => !value); setCurrencySearch(''); }} style={styles.currencySelect} accessibilityRole="button" accessibilityLabel={`Валюта ${currency}`}><Text style={styles.currencySelectText}>{currency}</Text><Text style={styles.currencySelectArrow}>{currencyOpen ? '−' : '⌄'}</Text></Pressable></View></View>{currencyOpen && <View style={styles.currencyPicker}><View style={styles.currencySearch}><Search size={14} color="#78816f"/><TextInput value={currencySearch} onChangeText={setCurrencySearch} placeholder="Знайти валюту або код" placeholderTextColor="#90998a" autoCapitalize="characters" style={styles.currencySearchInput}/></View><View style={styles.currencyGrid}>{(currencySearch.trim() ? CURRENCIES.filter(code => code.toLowerCase().includes(currencySearch.trim().toLowerCase())) : CURRENCIES.slice(0, 12)).map(code => <Pressable key={code} onPress={() => { setCurrency(code); setCurrencyOpen(false); setCurrencySearch(''); }} style={[styles.currencyOption, code === currency && styles.currencyOptionSelected]}><Text style={[styles.currencyOptionText, code === currency && styles.currencyOptionTextSelected]}>{code}</Text></Pressable>)}</View>{!CURRENCIES.some(code => code.toLowerCase().includes(currencySearch.trim().toLowerCase())) && <Text style={styles.currencyNoMatch}>Валюту не знайдено</Text>}</View>}<Text style={styles.amountSummary}>{amount ? `${amount.replace(',', '.')} ${currency} · ${cycleLabels[cycle].toLowerCase()}` : 'Вкажіть суму в обраній валюті'}</Text></View>
      <View style={styles.formSection}><Text style={styles.formSectionLabel}>ПЕРІОДИЧНІСТЬ</Text><View style={styles.cycleOptions}>{(Object.keys(cycleLabels) as Cycle[]).map(key => <Pressable key={key} onPress={() => setCycle(key)} style={[styles.cycleOption, cycle === key && styles.cycleOptionSelected]} accessibilityRole="radio" accessibilityState={{ selected: cycle === key }}><Text style={[styles.cycleOptionText, cycle === key && styles.cycleOptionTextSelected]}>{cycleLabels[key]}</Text></Pressable>)}</View></View>
      <View style={styles.formSection}><View style={styles.dateHeading}><Text style={styles.formSectionLabel}>НАСТУПНЕ СПИСАННЯ</Text><Text style={styles.dateLocalized}>{formatDate(nextDate, locale)}</Text></View><View style={styles.formDateRow}><Pressable onPress={() => setNextDate(shiftDate(nextDate, -1))} style={styles.formDateAdjust} accessibilityLabel="На день раніше"><Text style={styles.dateAdjustText}>−</Text></Pressable><View style={styles.formDateField}><CalendarClock size={15} color="#638a2f"/><TextInput value={nextDate} onChangeText={setNextDate} placeholder="РРРР-ММ-ДД" placeholderTextColor="#90998a" autoCapitalize="none" keyboardType="numbers-and-punctuation" style={styles.formDateInput} accessibilityLabel="Дата наступного списання"/></View><Pressable onPress={() => setNextDate(shiftDate(nextDate, 1))} style={styles.formDateAdjust} accessibilityLabel="На день пізніше"><Text style={styles.dateAdjustText}>+</Text></Pressable></View><View style={styles.dateQuick}>{[['Сьогодні',datePlus(0)],['За тиждень',datePlus(7)],['За місяць',datePlusCalendarMonth()]].map(([label,value]) => <Pressable key={label} onPress={() => setNextDate(value)} style={[styles.dateQuickButton, nextDate === value && styles.dateQuickButtonSelected]}><Text style={[styles.dateQuickText, nextDate === value && styles.dateQuickTextSelected]}>{label}</Text></Pressable>)}</View></View>
      {!editingId ? <Pressable onPress={() => { if (suggestReminder) { setSuggestReminder(false); return; } void requestReminderPermission().then(granted => { if (granted) setSuggestReminder(true); else presentDialog('Дозвіл не надано','Підписку можна зберегти без нагадування. Дозвольте сповіщення в налаштуваннях пристрою, щоб увімкнути їх.'); }); }} style={[styles.reminderChoice, suggestReminder && styles.reminderChoiceSelected]} accessibilityRole="checkbox" accessibilityState={{ checked: suggestReminder }}><View style={[styles.reminderToggleBox, suggestReminder && styles.reminderToggleBoxChecked]}>{suggestReminder && <Check size={12} color="#172014"/>}</View><View style={styles.reminderChoiceCopy}><Text style={styles.reminderChoiceTitle}>Нагадати перед списанням</Text><Text style={styles.reminderChoiceText}>{suggestReminder ? `Сповіщення за ${DAYS_BEFORE} дні до дати` : 'Отримайте сповіщення за кілька днів'}</Text></View><Bell size={16} color={suggestReminder ? '#5c871d' : '#78816f'}/></Pressable> : null}
      {error ? <View style={styles.formError}><Text style={styles.error}>{error}</Text></View> : null}
      <Pressable style={styles.saveButton} onPress={add}><Check size={17} color="#172014"/><Text style={styles.addText}>{editingId ? 'Зберегти зміни' : 'Зберегти підписку'}</Text><ArrowUpRight size={17} color="#172014"/></Pressable>
      <Text style={styles.privacy}>Запис зберігається на пристрої та синхронізується з акаунтом після входу.</Text>
    </View>}
    <View style={styles.listHeading}><View><Text style={styles.listTitle}>Усі записи</Text><Text style={styles.listSubtitle}>{items.length} {items.length === 1 ? 'підписка' : items.length >= 2 && items.length <= 4 ? 'підписки' : 'підписок'} · дата найближчого списання</Text></View><Pressable onPress={() => setFilter('all')}><Text style={styles.listAction}>Усі →</Text></Pressable></View>
    <View style={styles.search}><Search size={16} color="#798372"/><TextInput value={search} onChangeText={setSearch} placeholder="Пошук за назвою сервісу" placeholderTextColor="#90998a" style={styles.searchInput}/>{search ? <Pressable onPress={() => setSearch('')}><Text style={styles.searchClear}>Очистити</Text></Pressable> : null}</View>
    <View style={styles.filters}>{([{key:'all', label:`Усі · ${items.length}`},{key:'overdue', label:`Прострочені · ${overdue.length}`},{key:'upcoming', label:'Наступні 30 днів'},{key:'paused', label:`На паузі · ${items.filter(item => item.status === 'paused').length}`},{key:'cancelled', label:`Скасовані · ${items.filter(item => item.status === 'cancelled').length}`}] as {key:Filter;label:string}[]).map(item => <Pressable key={item.key} onPress={() => setFilter(item.key)} style={[styles.filter, filter === item.key && styles.filterActive]}><Text style={[styles.filterText, filter === item.key && styles.filterTextActive]}>{item.label}</Text></Pressable>)}</View>
    {!storageReady ? <View style={styles.loadingState}><View style={styles.loadingOrb}/><Text style={styles.empty}>Завантажуємо ваш список…</Text></View> : shown.length ? shown.map(item => <View key={item.id} style={[styles.row, styles.rowCard]}>
      <View style={styles.rowTop}><View style={[styles.rowIcon, item.status !== 'active' && styles.rowIconMuted]}><CreditCard size={17} color={item.status === 'active' ? '#5c871d' : '#78816f'}/></View><View style={styles.rowMain}><View style={styles.rowNameLine}><Text style={styles.rowName} numberOfLines={1}>{item.name}</Text><View style={[styles.statusPill, item.status === 'active' ? styles.statusPillActive : item.status === 'paused' ? styles.statusPillPaused : styles.statusPillCancelled]}><Text style={[styles.statusPillText, item.status === 'active' ? styles.statusActive : item.status === 'paused' ? styles.statusPaused : styles.statusCancelled]}>{item.status === 'active' ? 'Активна' : item.status === 'paused' ? 'Пауза' : 'Скасована'}</Text></View></View><Text style={styles.rowMeta}>{cycleLabels[item.cycle]} · {item.status === 'active' ? `Наступне списання ${formatDate(item.nextDate, locale)}` : item.status === 'paused' ? 'Списання призупинені' : 'Списання вимкнені'}</Text></View></View>
      <View style={styles.rowDetails}><View><Text style={styles.rowAmount} numberOfLines={1}>{money(item.amount, item.currency, locale)}</Text><Text style={styles.rowPeriod}>за період · {cycleLabels[item.cycle].toLowerCase()}</Text></View><View style={styles.rowDateBadge}><CalendarClock size={13} color={item.status === 'active' ? '#5c871d' : '#78816f'}/><Text style={styles.rowDateText}>{item.status === 'active' ? formatDate(item.nextDate, locale) : 'Без списань'}</Text></View></View>
      <View style={styles.reminderBar}><View style={[styles.reminderDot, item.reminderEnabled && styles.reminderDotOn]}/><Text style={styles.reminderHint}>{item.status === 'active' ? item.reminderEnabled ? `Нагадування за ${DAYS_BEFORE} дні` : 'Нагадування вимкнені' : 'Нагадування недоступні'}</Text><Pressable onPress={() => void toggleReminder(item)} style={[styles.reminderToggle, item.reminderEnabled && styles.reminderActionOn]} accessibilityRole="button" accessibilityLabel={item.reminderEnabled ? `Вимкнути нагадування для ${item.name}` : `Увімкнути нагадування для ${item.name}`} accessibilityState={{ checked: item.reminderEnabled }}><Bell size={14} color={item.reminderEnabled ? '#5c871d' : '#687260'}/><Text style={styles.reminderToggleText}>{item.reminderEnabled ? 'Увімкнено' : 'Увімкнути'}</Text></Pressable></View>
      <View style={styles.rowActionButtons}><Pressable onPress={() => { setEditingId(item.id); setName(item.name); setAmount(String(item.amount)); setCurrency(item.currency); setNextDate(item.nextDate); setCycle(item.cycle); setFormOpen(true); setError(''); }} style={styles.actionButton}><Pencil size={13} color="#687260"/><Text style={styles.actionButtonText}>Редагувати</Text></Pressable>{item.status !== 'cancelled' ? <Pressable onPress={() => toggle(item)} style={styles.actionButton}>{item.status === 'active' ? <Pause size={13} color="#687260"/> : <Play size={13} color="#5c871d"/>}<Text style={styles.actionButtonText}>{item.status === 'active' ? 'Пауза' : 'Відновити'}</Text></Pressable> : <Pressable onPress={() => void persist(items.map(row => row.id === item.id ? { ...row, status: 'active' as Status } : row))} style={styles.actionButton}><Play size={13} color="#5c871d"/><Text style={styles.actionButtonText}>Відновити</Text></Pressable>}{item.status !== 'cancelled' && <Pressable onPress={() => cancel(item)} style={styles.actionButton}><XCircle size={13} color="#a44f45"/><Text style={styles.actionButtonDanger}>Скасувати</Text></Pressable>}<Pressable onPress={() => remove(item)} style={[styles.actionButton, styles.deleteButton]} accessibilityLabel="Видалити запис"><Trash2 size={13} color="#9d5147"/></Pressable></View>
    </View>) : <View style={styles.emptyState}><View style={styles.emptyIcon}><CreditCard size={22} color="#709d27"/></View><Text style={styles.emptyTitle}>{items.length ? 'Нічого не знайдено' : 'Ваш список починається тут'}</Text><Text style={styles.empty}>Додайте сервіси, щоб бачити регулярні витрати, наступні дати та нагадування в одному місці.</Text>{items.length ? <Pressable style={styles.emptyAction} onPress={() => { setSearch(''); setFilter('all'); }}><Text style={styles.emptyActionText}>Очистити пошук і фільтри</Text></Pressable> : <Pressable style={styles.emptyAction} onPress={() => { setFormOpen(true); setError(''); }}><Text style={styles.emptyActionText}>Додати першу підписку</Text><ArrowUpRight size={15} color="#172014"/></Pressable>}<Pressable onPress={onScan}><Text style={styles.link}>Перевірити умови перед оформленням →</Text></Pressable></View>}
    <View style={styles.footnote}><ArrowDownRight size={13} color="#7a8674"/><Text style={styles.footnoteText}>Підсумки за місяць — оцінка за циклом, без конвертації валют. Для списань, які ви додаєте тут, банк або продавець не підтверджує дату.</Text></View>
  </View>;
}

const styles = StyleSheet.create({
  eyebrowDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#83bd2a' },
  headingRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headingIcon: { width: 43, height: 43, alignItems: 'center', justifyContent: 'center', borderRadius: 15, backgroundColor: '#edf4e2' },
  syncIcon: { width: 31, height: 31, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: '#fff' },
  syncTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  syncDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#7caf2b' },
  syncDotError: { backgroundColor: '#b44638' },
  syncDotOffline: { backgroundColor: '#a38335' },
  heroStats: { flexDirection: 'row', alignItems: 'center', marginTop: 16, paddingVertical: 13, borderTopWidth: 1, borderBottomWidth: 1, borderColor: '#394438' },
  heroStat: { flex: 1, alignItems: 'center' },
  heroStatValue: { color: '#b9f353', fontSize: 18, fontWeight: '900' },
  heroStatLabel: { color: '#adb6a7', fontSize: 6, fontWeight: '900', letterSpacing: .35, textAlign: 'center', marginTop: 4 },
  heroStatDivider: { width: 1, height: 25, backgroundColor: '#394438', marginHorizontal: 7 },
  heroBottom: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8, marginTop: 11 },
  heroBottomText: { flex: 1, color: '#d8dfd2', fontSize: 8, lineHeight: 12 },
  nextCharge: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 13, marginTop: 11, borderRadius: 17, borderWidth: 1, borderColor: '#e2e9dc', backgroundColor: '#fff' },
  nextChargeIcon: { width: 35, height: 35, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: '#edf4e2' },
  nextChargeLabel: { color: '#687363', fontSize: 7, fontWeight: '900', letterSpacing: .4 },
  nextChargeName: { color: '#172014', fontSize: 11, fontWeight: '900', marginTop: 3 },
  nextChargeAmount: { color: '#172014', fontSize: 11, fontWeight: '900' },
  toolsToggle: { minHeight: 43, flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 9, paddingHorizontal: 10 },
  toolsToggleIcon: { width: 27, height: 27, alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: '#edf4e2' },
  toolsToggleText: { flex: 1, color: '#5e6a55', fontSize: 9, fontWeight: '800' },
  toolsToggleArrow: { color: '#5e8b1c', fontSize: 19, fontWeight: '700' },
  listHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 20, marginBottom: 10 },
  listTitle: { color: '#172014', fontSize: 17, fontWeight: '900', letterSpacing: -.3 },
  listSubtitle: { color: '#697365', fontSize: 8, marginTop: 3 },
  listAction: { color: '#638a2f', fontSize: 9, fontWeight: '800' },
  searchClear: { color: '#638a2f', fontSize: 8, fontWeight: '800' },
  rowCard: { width: '100%', flexDirection: 'column', flexWrap: 'nowrap', alignItems: 'stretch', gap: 0, padding: 14, marginBottom: 10, borderRadius: 20 },
  rowTop: { width: '100%', flexDirection: 'row', alignItems: 'center', gap: 9 },
  rowNameLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  statusPill: { paddingHorizontal: 7, paddingVertical: 4, borderRadius: 9 },
  statusPillActive: { backgroundColor: '#edf4e2' },
  statusPillPaused: { backgroundColor: '#f4f0e5' },
  statusPillCancelled: { backgroundColor: '#fff0ed' },
  statusPillText: { fontSize: 7, fontWeight: '900' },
  rowDetails: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 12, paddingTop: 11, borderTopWidth: 1, borderTopColor: '#edf0e8' },
  rowPeriod: { color: '#879080', fontSize: 7, marginTop: 3 },
  rowDateBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: '58%', paddingHorizontal: 8, paddingVertical: 7, borderRadius: 10, backgroundColor: '#f2f5ee' },
  rowDateText: { flexShrink: 1, color: '#596752', fontSize: 8, fontWeight: '700' },
  reminderBar: { minHeight: 39, flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 9, paddingHorizontal: 9, borderRadius: 11, backgroundColor: '#f7f8f4' },
  reminderDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#b4bbaa' },
  reminderDotOn: { backgroundColor: '#7caf2b' },
  reminderToggle: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 9, backgroundColor: '#ebeee8' },
  reminderToggleText: { color: '#5e6a55', fontSize: 7, fontWeight: '800' },
  rowActionButtons: { width: '100%', flexDirection: 'row', justifyContent: 'flex-start', flexWrap: 'wrap', gap: 6, marginTop: 9 },
  actionButton: { minHeight: 39, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 9, borderRadius: 10, backgroundColor: '#f2f4ef' },
  actionButtonText: { color: '#596452', fontSize: 8, fontWeight: '800' },
  actionButtonDanger: { color: '#a44f45', fontSize: 8, fontWeight: '800' },
  deleteButton: { width: 39, paddingHorizontal: 0, backgroundColor: '#fff0ed' },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  overdueDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#b44638' },
  upcomingDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#83bd2a' },
  loadingState: { minHeight: 82, alignItems: 'center', justifyContent: 'center', gap: 8 },
  loadingOrb: { width: 22, height: 22, borderRadius: 11, borderWidth: 3, borderColor: '#dce9cb', borderTopColor: '#709d27' },
  emptyIcon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 15, backgroundColor: '#edf4e2' },
  emptyAction: { minHeight: 43, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', alignSelf: 'stretch', paddingHorizontal: 12, marginTop: 14, borderRadius: 12, backgroundColor: '#b9f353' },
  emptyActionText: { color: '#172014', fontSize: 9, fontWeight: '900' },
  formHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, marginBottom: 20 },
  formHeaderIcon: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: '#edf4e2' },
  formHeaderCopy: { flex: 1, minWidth: 0 },
  formStep: { alignSelf: 'flex-start', paddingHorizontal: 7, paddingVertical: 4, borderRadius: 7, backgroundColor: '#f1f3ee' },
  formStepText: { color: '#78816f', fontSize: 6, fontWeight: '900', letterSpacing: .8 },
  formClose: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: '#f5f6f3' },
  formSection: { marginBottom: 18 },
  formSectionLabel: { color: '#697365', fontSize: 8, fontWeight: '900', letterSpacing: .9, marginBottom: 8 },
  formField: { minHeight: 51, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 13, borderWidth: 1, borderColor: '#e4e9df', borderRadius: 13, backgroundColor: '#fafbf8' },
  formTextInput: { flex: 1, minWidth: 0, height: '100%', color: '#172014', fontSize: 12 },
  amountCurrencyCard: { minHeight: 78, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 13, borderWidth: 1, borderColor: '#e4e9df', borderRadius: 15, backgroundColor: '#fafbf8' },
  amountInputGroup: { flex: 1, minWidth: 0 },
  amountInput: { color: '#172014', fontSize: 25, lineHeight: 31, fontWeight: '900', padding: 0 },
  amountPer: { color: '#879080', fontSize: 8, marginTop: 2 },
  amountDivider: { width: 1, height: 39, backgroundColor: '#e4e9df' },
  currencySelectGroup: { minWidth: 66 },
  currencyCaption: { color: '#879080', fontSize: 6, fontWeight: '900', letterSpacing: .7, marginBottom: 4 },
  currencySelect: { minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 9, borderRadius: 10, backgroundColor: '#edf4e2' },
  currencySelectText: { color: '#507725', fontSize: 10, fontWeight: '900' },
  currencySelectArrow: { color: '#638a2f', fontSize: 14, fontWeight: '800' },
  currencyPicker: { padding: 10, marginTop: 7, borderWidth: 1, borderColor: '#e4e9df', borderRadius: 13, backgroundColor: '#fff' },
  currencySearch: { minHeight: 39, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 9, borderRadius: 9, backgroundColor: '#f6f7f3' },
  currencySearchInput: { flex: 1, color: '#172014', fontSize: 10, padding: 0 },
  currencyGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 9 },
  currencyOption: { minWidth: 46, minHeight: 35, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 7, borderWidth: 1, borderColor: '#e4e9df', borderRadius: 9 },
  currencyOptionSelected: { borderColor: '#91bd51', backgroundColor: '#eff7e5' },
  currencyOptionText: { color: '#56614f', fontSize: 8, fontWeight: '700' },
  currencyOptionTextSelected: { color: '#507725', fontWeight: '900' },
  currencyNoMatch: { color: '#697365', fontSize: 9, marginTop: 9 },
  amountSummary: { color: '#73816a', fontSize: 8, marginTop: 7 },
  cycleOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  cycleOption: { minHeight: 39, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, borderWidth: 1, borderColor: '#e4e9df', borderRadius: 11, backgroundColor: '#fff' },
  cycleOptionSelected: { borderColor: '#91bd51', backgroundColor: '#eff7e5' },
  cycleOptionText: { color: '#56614f', fontSize: 8, fontWeight: '700' },
  cycleOptionTextSelected: { color: '#507725', fontWeight: '900' },
  dateHeading: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  dateLocalized: { color: '#638a2f', fontSize: 8, fontWeight: '800' },
  formDateRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  formDateAdjust: { width: 40, height: 45, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: '#f0f4eb' },
  formDateField: { flex: 1, minWidth: 0, height: 45, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, borderWidth: 1, borderColor: '#e4e9df', borderRadius: 11, backgroundColor: '#fafbf8' },
  formDateInput: { flex: 1, minWidth: 0, color: '#172014', fontSize: 10, padding: 0 },
  dateQuickButtonSelected: { backgroundColor: '#edf4e2' },
  dateQuickTextSelected: { color: '#507725' },
  reminderChoice: { minHeight: 59, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 11, marginBottom: 12, borderRadius: 13, backgroundColor: '#f6f7f3' },
  reminderChoiceSelected: { backgroundColor: '#edf4e2' },
  reminderToggleBox: { width: 21, height: 21, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#cbd2c4', borderRadius: 7, backgroundColor: '#fff' },
  reminderToggleBoxChecked: { borderColor: '#b9f353', backgroundColor: '#b9f353' },
  reminderChoiceCopy: { flex: 1 },
  reminderChoiceTitle: { color: '#172014', fontSize: 9, fontWeight: '900' },
  reminderChoiceText: { color: '#697365', fontSize: 8, marginTop: 3 },
  formError: { padding: 10, marginBottom: 6, borderRadius: 10, backgroundColor: '#fff0ed' },
  saveButton: { minHeight: 49, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14, marginTop: 4, borderRadius: 13, backgroundColor: '#b9f353' },
  eyebrow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 13, marginBottom: 13 },
  eyebrowText: { color: '#697365', fontSize: 9, fontWeight: '800', letterSpacing: 1 },
  title: { color: '#172014', fontSize: 33, lineHeight: 38, letterSpacing: -1.2, fontWeight: '900' },
  intro: { color: '#697365', fontSize: 12, lineHeight: 18, marginTop: 5, marginBottom: 15 },
  syncCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, padding: 11, marginBottom: 11, borderRadius: 15, borderWidth: 1, borderColor: '#dce8cf', backgroundColor: '#f3f8ed' },
  syncTitle: { color: '#3d5c27', fontSize: 9, fontWeight: '800' },
  syncBody: { color: '#58664d', fontSize: 8, lineHeight: 13, marginTop: 3 },
  syncLink: { color: '#527b20', fontSize: 8, fontWeight: '800', marginTop: 5 },
  syncActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  syncAction: { minHeight: 37, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 9, backgroundColor: '#edf0e8' },
  syncActionText: { color: '#46513e', fontSize: 8, fontWeight: '700' },
  syncDanger: { backgroundColor: '#fff0ed' },
  syncDangerText: { color: '#a44f45', fontSize: 8, fontWeight: '700' },
  hero: { padding: 18, borderRadius: 23, backgroundColor: '#172014' },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  heroLabel: { color: '#adb6a7', fontSize: 8, fontWeight: '800', letterSpacing: .8 },
  heroCount: { color: '#b9f353', fontSize: 25, lineHeight: 31, fontWeight: '900', marginTop: 5 },
  heroIcon: { width: 39, height: 39, borderRadius: 13, backgroundColor: '#2c3927', justifyContent: 'center', alignItems: 'center' },
  due: { color: '#d8dfd2', fontSize: 9, marginTop: 5 },
  paymentSections: { gap: 8, marginTop: 10, marginBottom: 2 },
  paymentSection: { borderRadius: 17, padding: 14, borderWidth: 1, backgroundColor: '#fff' },
  overdueSection: { borderColor: '#efd8d4' },
  upcomingSection: { borderColor: '#e2e9dc' },
  paymentHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 5 },
  paymentTitle: { color: '#172014', fontSize: 10, fontWeight: '800' },
  paymentCount: { fontSize: 10, fontWeight: '800' },
  overdueText: { color: '#a44f45' },
  upcomingText: { color: '#638a2f' },
  paymentRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 7, borderTopWidth: 1, borderTopColor: '#f0f2ed' },
  paymentMain: { flex: 1, minWidth: 0 },
  paymentName: { color: '#172014', fontSize: 9, fontWeight: '700' },
  paymentDate: { fontSize: 8, marginTop: 3 },
  paymentAmount: { color: '#172014', fontSize: 9, fontWeight: '800' },
  paymentEmpty: { color: '#737e6d', fontSize: 9, paddingVertical: 7 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 11, marginBottom: 12 },
  addButton: { flex: 1, minHeight: 46, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, borderRadius: 13, backgroundColor: '#b9f353' },
  addText: { color: '#172014', fontSize: 10, fontWeight: '900' },
  shareButton: { width: 46, borderRadius: 13, borderWidth: 1, borderColor: '#e4e9df', backgroundColor: '#fff', justifyContent: 'center', alignItems: 'center' },
  form: { padding: 16, marginBottom: 14, borderRadius: 22, borderWidth: 1, borderColor: '#e2e9dc', backgroundColor: '#fff', shadowColor: '#172014', shadowOpacity: 0.045, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 2 },
  formTitle: { color: '#172014', fontSize: 15, fontWeight: '900', marginTop: 5 },
  formHint: { color: '#737e6d', fontSize: 9, lineHeight: 14, marginTop: 3 },
  dateQuick: { flexDirection: 'row', gap: 5, marginTop: 5 },
  dateQuickButton: { minHeight: 35, flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5, borderRadius: 9, backgroundColor: '#f3f5f0' },
  dateQuickText: { color: '#638a2f', fontSize: 8, fontWeight: '700' },
  dateAdjustText: { color: '#526c36', fontSize: 20, fontWeight: '700' },
  privacy: { color: '#818a7c', fontSize: 7, lineHeight: 11, textAlign: 'center', marginTop: 8 },
  error: { color: '#b44638', fontSize: 9, lineHeight: 14 },
  search: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 11, borderWidth: 1, borderColor: '#e4e9df', borderRadius: 12, backgroundColor: '#fff' },
  searchInput: { flex: 1, color: '#172014', fontSize: 9 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: 10 },
  filter: { minHeight: 37, justifyContent: 'center', paddingHorizontal: 9, paddingVertical: 8, borderRadius: 18, backgroundColor: '#edf0e8' },
  filterActive: { backgroundColor: '#172014' },
  filterText: { color: '#5c6655', fontSize: 8, fontWeight: '700' },
  filterTextActive: { color: '#b9f353' },
  empty: { color: '#697365', fontSize: 9, lineHeight: 15, marginTop: 5 },
  emptyState: { alignItems: 'flex-start', gap: 5, padding: 17, borderWidth: 1, borderColor: '#e4e9df', borderRadius: 17, backgroundColor: '#fff' },
  emptyTitle: { color: '#172014', fontSize: 13, fontWeight: '900', marginTop: 8 },
  link: { color: '#638a2f', fontSize: 9, fontWeight: '800', marginTop: 7 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 9, padding: 14, marginBottom: 9, borderWidth: 1, borderColor: '#e4e9df', borderRadius: 19, backgroundColor: '#fff', shadowColor: '#172014', shadowOpacity: 0.03, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 1 },
  rowIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: '#edf4e2' },
  rowIconMuted: { backgroundColor: '#f0f2ed' },
  rowMain: { flex: 1, minWidth: 0 },
  rowName: { color: '#172014', fontSize: 10, fontWeight: '800' },
  statusActive: { color: '#5c871d' },
  statusPaused: { color: '#8a6d28' },
  statusCancelled: { color: '#a44f45' },
  rowMeta: { color: '#697365', fontSize: 8, lineHeight: 12, marginTop: 3 },
  reminderHint: { flex: 1, color: '#638a2f', fontSize: 8, marginTop: 0 },
  reminderActionOn: { backgroundColor: '#eaf3de' },
  rowAmount: { color: '#172014', fontSize: 11, fontWeight: '900' },
  footnote: { flexDirection: 'row', gap: 6, alignItems: 'flex-start', marginTop: 14, marginBottom: 12 },
  footnoteText: { flex: 1, color: '#737e6d', fontSize: 8, lineHeight: 13 },
});
